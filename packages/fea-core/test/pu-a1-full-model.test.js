import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runUBolt } from '../adapters/pu-a1/run.js';
import { validateCase } from '../adapters/pu-a1/input.js';
import { loadCases } from '../parity/pu-a1/full-model/cases.js';
import { sectionChecks, carrierAudit } from '../parity/pu-a1/full-model/pu-a1-r10-screens.js';

/*
 * Full PU-A1 U-bolt model on fea-core against PU-A1's own results.
 *
 * Two independent references:
 *  - PR460's saved receipts (history-local-receipt.json, scaling-cross-app-local.json),
 *    copied unchanged from 3D_Converters PR460;
 *  - r10-full-model-oracle.json, captured from PU-A1 R10 itself (pinned blob)
 *    by capture-r10-full-model.mjs, step by step for 14 cases.
 *
 * R10's design screens take part in its step refinement, so the parity runs
 * pass R10's own screens (copied test-only) as the app-side `screens` hook.
 *
 * Tolerances: discrete results (stage, active sets, contact and slip counts,
 * step counts, cutbacks) must match exactly; load factors to 1e-12
 * (same step sizes). Both solvers stop Newton when the largest residual is
 * at most forceTol = 1e-3 N, so forces may differ by up to that; coordinates
 * by up to forceTol over the smallest contact stiffness (well under 1e-6 mm);
 * moments by forceTol times a 100 mm lever; energies by 1e-5 N*mm.
 * Observed differences are far smaller (forces 3e-5 N, coordinates 3e-11 mm).
 */
const DIR = new URL('../parity/pu-a1/full-model/', import.meta.url);
const oracle = JSON.parse(readFileSync(new URL('r10-full-model-oracle.json', DIR), 'utf8'));
const receipt = JSON.parse(readFileSync(new URL('history-local-receipt.json', DIR), 'utf8'));
const scaling = JSON.parse(readFileSync(new URL('scaling-cross-app-local.json', DIR), 'utf8'));
const cases = loadCases();
const caseById = (id) => structuredClone(cases.find((c) => c.id === id).case);

const screensFor = (c) => (v) => ({ sectionAudit: sectionChecks(c, v.mesh, v, v.ends, v.memberElements, v.elements, v.memberRest), carrierAudit: carrierAudit(c, v.contacts) });
const runWithScreens = (c, options = {}) => runUBolt(c, { screens: screensFor(c), ...options });

const EXACT = new Set(['stage', 'seatOpen', 'guideSide', 'active', 'slipping', 'frictionSlipping']);
const TOL = {
  payload_kN: ['rel', 1e-12], vertical_kN: ['rel', 1e-12], commandTorque_Nmm: ['rel', 1e-12],
  theta_deg: ['abs', 1e-6], tx: ['abs', 1e-6], ty: ['abs', 1e-6], seatGap_mm: ['abs', 1e-6], guideOffset_mm: ['abs', 1e-6], draw_mm: ['abs', 1e-6],
  leg_N: ['abs', 1e-3], rawLeg_N: ['abs', 1e-3], guideForce_N: ['abs', 1e-3], forceError_N: ['abs', 1e-3],
  maxStress_MPa: ['abs', 1e-4], memberStress_MPa: ['abs', 1e-4],
  upper_Nmm: ['abs', 0.1], lower_Nmm: ['abs', 0.1], actuator_Nmm: ['abs', 0.1], momentError_Nmm: ['abs', 0.1],
  work_Nmm: ['abs', 1e-5], energy_Nmm: ['abs', 1e-5], dissipation_Nmm: ['abs', 1e-5],
};

function within(actual, expected, [kind, tol], what) {
  const a = [actual].flat();
  const e = [expected].flat();
  assert.equal(a.length, e.length, what);
  a.forEach((v, i) => {
    const d = Math.abs(v - e[i]);
    const limit = kind === 'rel' ? tol * Math.max(1, Math.abs(e[i])) : tol;
    assert.ok(d <= limit, `${what}[${i}]: fea-core ${v}, R10 ${e[i]}, difference ${d} > ${limit}`);
  });
}

for (const { id, group } of cases) {
  test(`PU-A1 full model, ${group} case ${id}: fea-core matches R10 step by step`, () => {
    const c = caseById(id);
    const o = oracle.cases.find((x) => x.id === id);
    const r = runWithScreens(c);
    assert.equal(r.status, o.status);
    assert.equal(r.status, 'Completed selected path');
    assert.equal(r.cutbacks, o.cutbacks, 'cutbacks');
    assert.equal(r.steps.length, o.stepCount, 'accepted steps');
    r.steps.forEach((s, i) => {
      const e = o.steps[i];
      for (const k of oracle.stepFields) {
        const what = `${id} step ${i} (${e.stage}) ${k}`;
        if (EXACT.has(k)) assert.deepEqual(s[k], e[k], what);
        else within(s[k], e[k], TOL[k], what);
      }
    });
    if (o.energy) for (const k of ['work', 'recoverable', 'dissipation']) within(r.energy[k], o.energy[k], ['abs', 1e-5], `${id} service energy ${k}`);
  });
}

test('PU-A1 full model: PR460 saved history receipt (65 steps, final leg forces, service energy, M1 path)', () => {
  const r = runWithScreens(caseById('history-base'));
  assert.equal(r.steps.length, receipt.fullSteps);
  within(r.steps.at(-1).leg_N, receipt.finalLeg_N, ['abs', 1e-3], 'final leg forces');
  for (const k of ['work', 'recoverable', 'dissipation']) within(r.energy[k], receipt.fullEnergy[k], ['abs', 1e-5], `service energy ${k}`);
  assert.deepEqual(r.energy.unmatchedLoadKeys, receipt.fullEnergy.unmatchedLoadKeys);
  const saved = receipt.memberPath;
  const mp = r.final.memberPath;
  assert.equal(mp.referenceIndex, saved.referenceIndex);
  within(mp.nodes.flat(), saved.nodes.flat(), ['abs', 1e-6], 'M1 node coordinates');
  assert.deepEqual(mp.loads.map((x) => [x.node, x.key]), saved.loads.map((x) => [x.node, x.key]));
  mp.loads.forEach((x, i) => {
    within(x.force_N, saved.loads[i].force_N, ['abs', 1e-3], `M1 load ${x.key} force`);
    within(x.moment_Nmm, saved.loads[i].moment_Nmm, ['abs', 0.1], `M1 load ${x.key} moment`);
  });
  mp.elements.forEach((x, i) => {
    const e = saved.elements[i];
    within([x.N, x.V], [e.N, e.V], ['abs', 1e-3], `M1 element ${i} N, V`);
    within([x.M1, x.M2], [e.M1, e.M2], ['abs', 0.1], `M1 element ${i} M1, M2`);
    within(x.stress, e.stress, ['abs', 1e-4], `M1 element ${i} stress`);
  });
  assert.ok(mp.maxFreeForce_N <= 1e-3, 'M1 free nodes in equilibrium');
});

test('PU-A1 full model: PR460 saved scaling rows (complete path at 16, 24 and 32 crown elements)', () => {
  const rows = scaling.checks.find((c) => c.id === 'C1-actual-complete-path-parity-three-scales').detail;
  for (const row of rows) {
    const c = caseById(`segments-${row.segments}`);
    const r = runWithScreens(c);
    assert.equal(r.status, row.status);
    assert.equal(r.steps.length, row.steps, `segments ${row.segments}`);
    assert.equal(r.mesh.rest.length, row.rodNodes, `segments ${row.segments} rod nodes`);
  }
});

test('PU-A1 full model: pause after Gravity and resume gives the uninterrupted path (PR460 receipt: 49 then 65 steps)', () => {
  const c = caseById('history-base');
  const full = runWithScreens(c);
  const paused = runWithScreens(c, { pauseAfter: 'Gravity' });
  assert.equal(paused.status, 'Paused at accepted stage');
  assert.equal(paused.steps.length, receipt.pausedSteps);
  const saved = JSON.parse(JSON.stringify(paused.checkpoint));
  const resumed = runWithScreens(c, { resume: saved });
  assert.equal(resumed.checkpointReplay.ok, true, resumed.checkpointReplay.reason);
  assert.equal(resumed.steps.length, receipt.fullSteps);
  /* JSON text, as PR460's own restart check compares: restored records come back through JSON, so -0 reads as 0. */
  assert.equal(JSON.stringify(resumed.steps), JSON.stringify(full.steps));
  assert.equal(JSON.stringify(resumed.energy), JSON.stringify(full.energy));
  assert.equal(JSON.stringify(resumed.final), JSON.stringify(full.final));
});

test('PU-A1 full model: resume at Rotation and Unload boundaries of the reversal case', () => {
  const c = caseById('reversal');
  const full = runWithScreens(c);
  for (const boundary of ['Rotation', 'Unload']) {
    const paused = runWithScreens(c, { pauseAfter: boundary });
    assert.equal(paused.status, 'Paused at accepted stage', boundary);
    const resumed = runWithScreens(c, { resume: JSON.parse(JSON.stringify(paused.checkpoint)) });
    assert.equal(resumed.checkpointReplay.ok, true, `${boundary}: ${resumed.checkpointReplay.reason}`);
    assert.equal(JSON.stringify(resumed.steps), JSON.stringify(full.steps), boundary);
  }
});

test('PU-A1 full model: a damaged or mismatched checkpoint is not reused and the fresh path is calculated', () => {
  const c = caseById('history-base');
  const full = runWithScreens(c);
  const paused = runWithScreens(c, { pauseAfter: 'Gravity' });
  const damaged = JSON.parse(JSON.stringify(paused.checkpoint));
  damaged.payload.state.ty += 1e-6;
  const a = runWithScreens(c, { resume: damaged });
  assert.equal(a.checkpointReplay.ok, false);
  assert.match(a.checkpointReplay.reason, /integrity/);
  assert.equal(JSON.stringify(a.steps), JSON.stringify(full.steps));
  const other = caseById('history-base');
  other.preload.left_N = 1900;
  const b = runWithScreens(other, { resume: JSON.parse(JSON.stringify(paused.checkpoint)) });
  assert.equal(b.checkpointReplay.ok, false);
  assert.match(b.checkpointReplay.reason, /changed/);
  assert.equal(b.status, 'Completed selected path');
});

test('PU-A1 full model without the app screens: same equilibrium to the force tolerance, screens reported as not assessed', () => {
  const r = runUBolt(caseById('history-base'));
  assert.equal(r.status, 'Completed selected path');
  assert.equal(r.screensAssessed, false);
  assert.ok(r.warnings.some((w) => w.includes('not assessed')));
  assert.equal(r.steps.at(-1).sectionAudit, null);
  within(r.steps.at(-1).leg_N, receipt.finalLeg_N, ['abs', 1e-3], 'final leg forces');
  for (const k of ['work', 'recoverable']) within(r.energy[k], receipt.fullEnergy[k], ['abs', 1e-5], `service energy ${k}`);
});

test('PU-A1 full model: every accepted step is in equilibrium (global force balance and M1 free nodes)', () => {
  for (const id of ['history-base', 'reversal', 'coupled-ring']) {
    const r = runWithScreens(caseById(id));
    for (const [i, s] of r.steps.entries()) {
      assert.ok(s.residual_N <= 1e-3, `${id} step ${i} residual ${s.residual_N}`);
      assert.ok(s.forceError_N <= 1e-2, `${id} step ${i} global force balance ${s.forceError_N}`);
    }
  }
});

test('PU-A1 full model: cases PU-A1 refuses are refused the same way', () => {
  const c = caseById('history-base');
  c.geometry.rod_d = 0;
  c.contact.muUpper = -1;
  const r = runUBolt(c);
  assert.equal(r.status, 'Undefined FE input');
  assert.deepEqual(r.warnings, validateCase(c));
  assert.ok(r.warnings.some((w) => w.startsWith('rod_d')));
  assert.ok(r.warnings.includes('Friction coefficients must be nonnegative.'));
  assert.equal(runUBolt({}).status, 'Undefined FE input');
});
