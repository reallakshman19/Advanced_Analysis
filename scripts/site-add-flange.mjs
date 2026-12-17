// Adds the flange design page (flange.html and its assets) to the built site
// in dist, so the deployed site serves it beside the main app.
// Run after `vite build --base /Advanced_Analysis/` and the flange build.
import { existsSync, readdirSync, readFileSync, copyFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SITE_BASE = '/Advanced_Analysis/';
const siteDir = process.argv[2] || 'dist';
const flangeDir = process.argv[3] || 'dist-flange';

function fail(message) {
  console.error(`site-add-flange: FAIL ${message}`);
  process.exit(1);
}

for (const file of [join(siteDir, 'index.html'), join(flangeDir, 'flange.html')]) {
  if (!existsSync(file)) fail(`missing ${file}`);
}

// Both pages must load their files from the site's own base path.
const assetRefs = (html) => [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
for (const page of [join(siteDir, 'index.html'), join(flangeDir, 'flange.html')]) {
  const refs = assetRefs(readFileSync(page, 'utf8')).filter((ref) => ref.startsWith('/'));
  const wrong = refs.filter((ref) => !ref.startsWith(SITE_BASE));
  if (wrong.length) fail(`${page} loads files outside ${SITE_BASE}: ${wrong.join(', ')}`);
}

// Copy the flange page and its hashed assets; never overwrite a site file.
const copies = [[join(flangeDir, 'flange.html'), join(siteDir, 'flange.html')]];
for (const name of readdirSync(join(flangeDir, 'assets'))) {
  copies.push([join(flangeDir, 'assets', name), join(siteDir, 'assets', name)]);
}
for (const [, to] of copies) {
  if (existsSync(to)) fail(`would overwrite ${to}`);
}
for (const [from, to] of copies) copyFileSync(from, to);

// Every file flange.html and its scripts point at must now be in the site.
const flangeHtml = readFileSync(join(siteDir, 'flange.html'), 'utf8');
const needed = new Set(assetRefs(flangeHtml).filter((ref) => ref.startsWith(`${SITE_BASE}assets/`)));
for (const [, to] of copies) {
  if (!to.endsWith('.js')) continue;
  for (const m of readFileSync(to, 'utf8').matchAll(/assets\/([\w.-]+\.(?:js|css))/g)) needed.add(`${SITE_BASE}assets/${m[1]}`);
  for (const m of readFileSync(to, 'utf8').matchAll(/["'`]\.?\/?([\w-]+-[\w-]{8}\.js)["'`]/g)) needed.add(`${SITE_BASE}assets/${m[1]}`);
}
for (const ref of needed) {
  const file = join(siteDir, ref.slice(SITE_BASE.length));
  if (!existsSync(file) || !statSync(file).isFile()) fail(`flange page needs ${ref}, which is not in ${siteDir}`);
}

console.log(`site-add-flange: PASS added flange.html and ${copies.length - 1} asset files to ${siteDir}; ${needed.size} referenced assets present`);
