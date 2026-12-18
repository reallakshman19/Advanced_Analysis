#!/usr/bin/env node
/**
 * Fills the values the pinned flange rows lack, and records where each filled
 * value came from. Source order (owner's instruction, 18 Dec 2026):
 *   1. the owner's PV Elite data files (ANSIFlangeDimensions.txt, BoltData.txt,
 *      GasketsApp2.txt);
 *   2. PipeComponentData (the pinned pipe rows already in the repo, commit as
 *      recorded in pipecomponentdata-pinned-rows.json);
 *   3. the owner's source workbook (not needed: nothing was left for it).
 *
 * What is filled:
 *   - Weld neck bore, for every row whose source bore column is missing, equal
 *     to the hub diameter at the weld, or leaves less than 1 mm of pipe wall.
 *     B16.5 leaves the weld neck bore to the purchaser (it follows the pipe
 *     schedule). PV Elite's "Flg. ID" column is the Schedule STD pipe inside
 *     diameter (Sch 40 up to NPS 10), so every filled bore is a Schedule STD
 *     bore, and each one is checked against PipeComponentData's STD pipe ID.
 *   - Bolt root area per bolt size (TEMA and UNC series), for the sizes the
 *     placeholder input set leaves out.
 *   - Spiral wound gasket factors m and y, and every ASME gasket row (m, y)
 *     for the page's gasket type choice.
 *
 * The pinned geometry is not changed. Where PV Elite and the pinned row
 * disagree, the difference is recorded under pveliteDimensionCheck and the
 * pinned value stays (several PV Elite rows hold plain transcription errors).
 *
 * The PV Elite files are the owner's and are not committed; their SHA-256 is
 * recorded so the fill can be repeated. Usage:
 *   node scripts/flange-database-fill-from-pvelite.mjs "<folder with the PV Elite .txt files>" [--write]
 * Without --write it prints a summary and writes nothing.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const PINNED = new URL('../src/core/flange-axisymmetric/pipecomponentdata-pinned-rows.json', import.meta.url);
const OUT = new URL('../src/core/flange-axisymmetric/flange-database-fill.json', import.meta.url);
const IN = 25.4;
const IN2_TO_MM2 = 645.16;
const MIN_PIPE_WALL_MM = 1; // same rule as flange-profile.js
const STD_CROSS_CHECK_MM = 0.5; // PV Elite bore (inch pipe OD) vs PipeComponentData STD ID (metric pipe OD, e.g. 457 for 457.2 mm)
const DIM_TOLERANCE = (mm) => Math.max(1.0, 0.02 * mm); // inch table vs metric table rounding

const folder = process.argv[2];
if (!folder) { console.error('usage: <folder with the PV Elite .txt files> [--write]'); process.exit(2); }
const write = process.argv.includes('--write');

function readSource(name) {
  const file = path.join(folder, name);
  const bytes = fs.readFileSync(file);
  return { name, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), lines: bytes.toString('latin1').split(/\r?\n/) };
}

const dimsFile = readSource('ANSIFlangeDimensions.txt');
const boltFile = readSource('BoltData.txt');
const gasketFile = readSource('GasketsApp2.txt');

// ANSIFlangeDimensions.txt: sections [150] ... [2500]; 17 numbers a row, inches.
const DIM_COLUMNS = ['nps', 'series', 'flangeOd', 'thicknessWeldNeck', 'thicknessBlind', 'lengthThroughHub', 'hubDiaAtRing', 'hubDiaAtWeld',
  'raisedFaceDia', 'boltCircleDia', 'boltCount', 'boltDia', 'weldNeckBore', 'lengthThroughHubSlipOn', 'boreSlipOn', 'spiralWoundId', 'spiralWoundOd'];
const pveDims = new Map();
{
  let section = null;
  dimsFile.lines.forEach((line, i) => {
    const head = line.match(/^\s*\[([^\]]+)\]/);
    if (head) { section = head[1]; return; }
    if (!section || line.trim() === '' || line.trim().startsWith(';')) return;
    if (!['150', '300', '400', '600', '900', '1500', '2500'].includes(section)) return;
    const values = line.trim().split(/\s+/).map(Number);
    if (values.length !== DIM_COLUMNS.length || values.some((v) => !Number.isFinite(v))) throw new Error(`ANSIFlangeDimensions.txt line ${i + 1}: expected ${DIM_COLUMNS.length} numbers.`);
    const row = Object.fromEntries(DIM_COLUMNS.map((k, j) => [k, values[j]]));
    pveDims.set(`${section}|${row.nps}`, { line: i + 1, row });
  });
}

// BoltData.txt: [TEMA IMPERIAL] and [UNC] sections, nominal dia (in) and root area (in^2) first.
function boltSection(title) {
  const start = boltFile.lines.findIndex((l) => l.includes(`[${title}]`));
  if (start < 0) throw new Error(`BoltData.txt has no [${title}] section.`);
  const out = new Map();
  for (let i = start + 1; i < boltFile.lines.length; i += 1) {
    const line = boltFile.lines[i];
    if (/^\s*\[/.test(line)) break;
    const values = line.trim().split(/\s+/).map(Number);
    if (values.length >= 2 && values.every(Number.isFinite) && values[0] > 0) out.set(values[0], { line: i + 1, in2: values[1] });
  }
  return out;
}
const boltTables = { TEMA: boltSection('TEMA IMPERIAL'), UNC: boltSection('UNC') };

// GasketsApp2.txt: m, y (psi), description | source. Only the two ASME spiral wound rows are taken.
const gasketRows = [];
gasketFile.lines.forEach((line, i) => {
  const match = line.match(/^\s*([\d.]+)\s+([\d.]+)\s+(.+?)\s*\|\s*(\S.*?)\s*$/);
  if (match && /spiral wound/i.test(match[3]) && match[4] === 'ASME') {
    gasketRows.push({ line: i + 1, label: match[3], m: Number(match[1]), yPsi: Number(match[2]), yMpa: Number((Number(match[2]) * 0.00689476).toFixed(2)) });
  }
});
if (gasketRows.length !== 2) throw new Error(`Expected 2 ASME spiral wound rows in GasketsApp2.txt, found ${gasketRows.length}.`);
// Every ASME row of GasketsApp2.txt (PV Elite's copy of Table 2-5.1), for the
// page's gasket type choice. Supplier rows are left out.
const asmeGasketRows = [];
gasketFile.lines.forEach((line, i) => {
  const match = line.match(/^\s*([\d.]+)\s+([\d.]+)\s+(.+?)\s*\|\s*(\S.*?)\s*$/);
  if (match && match[4] === 'ASME') {
    asmeGasketRows.push({ line: i + 1, label: match[3], m: Number(match[1]), yPsi: Number(match[2]), yMpa: Number((Number(match[2]) * 0.00689476).toFixed(2)) });
  }
});
if (asmeGasketRows.length < 30) throw new Error(`Expected the ASME rows of GasketsApp2.txt, found ${asmeGasketRows.length}.`);

const pinned = JSON.parse(fs.readFileSync(PINNED, 'utf8'));
const npsNumber = (s) => { const m = String(s).match(/^(\d+)(?:\+(\d+)\/(\d+))?$/); return Number(m[1]) + (m[2] ? Number(m[2]) / Number(m[3]) : 0); };
const round = (v, d = 3) => Number(v.toFixed(d));

const rows = [];
const boltSizes = new Set();
for (const ref of pinned.rows) {
  const f = ref.flange;
  const raw = ref.flangeRawCsv.columns;
  const boreKey = Object.keys(raw).find((k) => /long neck id/.test(k));
  const rawBore = Number(raw[boreKey]);
  const hubAtWeld = Number(f.weldDiaMm);
  let status;
  if (!Number.isFinite(rawBore)) status = 'MISSING';
  else if (rawBore >= hubAtWeld) status = 'NOT_LESS_THAN_HUB_DIAMETER_AT_WELD';
  else if ((hubAtWeld - rawBore) / 2 < MIN_PIPE_WALL_MM) status = 'PIPE_WALL_BELOW_1_MM';
  else status = 'USABLE';

  const pve = pveDims.get(`${f.classRating}|${npsNumber(f.nps)}`) ?? null;
  const stdPipe = pinned.pipes.find((p) => p.nps === f.nps && p.schedule === 'STD');
  const pveBore = pve && pve.row.weldNeckBore > 0 ? pve.row.weldNeckBore * IN : null;

  const entry = {
    referenceId: ref.referenceId,
    sourceBore: { column: boreKey, value: raw[boreKey], status },
    pveliteStdBoreMm: pveBore === null ? null : round(pveBore),
    pipeComponentDataStdIdMm: stdPipe ? stdPipe.idMm : null,
  };
  if (status !== 'USABLE') {
    let fill;
    if (pveBore !== null) {
      fill = {
        boreMm: round(pveBore), source: 'PVELITE_ANSI_FLANGE_DIMENSIONS', file: dimsFile.name, line: pve.line,
        sourceValue: `${pve.row.weldNeckBore} in (Flg. ID column)`,
      };
    } else if (stdPipe) {
      fill = {
        boreMm: stdPipe.idMm, source: 'PIPECOMPONENTDATA_PIPE_STD', file: stdPipe.normalizedFile, line: stdPipe.sourceRow,
        sourceValue: `${stdPipe.idMm} mm (Schedule STD ID, ${stdPipe.id})`,
      };
    } else {
      throw new Error(`${ref.referenceId}: no bore in PV Elite or PipeComponentData; the workbook would be next.`);
    }
    fill.schedule = 'STD';
    fill.basis = 'Schedule STD pipe inside diameter (Sch 40 up to NPS 10). B16.5 leaves the weld neck bore to the purchaser; type the bore for any other schedule.';
    if (stdPipe) {
      fill.crossCheckStdPipeIdMm = stdPipe.idMm;
      fill.crossCheckDeltaMm = round(fill.boreMm - stdPipe.idMm);
      if (Math.abs(fill.crossCheckDeltaMm) > STD_CROSS_CHECK_MM) throw new Error(`${ref.referenceId}: filled bore ${fill.boreMm} differs from STD pipe ID ${stdPipe.idMm}.`);
    }
    const wall = (hubAtWeld - fill.boreMm) / 2;
    if (!(wall >= MIN_PIPE_WALL_MM)) throw new Error(`${ref.referenceId}: filled bore leaves ${wall} mm wall.`);
    fill.pipeWallAtWeldMm = round(wall);
    entry.filledBore = fill;
  }

  // PV Elite against the pinned row: recorded, the pinned value stays.
  if (pve) {
    const g = ref.gasket.dimensions;
    const pairs = [
      ['flangeOd', f.flangeOdMm, pve.row.flangeOd], ['flangeThickness', f.flangeThicknessMm, pve.row.thicknessWeldNeck],
      ['lengthThroughHub', f.wnLengthMm, pve.row.lengthThroughHub], ['hubDiaAtRing', f.hubXMm, pve.row.hubDiaAtRing],
      ['hubDiaAtWeld', f.weldDiaMm, pve.row.hubDiaAtWeld], ['raisedFaceDia', f.rfDiaMm, pve.row.raisedFaceDia],
      ['boltCircleDia', f.pcdMm, pve.row.boltCircleDia], ['gasketSealingId', g.landingIdMm, pve.row.spiralWoundId],
      ['gasketSealingOd', g.landingOdMm, pve.row.spiralWoundOd],
    ];
    const differs = [];
    let matched = 0;
    for (const [key, pinnedMm, pveIn] of pairs) {
      const pveMm = pveIn * IN;
      if (Math.abs(pveMm - pinnedMm) > DIM_TOLERANCE(pinnedMm)) differs.push({ dimension: key, pinnedMm, pveliteMm: round(pveMm, 2), deltaMm: round(pveMm - pinnedMm, 2) });
      else matched += 1;
    }
    if (pve.row.boltCount !== f.boltCount) differs.push({ dimension: 'boltCount', pinned: f.boltCount, pvelite: pve.row.boltCount });
    else matched += 1;
    if (Math.abs(pve.row.boltDia - npsNumber(f.boltSizeUnc)) > 1e-9) differs.push({ dimension: 'boltSize', pinned: f.boltSizeUnc, pveliteIn: pve.row.boltDia });
    else matched += 1;
    entry.pveliteDimensionCheck = { line: pve.line, compared: pairs.length + 2, matched, differs };
  } else {
    entry.pveliteDimensionCheck = { line: null, compared: 0, matched: 0, differs: [], note: 'PV Elite has no row for this class and size.' };
  }
  boltSizes.add(f.boltSizeUnc);
  rows.push(entry);
}

const boltRootAreaMm2 = {};
for (const size of [...boltSizes].sort((a, b) => npsNumber(a) - npsNumber(b))) {
  const d = npsNumber(size);
  const tema = boltTables.TEMA.get(d);
  const unc = boltTables.UNC.get(d);
  if (!tema || !unc) throw new Error(`BoltData.txt has no root area for ${size}.`);
  boltRootAreaMm2[size] = {
    TEMA: round(tema.in2 * IN2_TO_MM2, 2), UNC: round(unc.in2 * IN2_TO_MM2, 2),
    in2: { TEMA: tema.in2, UNC: unc.in2 }, lines: { TEMA: tema.line, UNC: unc.line },
  };
}

const out = {
  schema: 'flange-database-fill/v1',
  generatedBy: 'scripts/flange-database-fill-from-pvelite.mjs',
  sourceOrder: [
    'PV Elite data files supplied by the owner (18 Dec 2026)',
    `PipeComponentData pinned pipe rows (${pinned.sourceRepository} ${pinned.sourceCommit})`,
    'The owner\'s source workbook (not used: nothing was left unfilled for it)',
  ],
  sources: [dimsFile, boltFile, gasketFile].map(({ name, sha256 }) => ({ file: `PVelite data/${name}`, sha256, committed: false })),
  status: 'FILLED_FROM_OWNER_SUPPLIED_VENDOR_DATA_NOT_VERIFIED_AGAINST_CONTROLLED_EDITION',
  note: 'Fills only what the pinned rows lack. The pinned B16.5 geometry is never replaced; PV Elite differences are recorded per row.',
  boltRootAreaMm2,
  spiralWoundGasketFactors: gasketRows.map((g) => ({ ...g, file: gasketFile.name })),
  asmeGasketFactors: asmeGasketRows.map((g) => ({ ...g, file: gasketFile.name })),
  notFilled: [
    { item: 'Hub-to-ring fillet radius', reason: 'Not in the PV Elite files, and the PipeComponentData hub radius column is not a usable fillet radius; the placeholder rule (0.25 x ring thickness) stays.' },
    { item: 'Design pressure', reason: 'A design input, not a database value; PV Elite has the B16.5 (2009) pressure-temperature ratings, not used here.' },
    { item: 'NPS 3-1/2 flanges (7, still excluded)', reason: 'PV Elite\'s NPS 3-1/2 spiral wound gasket rows are larger than the raised face (e.g. Class 150: 101.6 to 162.1 mm on a 139.7 mm raised face), so they cannot fill the missing B16.20 rows.' },
  ],
  rows,
};

const filled = rows.filter((r) => r.filledBore);
const bySource = {};
for (const r of filled) bySource[r.filledBore.source] = (bySource[r.filledBore.source] ?? 0) + 1;
const byStatus = {};
for (const r of rows) byStatus[r.sourceBore.status] = (byStatus[r.sourceBore.status] ?? 0) + 1;
const differing = rows.filter((r) => r.pveliteDimensionCheck.differs.length);
console.log(`${rows.length} pinned rows. Source bore: ${JSON.stringify(byStatus)}.`);
console.log(`Filled bores: ${filled.length} ${JSON.stringify(bySource)}; worst STD cross-check ${Math.max(...filled.map((r) => Math.abs(r.filledBore.crossCheckDeltaMm ?? 0))).toFixed(3)} mm.`);
console.log(`Bolt sizes with root areas: ${Object.keys(boltRootAreaMm2).length}. Spiral wound gasket rows: ${gasketRows.map((g) => `${g.label} m ${g.m} y ${g.yPsi} psi`).join('; ')}. ASME gasket rows: ${asmeGasketRows.length}.`);
console.log(`PV Elite rows that differ from the pinned row in at least one dimension: ${differing.length} (no PV Elite row: ${rows.filter((r) => r.pveliteDimensionCheck.line === null).length}).`);
if (write) { fs.writeFileSync(OUT, `${JSON.stringify(out, null, 1)}\n`); console.log(`Wrote ${path.basename(OUT.pathname)}.`); }
