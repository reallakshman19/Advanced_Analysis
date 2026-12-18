import { FeaCoreError, fail } from '../errors.js';
import { luSolve } from './lu.js';
import { stableStringify, fnv1a } from './checkpoint-codec.js';

/**
 * Staged load path driver for models that describe themselves.
 *
 * Phase 2's solveNonlinearStatic() assembles a fixed list of operator kinds
 * on nodes. Some application models do not fit that shape: PU-A1's U-bolt
 * has kinematic end nodes driven by the bracket pose, draw unknowns with
 * force targets, unilateral seats and guides that change the unknown set,
 * and stage parameters that are functions of the load factor. This driver
 * takes such a model as a `problem` object and supplies the numerical part:
 *
 *  - Newton iteration on the max-norm of the residual, with a finite
 *    difference tangent built column group by column group, a dense LU solve
 *    (lu.js; a singular tangent fails the step, nothing is patched) and up to
 *    14 halving backtracks (accept e < err*(1 - 1e-5*k) or e <= tol);
 *  - an active-set loop around Newton (the problem says which constraints
 *    are active and how they change), with cycle detection and a budget;
 *  - stages stepped in a load factor u from 0 to 1, with cutback by halving
 *    down to `minStep`, growth by 1.5 up to 1/count, and refinement toward
 *    the first occurrence of each event the problem reports, down to
 *    `eventStep`;
 *  - pause after a stage and resume from a checkpoint, with the restored
 *    state re-solved at the boundary before it is reused.
 *
 * The rules are PU-A1 R10's path() / solveActive() / solve() (3D_Converters
 * PR460, converters/engineering-calculations/supports/pu-a1-r10.html), so a
 * port of the PU-A1 model gets the same path. Units are the problem's (SI
 * in fea-core); the driver only compares residual magnitudes with
 * `forceTolerance`.
 *
 * Problem interface (all functions are pure with respect to their inputs):
 *   layout(stage, active) -> { count, signature }   the unknowns for this active set
 *   pack(state, layout) -> number[]                  unknown vector from a state
 *   residual(q, layout, stage, prev) -> number[]    any non-finite entry fails the trial
 *   recover(q, layout, stage, prev) -> state        full converged state
 *   tangentGroups(layout) -> [{ cols: [{ k, rows: number[] }] }]
 *   fdStep(qk) -> number                             finite difference step for one unknown
 *   tangentDrop -> number                            entries with |d| <= tangentDrop are zero
 *   initialActive(stage, prev) -> active
 *   nextActive(stage, active, state, tolerance) -> active
 *   eventReasons(state, stageName) -> string[]      events used for step refinement
 *   commit(state, prev, stage) -> committed state    work, dissipation, history
 *   compare(saved, replayed) -> { coordinates, force, sameActive }   for resume checks
 */
export const PATH_DRIVER = Object.freeze({ id: 'fea-core-staged-path', version: '1.0.0' });

export const PATH_DEFAULTS = Object.freeze({
  maxIterations: 80,
  forceTolerance: 1e-3,
  backtracks: 14,
  minStep: 1e-5,
  eventStep: 1e-3,
  growth: 1.5,
  activeSetBudget: 20,
  stepBudget: 5000,
  resumeCoordinateTolerance: 1e-10,
});

const maxAbs = (r) => {
  let m = 0;
  for (const v of r) {
    const a = Math.abs(v);
    if (!(a <= m)) m = a;
  }
  return m;
};

function safeResidual(fn, q) {
  try {
    return fn(q);
  } catch (e) {
    if (e instanceof FeaCoreError) return null;
    throw e;
  }
}

/** Finite-difference tangent by column groups (columns in one group touch disjoint rows). */
export function groupedTangent({ q, r0, residual, groups, fdStep, tangentDrop }) {
  const n = q.length;
  const A = Array.from({ length: n }, () => new Float64Array(n));
  for (const gr of groups) {
    const p = q.slice();
    const h = new Map();
    for (const { k } of gr.cols) {
      const hk = fdStep(q[k]);
      h.set(k, hk);
      p[k] += hk;
    }
    const rr = safeResidual(residual, p);
    if (!rr) return null;
    for (const { k, rows } of gr.cols) {
      const hk = h.get(k);
      for (const i of rows) {
        const d = (rr[i] - r0[i]) / hk;
        if (Math.abs(d) > tangentDrop) A[i][k] = d;
      }
    }
  }
  return A;
}

/** Newton with backtracking on the max-norm of the residual (R10 solveActive rules). */
export function newtonSolve({ q0, residual, groups, fdStep, tangentDrop, tolerance, maxIterations, backtracks }) {
  let q = q0.slice();
  let err = Infinity;
  let iter = 0;
  for (; iter < maxIterations; iter += 1) {
    const r = safeResidual(residual, q);
    if (!r) { err = NaN; break; }
    err = maxAbs(r);
    if (!Number.isFinite(err)) break;
    if (err <= tolerance) return { converged: true, q, error: err, iterations: iter };
    const A = groupedTangent({ q, r0: r, residual, groups, fdStep, tangentDrop });
    if (!A) break;
    let dq;
    try {
      dq = luSolve(A, r.map((v) => -v));
    } catch (e) {
      if (e instanceof FeaCoreError) break;
      throw e;
    }
    if (!dq.every(Number.isFinite)) break;
    let accepted = false;
    for (let j = 0; j < backtracks; j += 1) {
      const k = 2 ** -j;
      const p = q.map((v, i) => v + k * dq[i]);
      const rp = safeResidual(residual, p);
      const e = rp ? maxAbs(rp) : NaN;
      if (Number.isFinite(e) && (e < err * (1 - 1e-5 * k) || e <= tolerance)) {
        q = p;
        accepted = true;
        break;
      }
    }
    if (!accepted) break;
  }
  return { converged: false, q, error: err, iterations: iter };
}

/** Solve one load level: Newton inside an active-set loop (R10 solve rules). */
export function solveActiveSet(problem, stage, prev, seed, settings) {
  const s = { ...PATH_DEFAULTS, ...settings };
  let active = problem.initialActive(stage, prev);
  let guess = seed || prev;
  const seen = new Set();
  for (let change = 0; change < s.activeSetBudget; change += 1) {
    const key = stableStringify(active);
    if (seen.has(key)) return { failed: true, error: s.forceTolerance, stage: stage.name, reason: 'Contact active-set cycle' };
    seen.add(key);
    const L = problem.layout(stage, active);
    const res = (q) => problem.residual(q, L, stage, prev);
    const n = newtonSolve({
      q0: problem.pack(guess, L),
      residual: res,
      groups: problem.tangentGroups(L),
      fdStep: problem.fdStep,
      tangentDrop: problem.tangentDrop,
      tolerance: s.forceTolerance,
      maxIterations: s.maxIterations,
      backtracks: s.backtracks,
    });
    if (!n.converged) return { failed: true, error: n.error, iterations: n.iterations, stage: stage.name };
    const state = problem.recover(n.q, L, stage, prev);
    state.iterations = n.iterations;
    state.residualMax = n.error;
    state.stage = stage.name;
    const next = problem.nextActive(stage, active, state, s.forceTolerance);
    if (stableStringify(next) === key) {
      state.activeSetChanges = change;
      return state;
    }
    guess = state;
    active = next;
  }
  return { failed: true, error: s.forceTolerance, stage: stage.name, reason: 'Contact active-set budget' };
}

const CHECKPOINT_SCHEMA = 'fea-core-path-checkpoint-1';

function makeCheckpoint(identity, payload) {
  const body = JSON.parse(JSON.stringify(payload));
  return { schema: CHECKPOINT_SCHEMA, engine: `${PATH_DRIVER.id}@${PATH_DRIVER.version}`, identity: fnv1a(stableStringify(identity)), payload: body, checksum: fnv1a(stableStringify(body)) };
}

function readCheckpoint(identity, receipt) {
  if (!receipt || receipt.schema !== CHECKPOINT_SCHEMA || receipt.engine !== `${PATH_DRIVER.id}@${PATH_DRIVER.version}`) return { ok: false, reason: 'Checkpoint schema or driver version differs' };
  if (receipt.identity !== fnv1a(stableStringify(identity))) return { ok: false, reason: 'Model or analysis settings changed' };
  let sum;
  try {
    sum = fnv1a(stableStringify(receipt.payload));
  } catch (e) {
    return { ok: false, reason: 'Checkpoint payload cannot be read' };
  }
  if (sum !== receipt.checksum) return { ok: false, reason: 'Checkpoint payload integrity differs' };
  const p = JSON.parse(JSON.stringify(receipt.payload));
  if (!p || !Array.isArray(p.completed) || p.completed.length === 0 || !p.state || !p.boundary || !Number.isInteger(p.cutbacks) || !Number.isInteger(p.stepCount)) return { ok: false, reason: 'Checkpoint history is incomplete' };
  return { ok: true, payload: p };
}

/**
 * Step a list of stages.
 *
 * @param {object} args
 * @param {object} args.problem   see the interface above
 * @param {{name:string, count:number, make:(u:number)=>object, seed?:object|null}[]} args.stages
 * @param {object} args.initial   committed starting state
 * @param {object} [args.settings]  PATH_DEFAULTS overrides
 * @param {(state:object, stage:object, counts:{stepCount:number, cutbacks:number})=>void} [args.onAccept]  called with each committed state
 * @param {number} [args.acceptedBefore]  accepted steps already recorded by the caller before this path (an installed state taken over from elsewhere); counts toward first-event refinement and the step budget
 * @param {object} [args.identity]  model identity written into checkpoints
 * @param {string|null} [args.pauseAfter]  stage name after which to stop and return a checkpoint
 * @param {object|null} [args.resume]  checkpoint to continue from
 * @param {string[]} [args.resumableStages]  stage boundaries that may be checkpointed
 * @param {() => any} [args.checkpointExtra]  caller data stored with a checkpoint and returned on resume
 */
export function solveStagedPath({ problem, stages, initial, settings = {}, onAccept = () => {}, identity = null, pauseAfter = null, resume = null, resumableStages = null, checkpointExtra = null, acceptedBefore = 0 }) {
  const s = { ...PATH_DEFAULTS, ...settings };
  for (const k of ['forceTolerance', 'minStep', 'eventStep', 'growth']) {
    if (!(Number.isFinite(s[k]) && s[k] > 0)) fail(`Path setting ${k} must be positive.`, 'PATH_SETTINGS_INVALID', { name: k, value: s[k] });
  }
  if (!Array.isArray(stages) || stages.length === 0) fail('Path needs at least one stage.', 'PATH_STAGES_INVALID');
  let prev = initial;
  let completed = [];
  let cutbacks = 0;
  let stepCount = Number.isInteger(acceptedBefore) && acceptedBefore > 0 ? acceptedBefore : 0;
  let termination = 'Completed';
  let resumeResult = null;
  if (resume) {
    const decoded = readCheckpoint(identity, resume);
    let verified = decoded;
    if (decoded.ok) {
      const p = decoded.payload;
      const names = stages.map((st) => st.name);
      const boundaryName = p.completed.at(-1);
      if (JSON.stringify(p.completed) !== JSON.stringify(names.slice(0, p.completed.length)) || (resumableStages && !resumableStages.includes(boundaryName))) {
        verified = { ok: false, reason: 'Checkpoint is not a supported stage boundary' };
      } else {
        const replay = solveActiveSet(problem, p.boundary, p.state, null, s);
        if (replay.failed) verified = { ok: false, reason: 'Checkpoint equilibrium replay unresolved' };
        else {
          const d = problem.compare(p.state, replay);
          if (!(d.coordinates <= s.resumeCoordinateTolerance) || !(d.force <= Math.max(s.forceTolerance, 1e-7)) || !d.sameActive) verified = { ok: false, reason: 'Checkpoint state changes on fixed-boundary equilibrium replay', ...d };
          else verified = { ok: true, payload: p, verification: { ...d, residual: replay.residualMax } };
        }
      }
    }
    resumeResult = { ok: verified.ok, reason: verified.reason ?? null, verification: verified.verification ?? null, extra: verified.ok ? verified.payload.extra ?? null : null };
    if (verified.ok) {
      const p = verified.payload;
      prev = p.state;
      completed = p.completed.slice();
      cutbacks = p.cutbacks;
      stepCount = p.stepCount;
    }
  }
  let checkpoint = null;
  let ok = true;
  for (const stage of stages) {
    if (completed.includes(stage.name)) continue;
    let boundary = null;
    let t = 0;
    let h = 1 / stage.count;
    const seen = new Set();
    let stageOk = true;
    while (t < 1 - 1e-10) {
      const u = Math.min(1, t + h);
      const params = { ...stage.make(u), name: stage.name };
      const result = solveActiveSet(problem, params, prev, t === 0 ? stage.seed ?? null : null, s);
      if (result.failed) {
        cutbacks += 1;
        h /= 2;
        if (h < s.minStep) {
          termination = `${stage.name} unresolved: residual ${Number(result.error).toPrecision(5)} N; last accepted state retained`;
          stageOk = false;
          break;
        }
        continue;
      }
      const reasons = problem.eventReasons(result, stage.name);
      const fresh = reasons.filter((k) => !seen.has(k));
      if (fresh.length && stepCount > 0 && h > Math.max(s.eventStep, s.minStep)) {
        h /= 2;
        continue;
      }
      for (const k of reasons) seen.add(k);
      prev = problem.commit(result, prev, params);
      stepCount += 1;
      onAccept(prev, params, { stepCount, cutbacks });
      boundary = params;
      t = u;
      h = Math.min(1 / stage.count, h * s.growth);
      if (stepCount > s.stepBudget) {
        termination = 'Accepted-step budget reached';
        stageOk = false;
        break;
      }
    }
    if (!stageOk) { ok = false; break; }
    completed.push(stage.name);
    if (pauseAfter === stage.name && (!resumableStages || resumableStages.includes(stage.name))) {
      checkpoint = makeCheckpoint(identity, { completed, state: prev, boundary, cutbacks, stepCount, extra: checkpointExtra ? checkpointExtra() : null });
      termination = `Paused at accepted stage ${stage.name}`;
      break;
    }
  }
  return { ok, paused: checkpoint !== null, checkpoint, resume: resumeResult, termination, completed, cutbacks, stepCount, state: prev };
}
