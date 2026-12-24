#!/usr/bin/env node
/**
 * Appendix 2 style hand calculation for integral weld neck flanges: checks
 * of the module, and a comparison with the axisymmetric FEA.
 *
 * The hand calculation is transcribed from the owner's 18 inch flange
 * leakage workbook; it is not verified against a controlled ASME edition.
 *
 * Gated (exit 1 on failure):
 *   - for the two reference flanges with the placeholder inputs, the hand
 *     calculation's gasket and bolt loads equal the load estimate that
 *     drives the FEA (1e-12);
 *   - HG = Hp, f >= 1, Bsc >= 1 and XH <= 2 hold for every case;
 *   - for the owner's 18 inch workbook case
 *     (src/core/flange-axisymmetric/appendix2-workbook-18in-cl300-case.json,
 *     or another case file with --workbook-case <path>), the workbook's own
 *     choices reproduce every value the case file lists (1e-9); the
 *     differences under the plain defaults are printed, not gated;
 *   - the external moment enters by its size: Me and -Me give the same result,
 *     never below the result without a moment, and Fa keeps its sign;
 *   - every FEA comparison model is accepted by the solver.
 *
 * The FEA comparison is printed, not gated: Appendix 2 is a beam-on-ring
 * idealization, the FEA a continuum. The FEA takes the hand calculation's
 * bolt loads (W at bolt-up, Wo in operation) and puts the gasket reaction on
 * a band of width b centred on G. External loads are left out, because the
 * axisymmetric model cannot carry a bending moment.
 *
 * The case file's project identifiers are removed; its design data and
 * results are kept, with the owner's agreement. Pass --json <path> to write
 * the results.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import {
  LOAD_CASE_IDS,
  PLACEHOLDER_INPUTS,
  WORKBOOK_HAND_CALC_OPTIONS,
  analyseFlange,
  appendix2HandCalc,
  appendix2LoadEstimate,
  feaLoadsFromHandCalc,
  flangeProfileFromPinnedRows,
  handCalcInputFromProfile,
  pinnedReferenceIds,
  HAND_CALC_DEFAULT_OPTIONS,
  feaRingTwistRigidity,
  governingRigidity,
  rigidityRotationDeg,
  ringThicknessForHandCalc,
  materialPropertiesFromWorkbook,
  workbookSizeRange,
} from '../src/core/flange-axisymmetric/index.js';

const args = process.argv.slice(2);
const argValue = (name) => { const k = args.indexOf(name); return k >= 0 ? args[k + 1] : undefined; };
const casePath = argValue('--workbook-case')
  ?? new URL('../src/core/flange-axisymmetric/appendix2-workbook-18in-cl300-case.json', import.meta.url);
const jsonPath = argValue('--json');
const WALL = Number(argValue('--wall') ?? 8);

let failures = 0;
const gate = (label, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`);
  if (!ok) failures += 1;
};
const rel = (a, b) => Math.abs(a - b) / Math.max(Math.abs(b), 1e-300);
const pick = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);
const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : String(v));

const sanity = (label, hand) => {
  const ok = rel(hand.loads.HG, hand.loads.Hp) < 1e-12 && hand.factors.f >= 1 && hand.boltSpacing.Bsc >= 1 && hand.factors.XH <= 2;
  gate(`${label}: HG = Hp, f >= 1, Bsc >= 1, XH <= 2`, ok);
};

const report = { status: null, referenceFlanges: [], workbook: null };

// 1. Reference flanges: hand calculation loads equal the FEA load estimate.
console.log('\nReference flanges, placeholder inputs, plain defaults');
for (const id of pinnedReferenceIds()) {
  const profile = flangeProfileFromPinnedRows(id);
  const estimate = appendix2LoadEstimate(profile, PLACEHOLDER_INPUTS);
  const hand = appendix2HandCalc(handCalcInputFromProfile(profile, PLACEHOLDER_INPUTS, { P: estimate.pressure }));
  report.status = hand.status;
  const pairs = [['b', hand.gasket.b, estimate.b], ['G', hand.gasket.G, estimate.G], ['H', hand.loads.H, estimate.H],
    ['Hp', hand.loads.Hp, estimate.Hp], ['Wm1', hand.loads.Wo, estimate.Wm1], ['Wm2', hand.loads.Wg, estimate.Wm2],
    ['Am', hand.loads.Am, estimate.Am], ['Ab', hand.loads.Ab, estimate.Ab], ['W', hand.loads.W, estimate.boltLoadSeating],
    ['HD', hand.loads.HD, estimate.HD]];
  const worst = Math.max(...pairs.map(([, a, b]) => rel(a, b)));
  gate(`${id}: hand-calc loads equal the FEA load estimate`, worst < 1e-12, `worst ${worst.toExponential(1)}`);
  sanity(id, hand);
  report.referenceFlanges.push({ referenceId: id, hand, comparison: compareWithFea(id, profile, hand, PLACEHOLDER_INPUTS.material.elasticModulus) });
}

// The external moment enters by its size, whichever way it turns; Fa keeps its sign.
function externalMomentSign(label, input, options) {
  const run = (design) => appendix2HandCalc({ ...input, design: { ...input.design, ...design } }, options);
  const without = run({ Fa: 0, Me: 0 });
  const [plus, minus] = [run({ Fa: 0, Me: 14000 }), run({ Fa: 0, Me: -14000 })];
  const results = ({ design, ...rest }) => JSON.stringify(rest);
  gate(`${label}: Me and -Me give the same result`, results(plus) === results(minus) && minus.design.Me === -14000);
  gate(`${label}: a negative Me raises Moe, SA, J and the bolt area needed`, minus.moments.Moe > 0
    && minus.operating.SA > without.operating.SA && minus.operating.J > without.operating.J && minus.loads.AmOperating > without.loads.AmOperating);
  const pushed = run({ Fa: -5000, Me: 0 });
  gate(`${label}: Fa keeps its sign`, rel(pushed.moments.Moe, -5000 * pushed.arms.hD) < 1e-12 && pushed.loads.AmOperating < without.loads.AmOperating);
}
for (const id of pinnedReferenceIds()) {
  externalMomentSign(id, handCalcInputFromProfile(flangeProfileFromPinnedRows(id), PLACEHOLDER_INPUTS, { P: 2 }));
}

// 2. The workbook case.
{
  const workbookCase = JSON.parse(readFileSync(casePath, 'utf8'));
  externalMomentSign('workbook case', workbookCase.input, WORKBOOK_HAND_CALC_OPTIONS);
  console.log(`\nWorkbook case: ${workbookCase.description}`);
  const asWorkbook = appendix2HandCalc(workbookCase.input, WORKBOOK_HAND_CALC_OPTIONS);
  const plain = appendix2HandCalc(workbookCase.input);
  const keys = Object.keys(workbookCase.expected);
  const worst = Math.max(...keys.map((k) => rel(pick(asWorkbook, k), workbookCase.expected[k])));
  gate(`workbook choices reproduce all ${keys.length} listed workbook values`, worst < 1e-9, `worst ${worst.toExponential(1)}`);
  sanity('workbook case', asWorkbook);
  const differences = keys
    .map((k) => ({ key: k, workbook: workbookCase.expected[k], plain: pick(plain, k), percent: (100 * (pick(plain, k) - workbookCase.expected[k])) / workbookCase.expected[k] }))
    .filter((row) => Math.abs(row.percent) > 1e-7);
  console.log('\nPlain defaults against the workbook (pi exact, b = 2.5 sqrt(b0), no 1.013 on J, operating bolt allowable x1):');
  for (const row of differences) console.log(`  ${row.key.padEnd(22)} ${row.workbook.toPrecision(6).padStart(12)} -> ${row.plain.toPrecision(6).padStart(12)}  ${row.percent >= 0 ? '+' : ''}${row.percent.toFixed(2)}%`);
  console.log('\nWorkbook case checks (workbook choices):');
  for (const [condition, rows] of Object.entries(asWorkbook.checks)) {
    console.log(`  ${condition}: ${Object.entries(rows).map(([k, c]) => `${k} ${fmt(c.actual, k === 'J' ? 3 : 1)}/${fmt(c.allowed, k === 'J' ? 0 : 1)} ${c.pass ? 'ok' : 'FAIL'}`).join(', ')}`);
  }

  // Same flange on the pinned metric geometry, no external loads, against the FEA.
  const pinnedId = workbookCase.pinnedReferenceId ?? 'WN-RF-NPS18-CL300';
  const profile = flangeProfileFromPinnedRows(pinnedId, { bore: workbookCase.input.geometry.B, boreBasis: 'OWNER_INPUT' });
  const inputs = workbookInputs(workbookCase.input, profile.boltSize);
  const handPinned = appendix2HandCalc(handCalcInputFromProfile(profile, inputs, { P: workbookCase.input.design.P }));
  sanity(`${pinnedId} with workbook inputs`, handPinned);

  // Rigidity check: FEA ring twist beside J, larger governs (owner's decision 16 Dec 2026).
  const pinnedInput = handCalcInputFromProfile(profile, inputs, { P: workbookCase.input.design.P });
  const fea = feaRingTwistRigidity(profile, pinnedInput, HAND_CALC_DEFAULT_OPTIONS);
  const governing = governingRigidity(handPinned, fea);
  console.log(`\n${pinnedId} rigidity: hub g1/t ${fmt(governing.hubThicknessRatio, 2)}, FEA ring twist beside J (larger governs)`);
  for (const condition of ['operating', 'seating']) {
    const g = governing[condition];
    console.log(`  ${condition.padEnd(10)} hand J ${fmt(g.handJ, 3)}  FEA J ${fmt(g.feaJ, 3)}  (FEA/hand ${fmt(fea[condition].flexibilityRatio, 2)})  J ${fmt(g.J, 3)} from ${g.governs}  ${g.state}`);
    gate(`${pinnedId} ${condition}: J is the larger of hand and FEA`, g.J === Math.max(g.handJ, g.feaJ));
    gate(`${pinnedId} ${condition}: FEA ring twist over J x KR between 1.1 and 1.6 (thick hub, see docs)`, fea[condition].flexibilityRatio > 1.1 && fea[condition].flexibilityRatio < 1.6, fmt(fea[condition].flexibilityRatio, 3));
  }
  gate(`${pinnedId}: counts as a thick hub`, governing.thickHub);
  const geometryDifferences = [
    ['A (flange OD)', workbookCase.input.geometry.A, profile.flangeOd],
    ['t (tf)', workbookCase.input.geometry.t, profile.flangeThickness],
    ['g1 (from X)', workbookCase.input.geometry.g1, (profile.hubDiaAtRing - profile.bore) / 2],
    ['g0 (from weld OD)', workbookCase.input.geometry.g0, (profile.hubDiaAtWeld - profile.bore) / 2],
    ['h (Y - tf)', workbookCase.input.geometry.h, profile.lengthThroughHub - profile.flangeThickness],
    ['C (bolt circle)', workbookCase.input.geometry.C, profile.boltCircleDia],
  ];
  console.log(`\nWorkbook inch geometry against the pinned metric row ${pinnedId}:`);
  for (const [name, wb, pin] of geometryDifferences) console.log(`  ${name.padEnd(18)} ${fmt(wb, 2).padStart(8)} -> ${fmt(pin, 2).padStart(8)} mm`);
  report.workbook = {
    rigidity: { governing, fea },
    source: workbookCase.source,
    reproduceWorst: worst,
    asWorkbook,
    plain,
    differences,
    geometryDifferences,
    pinned: { referenceId: pinnedId, hand: handPinned, comparison: compareWithFea(pinnedId, profile, handPinned, inputs.material.elasticModulus, workbookCase.input.geometry.B) },
  };
}

function workbookInputs(input, boltSize) {
  return {
    ...PLACEHOLDER_INPUTS,
    material: { ...PLACEHOLDER_INPUTS.material, elasticModulus: input.modulus.Eamb },
    gasket: { ...PLACEHOLDER_INPUTS.gasket, m: input.gasket.m, y: input.gasket.y },
    boltRootArea: { ...PLACEHOLDER_INPUTS.boltRootArea, [boltSize]: input.geometry.boltRootArea },
    boltAllowable: { ...PLACEHOLDER_INPUTS.boltAllowable, Sa: input.allowables.Sa, Sb: input.allowables.Sb },
    flangeAllowable: { ...PLACEHOLDER_INPUTS.flangeAllowable, Sfa: input.allowables.Sfa, Sfo: input.allowables.Sfo },
  };
}

/** Hand calculation against FEA with the same loads, sharp corner and placeholder fillet. */
function compareWithFea(id, profile, hand, elasticModulus, bore) {
  const loads = feaLoadsFromHandCalc(hand);
  const material = { ...PLACEHOLDER_INPUTS.material, elasticModulus };
  const inputs = { ...PLACEHOLDER_INPUTS, material };
  const runs = {};
  for (const [label, hubFilletRadius] of [['sharp', 0], ['fillet', undefined]]) {
    const run = analyseFlange(id, {
      wallDivisions: WALL, inputs, loads, hubFilletRadius,
      ...(bore === undefined ? {} : { bore, boreBasis: 'OWNER_INPUT' }),
    });
    gate(`${id} ${label}: solver accepts the comparison model`, run.result.qualification.state === 'ACCEPTED');
    runs[label] = run;
  }
  const rows = [];
  for (const [condition, caseId, E] of [['seating', LOAD_CASE_IDS.BOLT_UP, hand.options && elasticModulus], ['operating', LOAD_CASE_IDS.OPERATING, elasticModulus]]) {
    const h = hand[condition];
    const fea = Object.fromEntries(Object.entries(runs).map(([label, run]) => [label, run.results[caseId]]));
    rows.push({
      condition,
      hand: { SH: h.SH, SR: h.SR, ST: h.ST, rotationDeg: rigidityRotationDeg(h.J, { KR: hand.options.KR, rigidityFactor: hand.options.rigidityFactor }), E },
      fea: Object.fromEntries(Object.entries(fea).map(([label, r]) => [label, {
        SHouter: r.hubLargeEnd.outerSurface, SHbore: r.hubLargeEnd.boreSurface,
        SRback: r.ringRadialAtHub.backSurface, SRface: r.ringRadialAtHub.faceSurface,
        STface: r.boreHoop.atFace, STback: r.boreHoop.atRingBack, STmembrane: r.boreHoop.membrane,
        rotationDeg: r.ringRotationDeg,
      }])),
    });
  }
  console.log(`\n${id}: hand calculation against FEA (wall ${WALL}), MPa and degrees`);
  console.log('  case       quantity      hand    FEA sharp   FEA fillet   (FEA location)');
  for (const row of rows) {
    const line = (name, handValue, key, where) => console.log(`  ${row.condition.padEnd(10)} ${name.padEnd(10)} ${fmt(handValue).padStart(8)} ${fmt(row.fea.sharp[key]).padStart(11)} ${fmt(row.fea.fillet[key]).padStart(12)}   ${where}`);
    line('SH', row.hand.SH, 'SHouter', 'hub large end, outer surface');
    line('SR', row.hand.SR, 'SRback', 'ring at hub, back face');
    line('SR', row.hand.SR, 'SRface', 'ring at hub, gasket face');
    line('ST', row.hand.ST, 'STface', 'bore hoop at the gasket face');
    line('ST', row.hand.ST, 'STback', 'bore hoop at the ring back');
    console.log(`  ${row.condition.padEnd(10)} ${'rotation'.padEnd(10)} ${fmt(row.hand.rotationDeg, 3).padStart(8)} ${fmt(row.fea.sharp.rotationDeg, 3).padStart(11)} ${fmt(row.fea.fillet.rotationDeg, 3).padStart(12)}   ring rotation (hand: J x KR)`);
  }
  return { wallDivisions: WALL, gasketBand: loads.gasketBand, loads: { W: loads.boltLoadSeating, Wo: loads.boltLoadOperating, P: loads.pressure }, rows };
}

// governingRigidity on made-up indices: which J governs and the check state.
{
  const fake = (g1c, tc, Jo, Js) => ({ corroded: { g1c, tc }, operating: { J: Jo }, seating: { J: Js } });
  const thin = governingRigidity(fake(10, 50, 0.5, 0.4), null);
  gate('rigidity: thin hub, no FEA: hand J, PASS', !thin.thickHub && thin.operating.state === 'PASS' && thin.operating.governs === 'HAND');
  const mixed = governingRigidity(fake(10, 50, 0.5, 0.4), { operating: { J: 0.6 }, seating: { J: 0.3 } });
  gate('rigidity: larger governs per condition', mixed.operating.J === 0.6 && mixed.operating.governs === 'FEA' && mixed.seating.J === 0.4 && mixed.seating.governs === 'HAND');
  const thickNoFea = governingRigidity(fake(40, 50, 0.5, 1.2), null);
  gate('rigidity: thick hub, no FEA: FEA_NEEDED when hand passes, FAIL when it does not', thickNoFea.thickHub && thickNoFea.operating.state === 'FEA_NEEDED' && thickNoFea.seating.state === 'FAIL');
  const failByFea = governingRigidity(fake(40, 50, 0.9, 0.4), { operating: { J: 1.05 }, seating: { J: 0.5 } });
  gate('rigidity: FEA J above 1 fails a hand pass', failByFea.operating.state === 'FAIL' && !failByFea.operating.pass);
}

// Raised face option (owner choice 2026-12-16, off by default): Class 150/300 tf includes the 2 mm
// raised face, so leaving it out gives tf - 2; Class 400 and above already leave it out of tf.
{
  const cl300 = flangeProfileFromPinnedRows('WN-RF-NPS18-CL300', { bore: 434.94 });
  const cl600 = flangeProfileFromPinnedRows('WN-RF-NPS18-CL600', { bore: 434.94 });
  gate('raised face: off by default keeps t = tf', ringThicknessForHandCalc(cl300) === cl300.flangeThickness);
  gate('raised face: on gives t = tf - 2 mm for Class 300', cl300.raisedFaceIncludedInTf && ringThicknessForHandCalc(cl300, { excludeRaisedFace: true }) === cl300.flangeThickness - 2);
  gate('raised face: on leaves Class 600 t = tf (tf already leaves it out)', !cl600.raisedFaceIncludedInTf && ringThicknessForHandCalc(cl600, { excludeRaisedFace: true }) === cl600.flangeThickness);
  let rejected = false;
  try { ringThicknessForHandCalc(cl300, { excludeRaisedFace: 'yes' }); } catch { rejected = true; }
  gate('raised face: a non-boolean setting is rejected', rejected);
}

// Workbook material tables (owner workbook, not checked against controlled ASME): the 18 inch
// case's six values come back at 93 deg C design and 70 deg F ambient (the workbook's own
// interpolation sheet uses 199.4 deg F), and the edges of the tables give null, not a guess.
{
  const base = { flangeMaterial: 'ASTM A\u2013105', boltMaterial: 'ASTM A\u2013193  GR B7M', designTempC: 93, ambientTempC: (70 - 32) / 1.8, flangeThicknessMm: 50, boltDiameterIn: 1.25 };
  const six = materialPropertiesFromWorkbook(base);
  const expected = { Sfo: 151.734302412416, Sfa: 165.47417472, Sb: 137.8951456, Sa: 137.8951456, Eop: 198588.10283800616, Eamb: 202705.86403199998 };
  const worst = Math.max(...Object.keys(expected).map((key) => Math.abs(six[key].value - expected[key]) / expected[key]));
  gate('workbook tables: A-105 and B7M at 93 deg C and 70 deg F give the workbook\'s six values', worst < 1e-12, `worst ${worst.toExponential(1)}`);
  const sizes = ['\u226421/2', '21/2  < t \u2264 4', '11/4  < t \u2264 11/2', 't  > 5', '...'].map(workbookSizeRange);
  gate('workbook tables: size ranges read 21/2 as 2-1/2 and 11/4 as 1-1/4',
    sizes[0].max === 2.5 && sizes[1].min === 2.5 && sizes[1].max === 4 && sizes[2].min === 1.25 && sizes[2].max === 1.5 && sizes[3].min === 5 && sizes[4].max === Infinity);
  gate('workbook tables: above the last tabulated temperature gives null', materialPropertiesFromWorkbook({ ...base, designTempC: 900 }).Sfo.value === null);
  gate('workbook tables: below -20 deg F gives null', materialPropertiesFromWorkbook({ ...base, designTempC: -40 }).Sfo.value === null);
  gate('workbook tables: a bolt size with no row gives null', materialPropertiesFromWorkbook({ ...base, boltDiameterIn: 3 }).Sb.value === null);
  gate('workbook tables: no design temperature gives null at design only', materialPropertiesFromWorkbook({ ...base, designTempC: Number.NaN }).Sfo.value === null && six.Sfa.value !== null);
  let unknown = false;
  try { materialPropertiesFromWorkbook({ ...base, flangeMaterial: 'not in the workbook' }); } catch { unknown = true; }
  gate('workbook tables: an unknown material is rejected', unknown);
}

if (jsonPath) writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'}  flange Appendix 2 hand calculation check (${failures} failure${failures === 1 ? '' : 's'})`);
process.exit(failures === 0 ? 0 : 1);
