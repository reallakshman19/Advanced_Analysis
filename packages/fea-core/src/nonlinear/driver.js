import { fail, FeaCoreError } from '../errors.js';
import { requireModel } from '../model.js';
import { buildDofMap, indexOf } from '../dof-map.js';
import { ROTATION_DOFS, TRANSLATION_DOFS } from '../dofs.js';
import { luSolve } from './lu.js';
import {
  linearElementOperator, springOperator, pointContactOperator, corotationalBeamOperator,
  requireContact, requireUnilateral, requireBeam,
} from './operators.js';
import { stableStringify, fnv1a } from './checkpoint-codec.js';

/**
 * Nonlinear static driver (phase 2).
 *
 * It generalises PU-A1 R10 solveActive() / solve() / path():
 *  - Newton with PU-A1's backtracking rule: try step fractions 2^-j,
 *    j = 0..13, and accept the first whose residual is below
 *    err * (1 - 1e-5 * 2^-j) or within tolerance;
 *  - an outer active-set loop over unilateral supports, with cycle detection
 *    by hashing the active set and a budget of 20 changes;
 *  - load stepping per stage: start at 1/increments, halve on failure,
 *    grow by 1.5 after success up to 1/increments, stop when the step falls
 *    below the minimum fraction or the cutback budget is spent, keeping the
 *    last accepted state;
 *  - optional event refinement (PU-A1's rule, with contact slip, contact
 *    opening and support opening as the events): after the first accepted
 *    step of the run, a step that brings an event not yet seen in the stage
 *    is halved while the step is larger than `eventStep`;
 *  - trial / commit / rollback: operator states change only when a step is
 *    accepted;
 *  - checkpoint after any accepted step or stage, and resume that
 *    reproduces the continuous run exactly.
 *
 * Differences from PU-A1, by design: SI units; separate force (N) and moment
 * (N*m) residual tolerances; analytic operator tangents where the operator
 * has one (PU-A1 differences the whole residual); nonsymmetric tangents
 * always go to LU; a singular tangent is a failed step, never patched.
 *
 * Residual R = F_int(u) - F_ext. At a constrained DOF, R is the force the
 * support exerts on the structure.
 */

export const NONLINEAR_ENGINE = Object.freeze({ id: 'fea-core', version: '0.2.0', phase: 'phase-2-nonlinear-driver' });

export const NONLINEAR_DEFAULTS = Object.freeze({
  forceTolerance: 1e-3, // N
  momentTolerance: 1e-6, // N*m
  maxIterations: 80,
  lineSearchHalvings: 14,
  maxActiveSetChanges: 20,
  minStepFraction: 1 / 256,
  maxCutbacks: 16,
  stepGrowth: 1.5,
  eventStep: null,
  gapTolerance: 1e-11, // m (PU-A1 uses 1e-8 mm)
  supportForceTolerance: null, // N; null = forceTolerance
  maxAcceptedSteps: 5000,
});

export const RUN_STATUS = Object.freeze({ COMPLETED: 'COMPLETED', PAUSED: 'PAUSED', NOT_CONVERGED: 'NOT_CONVERGED' });

const key = (node, dof) => `${node}\u0000${dof}`;

function requireSettings(settings) {
  const s = { ...NONLINEAR_DEFAULTS, ...settings };
  for (const k of ['forceTolerance', 'momentTolerance', 'minStepFraction', 'stepGrowth', 'gapTolerance']) {
    if (!(Number.isFinite(s[k]) && s[k] > 0)) fail(`Solver setting ${k} must be a positive number.`, 'SOLVER_SETTING_INVALID', { key: k, value: s[k] });
  }
  for (const k of ['maxIterations', 'lineSearchHalvings', 'maxActiveSetChanges', 'maxCutbacks', 'maxAcceptedSteps']) {
    if (!(Number.isInteger(s[k]) && s[k] >= 0)) fail(`Solver setting ${k} must be a whole number.`, 'SOLVER_SETTING_INVALID', { key: k, value: s[k] });
  }
  if (s.eventStep !== null && !(Number.isFinite(s.eventStep) && s.eventStep > 0)) fail('eventStep must be null or positive.', 'SOLVER_SETTING_INVALID', { key: 'eventStep' });
  if (s.supportForceTolerance === null) s.supportForceTolerance = s.forceTolerance;
  return Object.freeze(s);
}

/** Validate a nonlinear model and build its operators and DOF map. */
export function prepareNonlinearModel(model) {
  requireModel(model);
  for (const k of ['nonlinearElements', 'contacts', 'unilateralSupports', 'stages']) {
    if (!Array.isArray(model[k])) fail(`model.${k} must be an array (use [] when empty).`, 'MODEL_INVALID', { key: k });
  }
  if (model.stages.length === 0) fail('A nonlinear model needs at least one stage.', 'MODEL_STAGES_MISSING');
  const knownNodes = new Set(model.nodes.map((n) => n.id));
  const nodesById = new Map(model.nodes.map((n) => [n.id, n]));
  model.nonlinearElements.forEach((b, i) => requireBeam(b, i, knownNodes));
  model.contacts.forEach((c, i) => requireContact(c, i, knownNodes));
  model.unilateralSupports.forEach((s, i) => requireUnilateral(s, i, knownNodes));
  const ids = [...model.elements, ...model.nonlinearElements, ...model.contacts, ...model.unilateralSupports].map((x) => x.id);
  if (new Set(ids).size !== ids.length) fail('Element, contact and support ids must be unique.', 'MODEL_ID_DUPLICATE');

  const operators = [
    ...model.elements.map(linearElementOperator),
    ...model.nonlinearElements.map((b) => corotationalBeamOperator(b, nodesById)),
    ...model.springs.map(springOperator),
    ...model.contacts.map(pointContactOperator),
  ];
  const pseudo = [
    ...model.elements,
    ...operators.filter((o) => o.kind !== 'linear-element' && o.kind !== 'spring').flatMap((o) => o.dofs.map((d, i) => ({ id: `${o.id}#${i}`, nodes: [d.node], dofs: [d.dof] }))),
    ...model.unilateralSupports.map((s) => ({ id: s.id, nodes: [s.node], dofs: [s.dof] })),
  ];
  const dofMap = buildDofMap({ nodes: model.nodes, elements: pseudo, springs: model.springs });
  const at = (node, dof) => indexOf(dofMap, node, dof);
  const opIndex = operators.map((o) => o.dofs.map((d) => at(d.node, d.dof)));
  const isRotation = dofMap.entries.map((e) => ROTATION_DOFS.includes(e.dof));

  const supportIndex = new Map();
  for (const s of model.supports) supportIndex.set(at(s.node, s.dof), s.value);
  const unilateral = model.unilateralSupports.map((s) => ({ ...s, index: at(s.node, s.dof) }));
  for (const s of unilateral) if (supportIndex.has(s.index)) fail(`Unilateral support ${s.id} sits on a fixed support DOF.`, 'MODEL_UNILATERAL_INVALID', { support: s.id });

  const stages = model.stages.map((stage, si) => {
    if (typeof stage?.name !== 'string' || !stage.name) fail(`stages[${si}] needs a name.`, 'MODEL_STAGE_INVALID', { index: si });
    if (!(Number.isInteger(stage.increments) && stage.increments >= 1)) fail(`Stage ${stage.name} needs a whole number of increments >= 1.`, 'MODEL_STAGE_INVALID', { stage: stage.name });
    const loads = (stage.loads ?? []).map((l) => {
      if (!Number.isFinite(l?.value)) fail(`Stage ${stage.name} load needs a finite end value.`, 'MODEL_STAGE_LOAD_MISSING', { stage: stage.name });
      return { index: at(l.node, l.dof), value: l.value };
    });
    const prescribed = (stage.prescribed ?? []).map((p) => {
      if (!Number.isFinite(p?.value)) fail(`Stage ${stage.name} prescribed displacement needs a finite end value.`, 'MODEL_STAGE_PRESCRIBED_MISSING', { stage: stage.name });
      const index = at(p.node, p.dof);
      if (unilateral.some((s) => s.index === index)) fail(`Stage ${stage.name} prescribes a unilateral support DOF.`, 'MODEL_STAGE_INVALID', { stage: stage.name });
      return { index, value: p.value };
    });
    return { name: stage.name, increments: stage.increments, loads, prescribed };
  });
  const baseLoads = new Array(dofMap.dofCount).fill(0);
  for (const l of model.loads) baseLoads[at(l.node, l.dof)] += l.value;

  return { model, operators, opIndex, dofMap, isRotation, supportIndex, unilateral, stages, baseLoads };
}

/* ---------------- one evaluation of all operators ---------------- */

function evaluateAll(P, u, opStates) {
  const n = P.dofMap.dofCount;
  const fint = new Array(n).fill(0);
  const fground = new Array(n).fill(0);
  const K = Array.from({ length: n }, () => new Array(n).fill(0));
  let energy = 0;
  let dissipation = 0;
  const results = [];
  P.operators.forEach((op, k) => {
    const idx = P.opIndex[k];
    const r = op.evaluate(idx.map((i) => u[i]), opStates[k]);
    idx.forEach((gi, a) => {
      fint[gi] += r.force[a];
      if (op.grounded) fground[gi] += r.force[a];
      idx.forEach((gj, b) => { K[gi][gj] += r.tangent[a][b]; });
    });
    energy += r.energy;
    dissipation += r.dissipation;
    results.push(r);
  });
  return { fint, fground, K, energy, dissipation, results };
}

/* ---------------- step state ---------------- */

function stageFrame(P, stageIndex, committedU, previousEnd) {
  const stage = P.stages[stageIndex];
  const loadStart = previousEnd.loads.slice();
  const loadEnd = loadStart.slice();
  for (const l of stage.loads) loadEnd[l.index] = l.value;
  const fixedStart = new Map(previousEnd.fixed);
  const fixedEnd = new Map(previousEnd.fixed);
  for (const p of stage.prescribed) {
    fixedStart.set(p.index, fixedStart.has(p.index) ? fixedStart.get(p.index) : committedU[p.index]);
    fixedEnd.set(p.index, p.value);
  }
  return { loadStart, loadEnd, fixedStart, fixedEnd };
}

function targetsAt(frame, lambda) {
  const fext = frame.loadStart.map((a, i) => a + lambda * (frame.loadEnd[i] - a));
  const fixed = new Map();
  for (const [i, a] of frame.fixedStart) fixed.set(i, a + lambda * (frame.fixedEnd.get(i) - a));
  return { fext, fixed };
}

function normalizedError(P, settings, R, free) {
  let force = 0;
  let moment = 0;
  for (const i of free) {
    const v = Math.abs(R[i]);
    if (!Number.isFinite(v)) return { err: Infinity, force: Infinity, moment: Infinity };
    if (P.isRotation[i]) moment = Math.max(moment, v); else force = Math.max(force, v);
  }
  return { err: Math.max(force / settings.forceTolerance, moment / settings.momentTolerance), force, moment };
}

/** Newton for one active set. Returns a converged trial or { failed }. */
function newton(P, settings, committed, targets, closed, guess) {
  const n = P.dofMap.dofCount;
  const constrained = new Map(targets.fixed);
  P.unilateral.forEach((s, j) => { if (closed[j]) constrained.set(s.index, s.position); });
  const free = [];
  for (let i = 0; i < n; i += 1) if (!constrained.has(i)) free.push(i);
  let u = guess.slice();
  for (const [i, v] of constrained) u[i] = v;
  const residual = (ev) => ev.fint.map((v, i) => v - targets.fext[i]);
  let ev;
  try { ev = evaluateAll(P, u, committed.opStates); } catch (e) { return { failed: true, reason: 'operator refused the state', error: e instanceof FeaCoreError ? e.code : String(e) }; }
  let R = residual(ev);
  let e = normalizedError(P, settings, R, free);
  for (let iter = 0; iter <= settings.maxIterations; iter += 1) {
    if (!Number.isFinite(e.err)) return { failed: true, reason: 'residual not finite', iterations: iter };
    if (e.err <= 1) return { u, ev, R, free, iterations: iter, residualForce: e.force, residualMoment: e.moment };
    if (iter === settings.maxIterations) break;
    let dx;
    try {
      dx = luSolve(free.map((i) => free.map((j) => ev.K[i][j])), free.map((i) => -R[i]));
    } catch (err) {
      if (err instanceof FeaCoreError) return { failed: true, reason: err.code, iterations: iter, error: e };
      throw err;
    }
    let accepted = false;
    for (let j = 0; j < settings.lineSearchHalvings; j += 1) {
      const k = 2 ** -j;
      const trialU = u.slice();
      free.forEach((i, a) => { trialU[i] += k * dx[a]; });
      let tev;
      try { tev = evaluateAll(P, trialU, committed.opStates); } catch { continue; }
      const tR = residual(tev);
      const te = normalizedError(P, settings, tR, free);
      if (Number.isFinite(te.err) && (te.err < e.err * (1 - 1e-5 * k) || te.err <= 1)) {
        u = trialU; ev = tev; R = tR; e = te; accepted = true;
        break;
      }
    }
    if (!accepted) return { failed: true, reason: 'line search found no descent', iterations: iter, error: e };
  }
  return { failed: true, reason: 'iteration limit', iterations: settings.maxIterations, error: e };
}

/** Active-set loop over unilateral supports (PU-A1 solve()). */
function solveStep(P, settings, committed, targets) {
  let closed = committed.closed.slice();
  let guess = committed.u;
  const seen = new Set();
  for (let change = 0; change < settings.maxActiveSetChanges; change += 1) {
    const k = closed.map((c) => (c ? '1' : '0')).join('');
    if (seen.has(k)) return { failed: true, reason: 'active-set cycle' };
    seen.add(k);
    const r = newton(P, settings, committed, targets, closed, guess);
    if (r.failed) return r;
    const next = closed.slice();
    P.unilateral.forEach((s, j) => {
      if (closed[j] && s.direction * r.R[s.index] < -settings.supportForceTolerance) next[j] = false;
      if (!closed[j] && s.direction * (r.u[s.index] - s.position) < -settings.gapTolerance) next[j] = true;
    });
    if (next.every((v, j) => v === closed[j])) return { ...r, closed, activeSetChanges: change };
    guess = r.u;
    closed = next;
  }
  return { failed: true, reason: 'active-set budget' };
}

function flagsOf(P, r) {
  const flags = {};
  P.operators.forEach((op, k) => { if (op.kind === 'point-contact') flags[op.id] = r.ev.results[k].flag; });
  P.unilateral.forEach((s, j) => { flags[s.id] = r.closed[j] ? 'closed' : 'open'; });
  return flags;
}

function stepRecord(P, settings, r, info) {
  const { R, ev, u } = r;
  const n = P.dofMap.dofCount;
  const freeSet = new Set(r.free);
  /* Global force balance: external loads + support forces + ground contact forces. */
  const balance = {};
  for (const d of TRANSLATION_DOFS) balance[d] = 0;
  for (let i = 0; i < n; i += 1) {
    const d = P.dofMap.entries[i].dof;
    if (!(d in balance)) continue;
    const support = freeSet.has(i) ? 0 : R[i];
    balance[d] += info.fext[i] + support - ev.fground[i];
  }
  const forceBalance = Math.max(...Object.values(balance).map(Math.abs));
  const counts = { open: 0, stick: 0, slip: 0 };
  const contacts = [];
  P.operators.forEach((op, k) => {
    if (op.kind !== 'point-contact') return;
    const res = ev.results[k];
    counts[res.flag] += 1;
    contacts.push({ id: op.id, state: res.flag, normalForce: res.normalForce, tangentialForce: res.trial.tangentialForce.slice() });
  });
  const supports = P.unilateral.map((s, j) => ({ id: s.id, closed: r.closed[j], force: r.closed[j] ? R[s.index] : 0, gap: s.direction * (u[s.index] - s.position) }));
  const residualOk = r.residualForce <= settings.forceTolerance && r.residualMoment <= settings.momentTolerance;
  const balanceOk = forceBalance <= Math.max(settings.forceTolerance * Math.max(1, r.free.length), 1e-9 * Math.max(1, ...info.fext.map(Math.abs)));
  return {
    index: info.index,
    stage: info.stage,
    lambda: info.lambda,
    stepFraction: info.h,
    iterations: r.iterations,
    activeSetChanges: r.activeSetChanges,
    residualForce: r.residualForce,
    residualMoment: r.residualMoment,
    forceBalance,
    equilibrium: residualOk && balanceOk ? 'PASS' : 'FAIL',
    energy: ev.energy,
    dissipation: info.dissipation,
    contactCounts: counts,
    contacts,
    supports,
    u: u.slice(),
  };
}

/* ---------------- run state, checkpoint ---------------- */

function initialRun(P) {
  const n = P.dofMap.dofCount;
  const u = new Array(n).fill(0);
  for (const [i, v] of P.supportIndex) u[i] = v;
  P.unilateral.forEach((s) => { if (s.initiallyClosed) u[s.index] = s.position; });
  return {
    u,
    opStates: P.operators.map((o) => o.initialState()),
    closed: P.unilateral.map((s) => s.initiallyClosed),
    dissipation: 0,
    stageIndex: 0,
    t: 0,
    h: null,
    stageCutbacks: 0,
    seen: null,
    stageEnd: { loads: P.baseLoads.slice(), fixed: [...P.supportIndex.entries()] },
    frame: null,
    acceptedSteps: 0,
  };
}

const CHECKPOINT_SCHEMA = 'fea-core-nonlinear-checkpoint/v1';

function modelHash(model, settings) {
  return fnv1a(stableStringify({ model, settings }));
}

function serializeRun(run) {
  return {
    u: run.u,
    opStates: run.opStates,
    closed: run.closed,
    dissipation: run.dissipation,
    stageIndex: run.stageIndex,
    t: run.t,
    h: run.h,
    stageCutbacks: run.stageCutbacks,
    seen: run.seen ? [...run.seen].sort() : null,
    stageEnd: run.stageEnd,
    frame: run.frame ? {
      loadStart: run.frame.loadStart,
      loadEnd: run.frame.loadEnd,
      fixedStart: [...run.frame.fixedStart.entries()],
      fixedEnd: [...run.frame.fixedEnd.entries()],
    } : null,
    acceptedSteps: run.acceptedSteps,
  };
}

function deserializeRun(s) {
  return {
    ...s,
    seen: s.seen ? new Set(s.seen) : null,
    frame: s.frame ? { loadStart: s.frame.loadStart, loadEnd: s.frame.loadEnd, fixedStart: new Map(s.frame.fixedStart), fixedEnd: new Map(s.frame.fixedEnd) } : null,
  };
}

/** A checkpoint is plain JSON text: committed operator states plus the load-step position. */
export function createCheckpoint(model, settings, run) {
  const payload = { schema: CHECKPOINT_SCHEMA, engine: NONLINEAR_ENGINE, modelHash: modelHash(model, settings), run: serializeRun(run) };
  const body = stableStringify(payload);
  return stableStringify({ checksum: fnv1a(body), payload });
}

export function readCheckpoint(text, model, settings) {
  let parsed;
  try { parsed = JSON.parse(text); } catch { fail('Checkpoint is not valid JSON.', 'CHECKPOINT_CORRUPT'); }
  if (!parsed || typeof parsed !== 'object' || !parsed.payload) fail('Checkpoint has no payload.', 'CHECKPOINT_CORRUPT');
  if (fnv1a(stableStringify(parsed.payload)) !== parsed.checksum) fail('Checkpoint checksum does not match its contents.', 'CHECKPOINT_CORRUPT');
  const p = parsed.payload;
  if (p.schema !== CHECKPOINT_SCHEMA) fail('Checkpoint schema is not supported.', 'CHECKPOINT_SCHEMA_UNSUPPORTED', { schema: p.schema ?? null });
  if (p.modelHash !== modelHash(model, settings)) fail('Checkpoint was made for a different model or different solver settings.', 'CHECKPOINT_MODEL_CHANGED');
  return deserializeRun(p.run);
}

/* ---------------- the driver ---------------- */

/**
 * @param {object} model  phase 1 model plus nonlinearElements, contacts, unilateralSupports, stages
 * @param {object} settings  overrides of NONLINEAR_DEFAULTS
 * @param {object} options  { resumeFrom: checkpoint text, pauseAfterStage: name, pauseAfterSteps: n }
 */
export function solveNonlinearStatic(model, settings = {}, options = {}) {
  const S = requireSettings(settings);
  const P = prepareNonlinearModel(model);
  const userSettings = { ...settings };
  let run = options.resumeFrom ? readCheckpoint(options.resumeFrom, model, userSettings) : initialRun(P);
  const steps = [];
  const finish = (status, extra = {}) => ({
    engine: NONLINEAR_ENGINE,
    status,
    settings: S,
    dofs: P.dofMap.entries.map((e) => ({ node: e.node, dof: e.dof })),
    steps,
    committed: { u: run.u.slice(), closed: run.closed.slice(), dissipation: run.dissipation, stageIndex: run.stageIndex, t: run.t },
    ...extra,
  });
  const pauseNow = (reason) => finish(RUN_STATUS.PAUSED, { pausedAfter: reason, checkpoint: createCheckpoint(model, userSettings, run) });

  while (run.stageIndex < P.stages.length) {
    const stage = P.stages[run.stageIndex];
    if (run.frame === null) {
      run.frame = stageFrame(P, run.stageIndex, run.u, { loads: run.stageEnd.loads, fixed: new Map(run.stageEnd.fixed) });
      run.t = 0;
      run.h = 1 / stage.increments;
      run.stageCutbacks = 0;
      run.seen = new Set();
    }
    while (run.t < 1 - 1e-12) {
      const lambda = Math.min(1, run.t + run.h);
      const targets = targetsAt(run.frame, lambda);
      const r = solveStep(P, S, run, targets);
      if (r.failed) {
        run.stageCutbacks += 1;
        run.h /= 2;
        if (run.h < S.minStepFraction || run.stageCutbacks > S.maxCutbacks) {
          return finish(RUN_STATUS.NOT_CONVERGED, {
            failure: { stage: stage.name, lambdaAttempted: lambda, lastAcceptedLambda: run.t, reason: r.reason, cutbacks: run.stageCutbacks, residual: r.error ?? null },
            checkpoint: createCheckpoint(model, userSettings, run),
          });
        }
        continue;
      }
      if (S.eventStep !== null) {
        const fresh = eventsOf(P, r).filter((k) => !run.seen.has(k));
        if (fresh.length && run.acceptedSteps > 0 && run.h > Math.max(S.eventStep, S.minStepFraction)) {
          run.h /= 2;
          continue;
        }
      }
      /* Commit. */
      for (const k of eventsOf(P, r)) run.seen.add(k);
      run.dissipation += r.ev.dissipation;
      run.opStates = r.ev.results.map((res, k) => (P.operators[k].kind === 'point-contact' ? res.trial : null));
      run.u = r.u;
      run.closed = r.closed.slice();
      run.acceptedSteps += 1;
      steps.push(stepRecord(P, S, r, { index: run.acceptedSteps, stage: stage.name, lambda, h: lambda - run.t, fext: targets.fext, dissipation: run.dissipation }));
      run.t = lambda;
      run.h = Math.min(1 / stage.increments, run.h * S.stepGrowth);
      if (run.acceptedSteps >= S.maxAcceptedSteps) return finish(RUN_STATUS.NOT_CONVERGED, { failure: { stage: stage.name, reason: 'accepted-step budget' } });
      if (options.pauseAfterSteps !== undefined && run.acceptedSteps === options.pauseAfterSteps && run.t < 1 - 1e-12) return pauseNow(`step ${run.acceptedSteps}`);
    }
    /* Stage complete: its end values become the next stage's start. */
    run.stageEnd = { loads: run.frame.loadEnd.slice(), fixed: [...run.frame.fixedEnd.entries()] };
    run.frame = null;
    run.stageIndex += 1;
    run.t = 0;
    if (options.pauseAfterStage === stage.name && run.stageIndex < P.stages.length) return pauseNow(`stage ${stage.name}`);
    if (options.pauseAfterSteps !== undefined && run.acceptedSteps === options.pauseAfterSteps && run.stageIndex < P.stages.length) return pauseNow(`step ${run.acceptedSteps}`);
  }
  return finish(RUN_STATUS.COMPLETED);
}

/* Events for refinement, PU-A1's 'reasons': a contact slipping or open, a support open. */
function eventsOf(P, r) {
  return Object.entries(flagsOf(P, r)).filter(([, f]) => f === 'slip' || f === 'open').map(([id, f]) => `${id}:${f}`);
}
