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
 * tolerance (in the case table, scripts/lib/flange-appendix2-published-cases.mjs),
 * and every FEA ring twist model solves.
 * The FEA ring twist is printed, not gated: no published FEA rotation was
 * found for these flanges, so the FEA cannot be validated here.
 *
 * Results and explanations: docs/Flange_Appendix2_Published_Benchmark.md.
 * Pass --no-fea to skip the FEA, --json <path> to write the results.
 */
import { writeFileSync } from 'node:fs';
import { appendix2HandCalc, feaRingTwistRigidity } from '../src/core/flange-axisymmetric/index.js';
import { APP2, compareCase, pctDiff as pct, publishedCases, pvElite2008Input } from './lib/flange-appendix2-published-cases.mjs';

const args = process.argv.slice(2);
const argValue = (name) => { const k = args.indexOf(name); return k >= 0 ? args[k + 1] : undefined; };
const runFea = !args.includes('--no-fea');
const jsonPath = argValue('--json');

// The cases and their published values: scripts/lib/flange-appendix2-published-cases.mjs
const cases = publishedCases();

let failures = 0;
const gate = (label, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`);
  if (!ok) failures += 1;
};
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
  for (const cmp of compareCase(kase, hand)) {
    const { quantity: key, published, hand: value, diffPercent: diff, tolerancePercent: tol } = cmp;
    const feaJ = key.endsWith('.J') && fea && !fea.error ? fea[key.split('.')[0]] : null;
    const row = { quantity: key, published, hand: value, diffPercent: diff, tolerancePercent: tol, feaJ };
    rows.push(row);
    console.log(`  ${key.padEnd(16)} ${sig(published).padStart(10)}  ${sig(value).padStart(10)}  ${(diff >= 0 ? '+' : '') + diff.toFixed(2)}`.padEnd(54)
      + (feaJ === null ? '' : `${sig(feaJ)} (${pct(feaJ, published) >= 0 ? '+' : ''}${pct(feaJ, published).toFixed(1)}%)`));
    if (!cmp.pass) gate(`${kase.id}: ${key} within ${tol}%`, false, `${diff.toFixed(2)}%`);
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
  const hand = appendix2HandCalc(pvElite2008Input(34).input, APP2);
  const sr = hand.operating.SR / hand.boltSpacing.Bsc;
  console.log(`\nPV Elite example with t = 34 mm as listed: operating SR ${sr.toFixed(2)} MPa against 55.36 printed (${pct(sr, 55.36).toFixed(1)}%)`);
  report.pvEliteListedThickness = { t: 34, operatingSR: sr, diffPercent: pct(sr, 55.36) };
}

report.status = failures === 0 ? 'PASS' : 'FAIL';
if (jsonPath) writeFileSync(jsonPath, `${JSON.stringify(report, null, 1)}\n`);
console.log(`\n${report.status}  flange Appendix 2 published benchmark (${failures} failure${failures === 1 ? '' : 's'})`);
process.exit(failures === 0 ? 0 : 1);
