#!/usr/bin/env node
/**
 * Captures PU-A1 R10's own full-model results for the fea-core parity tests.
 *
 *   node parity/pu-a1/full-model/capture-r10-full-model.mjs <3D_Converters checkout> [--check]
 *
 * Reads converters/engineering-calculations/supports/pu-a1-r10.html from the
 * given checkout, refuses it unless its git blob id is the pinned one (PR460
 * head 0342be2a94905eeb3d8618ed1f2fc549a4b34fe7), runs R10's RGSolver.run on
 * every case in cases.json and writes r10-full-model-oracle.json. With
 * --check it compares instead of writing and exits 1 on any difference.
 *
 * R10 is run exactly as PR460's own common-fea scripts run it: the
 * rg-worker-source script evaluated with new Function. Nothing from
 * fea-core is used, so the oracle is independent of the code it checks.
 * 3D_Converters is not part of this repository, so CI does not run this
 * script; the stored oracle is what the tests read.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCases } from './cases.js';

const here = dirname(fileURLToPath(import.meta.url));
const SOURCE = Object.freeze({
  repository: 'reallakshman19/3D_Converters',
  pullRequest: 460,
  commit: '0342be2a94905eeb3d8618ed1f2fc549a4b34fe7',
  path: 'converters/engineering-calculations/supports/pu-a1-r10.html',
  gitBlob: '3c9e8fd837f77e7955cc5f2bc47f6e92e0943ce6',
});
const OUT = join(here, 'r10-full-model-oracle.json');

const args = process.argv.slice(2);
const check = args.includes('--check');
const root = args.find((a) => !a.startsWith('--'));
if (!root) {
  console.error('usage: capture-r10-full-model.mjs <3D_Converters checkout> [--check]');
  process.exit(2);
}
const bytes = readFileSync(resolve(root, SOURCE.path));
const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
if (blob !== SOURCE.gitBlob) {
  console.error(`pu-a1-r10.html is blob ${blob}; the oracle is pinned to ${SOURCE.gitBlob}.`);
  process.exit(1);
}
const worker = bytes.toString('utf8').match(/<script id="rg-worker-source"[^>]*>([\s\S]*?)<\/script>/)[1];
const { RGSolver } = new Function('self', `${worker}\nreturn {RG,RGSolver};`)({});

const STEP_FIELDS = ['stage', 'payload_kN', 'vertical_kN', 'commandTorque_Nmm', 'theta_deg', 'tx', 'ty', 'leg_N', 'rawLeg_N', 'guideForce_N', 'seatOpen', 'guideSide', 'seatGap_mm', 'guideOffset_mm', 'draw_mm', 'active', 'slipping', 'frictionSlipping', 'maxStress_MPa', 'memberStress_MPa', 'upper_Nmm', 'lower_Nmm', 'actuator_Nmm', 'work_Nmm', 'energy_Nmm', 'dissipation_Nmm', 'forceError_N', 'momentError_Nmm'];
const pick = (s) => Object.fromEntries(STEP_FIELDS.map((k) => [k, s[k]]));

const cases = loadCases().map(({ id, group, case: c }) => {
  const r = RGSolver.run(c);
  return {
    id,
    group,
    status: r.status,
    cutbacks: r.cutbacks,
    stepCount: r.steps.length,
    energy: r.energy ? { work: r.energy.work, recoverable: r.energy.recoverable, dissipation: r.energy.dissipation } : null,
    steps: r.steps.map(pick),
  };
});

const oracle = { schema: 'fea-core-pu-a1-full-model-oracle-1', source: SOURCE, runner: 'RGSolver.run(case) from the rg-worker-source script, as PR460 common-fea/history-verification.cjs runs it', stepFields: STEP_FIELDS, cases };
const text = `${JSON.stringify(oracle)}\n`;
if (check) {
  const stored = readFileSync(OUT, 'utf8');
  if (stored !== text) {
    console.error('r10-full-model-oracle.json differs from a fresh R10 capture.');
    process.exit(1);
  }
  console.log(`PU-A1 R10 full-model oracle PASS (${cases.length} cases)`);
} else {
  writeFileSync(OUT, text);
  console.log(`wrote ${OUT} (${cases.length} cases, ${cases.reduce((s, c) => s + c.stepCount, 0)} steps)`);
}
