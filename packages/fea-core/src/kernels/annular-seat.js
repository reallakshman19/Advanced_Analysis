import { fail } from '../errors.js';

/**
 * Compression-only annular seat under axial force and relative tilt.
 *
 * Arithmetic copied from PU-A1 transverseSeat() (3D_Converters PR460,
 * converters/engineering-calculations/common-fea/contact-mechanics.js, the
 * canonical copy embedded in pu-a1-r10.html): exact zeroth, first and second
 * moments of an annulus cut by a straight line, partial lift-off found by
 * bisection on the neutral line, and the flange / entered-rod rotational
 * compliance split found by bisection on the seat tilt. Changed: SI names and
 * units, input objects, and a refusal with a named code instead of `null`.
 *
 * Model: a Winkler foundation of modulus k (pressure per unit closure) on the
 * annulus ri <= r <= ro carries the axial force P. A total rotation theta is
 * shared between flange rotation M/Kf, rod rotation M/Kr and seat tilt beta,
 * with M the seat moment. Pressure is linear across the seat and never
 * negative.
 *
 * Inputs (SI): axialForce N >= 0, rotation rad, flangeRotationalStiffness
 * N*m/rad > 0, rodRotationalStiffness N*m/rad >= 0, foundationModulus N/m^3
 * > 0, innerRadius m >= 0, outerRadius m > innerRadius.
 */
export function annularSeat({ axialForce, rotation, flangeRotationalStiffness, rodRotationalStiffness, foundationModulus, innerRadius, outerRadius }) {
  const P = axialForce;
  const theta = rotation;
  const Kf = flangeRotationalStiffness;
  const Kr = rodRotationalStiffness;
  const k = foundationModulus;
  const ri = innerRadius;
  const ro = outerRadius;
  const inputs = { axialForce: P, rotation: theta, flangeRotationalStiffness: Kf, rodRotationalStiffness: Kr, foundationModulus: k, innerRadius: ri, outerRadius: ro };
  for (const [name, v] of Object.entries(inputs)) {
    if (!Number.isFinite(v)) fail(`Annular seat input ${name} must be a finite number.`, 'SEAT_INPUT_MISSING', { name, value: v ?? null });
  }
  if (P < 0 || Kf <= 0 || Kr < 0 || k <= 0 || ri < 0 || ro <= ri) fail('Annular seat inputs are out of range.', 'SEAT_INPUT_INVALID', inputs);

  const pi = Math.PI;
  const A = pi * (ro * ro - ri * ri);
  const I = pi * (ro ** 4 - ri ** 4) / 4;
  const sign = Math.sign(theta);
  const ang = Math.abs(theta);
  /* Half-plane x >= a cut from a disk of radius r: exact zeroth, first and second moments. */
  const disk = (r, a) => {
    if (r === 0 || a >= r) return [0, 0, 0];
    if (a <= -r) return [pi * r * r, 0, pi * r ** 4 / 4];
    const y = Math.sqrt(Math.max(0, r * r - a * a));
    const q = Math.acos(a / r);
    return [r * r * q - a * y, 2 * y ** 3 / 3, (r ** 4 * q + a * y * (r * r - 2 * a * a)) / 4];
  };
  const ann = (a) => {
    const o = disk(ro, a);
    const i = disk(ri, a);
    return o.map((x, j) => x - i[j]);
  };
  function contact(beta) {
    const slope = k * beta;
    const mean = P / A;
    if (P === 0) return { force: 0, moment: 0, minPressure: 0, maxPressure: 0, contactArea: 0, fullContact: false };
    if (mean >= slope * ro) return { force: P, moment: slope * I, minPressure: mean - slope * ro, maxPressure: mean + slope * ro, contactArea: A, fullContact: true };
    let lo = -ro;
    let hi = ro;
    for (let j = 0; j < 56; j += 1) {
      const a = (lo + hi) / 2;
      const [A0, A1] = ann(a);
      if (slope * (A1 - a * A0) > P) lo = a; else hi = a;
    }
    const a = (lo + hi) / 2;
    const [A0, A1, A2] = ann(a);
    return { force: slope * (A1 - a * A0), moment: slope * (A2 - a * A1), minPressure: 0, maxPressure: slope * (ro - a), contactArea: A0, fullContact: false };
  }
  let beta = 0;
  let M = 0;
  let q = contact(0);
  let flange = theta;
  let rod = theta;
  if (P > 0 && Kr > 0) {
    let lo = 0;
    let hi = ang;
    for (let j = 0; j < 56; j += 1) {
      const b = (lo + hi) / 2;
      const v = contact(b);
      if (b + v.moment * (1 / Kf + 1 / Kr) > ang) hi = b; else lo = b;
    }
    beta = (lo + hi) / 2;
    q = contact(beta);
    M = sign * q.moment;
    flange = theta - M / Kf;
    rod = M / Kr;
  }
  if (P === 0) {
    rod = Kr > 0 ? 0 : theta;
    beta = Kr > 0 ? ang : 0;
  }
  return Object.freeze({
    ...q,
    moment: M,
    flangeSlope: flange,
    rodSlope: rod,
    relativeTilt: sign * beta,
    angleResidual: flange - rod - sign * beta,
    forceResidual: q.force - P,
    contactFraction: q.contactArea / A,
  });
}
