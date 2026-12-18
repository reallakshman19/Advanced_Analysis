import { DOF_SETS } from '../src/index.js';

export const FRAME = DOF_SETS.FRAME_3D;

export function fixedSupports(node, dofs = FRAME) {
  return dofs.map((dof) => ({ node, dof, value: 0 }));
}

/** 3D axial bar (truss) element in global axes, DOFs UX, UY, UZ per node. */
export function trussElement({ id, nodeI, nodeJ, nodes, EA }) {
  const a = nodes.find((n) => n.id === nodeI).xyz;
  const b = nodes.find((n) => n.id === nodeJ).xyz;
  const d = b.map((v, i) => v - a[i]);
  const L = Math.hypot(...d);
  const c = d.map((v) => v / L);
  const k = EA / L;
  const stiffness = new Array(36).fill(0);
  for (let i = 0; i < 3; i += 1) {
    for (let j = 0; j < 3; j += 1) {
      const v = k * c[i] * c[j];
      stiffness[i * 6 + j] = v;
      stiffness[(i + 3) * 6 + (j + 3)] = v;
      stiffness[i * 6 + (j + 3)] = -v;
      stiffness[(i + 3) * 6 + j] = -v;
    }
  }
  return { id, nodes: [nodeI, nodeJ], dofs: DOF_SETS.TRUSS_3D, stiffness };
}

export function relDiff(a, b, floor = 1e-300) {
  return Math.abs(a - b) / Math.max(Math.abs(b), floor);
}
