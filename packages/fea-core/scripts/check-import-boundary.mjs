#!/usr/bin/env node
/**
 * Import boundary for fea-core.
 *
 * 1. Files under packages/fea-core/src import only other files under
 *    packages/fea-core/src (plus node: built-ins).
 * 2. No file in advanced_analysis outside packages/fea-core imports fea-core,
 *    so LFEA, LAFEA and the 3D modeller stay independent of it.
 * 3. Only parity/lfea/capture-lfea-parity.mjs inside packages/fea-core may
 *    import from the rest of the repository (it reads LFEA to capture
 *    parity fixtures).
 * 4. Each app adapter under adapters/<app>/ imports only src/ and its own
 *    folder, so adapters stay independent of each other and of the parity
 *    oracles (src/ never imports an adapter, by rule 1).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(packageRoot, '..', '..');
const srcRoot = join(packageRoot, 'src');
const adaptersRoot = join(packageRoot, 'adapters');
const CODE = /\.(m?js|cjs|ts|tsx|jsx)$/;
const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'coverage']);
const IMPORT = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|require\(\s*['"]([^'"]+)['"]\s*\)|^\s*import\s*['"]([^'"]+)['"]/gm;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (CODE.test(name)) out.push(full);
  }
  return out;
}

function specifiers(file) {
  const text = readFileSync(file, 'utf8');
  const found = [];
  for (const m of text.matchAll(IMPORT)) found.push(m[1] ?? m[2] ?? m[3] ?? m[4]);
  return found;
}

const inside = (file, root) => file === root || file.startsWith(root + sep);
const problems = [];

for (const file of walk(packageRoot)) {
  const rel = relative(repoRoot, file);
  const allowedOutside = rel === join('packages', 'fea-core', 'parity', 'lfea', 'capture-lfea-parity.mjs');
  for (const spec of specifiers(file)) {
    if (spec.startsWith('node:')) continue;
    if (!spec.startsWith('.')) {
      problems.push(`${rel} imports package '${spec}'; fea-core has no dependencies.`);
      continue;
    }
    const target = resolve(dirname(file), spec);
    if (inside(file, srcRoot) && !inside(target, srcRoot)) problems.push(`${rel} imports ${relative(repoRoot, target)}, outside packages/fea-core/src.`);
    if (inside(file, adaptersRoot)) {
      const own = join(adaptersRoot, relative(adaptersRoot, file).split(sep)[0]);
      if (!inside(target, srcRoot) && !inside(target, own)) problems.push(`${rel} imports ${relative(repoRoot, target)}; an adapter imports only src/ and its own folder.`);
    }
    if (!inside(target, packageRoot) && !allowedOutside) problems.push(`${rel} imports ${relative(repoRoot, target)}, outside packages/fea-core.`);
  }
}

for (const file of walk(repoRoot)) {
  if (inside(file, packageRoot)) continue;
  const text = readFileSync(file, 'utf8');
  if (text.includes('fea-core/src') || text.includes("'fea-core'") || text.includes('"fea-core"')) {
    for (const spec of specifiers(file)) {
      if (spec.includes('fea-core')) problems.push(`${relative(repoRoot, file)} imports fea-core ('${spec}'); fea-core is a separate path.`);
    }
  }
}

if (problems.length > 0) {
  console.error('fea-core import boundary FAIL');
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log('fea-core import boundary PASS');
