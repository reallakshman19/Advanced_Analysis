#!/usr/bin/env node
/**
 * Builds a flange material table (schema flange-material-table/v1) from the
 * owner's material reference file: a Markdown file whose "Section 1"
 * (allowable stress) and "Section 2" (modulus, Table TM-1) CSV blocks list
 * values with their source, edition, table, line and page.
 *
 * The table holds code values that may not be redistributed, so it is written
 * to a path the owner chooses (his shared folder), never into this repository.
 * The flange page loads it from a file on the owner's own computer.
 *
 * Kept: flange rows that Note G5 does not mark (the G5 rows are "not
 * recommended for flanges of gasketed joints"), every bolting row, and the
 * TM-1 rows. Left out, and listed in the table's excludedRows: the G5 rows and
 * the comparison rows from other codes (VIII-2 Table 5A, B31.3, Section III).
 *
 * Usage: node scripts/flange-material-table-from-reference.mjs <reference.md> <out.json>
 */

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';

export const FLANGE_MATERIAL_TABLE_SCHEMA = 'flange-material-table/v1';

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (ch !== '\r') cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.some((c) => c.trim() !== ''));
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

export function csvBlocks(markdown) {
  const blocks = [];
  let section = '';
  const lines = markdown.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].startsWith('## ')) section = lines[i].slice(3).trim();
    if (lines[i].trim() === '```csv') {
      let j = i + 1;
      while (j < lines.length && lines[j].trim() !== '```') j += 1;
      blocks.push({ section, rows: parseCsv(lines.slice(i + 1, j).join('\n')) });
      i = j;
    }
  }
  return blocks;
}

/** "-20 to 100" -> 100 (with lowest -20); "650" -> 650. */
export function temperature(text) {
  const span = /^(-?\d+)\s*to\s*(-?\d+)$/.exec(text);
  if (span) return { tempF: Number(span[2]), lowestF: Number(span[1]) };
  if (/^-?\d+$/.test(text)) return { tempF: Number(text), lowestF: null };
  throw new Error(`Unreadable temperature "${text}".`);
}

function inches(token) {
  const mixed = /^(\d+)-(\d+)\/(\d+)$/.exec(token);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const fraction = /^(\d+)\/(\d+)$/.exec(token);
  if (fraction) return Number(fraction[1]) / Number(fraction[2]);
  if (/^\d+(\.\d+)?$/.test(token)) return Number(token);
  throw new Error(`Unreadable size "${token}".`);
}

/** Size range in inches (min exclusive, max inclusive) from the row's description. */
function sizeRange(description) {
  const inside = /\(([^)]*)\)/.exec(description)?.[1] ?? '';
  if (/<=\s*5 in\.[^;]*&\s*>\s*5 in\./.test(inside)) return { minIn: null, maxIn: null };
  let m = /(\S+)\s*<\s*t\s*<=\s*(\S+) in\./.exec(inside);
  if (m) return { minIn: inches(m[1]), maxIn: inches(m[2]) };
  m = /<=\s*(\S+) in\./.exec(inside);
  if (m) return { minIn: null, maxIn: inches(m[1]) };
  m = />\s*(\S+) in\./.exec(inside);
  if (m) return { minIn: inches(m[1]), maxIn: null };
  return { minIn: null, maxIn: null };
}

const MODULUS_GROUP = Object.freeze({
  'SA-105': 'Carbon steels with C > 0.30%',
  'SA-350 LF2 Cl.1': 'Carbon steels with C <= 0.30%',
  'SA-182 F304': 'Material Group G',
  'SA-182 F304L': 'Material Group G',
  'SA-182 F316': 'Material Group G',
  'SA-182 F316L': 'Material Group G',
});

export function buildFlangeMaterialTable(markdown, { sourceName, sha256 }) {
  const blocks = csvBlocks(markdown);
  const allowable = blocks.find((b) => /^Section 1\b/.test(b.section));
  const modulus = blocks.find((b) => /^Section 2\b/.test(b.section));
  if (!allowable || !modulus) throw new Error('The reference file has no Section 1 or Section 2 CSV block.');

  const excludedRows = [];
  const groups = new Map();
  for (const row of allowable.rows) {
    const description = row['material/class/size'];
    const isBolt = /\(bolt\)/.test(row.item);
    if (!/^Allowable stress S/.test(row.item) || /comparison/i.test(row.item)) {
      excludedRows.push({ description, reason: `${row.item}: another code's value, kept for comparison only` });
      continue;
    }
    if (!isBolt && /G5 not-for-flanges/.test(description)) {
      excludedRows.push({ description, reason: 'Note G5: not recommended for flanges of gasketed joints' });
      continue;
    }
    const material = description.split(' (')[0].trim();
    const range = sizeRange(description);
    const key = `${isBolt ? 'B' : 'F'}|${material}|${range.minIn}|${range.maxIn}`;
    if (!groups.has(key)) {
      groups.set(key, {
        kind: isBolt ? 'bolting' : 'flange', material, ...range, descriptions: new Set(), points: [], lowestF: null,
        table: row.table, edition: row.edition, source: row.source, page: row.page_or_url,
      });
    }
    const g = groups.get(key);
    g.descriptions.add(description);
    const value = Number(row.value);
    if (!Number.isFinite(value)) throw new Error(`Unreadable value "${row.value}" for ${description}.`);
    if (row.unit !== 'ksi') throw new Error(`Unexpected unit ${row.unit} for ${description}.`);
    const t = temperature(row.temperature_F);
    if (t.lowestF !== null) g.lowestF = t.lowestF;
    g.points.push([t.tempF, value]);
  }

  const asRow = (g) => {
    const points = [...g.points].sort((a, b) => a[0] - b[0]);
    points.forEach(([t], i) => { if (i && t === points[i - 1][0]) throw new Error(`Two values at ${t} F for ${g.material}.`); });
    return {
      id: `${g.material}|${g.minIn ?? ''}|${g.maxIn ?? ''}`,
      material: g.material,
      minIn: g.minIn, maxIn: g.maxIn,
      description: [...g.descriptions].join(' / '),
      lowestF: g.lowestF,
      tempsF: points.map(([t]) => t),
      ksi: points.map(([, v]) => v),
      table: g.table, edition: g.edition, source: g.source, page: g.page,
      ...(g.kind === 'flange' ? { modulusGroup: MODULUS_GROUP[g.material] ?? null } : {}),
    };
  };
  const all = [...groups.values()];
  const flange = all.filter((g) => g.kind === 'flange').map(asRow);
  const bolting = all.filter((g) => g.kind === 'bolting').map(asRow);

  const moduli = new Map();
  for (const row of modulus.rows) {
    const label = row['material/class/size'];
    const group = /^Carbon steels with C <= 0\.30%/.test(label) ? 'Carbon steels with C <= 0.30%'
      : /^Carbon steels with C > 0\.30%/.test(label) ? 'Carbon steels with C > 0.30%'
        : /^Material Group ([A-Z])/.exec(label)?.[0] ?? null;
    if (!group) throw new Error(`Unreadable modulus row ${label}.`);
    if (row.value === 'NOT FOUND') continue;
    if (row.unit !== '10^6 psi') throw new Error(`Unexpected unit ${row.unit} for ${label}.`);
    if (!moduli.has(group)) moduli.set(group, { group, description: label, points: [], table: row.table, edition: row.edition, source: row.source, page: row.page_or_url });
    moduli.get(group).points.push([temperature(row.temperature_F).tempF, Number(row.value)]);
  }
  const modulusRows = [...moduli.values()].map((m) => {
    const points = [...m.points].sort((a, b) => a[0] - b[0]);
    return { group: m.group, description: m.description, tempsF: points.map(([t]) => t), msi: points.map(([, v]) => v), table: m.table, edition: m.edition, source: m.source, page: m.page };
  });
  for (const row of flange) {
    if (row.modulusGroup && !modulusRows.some((m) => m.group === row.modulusGroup)) throw new Error(`No ${row.modulusGroup} modulus row for ${row.material}.`);
  }

  return {
    schema: FLANGE_MATERIAL_TABLE_SCHEMA,
    sourceFile: { name: sourceName, sha256 },
    caveat: 'Values as listed in the owner\'s reference file, which another agent copied from non-ASME copies of ASME II-D; not checked against a controlled ASME copy.',
    flange,
    bolting,
    modulus: modulusRows,
    excludedRows: [...new Map(excludedRows.map((row) => [row.description, row])).values()],
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output) {
    console.error('Usage: node scripts/flange-material-table-from-reference.mjs <reference.md> <out.json>');
    process.exit(2);
  }
  const bytes = readFileSync(input);
  const table = buildFlangeMaterialTable(bytes.toString('utf8'), { sourceName: basename(input), sha256: createHash('sha256').update(bytes).digest('hex') });
  writeFileSync(output, `${JSON.stringify(table, null, 1)}\n`);
  console.log(`flange-material-table: ${table.flange.length} flange rows, ${table.bolting.length} bolting rows, ${table.modulus.length} modulus rows, ${table.excludedRows.length} rows left out -> ${output}`);
}
