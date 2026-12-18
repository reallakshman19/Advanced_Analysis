import { fail } from './errors.js';
import { applyDiagonalScalingToMatrix as scaleSparse } from './linear-solve/diagonal-scaling.js';
import { estimateConditionNumber } from './linear-solve/condition-estimate.js';
import { sparseCholeskyFactorize, sparseCholeskySolve } from './linear-solve/sparse-cholesky.js';
import { sparseLdltFactorize, sparseLdltSolve } from './linear-solve/sparse-ldlt.js';
import { choleskyDecompose, ldltDecompose, solveCholesky, solveLdlt } from './linear-solve/dense.js';

/**
 * Factorisation of the free-free stiffness, adapted from
 * src/core/linear-fea-solver/factorization.js (advanced_analysis 11eca8e).
 *
 * Kept from the source, unchanged in behaviour:
 * - `1/sqrt(Kii)` diagonal scaling before factorisation, factors retained;
 * - Cholesky first; LDLT only to classify a matrix that is not SPD;
 * - a near-zero pivot or a negative pivot is refused with the node and DOF
 *   it belongs to; nothing is regularised and neither backend falls back to
 *   the other;
 * - sparse uses the Map-row sparse Cholesky / pivoted LDLT, dense keeps the
 *   reference dense implementation for equivalence checks.
 */

export const BACKENDS = Object.freeze({ SPARSE: 'SPARSE_DIRECT_CHOLESKY_LDLT_V1', DENSE: 'DENSE_DIRECT_CHOLESKY_LDLT_V1' });
export const SCALING_ID = 'DIAGONAL_ENERGY_SCALING_V1';

/**
 * @param {object} args
 * @param {'SPARSE_DIRECT_CHOLESKY_LDLT_V1'|'DENSE_DIRECT_CHOLESKY_LDLT_V1'} args.backend
 * @param {object} [args.sparseFree] Lower-triangle Map-row free matrix (sparse backend).
 * @param {number[]} [args.denseFree] Row-major m*m free matrix (dense backend).
 * @param {number} args.m Free DOF count.
 * @param {number} args.nearZeroPivotTolerance
 * @param {(freeIndex:number) => {node:string, dof:string}} args.describe Maps a free index to its node/DOF.
 */
export function factorizeFree({ backend, sparseFree, denseFree, m, nearZeroPivotTolerance, describe }) {
  if (backend === BACKENDS.SPARSE) return factorizeSparse({ sparseFree, m, nearZeroPivotTolerance, describe });
  if (backend === BACKENDS.DENSE) return factorizeDense({ denseFree, m, nearZeroPivotTolerance, describe });
  return fail(`Backend ${backend} is not supported.`, 'SOLVER_BACKEND_UNSUPPORTED', { backend });
}

function scaleFactorsFromDiagonal(diagonal) {
  return diagonal.map((d) => (d > 0 ? 1 / Math.sqrt(d) : 1));
}

function factorizeDense({ denseFree, m, nearZeroPivotTolerance, describe }) {
  const factors = scaleFactorsFromDiagonal(Array.from({ length: m }, (_, i) => denseFree[i * m + i]));
  const scaled = new Array(m * m);
  for (let r = 0; r < m; r += 1) for (let c = 0; c < m; c += 1) scaled[r * m + c] = factors[r] * denseFree[r * m + c] * factors[c];

  const cholesky = choleskyDecompose(scaled, m);
  if (cholesky.success) {
    const pivots = Array.from({ length: m }, (_, i) => cholesky.L[i * m + i] ** 2);
    return finish({ backend: BACKENDS.DENSE, kind: 'CHOLESKY', factors, pivots, solveScaled: (rhs) => solveCholesky(cholesky.L, m, rhs), conditionMethod: 'PIVOT_MAGNITUDE_RATIO_V1' });
  }
  const ldlt = ldltDecompose(scaled, m, nearZeroPivotTolerance);
  if (ldlt.firstBadPivotIndex !== null) failNearZeroPivot(describe(ldlt.firstBadPivotIndex), ldlt.D[ldlt.firstBadPivotIndex]);
  if (ldlt.negativePivotCount > 0) failIndefinite(ldlt.D, null, describe);
  return finish({ backend: BACKENDS.DENSE, kind: 'LDLT', factors, pivots: ldlt.D, solveScaled: (rhs) => solveLdlt(ldlt.L, ldlt.D, m, rhs), conditionMethod: 'PIVOT_MAGNITUDE_RATIO_V1' });
}

function factorizeSparse({ sparseFree, m, nearZeroPivotTolerance, describe }) {
  const factors = scaleFactorsFromDiagonal(Array.from({ length: m }, (_, i) => sparseFree.rows[i].get(i) ?? 0));
  const scaled = scaleSparse(sparseFree, factors);
  try {
    const factor = sparseCholeskyFactorize(scaled, nearZeroPivotTolerance);
    const solveScaled = (rhs) => sparseCholeskySolve(factor, rhs);
    return finish({ backend: BACKENDS.SPARSE, kind: 'CHOLESKY', factors, pivots: factor.pivots, solveScaled, condition: estimateConditionNumber(scaled, solveScaled), conditionMethod: 'POWER_INVERSE_POWER_ITERATION_V1' });
  } catch (error) {
    if (error?.code !== 'NON_POSITIVE_PIVOT') {
      fail(`Sparse Cholesky failed: ${error?.message ?? String(error)}`, 'SOLVER_SPARSE_FACTORIZATION_FAILED', { cause: error?.code ?? null });
    }
  }
  let factor;
  try {
    factor = sparseLdltFactorize(scaled, nearZeroPivotTolerance);
  } catch (error) {
    if (error?.code === 'NO_STABLE_DIAGONAL_PIVOT') {
      const step = Number.isInteger(error.evidence?.step) ? error.evidence.step : 0;
      const freeIndex = error.evidence?.permutation?.[step] ?? step;
      failNearZeroPivot(describe(freeIndex), error.evidence?.diagonal ?? null);
    }
    fail(`Sparse LDLT failed: ${error?.message ?? String(error)}`, 'SOLVER_SPARSE_FACTORIZATION_FAILED', { cause: error?.code ?? null });
  }
  if (factor.D.some((d) => d < 0)) failIndefinite(factor.D, factor.permutation, describe);
  const solveScaled = (rhs) => sparseLdltSolve(factor, rhs);
  return finish({ backend: BACKENDS.SPARSE, kind: 'LDLT', factors, pivots: factor.D, solveScaled, condition: estimateConditionNumber(scaled, solveScaled), conditionMethod: 'POWER_INVERSE_POWER_ITERATION_V1' });
}

function finish({ backend, kind, factors, pivots, solveScaled, condition, conditionMethod }) {
  const magnitudes = pivots.map(Math.abs);
  const minAbsPivot = Math.min(...magnitudes);
  const maxAbsPivot = Math.max(...magnitudes);
  const conditionEstimate = condition ? condition.conditionEstimate : (minAbsPivot > 0 ? maxAbsPivot / minAbsPivot : Infinity);
  return Object.freeze({
    backend,
    kind,
    scaling: Object.freeze({ scalingId: SCALING_ID, factors: Object.freeze([...factors]) }),
    pivotStatistics: Object.freeze({ minAbsPivot, maxAbsPivot, negativePivotCount: pivots.filter((p) => p < 0).length }),
    conditionEstimate,
    conditionEstimateMethod: conditionMethod,
    /** Solve K_ff x = f: scale, solve, unscale. */
    solve(rhs) {
      const z = solveScaled(rhs.map((v, i) => v * factors[i]));
      return z.map((v, i) => v * factors[i]);
    },
  });
}

function failNearZeroPivot(where, pivot) {
  fail(
    `Free DOF ${where.node}:${where.dof} gave a near-zero pivot; the model is a mechanism or rank-deficient there.`,
    'SOLVER_NEAR_ZERO_PIVOT',
    { node: where.node, dof: where.dof, pivot },
  );
}

function failIndefinite(pivots, permutation, describe) {
  const first = pivots.findIndex((p) => p < 0);
  const freeIndex = permutation ? permutation[first] : first;
  const where = describe(freeIndex);
  fail(
    `Factorisation found ${pivots.filter((p) => p < 0).length} negative pivot(s), first at ${where.node}:${where.dof}; the stiffness is indefinite.`,
    'SOLVER_SYSTEM_INDEFINITE',
    { node: where.node, dof: where.dof },
  );
}
