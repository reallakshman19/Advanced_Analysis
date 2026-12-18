#!/usr/bin/env node
/**
 * Checks SOURCE_MANIFEST.json against the repository:
 * - every file under src/, adapters/ and parity/ that is code or data is listed;
 * - every advanced_analysis source blob still exists at the recorded commit
 *   (needs git history; CI checks out with fetch-depth 0);
 * - files marked COPIED differ from their source only in comment lines and
 *   the import of the error class.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(packageRoot, '..', '..');
const manifest = JSON.parse(readFileSync(join(packageRoot, 'SOURCE_MANIFEST.json'), 'utf8'));
const problems = [];
const listed = new Set(manifest.files.map((f) => f.file));

const NEW_FILES = new Set([
  'src/errors.js', 'src/model.js', 'src/index.js', 'parity/lfea/capture-lfea-parity.mjs',
  'src/nonlinear/lu.js', 'src/nonlinear/checkpoint-codec.js', 'src/nonlinear/operators.js',
  'parity/pu-a1/full-model/cases.js', 'parity/pu-a1/full-model/cases.json',
  'parity/pu-a1/full-model/capture-r10-full-model.mjs', 'parity/pu-a1/full-model/capture-r10-seat.mjs',
  'parity/pu-a1/installed-state/capture-r10-installed-state.mjs', 'parity/pu-a1/installed-state/r10-installed-state-oracle.json',
  'adapters/cl-a1/index.js', 'parity/cl-a1/summary.js', 'parity/cl-a1/capture-workbench.mjs', 'parity/cl-a1/workbench/values.js',
]);
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(relative(packageRoot, full).split('\\').join('/'));
  }
  return out;
}
for (const file of [...walk(join(packageRoot, 'src')), ...walk(join(packageRoot, 'adapters')), ...walk(join(packageRoot, 'parity'))]) {
  if (!listed.has(file) && !NEW_FILES.has(file)) problems.push(`${file} is not in SOURCE_MANIFEST.json and not declared new.`);
}

function git(...args) {
  return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}
const strip = (text) => text.split('\n').filter((l) => !/^\s*\/\//.test(l) && !/^import .*errors\.js';$/.test(l)).join('\n').trim();

for (const entry of manifest.files) {
  for (const source of entry.sources) {
    if (source.repository !== 'reallakshman19/advanced_analysis') continue;
    let blob;
    try {
      blob = git('rev-parse', `${source.commit}:${source.path}`).trim();
    } catch {
      problems.push(`${entry.file}: cannot read ${source.path} at ${source.commit} (is history fetched?).`);
      continue;
    }
    if (blob !== source.gitBlob) problems.push(`${entry.file}: ${source.path} at ${source.commit} is blob ${blob}, manifest says ${source.gitBlob}.`);
    if (entry.treatment === 'COPIED') {
      const original = strip(git('show', `${source.commit}:${source.path}`));
      const copy = strip(readFileSync(join(packageRoot, entry.file), 'utf8'));
      if (original !== copy) problems.push(`${entry.file} is marked COPIED but its code differs from ${source.path}.`);
    }
  }
}

if (problems.length > 0) {
  console.error('fea-core source manifest FAIL');
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`fea-core source manifest PASS (${manifest.files.length} entries)`);
