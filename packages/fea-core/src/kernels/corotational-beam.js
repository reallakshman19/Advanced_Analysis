import { fail } from '../errors.js';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

const point3 = (p) => Array.isArray(p) && p.length === 3 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]);
const positive = (v) => Number.isFinite(v) && v > 0;

/** Fast test for valid beam inputs; refuseBeamInputs names the problem. */
function beamInputsValid(start, end, restLength, restAngle, E, A, I, depth) {
  return point3(start) && point3(end) && positive(restLength) && positive(E) && positive(A) && positive(I) && positive(depth) && Number.isFinite(restAngle);
}

function refuseBeamInputs({ start, end, restLength, restAngle, E, A, I, depth }) {
  if (!Array.isArray(start) || start.length !== 3 || !start.every(Number.isFinite)) fail('Beam start must be [x, y, rotation].', 'BEAM_INPUT_INVALID', { start: start ?? null });
  if (!Array.isArray(end) || end.length !== 3 || !end.every(Number.isFinite)) fail('Beam end must be [x, y, rotation].', 'BEAM_INPUT_INVALID', { end: end ?? null });
  for (const [name, v] of Object.entries({ restLength, E, A, I, depth })) {
    if (!Number.isFinite(v)) fail(`Beam input ${name} must be given.`, 'BEAM_INPUT_MISSING', { name, value: v ?? null });
    if (!(v > 0)) fail(`Beam input ${name} must be positive.`, 'BEAM_INPUT_INVALID', { name, value: v });
  }
  if (!Number.isFinite(restAngle)) fail('Beam input restAngle must be given.', 'BEAM_INPUT_MISSING', { name: 'restAngle' });
}

/**
 * Planar corotational Euler-Bernoulli beam: the beam-stiffness kernel PU-A1
 * uses for the U-bolt rod and the flexible M1 member.
 *
 * Arithmetic copied from PU-A1 R10 beam(a, b, e) (3D_Converters PR460,
 * converters/engineering-calculations/supports/pu-a1-r10.html): the chord
 * carries the rigid rotation, end rotations are measured from the rotated
 * chord, axial force N = E*A*(l - L)/L and end moments
 * m1 = E*I/L*(4p + 2q), m2 = E*I/L*(2p + 4q). Changed: SI names, an input
 * object and refusals with named codes.
 *
 * Positions are current coordinates, not displacements: start/end =
 * [x, y, rotation] in m and rad. restAngle is the initial chord angle (rad).
 * `force` is the internal force vector [fx_i, fy_i, m_i, fx_j, fy_j, m_j]
 * (N, N*m) that enters F_int; `energy` is the strain energy (J); `stress`
 * is PU-A1's combined fibre/shear screen value (Pa) using `depth`.
 */
export function corotationalBeam2D({ start, end, restLength, restAngle, E, A, I, depth }) {
  if (!beamInputsValid(start, end, restLength, restAngle, E, A, I, depth)) refuseBeamInputs({ start, end, restLength, restAngle, E, A, I, depth });
  const a = start;
  const b = end;
  const L = restLength;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l = Math.hypot(dx, dy);
  if (!(l > 0)) fail('Beam ends coincide.', 'BEAM_INPUT_INVALID', { start, end });
  const c = dx / l;
  const s = dy / l;
  const ang = Math.atan2(dy, dx);
  const p = wrap(a[2] - (ang - restAngle));
  const q = wrap(b[2] - (ang - restAngle));
  const N = E * A * (l - L) / L;
  const m1 = E * I / L * (4 * p + 2 * q);
  const m2 = E * I / L * (2 * p + 4 * q);
  const V = (m1 + m2) / l;
  const fx = N * c + V * s;
  const fy = N * s - V * c;
  const d = depth;
  return Object.freeze({
    force: [-fx, -fy, m1, fx, fy, m2],
    N,
    V,
    m1,
    m2,
    energy: 0.5 * N * (l - L) + 0.5 * (m1 * p + m2 * q),
    stress: Math.hypot(
      Math.max(Math.abs(N / A + m1 * d / (2 * I)), Math.abs(N / A - m1 * d / (2 * I)), Math.abs(N / A + m2 * d / (2 * I)), Math.abs(N / A - m2 * d / (2 * I))),
      Math.sqrt(3) * 4 * V / (3 * A),
    ),
  });
}
