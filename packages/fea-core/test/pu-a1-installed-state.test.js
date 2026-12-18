import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runUBolt, createUBoltModel, checkInstalledState, installedStateReceipt, installedStateSignature, stateToSI, stateView } from '../adapters/pu-a1/run.js';
import { sectionChecks, carrierAudit } from '../parity/pu-a1/full-model/pu-a1-r10-screens.js';

/*
 * PU-A1 installed-state transfer (PL tab to RG tab) on fea-core against R10.
 *
 * r10-installed-state-oracle.json was captured from R10 itself (3D_Converters
 * main 7673b3e, pinned blob) by capture-r10-installed-state.mjs: R10's PL tab
 * tightens the U-bolt and writes the receipt, the RG case carries it as R10's
 * applyPreloadScenario sets it, and R10's RGSolver.run replays it (case
 * unchanged) or refuses it (carrier wall changed), for a rigid and a flexible
 * M1 member.
 *
 * Tolerances are those of pu-a1-full-model.test.js. The replay check itself
 * must pass R10's own limits (1e-7 mm on coordinates, max(forceTol, 1e-7)
 * on forces, stress and contact).
 */
const oracle = JSON.parse(readFileSync(new URL('../parity/pu-a1/installed-state/r10-installed-state-oracle.json', import.meta.url), 'utf8'));
const screensFor = (c) => (v) => ({ sectionAudit: sectionChecks(c, v.mesh, v, v.ends, v.memberElements, v.elements, v.memberRest), carrierAudit: carrierAudit(c, v.contacts) });
const variant = (id) => oracle.variants.find((v) => v.id === id);
const receiptOf = (c) => c.portProvenance.preloadTransfer.installedState;

const EXACT = new Set(['stage', 'seatOpen', 'guideSide', 'active', 'slipping']);
const TOL = {
  payload_kN: ['rel', 1e-12], theta_deg: ['abs', 1e-6], tx: ['abs', 1e-6], ty: ['abs', 1e-6], draw_mm: ['abs', 1e-6],
  leg_N: ['abs', 1e-3], forceError_N: ['abs', 1e-3], maxStress_MPa: ['abs', 1e-4], memberStress_MPa: ['abs', 1e-4],
  priorInstallationMaxStress_MPa: ['abs', 1e-4], work_Nmm: ['abs', 1e-5], energy_Nmm: ['abs', 1e-5], dissipation_Nmm: ['abs', 1e-5],
};
function within(actual, expected, [kind, tol], what) {
  if (expected === null) return assert.equal(actual ?? null, null, what);
  const a = [actual].flat();
  const e = [expected].flat();
  assert.equal(a.length, e.length, what);
  a.forEach((v, i) => {
    const d = Math.abs(v - e[i]);
    const limit = kind === 'rel' ? tol * Math.max(1, Math.abs(e[i])) : tol;
    assert.ok(d <= limit, `${what}[${i}]: fea-core ${v}, R10 ${e[i]}, difference ${d} > ${limit}`);
  });
}

for (const v of oracle.variants) {
  test(`PU-A1 installed state, ${v.id}: fea-core ${v.installedReplay.ok ? 'replays' : 'refuses'} R10's receipt and matches R10 step by step`, () => {
    const c = structuredClone(v.case);
    const r = runUBolt(c, { screens: screensFor(c) });
    assert.equal(r.status, v.status);
    assert.equal(r.installedReplay.ok, v.installedReplay.ok);
    assert.equal(r.installedReplay.reason ?? null, v.installedReplay.reason ?? null);
    if (v.installedReplay.ok) {
      const q = r.installedReplay.verification;
      assert.ok(q.node_mm <= 1e-7 && q.friction_N <= 1e-3 && q.force_N <= 1e-3 && q.stress_MPa <= 1e-3 && q.contactDelta <= 1e-3, JSON.stringify(q));
      assert.equal(r.steps.filter((s) => s.stage === 'Installation').length, 1, 'one Installation step, no repeat tightening');
    }
    assert.equal(r.cutbacks, v.cutbacks, 'cutbacks');
    assert.equal(r.steps.length, v.stepCount, 'accepted steps');
    r.steps.forEach((s, i) => {
      for (const k of oracle.stepFields) {
        const what = `${v.id} step ${i} (${v.steps[i].stage}) ${k}`;
        if (EXACT.has(k)) assert.deepEqual(s[k], v.steps[i][k], what);
        else within(s[k], v.steps[i][k], TOL[k], what);
      }
    });
    for (const k of ['installed', 'operational']) {
      assert.equal(r[k] === null, v[k] === null, `${k} reached`);
      if (v[k]) for (const f of ['leg_N', 'theta_deg']) within(r[k][f], v[k][f], TOL[f], `${k} ${f}`);
    }
    // fea-core writes the solver's warnings; every one is R10's word for word (the app adds its own design-screen warnings).
    for (const w of r.warnings) assert.ok(v.warnings.includes(w), `warning not written by R10: ${w}`);
  });
}

test('PU-A1 installed state: signature and receipt are R10\'s', () => {
  for (const v of oracle.variants.filter((x) => x.installedReplay.ok)) {
    const c = structuredClone(v.case);
    const saved = receiptOf(c);
    assert.equal(installedStateSignature(c), saved.signature);
    const again = installedStateReceipt(c, saved.state, saved.history);
    assert.deepEqual(again, saved);
  }
});

test('PU-A1 installed state: a receipt whose state was moved, or whose targets changed, is refused with R10\'s words', () => {
  const c = structuredClone(variant('flexible-matched').case);
  const M = createUBoltModel(c, { screens: screensFor(c) });
  assert.deepEqual(checkInstalledState(c, M, null), { ok: false, reason: 'No installed-state receipt' });
  const moved = structuredClone(receiptOf(c));
  moved.state.nodes[3][1] += 0.01;
  assert.equal(checkInstalledState(c, M, moved).reason, 'State changed during equilibrium verification');
  const retargeted = structuredClone(c);
  retargeted.preload.left_N += 1;
  assert.equal(checkInstalledState(retargeted, createUBoltModel(retargeted), receiptOf(c)).reason, 'Preload targets or installation boundary changed');
});

test('PU-A1 app-unit model: a state copied by structuredClone or JSON solves the same as the original', () => {
  const c = structuredClone(variant('rigid-matched').case);
  const M = createUBoltModel(c);
  const s = receiptOf(c).state;
  const stage = { install: true, angle: 0, gravity: 0, payload: 0, torque: 0, vertical: 0, targets: [0, 0], lockDraw: [true, true], prescribedDraw: s.draw, name: 'Installation' };
  const a = M.solve(stage, s);
  assert.ok(!a.failed, a.error);
  const b = M.solve(stage, JSON.parse(JSON.stringify(a)));
  const c2 = M.solve(stage, a);
  for (const x of [b, c2]) {
    within(x.nodes.flat(), a.nodes.flat(), ['abs', 1e-9], 'nodes');
    within(x.leg, a.leg, ['abs', 1e-6], 'leg');
  }
  // prescribedDraw holds the locked draw at the given value (mm).
  within(a.draw, s.draw, ['abs', 1e-12], 'draw held at the prescribed value');
  // stateView and stateToSI are inverse on the fields a receipt carries.
  const back = stateView(stateToSI(a));
  for (const k of ['tx', 'ty', 'theta', 'draw', 'seatGap', 'guideOffset']) within(back[k], a[k], ['abs', 1e-12], `round trip ${k}`);
});

test('PU-A1 run progress: one call per accepted step, counted as R10 counts them', () => {
  const c = structuredClone(variant('rigid-matched').case);
  const calls = [];
  const r = runUBolt(c, { screens: screensFor(c), progress: (p) => calls.push(p) });
  assert.equal(calls.length, r.steps.length);
  assert.deepEqual(calls.map((p) => p.accepted), r.steps.map((_, i) => i + 1));
  assert.deepEqual(calls.map((p) => p.stage), r.steps.map((s) => s.stage));
  within(calls.map((p) => p.theta_deg), r.steps.map((s) => s.theta_deg), ['abs', 0], 'progress angle');
});
