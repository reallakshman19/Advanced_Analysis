#!/usr/bin/env node
/**
 * Re-pins the PipeComponentData rows that the axisymmetric flange adapter
 * reads: every ASME B16.5 weld neck raised-face flange (metric) that has a
 * matching ASME B16.20 spiral wound gasket, with the raw CSV columns the
 * normalized rows leave out (bore, bolt hole size, hub fillet), and the
 * Schedule STD and Schedule 160 pipe rows for the same sizes (used only as
 * test bores by the robustness sweep).
 *
 * Read-only on the source checkout. Usage:
 *   node scripts/flange-axisymmetric-pin-pipecomponentdata.mjs <PipeComponentData checkout> [--write]
 * Without --write it prints a summary and writes nothing.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const OUT = new URL('../src/core/flange-axisymmetric/pipecomponentdata-pinned-rows.json', import.meta.url);
const REFERENCE_IDS = ['WN-RF-NPS4-CL150', 'WN-RF-NPS12-CL300'];
const CLASSES = ['150', '300', '400', '600', '900', '1500', '2500'];
const RAW_COLUMNS = [2, 3, 4, 5, 8, 10, 11, 18, 19, 20, 24, 29, 32, 41];
const FLANGE_KEYS = ['id', 'componentType', 'subtype', 'nps', 'dn', 'classRating', 'facing', 'standard', 'source', 'sourceRow',
  'datasetVersion', 'flangeOdMm', 'flangeThicknessMm', 'rfDiaMm', 'rfHeightMm', 'pcdMm', 'boltCount', 'boltSizeUnc', 'hubXMm',
  'weldDiaMm', 'wnLengthMm', 'dataStatus'];
const COMPARED_KEYS = ['flangeOdMm', 'flangeThicknessMm', 'rfDiaMm', 'rfHeightMm', 'pcdMm', 'boltCount', 'boltSizeUnc', 'hubXMm', 'weldDiaMm', 'wnLengthMm'];

const root = process.argv[2];
if (!root) { console.error('usage: <PipeComponentData checkout> [--write]'); process.exit(2); }
const write = process.argv.includes('--write');
const commit = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));

function parseCsv(text) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    const cells = []; let cell = ''; let quoted = false;
    for (let k = 0; k < line.length; k += 1) {
      const ch = line[k];
      if (quoted) { if (ch === '"' && line[k + 1] === '"') { cell += '"'; k += 1; } else if (ch === '"') quoted = false; else cell += ch; }
      else if (ch === '"') quoted = true;
      else if (ch === ',') { cells.push(cell); cell = ''; }
      else cell += ch;
    }
    cells.push(cell);
    rows.push(cells);
  }
  return rows;
}

const flangeFiles = fs.readdirSync(path.join(root, 'data/normalized')).filter((f) => /^flanges.*\.json$/.test(f)).sort();
const ordered = ['flanges.json', ...flangeFiles.filter((f) => f !== 'flanges.json')];
const flangeRows = new Map();
for (const file of ordered) {
  for (const row of readJson(`data/normalized/${file}`).rows) {
    if (row.subtype !== 'WN' || row.facing !== 'RF' || row.standard !== 'ASME B16.5' || row.unitSystem !== 'METRIC') continue;
    const key = `${row.classRating}|${row.nps}`;
    if (!flangeRows.has(key)) flangeRows.set(key, []);
    flangeRows.get(key).push({ file, row });
  }
}
const gaskets = new Map();
for (const row of readJson('data/normalized/gaskets-expanded.json').rows) {
  if (row.subtype === 'SPIRAL_WOUND' && row.facing === 'RF') gaskets.set(`${row.classRating}|${row.nps}`, row);
}
const value = (d) => (d && typeof d === 'object' && 'value' in d ? d.value : d ?? null);

const rows = [];
const excluded = [];
const usedFiles = new Set(['data/normalized/gaskets-expanded.json']);
for (const cls of CLASSES) {
  const csvRel = `docs/Pipedata/Database/Flan/Flg${cls}.csv`;
  const raw = parseCsv(fs.readFileSync(path.join(root, csvRel), 'latin1'));
  const header = raw[1];
  const keys = [...flangeRows.keys()].filter((k) => k.startsWith(`${cls}|`));
  for (const key of keys) {
    const nps = key.split('|')[1];
    const referenceId = `WN-RF-NPS${nps}-CL${cls}`;
    const candidates = flangeRows.get(key);
    const chosen = candidates[0];
    if (chosen.row.dataStatus !== 'READY') { excluded.push({ referenceId, reason: `Normalized flange row is ${chosen.row.dataStatus} (${chosen.file}).` }); continue; }
    const gasket = gaskets.get(key);
    if (!gasket) { excluded.push({ referenceId, reason: 'No ASME B16.20 spiral wound RF gasket row for this class and size.' }); continue; }
    const lineIndex = raw.findIndex((cells, k) => k >= 2 && cells[0] === nps);
    if (lineIndex < 0) { excluded.push({ referenceId, reason: `No ${csvRel} line for NPS ${nps}.` }); continue; }
    const columns = Object.fromEntries(RAW_COLUMNS.map((c) => [`${c}:${header[c]}`, raw[lineIndex][c]]));
    const conflicts = [];
    for (const other of candidates.slice(1)) {
      const differing = COMPARED_KEYS.filter((k) => String(other.row[k]) !== String(chosen.row[k]));
      if (differing.length) conflicts.push({ file: `data/normalized/${other.file}`, id: other.row.id, values: Object.fromEntries(differing.map((k) => [k, other.row[k]])) });
    }
    usedFiles.add(`data/normalized/${chosen.file}`); usedFiles.add(csvRel);
    rows.push({
      referenceId,
      flange: Object.fromEntries(FLANGE_KEYS.map((k) => [k, chosen.row[k] ?? null])),
      flangeNormalizedFile: `data/normalized/${chosen.file}`,
      ...(conflicts.length ? { otherNormalizedRowsThatDiffer: conflicts } : {}),
      flangeRawCsv: { source: csvRel, line: lineIndex + 1, columns },
      gasket: {
        id: gasket.id, subtype: gasket.subtype, standard: gasket.standard, source: gasket.source,
        sourceRowNumber: gasket.sourceRowNumber, datasetVersion: gasket.datasetVersion, dataStatus: gasket.dataStatus,
        dimensions: Object.fromEntries(['outerDiaMm', 'innerDiaMm', 'thicknessMm', 'landingIdMm', 'landingOdMm', 'pitchDiaMm'].map((k) => [k, value(gasket.dimensions?.[k])])),
      },
    });
  }
}
const PIPE_SCHEDULES = ['STD', '160'];
const pipes = [];
const pipeFiles = ['pipes.json', 'pipes-expanded.json'];
for (const nps of [...new Set(rows.map((r) => r.flange.nps))]) {
  for (const schedule of PIPE_SCHEDULES) {
    let found = null;
    for (const file of pipeFiles) {
      found = readJson(`data/normalized/${file}`).rows.find((p) => p.nps === nps && p.schedule === schedule && p.unitSystem === 'METRIC' && p.dataStatus === 'READY');
      if (found) { usedFiles.add(`data/normalized/${file}`); found = { file, row: found }; break; }
    }
    if (!found) throw new Error(`No READY metric Schedule ${schedule} pipe row for NPS ${nps}.`);
    const { id, source, sourceRow, datasetVersion, odMm, wallMm, idMm } = found.row;
    pipes.push({ nps, schedule, id, normalizedFile: `data/normalized/${found.file}`, source, sourceRow, datasetVersion, odMm, wallMm, idMm });
  }
}
const npsValue = (nps) => nps.split('+').reduce((sum, part) => sum + (part.includes('/') ? Number(part.split('/')[0]) / Number(part.split('/')[1]) : Number(part)), 0);
const sortKey = (id) => { const m = /NPS(.+)-CL(\d+)$/.exec(id); return [Number(m[2]), npsValue(m[1])]; };
const byId = (a, b) => { const x = sortKey(a.referenceId); const y = sortKey(b.referenceId); return x[0] - y[0] || x[1] - y[1]; };
rows.sort(byId); excluded.sort(byId);
for (const id of REFERENCE_IDS) if (!rows.some((r) => r.referenceId === id)) throw new Error(`Reference ${id} is not among the pinned rows.`);

const out = {
  schema: 'flange-axisymmetric-pinned-source-rows/v2',
  sourceRepository: 'github.com/reallakshman19/PipeComponentData',
  sourceCommit: commit,
  sourceFiles: [...usedFiles].sort(),
  note: 'Verbatim copy of the rows the flange adapter reads, made by scripts/flange-axisymmetric-pin-pipecomponentdata.mjs. Values are as the source repository holds them; nothing here is re-derived. The flange row is taken from data/normalized/flanges.json where it has one; other normalized files holding the same flange with different values are listed under otherNormalizedRowsThatDiffer. The bore is only in the raw CSV column "WN & long neck id" (Class 150) / "long neck id" (other classes).',
  referenceIds: REFERENCE_IDS,
  rows,
  excluded,
  pipes,
};
const counts = {};
for (const r of rows) counts[r.flange.classRating] = (counts[r.flange.classRating] ?? 0) + 1;
console.log(`source ${commit}; pinned ${rows.length} rows ${JSON.stringify(counts)}, ${pipes.length} pipe rows; excluded ${excluded.length}`);
for (const e of excluded) console.log(`  excluded ${e.referenceId}: ${e.reason}`);
for (const r of rows.filter((x) => x.otherNormalizedRowsThatDiffer)) console.log(`  differing rows for ${r.referenceId}: ${JSON.stringify(r.otherNormalizedRowsThatDiffer.map((c) => c.values))}`);
// One row per line keeps the file small and its diffs readable.
const lines = (list) => (list.length ? `[\n${list.map((item) => `  ${JSON.stringify(item)}`).join(',\n')}\n ]` : '[]');
const text = `{\n${Object.entries(out).map(([k, v]) => ` ${JSON.stringify(k)}: ${Array.isArray(v) && typeof v[0] === 'object' ? lines(v) : JSON.stringify(v)}`).join(',\n')}\n}\n`;
JSON.parse(text);
if (write) { fs.writeFileSync(OUT, text); console.log(`wrote ${OUT.pathname}`); }
