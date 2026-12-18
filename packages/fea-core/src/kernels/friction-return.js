import { fail } from '../errors.js';

/**
 * Coulomb friction return map: the one friction algorithm in fea-core.
 *
 * Algorithm (phase 2 decision): elastic predictor and radial return with the
 * friction cap held fixed during one evaluation, plus the consistent slip
 * tangent. The three codes in use solve the same law three ways:
 *   - CL-A1 frictionReturn() / vectorReturn(): 2D vector return map;
 *   - PU-A1 coulomb(): the same map in 1D, written with the previous traction;
 *   - advanced_analysis CAESAR benchmark: a stick spring up to mu*N, then a
 *     constant sliding force, solved by fixed-point iteration.
 * The law is identical (spring up to the cap, then a force of size cap along
 * the trial direction). fea-core keeps the return map because it gives a
 * tangent that Newton can use; the CAESAR fixed-point loop is a solution
 * strategy, not a different law.
 *
 * The arithmetic of `frictionReturn` is copied from PR460's common
 * fixedCapFriction() (3D_Converters converters/engineering-calculations/
 * common-fea/friction-contract.js), which PR460 checked against both CL-A1
 * return maps. Changes: any dimension 1 to 3, SI names, and a refusal with a
 * named code instead of `null` on bad input.
 *
 * Units are whatever the caller uses consistently; fea-core passes SI
 * (m, N/m, N, N*m).
 *
 * Sign convention: `force` is the generalized resistance and points along the
 * elastic trial displacement (positive opposes relative motion when it is
 * added to the internal force of the assembled residual).
 */
export const FRICTION_ALGORITHM = Object.freeze({
  id: 'fea-core-friction-return',
  version: '1.0.0',
  law: 'Coulomb, fixed cap per evaluation',
  method: 'elastic predictor, radial return, consistent slip tangent',
});

export const FRICTION_STATES = Object.freeze({
  STICK: 'stick',
  SLIP: 'slip',
  YIELD_BOUNDARY: 'yield-boundary',
  ZERO_CAP: 'zero-cap',
});

/**
 * @param {object} args
 * @param {number[]} args.trial  elastic trial displacement, length 1..3 (m)
 * @param {number}   args.stiffness  tangential stiffness k > 0 (N/m)
 * @param {number}   args.cap  friction cap >= 0 (N), usually mu * normal force
 */
export function frictionReturn({ trial, stiffness, cap }) {
  if (!Array.isArray(trial) || trial.length < 1 || trial.length > 3 || !trial.every(Number.isFinite)) {
    fail('Friction trial displacement must be 1 to 3 finite numbers.', 'FRICTION_TRIAL_INVALID', { trial });
  }
  if (!(Number.isFinite(stiffness) && stiffness > 0)) fail('Friction stiffness must be finite and positive.', 'FRICTION_STIFFNESS_INVALID', { stiffness });
  if (!(Number.isFinite(cap) && cap >= 0)) fail('Friction cap must be finite and not negative.', 'FRICTION_CAP_INVALID', { cap });
  const k = stiffness;
  const n = trial.length;
  const d = Math.hypot(...trial);
  const limit = cap / k;
  if (!Number.isFinite(d) || !Number.isFinite(limit)) fail('Friction trial is not finite.', 'FRICTION_TRIAL_INVALID', { trial });
  const zero = () => Array.from({ length: n }, () => 0);
  const matrix = (f) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => f(i, j)));
  if (cap === 0) {
    return Object.freeze({
      force: zero(),
      plasticIncrement: trial.slice(),
      tangent: matrix(() => 0),
      capDerivative: null,
      recoverableEnergy: 0,
      dissipation: 0,
      potential: 0,
      state: FRICTION_STATES.ZERO_CAP,
    });
  }
  const u = d === 0 ? zero() : trial.map((v) => v / d);
  const on = d === limit;
  const slip = d > limit;
  const q = slip ? u.map((v) => v * cap) : trial.map((v) => k * v);
  const plastic = slip ? trial.map((v, i) => v - q[i] / k) : zero();
  const recoverable = q.reduce((s, v) => s + v * v, 0) / (2 * k);
  const dissipation = q.reduce((s, v, i) => s + v * plastic[i], 0);
  /* At exactly d === cap/k the map has no unique derivative; the caller picks a one-sided tangent. */
  const tangent = on ? null : slip ? matrix((i, j) => (cap / d) * ((i === j ? 1 : 0) - u[i] * u[j])) : matrix((i, j) => (i === j ? k : 0));
  return Object.freeze({
    force: q,
    plasticIncrement: plastic,
    tangent,
    capDerivative: on ? null : slip ? u : zero(),
    recoverableEnergy: recoverable,
    dissipation,
    potential: recoverable + dissipation,
    state: on ? FRICTION_STATES.YIELD_BOUNDARY : slip ? FRICTION_STATES.SLIP : FRICTION_STATES.STICK,
  });
}

/** Fast test for valid penalty contact inputs; refuseContactInputs names the problem. */
function contactInputsValid(g, ds, prev, kn, kt, mu) {
  return Number.isFinite(g) && Number.isFinite(ds) && Number.isFinite(prev) && Number.isFinite(kn) && Number.isFinite(kt) && Number.isFinite(mu)
    && kn > 0 && kt >= 0 && mu >= 0;
}

function refuseContactInputs(values) {
  for (const [name, v] of Object.entries(values)) {
    if (!Number.isFinite(v)) fail(`Penalty contact input ${name} must be finite.`, 'CONTACT_INPUT_INVALID', { name, value: v });
  }
  const { normalStiffness: kn, tangentialStiffness: kt, mu } = values;
  if (!(kn > 0)) fail('Normal penalty stiffness must be positive.', 'CONTACT_INPUT_INVALID', { normalStiffness: kn });
  if (kt < 0 || mu < 0) fail('Tangential stiffness and friction coefficient must not be negative.', 'CONTACT_INPUT_INVALID', { tangentialStiffness: kt, mu });
}

/**
 * Traction of `frictionReturn` in one direction, without building its
 * tangent, state or energy records: t = -force for the trial
 * e = ds - prev/kt, stiffness kt > 0 and cap mu*p. Same arithmetic as
 * frictionReturn with n = 1 (hypot of one number is its absolute value, and
 * the unit direction is e/d), so the result is the same to the last bit; a
 * check in test/pu-a1-kernels.test.js compares the two. Inputs it cannot
 * handle go to frictionReturn itself, which refuses them.
 */
function returnTraction1D(ds, prev, kt, cap) {
  const e = ds - prev / kt;
  const d = Math.abs(e);
  const limit = cap / kt;
  if (!Number.isFinite(d) || !Number.isFinite(limit)) {
    const f = frictionReturn({ trial: [e], stiffness: kt, cap }).force[0];
    return f === 0 ? 0 : -f;
  }
  if (cap === 0) return 0;
  const q = d > limit ? (e / d) * cap : kt * e;
  return q === 0 ? 0 : -q;
}

/**
 * PU-A1's 1D penalty contact with Coulomb friction, on the arithmetic of
 * `frictionReturn` (through returnTraction1D, which skips the tangent
 * records this kernel never returns).
 *
 * Mirrors PU-A1 R10 coulomb(g, ds, prev, kn, kt, mu): normal pressure
 * p = max(0, -kn*g); tangential traction t = clamp(prev - kt*ds, +-mu*p).
 * In return-map terms the elastic trial is e = ds - prev/kt and t = -force.
 * The 1e-8 slip margin and the energy/dissipation formulas are PU-A1's.
 * With kt = 0 PU-A1 keeps the previous traction clamped to the cap; that
 * case is handled directly because the return map needs kt > 0.
 */
export function penaltyCoulomb1D({ gap, slipIncrement, previousTraction, normalStiffness, tangentialStiffness, mu }) {
  const g = gap;
  const ds = slipIncrement;
  const prev = previousTraction;
  const kn = normalStiffness;
  const kt = tangentialStiffness;
  if (!contactInputsValid(g, ds, prev, kn, kt, mu)) {
    refuseContactInputs({ gap: g, slipIncrement: ds, previousTraction: prev, normalStiffness: kn, tangentialStiffness: kt, mu });
  }
  const p = Math.max(0, -kn * g);
  const trial = prev - kt * ds;
  let t;
  let plastic;
  if (kt > 0) {
    t = returnTraction1D(ds, prev, kt, mu * p);
    plastic = ds + (t - prev) / kt;
  } else {
    t = Math.max(-mu * p, Math.min(mu * p, trial));
    plastic = ds;
  }
  return Object.freeze({
    p,
    t,
    trial,
    plastic,
    slip: p > 0 && Math.abs(trial) > mu * p + 1e-8,
    open: p === 0,
    D: p > 0 ? Math.max(0, -t * plastic) : 0,
    U: 0.5 * p * p / kn + (kt > 0 ? 0.5 * t * t / kt : 0),
  });
}
