#!/usr/bin/env node
/**
 * External load checks on the flange page: NC-3658.3, Kellogg equivalent
 * pressure and the rigidity index J (src/core/flange-axisymmetric/
 * flange-external-load-checks.js and the flange page's external load card).
 *
 * Gates:
 *   1 published Kellogg example A: pipingtoolset.com guide, NPS 6 Class 300
 *   2 published Kellogg example B: IRJMETS paper (Sept 2025), NPS 12 Class 300
 *   3 published NC-3658.3 example: pipingtoolset.com guide, 12 x 3/4 in bolts
 *   4 owner workbook regression: Ithaca NC-3658.3 workbook, two flanges
 *   5 owner workbook regression: App M (old VIII-2 M-400) rigidity workbook,
 *     and the closed-form T and U beside the workbook's chart reads
 *   6 the factor form of J reproduces the hand calculation's J (18 in workbook case)
 *   7 the Kellogg equivalent force is the load the joint FEA applies
 *   8 NC-3658.3 rules: Sy cap, torsion, occasional limit, bolting test
 *   9 the flange page model: rows, states, sources, and the hand placeholders unchanged
 *  10 joint FEA beside Kellogg for example B on the pinned NPS 12 Class 300 flange
 *  11 the B16.5 rating table: the generated data matches the reference notes, lookups
 *     and bounds, and the ratings the two published examples use
 *
 * --write writes docs/validation/flange-external-load-checks.md; --check (CI)
 * fails when that file differs from what the gates produce.
 */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  NC_3658_3_MIN_BOLT_ALLOWABLE_MPA,
  NC_3658_3_PLAIN,
  NC_3658_3_WORKBOOK,
  PSI_TO_MPA,
  appendix2HandCalc,
  equivalentAxialForce,
  kelloggEquivalentPressure,
  nc3658_3Check,
  rigidityIndexFromFactors,
  shapeFactorsForK,
} from '../src/core/flange-axisymmetric/index.js';
import { createFlangeAppendix2PanelModel } from '../src/workspace/flange-appendix2/flange-appendix2-panel-model.js';
import { jointRunInputFromPanelModel, runFlangeJointForPanel } from '../src/workspace/flange-appendix2/flange-joint-run.js';
import { flangeRatingFromTable } from '../src/workspace/flange-appendix2/flange-rating-table.js';
import { DEFAULT_FLANGE_RATING_TABLE } from '../src/workspace/flange-appendix2/flange-rating-table-data.js';
import { buildFlangeRatingTable } from './flange-rating-table-from-reference.mjs';
import { createHash } from 'node:crypto';

const IN = 25.4;
const IN_LB_TO_NM = 4.4482216152605 * IN / 1000;
const RECORD = new URL('../docs/validation/flange-external-load-checks.md', import.meta.url);
const args = new Set(process.argv.slice(2));

const results = [];
const lines = [];
function gate(name, fn) {
  try {
    const detail = fn();
    results.push({ gate: name, status: 'PASS', detail });
    console.log(`PASS ${name}: ${detail}`);
  } catch (error) {
    results.push({ gate: name, status: 'FAIL', detail: error.message });
    console.log(`FAIL ${name}: ${error.message}`);
  }
}
const rel = (a, b) => (a - b) / b;
const pct = (a, b) => `${(rel(a, b) * 100).toFixed(3)}%`;
const near = (actual, expected, tol, what) => {
  assert.ok(Math.abs(rel(actual, expected)) <= tol, `${what}: ${actual} against ${expected} (${pct(actual, expected)}, tolerance ${tol * 100}%)`);
};
const fmt = (v, d = 4) => Number(v.toPrecision(d)).toString();

// Appendix 2 gasket reaction diameter from the sealing element, inch form (b0 > 1/4 in: b = 0.5 sqrt(b0)).
function gasketG(odIn, idIn) {
  const b0 = (odIn - idIn) / 4;
  const b = b0 > 0.25 ? 0.5 * Math.sqrt(b0) : b0;
  return { b0, b, G: b0 > 0.25 ? odIn - 2 * b : (odIn + idIn) / 2 };
}

lines.push('# Flange external load checks: validation record', '',
  'Written by `scripts/flange-external-load-checks-check.mjs --write`; CI runs it with `--check`.',
  'Equations: `src/core/flange-axisymmetric/flange-external-load-checks.js`, as the CAESAR II User\'s Guide (Hexagon, version 13) and the owner\'s workbooks give them, not checked against a controlled ASME III copy.', '',
  '| Case | Source | Quantity | Published / workbook | This code | Difference |', '|---|---|---|---|---|---|');
const row = (kase, source, quantity, published, ours, diff) => lines.push(`| ${kase} | ${source} | ${quantity} | ${published} | ${ours} | ${diff} |`);

const PIPINGTOOLSET = '[pipingtoolset.com, Bolted flange external loads](https://pipingtoolset.com/guides/bolted-flange-external-loads/)';
const IRJMETS = '[IRJMETS, Evaluation methods for flange rating (2025)](https://www.irjmets.com/upload_newfiles/irjmets70900023036/paper_file/irjmets70900023036.pdf)';

gate('1 published Kellogg example A (NPS 6 Class 300)', () => {
  const { G } = gasketG(8.25, 7.19);
  near(G, 7.735, 5e-4, 'G (in)');
  // Work in inches and psi: the function is unit-consistent (moment in "N m" x 1000 = N mm; here in-lb x 1000 / 1000).
  const k = kelloggEquivalentPressure({ P: 450, axialForce: 2000, bendingNm: 24000 / 1000, G, ratingPressure: 635 });
  near(k.momentTerm, 264.2, 5e-4, 'moment term (psi)');
  near(k.forceTerm, 42.6, 2e-3, 'force term (psi)');
  near(k.total, 756.8, 2e-4, 'P + Peq (psi)');
  near(k.ratio, 1.192, 5e-4, 'ratio');
  assert.equal(k.pass, false);
  row('Kellogg A, NPS 6 Cl 300', PIPINGTOOLSET, 'P + Peq, psig', '756.8', fmt(k.total, 5), pct(k.total, 756.8));
  row('Kellogg A', PIPINGTOOLSET, 'ratio to 635 psig', '1.192 (fails)', `${fmt(k.ratio)} (fails)`, pct(k.ratio, 1.192));
  return `G ${G.toFixed(4)} in, Peq total ${k.total.toFixed(2)} psig (${pct(k.total, 756.8)}), ratio ${k.ratio.toFixed(4)}`;
});

let exampleB;
gate('2 published Kellogg example B (NPS 12 Class 300, 250 C)', () => {
  const k = kelloggEquivalentPressure({ P: 3.5, axialForce: 16200, bendingNm: 14755, G: 357.5, ratingPressure: 4.19 });
  near(k.total, 5.306, 2e-4, 'P + Peq (MPa)');
  assert.equal(k.pass, false);
  exampleB = k;
  row('Kellogg B, NPS 12 Cl 300', IRJMETS, 'P + Peq, MPa', '5.306 (above 4.19)', `${fmt(k.total)} (ratio ${fmt(k.ratio, 3)})`, pct(k.total, 5.306));
  return `P + Peq ${k.total.toFixed(4)} MPa against 5.306 published (${pct(k.total, 5.306)}); ratio to 4.19 MPa ${k.ratio.toFixed(3)}`;
});

gate('3 published NC-3658.3 example (12 x 3/4 in bolts, C 10.62 in)', () => {
  const C = 10.62 * IN; const Ab = 3.624 * IN * IN;
  const full = nc3658_3Check({ C, Ab, Sy: 400, bendingNm: 24000 * IN_LB_TO_NM });
  const half = nc3658_3Check({ C, Ab, Sy: 0.5 * NC_3658_3_PLAIN.referenceYieldMpa, bendingNm: 24000 * IN_LB_TO_NM });
  const fullInLb = full.moment.allowed / IN_LB_TO_NM;
  const halfInLb = half.moment.allowed / IN_LB_TO_NM;
  near(fullInLb, 120272, 2e-5, 'Mfs allowed at Sy / 36,000 = 1 (in-lb)');
  near(halfInLb, 60136, 2e-5, 'Mfs allowed at Sy / 36,000 = 0.5 (in-lb)');
  assert.equal(full.yieldFactorCapped, true);
  assert.equal(full.moment.pass, true);
  row('NC-3658.3, 12 x 3/4 in', PIPINGTOOLSET, 'Mfs allowed at Sy/36,000 = 1, in-lb', '120,272', fmt(fullInLb, 7), pct(fullInLb, 120272));
  row('NC-3658.3', PIPINGTOOLSET, 'Mfs allowed at Sy/36,000 = 0.5, in-lb', '60,136', fmt(halfInLb, 6), pct(halfInLb, 60136));
  return `${fullInLb.toFixed(1)} in-lb (${pct(fullInLb, 120272)}), half yield ${halfInLb.toFixed(1)} in-lb; 24,000 in-lb passes at ${full.moment.ratio.toFixed(3)}`;
});

gate('4 owner workbook regression: Ithaca NC-3658.3 (21.7 (Sy/250) C Ab)', () => {
  const a = nc3658_3Check({ C: 619.1, Ab: 12 * 2980.6392, Sy: 420 }, NC_3658_3_WORKBOOK);
  const b = nc3658_3Check({ C: 203.2, Ab: 8 * 447.09588, Sy: 236 }, NC_3658_3_WORKBOOK);
  near(a.moment.allowed, 480519.694958688, 1e-12, 'NPS 12 Class 2500 (N m)');
  near(b.moment.allowed, 14888.333436073572, 1e-12, 'NPS 3 Class 1500 (N m)');
  const ap = nc3658_3Check({ C: 619.1, Ab: 12 * 2980.6392, Sy: 420 });
  const bp = nc3658_3Check({ C: 203.2, Ab: 8 * 447.09588, Sy: 236 });
  row('NC workbook, NPS 12 Cl 2500, Sy 420', 'Owner workbook (Ithaca D15C, regression)', 'Mfs allowed, N m', '480,519.7', fmt(a.moment.allowed, 7), `${pct(a.moment.allowed, 480519.694958688)}; exact psi constants ${pct(ap.moment.allowed, 480519.694958688)}`);
  row('NC workbook, NPS 3 Cl 1500, Sy 236', 'Owner workbook (regression)', 'Mfs allowed, N m', '14,888.33', fmt(b.moment.allowed, 7), `${pct(b.moment.allowed, 14888.333436073572)}; exact psi constants ${pct(bp.moment.allowed, 14888.333436073572)}`);
  return `exact with the workbook constants; the exact psi constants give ${pct(ap.moment.allowed, a.moment.allowed)} (Sy above the cap) and ${pct(bp.moment.allowed, b.moment.allowed)}`;
});

gate('5 owner workbook regression: App M rigidity (M-400(1)), chart factors', () => {
  const wb = { Mo: 2346000, E: 198569, g0: 5.54, B: 49.22, t: 17.5, KI: 0.3, T: 1.228, U: 2.117, V: 0.045, F: 0.575 };
  const r = rigidityIndexFromFactors(wb);
  near(r.J, 0.118748567997978, 1e-12, 'J');
  near(r.L, 1.53534241339638, 1e-12, 'L');
  const K = 152.4 / 49.22;
  const { T, U } = shapeFactorsForK(K);
  const closed = rigidityIndexFromFactors({ ...wb, T, U });
  row('App M workbook, A 152.4 B 49.22', 'Owner workbook (unchecked, regression)', 'J', '0.11875', fmt(r.J, 5), pct(r.J, 0.118748567997978));
  row('App M workbook', 'Closed-form T, U (App 2 Fig 2-7.1 equations) vs the chart reads', 'T / U / J', '1.228 / 2.117 / 0.11875', `${fmt(T)} / ${fmt(U)} / ${fmt(closed.J, 5)}`, `${pct(T, 1.228)} / ${pct(U, 2.117)} / ${pct(closed.J, r.J)}`);
  return `J ${r.J.toFixed(6)} exact; at K ${K.toFixed(4)} the closed-form T ${T.toFixed(4)} (${pct(T, 1.228)}) and U ${U.toFixed(4)} (${pct(U, 2.117)}) differ from the chart reads, giving J ${closed.J.toFixed(5)} (${pct(closed.J, r.J)})`;
});

gate('6 the factor form of J reproduces the hand calculation J', () => {
  const kase = JSON.parse(readFileSync(new URL('../src/core/flange-axisymmetric/appendix2-workbook-18in-cl300-case.json', import.meta.url), 'utf8'));
  const hand = appendix2HandCalc(kase.input);
  const f = hand.factors; const c = hand.corroded;
  const { T, U } = shapeFactorsForK(f.K);
  assert.ok(Math.abs(rel(T, f.T)) < 1e-14 && Math.abs(rel(U, f.U)) < 1e-14, 'T and U from K match the hand calculation');
  for (const key of ['operating', 'seating']) {
    const E = key === 'operating' ? kase.input.modulus.Eop : kase.input.modulus.Eamb;
    const r = rigidityIndexFromFactors({ Mo: hand[key].M / hand.boltSpacing.Bsc, E, g0: c.g0c, B: c.Bcor, t: c.tc, KI: 0.3, T: f.T, U: f.U, V: f.V, F: f.F });
    near(r.J, hand[key].J, 1e-12, `${key} J`);
  }
  return `operating J ${hand.operating.J.toFixed(5)}, seating J ${hand.seating.J.toFixed(5)} both equal (the hand J carries Moe ${(hand.moments.Moe / 1000).toFixed(0)} N m)`;
});

gate('7 the Kellogg equivalent force is the load the joint FEA applies', () => {
  for (const [Fa, Me, G] of [[14391, 23259, 508.822], [0, 50000, 400], [20000, 0, 300]]) {
    const k = kelloggEquivalentPressure({ P: 0, axialForce: Fa, bendingNm: Me, G });
    const feq = equivalentAxialForce({ axialForce: Fa, momentNm: Me, gasketReactionDiameter: G });
    near(k.equivalentForce, feq, 1e-12, `Fa ${Fa}, Me ${Me}`);
  }
  return 'Peq x pi G^2 / 4 = Fa + 4|Me|/G for tension Fa (the FEA keeps the sign of Fa; Kellogg takes |F|)';
});

gate('8 NC-3658.3 rules: Sy cap, torsion, occasional limit, bolting test', () => {
  const base = { C: 450.8, Ab: 7514.88, Sy: 300, bendingNm: 10000, torsionNm: 12000 };
  const s = nc3658_3Check(base);
  assert.equal(s.yieldFactor, 1);
  assert.equal(s.moment.governedBy, 'TORSION');
  assert.equal(s.moment.actual, 12000);
  const o = nc3658_3Check({ ...base, loadCategory: 'OCCASIONAL' });
  near(o.moment.allowed, 2 * s.moment.allowed, 1e-14, 'Mfd = 2 Mfs');
  const low = nc3658_3Check({ ...base, Sy: 124.1 });
  near(low.yieldFactor, 124.1 / NC_3658_3_PLAIN.referenceYieldMpa, 1e-14, 'yield factor below the cap');
  near(NC_3658_3_MIN_BOLT_ALLOWABLE_MPA, 137.895, 1e-5, '20 ksi in MPa');
  assert.equal(nc3658_3Check({ ...base, boltAllowableAmbient: 137.0 }).boltingQualifies, false);
  assert.equal(nc3658_3Check({ ...base, boltAllowableAmbient: 172.4 }).boltingQualifies, true);
  near(NC_3658_3_PLAIN.sustainedConstantMpa, 3125 * PSI_TO_MPA, 1e-15, '3125 psi');
  return `3125 psi = ${NC_3658_3_PLAIN.sustainedConstantMpa.toFixed(4)} MPa, 36 ksi = ${NC_3658_3_PLAIN.referenceYieldMpa.toFixed(3)} MPa, 20 ksi = ${NC_3658_3_MIN_BOLT_ALLOWABLE_MPA.toFixed(3)} MPa`;
});

gate('9 the flange page model: rows, states and sources', () => {
  const plain = createFlangeAppendix2PanelModel({ jointFea: 'OFF', P: 5.11 });
  assert.ok(plain.ok, plain.error);
  const ids = plain.external.rows.map((r) => r.id);
  assert.deepEqual(ids, ['J', 'ncMoment', 'ncPressure', 'kellogg']);
  const state = (m, id) => m.external.rows.find((r) => r.id === id).state;
  // Default: SA-105 Class 300 at 120 C takes 668 psig from the rating table, below the 5.11 MPa entered here.
  const ratingRow = plain.external.provenance.find((r) => r.quantity.startsWith('B16.5 rating'));
  assert.equal(ratingRow.source, 'RATING_TABLE');
  near(ratingRow.value, 668 * PSI_TO_MPA, 1e-9, 'default rating');
  assert.equal(state(plain, 'ncPressure'), 'FAIL');
  assert.equal(state(plain, 'kellogg'), 'FAIL');
  // No yield is assumed: without Sy the moment check waits and gives no limit, whatever the moment.
  for (const Me of ['', 0, 5e4]) {
    const m = createFlangeAppendix2PanelModel({ jointFea: 'OFF', P: 5.11, Me });
    assert.equal(state(m, 'ncMoment'), 'NEEDS_INPUT', `Me ${Me}`);
    const row = m.external.rows.find((r) => r.id === 'ncMoment');
    assert.deepEqual([row.allowed, row.ratio, m.external.nc.yieldFactor, m.external.nc.moment.pass], [null, null, null, null]);
  }
  assert.deepEqual(plain.required.map((r) => r.field), ['Sy']);
  // With Sy the limit is the core check's own, and scales with Sy below the cap.
  const withSy = createFlangeAppendix2PanelModel({ jointFea: 'OFF', P: 5.11, Me: 6e4, Sy: 170 });
  const direct = nc3658_3Check({ C: withSy.input.geometry.C, Ab: withSy.handCalc.loads.Ab, Sy: 170, bendingNm: 6e4, loadCategory: 'SUSTAINED' });
  const syRow = withSy.external.rows.find((r) => r.id === 'ncMoment');
  assert.equal(syRow.allowed, direct.moment.allowed);
  assert.equal(syRow.state, 'FAIL');
  assert.deepEqual(withSy.required, []);
  const unknown = createFlangeAppendix2PanelModel({ jointFea: 'OFF', P: 5.11, tableFlangeMaterial: 'SA-182 F304' });
  assert.equal(state(unknown, 'kellogg'), 'NEEDS_INPUT');
  assert.match(unknown.external.provenance.find((r) => r.quantity.startsWith('B16.5 rating')).note, /no Group 2\.1 Class 300/);
  // The external inputs do not make the hand calculation a placeholder calculation.
  assert.equal(plain.usesPlaceholders, false, 'P entered and Sy blank: the hand check has no placeholders');
  assert.ok(!plain.provenance.some((r) => /Sy|rating/i.test(r.quantity)), 'external inputs are not in the hand provenance');
  const sy = plain.external.provenance.find((r) => r.quantity.startsWith('Flange yield'));
  assert.equal(sy.source, 'INPUT_REQUIRED');
  assert.equal(sy.value, '');
  assert.equal(plain.external.syEntered, false);
  // A value nobody entered does not say it was entered; one that was, does.
  const sourceIn = (rows, q) => rows.find((r) => r.quantity.startsWith(q)).source;
  for (const q of ['Torsional moment', 'Rating factor', 'Load category']) assert.equal(sourceIn(plain.external.provenance, q), 'STARTING_VALUE', q);
  for (const q of ['Axial force', 'External moment', 'Design temperature', 'Flange material', 'Bolting material']) assert.equal(sourceIn(plain.provenance, q), 'STARTING_VALUE', q);
  const entered = createFlangeAppendix2PanelModel({ jointFea: 'OFF', P: 5.11, Fa: 100, Mt: 50, designTemp: 150 });
  assert.equal(sourceIn(entered.external.provenance, 'Torsional moment'), 'OWNER_ENTRY');
  for (const q of ['Design pressure', 'Axial force', 'Design temperature']) assert.equal(sourceIn(entered.provenance, q), 'OWNER_ENTRY', q);
  // The J row is the operating rigidity row of the hand check.
  assert.equal(plain.external.rows[0].actual, plain.rigidity.operating.J);
  const loaded = createFlangeAppendix2PanelModel({
    jointFea: 'OFF', referenceId: 'WN-RF-NPS12-CL300', P: 3.5, Fa: 16200, Me: 14755, Mt: 20000, Sy: 200, ratingPressure: 4.19, loadCategory: 'OCCASIONAL',
  });
  assert.ok(loaded.ok, loaded.error);
  const k = loaded.external.kellogg;
  near(k.total, kelloggEquivalentPressure({ P: 3.5, axialForce: 16200, bendingNm: 14755, G: loaded.handCalc.gasket.G, ratingPressure: 4.19 }).total, 1e-14, 'page Kellogg');
  assert.equal(state(loaded, 'kellogg'), 'FAIL');
  assert.equal(loaded.external.nc.moment.governedBy, 'TORSION');
  assert.equal(loaded.external.nc.symbol, 'Mfd');
  assert.equal(loaded.external.provenance.find((r) => r.quantity.startsWith('Flange yield')).source, 'OWNER_ENTRY');
  const edited = createFlangeAppendix2PanelModel({ jointFea: 'OFF', P: 5.11, ratingPressure: 5, dimensions: { flangeThickness: 40 } });
  assert.ok(edited.ok, edited.error);
  assert.equal(state(edited, 'ncMoment'), 'NOT_APPLICABLE');
  assert.equal(state(edited, 'kellogg'), 'NOT_APPLICABLE');
  const bad = createFlangeAppendix2PanelModel({ jointFea: 'OFF', P: 5.11, ratingPressure: -1 });
  assert.equal(bad.ok, false);
  assert.equal(bad.errorField, 'ratingPressure');
  return `default NPS 12 Class 300: rating ${(ratingRow.value).toFixed(3)} MPa from the table, so NC pressure and Kellogg fail at P 5.11 MPa; the NC moment waits for Sy; F304 (Group 2.1) waits for a typed rating; NPS 12 at example B loads: Kellogg ${k.ratio.toFixed(3)} fails at the page's G ${loaded.handCalc.gasket.G.toFixed(1)} mm; edited dimensions: does not apply`;
});

gate('10 joint FEA beside Kellogg (example B loads, pinned NPS 12 Class 300)', () => {
  const m = createFlangeAppendix2PanelModel({ referenceId: 'WN-RF-NPS12-CL300', P: 3.5, Fa: 16200, Me: 14755, ratingPressure: 4.19, designTemp: 250 });
  assert.ok(m.ok, m.error);
  const r = runFlangeJointForPanel(jointRunInputFromPanelModel(m));
  near(r.equivalentAxialForce, m.external.kellogg.equivalentForce, 1e-12, 'FEA load = Kellogg equivalent force');
  const o = r.OPERATING;
  assert.ok(Number.isFinite(o.minGasketStress) && Number.isFinite(o.openFraction));
  lines.push('', '## Joint FEA beside Kellogg', '',
    `Example B loads (P 3.5 MPa, F 16,200 N, M 14,755 N m) on the pinned B16.5 NPS 12 Class 300 weld neck flange, page defaults (SA-105 / SA-193 B7 at 250 C, sourced gasket curve): Kellogg gives P + Peq ${m.external.kellogg.total.toFixed(3)} MPa against the 4.19 MPa rating (ratio ${m.external.kellogg.ratio.toFixed(3)}, fails).`,
    `The joint FEA at the same equivalent load (${r.equivalentAxialForce.toFixed(0)} N all round) keeps the gasket face ${(o.openFraction * 100).toFixed(0)}% open with a lowest gasket stress of ${o.minGasketStress.toFixed(2)} MPa and operating bolt stress ${o.boltStress.toFixed(1)} MPa: Kellogg is the conservative screen it is known to be.`);
  return `FEA load ${r.equivalentAxialForce.toFixed(0)} N; gasket open ${(o.openFraction * 100).toFixed(0)}%, lowest gasket stress ${o.minGasketStress.toFixed(2)} MPa; Kellogg ratio ${m.external.kellogg.ratio.toFixed(3)}`;
});

gate('11 the B16.5 rating table', () => {
  const bytes = readFileSync(new URL('../docs/flange-source-data/material-reference/asme_viii_app2_flange_reference.md', import.meta.url));
  const rebuilt = buildFlangeRatingTable(bytes.toString('utf8'), { sourceName: 'asme_viii_app2_flange_reference.md', sha256: createHash('sha256').update(bytes).digest('hex') });
  assert.deepEqual(JSON.parse(JSON.stringify(DEFAULT_FLANGE_RATING_TABLE)), rebuilt, 'flange-rating-table-data.js matches the reference notes');
  assert.equal(rebuilt.ratings.length, 14);
  const look = (material, flangeClass, tempC) => flangeRatingFromTable(DEFAULT_FLANGE_RATING_TABLE, { material, flangeClass, tempC });
  const toC = (f) => (f - 32) / 1.8;
  // Example A uses PR 635 psig: Group 1.1 Class 300 at 400 F.
  const a = look('SA-105', 300, toC(400));
  near(a.psig, 635, 1e-12, 'Group 1.1 Class 300 at 400 F');
  // Example B uses PR 4.19 MPa: the B16.5 metric table at 250 C; the inch table, linear in deg F, gives a little more.
  const b = look('SA-105', 300, 250);
  near(b.value, 4.19, 6e-3, 'Group 1.1 Class 300 at 250 C');
  assert.equal(look('SA-105', 300, 30).psig, 740);
  assert.equal(look('SA-105', 300, -28.8).psig, 740);
  assert.equal(look('SA-105', 300, -40).value, null);
  assert.equal(look('SA-105', 300, 430).value, null);
  near(look('SA-182 F316', 2500, toC(650)).psig, 3680, 1e-12, 'Group 2.2 Class 2500 at 650 F');
  assert.equal(look('SA-182 F304L', 300, 100).value, null);
  assert.equal(look(null, 300, 100).value, null);
  row('Rating table, Group 1.1 Class 300 at 400 F', PIPINGTOOLSET, 'PR, psig', '635', fmt(a.psig, 4), pct(a.psig, 635));
  row('Rating table, Group 1.1 Class 300 at 250 C', IRJMETS, 'PR, MPa', '4.19 (B16.5 metric table)', `${fmt(b.value)} (inch table, linear in deg F)`, pct(b.value, 4.19));
  return `14 group/class rows match the notes; 635 psig at 400 F as example A; ${b.value.toFixed(4)} MPa at 250 C against 4.19 in example B (${pct(b.value, 4.19)}, inch table against metric table)`;
});

lines.push('', '## Gates', '', ...results.map((r) => `- ${r.status} ${r.gate}`), '',
  '## Notes', '',
  '- Example B uses the paper\'s G of 357.5 mm. The page computes G from the B16.20 sealing element and the Appendix 2 width rule, 360.0 mm for this flange, so its Peq is about 0.7% lower.',
  '- The rating table holds the B16.5 inch ratings (psig, deg F) of Groups 1.1 and 2.2 from the reference notes; the page interpolates linearly in deg F, so at a metric temperature it can differ slightly from the B16.5 metric table (+0.44% at 250 C for Group 1.1 Class 300).',
  '- The App M workbook reads T and U off the charts. The closed-form equations give lower values for its K, which raises J by the amount shown; the page uses the closed form.',
  '- NC-3658.3 also gives Mfd <= [11,250 Ab - (pi/16) Df^2 Pfd] C (Sy/36,000) for some service levels (quoted by the pipingtoolset guide as its eq. (17)). It is not on the page.',
  '');

const failed = results.filter((r) => r.status === 'FAIL');
const record = lines.join('\n');
if (args.has('--write')) {
  writeFileSync(RECORD, record);
  console.log(`wrote ${RECORD.pathname}`);
}
if (args.has('--check')) {
  let current = '';
  try { current = readFileSync(RECORD, 'utf8'); } catch { /* missing */ }
  if (current !== record) {
    failed.push({ gate: 'record', detail: 'docs/validation/flange-external-load-checks.md differs from the gates; run with --write' });
    console.log('FAIL record: docs/validation/flange-external-load-checks.md differs from the gates; run with --write');
  } else console.log('PASS record: docs/validation/flange-external-load-checks.md matches');
}
console.log(JSON.stringify({ schema: 'flange-external-load-checks-check/v1', status: failed.length ? 'FAIL' : 'PASS', gates: results.length, failed: failed.map((f) => f.gate) }));
process.exit(failed.length ? 1 : 0);
