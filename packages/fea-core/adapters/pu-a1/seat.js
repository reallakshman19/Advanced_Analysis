import { condensedSeatCompliance } from '../../src/kernels/seat-compliance.js';

/**
 * PU-A1 coupled seat option (SI): which seat law the U-bolt model uses.
 *
 * Ported from PU-A1 R10 seatAxialCompliance() (3D_Converters PR460 head
 * beb1680, converters/engineering-calculations/supports/pu-a1-r10.html).
 * Same options, same order of checks and the same refusal words, so a case
 * R10 runs on its reference seat runs on it here too. The strip and annulus
 * arithmetic is fea-core's condensedSeatCompliance().
 *
 * Returns
 *  - null when no coupled seat is selected (the unilateral rigid seat);
 *  - { active: false, reason } when one is selected but its inputs are
 *    missing or unsupported (R10 keeps the reference seat and warns);
 *  - { active: true, compliance, seat, ... } otherwise, with `progressive`
 *    and `initialTilt` (rad, per leg) for the progressive inclined seat.
 */
export const COUPLED_SEAT_OPTIONS = Object.freeze(['Coupled axial compliance', 'Progressive inclined seat']);

const SCOPE = Object.freeze({
  coupled: 'Reduced transverse strip and compression-only annulus statically condensed to work-conjugate axial rod-end compliance; no resolved 3D bearing or capacity credit.',
  progressive: 'Progressive elastic annular seating with explicit signed initial inclination, first-touch axial reference, and load-dependent axial displacement; small-angle reduced strip only; no 3D bearing or capacity credit.',
});

const positive = (x) => Number.isFinite(x) && x > 0;

export function uboltSeatCompliance(cfg) {
  const g = cfg.geometry;
  const mat = cfg.materials;
  const s = g.section;
  const progressive = mat.seatCoupling === COUPLED_SEAT_OPTIONS[1];
  if (mat.seatCoupling !== COUPLED_SEAT_OPTIONS[0] && !progressive) return null;
  const refuse = (reason) => ({ active: false, reason });
  const tilt = mat.seatTiltDeg;
  if (progressive && !tilt.every((v) => Number.isFinite(v) && Math.abs(v) <= 5)) return refuse('Enter both signed initial bearing inclinations within the reduced small-angle domain (±5 degrees); zero must be explicit.');
  if (g.memberModel !== 'Flexible beam' || !s) return refuse('Flexible M1 and section data are required for local seat compliance.');
  const { b, tw, tf, r1 } = s;
  const dh = g.rodDiameter + g.holeExtra;
  const washer = g.washersPerLeg > 0;
  const foot = washer ? g.washerOD : g.nutFace;
  const bore = washer ? Math.max(dh, g.washerID) : dh;
  const nutEnvelope = 2 * Math.max(g.nutAF, g.nutsPerLeg === 2 ? g.locknutAF : 0) / Math.sqrt(3);
  const lever = Math.max(g.rootAllow, r1) + g.edge + Math.max(foot, nutEnvelope) / 2;
  const xc = tw + lever;
  const width = Math.min(foot, b);
  const ri = bore / 2;
  const ro = foot / 2;
  const Kr = mat.transverseK;
  const k = mat.transverseSeatK;
  const footprintOk = ro > ri && xc - ro >= tw && xc + ro <= b && xc - dh / 2 >= tw && xc + dh / 2 <= b;
  if (![dh, foot, bore, tf, tw, lever, width, mat.memberE, k].every(positive) || !Number.isFinite(Kr) || Kr < 0 || !footprintOk) return refuse('Explicit positive strip/seat properties and full supported annulus are required.');
  const seat = Object.freeze({ lever, EI: mat.memberE * width * tf ** 3 / 12, rodRotationalStiffness: Kr, foundationModulus: k, innerRadius: ri, outerRadius: ro });
  let condensed;
  try {
    condensed = condensedSeatCompliance(seat);
  } catch (err) {
    return refuse(err.code === 'SEAT_COMPLIANCE_INVALID' ? 'Nonpositive or invalid condensed axial compliance.' : 'Unit-force annular contact solution unavailable.');
  }
  return Object.freeze({
    active: true,
    ...(progressive ? { progressive: true, initialTilt: Object.freeze(tilt.map((v) => v * Math.PI / 180)) } : {}),
    ...condensed,
    seat,
    width,
    scope: progressive ? SCOPE.progressive : SCOPE.coupled,
  });
}
