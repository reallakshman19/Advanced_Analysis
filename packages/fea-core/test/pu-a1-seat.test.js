import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runUBolt } from '../adapters/pu-a1/run.js';
import { toSI } from '../adapters/pu-a1/input.js';
import { uboltSeatCompliance } from '../adapters/pu-a1/seat.js';
import { progressiveSeatProfile, progressiveSeatDisplacement, condensedSeatCompliance } from '../src/kernels/seat-compliance.js';
import { FeaCoreError } from '../src/errors.js';
import { loadCases } from '../parity/pu-a1/full-model/cases.js';
import { sectionChecks, carrierAudit } from '../parity/pu-a1/full-model/pu-a1-r10-screens.js';

/*
 * Coupled seat compliance (PU-A1 R10, PR460 head beb1680) on fea-core.
 *
 * Reference: r10-seat-oracle.json, captured from R10 itself (pinned blob) by
 * capture-r10-seat.mjs for the substructures and assemblies that PR460's own
 * seat-axial, progressive-seat and progressive-displacement verification
 * scripts run.
 *
 * Tolerances are those of the full-model parity test (pu-a1-full-model.test.js),
 * plus seat displacement 1e-6 mm, seat force 1e-3 N and seat energy 1e-5 N*mm.
 *
 * Two progressive cases ('final' in seat-cases.json, small opposed or unequal
 * inclinations with a soft seat) are compared on their end state only. At first
 * touch the progressive seat force for a displacement of about 1e-6 mm is
 * below R10's own resolution (its inverse solve does not reach the requested
 * displacement there, in R10 or here), so the first Newton steps of the
 * Installation stage take different trial sizes in the two codes (R10 cuts
 * back 4 times, fea-core 5) and the accepted load steps differ. Both paths
 * complete and end in the same state; that is what is checked, except work
 * and dissipation, which are sums over the accepted increments.
 */
const DIR = new URL('../parity/pu-a1/full-model/', import.meta.url);
const oracle = JSON.parse(readFileSync(new URL('r10-seat-oracle.json', DIR), 'utf8'));
const cases = loadCases('seat-cases.json');
const caseById = (id) => structuredClone(cases.find((c) => c.id === id).case);
const base = JSON.parse(readFileSync(new URL('history-fixture.json', DIR), 'utf8'));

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
const SEAT_TOL = {
  displacement_mm: ['abs', 1e-6], force_N: ['abs', 1e-3], energy_Nmm: ['abs', 1e-5],
  contactFraction: ['abs', 1e-6], moment_Nmm: ['abs', 0.1], compatibilityError_mm: ['abs', 1e-6], forceError_N: ['abs', 1e-3],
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
const close = (a, e, rel, what) => assert.ok(Math.abs(a - e) <= rel * Math.max(Math.abs(e), 1e-300), `${what}: fea-core ${a}, R10 ${e}`);

function compareSeat(s, e, what) {
  if (!e) { assert.equal(s, null, what); return; }
  assert.equal(s.active, e.active, `${what} active`);
  if (!e.active) { assert.equal(s.reason, e.reason, `${what} reason`); return; }
  for (const [k, t] of Object.entries(SEAT_TOL)) if (k in e) within(s[k], e[k], t, `${what} ${k}`);
}
/* Work and dissipation are sums over the accepted increments, so they depend on the step sizes. */
const PATH_SUMS = new Set(['work_Nmm', 'dissipation_Nmm']);
function compareStep(s, e, what, { endStateOnly = false } = {}) {
  for (const k of oracle.stepFields) {
    if (endStateOnly && PATH_SUMS.has(k)) continue;
    if (EXACT.has(k)) assert.deepEqual(s[k], e[k], `${what} ${k}`);
    else within(s[k], e[k], TOL[k], `${what} ${k}`);
  }
  compareSeat(s.seatFeedback, e.seat, `${what} seat`);
}

function seatInput(coupling, k, Kr, tilt = null) {
  const c = structuredClone(base);
  c.analysis.segments = 8;
  c.materials.seatCoupling = coupling;
  c.materials.transverseSeatK = k;
  c.materials.transverseK = Kr;
  if (tilt !== null) { c.materials.seatTiltLeft_deg = tilt; c.materials.seatTiltRight_deg = tilt; }
  return c;
}

test('seat kernel: condensed axial compliance matches R10 for PR460\'s six strip and seat stiffnesses', () => {
  for (const row of oracle.kernels.condensed) {
    const s = uboltSeatCompliance(toSI(seatInput('Coupled axial compliance', row.k, row.Kr)));
    const what = `k ${row.k}, Kr ${row.Kr}`;
    assert.equal(s.active, true, what);
    close(s.compliance * 1e3, row.compliance_mm_N, 1e-12, `${what} compliance`);
    close(s.unitEnergy * 1e3, row.unitEnergy_Nmm, 1e-12, `${what} unit energy`);
    close(s.unitApproach * 1e3, row.unitApproach_mm, 1e-12, `${what} unit approach`);
    close(s.unitStripDeflection * 1e3, row.unitStripDeflection_mm, 1e-12, `${what} strip deflection`);
    if (row.unitMoment_Nmm !== 0) close(s.unitMoment * 1e3, row.unitMoment_Nmm, 1e-12, `${what} unit moment`);
    else assert.equal(s.unitMoment, 0, `${what} unit moment`);
    close(s.unitContactFraction, row.unitContactFraction, 1e-12, `${what} contact fraction`);
    close(s.seat.lever * 1e3, row.lever_mm, 1e-14, `${what} lever`);
    close(s.seat.EI * 1e6, row.EI_Nmm2, 1e-14, `${what} EI`);
    /* Unit-force energy is half the compliance (PR460 seat-axial check). */
    close(2 * s.unitEnergy, s.compliance, 1e-12, `${what} energy and compliance`);
  }
});

test('seat kernel: progressive inclined seat profile matches R10 (6 substructures x 4 forces)', () => {
  for (const row of oracle.kernels.profiles) {
    const s = uboltSeatCompliance(toSI(seatInput('Progressive inclined seat', row.k, row.Kr, row.tilt_deg)));
    const q = progressiveSeatProfile(row.P_N, s.seat, s.initialTilt[0]);
    const what = `tilt ${row.tilt_deg}, k ${row.k}, Kr ${row.Kr}, P ${row.P_N}`;
    close(q.displacement * 1e3, row.displacement_mm, 1e-10, `${what} displacement`);
    close(q.energy * 1e3, row.energy_Nmm, 1e-10, `${what} energy`);
    close(q.tangent * 1e3, row.tangent_mm_N, 1e-9, `${what} tangent`);
    close(q.contactFraction, row.contactFraction, 1e-10, `${what} contact fraction`);
    close(q.maxPressure / 1e6, row.maxPressure_MPa, 1e-10, `${what} max pressure`);
    assert.ok(Math.abs(q.minPressure / 1e6 - row.minPressure_MPa) <= 1e-10 * row.maxPressure_MPa, `${what} min pressure`);
    assert.ok(Math.abs(q.moment * 1e3 - row.moment_Nmm) <= 1e-10 * Math.max(1, Math.abs(row.moment_Nmm)), `${what} moment`);
    assert.ok(Math.abs(q.relativeTilt - row.relativeTilt_rad) <= 1e-12, `${what} relative tilt`);
    /* Inverse: the force whose displacement this is. */
    const back = progressiveSeatDisplacement(q.displacement, s.seat, s.initialTilt[0], s.compliance);
    close(back.force, row.P_N, 1e-8, `${what} force from displacement`);
  }
});

test('seat kernel: below first touch the seat continues linearly with the condensed compliance', () => {
  const s = uboltSeatCompliance(toSI(seatInput('Progressive inclined seat', 100, 1e5, 0.2)));
  const q = progressiveSeatDisplacement(-2e-5, s.seat, s.initialTilt[0], s.compliance);
  assert.equal(q.force, -2e-5 / s.compliance);
  assert.equal(q.displacement, -2e-5);
  assert.equal(q.energy, 0);
});

test('seat kernel: invalid seat input is refused with a named error', () => {
  const seat = { lever: 0.02, EI: 10, rodRotationalStiffness: 100, foundationModulus: 1e11, innerRadius: 0.011, outerRadius: 0.018 };
  assert.throws(() => condensedSeatCompliance({ ...seat, lever: Number.NaN }), (e) => e instanceof FeaCoreError && e.code === 'SEAT_INPUT_MISSING');
  assert.throws(() => condensedSeatCompliance({ ...seat, innerRadius: 0.02 }), (e) => e instanceof FeaCoreError && e.code === 'SEAT_INPUT_INVALID');
  assert.throws(() => condensedSeatCompliance({ ...seat, rodRotationalStiffness: -1 }), (e) => e instanceof FeaCoreError && e.code === 'SEAT_INPUT_INVALID');
});

for (const { id, group, compare } of cases) {
  const o = oracle.cases.find((x) => x.id === id);
  if (compare === 'final') {
    test(`PU-A1 seat, ${group} case ${id}: fea-core ends in R10's state (paths differ at first touch, see header)`, () => {
      const r = runWithScreens(caseById(id));
      assert.equal(r.status, o.status);
      assert.equal(r.status, 'Completed selected path');
      assert.equal(r.warnings[0], o.warning);
      compareStep(r.steps.at(-1), o.final, `${id} final step`, { endStateOnly: true });
    });
    continue;
  }
  test(`PU-A1 seat, ${group} case ${id}: fea-core matches R10 step by step`, () => {
    const r = runWithScreens(caseById(id));
    assert.equal(r.status, o.status);
    assert.equal(r.status, 'Completed selected path');
    assert.equal(r.warnings[0], o.warning, 'seat warning');
    assert.equal(r.cutbacks, o.cutbacks, 'cutbacks');
    assert.equal(r.steps.length, o.stepCount, 'accepted steps');
    r.steps.forEach((s, i) => compareStep(s, o.steps[i], `${id} step ${i} (${o.steps[i].stage})`));
    if (compare === 'unassessed') assert.equal(r.final.seatFeedback.active, false);
    else assert.equal(r.final.seatFeedback.active, true);
    if (o.energy) for (const k of ['work', 'recoverable', 'dissipation']) within(r.energy[k], o.energy[k], ['abs', 1e-5], `${id} service energy ${k}`);
  });
}

test('PU-A1 seat: an unassessed seat runs the reference path exactly (same steps as without the option)', () => {
  const c = caseById('unassessed-no-rod-stiffness');
  const plain = structuredClone(c);
  delete plain.materials.seatCoupling;
  const a = runWithScreens(c);
  const b = runWithScreens(plain);
  assert.equal(JSON.stringify(a.steps.map(({ seatFeedback, ...s }) => s)), JSON.stringify(b.steps.map(({ seatFeedback, ...s }) => s)));
  assert.match(a.warnings[0], /^Requested coupled seat unassessed: .* Existing axial reference retained\.$/);
});

test('PU-A1 seat: every accepted step balances the seat law (force from displacement equals the leg force)', () => {
  for (const id of ['coupled-balanced', 'progressive-reversal']) {
    const r = runWithScreens(caseById(id));
    for (const [i, s] of r.steps.entries()) {
      const f = s.seatFeedback;
      for (let j = 0; j < 2; j += 1) {
        if (s.seatOpen[j]) continue;
        assert.ok(Math.abs(f.force_N[j] - s.leg_N[j]) <= 1e-3, `${id} step ${i} leg ${j}: seat ${f.force_N[j]}, leg ${s.leg_N[j]}`);
      }
      assert.ok(f.energy_Nmm >= -1e-9, `${id} step ${i} seat energy`);
    }
  }
});

test('PU-A1 seat: pause after Gravity and resume gives the uninterrupted progressive path', () => {
  const c = caseById('progressive-reversal');
  const full = runWithScreens(c);
  const paused = runWithScreens(c, { pauseAfter: 'Gravity' });
  assert.equal(paused.status, 'Paused at accepted stage');
  const resumed = runWithScreens(c, { resume: JSON.parse(JSON.stringify(paused.checkpoint)) });
  assert.equal(resumed.checkpointReplay.ok, true, resumed.checkpointReplay.reason);
  assert.equal(JSON.stringify(resumed.steps), JSON.stringify(full.steps));
  assert.equal(JSON.stringify(resumed.final), JSON.stringify(full.final));
});

test('PU-A1 seat: R10\'s refusals come back with R10\'s words', () => {
  const rigid = seatInput('Coupled axial compliance', 100, 1e5);
  rigid.geometry.memberModel = 'Rigid';
  assert.equal(uboltSeatCompliance(toSI(rigid)).reason, 'Flexible M1 and section data are required for local seat compliance.');
  const tilted = seatInput('Progressive inclined seat', 100, 1e5, 6);
  assert.equal(uboltSeatCompliance(toSI(tilted)).reason, 'Enter both signed initial bearing inclinations within the reduced small-angle domain (±5 degrees); zero must be explicit.');
  const soft = seatInput('Coupled axial compliance', 0, 1e5);
  assert.equal(uboltSeatCompliance(toSI(soft)).reason, 'Explicit positive strip/seat properties and full supported annulus are required.');
  const reference = seatInput('Axial reference', 100, 1e5);
  delete reference.materials.seatCoupling;
  assert.equal(uboltSeatCompliance(toSI(reference)), null);
});

test('PU-A1 seat: the app\'s screens get the progressive seat profiles, and a terminal biaxial screen over 1 refines the path', () => {
  const c = caseById('progressive-level');
  const moments = [];
  const plain = runUBolt(c, { screens: (v) => {
    assert.equal(v.seatProfiles.length, 2);
    for (const p of v.seatProfiles) {
      assert.ok(Number.isFinite(p.moment_Nmm) && p.contactFraction >= 0 && p.contactFraction <= 1);
      moments.push(Math.abs(p.moment_Nmm));
    }
    return screensFor(c)(v);
  } });
  const limit = Math.max(...moments) / 2;
  assert.ok(limit > 0);
  // R10 4c66f4f: sectionAudit.terminalBending utilization above 1 is an event.
  const screened = runUBolt(c, { screens: (v) => ({ ...screensFor(c)(v), sectionAudit: { ...screensFor(c)(v).sectionAudit, terminalBending: v.seatProfiles.map((p) => ({ utilization: Math.abs(p.moment_Nmm) > limit ? 2 : 0.5 })) } }) });
  assert.equal(screened.status, plain.status);
  assert.ok(screened.steps.length > plain.steps.length, `${screened.steps.length} steps with the screen, ${plain.steps.length} without`);
  const coupled = caseById('coupled-balanced');
  runUBolt(coupled, { screens: (v) => { assert.equal(v.seatProfiles, null); return screensFor(coupled)(v); } });
});
