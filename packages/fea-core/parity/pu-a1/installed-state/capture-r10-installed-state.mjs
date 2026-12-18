#!/usr/bin/env node
/**
 * Captures PU-A1 R10's installed-state transfer for the fea-core parity tests.
 *
 *   node parity/pu-a1/installed-state/capture-r10-installed-state.mjs <3D_Converters checkout> [--check]
 *
 * Reads converters/engineering-calculations/supports/pu-a1-r10.html from the
 * given checkout and refuses it unless its git blob id is the pinned one
 * (3D_Converters main 7673b3e). For a rigid and a flexible M1 member it runs
 * R10's PL tab (PLCoupled.run, coupled target-force tightening) to get the
 * installed-state receipt, hands it to the RG tab exactly as R10's
 * applyPreloadScenario does, and runs R10's RGSolver.run: once with the case
 * unchanged (the receipt is replayed) and once with the carrier wall changed
 * (the receipt is refused). The cases are those of 3D_Converters
 * agents/pu-a1-b5b-preload-falsifiers.mjs. Writes r10-installed-state-oracle.json
 * (the RG cases with their receipts, and R10's results); with --check it
 * compares instead of writing and exits 1 on any difference.
 *
 * Nothing from fea-core is used, so the oracle is independent of the code it
 * checks. 3D_Converters is not part of this repository, so CI does not run
 * this script; the stored oracle is what the tests read.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const SOURCE = Object.freeze({
  repository: 'reallakshman19/3D_Converters',
  commit: '7673b3eca8fde72977bb3df6eee4955e3723065b',
  path: 'converters/engineering-calculations/supports/pu-a1-r10.html',
  gitBlob: 'da8cd6dc5328c3ff5ebfa07411bbb464e243fedf',
});
const OUT = join(here, 'r10-installed-state-oracle.json');

const args = process.argv.slice(2);
const check = args.includes('--check');
const root = args.find((a) => !a.startsWith('--'));
if (!root) {
  console.error('usage: capture-r10-installed-state.mjs <3D_Converters checkout> [--check]');
  process.exit(2);
}
const bytes = readFileSync(resolve(root, SOURCE.path));
const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
if (blob !== SOURCE.gitBlob) {
  console.error(`pu-a1-r10.html is blob ${blob}; the oracle is pinned to ${SOURCE.gitBlob}.`);
  process.exit(1);
}
const html = bytes.toString('utf8');
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
const src = (id) => scripts.find((s) => s[1].includes(`id="${id}"`))[2];
const clone = (v) => JSON.parse(JSON.stringify(v));
const A = new Function('self', `${src('worker-source')};return {DATA}`)({});
const P = new Function('self', 'structuredClone', `${src('pl-worker-source')}\n${src('pl-math-source')}\n${src('pl-coupled-source')};return {PLCoupled}`)({}, clone);
const R = new Function('self', 'structuredClone', `${src('rg-worker-source')};return {RGSolver}`)({}, clone);
const SEED = "const seed=()=>({schemaVersion:'PL-R01'";
const seedLine = scripts.find((s) => s[2].includes(SEED))[2].split('\n').find((l) => l.includes(SEED));
const base = new Function(`${seedLine};return seed()`)();
const x = A.DATA.initial;

// The RG case of agents/pu-a1-b5b-preload-falsifiers.mjs (cfg(5, 0, 'Both restrained')).
function rgCase(model) {
  return {
    geometry: { ...x, section: 'L80x80x8', sectionData: A.DATA.sections.find((s) => s[0] === 'L80x80x8'), fit_mode: 'Fitted', memberModel: model, physical_bolts: 1, nbolt: 1, carrierWall: 5, carrierWidth: 40, carrierHarmonics: 32, carrierPi: 0, carrierPo: 0, carrierPressureEnds: 'Closed ends', carrierTemperature: 80, carrierSpanLeft: 1000, carrierSpanRight: 1500, carrierBendingBC: 'Simply supported', carrierTorsionBC: 'Both restrained', carrierBaseN: 500, carrierBaseMx: 30000, carrierBaseMy: -10000, carrierBaseT: 2000 },
    materials: { E: 200000, memberE: 210000, memberSm: 141, nu: 0.3, Sy: 248.211263, Sm: 148.9267578, density: 7850, memberDensity: 7850, eff_ext: x.eff_ext, eff_int: x.eff_int, tau_ext: x.tau_ext, tau_int: x.tau_int, washerSm: 141, carrierE: 200000, carrierNu: 0.3, carrierSm: 120 },
    preload: { method: 'force', force_kN: 2, left_N: null, right_N: null, schedule: 'simultaneous', installFriction: 'frictionless' },
    loads: { payload: 0.05, positions: [350, 500, 750], weights: [100, 0, 0], gravity: 9.80665, memberGravityFraction: 1, plateGravityFraction: 1, loadY: -x.carrier_od / 2, vertical_kN: 0, torque_kNm: 0, mode: 'payload', direction: 'positive', reverse: 'no' },
    contact: { muUpper: 0.6, muLower: 0.6, kn: 1000, kt: 1000, lowerKn: 100000, lowerKt: 100000, guideClearance_mm: 0 },
    analysis: { segments: 12, steps: 4, iterations: 80, forceTol: 0.001, minStep: 1e-5, maxAngle_deg: 1, rotationLimit_deg: 0.5, eventStep: 0.001, saturationLimit: 0.98, plateauTol_pct: 2, plateauSpan_deg: 0.25 },
  };
}

const STEP_FIELDS = ['stage', 'payload_kN', 'theta_deg', 'tx', 'ty', 'leg_N', 'seatOpen', 'guideSide', 'draw_mm', 'active', 'slipping', 'maxStress_MPa', 'memberStress_MPa', 'work_Nmm', 'energy_Nmm', 'dissipation_Nmm', 'forceError_N', 'priorInstallationMaxStress_MPa'];
const pick = (s) => Object.fromEntries(STEP_FIELDS.map((k) => [k, s[k] ?? null]));

const variants = [];
for (const model of ['Rigid reference', 'Flexible beam']) {
  const rg = rgCase(model);
  const pl = { ...clone(base), rg: clone(rg), model: 'coupled', d: rg.geometry.rod_d, pitch: rg.geometry.pitch, mode: 'target', initial: 'force', F0: 1000, initialRight: 1000, target: 1500, targetRight: 1500, angle: 0, rightAngle: 0, autoReduce: false, installFriction: 'frictionless' };
  const receipt = P.PLCoupled.run(pl).installedState;
  if (!receipt) throw new Error(`R10 PL tab gave no installed state for ${model}`);
  for (const changed of [false, true]) {
    // R10 RGWorkspace.applyPreloadScenario
    const c = clone(rg);
    c.preload.left_N = receipt.forces[0];
    c.preload.right_N = receipt.forces[1];
    c.preload.installFriction = receipt.installFriction;
    c.portProvenance = { preloadTransfer: { installedState: clone(receipt) } };
    if (changed) c.geometry.carrierWall = 6;
    const r = R.RGSolver.run(c);
    variants.push({
      id: `${model === 'Flexible beam' ? 'flexible' : 'rigid'}-${changed ? 'changed' : 'matched'}`,
      case: c,
      status: r.status,
      cutbacks: r.cutbacks,
      installedReplay: r.installedReplay ?? null,
      warnings: r.warnings,
      installed: r.installed ? pick(r.installed) : null,
      operational: r.operational ? pick(r.operational) : null,
      stepCount: r.steps.length,
      steps: r.steps.map(pick),
    });
  }
}

const oracle = { schema: 'fea-core-pu-a1-installed-state-oracle-1', source: SOURCE, runner: 'PLCoupled.run (pl-worker, pl-math and pl-coupled sources) for the receipt, then RGSolver.run (rg-worker-source) on the RG case carrying it, as agents/pu-a1-b5b-preload-falsifiers.mjs runs them', stepFields: STEP_FIELDS, variants };
const text = `${JSON.stringify(oracle)}\n`;
if (check) {
  if (readFileSync(OUT, 'utf8') !== text) {
    console.error('r10-installed-state-oracle.json differs from a fresh R10 capture.');
    process.exit(1);
  }
  console.log(`PU-A1 R10 installed-state oracle PASS (${variants.length} variants)`);
} else {
  writeFileSync(OUT, text);
  console.log(`wrote ${OUT} (${variants.length} variants, ${variants.reduce((s, v) => s + v.stepCount, 0)} steps)`);
}
