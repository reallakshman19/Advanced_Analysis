import { fail } from './errors.js';
import { compareAscii, indexOf } from './dof-map.js';
import { assembleSparseSymmetric } from './linear-solve/sparse-matrix.js';

/**
 * Deterministic global assembly.
 *
 * Adapted from src/core/linear-fea-solver/assembly.js (advanced_analysis
 * 11eca8e). Kept from the source: every contribution becomes a
 * (row, col, value, tag) triplet; triplets are sorted by (row, col, tag) and
 * duplicates summed in that order, so the assembled matrix does not depend on
 * input order; the assembled matrix must be symmetric to 1e-9 normalised.
 * Changed: element blocks are any size and use the element's declared DOF
 * set per node instead of a fixed 12x12 frame layout, and the LFEA sealed
 * record checks are replaced by `requireModel`.
 */

export const SYMMETRY_TOLERANCE = 1e-9;

export function assembleSystem(model, dofMap) {
  const n = dofMap.dofCount;
  const triplets = [];
  const elementLoad = new Array(n).fill(0);

  const elements = [...model.elements].sort((a, b) => compareAscii(a.id, b.id));
  for (const element of elements) {
    const indices = [];
    for (const nodeId of element.nodes) {
      for (const dof of element.dofs) indices.push(indexOf(dofMap, nodeId, dof));
    }
    const size = indices.length;
    for (let row = 0; row < size; row += 1) {
      if (element.load) elementLoad[indices[row]] += element.load[row];
      for (let col = 0; col < size; col += 1) {
        const value = element.stiffness[row * size + col];
        if (value === 0) continue;
        triplets.push({ row: indices[row], col: indices[col], value, tag: `ELEMENT:${element.id}` });
      }
    }
  }

  model.springs.forEach((spring, i) => {
    if (spring.k === 0) return;
    const index = indexOf(dofMap, spring.node, spring.dof);
    triplets.push({ row: index, col: index, value: spring.k, tag: `SPRING:${String(i).padStart(6, '0')}` });
  });

  const summed = sortAndSumTriplets(triplets);
  const symmetryResidual = symmetryResidualOf(summed);
  if (symmetryResidual > SYMMETRY_TOLERANCE) {
    fail(
      `Assembled stiffness is not symmetric (worst normalised asymmetry ${symmetryResidual}).`,
      'ASSEMBLY_ASYMMETRIC',
      { symmetryResidual },
    );
  }

  return Object.freeze({
    n,
    triplets: Object.freeze(summed.map((t) => Object.freeze(t))),
    elementLoad,
    symmetryResidual,
    tripletCount: summed.length,
    lowerTriangleNonzeroCount: summed.filter((t) => t.row >= t.col && t.value !== 0).length,
  });
}

export function sortAndSumTriplets(triplets) {
  const ordered = [...triplets].sort((left, right) => {
    if (left.row !== right.row) return left.row - right.row;
    if (left.col !== right.col) return left.col - right.col;
    return compareAscii(left.tag, right.tag);
  });
  const summed = [];
  for (const triplet of ordered) {
    const last = summed[summed.length - 1];
    if (last !== undefined && last.row === triplet.row && last.col === triplet.col) last.value += triplet.value;
    else summed.push({ row: triplet.row, col: triplet.col, value: triplet.value });
  }
  return summed;
}

function symmetryResidualOf(triplets) {
  const entries = new Map(triplets.map((t) => [`${t.row}:${t.col}`, t.value]));
  let worst = 0;
  for (const t of triplets) {
    if (t.row === t.col) continue;
    const reflected = entries.get(`${t.col}:${t.row}`) ?? 0;
    const scale = Math.max(Math.abs(t.value), Math.abs(reflected), 1);
    worst = Math.max(worst, Math.abs(t.value - reflected) / scale);
  }
  return worst;
}

/** Dense row-major n*n matrix from summed triplets (dense backend and checks). */
export function denseFromTriplets(n, triplets) {
  const K = new Array(n * n).fill(0);
  for (const t of triplets) K[t.row * n + t.col] = t.value;
  return K;
}

/** Lower-triangle Map-row sparse matrix, the storage the copied sparse solvers use. */
export function sparseFromTriplets(n, triplets) {
  const contributions = [];
  for (const t of triplets) {
    if (t.row < t.col || t.value === 0) continue;
    if (t.row === t.col) contributions.push({ indices: [t.row], localMatrix: [[t.value]] });
    else contributions.push({ indices: [t.row, t.col], localMatrix: [[0, t.value], [t.value, 0]] });
  }
  const assembled = assembleSparseSymmetric(n, contributions);
  return Object.freeze({
    size: assembled.size,
    rows: Object.freeze(assembled.rows.map((row) => Object.freeze(new Map([...row].filter((e) => e[1] !== 0))))),
  });
}

/** K*u from summed triplets, full (both triangles stored). */
export function multiplyTriplets(n, triplets, vector) {
  const out = new Array(n).fill(0);
  for (const t of triplets) out[t.row] += t.value * vector[t.col];
  return out;
}
