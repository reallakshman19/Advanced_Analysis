#!/usr/bin/env node
/**
 * Captures the FEA Benchmark Workbench's results for the fea-core CL-A1 and
 * PU-A1 platen parity tests.
 *
 *   node parity/cl-a1/capture-workbench.mjs <3D_Converters checkout> [--check]
 *
 * Reads the workbench catalog (PR465, frozen as CATALOG_VERSION
 * 2026-12-16.4), CL-A1's continuum solvers and the PU-A1 platen solver from
 * the given checkout, and refuses any file whose git blob id differs from
 * the one pinned below (3D_Converters main aec1e39e, after PR465 and PR468).
 * Runs every one of the catalog's 35 cases on those original solvers, exactly
 * as the workbench workers do, and writes workbench-oracle.json with each
 * case's input, the workbench's displayed values (through the workbench's
 * own reducers, copied in ./workbench) and a summary of the whole solver
 * result (./summary.js). With --check it compares instead of writing and
 * exits 1 on any difference.
 *
 * Nothing from fea-core is used. 3D_Converters is not part of this
 * repository, so CI does not run this script; the stored oracle is what the
 * tests read.
 */
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { summarize } from './summary.js';
import { workbenchValues } from './workbench/values.js';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, 'workbench-oracle.json');
const COMMIT = 'aec1e39e919d1fdd40c6b90e1ffb63dad2ad92b4';
const BASE = 'converters/engineering-calculations/';
const PINNED = Object.freeze({
  'fea-benchmarks/catalog.mjs': 'adc66c7a627419ce79707a69e936a5dd105d5130',
  'fea-benchmarks/cl-installation-cases.mjs': '4a53448651b8ca71c8f2fa9411a0bb3fb9c61f9f',
  'fea-benchmarks/cl-slip-cases.mjs': '0aaf0950393c8a97d8dd6b32226eadff33c95b01',
  'fea-benchmarks/cl-structure-cases.mjs': 'fc0a9bf090f1f6caa644f5d8037c4b44de6ce5ac',
  'fea-benchmarks/installation-result.mjs': '8e746341ba4677019d2dab072a9a7163665ae59d',
  'fea-benchmarks/ring-pressure-result.mjs': 'aca352bbe4e03db757e09d9f817a4829d59af564',
  'fea-benchmarks/slip-result.mjs': '7e624c50127bd216e9666a270a515f18a39da75a',
  'fea-benchmarks/structure-result.mjs': '55373f588a2a77063c9abc69242a57686c71802f',
  'supports/cl-a1/bearing-load.mjs': '9238152d8d2db9e0dbc6cd38cdd99f9e1574e05f',
  'supports/cl-a1/contact-continuum.mjs': 'eb286ecfb77da3c69134dd9e0baf060e82d51978',
  'supports/cl-a1/continuum-fea.mjs': 'fcea6456683fb36c707d8a4038c99cc8958d0691',
  'supports/cl-a1/friction-continuum.mjs': 'df9ff6edb8764feb6054a5c2e0c4521dfb1cba53',
  'supports/cl-a1/joint-continuum.mjs': 'b7afc14a41966fed2f44f733fa21118340f17ec0',
  'supports/cl-a1/joint-geometry.mjs': 'fbd857d2fa57b413dd34e629b4208f2372abc162',
  'supports/cl-a1/local-continuum.mjs': '2d809e2b67063143b3f4bd9c86f933b0e1b09504',
  'supports/cl-a1/pin-contact.mjs': '6cc4346b5e430f023eb323a1ccd8d6fb3c53929d',
  'supports/cl-a1/pin-force-control.mjs': 'f22141ed18cc2af91b701218fac1632813e00f02',
  'supports/cl-a1/split-continuum.mjs': '11554867b40d538225b5872c074fe5ebab12dc9b',
  'supports/cl-a1/vector-friction.mjs': '63e9465835f66f18f98e01179216f4f0a77e2a55',
  'supports/pu-a1-external/annulus-elasticity.js': '7ab472c2e5a9ea2bfeadd370d136eb7282a834ec',
});

const args = process.argv.slice(2);
const check = args.includes('--check');
const root = args.find((a) => !a.startsWith('--'));
if (!root) {
  console.error('usage: capture-workbench.mjs <3D_Converters checkout> [--check]');
  process.exit(2);
}
let refused = false;
for (const [path, blob] of Object.entries(PINNED)) {
  const bytes = readFileSync(resolve(root, BASE, path));
  const got = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
  if (got !== blob) { console.error(`${path} is blob ${got}; the workbench oracle is pinned to ${blob}.`); refused = true; }
}
if (refused) process.exit(1);

const load = (path) => import(pathToFileURL(resolve(root, BASE, path)).href);
const { builtInCases, CATALOG_VERSION } = await load('fea-benchmarks/catalog.mjs');
const SOLVERS = {
  'cl-pressure': (await load('supports/cl-a1/continuum-fea.mjs')).solveAnnulus,
  'cl-split': (await load('supports/cl-a1/split-continuum.mjs')).solveSplit,
  'cl-normal': (await load('supports/cl-a1/contact-continuum.mjs')).solveContact,
  'cl-rotation': (await load('supports/cl-a1/friction-continuum.mjs')).solveFriction,
  'cl-combined': (await load('supports/cl-a1/vector-friction.mjs')).solveVector,
  'cl-local': (await load('supports/cl-a1/local-continuum.mjs')).solveLocal,
  'cl-joint': (await load('supports/cl-a1/joint-continuum.mjs')).solveJoint,
  'pu-platen': createRequire(import.meta.url)(resolve(root, BASE, 'supports/pu-a1-external/annulus-elasticity.js')).solveAnnulus,
};

const cases = builtInCases().map((c) => {
  const result = SOLVERS[c.solver](c.input);
  return {
    id: c.id, module: c.module, solver: c.solver, evidence: c.evidence, input: c.input,
    references: c.references ?? [],
    values: workbenchValues(c.solver, result, c.input),
    converged: result.converged ?? null,
    summary: summarize(result),
  };
});
const oracle = {
  schema: 'fea-core.parity.cl-a1-workbench.v1',
  source: { repository: 'reallakshman19/3D_Converters', pullRequest: 465, commit: COMMIT, catalogVersion: CATALOG_VERSION, files: Object.fromEntries(Object.entries(PINNED).map(([p, b]) => [BASE + p, b])) },
  cases,
};
const text = `${JSON.stringify(oracle, null, 1)}\n`;
if (check) {
  const stored = readFileSync(OUT, 'utf8');
  if (stored !== text) { console.error('workbench-oracle.json differs from a fresh capture.'); process.exit(1); }
  console.log(`workbench oracle matches (${cases.length} cases).`);
} else {
  writeFileSync(OUT, text);
  console.log(`wrote ${OUT} (${cases.length} cases, ${text.length} bytes).`);
}
