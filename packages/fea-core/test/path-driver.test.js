import test from 'node:test';
import assert from 'node:assert/strict';
import { newtonSolve, solveStagedPath, FeaCoreError } from '../src/index.js';

/* A one-unknown hardening spring q + q^3 = P*u, stepped in u. */
function springProblem({ P = 3, maxJump = Infinity, eventAt = Infinity } = {}) {
  return {
    layout: () => ({ count: 1 }),
    pack: (s) => [s.q],
    residual: (q, L, stage, prev) => (Math.abs(stage.u - prev.u) > maxJump ? [NaN] : [q[0] + q[0] ** 3 - P * stage.u]),
    recover: (q, L, stage) => ({ q: q[0], u: stage.u }),
    tangentGroups: () => [{ cols: [{ k: 0, rows: [0] }] }],
    fdStep: () => 1e-7,
    tangentDrop: 0,
    initialActive: () => ({}),
    nextActive: () => ({}),
    eventReasons: (s) => (s.q > eventAt ? ['crossed'] : []),
    commit: (s) => s,
    compare: (a, b) => ({ coordinates: Math.abs(a.q - b.q), force: 0, sameActive: true }),
  };
}
const stage = (name, count, from = 0, to = 1) => ({ name, count, make: (u) => ({ u: from + (to - from) * u }) });

test('path driver: Newton with backtracking converges on a two-unknown system', () => {
  const r = newtonSolve({
    q0: [1, 0.5],
    residual: (q) => [q[0] ** 2 + q[1] ** 2 - 4, q[0] - q[1]],
    groups: [{ cols: [{ k: 0, rows: [0, 1] }] }, { cols: [{ k: 1, rows: [0, 1] }] }],
    fdStep: () => 1e-8,
    tangentDrop: 0,
    tolerance: 1e-10,
    maxIterations: 50,
    backtracks: 14,
  });
  assert.equal(r.converged, true);
  assert.ok(Math.abs(r.q[0] - Math.SQRT2) < 1e-9 && Math.abs(r.q[1] - Math.SQRT2) < 1e-9);
  const bad = newtonSolve({ q0: [1], residual: () => [NaN], groups: [], fdStep: () => 1e-8, tangentDrop: 0, tolerance: 1e-9, maxIterations: 5, backtracks: 3 });
  assert.equal(bad.converged, false);
});

test('path driver: staged path reaches the load and every accepted state satisfies the tolerance', () => {
  const accepted = [];
  const r = solveStagedPath({ problem: springProblem(), stages: [stage('Load', 4)], initial: { q: 0, u: 0 }, settings: { forceTolerance: 1e-9 }, onAccept: (s) => accepted.push(s) });
  assert.equal(r.ok, true);
  assert.equal(r.stepCount, 4);
  assert.deepEqual(accepted.map((s) => s.u), [0.25, 0.5, 0.75, 1]);
  for (const s of accepted) assert.ok(Math.abs(s.q + s.q ** 3 - 3 * s.u) <= 1e-9);
});

test('path driver: a failed step is cut back by halving, and the run stops below the minimum step', () => {
  const r = solveStagedPath({ problem: springProblem({ maxJump: 0.3 }), stages: [stage('Load', 1)], initial: { q: 0, u: 0 }, settings: { forceTolerance: 1e-9 } });
  assert.equal(r.ok, true);
  assert.ok(r.cutbacks > 0);
  assert.equal(r.state.u, 1);
  const never = solveStagedPath({ problem: springProblem({ maxJump: 0 }), stages: [stage('Load', 1)], initial: { q: 0, u: 0 }, settings: { forceTolerance: 1e-9, minStep: 1e-3 } });
  assert.equal(never.ok, false);
  assert.match(never.termination, /^Load unresolved/);
  assert.equal(never.stepCount, 0);
});

test('path driver: the first occurrence of an event is bracketed to the event step', () => {
  const accepted = [];
  const r = solveStagedPath({ problem: springProblem({ eventAt: 0.9 }), stages: [stage('Load', 4)], initial: { q: 0, u: 0 }, settings: { forceTolerance: 1e-10, eventStep: 1e-3 }, onAccept: (s) => accepted.push(s) });
  assert.equal(r.ok, true);
  const i = accepted.findIndex((s) => s.q > 0.9);
  assert.ok(i > 0);
  assert.ok(accepted[i].u - accepted[i - 1].u <= 1e-3, 'step that first shows the event is no longer than eventStep');
  assert.ok(accepted[i - 1].q <= 0.9);
});

test('path driver: pause after a stage and resume equals the uninterrupted path; damaged or foreign checkpoints are refused', () => {
  const stages = [stage('A', 3, 0, 0.5), stage('B', 3, 0.5, 1)];
  const settings = { forceTolerance: 1e-10 };
  const full = solveStagedPath({ problem: springProblem(), stages, initial: { q: 0, u: 0 }, settings, identity: { case: 1 } });
  const paused = solveStagedPath({ problem: springProblem(), stages, initial: { q: 0, u: 0 }, settings, identity: { case: 1 }, pauseAfter: 'A', checkpointExtra: () => ({ note: 'kept' }) });
  assert.equal(paused.paused, true);
  assert.equal(paused.stepCount, 3);
  const saved = JSON.parse(JSON.stringify(paused.checkpoint));
  const resumed = solveStagedPath({ problem: springProblem(), stages, initial: { q: 0, u: 0 }, settings, identity: { case: 1 }, resume: saved });
  assert.equal(resumed.resume.ok, true);
  assert.deepEqual(resumed.resume.extra, { note: 'kept' });
  assert.equal(resumed.stepCount, full.stepCount);
  assert.equal(resumed.state.q, full.state.q);
  const damaged = JSON.parse(JSON.stringify(saved));
  damaged.payload.state.q += 1e-3;
  assert.match(solveStagedPath({ problem: springProblem(), stages, initial: { q: 0, u: 0 }, settings, identity: { case: 1 }, resume: damaged }).resume.reason, /integrity/);
  assert.match(solveStagedPath({ problem: springProblem(), stages, initial: { q: 0, u: 0 }, settings, identity: { case: 2 }, resume: saved }).resume.reason, /changed/);
});

test('path driver: invalid settings are refused with a named code', () => {
  assert.throws(() => solveStagedPath({ problem: springProblem(), stages: [stage('Load', 1)], initial: { q: 0, u: 0 }, settings: { forceTolerance: 0 } }), (e) => e instanceof FeaCoreError && e.code === 'PATH_SETTINGS_INVALID');
  assert.throws(() => solveStagedPath({ problem: springProblem(), stages: [], initial: { q: 0, u: 0 } }), (e) => e instanceof FeaCoreError && e.code === 'PATH_STAGES_INVALID');
});
