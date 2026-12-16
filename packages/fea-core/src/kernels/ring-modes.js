import { fail } from '../errors.js';

/**
 * PU-A1 reduced carrier ring: an inextensional thin ring of mean radius rm,
 * wall t and effective axial width B, described by Fourier modes n = 2..nmax.
 *
 * Two kernels, both from PU-A1 R10 (3D_Converters PR460,
 * converters/engineering-calculations/supports/pu-a1-r10.html):
 *
 *  - `ringModeStiffness` copies the modal stiffness in ringFeedback():
 *      k_n = pi * (E*I*(n^2-1)^2 / rm^3 + dp*B*(n^2-1)),  I = B*t^3/12,
 *    for the cosine and sine shape of each mode.
 *  - `ringContactResponse` copies the local ring part of carrierAudit():
 *    Fourier coefficients of the contact forces, modal bending moment, hoop
 *    force and radial displacement, sampled on max(360, 8*nmax) angles.
 *
 * Changed from the source: SI names and units, loads given as radial and
 * tangential forces on the ring (PU-A1 passes assembly contacts and negates
 * them), refusals with named codes, and the signed inner-surface hoop stress
 * at the first sample angle reported as `innerHoopAtFirstSample` (PR460's
 * steel-ring benchmark captured the same expression with an instrumented copy).
 * The pressure membrane stress and the global beam screen stay in the app.
 *
 * Units (SI): radius, wall, width m; E Pa; pressures Pa; forces N; ring
 * moment N*m; displacements m; stresses Pa.
 */

function requirePositive(name, v) {
  if (!Number.isFinite(v)) fail(`Ring input ${name} must be a finite number.`, 'RING_INPUT_MISSING', { name, value: v ?? null });
  if (!(v > 0)) fail(`Ring input ${name} must be positive.`, 'RING_INPUT_INVALID', { name, value: v });
}

function requireRing({ outerRadius, wall, width, youngModulus, harmonics, internalPressure, externalPressure }) {
  requirePositive('outerRadius', outerRadius);
  requirePositive('wall', wall);
  requirePositive('width', width);
  requirePositive('youngModulus', youngModulus);
  if (!(wall < outerRadius)) fail('Ring wall must be thinner than the outer radius.', 'RING_INPUT_INVALID', { outerRadius, wall });
  if (!Number.isInteger(harmonics) || harmonics < 4 || harmonics > 128) fail('Ring harmonics must be an integer from 4 to 128.', 'RING_INPUT_INVALID', { harmonics: harmonics ?? null });
  for (const [name, v] of [['internalPressure', internalPressure], ['externalPressure', externalPressure]]) {
    if (!Number.isFinite(v)) fail(`Ring input ${name} must be given (enter 0 for none).`, 'RING_INPUT_MISSING', { name, value: v ?? null });
    if (v < 0) fail(`Ring input ${name} must not be negative.`, 'RING_INPUT_INVALID', { name, value: v });
  }
}

/** Modal stiffness of the reduced ring (ringFeedback). Requires internal >= external pressure. */
export function ringModeStiffness(ring) {
  requireRing(ring);
  const { outerRadius: R, wall: t, width: B, youngModulus: E, harmonics: nmax, internalPressure: p, externalPressure: o } = ring;
  if (p < o) fail('Ring mode stiffness needs internal pressure at least the external pressure.', 'RING_INPUT_INVALID', { internalPressure: p, externalPressure: o });
  const rm = R - t / 2;
  const I = B * t ** 3 / 12;
  const modes = [];
  for (let n = 2; n <= nmax; n += 1) {
    const k = Math.PI * (E * I * (n * n - 1) ** 2 / rm ** 3 + (p - o) * B * (n * n - 1));
    modes.push(Object.freeze({ n, sin: false, k }), Object.freeze({ n, sin: true, k }));
  }
  return Object.freeze(modes);
}

/**
 * Local response of the reduced ring to concentrated forces.
 * @param {object} ring  outerRadius, wall, width, youngModulus, harmonics, internalPressure, externalPressure
 * @param {{angle:number, radial:number, tangential:number}[]} loads  angle rad from +x; radial N (+ outward); tangential N (+ along increasing angle)
 */
export function ringContactResponse(ring, loads) {
  requireRing(ring);
  if (!Array.isArray(loads) || loads.length === 0) fail('Ring loads must be a non-empty list.', 'RING_INPUT_MISSING', { loads: loads ?? null });
  for (const [i, q] of loads.entries()) {
    if (![q?.angle, q?.radial, q?.tangential].every(Number.isFinite)) fail('Each ring load needs a finite angle, radial and tangential force.', 'RING_INPUT_MISSING', { index: i });
  }
  const pi = Math.PI;
  const { outerRadius: R, wall: t, width: B, youngModulus: E, harmonics: nmax, internalPressure, externalPressure } = ring;
  const rm = R - t / 2;
  const force = [0, 0];
  let torque = 0;
  const ld = loads.map((q) => {
    const a = q.angle;
    const qr = q.radial;
    const qt = q.tangential;
    force[0] += qr * Math.cos(a) - qt * Math.sin(a);
    force[1] += qr * Math.sin(a) + qt * Math.cos(a);
    torque += R * qt;
    return { a, qr, qt };
  });
  const ar = B * t;
  const ir = B * t ** 3 / 12;
  const z = ir / (t / 2);
  const n0 = ld.reduce((s, q) => s + q.qr, 0) / (2 * pi);
  const dp = internalPressure - externalPressure;
  const modes = [];
  for (let n = 2; n <= nmax; n += 1) {
    let rc = 0;
    let rs = 0;
    let tc = 0;
    let ts = 0;
    for (const q of ld) {
      const a = n * q.a;
      rc += q.qr * Math.cos(a) / pi;
      rs += q.qr * Math.sin(a) / pi;
      tc += q.qt * Math.cos(a) / pi;
      ts += q.qt * Math.sin(a) / pi;
    }
    const geometric = dp > 0 ? dp * B * rm ** 3 / (E * ir * (n * n - 1)) : 0;
    const mc0 = rm * (rc - ts / n) / (n * n - 1);
    const ms0 = rm * (rs + tc / n) / (n * n - 1);
    const mc = mc0 / (1 + geometric);
    const ms = ms0 / (1 + geometric);
    modes.push({
      n,
      mc: mc0,
      ms: ms0,
      nc: rc - n * n * mc0 / rm,
      ns: rs - n * n * ms0 / rm,
      wc: mc * rm * rm / (E * ir * (n * n - 1)),
      ws: ms * rm * rm / (E * ir * (n * n - 1)),
      pressureStiffnessRatio: geometric,
    });
  }
  let wmin = Infinity;
  let wmax = -Infinity;
  let bmax = 0;
  let peak = 0;
  let thetaPeak = 0;
  let firstInner = null;
  const sample = Math.max(360, 8 * nmax);
  const w = [];
  for (let i = 0; i < sample; i += 1) {
    const a = 2 * pi * i / sample;
    let M = 0;
    let N = n0;
    let W = 0;
    for (const v of modes) {
      const co = Math.cos(v.n * a);
      const si = Math.sin(v.n * a);
      M += v.mc * co + v.ms * si;
      N += v.nc * co + v.ns * si;
      W += v.wc * co + v.ws * si;
    }
    w.push(W);
    wmin = Math.min(wmin, W);
    wmax = Math.max(wmax, W);
    bmax = Math.max(bmax, Math.abs(M));
    const stress = Math.max(Math.abs(N / ar + M / z), Math.abs(N / ar - M / z));
    if (stress > peak) {
      peak = stress;
      thetaPeak = a;
    }
    if (i === 0) firstInner = N / ar - M / z;
  }
  let dmin = Infinity;
  let dmax = -Infinity;
  for (let i = 0; i < sample / 2; i += 1) {
    const d = w[i] + w[i + sample / 2];
    dmin = Math.min(dmin, d);
    dmax = Math.max(dmax, d);
  }
  return Object.freeze({
    force,
    torque,
    membraneForce: n0,
    peakRingMoment: bmax,
    peakContactHoop: peak,
    peakAngle: thetaPeak,
    innerHoopAtFirstSample: firstInner,
    radialMin: wmin,
    radialMax: wmax,
    diameterSpread: dmax - dmin,
    samples: sample,
    n2: Object.freeze({ ...modes[0] }),
  });
}
