import test from 'node:test';
import assert from 'node:assert/strict';
import { FeaCoreError, Q4_PLANE, Q4_GAUSS, q4Material, q4Shape, q4Stress, jacobiPcg } from '../src/index.js';

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${what}: ${a} vs ${b}`);

test('Q4 plane material: plane stress and plane strain constants', () => {
  const E = 200000; const nu = 0.3;
  const s = q4Material({ E, nu, mode: 'stress' });
  near(s[0], E / (1 - nu * nu), 1e-15, 'D11'); near(s[1], E * nu / (1 - nu * nu), 1e-15, 'D12'); near(s[3], E / (2 * (1 + nu)), 1e-12, 'G');
  const p = q4Material({ E, nu, mode: 'strain' });
  const k = E / ((1 + nu) * (1 - 2 * nu));
  near(p[0], k * (1 - nu), 1e-15, 'D11'); near(p[1], k * nu, 1e-15, 'D12'); near(p[3], E / (2 * (1 + nu)), 1e-12, 'G');
  assert.throws(() => q4Material({ E, nu: 0.5, mode: 'stress' }), (e) => e instanceof FeaCoreError && e.code === 'Q4_MATERIAL_INVALID');
  assert.throws(() => q4Material({ E, nu, mode: 'axisymmetric' }), (e) => e instanceof FeaCoreError && e.code === 'Q4_MATERIAL_INVALID');
  assert.deepEqual(Q4_PLANE.modes, ['stress', 'strain']);
});

test('Q4 patch test: a linear displacement field gives its constant strain at every Gauss point of a distorted element', () => {
  const xy = [[0, 0], [2.1, 0.2], [2.4, 1.7], [-0.3, 1.2]];
  const [a, b, c, d] = [1e-3, -4e-4, 2.5e-4, 7e-4]; // u = a x + b y, v = c x + d y
  const u = xy.flatMap(([x, y]) => [a * x + b * y + 0.01, c * x + d * y - 0.02]);
  const D = q4Material({ E: 210000, nu: 0.29, mode: 'stress' });
  let area = 0;
  for (const [x, y] of Q4_GAUSS) {
    const { B, det } = q4Shape(x, y, xy);
    area += det;
    const [sx, sy, txy] = q4Stress(B, u, D);
    near(sx, D[0] * a + D[1] * d, 1e-12, 'sx'); near(sy, D[1] * a + D[2] * d, 1e-12, 'sy'); near(txy, D[3] * (b + c), 1e-12, 'txy');
  }
  const shoelace = xy.reduce((s, [x0, y0], i) => { const [x1, y1] = xy[(i + 1) % 4]; return s + (x0 * y1 - x1 * y0) / 2; }, 0);
  near(area, shoelace, 1e-14, 'area');
  assert.throws(() => q4Shape(0, 0, [xy[0], xy[3], xy[2], xy[1]]), (e) => e instanceof FeaCoreError && e.code === 'Q4_JACOBIAN_NONPOSITIVE');
});

test('Jacobi PCG solves a symmetric positive system with fixed DOFs and refuses a bad diagonal', () => {
  const A = [[4, -1, 0, 0], [-1, 4, -1, 0], [0, -1, 4, -1], [0, 0, -1, 3]];
  const rows = A.map((r) => new Map(r.map((v, j) => [j, v]).filter(([, v]) => v !== 0)));
  const { x, residual } = jacobiPcg(rows, Float64Array.from([1, 2, 0, 1]), new Set([2]));
  assert.equal(x[2], 0);
  // Free equations hold with x[2] = 0.
  near(4 * x[0] - x[1], 1, 1e-9, 'row0'); near(-x[0] + 4 * x[1], 2, 1e-9, 'row1'); near(3 * x[3], 1, 1e-9, 'row3');
  assert.ok(residual < 1e-10);
  rows[1].set(1, 0);
  assert.throws(() => jacobiPcg(rows, Float64Array.from([1, 2, 0, 1]), new Set()), (e) => e instanceof FeaCoreError && e.code === 'PCG_DIAGONAL_INVALID');
});
