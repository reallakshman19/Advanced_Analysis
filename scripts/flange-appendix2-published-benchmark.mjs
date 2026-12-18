#!/usr/bin/env node
/**
 * Benchmark of the Appendix 2 hand calculation against published worked
 * examples, with the FEA ring twist printed beside the published rigidity J.
 *
 * The cases are the inputs and printed results of examples found on the web
 * (secondary sources, not controlled ASME editions). Only numbers are taken
 * from them; each case names its source. Results are compared in Appendix 2's
 * own terms: b = 0.5 sqrt(b0) in inches, and moments and stresses divided by
 * the VIII-2 bolt spacing factor Bsc that the hand calculation applies,
 * because Appendix 2 has none (except where a case's source printed them
 * with Bsc applied: publishedIncludesBsc). J does not depend on Bsc.
 *
 * Gated (exit 1 on failure): each published quantity is within its case's
 * tolerance (see TOLERANCES below), and every FEA ring twist model solves.
 * The FEA ring twist is printed, not gated: no published FEA rotation was
 * found for these flanges, so the FEA cannot be validated here.
 *
 * Results and explanations: docs/Flange_Appendix2_Published_Benchmark.md.
 * Pass --no-fea to skip the FEA, --json <path> to write the results.
 */
import { writeFileSync } from 'node:fs';
import {
  appendix2HandCalc,
  HAND_CALC_DEFAULT_OPTIONS,
  feaRingTwistRigidity,
  flangeProfileFromPinnedRows,
  handCalcInputFromProfile,
  workbookSourcedInputs,
} from '../src/core/flange-axisymmetric/index.js';

const args = process.argv.slice(2);
const argValue = (name) => { const k = args.indexOf(name); return k >= 0 ? args[k + 1] : undefined; };
const runFea = !args.includes('--no-fea');
const jsonPath = argValue('--json');

const IN = 25.4, PSI = 0.00689475729, LBF = 4.4482216152605, KGF = 9.80665;
const APP2 = { ...HAND_CALC_DEFAULT_OPTIONS, effectiveWidth: 'INCH_FORM' };

// A flange profile for the FEA from a published case's dimensions. A 1.6 mm
// raised face is added under the gasket (a face height of 0 gives degenerate
// elements); it is not in Appendix 2's ring thickness.
function customProfile(id, g) {
  return {
    schema: 'flange-axisymmetric-profile/v1', referenceId: id, nps: 'custom', classRating: 'custom',
    flangeOd: g.A, flangeThickness: g.t, raisedFaceDia: g.faceOd, raisedFaceHeight: 1.6, raisedFaceIncludedInTf: false,
    hubDiaAtRing: g.B + 2 * g.g1, hubDiaAtWeld: g.B + 2 * g.g0, lengthThroughHub: g.t + g.h,
    ringBackLevel: g.t, hubEndLevel: g.t + g.h, bore: g.B, boreSource: 'PUBLISHED_CASE',
    boltCircleDia: g.C, boltCount: g.boltCount, boltSize: 'custom', boltHoleDia: g.boltDia + 3,
    gasket: { type: 'PUBLISHED', sealingElementId: g.gasketId, sealingElementOd: g.gasketOd, innerRingId: g.gasketId, outerRingOd: g.gasketOd, thickness: 3 },
    conventions: [],
  };
}

const cases = [];

// 1. Codeware COMPRESS sample report (lcec.com): 600# weld neck with a straight
//    hub (g1 = g0), 24 in bore, 0.125 in corrosion, results at the MAWP.
{
  const c = 0.125;
  const g = { A: 37 * IN, B: (24 + 2 * c) * IN, C: 33 * IN, t: 4 * IN, g0: (3.03 - c) * IN, g1: (3.03 - c) * IN, h: 6 * IN,
    boltCount: 24, boltDia: 1.5 * IN, boltRootArea: (33.72 / 24) * IN * IN, gasketId: 27 * IN, gasketOd: 29.5 * IN, faceId: 27 * IN, faceOd: 29.5 * IN };
  cases.push({
    id: 'COMPRESS sample, 600# straight hub weld neck, 24 in bore',
    source: 'Codeware COMPRESS sample report, published on lcec.com',
    confidence: 'High: every input and result is printed',
    tolerance: () => 1.5,
    input: { geometry: g, corrosion: 0, gasket: { m: 2, y: 2500 * PSI }, design: { P: 1067.68 * PSI, Fa: 0, Me: 0 },
      allowables: { Sfo: 17800 * PSI, Sfa: 20000 * PSI, Sb: 25000 * PSI, Sa: 25000 * PSI }, modulus: { Eop: 25.85e6 * PSI, Eamb: 29.2e6 * PSI } },
    profile: customProfile('COMPRESS-600-STRAIGHT-HUB', g),
    published: {
      'gasket.b': 0.3953 * IN, 'gasket.G': 28.7094 * IN, 'loads.Wo': 843000.55 * LBF, 'loads.Wg': 89088.28 * LBF,
      'loads.HD': 492872.99 * LBF, 'loads.HT': 197938.84 * LBF, 'loads.HG': 152188.71 * LBF,
      'arms.hD': 2.9225 * IN, 'arms.hT': 3.2602 * IN, 'arms.hG': 2.1453 * IN,
      'moments.Mop': 2412222.1 * LBF * IN, 'moments.Matm': 1808488.5 * LBF * IN,
      'factors.K': 1.5258, 'factors.T': 1.6995, 'factors.Z': 2.506, 'factors.Y': 4.7689, 'factors.U': 5.2405,
      'factors.F': 0.9089, 'factors.V': 0.5501, 'factors.f': 1, 'factors.L': 0.9381,
      'operating.SH': 12565 * PSI, 'operating.SR': 10445 * PSI, 'operating.ST': 3473 * PSI,
      'seating.SH': 9420 * PSI, 'seating.SR': 7831 * PSI, 'seating.ST': 2604 * PSI,
      'operating.J': 0.1343, 'seating.J': 0.0891,
    },
  });
}

// 2. PV Elite 2008 output printed in an IJESAT paper on a circular weld neck
//    forged flange: heat exchanger channel flange, 1117.6 mm bore, 1.5 mm
//    corrosion. The paper lists t = 34 mm; PV Elite's stresses reproduce with
//    t = 32.5 mm (34 less the corrosion allowance), which is used here. It
//    prints y as 0.01 MPa; its seating load Wm2 implies y = 1 psi. The gasket
//    OD is inferred from the printed G and b.
const pvElite = (t) => {
  const c = 1.5;
  const g = { A: 1325, B: 1117.6 + 2 * c, C: 1230, t, g0: 18 - c, g1: 18 - c, h: 50,
    boltCount: 24, boltDia: 24, boltRootArea: 7506.0 / 24, gasketId: 1117.6, gasketOd: 1180, faceId: 1117.6, faceOd: 1180 };
  return { g, input: { geometry: g, corrosion: 0, gasket: { m: 1, y: 1 * PSI }, design: { P: 0.6895, Fa: 0, Me: 0 },
    allowables: { Sfo: 118, Sfa: 118, Sb: 172.37, Sa: 172.37 }, modulus: { Eop: 196094, Eamb: 196094 } } };
};
{
  const { g, input } = pvElite(32.5);
  cases.push({
    id: 'PV Elite example, channel weld neck flange, 1117.6 mm bore',
    source: 'IJESAT paper on circular weld neck forged flange design, PV Elite 2008 output',
    confidence: 'High: inputs and results printed; ring thickness and y as PV Elite used them (see note)',
    tolerance: () => 2, // seating stresses are printed to whole MPa
    input, profile: customProfile('PVELITE-CHANNEL', g),
    published: {
      'gasket.b': 9.953, 'gasket.G': 1160.094, 'loads.H': 74315.945 * KGF, 'loads.Hp': 5100.677 * KGF, 'loads.Wo': 79416.617 * KGF, 'loads.Wg': 25.892 * KGF,
      'loads.Am': 4518.2, 'loads.Ab': 7506.0,
      'moments.MD': 3221 * KGF * 1000, 'moments.MT': 223 * KGF * 1000, 'moments.MG': 178 * KGF * 1000, 'moments.Mop': 3622 * KGF * 1000, 'moments.Matm': 3694 * KGF * 1000,
      'operating.SH': 166.54, 'operating.SR': 55.36, 'operating.ST': 16.80, 'operating.SA': 110.95,
      'seating.SH': 170, 'seating.SR': 56, 'seating.ST': 17, 'seating.SA': 113,
      'operating.J': 0.681,
    },
  });
}

// 3. VES software output in an AJER paper comparing PD 5500, EN 13445 and
//    ASME flange design: body flange #1000 at t = 99 mm. The paper gives no
//    gasket factors or bolt root area: m 5.5 and y 18,000 psi (Table 2-5.1,
//    solid flat Monel) and the 1-1/8 in 8UN root area are assumed.
{
  const g = { A: 1160, B: 980, C: 1100, t: 99, g0: 10, g1: 20, h: 30, boltCount: 48, boltDia: 1.125 * IN, boltRootArea: 0.728 * IN * IN,
    gasketId: 1018, gasketOd: 1050, faceId: 1018, faceOd: 1050 };
  cases.push({
    id: 'VES example, body flange #1000, 980 mm bore',
    source: 'AJER 2020 paper comparing flange design codes, VES software output',
    confidence: 'Medium: gasket m, y and bolt root area assumed',
    tolerance: (key) => (key.startsWith('seating.') ? 6 : 2),
    input: { geometry: g, corrosion: 0, gasket: { m: 5.5, y: 18000 * PSI }, design: { P: 2.0, Fa: 0, Me: 0 },
      allowables: { Sfo: 138, Sfa: 138, Sb: 25000 * PSI, Sa: 25000 * PSI }, modulus: { Eop: 195000, Eamb: 202000 } },
    profile: customProfile('VES-1000', g),
    published: {
      'operating.SH': 159.979, 'operating.SR': 6.831, 'operating.ST': 81.386,
      'seating.SH': 180.968, 'seating.SR': 7.727, 'seating.ST': 92.063,
    },
  });
}

// 4. PV Elite 2012 (January 2012), VIII-1 2010 edition 2011a addenda: channel
//    weld neck flange (Flng: 3) in the heat exchanger calculation set that
//    Pressure Vessel Engineering publishes (pveng.com, HeatExchanger_Calcs.pdf,
//    pp. 11-15). This PV Elite version applies the bolt spacing factor Bsc to
//    the moments and stresses it prints, so they are compared as printed. The
//    flange also seats a pass-partition gasket (length 18.125 in, width
//    0.1565 in, same m and y), which the hand calculation has no term for; m
//    and y are scaled by k = 1 + lp bPart / (b pi G), which gives the printed
//    Hp and Wm2 exactly with the same G and b. PV Elite does not corrode t
//    ("use corrosion allowance in thickness calcs: No"), so t is entered as
//    1.75 in plus the 0.0625 in allowance. Bolt root area: 3.232 in2 / 16.
{
  const c = 0.0625, k = 1 + (18.125 * 0.1565) / (0.25 * Math.PI * 18.625);
  const g = { A: 23.5 * IN, B: 18.125 * IN, C: 21.75 * IN, t: (1.75 + c) * IN, g0: 0.1875 * IN, g1: 0.5625 * IN, h: 1.125 * IN,
    boltCount: 16, boltDia: 0.625 * IN, boltRootArea: (3.232 / 16) * IN * IN, gasketId: 18.125 * IN, gasketOd: 19.125 * IN, faceId: 18.125 * IN, faceOd: 19.75 * IN };
  cases.push({
    id: 'PV Elite 2012 sample, channel weld neck flange, 18.125 in bore',
    source: 'Pressure Vessel Engineering, PV Elite 2012 heat exchanger calculation set (pveng.com), Ch. Flange Flng: 3',
    confidence: 'High: vendor-published output, every input and result printed; partition gasket folded into m and y',
    publishedIncludesBsc: true,
    tolerance: () => 1.5,
    input: { geometry: g, corrosion: c * IN, gasket: { m: 2.5 * k, y: 2900 * k * PSI }, design: { P: 150 * PSI, Fa: 0, Me: 0 },
      allowables: { Sfo: 17800 * PSI, Sfa: 20000 * PSI, Sb: 25000 * PSI, Sa: 25000 * PSI }, modulus: { Eop: 26.0e6 * PSI, Eamb: 29.4e6 * PSI } },
    profile: customProfile('PVELITE-2012-CHANNEL', { ...g, t: 1.75 * IN, B: (18.125 + 2 * c) * IN, g0: (0.1875 - c) * IN, g1: (0.5625 - c) * IN }),
    published: {
      'gasket.b': 0.25 * IN, 'gasket.G': 18.625 * IN, 'loads.H': 40867.09 * LBF, 'loads.Hp': 13098.453 * LBF,
      'loads.HD': 39238.004 * LBF, 'loads.HT': 1629.086 * LBF, 'loads.Wo': 53965.543 * LBF, 'loads.Wg': 50647.352 * LBF,
      'loads.Am': 2.159 * IN * IN, 'loads.W': 67382.77 * LBF,
      'arms.hD': 1.5 * IN, 'arms.hT': 1.6562 * IN, 'arms.hG': 1.5625 * IN, 'boltSpacing.Bsc': 1.1893,
      'moments.Mop': 8129 * 12 * LBF * IN, 'moments.Matm': 10435 * 12 * LBF * IN,
      'factors.K': 1.288, 'factors.T': 1.803, 'factors.U': 8.595, 'factors.Y': 7.822, 'factors.Z': 4.039,
      'factors.F': 0.736, 'factors.V': 0.081, 'factors.f': 2.93, 'factors.L': 3.161,
      'operating.SH': 19821.01 * PSI, 'operating.SR': 1180.33 * PSI, 'operating.ST': 8883.92 * PSI, 'operating.SA': 14352.46 * PSI,
      'seating.SH': 25442.91 * PSI, 'seating.SR': 1515.11 * PSI, 'seating.ST': 11403.7 * PSI, 'seating.SA': 18423.3 * PSI,
      'operating.boltStress': 16697.26 * PSI, 'seating.boltStress': 15670.59 * PSI,
      'operating.J': 0.593, 'seating.J': 0.674,
    },
  });
}

// 5. ASME PTB-3-2013 Example E4.16.1, reworked to VIII-1 in PTB-4-2013:
//    integral girth flange, values as quoted on Kezar Engineering's
//    validation page (kezareng.com/validation; the PTB documents are not
//    freely published). Only operating SH, J and L are quoted, and no bolting:
//    the quoted results carry no bolt spacing factor, so 60 bolts of 1 in are
//    entered to give Bsc = 1. The quoted Mo (206,634.6 in-lb) and L match only
//    with t = 1.4375 in not reduced by the 0.125 in allowance, so t is entered
//    as 1.5625 in. b0 = 0.2031 in (sketch 2), G = 29.5 in. y, the allowables
//    and the seating modulus do not enter these results.
{
  const c = 0.125, b0 = 0.2031;
  const g = { A: 32.875 * IN, B: 26.0 * IN, C: 31.25 * IN, t: (1.4375 + c) * IN, g0: 0.4375 * IN, g1: 0.8125 * IN, h: 2.125 * IN,
    boltCount: 60, boltDia: 1 * IN, boltRootArea: 0.551 * IN * IN, gasketId: (29.5 - 2 * b0) * IN, gasketOd: (29.5 + 2 * b0) * IN,
    faceId: (29.5 - 2 * b0) * IN, faceOd: (29.5 + 2 * b0) * IN };
  cases.push({
    id: 'PTB-4 E4.16.1, integral girth flange, 26 in bore',
    source: 'ASME PTB-3-2013 / PTB-4-2013 Example E4.16.1, as quoted on kezareng.com/validation',
    confidence: 'Medium: secondary quotation of three results; bolting not quoted (Bsc = 1)',
    tolerance: () => 0.5,
    input: { geometry: g, corrosion: c * IN, gasket: { m: 3.75, y: 1 }, design: { P: 135 * PSI, Fa: 0, Me: 0 },
      allowables: { Sfo: 1, Sfa: 1, Sb: 1, Sa: 1 }, modulus: { Eop: 26.0e6 * PSI, Eamb: 26.0e6 * PSI } },
    profile: customProfile('PTB-E4.16.1', { ...g, t: 1.4375 * IN, B: (26 + 2 * c) * IN, g0: (0.4375 - c) * IN, g1: (0.8125 - c) * IN }),
    published: { 'operating.SH': 17789.3 * PSI, 'operating.J': 0.8319, 'factors.L': 0.9362 },
  });
}

// 6. ORNL/Sub/2913-3 (Rodabaugh and Moore, 1976, osti.gov), Table 14: the
//    controlling VIII-1 flange stress of B16.5 Class 300 weld neck flanges at
//    rated pressure (720 psi), m 2.75, y 3,700 psi, gasket from the pipe OD
//    to the raised face, bolts at 25,000 psi. Read from OCR text; hub wall g0
//    taken as standard wall; controlling stress taken as (SH + SR)/2. Today's
//    B16.5 dimensions (the pinned rows) are used, not the 1976 ones.
for (const [id, pipeOd, published] of [
  ['WN-RF-NPS16-CL300', 406.4, 17800], ['WN-RF-NPS24-CL300', 609.6, 25200],
  ['WN-RF-NPS8-CL300', 219.075, 12000], ['WN-RF-NPS4-CL300', 114.3, 10800],
]) {
  const profile = flangeProfileFromPinnedRows(id, { bore: pipeOd - 2 * 0.375 * IN });
  const input = handCalcInputFromProfile(profile, workbookSourcedInputs({ threadSeries: 'TEMA' }), { P: 720 * PSI });
  Object.assign(input.geometry, { gasketId: pipeOd, gasketOd: profile.raisedFaceDia, faceId: pipeOd, faceOd: profile.raisedFaceDia });
  input.gasket = { m: 2.75, y: 3700 * PSI };
  input.allowables = { Sfo: 34950 * PSI, Sfa: 34950 * PSI, Sb: 25000 * PSI, Sa: 25000 * PSI };
  input.modulus = { Eop: 30e6 * PSI, Eamb: 30e6 * PSI };
  cases.push({
    id: `ORNL 1976 Table 14, ${id}`,
    source: 'ORNL/Sub/2913-3 (1976), Table 14, osti.gov',
    confidence: 'Low: OCR text, hub wall and stress definition assumed, 1976 dimensions not used',
    tolerance: () => 10,
    input, profile, published: { 'controlling.HR': published * PSI },
  });
}

let failures = 0;
const gate = (label, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`);
  if (!ok) failures += 1;
};
const pick = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);
const pct = (v, ref) => (100 * (v - ref)) / ref;
const sig = (v) => (Number.isFinite(v) ? v.toPrecision(5) : String(v));

const report = { status: null, cases: [] };
for (const kase of cases) {
  const hand = appendix2HandCalc(kase.input, APP2);
  const Bsc = hand.boltSpacing.Bsc;
  let fea = null;
  if (runFea) {
    try {
      const r = feaRingTwistRigidity(kase.profile, kase.input, APP2);
      fea = { operating: r.operating.J, seating: r.seating.J };
    } catch (error) { fea = { error: error.message }; }
  }
  console.log(`\n${kase.id}\n  ${kase.source}; ${kase.confidence}; Bsc ${Bsc.toFixed(3)}`);
  console.log('  quantity          published        hand    diff %     FEA J');
  const rows = [];
  for (const [key, published] of Object.entries(kase.published)) {
    let value;
    if (key === 'controlling.HR') {
      const hr = (s) => (s.SH + s.SR) / 2 / Bsc;
      value = Math.max(hr(hand.operating), hr(hand.seating));
    } else {
      value = pick(hand, key);
      if (!kase.publishedIncludesBsc && /^(moments|operating|seating)\./.test(key) && !key.endsWith('.J')) value /= Bsc;
    }
    const feaJ = key.endsWith('.J') && fea && !fea.error ? fea[key.split('.')[0]] : null;
    const diff = pct(value, published);
    const tol = kase.tolerance(key);
    const row = { quantity: key, published, hand: value, diffPercent: diff, tolerancePercent: tol, feaJ };
    rows.push(row);
    console.log(`  ${key.padEnd(16)} ${sig(published).padStart(10)}  ${sig(value).padStart(10)}  ${(diff >= 0 ? '+' : '') + diff.toFixed(2)}`.padEnd(54)
      + (feaJ === null ? '' : `${sig(feaJ)} (${pct(feaJ, published) >= 0 ? '+' : ''}${pct(feaJ, published).toFixed(1)}%)`));
    if (!(Math.abs(diff) <= tol)) gate(`${kase.id}: ${key} within ${tol}%`, false, `${diff.toFixed(2)}%`);
  }
  const worst = rows.reduce((a, r) => (Math.abs(r.diffPercent) > Math.abs(a.diffPercent) ? r : a));
  gate(`${kase.id}: every published quantity within tolerance`, rows.every((r) => Math.abs(r.diffPercent) <= r.tolerancePercent),
    `largest ${worst.quantity} ${worst.diffPercent.toFixed(2)}%`);
  if (runFea) {
    gate(`${kase.id}: FEA ring twist model solves`, fea && !fea.error && Number.isFinite(fea.operating) && Number.isFinite(fea.seating),
      fea?.error ?? `FEA J operating ${fea.operating.toFixed(3)}, seating ${fea.seating.toFixed(3)}`);
  }
  report.cases.push({ id: kase.id, source: kase.source, confidence: kase.confidence, Bsc, fea, rows });
}

// The PV Elite thickness: with the 34 mm the paper lists, SR is about 9% low.
{
  const hand = appendix2HandCalc(pvElite(34).input, APP2);
  const sr = hand.operating.SR / hand.boltSpacing.Bsc;
  console.log(`\nPV Elite example with t = 34 mm as listed: operating SR ${sr.toFixed(2)} MPa against 55.36 printed (${pct(sr, 55.36).toFixed(1)}%)`);
  report.pvEliteListedThickness = { t: 34, operatingSR: sr, diffPercent: pct(sr, 55.36) };
}

report.status = failures === 0 ? 'PASS' : 'FAIL';
if (jsonPath) writeFileSync(jsonPath, `${JSON.stringify(report, null, 1)}\n`);
console.log(`\n${report.status}  flange Appendix 2 published benchmark (${failures} failure${failures === 1 ? '' : 's'})`);
process.exit(failures === 0 ? 0 : 1);
