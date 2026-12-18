/**
 * fea-core adapter for CL-A1's continuum solvers (N, mm, MPa).
 *
 * These are the solvers the FEA Benchmark Workbench (3D_Converters PR465)
 * runs: closed annulus, split ring halves, guided normal contact, rotational
 * and combined (rotation plus axial) Coulomb slip, local strip and the
 * parametric joint (hole, fillet, elastic pin). They are ported from CL-A1
 * at 3D_Converters main aec1e39 with two changes:
 *  - the Q4 element and the Jacobi PCG come from fea-core
 *    (src/elements/q4-plane.js, src/linear-solve/jacobi-pcg.js);
 *  - both friction return maps are fea-core's one friction kernel
 *    (src/kernels/friction-return.js).
 * Everything else (meshes, contact, Newton, cap iteration, outputs) is
 * CL-A1's code unchanged, with refusals as FeaCoreErrors (code CL_A1_REFUSED).
 *
 * Units stay N, mm, MPa inside this adapter: CL-A1's convergence references
 * (for example max(1, |f|, bolt and contact forces)) are written in those
 * units, so converting to SI would change when iterations stop.
 */
import { fail } from '../../src/errors.js';
import { solveAnnulus } from './annulus.js';
import { solveSplit } from './split.js';
import { solveContact } from './contact.js';
import { solveFriction } from './friction.js';
import { solveVector } from './vector-friction.js';
import { solveLocal } from './local.js';
import { solveJoint } from './joint.js';

export { validateAnnulus, solveAnnulus } from './annulus.js';
export { validateSplit, solveSplit } from './split.js';
export { validateContact, solveContact } from './contact.js';
export { validateFriction, frictionReturn, solveFriction } from './friction.js';
export { validateVector, vectorReturn, solveVector, TANGENT_CONVENTIONS } from './vector-friction.js';
export { validateLocal, solveLocal } from './local.js';
export { validateJoint, meshJoint } from './joint-geometry.js';
export { solveJoint } from './joint.js';

/** Workbench solver ids (PR465 catalog `solver` field) to the solver each runs. */
const SOLVERS = Object.freeze({
  'cl-pressure': solveAnnulus,
  'cl-split': solveSplit,
  'cl-normal': solveContact,
  'cl-rotation': solveFriction,
  'cl-combined': solveVector,
  'cl-local': solveLocal,
  'cl-joint': solveJoint,
});
export const CL_A1_SOLVERS = Object.freeze(Object.keys(SOLVERS));

export function runClA1(kind, input) {
  const solve = SOLVERS[kind];
  if (!solve) fail(`Unknown CL-A1 solver '${kind}'.`, 'CL_A1_SOLVER_UNKNOWN', { kind, known: CL_A1_SOLVERS });
  return solve(input);
}
