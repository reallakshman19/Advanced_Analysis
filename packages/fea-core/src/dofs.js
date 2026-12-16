/**
 * Degrees of freedom and units for fea-core.
 *
 * The library is 3D. Every node lives in one right-handed global frame and
 * can carry any subset of the six global DOFs below. Each element declares
 * which DOFs its nodes carry, so a 2D model is a 3D model whose nodes carry
 * fewer DOFs, not a separate 2D solver (owner decision, 16 December 2026).
 *
 * DOF order and names follow advanced_analysis's linear-fea-contract
 * (`DOF_ORDER` in src/core/linear-fea-contract/conventions.js), copied here as
 * data so this package imports nothing outside packages/fea-core.
 */

export const DOF_ORDER = Object.freeze(['UX', 'UY', 'UZ', 'RX', 'RY', 'RZ']);

export const TRANSLATION_DOFS = Object.freeze(['UX', 'UY', 'UZ']);
export const ROTATION_DOFS = Object.freeze(['RX', 'RY', 'RZ']);

/** Common per-node DOF sets. Elements may also declare any other subset. */
export const DOF_SETS = Object.freeze({
  FRAME_3D: Object.freeze(['UX', 'UY', 'UZ', 'RX', 'RY', 'RZ']),
  SHELL_5: Object.freeze(['UX', 'UY', 'UZ', 'RX', 'RY']),
  TRUSS_3D: Object.freeze(['UX', 'UY', 'UZ']),
  PLANE_FRAME_XY: Object.freeze(['UX', 'UY', 'RZ']),
  PLANE_XY: Object.freeze(['UX', 'UY']),
});

/**
 * Units inside the library are SI: m, N, Pa, rad, N*m. Model records carry no
 * unit strings beyond this one declaration; adapters convert once at the
 * boundary (PU-A1 and CL-A1 work in N, mm, MPa).
 */
export const UNIT_SYSTEM = 'SI';
export const UNITS = Object.freeze({
  length: 'm',
  force: 'N',
  moment: 'N*m',
  stress: 'Pa',
  angle: 'rad',
});

export function dofRank(dof) {
  return DOF_ORDER.indexOf(dof);
}

export function isDof(dof) {
  return DOF_ORDER.includes(dof);
}
