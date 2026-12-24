#!/usr/bin/env node
/**
 * Checks the flange database fill (src/core/flange-axisymmetric/
 * flange-database-fill.json, made by scripts/flange-database-fill-from-pvelite.mjs):
 *
 *  1. Every pinned flange builds a profile with no bore typed in.
 *  2. Rows whose source bore fits keep it exactly (nothing that worked moves).
 *  3. Every filled bore records its source, file and line, is a Schedule STD
 *     bore within 0.5 mm of PipeComponentData's STD pipe ID, and leaves at
 *     least 1 mm of pipe wall; with the fill turned off those rows still throw.
 *  4. The PV Elite bolt root areas equal the workbook tables (TEMA and UNC) and
 *     the two placeholder values; the PV Elite spiral wound m and y equal the
 *     workbook's gasket rows.
 *  5. The flange page model runs for every pinned flange with only a design
 *     pressure typed, under both input sets, and labels each filled value.
 *
 * Prints the PV Elite dimension differences it records (the pinned value is
 * kept for each). Exit 1 on any failure.
 */
import {
  BORE_SOURCES,
  PLACEHOLDER_INPUTS,
  WORKBOOK_BOLT_ROOT_AREA_MM2,
  WORKBOOK_GASKET_FACTORS,
  databaseBoltRootAreaMm2,
  flangeDatabaseFill,
  flangeDatabaseFillSource,
  flangeProfileFromPinnedRows,
  pinnedStandardIds,
} from '../src/core/flange-axisymmetric/index.js';
import { INPUT_SOURCES, createFlangeAppendix2PanelModel, defaultFlangeAppendix2Form } from '../src/workspace/flange-appendix2/flange-appendix2-panel-model.js';

const failures = [];
const fail = (where, message) => { failures.push(`${where}: ${message}`); console.log(`FAIL ${where}: ${message}`); };
const gate = (name, ok, detail) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); if (!ok) failures.push(name); };

const ids = pinnedStandardIds();
const filledSources = new Set([BORE_SOURCES.DATABASE_FILL_PVELITE, BORE_SOURCES.DATABASE_FILL_PIPECOMPONENTDATA]);

// 1-3. Profiles and bores.
let built = 0; let kept = 0; let filled = 0; let stillThrowWithoutFill = 0; let worstStd = 0;
const filledBySource = {};
for (const id of ids) {
  const record = flangeDatabaseFill(id);
  let profile;
  try { profile = flangeProfileFromPinnedRows(id); built += 1; } catch (error) { fail(id, `no profile: ${error.message}`); continue; }
  if (record.sourceBore.status === 'USABLE') {
    if (record.filledBore) fail(id, 'usable source bore has a fill record');
    if (profile.boreSource !== BORE_SOURCES.SOURCE_LONG_NECK_ID || profile.bore !== Number(record.sourceBore.value)) fail(id, `source bore changed to ${profile.bore} (${profile.boreSource})`);
    else kept += 1;
    continue;
  }
  const fill = record.filledBore;
  if (!fill) { fail(id, `source bore ${record.sourceBore.status} but no fill`); continue; }
  if (!filledSources.has(profile.boreSource) || profile.boreSource !== fill.source || profile.bore !== fill.boreMm) fail(id, `profile bore ${profile.bore} (${profile.boreSource}) is not the fill ${fill.boreMm} (${fill.source})`);
  if (!(fill.file && Number.isInteger(fill.line) && fill.sourceValue && fill.schedule === 'STD')) fail(id, 'fill lacks file, line, source value or schedule');
  if (!(Math.abs(fill.crossCheckDeltaMm) <= 0.5)) fail(id, `fill differs from the STD pipe ID by ${fill.crossCheckDeltaMm} mm`);
  if (!((profile.hubDiaAtWeld - profile.bore) / 2 >= 1)) fail(id, 'pipe wall under 1 mm');
  if (!profile.conventions.some((c) => c.includes(fill.file) && c.includes('Schedule STD'))) fail(id, 'profile conventions do not name the fill');
  worstStd = Math.max(worstStd, Math.abs(fill.crossCheckDeltaMm));
  filledBySource[fill.source] = (filledBySource[fill.source] ?? 0) + 1;
  filled += 1;
  try { flangeProfileFromPinnedRows(id, { fillBore: false }); fail(id, 'builds with the fill turned off, so the fill was not needed'); } catch { stillThrowWithoutFill += 1; }
}
gate('1  every pinned flange builds with no bore typed', built === ids.length, `${built}/${ids.length}`);
gate('2  usable source bores unchanged', kept + filled === ids.length && failures.length === 0, `${kept} kept`);
gate('3  filled bores recorded, STD, within 0.5 mm of PipeComponentData STD, wall >= 1 mm', filled === stillThrowWithoutFill,
  `${filled} filled ${JSON.stringify(filledBySource)}; worst STD difference ${worstStd.toFixed(2)} mm; ${stillThrowWithoutFill} still throw with the fill off`);

// 4. Bolt root areas and gasket factors against the workbook and placeholders.
const boltSizes = [...new Set(ids.map((id) => flangeProfileFromPinnedRows(id).boltSize))];
let areaDiffs = 0;
for (const size of boltSizes) {
  for (const series of ['TEMA', 'UNC']) {
    const db = databaseBoltRootAreaMm2(size, series);
    const wb = WORKBOOK_BOLT_ROOT_AREA_MM2[series][size];
    if (!(Number.isFinite(db) && Math.abs(db - wb) <= 0.01)) { areaDiffs += 1; fail(`root area ${size} ${series}`, `database ${db} vs workbook ${wb}`); }
  }
}
for (const size of ['0+5/8', '1+1/8']) {
  if (!(Math.abs(databaseBoltRootAreaMm2(size, 'TEMA') - PLACEHOLDER_INPUTS.boltRootArea[size]) <= 0.05)) { areaDiffs += 1; fail(`root area ${size}`, 'differs from the placeholder'); }
}
gate('4a PV Elite root areas equal the workbook tables and the two placeholders', areaDiffs === 0, `${boltSizes.length} bolt sizes x 2 series`);
const sw = flangeDatabaseFillSource().spiralWoundGasketFactors;
const carbon = sw.find((g) => /carbon/i.test(g.label));
const monel = sw.find((g) => /monel/i.test(g.label));
const wbC = WORKBOOK_GASKET_FACTORS.SPIRAL_WOUND_CARBON_FILLED;
const wbM = WORKBOOK_GASKET_FACTORS.SPIRAL_WOUND_MONEL_NICKEL;
gate('4b PV Elite spiral wound m, y equal the workbook rows', carbon.m === wbC.m && monel.m === wbM.m
  && Math.abs(carbon.yMpa - wbC.y) / wbC.y < 0.002 && Math.abs(monel.yMpa - wbM.y) / wbM.y < 0.002,
`carbon ${carbon.m} / ${carbon.yMpa} MPa vs ${wbC.m} / ${wbC.y}; Monel ${monel.m} / ${monel.yMpa} vs ${wbM.m} / ${wbM.y}`);

// 5. The page model for every flange, both input sets, design pressure typed only. The material
// table has no SA-193 B7 row over 2.5 in, so the flanges with larger bolts ask for Sb and Sa.
const asksForBoltAllowables = new Set();
let modelRuns = 0; let labelledBores = 0; let labelledAreas = 0;
for (const id of ids) {
  for (const inputSet of ['PLACEHOLDER', 'WORKBOOK_SOURCED']) {
    const form = { ...defaultFlangeAppendix2Form(), referenceId: id, inputSet, P: 1, feaRigidity: 'OFF', jointFea: 'OFF' };
    let model;
    try { model = createFlangeAppendix2PanelModel(form); } catch (error) { fail(`${id} ${inputSet}`, error.message); continue; }
    if (!model.ok && model.inputRequired) {
      const asked = model.required.filter((r) => r.reason);
      if (asked.map((r) => r.field).join() !== 'override:Sb,override:Sa' || !asked.every((r) => /no row for (2\.75|3|3\.5) in bolts/.test(r.reason))) fail(`${id} ${inputSet}`, `asks for ${model.error}`);
      asksForBoltAllowables.add(id);
      model = createFlangeAppendix2PanelModel({ ...form, overrides: { Sb: 100, Sa: 100 } });
    }
    if (!model.ok) { fail(`${id} ${inputSet}`, model.error); continue; }
    modelRuns += 1;
    const bore = model.provenance.find((p) => p.quantity === 'Bore B');
    const area = model.provenance.find((p) => p.quantity === 'Bolt root area per bolt');
    if (flangeDatabaseFill(id).filledBore) {
      if (bore.source === INPUT_SOURCES.DATABASE_FILL && /line \d+/.test(bore.note)) labelledBores += 1;
      else fail(`${id} ${inputSet}`, `bore labelled ${bore.source}`);
    }
    if (area.source === INPUT_SOURCES.DATABASE_FILL) labelledAreas += 1;
  }
}
gate('5  page model runs for every flange with only P typed, both input sets', modelRuns === 2 * ids.length,
  `${modelRuns}/${2 * ids.length} runs; ${labelledBores} filled bores and ${labelledAreas} filled root areas labelled as database fill`);
gate('5a only the flanges with B7 bolts over 2.5 in ask for Sb and Sa', [...asksForBoltAllowables].sort().join() === 'WN-RF-NPS12-CL2500,WN-RF-NPS18-CL1500,WN-RF-NPS20-CL1500,WN-RF-NPS24-CL1500',
  [...asksForBoltAllowables].join(', '));

// The screenshot case, with the FEA rigidity left on AUTO.
try {
  const model = createFlangeAppendix2PanelModel({ ...defaultFlangeAppendix2Form(), referenceId: 'WN-RF-NPS24-CL150', P: 1.96, jointFea: 'OFF' });
  const bore = model.provenance.find((p) => p.quantity === 'Bore B');
  gate('5b WN-RF-NPS24-CL150 (refused before) runs with the FEA rigidity on AUTO', Number.isFinite(bore.value), `bore ${bore.value} mm, ${bore.note}`);
} catch (error) { gate('5b WN-RF-NPS24-CL150 runs', false, error.message); }

// Record: PV Elite dimension differences (pinned value kept).
const tally = {};
for (const id of ids) for (const d of flangeDatabaseFill(id).pveliteDimensionCheck.differs) (tally[d.dimension] ??= []).push(id.replace('WN-RF-', ''));
console.log('\nPV Elite dimensions that differ from the pinned B16.5 row (pinned value kept; > max(1 mm, 2%)):');
for (const [dim, list] of Object.entries(tally).sort((a, b) => b[1].length - a[1].length)) console.log(`  ${dim.padEnd(16)} ${String(list.length).padStart(3)}  ${list.join(' ')}`);
console.log(`\nNot filled: ${flangeDatabaseFillSource().notFilled.map((n) => n.item).join('; ')}.`);
console.log(`\n${failures.length === 0 ? 'PASS' : 'FAIL'}  flange database fill; ${failures.length} failures`);
process.exit(failures.length === 0 ? 0 : 1);
