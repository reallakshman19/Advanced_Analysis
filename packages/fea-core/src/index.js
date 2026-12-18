/**
 * fea-core public entry point (phase 1: linear static core).
 *
 * Everything a caller needs is exported here. Modules under linear-solve/
 * are the copied sparse/dense primitives and are exported for checks only.
 */
export { FeaCoreError } from './errors.js';
export { DOF_ORDER, DOF_SETS, TRANSLATION_DOFS, ROTATION_DOFS, UNIT_SYSTEM, UNITS } from './dofs.js';
export { NODE_ORDERING_RULE, buildDofMap, indexOf, hasDof } from './dof-map.js';
export { requireModel } from './model.js';
export { assembleSystem, SYMMETRY_TOLERANCE } from './assembly.js';
export { BACKENDS, SCALING_ID } from './factorize.js';
export { ENGINE, DEFAULT_SOLVER_SETTINGS, solveLinearStatic, valueAt } from './solve.js';
export { connectedComponents, detectFloatingComponents } from './mechanism.js';
export {
  frameLocalStiffness,
  frameTransformationMatrix,
  transformStiffnessToGlobal,
  localAxes,
  frameGlobalStiffness,
  frame3dElement,
  planeFrameXYElement,
} from './elements/frame3d.js';
