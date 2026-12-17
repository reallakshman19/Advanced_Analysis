import test from 'node:test';
import assert from 'node:assert/strict';
import { frictionReturn, penaltyCoulomb1D, corotationalBeam2D, FeaCoreError } from '../src/index.js';

/* The penalty contact as it was written before the speed change: on top of
   the general frictionReturn record. The kernel must match it bit for bit. */
function penaltyCoulomb1DReference({ gap: g, slipIncrement: ds, previousTraction: prev, normalStiffness: kn, tangentialStiffness: kt, mu }) {
  const p = Math.max(0, -kn * g);
  const trial = prev - kt * ds;
  let t;
  let plastic;
  if (kt > 0) {
    const r = frictionReturn({ trial: [ds - prev / kt], stiffness: kt, cap: mu * p });
    t = r.force[0] === 0 ? 0 : -r.force[0];
    plastic = ds + (t - prev) / kt;
  } else {
    t = Math.max(-mu * p, Math.min(mu * p, trial));
    plastic = ds;
  }
  return { p, t, trial, plastic, slip: p > 0 && Math.abs(trial) > mu * p + 1e-8, open: p === 0, D: p > 0 ? Math.max(0, -t * plastic) : 0, U: 0.5 * p * p / kn + (kt > 0 ? 0.5 * t * t / kt : 0) };
}

const FIELDS = ['p', 't', 'trial', 'plastic', 'slip', 'open', 'D', 'U'];

function contactInputs() {
  const out = [];
  const gaps = [-2e-4, -1e-6, -0, 0, 3e-6];
  const slips = [-5e-5, -1e-9, -0, 0, 2e-7, 4e-5];
  const prevs = [-120, -0.5, -0, 0, 0.25, 80];
  const kns = [1e8, 3.7e9];
  const kts = [0, 1e6, 2.5e8];
  const mus = [0, 0.2, 0.3];
  for (const g of gaps) for (const ds of slips) for (const prev of prevs) for (const kn of kns) for (const kt of kts) for (const mu of mus) {
    out.push({ gap: g, slipIncrement: ds, previousTraction: prev, normalStiffness: kn, tangentialStiffness: kt, mu });
  }
  /* Exactly on the slip limit: |ds - prev/kt| = mu*p/kt with p = kn*1, kt = 1. */
  out.push({ gap: -1, slipIncrement: 0.5, previousTraction: 0, normalStiffness: 1, tangentialStiffness: 1, mu: 0.5 });
  out.push({ gap: -1, slipIncrement: -0.5, previousTraction: 0, normalStiffness: 1, tangentialStiffness: 1, mu: 0.5 });
  /* Zero trial with a positive cap. */
  out.push({ gap: -1e-5, slipIncrement: 0.001, previousTraction: 1000, normalStiffness: 1e9, tangentialStiffness: 1e6, mu: 0.3 });
  return out;
}

test('penalty contact matches the frictionReturn-based form bit for bit, edges included', () => {
  const inputs = contactInputs();
  assert.ok(inputs.length > 3000);
  for (const input of inputs) {
    const a = penaltyCoulomb1D(input);
    const b = penaltyCoulomb1DReference(input);
    for (const key of FIELDS) assert.ok(Object.is(a[key], b[key]), `${JSON.stringify(input)} ${key}: ${a[key]} vs ${b[key]}`);
  }
});

test('penalty contact keeps its refusals and messages', () => {
  const ok = { gap: -1e-6, slipIncrement: 0, previousTraction: 0, normalStiffness: 1e9, tangentialStiffness: 1e6, mu: 0.3 };
  const refused = (patch, message) => assert.throws(() => penaltyCoulomb1D({ ...ok, ...patch }), (e) => e instanceof FeaCoreError && e.code === 'CONTACT_INPUT_INVALID' && e.message === message);
  refused({ gap: NaN }, 'Penalty contact input gap must be finite.');
  refused({ mu: undefined }, 'Penalty contact input mu must be finite.');
  refused({ normalStiffness: 0 }, 'Normal penalty stiffness must be positive.');
  refused({ tangentialStiffness: -1 }, 'Tangential stiffness and friction coefficient must not be negative.');
  refused({ mu: -0.1 }, 'Tangential stiffness and friction coefficient must not be negative.');
  assert.throws(() => penaltyCoulomb1D({ ...ok, previousTraction: 1e300, tangentialStiffness: 1e-300 }), (e) => e instanceof FeaCoreError && e.code === 'FRICTION_TRIAL_INVALID');
});

test('beam kernel keeps its refusals and messages', () => {
  const ok = { start: [0, 0, 0], end: [0.1, 0, 0], restLength: 0.1, restAngle: 0, E: 2e11, A: 1e-4, I: 1e-9, depth: 0.01 };
  const refused = (patch, code, message) => assert.throws(() => corotationalBeam2D({ ...ok, ...patch }), (e) => e instanceof FeaCoreError && e.code === code && e.message === message);
  refused({ start: [0, 0] }, 'BEAM_INPUT_INVALID', 'Beam start must be [x, y, rotation].');
  refused({ end: [0, NaN, 0] }, 'BEAM_INPUT_INVALID', 'Beam end must be [x, y, rotation].');
  refused({ restLength: undefined }, 'BEAM_INPUT_MISSING', 'Beam input restLength must be given.');
  refused({ E: -1 }, 'BEAM_INPUT_INVALID', 'Beam input E must be positive.');
  refused({ depth: 0 }, 'BEAM_INPUT_INVALID', 'Beam input depth must be positive.');
  refused({ restAngle: undefined }, 'BEAM_INPUT_MISSING', 'Beam input restAngle must be given.');
  refused({ end: [0, 0, 0] }, 'BEAM_INPUT_INVALID', 'Beam ends coincide.');
  assert.ok(Number.isFinite(corotationalBeam2D(ok).energy));
});
