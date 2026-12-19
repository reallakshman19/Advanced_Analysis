#!/usr/bin/env node
/**
 * Builds the B16.5 pressure-temperature rating table the flange page uses
 * (schema flange-rating-table/v1) from the owner's ASME reference notes,
 * docs/flange-source-data/material-reference/asme_viii_app2_flange_reference.md
 * (published with the owner's approval in PR 265): its "Section 3" CSV block
 * (Groups 1.1 and 2.2, Classes 150 to 2500, psig) and its group mapping
 * (Key Engineering Answers, item 4).
 *
 * The values are ASME B16.5 values taken from unofficial copies (the notes
 * flag them NON-ASME MIRROR / NON-ASME VENDOR), not checked against the
 * licensed ASME copy; the page says so beside every value it uses.
 *
 * Usage:
 *   node scripts/flange-rating-table-from-reference.mjs           writes src/workspace/flange-appendix2/flange-rating-table-data.js
 *   node scripts/flange-rating-table-from-reference.mjs --check   fails when that file differs from what the notes give
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { csvBlocks, temperature } from './flange-material-table-from-reference.mjs';

export const FLANGE_RATING_TABLE_SCHEMA = 'flange-rating-table/v1';
const REFERENCE = new URL('../docs/flange-source-data/material-reference/asme_viii_app2_flange_reference.md', import.meta.url);
const OUTPUT = new URL('../src/workspace/flange-appendix2/flange-rating-table-data.js', import.meta.url);

/**
 * Flange materials of the built-in material table and their B16.5 group, as
 * the notes state them (item 4). Each entry: the material table's name, the
 * text the notes must contain, the group.
 */
const GROUP_MAPPING = Object.freeze([
  ['SA-105', '`SA-105` and `SA-350 LF2` are **Group 1.1**', '1.1'],
  ['SA-350 LF2 Cl.1', '`SA-105` and `SA-350 LF2` are **Group 1.1**', '1.1'],
  ['SA-182 F316', '`SA-182 F316` is **Group 2.2**', '2.2'],
  ['SA-182 F304', '`SA-182 F304` belongs to Group 2.1', '2.1'],
  ['SA-182 F304L', '`F304L`/`F316L` belong to Group 2.3', '2.3'],
  ['SA-182 F316L', '`F304L`/`F316L` belong to Group 2.3', '2.3'],
]);

export function buildFlangeRatingTable(markdown, { sourceName, sha256 }) {
  const block = csvBlocks(markdown).find((b) => b.section.startsWith('Section 3:'));
  if (!block) throw new Error('No Section 3 CSV block in the reference notes.');
  const groups = new Map();
  for (const row of block.rows) {
    if (row.item !== 'P-T rating') continue;
    const m = /^Group ([\d.]+) \/ Class (\d+)$/.exec(row['material/class/size']);
    if (!m) throw new Error(`Unreadable rating row "${row['material/class/size']}".`);
    if (row.unit !== 'psig') throw new Error(`Rating row ${m[0]} is not in psig.`);
    const key = `${m[1]}|${m[2]}`;
    if (!groups.has(key)) {
      groups.set(key, {
        group: m[1], flangeClass: Number(m[2]), tempsF: [], psig: [], lowestF: null,
        table: row.table, edition: row.edition, source: row.source, page: row.page_or_url.split(' | ')[0],
      });
    }
    const g = groups.get(key);
    const t = temperature(row.temperature_F);
    if (t.lowestF !== null) g.lowestF = t.lowestF;
    if (g.tempsF.length && t.tempF <= g.tempsF.at(-1)) throw new Error(`Rating row ${m[0]}: temperatures must increase.`);
    g.tempsF.push(t.tempF);
    g.psig.push(Number(row.value));
    if (!Number.isFinite(g.psig.at(-1))) throw new Error(`Rating row ${m[0]} at ${row.temperature_F} F has no number.`);
  }
  const materials = GROUP_MAPPING.map(([material, phrase, group]) => {
    const line = markdown.split('\n').findIndex((text) => text.includes(phrase));
    if (line < 0) throw new Error(`The notes do not say "${phrase}".`);
    return { material, group, line: line + 1 };
  });
  return {
    schema: FLANGE_RATING_TABLE_SCHEMA,
    sourceFile: { name: sourceName, path: 'docs/flange-source-data/material-reference/', sha256 },
    caveat: 'ASME B16.5 pressure-temperature ratings as listed in the owner\'s reference notes, which another agent copied from a non-ASME mirror of B16.5-2025 and the Fike TB8106 bulletin (B16.5-2017); not checked against the licensed ASME copy.',
    materials,
    ratings: [...groups.values()],
  };
}

function moduleText(table) {
  return `/**
 * B16.5 pressure-temperature ratings for the flange page's NC-3658.3 and
 * Kellogg checks. Written by scripts/flange-rating-table-from-reference.mjs
 * from the owner's ASME reference notes (docs/flange-source-data/); do not
 * edit by hand. ASME B16.5 values taken from unofficial copies, not checked
 * against the licensed ASME copy.
 */
export const DEFAULT_FLANGE_RATING_TABLE = Object.freeze(${JSON.stringify(table, null, 1)});
`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const bytes = readFileSync(REFERENCE);
  const table = buildFlangeRatingTable(bytes.toString('utf8'), { sourceName: basename(REFERENCE.pathname), sha256: createHash('sha256').update(bytes).digest('hex') });
  const text = moduleText(table);
  if (process.argv.includes('--check')) {
    let current = '';
    try { current = readFileSync(OUTPUT, 'utf8'); } catch { /* missing */ }
    if (current !== text) {
      console.error('FAIL flange-rating-table-data.js differs from the reference notes; run node scripts/flange-rating-table-from-reference.mjs');
      process.exit(1);
    }
    console.log(`PASS flange-rating-table-data.js matches the reference notes (${table.ratings.length} group/class rows)`);
  } else {
    writeFileSync(OUTPUT, text);
    console.log(`flange-rating-table: ${table.ratings.length} group/class rows, ${table.materials.length} materials -> ${OUTPUT.pathname}`);
  }
}
