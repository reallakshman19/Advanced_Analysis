import { fail } from '../errors.js';
import { annularSeat } from './annular-seat.js';

/**
 * Axial compliance of a nut seat on a flexible flange strip (SI).
 *
 * Arithmetic ported from PU-A1 R10 (3D_Converters PR460 head beb1680,
 * converters/engineering-calculations/supports/pu-a1-r10.html):
 * seatAxialCompliance() (condensation), progressiveSeatProfile() and
 * progressiveSeatDisplacement(). Changed: SI names and units, input objects,
 * named refusals, and the displacement solve's stopping test, which R10 states
 * as 1e-12 mm and is kept as 1e-12 mm here (1e-15 m floor).
 *
 * Model: the seat sits at the end of a cantilever flange strip of length
 * `lever` and bending stiffness `EI` (axial compliance Caa = L^3/3EI, coupling
 * Cat = L^2/2EI, rotational stiffness Kf = EI/L). The strip bears on a
 * compression-only annulus (annularSeat: Winkler modulus k on ri..ro). The rod
 * end carries a rotational stiffness Kr; Kr = 0 means the seat follows the
 * strip without tilt.
 *
 * Seat input (all SI): { lever m, EI N*m^2, rodRotationalStiffness N*m/rad
 * >= 0, foundationModulus N/m^3, innerRadius m, outerRadius m }.
 */
const PI = Math.PI;

function checkSeat(seat) {
  const { lever, EI, rodRotationalStiffness: Kr, foundationModulus: k, innerRadius: ri, outerRadius: ro } = seat ?? {};
  const values = { lever, EI, rodRotationalStiffness: Kr, foundationModulus: k, innerRadius: ri, outerRadius: ro };
  for (const [name, v] of Object.entries(values)) {
    if (!Number.isFinite(v)) fail(`Seat compliance input ${name} must be a finite number.`, 'SEAT_INPUT_MISSING', { name, value: v ?? null });
  }
  if (lever <= 0 || EI <= 0 || Kr < 0 || k <= 0 || ri < 0 || ro <= ri) fail('Seat compliance inputs are out of range.', 'SEAT_INPUT_INVALID', values);
  return { L: lever, EI, Kr, k, ri, ro, Kf: EI / lever, Caa: lever ** 3 / (3 * EI), Cat: lever ** 2 / (2 * EI) };
}

/**
 * Work-conjugate axial compliance of the strip and seat, statically condensed
 * at unit force. Linear compression-only contact is homogeneous in P, so the
 * result holds for every P >= 0 (R10 seatAxialCompliance()).
 */
export function condensedSeatCompliance(seat) {
  const { Kr, k, ri, ro, Kf, Caa, Cat } = checkSeat(seat);
  const unit = annularSeat({ axialForce: 1, rotation: Cat, flangeRotationalStiffness: Kf, rodRotationalStiffness: Kr, foundationModulus: k, innerRadius: ri, outerRadius: ro });
  const M = unit.moment;
  const delta = unit.maxPressure / k - Math.abs(unit.relativeTilt) * ro;
  const C = Caa - M * Cat + delta;
  if (!Number.isFinite(C) || C <= 0) fail('Condensed seat axial compliance is not positive.', 'SEAT_COMPLIANCE_INVALID', { compliance: C });
  const energy = 0.5 * (Caa - 2 * M * Cat + M * M / Kf + (Kr > 0 ? M * M / Kr : 0) + delta + M * unit.relativeTilt);
  return Object.freeze({ compliance: C, unitEnergy: energy, unitMoment: M, unitApproach: delta, unitStripDeflection: Caa - M * Cat, unitContactFraction: unit.contactFraction });
}

/* Half-plane x >= a cut from a disk of radius r: zeroth, first and second moments. */
function disk(r, a) {
  if (r === 0 || a >= r) return [0, 0, 0];
  if (a <= -r) return [PI * r * r, 0, PI * r ** 4 / 4];
  const y = Math.sqrt(Math.max(0, r * r - a * a));
  const q = Math.acos(a / r);
  return [r * r * q - a * y, 2 * y ** 3 / 3, (r ** 4 * q + a * y * (r * r - 2 * a * a)) / 4];
}

/**
 * Progressive seat under axial force P >= 0 with signed initial inclination
 * theta0 (rad). Displacement is measured from first touch (R10
 * progressiveSeatProfile()). Returns force, moment, tilt, contact share,
 * pressures, displacement, stored energy and the tangent dDisplacement/dP.
 */
export function progressiveSeatProfile(P, seat, theta0) {
  const { Kr, k, ri, ro, Kf, Caa, Cat } = checkSeat(seat);
  if (!Number.isFinite(P) || !Number.isFinite(theta0)) fail('Progressive seat force and initial inclination must be finite.', 'SEAT_INPUT_MISSING', { P, theta0 });
  const A = PI * (ro * ro - ri * ri);
  const I = PI * (ro ** 4 - ri ** 4) / 4;
  const theta = theta0 + P * Cat;
  const sign = Math.sign(theta);
  const ang = Math.abs(theta);
  const offset = Kr > 0 ? Math.abs(theta0) * ro : 0;
  const base = { flangeStiffness: Kf, rodRotationalStiffness: Kr, foundationModulus: k };
  if (P <= 0) {
    return Object.freeze({ ...base, force: 0, moment: 0, relativeTilt: Kr > 0 ? theta0 : 0, flangeSlope: theta0, rodSlope: Kr > 0 ? 0 : theta0, contactFraction: 0, contactArea: 0, fullContact: false, minPressure: 0, maxPressure: 0, displacement: 0, energy: 0, tangent: null, forceResidual: 0, angleResidual: 0 });
  }
  let beta = 0;
  let M = 0;
  let delta = P / (k * A);
  let a0 = A;
  let a1 = 0;
  let a2 = I;
  const S = Kr > 0 ? 1 / Kf + 1 / Kr : 0;
  if (Kr > 0) {
    beta = theta / (1 + k * I * S);
    if (delta < Math.abs(beta) * ro) {
      const moments = (a) => {
        const o = disk(ro, a);
        const i = disk(ri, a);
        return o.map((v, j) => v - i[j]);
      };
      // Eliminate the pressure slope by force equilibrium, then solve the signed rotation condition.
      let lo = -ro;
      let hi = ro;
      for (let n = 0; n < 52; n += 1) {
        const a = (lo + hi) / 2;
        const [B0, B1, B2] = moments(a);
        const F = B1 - a * B0;
        const G = B2 - a * B1;
        if (!(F > 0) || P * (1 / k + S * G) / F > ang) hi = a; else lo = a;
      }
      const a = (lo + hi) / 2;
      const [B0, B1, B2] = moments(a);
      a0 = B0;
      a1 = sign * B1;
      a2 = B2;
      beta = sign * P / (k * (B1 - a * B0));
      delta = -Math.abs(beta) * a;
    }
    M = k * (delta * a1 + beta * a2);
  }
  const flange = theta - M / Kf;
  const rod = Kr > 0 ? M / Kr : flange;
  const displacement = P * Caa - M * Cat + delta + offset;
  const energy = 0.5 * (P * P * Caa - 2 * P * M * Cat + M * M / Kf + (Kr > 0 ? M * M / Kr : 0) + P * delta + M * beta);
  const betaRate = Kr > 0 ? (Cat - S * a1 / a0) / (1 + S * k * (a2 - a1 * a1 / a0)) : 0;
  const deltaRate = (1 / k - a1 * betaRate) / a0;
  const MRate = Kr > 0 ? k * (a1 * deltaRate + a2 * betaRate) : 0;
  const tangent = Caa - MRate * Cat + deltaRate;
  return Object.freeze({
    ...base, force: P, moment: M, relativeTilt: beta, flangeSlope: flange, rodSlope: rod, contactFraction: a0 / A, contactArea: a0, fullContact: a0 === A,
    minPressure: Math.max(0, k * (delta - Math.abs(beta) * ro)), maxPressure: k * (delta + Math.abs(beta) * ro), displacement, energy, tangent,
    forceResidual: k * (delta * a0 + beta * a1) - P, angleResidual: flange - rod - beta,
  });
}

/**
 * Displacement-controlled progressive seat (R10 progressiveSeatDisplacement()):
 * the force P >= 0 whose progressive displacement is d, by safeguarded Newton
 * on the monotone profile. Below first touch (d <= 0) the seat continues
 * linearly with the condensed compliance; that branch is numerical only and
 * exists so Newton can cross zero.
 */
export function progressiveSeatDisplacement(d, seat, theta0, compliance) {
  if (!Number.isFinite(d) || !Number.isFinite(compliance) || compliance <= 0) fail('Progressive seat displacement and compliance must be finite, compliance positive.', 'SEAT_INPUT_INVALID', { d, compliance });
  if (d <= 0) {
    const q = progressiveSeatProfile(0, seat, theta0);
    return Object.freeze({ ...q, force: d / compliance, displacement: d });
  }
  const minC = seat.lever ** 3 / (12 * seat.EI);
  const tol = 1e-12 * Math.max(1e-3, d);
  let lo = 0;
  let hi = d / minC;
  let p = Math.min(hi, d / compliance);
  let q = progressiveSeatProfile(p, seat, theta0);
  while (q.displacement < d && p === hi) {
    hi *= 2;
    p = hi;
    q = progressiveSeatProfile(p, seat, theta0);
  }
  for (let n = 0; n < 40; n += 1) {
    const e = q.displacement - d;
    if (Math.abs(e) <= tol) return q;
    if (e > 0) hi = p; else lo = p;
    const next = p - e / q.tangent;
    p = Number.isFinite(next) && next > lo && next < hi ? next : (lo + hi) / 2;
    q = progressiveSeatProfile(p, seat, theta0);
  }
  return q;
}
