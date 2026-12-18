import test from 'node:test';
import assert from 'node:assert/strict';
import { assembleSparseSymmetric, sparseMultiply } from '../src/linear-solve/sparse-matrix.js';
import { sparseCholeskyFactorize, sparseCholeskySolve } from '../src/linear-solve/sparse-cholesky.js';
import { sparseLdltFactorize } from '../src/linear-solve/sparse-ldlt.js';
import { choleskyDecompose, solveCholesky, ldltDecompose } from '../src/linear-solve/dense.js';

/* SPD tridiagonal test matrix built from 2x2 element-style contributions. */
function contributions(n) {
  const out = [];
  for (let i = 0; i < n; i += 1) out.push({ indices: [i], localMatrix: [[3 + i]] });
  for (let i = 0; i + 1 < n; i += 1) out.push({ indices: [i, i + 1], localMatrix: [[0.5, -1], [-1, 0.5]] });
  return out;
}

function denseOf(n) {
  const dense = new Array(n * n).fill(0);
  for (const { indices, localMatrix } of contributions(n)) {
    indices.forEach((r, a) => indices.forEach((c, b) => { dense[r * n + c] += localMatrix[a][b]; }));
  }
  return dense;
}

test('copied sparse Cholesky and dense Cholesky give the same solution', () => {
  const n = 7;
  const sparse = assembleSparseSymmetric(n, contributions(n));
  const dense = denseOf(n);
  const rhs = Array.from({ length: n }, (_, i) => i + 1);
  const xs = sparseCholeskySolve(sparseCholeskyFactorize(sparse, 1e-12), rhs);
  const chol = choleskyDecompose(dense, n);
  assert.equal(chol.success, true);
  const xd = solveCholesky(chol.L, n, rhs);
  xs.forEach((v, i) => assert.ok(Math.abs(v - xd[i]) <= 1e-14 * Math.abs(xd[i])));
  const back = sparseMultiply(sparse, xs);
  back.forEach((v, i) => assert.ok(Math.abs(v - rhs[i]) <= 1e-12));
});

test('copied LDLT reports a negative pivot for an indefinite matrix', () => {
  const n = 2;
  const sparse = assembleSparseSymmetric(n, [{ indices: [0, 1], localMatrix: [[1, 0], [0, -2]] }]);
  const sparseResult = sparseLdltFactorize(sparse, 1e-12);
  const denseResult = ldltDecompose([1, 0, 0, -2], n, 1e-12);
  assert.equal(denseResult.negativePivotCount, 1);
  const negatives = sparseResult.D.filter((d) => d < 0).length;
  assert.equal(negatives, 1);
});
