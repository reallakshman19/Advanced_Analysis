import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  frictionReturn, penaltyCoulomb1D, annularSeat, ringContactResponse, ringModeStiffness, FeaCoreError,
} from '../src/index.js';
import { relDiff } from './helpers.js';

const saved = JSON.parse(fs.readFileSync(new URL('../parity/pu-a1/kernel-saved-results.json', import.meta.url)));
const rows = (prefix) => saved.mechanismRows.filter((r) => r.id.startsWith(prefix));
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${what}: ${a} vs ${b}`);
const nearAll = (a, b, tol, what) => {
  assert.equal(a.length, b.length, what);
  a.forEach((v, i) => (Array.isArray(v) ? nearAll(v, b[i], tol, `${what}[${i}]`) : near(v, b[i], tol, `${what}[${i}]`)));
};

/* ---------------- friction return map ---------------- */

test('friction return map reproduces the 12 saved PR460 fixed-cap rows (saved units)', () => {
  assert.equal(saved.frictionRows.length, 12);
  for (const r of saved.frictionRows) {
    const a = frictionReturn({ trial: r.e, stiffness: r.k, cap: r.cap });
    const s = r.result;
    assert.equal(a.state, s.state, r.id);
    nearAll(a.force, s.force_N, 1e-12, `${r.id} force`);
    nearAll(a.plasticIncrement, s.plasticIncrement_mm, 1e-12, `${r.id} plastic`);
    if (s.tangent_N_mm === null) assert.equal(a.tangent, null, r.id); else nearAll(a.tangent, s.tangent_N_mm, 1e-12, `${r.id} tangent`);
    if (s.capDerivative === null) assert.equal(a.capDerivative, null, r.id); else nearAll(a.capDerivative, s.capDerivative, 1e-12, `${r.id} capDerivative`);
    near(a.recoverableEnergy, s.recoverable_Nmm, 1e-12, `${r.id} recoverable`);
    near(a.dissipation, s.dissipation_Nmm, 1e-12, `${r.id} dissipation`);
    near(a.potential, s.potential_Nmm, 1e-12, `${r.id} potential`);
  }
});

test('friction return map is unit-consistent: the saved rows converted to SI scale exactly', () => {
  for (const r of saved.frictionRows.filter((x) => x.result.state !== 'yield-boundary')) {
    const a = frictionReturn({ trial: r.e.map((v) => v * 1e-3), stiffness: r.k * 1e3, cap: r.cap });
    nearAll(a.force, r.result.force_N, 1e-12, `${r.id} force SI`);
    near(a.dissipation, r.result.dissipation_Nmm * 1e-3, 1e-12, `${r.id} dissipation SI`);
  }
});

test('friction slip tangent matches central differences in 1, 2 and 3 dimensions', () => {
  const k = 2e5;
  const cap = 30;
  for (const e of [[4e-4], [3e-4, -2e-4], [1e-4, 2e-4, -3e-4], [5e-5, -2e-5, 1e-5]]) {
    const base = frictionReturn({ trial: e, stiffness: k, cap });
    const h = 1e-9;
    for (let j = 0; j < e.length; j += 1) {
      const p = e.slice(); p[j] += h;
      const m = e.slice(); m[j] -= h;
      const fp = frictionReturn({ trial: p, stiffness: k, cap }).force;
      const fm = frictionReturn({ trial: m, stiffness: k, cap }).force;
      for (let i = 0; i < e.length; i += 1) near((fp[i] - fm[i]) / (2 * h), base.tangent[i][j], 1e-5 * k, `d f${i}/d e${j}`);
    }
  }
});

test('friction return map refuses missing or invalid input with named codes', () => {
  assert.throws(() => frictionReturn({ trial: [], stiffness: 1, cap: 1 }), (e) => e instanceof FeaCoreError && e.code === 'FRICTION_TRIAL_INVALID');
  assert.throws(() => frictionReturn({ trial: [1, 2, 3, 4], stiffness: 1, cap: 1 }), (e) => e.code === 'FRICTION_TRIAL_INVALID');
  assert.throws(() => frictionReturn({ trial: [1], stiffness: 0, cap: 1 }), (e) => e.code === 'FRICTION_STIFFNESS_INVALID');
  assert.throws(() => frictionReturn({ trial: [1], stiffness: 1 }), (e) => e.code === 'FRICTION_CAP_INVALID');
});

test('PU-A1 penalty Coulomb contact reproduces the 12 saved PR460 cases', () => {
  assert.equal(saved.coulombCases.length, 12);
  for (const c of saved.coulombCases) {
    const i = c.input;
    const a = penaltyCoulomb1D({ gap: i.g, slipIncrement: i.ds, previousTraction: i.prev, normalStiffness: i.kn, tangentialStiffness: i.kt, mu: i.mu });
    for (const key of ['p', 't', 'trial', 'plastic', 'D', 'U']) near(a[key], c.result[key], 1e-12, `${JSON.stringify(i)} ${key}`);
    assert.equal(a.slip, c.result.slip);
    assert.equal(a.open, c.result.open);
    near(a.p, c.reference.p, 1e-12, 'reference p');
    near(a.t, c.reference.t, 1e-12, 'reference t');
  }
});

/* ---------------- annular seat ---------------- */

const seatSI = (i) => annularSeat({
  axialForce: i.P,
  rotation: i.theta,
  flangeRotationalStiffness: i.Kf * 1e-3,
  rodRotationalStiffness: i.Kr * 1e-3,
  foundationModulus: i.k * 1e9,
  innerRadius: i.ri * 1e-3,
  outerRadius: i.ro * 1e-3,
});

test('annular seat in SI reproduces SEAT-1..3 production values and the independent strip quadrature', () => {
  const seat = rows('SEAT-');
  assert.equal(seat.length, 3);
  for (const r of seat) {
    const a = seatSI(r.inputs);
    const p = r.detail.production;
    const ind = r.detail.independent;
    near(a.maxPressure / 1e6, p.maxPressure_MPa, 1e-9, `${r.id} max pressure`);
    near(a.minPressure / 1e6, p.minPressure_MPa, 1e-9, `${r.id} min pressure`);
    near(a.moment * 1e3, p.moment_Nmm, 1e-9, `${r.id} moment`);
    near(a.contactArea * 1e6, p.contactArea_mm2, 1e-9, `${r.id} area`);
    near(a.contactFraction, p.contactFraction, 1e-9, `${r.id} fraction`);
    assert.equal(a.fullContact, p.fullContact);
    /* PR460 acceptance against the independent quadrature, re-applied to the SI result. */
    assert.ok(relDiff(a.force, r.inputs.P) < 1e-10, `${r.id} force`);
    assert.ok(Math.abs(a.angleResidual) < 1e-10, `${r.id} angle residual`);
    assert.ok(relDiff(a.maxPressure / 1e6, ind.maxPressure_MPa) < 1e-3 && a.minPressure >= 0, `${r.id} pressure vs quadrature`);
    assert.ok(Math.abs(a.moment * 1e3 - ind.moment_Nmm) < Math.max(1, Math.abs(ind.moment_Nmm) * 1e-3), `${r.id} moment vs quadrature`);
    assert.ok(Math.abs(a.contactFraction - ind.contactFraction) < 0.003, `${r.id} area vs quadrature`);
  }
});

test('annular seat lift-off, reversal and zero force behave as PR460 checked', () => {
  const i = rows('SEAT-3')[0].inputs;
  const s = seatSI(i);
  const rev = seatSI({ ...i, theta: -i.theta });
  assert.ok(!s.fullContact && s.contactFraction < 1 && s.minPressure === 0);
  assert.ok(Math.abs(s.moment + rev.moment) < 1e-11 && s.maxPressure === rev.maxPressure);
  assert.equal(seatSI({ ...i, P: 0 }).contactFraction, 0);
});

test('annular seat reproduces the five saved component-receipt seat cases', () => {
  assert.equal(saved.seatCases.length, 5);
  for (const c of saved.seatCases) {
    const a = seatSI(c.input);
    const s = c.result;
    near(a.force, s.force_N, 1e-9, 'force');
    near(a.moment * 1e3, s.moment_Nmm, 1e-9, 'moment');
    near(a.maxPressure / 1e6, s.maxPressure_MPa, 1e-9, 'max pressure');
    near(a.contactFraction, s.contactFraction, 1e-9, 'fraction');
    near(a.relativeTilt, s.relativeTilt_rad, 1e-9, 'tilt');
  }
});

test('annular seat refuses missing physical input', () => {
  assert.throws(() => annularSeat({ axialForce: 1, rotation: 0, flangeRotationalStiffness: 1, rodRotationalStiffness: 1, innerRadius: 0, outerRadius: 1 }), (e) => e.code === 'SEAT_INPUT_MISSING');
  assert.throws(() => annularSeat({ axialForce: 1, rotation: 0, flangeRotationalStiffness: 1, rodRotationalStiffness: 1, foundationModulus: 1, innerRadius: 2, outerRadius: 1 }), (e) => e.code === 'SEAT_INPUT_INVALID');
});

/* ---------------- reduced ring ---------------- */

const ringSI = (R, t, B, E, n = 128) => ({ outerRadius: R * 1e-3, wall: t * 1e-3, width: B * 1e-3, youngModulus: E * 1e6, harmonics: n, internalPressure: 0, externalPressure: 0 });
const pinch = (P, angle = 0) => [angle, angle + Math.PI].map((a) => ({ angle: a, radial: -P, tangential: 0 }));

test('reduced ring reproduces RING-1..3 (Castigliano reference and saved app values) with PR460 checks', () => {
  const ring = rows('RING-');
  assert.equal(ring.length, 3);
  for (const r of ring) {
    const { R, t, B, E, P } = r.inputs;
    const a = ringContactResponse(ringSI(R, t, B, E), pinch(P));
    const v = a.diameterSpread * 1e3;
    near(v, r.app, 1e-12, `${r.id} app`);
    assert.ok(relDiff(v, r.reference) < 1e-5, `${r.id} reference`);
    assert.ok(Math.hypot(...a.force) < 1e-9, `${r.id} force balance`);
    assert.ok(relDiff(ringContactResponse(ringSI(R, t, B, E), pinch(2 * P)).diameterSpread, 2 * a.diameterSpread) < 1e-10, `${r.id} linearity`);
    assert.ok(relDiff(ringContactResponse(ringSI(R, t, B, E), pinch(P, Math.PI / 2)).diameterSpread, a.diameterSpread) < 1e-10, `${r.id} rotation`);
    assert.ok(relDiff(v, r.reference) < relDiff(ringContactResponse(ringSI(R, t, B, E, 8), pinch(P)).diameterSpread * 1e3, r.reference), `${r.id} convergence`);
  }
});

test('reduced ring reproduces the CORNELL-1..3 saved stiffness values (conditional physical rows)', () => {
  const inch = 25.4;
  const lbf = 4.4482216152605;
  const ksi = 6.894757293168;
  const cornell = rows('CORNELL-');
  assert.equal(cornell.length, 3);
  for (const r of cornell) {
    const { D_in: D, wall_in: t, width_in: w, supplier_E_ksi: Eksi } = r.inputs;
    const stiffness = (odMm) => {
      const a = ringContactResponse(ringSI(odMm / 2, t * inch, w * inch, Eksi * ksi), pinch(lbf));
      return lbf / (-2 * a.radialMin * 1e3) * inch / lbf;
    };
    const app = stiffness((D + t) * inch);
    const alternate = stiffness(D * inch);
    near(app, r.app, 1e-10, `${r.id} app`);
    near(alternate, r.detail.outerDiameterInterpretation, 1e-10, `${r.id} alternate`);
    assert.ok(Number.isFinite(app) && app > 0 && alternate > app);
  }
});

test('reduced ring reproduces the 12 STEEL saved inner hoop strains at the load axis', () => {
  const steel = rows('STEEL-');
  assert.equal(steel.length, 12);
  const byLoad = {};
  for (const r of steel) {
    const i = r.inputs;
    const a = ringContactResponse(ringSI(i.outerRadius_mm, i.outerRadius_mm - i.innerRadius_mm, i.width_mm, i.E_MPa), pinch(i.P_N));
    const strain = a.innerHoopAtFirstSample / (i.E_MPa * 1e6) * 1e6;
    near(strain, r.app, 1e-10, r.id);
    near(a.innerHoopAtFirstSample / 1e6, r.detail.signedInnerHoop_MPa, 1e-10, `${r.id} stress`);
    assert.ok(strain > 0 && a.peakAngle === 0 && a.innerHoopAtFirstSample <= a.peakContactHoop);
    byLoad[i.P_N] = strain;
  }
  assert.ok(relDiff(byLoad[16000] / byLoad[12000], 16 / 12) < 1e-10);
});

test('ring mode stiffness follows the PU-A1 formula and refuses missing pressure', () => {
  const ring = ringSI(100, 4, 50, 200000, 4);
  const modes = ringModeStiffness(ring);
  assert.equal(modes.length, 6);
  const rm = 0.098;
  const I = 0.05 * 0.004 ** 3 / 12;
  near(modes[0].k, Math.PI * 200e9 * I * 9 / rm ** 3, 1e-12, 'k2');
  const pressed = ringModeStiffness({ ...ring, internalPressure: 1e6 });
  near(pressed[0].k - modes[0].k, Math.PI * 1e6 * 0.05 * 3, 1e-9, 'pressure stiffness');
  assert.throws(() => ringModeStiffness({ ...ring, internalPressure: undefined }), (e) => e.code === 'RING_INPUT_MISSING');
  assert.throws(() => ringContactResponse(ring, []), (e) => e.code === 'RING_INPUT_MISSING');
});

test('saved PR460 checks behind these kernels all passed', () => {
  const ids = saved.mechanismChecks.map((c) => c.id);
  assert.equal(ids.filter((id) => id.startsWith('ring-')).length, 15);
  assert.equal(ids.filter((id) => id.startsWith('seat-')).length, 18);
  assert.equal(ids.filter((id) => id.startsWith('cornell-')).length, 6);
  assert.equal(ids.filter((id) => id.startsWith('steel-')).length, 6);
  assert.ok(saved.mechanismChecks.every((c) => c.pass));
});

test('adapter beam export equals R10 beam bit for bit', async () => {
  const { corotationalBeam2D } = await import('../adapters/pu-a1/run.js');
  // R10 beam(a, b, e) as written in pu-a1-r10.html at 3D_Converters 7673b3e (RG-01 worker).
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  function r10Beam(a, b, e) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy), c = dx / l, s = dy / l, ang = Math.atan2(dy, dx), p = wrap(a[2] - (ang - e.phi)), q = wrap(b[2] - (ang - e.phi));
    const N = (e.E * e.A * (l - e.L)) / e.L, m1 = ((e.E * e.I) / e.L) * (4 * p + 2 * q), m2 = ((e.E * e.I) / e.L) * (2 * p + 4 * q), V = (m1 + m2) / l;
    const fx = N * c + V * s, fy = N * s - V * c;
    return { f: [-fx, -fy, m1, fx, fy, m2], N, V, m1, m2, U: 0.5 * N * (l - e.L) + 0.5 * (m1 * p + m2 * q), stress: Math.hypot(Math.max(Math.abs(N / e.A + (m1 * e.d) / (2 * e.I)), Math.abs(N / e.A - (m1 * e.d) / (2 * e.I)), Math.abs(N / e.A + (m2 * e.d) / (2 * e.I)), Math.abs(N / e.A - (m2 * e.d) / (2 * e.I))), (Math.sqrt(3) * 4 * V) / (3 * e.A)) };
  }
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let i = 0; i < 500; i++) {
    const e = { E: 200000 + 10000 * rnd(), A: 50 + 300 * rnd(), I: 200 + 9000 * rnd(), d: 6 + 30 * rnd(), L: 5 + 80 * rnd(), phi: 6 * rnd() - 3 };
    const a = [100 * rnd() - 50, 100 * rnd() - 50, 0.2 * rnd() - 0.1];
    const len = e.L * (0.98 + 0.04 * rnd());
    const b = [a[0] + len * Math.cos(e.phi + 0.02 * rnd()), a[1] + len * Math.sin(e.phi + 0.02 * rnd()), 0.2 * rnd() - 0.1];
    const r = r10Beam(a, b, e);
    const k = corotationalBeam2D({ start: a, end: b, restLength: e.L, restAngle: e.phi, E: e.E, A: e.A, I: e.I, depth: e.d });
    assert.deepEqual([...k.force, k.N, k.V, k.m1, k.m2, k.energy, k.stress], [...r.f, r.N, r.V, r.m1, r.m2, r.U, r.stress]);
  }
});
