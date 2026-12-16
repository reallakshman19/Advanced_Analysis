import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  solveNonlinearStatic, stableStringify, frictionReturn, corotationalBeam2D, luSolve, RUN_STATUS, FeaCoreError,
} from '../src/index.js';
import { runHarness } from '../parity/pu-a1/pu-a1-r10-driver-harness.js';
import { clampModel } from './nonlinear-fixtures.js';

const same = (a, b, what) => assert.equal(stableStringify(a), stableStringify(b), what);
const dofIndex = (r, node, dof) => r.dofs.findIndex((d) => d.node === node && d.dof === dof);
const assertEquilibriumEveryStep = (r) => {
  assert.ok(r.steps.length > 0);
  for (const s of r.steps) {
    assert.equal(s.equilibrium, 'PASS', `step ${s.index} (${s.stage})`);
    assert.ok(s.residualForce <= r.settings.forceTolerance && s.residualMoment <= r.settings.momentTolerance, `step ${s.index} residual`);
  }
};

/* ---------------- PU-A1 parity ---------------- */

const NODE_INDEX = { A: 0, B: 1, C: 2, D: 3 };
function harnessModel(model) {
  return {
    x: [0, 300, 1000, 1400],
    elements: [[0, 1], [1, 2], [2, 3]],
    E: 200000, A: 1000, I: 2e6,
    contacts: [{ node: 0, kn: 1000, kt: 1000, mu: 0.6 }, { node: 2, kn: 1000, kt: 1000, mu: 0.6 }],
    seats: [{ node: 3, closed: true }],
    seedFirst: { 0: -1e-3, 2: -1e-3 },
    stages: model.stages.map((s) => ({ name: s.name, count: s.increments, loads: Object.fromEntries(s.loads.map((l) => [`${NODE_INDEX[l.node]}:${l.dof}`, l.value])) })),
  };
}

for (const eventStep of [null, 1e-3]) {
  test(`PU-A1 solveActive/solve/path logic: fea-core reproduces the R10 harness on the clamp path (event refinement ${eventStep === null ? 'off' : 'on'})`, () => {
    const model = clampModel();
    const h = runHarness(harnessModel(model), { iterations: 80, forceTol: 1e-3, minStep: 1 / 256, eventStep });
    const f = solveNonlinearStatic(model, { eventStep, maxCutbacks: 1000 });
    assert.equal(h.status, 'completed');
    assert.equal(f.status, RUN_STATUS.COMPLETED);
    assert.equal(f.steps.length, h.steps.length, 'accepted step count');
    assert.ok(f.steps.length > 40);
    for (let k = 0; k < h.steps.length; k += 1) {
      const a = h.steps[k];
      const b = f.steps[k];
      assert.equal(b.stage, a.stage);
      assert.equal(b.lambda, a.lambda, `step ${k} load fraction`);
      for (const [node, i] of Object.entries(NODE_INDEX)) {
        for (const [dof, j, scale] of [['UX', 0, 1e-3], ['UY', 1, 1e-3], ['RZ', 2, 1]]) {
          const v = b.u[dofIndex(f, node, dof)];
          assert.ok(Math.abs(v - a.u[3 * i + j] * scale) <= 1e-6 * scale, `step ${k} ${node}:${dof}`);
        }
      }
      a.contacts.forEach((c, m) => {
        const fc = b.contacts[m];
        assert.equal(fc.state, c.open ? 'open' : c.slip ? 'slip' : 'stick', `step ${k} contact ${m} state`);
        assert.ok(Math.abs(c.p - fc.normalForce) < 1e-3 && Math.abs(-c.t - fc.tangentialForce[0]) < 1e-3, `step ${k} contact ${m} forces`);
      });
      assert.equal(b.supports[0].closed, !a.seatOpen[0], `step ${k} seat`);
    }
    assert.ok(Math.abs(h.steps.at(-1).D / 1e3 - f.steps.at(-1).dissipation) < 1e-6, 'dissipation (J)');
    assertEquilibriumEveryStep(f);
  });
}

test('PU-A1 corotational beam kernel reproduces the saved M1 app values (RG.beam) in SI', () => {
  const m1 = JSON.parse(readFileSync(new URL('../parity/pu-a1/mechanism-m1.json', import.meta.url), 'utf8'));
  for (const row of m1.rows) {
    const { L, E, b, h, delta, theta } = row.inputs;
    const a = corotationalBeam2D({ start: [0, 0, 0], end: [L * 1e-3, delta * 1e-3, theta], restLength: L * 1e-3, restAngle: 0, E: E * 1e6, A: b * h * 1e-6, I: b * h ** 3 / 12 * 1e-12, depth: h * 1e-3 });
    assert.ok(Math.abs(Math.abs(a.force[4]) - row.app) <= 1e-9 * row.app, `${row.id} tip reaction`);
    assert.ok(Math.abs(Math.abs(a.m1) * 1e3 - row.detail.rootMoment_Nmm) <= 1e-9 * row.detail.rootMoment_Nmm, `${row.id} root moment`);
    assert.ok(Math.abs(a.m2 * 1e3 - row.detail.tipMoment_Nmm) <= 1e-6, `${row.id} tip moment`);
  }
});

test('the corotational-beam clamp path agrees with the linear-beam path at these small rotations', () => {
  const lin = solveNonlinearStatic(clampModel());
  const cor = solveNonlinearStatic(clampModel({ beam: 'corotational' }));
  assert.equal(cor.status, RUN_STATUS.COMPLETED);
  assertEquilibriumEveryStep(cor);
  assert.ok(Math.abs(lin.steps.at(-1).dissipation - cor.steps.at(-1).dissipation) < 1e-3 * lin.steps.at(-1).dissipation);
});

test('dense LU solves a nonsymmetric system and refuses a singular one', () => {
  const x = luSolve([[0, 2, 1], [1, 1, 0], [3, 0, 1]], [5, 3, 6]);
  const A = [[0, 2, 1], [1, 1, 0], [3, 0, 1]];
  A.forEach((row, i) => assert.ok(Math.abs(row.reduce((s, v, j) => s + v * x[j], 0) - [5, 3, 6][i]) < 1e-12));
  assert.throws(() => luSolve([[1, 2], [2, 4]], [1, 2]), (e) => e instanceof FeaCoreError && e.code === 'LU_SINGULAR');
});

/* ---------------- restart, rollback and reversal cases ---------------- */

const continuous = solveNonlinearStatic(clampModel());

function resumeChain(model, settings, pauses) {
  const steps = [];
  let checkpoint;
  for (const pause of [...pauses, null]) {
    const opts = { ...(checkpoint ? { resumeFrom: checkpoint } : {}), ...(pause ?? {}) };
    const r = solveNonlinearStatic(model, settings, opts);
    steps.push(...r.steps);
    if (pause) {
      assert.equal(r.status, RUN_STATUS.PAUSED);
      checkpoint = r.checkpoint;
    } else {
      assert.equal(r.status, RUN_STATUS.COMPLETED);
      return { steps, final: r };
    }
  }
  return null;
}

test('base path completes with equilibrium reported and passing at every accepted step', () => {
  assert.equal(continuous.status, RUN_STATUS.COMPLETED);
  assertEquilibriumEveryStep(continuous);
  assert.ok(continuous.steps.every((s) => Number.isFinite(s.forceBalance) && Number.isFinite(s.energy)));
});

for (const stage of ['preload', 'push', 'reverse', 'lift']) {
  test(`restart: pausing after stage "${stage}" and resuming reproduces the continuous run exactly`, () => {
    const r = resumeChain(clampModel(), {}, [{ pauseAfterStage: stage }]);
    same(r.steps, continuous.steps, 'accepted steps');
    same(r.final.committed, continuous.committed, 'final committed state');
  });
}

test('restart: pausing mid-stage while a contact is slipping reproduces the continuous run exactly', () => {
  const slipping = continuous.steps.find((s) => s.stage === 'push' && s.contactCounts.slip > 0 && s.lambda < 1);
  const r = resumeChain(clampModel(), {}, [{ pauseAfterSteps: slipping.index }]);
  same(r.steps, continuous.steps);
});

test('restart: mid-stage pause with event refinement restores step size and seen events', () => {
  const settings = { eventStep: 1e-3, maxCutbacks: 1000 };
  const base = solveNonlinearStatic(clampModel(), settings);
  const refined = base.steps.find((s) => s.stepFraction < 1 / 8 && s.lambda < 1);
  assert.ok(refined, 'an event-refined step exists');
  const r = resumeChain(clampModel(), settings, [{ pauseAfterSteps: refined.index }]);
  same(r.steps, base.steps);
});

test('restart: two checkpoints in a row (pause, resume, pause, resume) reproduce the run', () => {
  const r = resumeChain(clampModel(), {}, [{ pauseAfterStage: 'push' }, { pauseAfterSteps: 30 }]);
  same(r.steps, continuous.steps);
});

test('restart: corotational-beam path resumes exactly after the unload stage', () => {
  const base = solveNonlinearStatic(clampModel({ beam: 'corotational' }));
  const r = resumeChain(clampModel({ beam: 'corotational' }), {}, [{ pauseAfterStage: 'unload' }]);
  same(r.steps, base.steps);
});

test('rollback: event-refined (rejected) trials leave no trace; friction history rebuilds from accepted steps only', () => {
  const r = solveNonlinearStatic(clampModel(), { eventStep: 1e-3, maxCutbacks: 1000 });
  const ux = { CA: dofIndex(r, 'A', 'UX'), CC: dofIndex(r, 'C', 'UX') };
  let prevU = new Array(r.dofs.length).fill(0);
  let prevQ = { CA: 0, CC: 0 };
  let dissipation = 0;
  for (const s of r.steps) {
    for (const c of s.contacts) {
      const ret = frictionReturn({ trial: [prevQ[c.id] / 1e6 + (s.u[ux[c.id]] - prevU[ux[c.id]])], stiffness: 1e6, cap: 0.6 * c.normalForce });
      assert.ok(Math.abs(ret.force[0] - c.tangentialForce[0]) < 1e-9, `step ${s.index} ${c.id}`);
      dissipation += ret.dissipation;
      prevQ[c.id] = c.tangentialForce[0];
    }
    assert.ok(Math.abs(dissipation - s.dissipation) < 1e-12, `step ${s.index} dissipation`);
    prevU = s.u;
  }
});

test('rollback: a path beyond friction capacity stops, keeps the last accepted state and says why', () => {
  const r = solveNonlinearStatic(clampModel({ pushEnd: 1500 }));
  assert.equal(r.status, RUN_STATUS.NOT_CONVERGED);
  assert.equal(r.failure.stage, 'push');
  assert.ok(r.failure.lastAcceptedLambda > 0.7 && r.failure.lastAcceptedLambda < 0.8, 'stops near 1200 / 1500 of the push');
  assert.ok(r.failure.cutbacks >= 1 && typeof r.failure.reason === 'string');
  same(r.committed.u, r.steps.at(-1).u, 'committed state is the last accepted step');
  assertEquilibriumEveryStep(r);
  /* The failure checkpoint holds the last accepted state: resuming reaches the same stop. */
  const again = solveNonlinearStatic(clampModel({ pushEnd: 1500 }), {}, { resumeFrom: r.checkpoint });
  assert.equal(again.status, RUN_STATUS.NOT_CONVERGED);
  same(again.committed, r.committed);
  assert.equal(again.steps.length, 0);
});

test('restart: a corrupted checkpoint is refused', () => {
  const paused = solveNonlinearStatic(clampModel(), {}, { pauseAfterStage: 'push' });
  const tampered = paused.checkpoint.replace(/"dissipation":([0-9.e-]+)/, (m, v) => `"dissipation":${Number(v) * 2}`);
  assert.notEqual(tampered, paused.checkpoint);
  assert.throws(() => solveNonlinearStatic(clampModel(), {}, { resumeFrom: tampered }), (e) => e.code === 'CHECKPOINT_CORRUPT');
  assert.throws(() => solveNonlinearStatic(clampModel(), {}, { resumeFrom: '{not json' }), (e) => e.code === 'CHECKPOINT_CORRUPT');
});

test('restart: a checkpoint is refused for a changed model or changed solver settings', () => {
  const paused = solveNonlinearStatic(clampModel(), {}, { pauseAfterStage: 'push' });
  assert.throws(() => solveNonlinearStatic(clampModel({ mu: 0.5 }), {}, { resumeFrom: paused.checkpoint }), (e) => e.code === 'CHECKPOINT_MODEL_CHANGED');
  assert.throws(() => solveNonlinearStatic(clampModel(), { forceTolerance: 1e-4 }, { resumeFrom: paused.checkpoint }), (e) => e.code === 'CHECKPOINT_MODEL_CHANGED');
});

test('reversal: friction hysteresis leaves a residual offset and dissipation never decreases', () => {
  const r = continuous;
  const bx = dofIndex(r, 'B', 'UX');
  const endOf = (stage) => r.steps.filter((s) => s.stage === stage).at(-1);
  const unloaded = endOf('unload');
  assert.ok(Math.abs(unloaded.u[bx]) > 1e-5, 'permanent slip offset after unloading');
  assert.ok(Math.abs(unloaded.contacts[0].tangentialForce[0] + unloaded.contacts[1].tangentialForce[0]) < 1e-6, 'locked-in friction forces balance');
  let last = 0;
  for (const s of r.steps) {
    assert.ok(s.dissipation >= last - 1e-15, `step ${s.index}`);
    if (s.contactCounts.slip === 0) assert.ok(Math.abs(s.dissipation - last) < 1e-12, `no dissipation while sticking (step ${s.index})`);
    last = s.dissipation;
  }
  assert.ok(endOf('reverse').dissipation > endOf('unload').dissipation);
});

test('reversal: the mirrored load path gives mirrored lateral response and equal dissipation', () => {
  const plus = solveNonlinearStatic(clampModel({ pushEnd: 1000 }));
  const minus = solveNonlinearStatic(clampModel({ pushEnd: -1000 }));
  assert.equal(minus.status, RUN_STATUS.COMPLETED);
  const bx = dofIndex(plus, 'B', 'UX');
  const by = dofIndex(plus, 'B', 'UY');
  plus.steps.forEach((s, k) => {
    const m = minus.steps[k];
    assert.ok(Math.abs(s.u[bx] + m.u[bx]) < 1e-12 && Math.abs(s.u[by] - m.u[by]) < 1e-12, `step ${k}`);
    s.contacts.forEach((c, i) => assert.ok(Math.abs(c.tangentialForce[0] + m.contacts[i].tangentialForce[0]) < 1e-6));
  });
  assert.ok(Math.abs(plus.steps.at(-1).dissipation - minus.steps.at(-1).dissipation) < 1e-12);
});

test('reversal: the one-way seat opens under lift, recloses under press, and never pulls', () => {
  const r = continuous;
  const lift = r.steps.filter((s) => s.stage === 'lift');
  const press = r.steps.filter((s) => s.stage === 'press');
  assert.ok(lift.at(-1).supports[0].closed === false && lift.at(-1).supports[0].gap > 0, 'open at end of lift');
  assert.ok(press.at(-1).supports[0].closed === true && press.at(-1).supports[0].force > 0, 'closed and compressed at end of press');
  for (const s of r.steps) {
    const seat = s.supports[0];
    if (seat.closed) assert.ok(seat.force >= -r.settings.supportForceTolerance, `step ${s.index} seat force`);
    else assert.ok(seat.gap >= -r.settings.gapTolerance && seat.force === 0, `step ${s.index} seat gap`);
  }
  assert.ok(lift.some((s) => s.activeSetChanges > 0) && press.some((s) => s.activeSetChanges > 0));
});

test('nonlinear model input: missing physical data is refused, not defaulted', () => {
  const m = clampModel();
  delete m.contacts[0].mu;
  assert.throws(() => solveNonlinearStatic(m), (e) => e.code === 'MODEL_CONTACT_PROPERTY_MISSING');
  const n = clampModel();
  delete n.unilateralSupports[0].initiallyClosed;
  assert.throws(() => solveNonlinearStatic(n), (e) => e.code === 'MODEL_UNILATERAL_PROPERTY_MISSING');
  const s = clampModel();
  s.stages = [];
  assert.throws(() => solveNonlinearStatic(s), (e) => e.code === 'MODEL_STAGES_MISSING');
  const u = clampModel();
  u.units = 'mm';
  assert.throws(() => solveNonlinearStatic(u), (e) => e.code === 'MODEL_UNITS_NOT_SI');
});
