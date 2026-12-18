/**
 * fea-core public entry point: linear static core (phase 1), nonlinear
 * kernels and driver (phase 2), staged path driver for app adapters (phase 3),
 * coupled seat compliance kernel (phase 3b), plane Q4 element and Jacobi
 * PCG for the CL-A1 continuum adapter (phase 3c).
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
export { Q4_PLANE, Q4_GAUSS, material as q4Material, shape as q4Shape, stress as q4Stress } from './elements/q4-plane.js';
export { jacobiPcg } from './linear-solve/jacobi-pcg.js';
export { FRICTION_ALGORITHM, FRICTION_STATES, frictionReturn, penaltyCoulomb1D } from './kernels/friction-return.js';
export { annularSeat } from './kernels/annular-seat.js';
export { condensedSeatCompliance, progressiveSeatProfile, progressiveSeatDisplacement } from './kernels/seat-compliance.js';
export { ringModeStiffness, ringContactResponse } from './kernels/ring-modes.js';
export { corotationalBeam2D } from './kernels/corotational-beam.js';
export { luSolve } from './nonlinear/lu.js';
export { NONLINEAR_ENGINE, NONLINEAR_DEFAULTS, RUN_STATUS, solveNonlinearStatic, prepareNonlinearModel, createCheckpoint, readCheckpoint } from './nonlinear/driver.js';
export { stableStringify, fnv1a } from './nonlinear/checkpoint-codec.js';
export { PATH_DRIVER, PATH_DEFAULTS, newtonSolve, groupedTangent, solveActiveSet, solveStagedPath } from './nonlinear/path-driver.js';
