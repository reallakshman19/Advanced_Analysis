import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FeaCoreError } from '../src/index.js';
import { runClA1, solveLocal, solveVector, frictionReturn, vectorReturn, CL_A1_SOLVERS } from '../adapters/cl-a1/index.js';
import { solvePlatenAnnulus } from '../adapters/pu-a1/platen.js';
import { summarize } from '../parity/cl-a1/summary.js';
import { workbenchValues } from '../parity/cl-a1/workbench/values.js';

/*
 * Parity with the FEA Benchmark Workbench (3D_Converters PR465). The oracle
 * holds the workbench's 35 catalog cases run on CL-A1's and PU-A1's own
 * solvers (parity/cl-a1/capture-workbench.mjs). fea-core must give:
 *  - bit-for-bit the same result for every solver whose arithmetic it did not
 *    change (annulus, split, normal contact, local strip, joint, platen);
 *  - the same result within round-off for the two slip solvers, whose return
 *    maps are now fea-core's friction kernel.
 */
const oracle = JSON.parse(fs.readFileSync(new URL('../parity/cl-a1/workbench-oracle.json', import.meta.url)));
const FRICTION = new Set(['cl-rotation', 'cl-combined']);
const REL = 1e-7;
const run = (c, extra = {}) => (c.solver === 'pu-platen' ? solvePlatenAnnulus(c.input) : runClA1(c.solver, { ...c.input, ...extra }));

function near(a, b, scale, what) {
  if (a === b) return;
  assert.ok(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= REL * Math.max(Math.abs(a), Math.abs(b), scale), `${what}: ${a} vs ${b}`);
}
/*
 * Newton and cap-iteration counts and the residuals they stop at describe
 * the solution path, not the result: with round-off-level differences in the
 * return map a step can take one Newton iteration more or less. They must
 * stay within 2 iterations and under CL-A1's own acceptance limits; an
 * unresolved step (above those limits in the workbench too) must match.
 */
const PATH = new Set(['steps[].innerCount', 'steps[].outer', 'steps[].capResidual', 'steps[].residual']);
function pathStream(path, g, w, id) {
  assert.equal(g.values.length, w.values.length, `${id} ${path} length`);
  g.values.forEach((v, i) => {
    const limit = path === 'steps[].capResidual' ? 1e-7 : path === 'steps[].residual' ? 1e-8 : null;
    if (limit !== null && w.values[i] >= limit) near(v, w.values[i], 0, `${id} ${path}[${i}] (unresolved step)`);
    else if (limit !== null) assert.ok(v < limit || (limit === 1e-7 && v === limit), `${id} ${path}[${i}] = ${v}`);
    else assert.ok(Math.abs(v - w.values[i]) <= 2, `${id} ${path}[${i}]: ${v} vs ${w.values[i]}`);
  });
}
function nearSummary(got, want, scale, id) {
  assert.deepEqual(got.labels, want.labels, `${id} labels`);
  assert.deepEqual(Object.keys(got.streams).sort(), Object.keys(want.streams).sort(), `${id} stream paths`);
  for (const [path, w] of Object.entries(want.streams)) {
    const g = got.streams[path];
    if (PATH.has(path)) pathStream(path, g, w, id);
    else if (w.values) {
      assert.equal(g.values?.length, w.values.length, `${id} ${path} length`);
      w.values.forEach((v, i) => near(g.values[i], v, scale, `${id} ${path}[${i}]`));
    } else {
      assert.equal(g.length, w.length, `${id} ${path} length`);
      near(g.norm, w.norm, scale, `${id} ${path} norm`);
      near(g.maxAbs, w.maxAbs, scale, `${id} ${path} maxAbs`);
      near(g.sum, w.sum, Math.max(scale, w.norm), `${id} ${path} sum`);
    }
  }
}
function nearValues(got, want, scale, id) {
  assert.deepEqual(Object.keys(got).sort(), Object.keys(want).sort(), `${id} value names`);
  for (const [k, w] of Object.entries(want)) {
    if (typeof w !== 'number') assert.deepEqual(got[k], w, `${id} ${k}`);
    else near(got[k], w, scale, `${id} ${k}`);
  }
}

test('the oracle is the frozen PR465 catalog: 35 cases on the 8 workbench solvers', () => {
  assert.equal(oracle.source.catalogVersion, '2026-12-16.4');
  assert.equal(oracle.cases.length, 35);
  const count = (s) => oracle.cases.filter((c) => c.solver === s).length;
  assert.deepEqual(
    Object.fromEntries(['cl-pressure', 'pu-platen', 'cl-split', 'cl-normal', 'cl-rotation', 'cl-combined', 'cl-local', 'cl-joint'].map((s) => [s, count(s)])),
    { 'cl-pressure': 1, 'pu-platen': 6, 'cl-split': 2, 'cl-normal': 6, 'cl-rotation': 5, 'cl-combined': 5, 'cl-local': 5, 'cl-joint': 5 },
  );
  assert.deepEqual([...CL_A1_SOLVERS].sort(), ['cl-combined', 'cl-joint', 'cl-local', 'cl-normal', 'cl-pressure', 'cl-rotation', 'cl-split']);
});

for (const c of oracle.cases.filter((x) => !FRICTION.has(x.solver))) {
  test(`${c.id} (${c.solver}) matches the workbench bit for bit`, () => {
    const r = run(c);
    assert.deepEqual(workbenchValues(c.solver, r, c.input), c.values);
    assert.deepEqual(summarize(r), c.summary);
  });
}

for (const c of oracle.cases.filter((x) => FRICTION.has(x.solver))) {
  test(`${c.id} (${c.solver}) matches the workbench within round-off on fea-core's friction kernel`, () => {
    const r = run(c);
    const scale = Math.max(1, Math.abs(c.values.installed));
    assert.equal(r.converged, c.converged);
    nearValues(workbenchValues(c.solver, r, c.input), c.values, scale, c.id);
    nearSummary(summarize(r), c.summary, scale, c.id);
  });
}

test("combined slip: fea-core's zero-cap tangent gives the same accepted results as CL-A1's", () => {
  // CL-A1 R02 adds the stick tangent kt*I at a zero cap when the trial motion is
  // exactly zero; fea-core's kernel gives a zero tangent there. Only the Newton
  // path can differ; the accepted states must not. The default stays CL-A1's.
  for (const c of oracle.cases.filter((x) => x.solver === 'cl-combined' && x.converged)) {
    const r = run(c, { tangentConvention: 'fea-core' });
    const scale = Math.max(1, Math.abs(c.values.installed));
    assert.equal(r.converged, true, c.id);
    nearValues(workbenchValues(c.solver, r, c.input), c.values, scale, c.id);
    const want = c.summary.streams;
    for (const path of ['steps[].u[]', 'steps[].uz[]', 'steps[].traction[].force[]', 'steps[].traction[].slip[]']) {
      near(summarize(r).streams[path].norm, want[path].norm, scale, `${c.id} ${path}`);
    }
  }
  assert.throws(() => solveVector({ ...oracle.cases.find((x) => x.solver === 'cl-combined').input, tangentConvention: 'other' }), (e) => e instanceof FeaCoreError && /Tangent convention/.test(e.message));
});

test('CL-A1 return maps on the fea-core kernel keep CL-A1 R02 semantics at their edges', () => {
  // Scalar: strict stick test, a zero cap never sticks.
  assert.deepEqual(frictionReturn(0.2, 0, 10, 3), { force: 2, slip: 0, stick: true, energy: 0.2 });
  const s = frictionReturn(0.5, 0.1, 10, 3);
  assert.equal(s.stick, false); assert.equal(s.force, 3); near(s.slip, 0.2, 1, 'slip'); near(s.energy, 3 * 0.4 - 9 / 20, 1, 'energy');
  assert.equal(frictionReturn(0.3, 0, 10, 3).stick, false);
  assert.equal(frictionReturn(0, 0, 10, 0).stick, false);
  assert.equal(frictionReturn(0.1, 0, 10, 0).force, 0);
  // Vector: stick tangent up to and at the cap, zero-cap rules per convention.
  assert.deepEqual(vectorReturn([0.3, 0.4], [0, 0], 10, 5).tangent, [[10, 0], [0, 10]]);
  assert.deepEqual(vectorReturn([0, 0], [0, 0], 10, 0).tangent, [[10, 0], [0, 10]]);
  assert.deepEqual(vectorReturn([0, 0], [0, 0], 10, 0, 'fea-core').tangent, [[0, 0], [0, 0]]);
  assert.deepEqual(vectorReturn([0.3, 0.4], [0, 0], 10, 0).tangent, [[0, 0], [0, 0]]);
  const v = vectorReturn([0.6, 0.8], [0, 0], 10, 5);
  near(v.force[0], 3, 1, 'fx'); near(v.force[1], 4, 1, 'fy');
  near(v.tangent[0][0], 5 * 0.64, 1, 't00'); near(v.tangent[0][1], -5 * 0.48, 1, 't01');
});

test('CL-A1 refusals are FeaCoreErrors that keep CL-A1 words', () => {
  const strip = oracle.cases.find((c) => c.solver === 'cl-local').input;
  assert.throws(() => solveLocal({ ...strip, depth: 0 }), (e) => e instanceof FeaCoreError && e.code === 'CL_A1_REFUSED' && /positive geometry/.test(e.message));
  assert.throws(() => runClA1('cl-unknown', {}), (e) => e instanceof FeaCoreError && e.code === 'CL_A1_SOLVER_UNKNOWN');
  const platen = oracle.cases.find((c) => c.solver === 'pu-platen').input;
  assert.throws(() => solvePlatenAnnulus({ ...platen, P: -1 }), (e) => e instanceof FeaCoreError && e.code === 'PU_A1_PLATEN_INPUT_INVALID');
});
