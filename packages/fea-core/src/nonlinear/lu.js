import { fail } from '../errors.js';

/**
 * Dense LU factorization with partial pivoting, used by the nonlinear driver.
 *
 * Contact tangents with friction are nonsymmetric (the friction cap depends
 * on the normal displacement), so the phase 1 Cholesky / CG paths, which
 * assume symmetry, are never used for them. Phase 2 models are small; a
 * sparse LU is left for when a measured case needs it.
 *
 * A pivot below `relativePivotTolerance` times the largest matrix entry is a
 * singular tangent: the step fails and the driver cuts back. No artificial
 * stiffness is added.
 */
export function luSolve(matrix, rhs, { relativePivotTolerance = 1e-13 } = {}) {
  const n = rhs.length;
  if (!Array.isArray(matrix) || matrix.length !== n) fail('LU matrix size does not match the right-hand side.', 'LU_INPUT_INVALID', { rows: matrix?.length ?? null, n });
  const a = matrix.map((row) => Float64Array.from(row));
  const b = Float64Array.from(rhs);
  let scale = 0;
  for (const row of a) for (const v of row) scale = Math.max(scale, Math.abs(v));
  if (!Number.isFinite(scale)) fail('Tangent matrix holds a non-finite entry.', 'LU_NOT_FINITE');
  const floor = relativePivotTolerance * scale;
  for (let k = 0; k < n; k += 1) {
    let p = k;
    let m = Math.abs(a[k][k]);
    for (let i = k + 1; i < n; i += 1) {
      const v = Math.abs(a[i][k]);
      if (v > m) { m = v; p = i; }
    }
    if (!(m > floor)) fail('Tangent matrix is singular at this state.', 'LU_SINGULAR', { equation: k, pivot: m, scale });
    if (p !== k) {
      [a[p], a[k]] = [a[k], a[p]];
      [b[p], b[k]] = [b[k], b[p]];
    }
    const rowK = a[k];
    const pivot = rowK[k];
    for (let i = k + 1; i < n; i += 1) {
      const f = a[i][k] / pivot;
      if (f === 0) continue;
      const rowI = a[i];
      rowI[k] = 0;
      for (let j = k + 1; j < n; j += 1) rowI[j] -= f * rowK[j];
      b[i] -= f * b[k];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i -= 1) {
    let s = b[i];
    const row = a[i];
    for (let j = i + 1; j < n; j += 1) s -= row[j] * x[j];
    x[i] = s / row[i];
  }
  return x;
}
