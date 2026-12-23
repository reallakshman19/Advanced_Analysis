#!/usr/bin/env node
/**
 * Writes the flange Appendix 2 validation record: for every published case in
 * scripts/lib/flange-appendix2-published-cases.mjs (the same table the
 * published benchmark gates on), one Markdown page with
 *   1. the source,
 *   2. the inputs as the source prints them beside the values the hand
 *      calculation was given,
 *   3. the results as the source prints them beside the hand calculation's,
 *      with the difference, the case tolerance and PASS or FAIL,
 *   4. the equations as the app computes them, with this case's value of each
 *      and the code basis to confirm against a controlled edition,
 *   5. the assumptions made to reproduce the source,
 * plus an index page and a JSON copy, in docs/validation/flange-appendix2/.
 *
 * Hand calculation only: the FEA ring twist is printed by the benchmark, not
 * recorded here, because no published FEA rotation exists for these cases.
 *
 * The pages carry no date or commit, only the sha256 of the solver and case
 * files, so the same code always writes the same pages.
 *
 *   node scripts/flange-validation-record.mjs           write the record
 *   node scripts/flange-validation-record.mjs --check   fail if the committed
 *                                                       record differs
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appendix2HandCalc, APPENDIX_2_HAND_CALC_STATUS } from '../src/core/flange-axisymmetric/index.js';
import { APP2, UNIT_TO_SI, compareCase, publishedCases } from './lib/flange-appendix2-published-cases.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'docs', 'validation', 'flange-appendix2');
const HASHED = ['src/core/flange-axisymmetric/appendix2-hand-calc.js', 'scripts/lib/flange-appendix2-published-cases.mjs', 'scripts/flange-validation-record.mjs'];
const checkMode = process.argv.includes('--check');

const normalize = (text) => text.replace(/\r\n/g, '\n');
const sha256 = (file) => createHash('sha256').update(normalize(readFileSync(join(ROOT, file), 'utf8'))).digest('hex');
const pick = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);

// Numbers: six significant figures, no exponent, trailing zeros dropped.
function fmt(v) {
  if (v === null || v === undefined) return '';
  if (typeof v !== 'number') return String(v);
  if (!Number.isFinite(v)) return String(v);
  if (v === 0) return '0';
  const digits = Math.floor(Math.log10(Math.abs(v))) + 1;
  const s = digits >= 6 ? v.toFixed(0) : v.toFixed(Math.min(12, 6 - digits));
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
}
const signed = (v) => (Math.abs(v) < 0.005 ? '0.00' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}`);
const UNIT_LABEL = { '': '-', in2: 'in²', mm2: 'mm²', mm3: 'mm³', mm4: 'mm⁴', 'in-lb': 'in·lb', 'ft-lb': 'ft·lb', 'kgf-m': 'kgf·m', 'N mm': 'N·mm', 'N m': 'N·m' };
const unitLabel = (u) => UNIT_LABEL[u] ?? u;
const cell = (s) => String(s).replace(/\|/g, '\\|');

// Inputs: symbol, description, where the hand calculation holds it, SI unit.
const INPUT_ROWS = [
  ['A', 'Flange outside diameter', (i) => i.geometry.A, 'mm'],
  ['B', 'Flange inside diameter (bore)', (i) => i.geometry.B, 'mm'],
  ['C', 'Bolt circle diameter', (i) => i.geometry.C, 'mm'],
  ['t', 'Flange (ring) thickness', (i) => i.geometry.t, 'mm'],
  ['g0', 'Hub thickness at small end', (i) => i.geometry.g0, 'mm'],
  ['g1', 'Hub thickness at back of flange', (i) => i.geometry.g1, 'mm'],
  ['h', 'Hub length', (i) => i.geometry.h, 'mm'],
  ['corrosion', 'Corrosion allowance taken by the hand calculation', (i) => i.corrosion ?? 0, 'mm'],
  ['boltCount', 'Number of bolts n', (i) => i.geometry.boltCount, ''],
  ['boltDia', 'Bolt nominal diameter a', (i) => i.geometry.boltDia, 'mm'],
  ['Ab', 'Total bolt root area Ab', (i) => i.geometry.boltCount * i.geometry.boltRootArea, 'mm2'],
  ['gasketId', 'Gasket inside diameter', (i) => i.geometry.gasketId, 'mm'],
  ['gasketOd', 'Gasket outside diameter', (i) => i.geometry.gasketOd, 'mm'],
  ['faceId', 'Facing inside diameter', (i) => i.geometry.faceId, 'mm'],
  ['faceOd', 'Facing outside diameter', (i) => i.geometry.faceOd, 'mm'],
  ['b0', 'Basic gasket seating width b0 (computed)', (i, h) => h.gasket.b0, 'mm'],
  ['G', 'Gasket load reaction diameter G (computed)', (i, h) => h.gasket.G, 'mm'],
  ['m', 'Gasket factor m', (i) => i.gasket.m, ''],
  ['y', 'Gasket seating stress y', (i) => i.gasket.y, 'MPa'],
  ['P', 'Design pressure', (i) => i.design.P, 'MPa'],
  ['Fa', 'External axial force', (i) => i.design.Fa ?? 0, 'N'],
  ['Me', 'External moment', (i) => i.design.Me ?? 0, 'N m'],
  ['Sfo', 'Flange allowable stress, design', (i) => i.allowables.Sfo, 'MPa'],
  ['Sfa', 'Flange allowable stress, seating', (i) => i.allowables.Sfa, 'MPa'],
  ['Sb', 'Bolt allowable stress, design', (i) => i.allowables.Sb, 'MPa'],
  ['Sa', 'Bolt allowable stress, seating', (i) => i.allowables.Sa, 'MPa'],
  ['Eop', 'Flange modulus, design', (i) => i.modulus.Eop, 'MPa'],
  ['Eamb', 'Flange modulus, seating', (i) => i.modulus.Eamb, 'MPa'],
];

const QUANTITY = {
  'gasket.b': 'b, effective gasket seating width', 'gasket.G': 'G, gasket load reaction diameter',
  'loads.H': 'H, hydrostatic end force', 'loads.Hp': 'Hp, joint contact compression load', 'loads.HD': 'HD, end force on the bore area',
  'loads.HT': 'HT, H less HD', 'loads.HG': 'HG, gasket load', 'loads.Wo': 'Wm1, bolt load, design', 'loads.Wg': 'Wm2, bolt load, seating',
  'loads.Am': 'Am, required bolt area', 'loads.Ab': 'Ab, actual bolt root area', 'loads.W': 'W, seating design bolt load',
  'arms.hD': 'hD, moment arm of HD', 'arms.hT': 'hT, moment arm of HT', 'arms.hG': 'hG, moment arm of HG',
  'boltSpacing.Bsc': 'Bsc, bolt spacing factor',
  'moments.MD': 'MD', 'moments.MT': 'MT', 'moments.MG': 'MG', 'moments.Mop': 'Mo, moment, design', 'moments.Matm': 'Mo, moment, seating',
  'factors.K': 'K = A/B', 'factors.T': 'T', 'factors.U': 'U', 'factors.Y': 'Y', 'factors.Z': 'Z',
  'factors.F': 'F', 'factors.V': 'V', 'factors.f': 'f, hub stress correction factor', 'factors.L': 'L',
  'operating.SH': 'SH, hub longitudinal stress, design', 'operating.SR': 'SR, radial stress, design', 'operating.ST': 'ST, tangential stress, design', 'operating.SA': 'SA, average stress, design',
  'seating.SH': 'SH, hub longitudinal stress, seating', 'seating.SR': 'SR, radial stress, seating', 'seating.ST': 'ST, tangential stress, seating', 'seating.SA': 'SA, average stress, seating',
  'operating.boltStress': 'Bolt stress, design', 'seating.boltStress': 'Bolt stress, seating',
  'operating.J': 'J, rigidity index, design', 'seating.J': 'J, rigidity index, seating',
  'controlling.HR': 'Controlling stress (SH + SR)/2, larger of design and seating',
};

// The equations as the app computes them (src/core/flange-axisymmetric/appendix2-hand-calc.js).
// B, g0, g1 and t are the corroded values B + 2c, g0 - c, g1 - c and t - c.
// Every basis is the clause to confirm the equation against in a controlled
// edition; the equations were transcribed from the owner's workbook.
const VIII1 = 'ASME VIII-1 Mandatory Appendix 2';
const VIII2 = 'ASME VIII-2 4.16';
const EQUATIONS = [
  ['Gasket', [
    ['N', '(min(gasket OD, facing OD) − max(gasket ID, facing ID)) / 2', 'gasket.N', 'mm', `${VIII1}, Table 2-5.2 (width N)`],
    ['b0', 'N / 2 (flat ring gasket on a raised face)', 'gasket.b0', 'mm', `${VIII1}, Table 2-5.2, facing sketch 1a`],
    ['b', 'b0 when b0 ≤ narrowGasketLimit; else 0.5·√(b0/25.4)·25.4 (INCH_FORM, the inch rule 0.5√b0) or 2.5√b0 (SI_2_5)', 'gasket.b', 'mm', `${VIII1}, 2-5(c)(1) and Table 2-5.2`],
    ['G', 'mean contact diameter when b0 ≤ narrowGasketLimit; else contact OD − 2b', 'gasket.G', 'mm', `${VIII1}, 2-3 (definition of G)`],
  ]],
  ['Bolt loads', [
    ['H', '(π/4)·G²·P', 'loads.H', 'N', `${VIII1}, 2-3 and 2-5(c)`],
    ['Hp', '2b·π·G·m·P', 'loads.Hp', 'N', `${VIII1}, 2-3 and 2-5(c)`],
    ['HD', '(π/4)·B²·P', 'loads.HD', 'N', `${VIII1}, 2-3`],
    ['HT', 'H − HD', 'loads.HT', 'N', `${VIII1}, 2-3`],
    ['Wm1', 'H + Hp', 'loads.Wo', 'N', `${VIII1}, 2-5(c)(1)`],
    ['HG', 'Wm1 − H', 'loads.HG', 'N', `${VIII1}, 2-3`],
    ['Wm2', 'π·b·G·y', 'loads.Wg', 'N', `${VIII1}, 2-5(c)(2)`],
    ['Am', 'max((Wm1 + Fa + 4000·|Me|/G) / Sb, Wm2 / Sa)  (the Fa, Me terms are the workbook\'s, with the size of Me)', 'loads.Am', 'mm2', `${VIII1}, 2-5(d); external loads: ${VIII2}`],
    ['Ab', 'n × root area per bolt', 'loads.Ab', 'mm2', `${VIII1}, 2-3`],
    ['W', '(Am + Ab)·Sa / 2', 'loads.W', 'N', `${VIII1}, 2-5(e)`],
  ]],
  ['Bolt spacing', [
    ['Bs', 'C·sin(π/n)', 'boltSpacing.Bs', 'mm', `${VIII2} (bolt spacing)`],
    ['Bs,max', '2a + 6t / (m + 0.5)', 'boltSpacing.BsMax', 'mm', `${VIII2} (maximum bolt spacing)`],
    ['Bsc', 'max(√(Bs / (2a + t)), 1); multiplies MD, MT, MG and seating Mo, divides J', 'boltSpacing.Bsc', '', `${VIII2} (bolt spacing correction factor); Appendix 2 has none`],
  ]],
  ['Moment arms', [
    ['R', '(C − B)/2 − g1', 'corroded.R', 'mm', `${VIII1}, 2-3`],
    ['hD', 'R + g1/2', 'arms.hD', 'mm', `${VIII1}, Table 2-6 (integral flanges)`],
    ['hT', '(R + g1 + hG)/2', 'arms.hT', 'mm', `${VIII1}, Table 2-6 (integral flanges)`],
    ['hG', '(C − G)/2', 'arms.hG', 'mm', `${VIII1}, Table 2-6`],
  ]],
  ['Moments', [
    ['MD', 'HD·hD·Bsc', 'moments.MD', 'N mm', `${VIII1}, 2-6`],
    ['MT', 'HT·hT·Bsc', 'moments.MT', 'N mm', `${VIII1}, 2-6`],
    ['MG', 'HG·hG·Bsc', 'moments.MG', 'N mm', `${VIII1}, 2-6`],
    ['Moe', '4000·|Me|·(I / (0.3846·Ip + I))·(hD / (C − 2hD)) + Fa·hD', 'moments.Moe', 'N mm', `${VIII2} (external moment term)`],
    ['Mo, design', 'MD + MT + MG + Moe', 'moments.Mop', 'N mm', `${VIII1}, 2-6`],
    ['Mo, seating', 'W·hG·Bsc', 'moments.Matm', 'N mm', `${VIII1}, 2-6`],
  ]],
  ['Shape factors', [
    ['K', 'A / B', 'factors.K', '', `${VIII1}, Fig. 2-7.1`],
    ['T', '(K²(1 + 8.55246·log10 K) − 1) / ((1.0472 + 1.9448K²)(K − 1))', 'factors.T', '', `${VIII1}, Fig. 2-7.1 (equation form)`],
    ['U', '(K²(1 + 8.55246·log10 K) − 1) / (1.36136(K² − 1)(K − 1))', 'factors.U', '', `${VIII1}, Fig. 2-7.1 (equation form)`],
    ['Y', '(0.66845 + 5.7169·K²·log10 K / (K² − 1)) / (K − 1)', 'factors.Y', '', `${VIII1}, Fig. 2-7.1 (equation form)`],
    ['Z', '(K² + 1) / (K² − 1)', 'factors.Z', '', `${VIII1}, Fig. 2-7.1 (equation form)`],
    ['h0', '√(B·g0)', 'factors.h0', 'mm', `${VIII1}, 2-3`],
    ['XG', 'g1 / g0', 'factors.XG', '', `${VIII2} (flange factors in equation form)`],
    ['XH', 'min(h / h0, 2)  (the cap at 2 is the workbook\'s)', 'factors.XH', '', `${VIII2} (flange factors in equation form)`],
    ['F', 'VIII-2 curve fit in ln XG, ln XH (integralHubFactors)', 'factors.F', '', `${VIII2}; ${VIII1}, Fig. 2-7.2`],
    ['V', 'VIII-2 curve fit, V1 for XH ≤ 0.5 else V2', 'factors.V', '', `${VIII2}; ${VIII1}, Fig. 2-7.3`],
    ['f', 'max(VIII-2 curve fit, 1)', 'factors.f', '', `${VIII2}; ${VIII1}, Fig. 2-7.6`],
    ['e', 'F / h0', 'factors.e', '1/mm', `${VIII1}, 2-3`],
    ['d', 'U·g0²·h0 / V', 'factors.d', 'mm3', `${VIII1}, 2-3`],
    ['L', '(t·e + 1)/T + t³/d', 'factors.L', '', `${VIII1}, 2-3`],
  ]],
  ['Stresses (M = Mo, design or seating)', [
    ['SH', 'f·M / (L·g1²·B)', 'operating.SH', 'MPa', `${VIII1}, 2-7`],
    ['SR', '((4/3)·t·e + 1)·M / (L·t²·B)', 'operating.SR', 'MPa', `${VIII1}, 2-7 (prints 1.33)`],
    ['ST', 'Y·M / (t²·B) − Z·SR', 'operating.ST', 'MPa', `${VIII1}, 2-7`],
    ['SA', '(SH + max(SR, ST)) / 2', 'operating.SA', 'MPa', `${VIII1}, 2-8`],
    ['Bolt stress', 'Wm1 / Ab (design), Wm2 / Ab (seating)', 'operating.boltStress', 'MPa', 'workbook check, compared with Sb and Sa'],
  ]],
  ['Rigidity', [
    ['I', '0.0874·L·g0²·h0·B / V', 'inertia.I', 'mm4', `${VIII2} (flange moment of inertia)`],
    ['Ip', 'polar moment of the ring and hub rectangles (Kab + Kcd)', 'inertia.Ip', 'mm4', `${VIII2} (flange moment of inertia)`],
    ['J', '52.14·V·M / (Bsc·L·E·g0²·KR·h0), KR = 0.3', 'operating.J', '', `${VIII1}, 2-14`],
  ]],
  ['Acceptance', [
    ['SH', '≤ 1.5·Sf', null, '', `${VIII1}, 2-8`],
    ['SR, ST, SA', '≤ Sf', null, '', `${VIII1}, 2-8`],
    ['Bolt stress', '≤ Sb (design), ≤ Sa (seating)', null, '', 'workbook check'],
    ['J', '≤ 1', null, '', `${VIII1}, 2-14`],
  ]],
];

const COMMON_ASSUMPTIONS = [
  'The hand calculation takes the corrosion allowance off t, g0 and g1 and adds it to B. A source that does not corrode t is entered with t plus the allowance; the case notes say where.',
  'Appendix 2 has no bolt spacing factor; the hand calculation applies the VIII-2 factor Bsc. Moments and stresses are compared after dividing by Bsc, except where the source printed them with Bsc applied. J is the same either way.',
  'The benchmark runs with effectiveWidth INCH_FORM (b = 0.5√b0 in inches), the form these sources use; the app default is SI_2_5.',
  'The equations were transcribed from the owner\'s flange workbook (status '
    + `${APPENDIX_2_HAND_CALC_STATUS}). Matching a published case shows the app reproduces that software; it does not confirm the equations against a controlled ASME edition.`,
];

function inputRows(kase, hand) {
  return INPUT_ROWS.map(([key, label, get, siUnit]) => {
    const app = get(kase.input, hand);
    const src = kase.sourceInputs?.[key];
    if (!src) return { key, label, source: null, sourceUnit: null, appInSourceUnit: null, app, appUnit: siUnit, match: 'not printed by the source' };
    const appInSourceUnit = app / UNIT_TO_SI[src.unit];
    const same = Math.abs(app - src.si) <= 1e-6 * Math.max(Math.abs(src.si), 1e-9);
    return { key, label, source: src.value, sourceUnit: src.unit, appInSourceUnit, app, appUnit: siUnit, match: same ? 'same' : 'differs, see assumptions' };
  });
}

function equationValues(hand) {
  return EQUATIONS.map(([group, rows]) => ({
    group,
    rows: rows.map(([symbol, expression, path, unit, basis]) => {
      const value = path ? pick(hand, path) : null;
      const seating = path && /^operating\./.test(path) ? pick(hand, path.replace('operating.', 'seating.')) : null;
      return { symbol, expression, path, unit, basis, value, seatingValue: seating };
    }),
  }));
}

function buildCase(kase) {
  const hand = appendix2HandCalc(kase.input, APP2);
  const results = compareCase(kase, hand).map((r) => {
    const factor = UNIT_TO_SI[r.publishedSource.unit];
    return { ...r, unit: r.publishedSource.unit, source: r.publishedSource.value, appInSourceUnit: r.hand / factor };
  });
  const worst = results.reduce((a, r) => (Math.abs(r.diffPercent) > Math.abs(a.diffPercent) ? r : a));
  return {
    key: kase.key, id: kase.id, source: kase.source, sourceDetail: kase.sourceDetail, confidence: kase.confidence,
    publishedIncludesBsc: Boolean(kase.publishedIncludesBsc), notes: kase.notes ?? [],
    status: results.every((r) => r.pass) ? 'PASS' : 'FAIL',
    worst: { quantity: worst.quantity, diffPercent: worst.diffPercent },
    inputs: inputRows(kase, hand), results, equations: equationValues(hand),
  };
}

function casePage(rec, hashes) {
  const L = [];
  L.push(`# ${rec.id}`, '');
  L.push(`Result: **${rec.status}**, ${rec.results.length} quantities, largest difference ${rec.worst.quantity} ${signed(rec.worst.diffPercent)}%.`, '');
  L.push('Written by `scripts/flange-validation-record.mjs` from the case table the published benchmark gates on. Do not edit by hand; run `npm run check:flange-validation-record` to confirm it matches the solver.', '');
  L.push('## 1. Source', '');
  L.push(`- **Source:** ${rec.source}`);
  L.push(`- **Detail:** ${rec.sourceDetail}`);
  L.push(`- **Confidence:** ${rec.confidence}`);
  L.push(`- **Moments and stresses compared:** ${rec.publishedIncludesBsc ? 'as printed (the source applies Bsc)' : 'hand values divided by Bsc (the source has none)'}`);
  L.push('- The source document is not stored in the repository.', '');
  L.push('## 2. Inputs', '');
  L.push('| Input | Description | Source | Unit | App, source unit | App (mm, N, MPa) | Match |');
  L.push('|---|---|---:|---|---:|---:|---|');
  for (const r of rec.inputs) {
    L.push(`| ${r.key} | ${cell(r.label)} | ${fmt(r.source)} | ${r.sourceUnit === null ? '' : unitLabel(r.sourceUnit)} | ${fmt(r.appInSourceUnit)} | ${[fmt(r.app), r.appUnit ? unitLabel(r.appUnit) : ''].filter(Boolean).join(' ')} | ${r.match} |`);
  }
  L.push('');
  L.push('## 3. Results', '');
  L.push('| Quantity | Source | App | Unit | Difference % | Tolerance % | Result |');
  L.push('|---|---:|---:|---|---:|---:|---|');
  for (const r of rec.results) {
    L.push(`| ${cell(QUANTITY[r.quantity] ?? r.quantity)} | ${fmt(r.source)} | ${fmt(r.appInSourceUnit)} | ${unitLabel(r.unit)} | ${signed(r.diffPercent)} | ${r.tolerancePercent} | ${r.pass ? 'PASS' : 'FAIL'} |`);
  }
  L.push('');
  L.push('## 4. Equations and basis', '');
  L.push('As computed by `src/core/flange-axisymmetric/appendix2-hand-calc.js`, with this case\'s values. B, g0, g1 and t are the corroded values (B + 2c, g0 − c, g1 − c, t − c). The basis column is the clause to confirm each equation against in a controlled edition: the equations were transcribed from the owner\'s workbook and have not been checked against one.', '');
  for (const group of rec.equations) {
    L.push(`### ${group.group}`, '');
    L.push('| Symbol | As computed | Value | Unit | Basis (to confirm) |');
    L.push('|---|---|---:|---|---|');
    for (const e of group.rows) {
      const value = e.seatingValue === null ? fmt(e.value) : `${fmt(e.value)} design, ${fmt(e.seatingValue)} seating`;
      L.push(`| ${cell(e.symbol)} | ${cell(e.expression)} | ${value} | ${e.path ? unitLabel(e.unit) : ''} | ${cell(e.basis)} |`);
    }
    L.push('');
  }
  L.push('## 5. Assumptions', '');
  L.push('For this case:', '');
  for (const n of rec.notes) L.push(`- ${n}`);
  L.push('', 'For every case:', '');
  for (const n of COMMON_ASSUMPTIONS) L.push(`- ${n}`);
  L.push('', '## Versions', '');
  for (const [file, hash] of Object.entries(hashes)) L.push(`- \`${file}\` sha256 \`${hash}\``);
  L.push('');
  return L.join('\n');
}

function indexPage(records, hashes) {
  const L = [];
  L.push('# Flange Appendix 2 validation record', '');
  L.push('The app\'s Appendix 2 hand calculation set beside published worked examples: for each case, the inputs as the source prints them beside the values the app was given, the results side by side, the equations as the app computes them with the code basis to confirm, and the assumptions made to reproduce the source.', '');
  L.push('Written by `scripts/flange-validation-record.mjs` from the same case table that `npm run check:flange-appendix2-benchmark` gates on (`scripts/lib/flange-appendix2-published-cases.mjs`). `npm run check:flange-validation-record` rebuilds it and fails if these pages no longer match the solver. Background and findings: `docs/Flange_Appendix2_Published_Benchmark.md`.', '');
  L.push(`Overall: **${records.every((r) => r.status === 'PASS') ? 'PASS' : 'FAIL'}**, ${records.filter((r) => r.status === 'PASS').length} of ${records.length} cases.`, '');
  L.push('| Case | Source | Confidence | Quantities | Largest difference | Result |');
  L.push('|---|---|---|---:|---|---|');
  for (const r of records) {
    L.push(`| [${cell(r.id)}](${r.key}.md) | ${cell(r.source)} | ${cell(r.confidence)} | ${r.results.length} | ${r.worst.quantity} ${signed(r.worst.diffPercent)}% | ${r.status} |`);
  }
  L.push('', '## What this record shows and does not show', '');
  L.push('- It shows that the app reproduces the printed numbers of the software and documents listed, within each case\'s tolerance.');
  L.push('- It does not verify the equations against a controlled ASME edition. Each equation\'s basis is listed to be confirmed against one.');
  L.push('- No published case has an external axial force or moment, so the Fa and Me terms (Am and Moe) are not covered.');
  L.push('- Hand calculation only. The FEA ring twist is printed by the benchmark for information; no published FEA rotation exists for these cases.');
  L.push('- The source documents are not stored in the repository; each page gives the address it was read from.');
  L.push('', '## Common assumptions', '');
  for (const n of COMMON_ASSUMPTIONS) L.push(`- ${n}`);
  L.push('', '## Versions', '');
  for (const [file, hash] of Object.entries(hashes)) L.push(`- \`${file}\` sha256 \`${hash}\``);
  L.push('');
  return L.join('\n');
}

const hashes = Object.fromEntries(HASHED.map((f) => [f, sha256(f)]));
const records = publishedCases().map(buildCase);
const files = new Map();
files.set('index.md', indexPage(records, hashes));
for (const rec of records) files.set(`${rec.key}.md`, casePage(rec, hashes));
const roundJson = (k, v) => (typeof v === 'number' && Number.isFinite(v) && !Number.isInteger(v) ? Number(v.toPrecision(10)) : v);
const jsonEquations = EQUATIONS.map(([group, rows]) => ({ group, rows: rows.map(([symbol, expression, path, unit, basis]) => ({ symbol, expression, path, unit, basis })) }));
const jsonCases = records.map(({ equations, results, ...rec }) => ({
  ...rec,
  results: results.map(({ publishedSource, ...r }) => r),
  equationValues: Object.fromEntries(equations.flatMap((g) => g.rows.filter((e) => e.path).map((e) => [e.path, e.seatingValue === null ? e.value : { operating: e.value, seating: e.seatingValue }]))),
}));
files.set('record.json', `${JSON.stringify({ schema: 'flange-appendix2-validation-record/v1', solverStatus: APPENDIX_2_HAND_CALC_STATUS, options: APP2, hashes, equations: jsonEquations, cases: jsonCases }, roundJson, 1)}\n`);

const rel = relative(ROOT, OUT);
if (checkMode) {
  let problems = 0;
  for (const [name, text] of files) {
    const path = join(OUT, name);
    if (!existsSync(path)) { console.log(`FAIL  ${rel}/${name} is missing`); problems += 1; continue; }
    if (normalize(readFileSync(path, 'utf8')) !== text) { console.log(`FAIL  ${rel}/${name} differs from what the solver gives now`); problems += 1; }
  }
  if (existsSync(OUT)) {
    for (const name of readdirSync(OUT)) if (!files.has(name)) { console.log(`FAIL  ${rel}/${name} is not written by the record script`); problems += 1; }
  }
  const failedCases = records.filter((r) => r.status !== 'PASS');
  for (const r of failedCases) console.log(`FAIL  ${r.id}: ${r.worst.quantity} ${signed(r.worst.diffPercent)}% outside tolerance`);
  problems += failedCases.length;
  console.log(problems === 0
    ? `PASS  flange validation record matches the solver (${records.length} cases, ${files.size} files)`
    : `FAIL  flange validation record (${problems} problem${problems === 1 ? '' : 's'}); run node scripts/flange-validation-record.mjs to rebuild it`);
  process.exit(problems === 0 ? 0 : 1);
}
mkdirSync(OUT, { recursive: true });
for (const [name, text] of files) writeFileSync(join(OUT, name), text);
console.log(`Wrote ${files.size} files to ${rel} (${records.filter((r) => r.status === 'PASS').length} of ${records.length} cases PASS)`);
