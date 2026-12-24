#!/usr/bin/env node
/**
 * Material table check (flange-material-table.js and its use on the flange
 * page). The repository holds no code values: gates 1 to 7 run on a made-up
 * table whose numbers are round test values, not ASME values. Gate 8 runs
 * only where the owner's table is on this computer (the shared project
 * folder, or the path in FLANGE_MATERIAL_TABLE); elsewhere, as in CI, it is
 * NOT_RUN.
 *
 * Gates:
 *   1 the table check takes a good table and refuses a wrong schema, a
 *     falling temperature, a row with no edition and a flange row whose
 *     modulus group is missing;
 *   2 allowables: the first value from the lowest temperature to the first
 *     column, linear between columns, nothing below the lowest temperature
 *     or above the last column, ksi to MPa at 6.89475728;
 *   3 moduli: linear between columns, the first value between -20 deg F and
 *     the first column (said so in the note), nothing below -20 deg F;
 *   4 size: the flange row by ring thickness and the bolting row by bolt
 *     diameter, minimum exclusive and maximum inclusive;
 *   5 the default takes the material table (owner choice 2026-12-18); with no
 *     table, or no material picked, the placeholders come back unchanged;
 *   6 order: a typed entry first, then (workbook set) the workbook's own
 *     tables, then the material table, then the placeholders; each value says
 *     where it came from with its table and edition;
 *   7 the page: loading a file fills the two material lists, picking a
 *     material changes the values, a bad file is refused with a message and
 *     changes nothing, Remove table goes back to the input set;
 *   8 the built-in table (and the owner's file, if present): spot values read back as loaded.
 * Usage: node scripts/flange-material-table-check.mjs
 */

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import {
  FLANGE_MATERIAL_TABLE_SCHEMA,
  materialPropertiesFromTable,
  validateFlangeMaterialTable,
} from '../src/workspace/flange-appendix2/flange-material-table.js';
import {
  INPUT_SOURCES,
  createFlangeAppendix2PanelModel,
} from '../src/workspace/flange-appendix2/flange-appendix2-panel-model.js';
import { mountFlangeAppendix2Panel } from '../src/workspace/flange-appendix2/flange-appendix2-accessory-panel.js';
import { DEFAULT_FLANGE_MATERIAL_TABLE } from '../src/workspace/flange-appendix2/flange-material-table-data.js';

const KSI = 6.89475728;
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));

// Made-up test table: round numbers, not code values.
const FAKE = Object.freeze({
  schema: FLANGE_MATERIAL_TABLE_SCHEMA,
  sourceFile: { name: 'made-up-test-table', sha256: '' },
  caveat: 'Test values only.',
  flange: [
    { id: 'TF-1', material: 'TEST-FLANGE', minIn: null, maxIn: 2, description: 'test Line 1', lowestF: -20, tempsF: [100, 200, 400], ksi: [10, 9, 7], table: 'Test table A', edition: 'test-1', modulusGroup: 'TEST-GROUP' },
    { id: 'TF-2', material: 'TEST-FLANGE', minIn: 2, maxIn: null, description: 'test Line 2', lowestF: -20, tempsF: [100, 200, 400], ksi: [8, 8, 6], table: 'Test table A', edition: 'test-1', modulusGroup: 'TEST-GROUP' },
  ],
  bolting: [
    { id: 'TB-1', material: 'TEST-BOLT', minIn: null, maxIn: 1, description: 'test Line 3', lowestF: -20, tempsF: [100, 300], ksi: [20, 16], table: 'Test table B', edition: 'test-1' },
    { id: 'TB-2', material: 'TEST-BOLT', minIn: 1, maxIn: 4, description: 'test Line 4', lowestF: -20, tempsF: [100, 300], ksi: [15, 13], table: 'Test table B', edition: 'test-1' },
  ],
  modulus: [
    { group: 'TEST-GROUP', description: 'test', tempsF: [70, 270], msi: [30, 28], table: 'Test table M', edition: 'test-1' },
  ],
  excludedRows: [],
});
const clone = (value) => JSON.parse(JSON.stringify(value));
const fToC = (f) => (f - 32) / 1.8;

const results = [];
async function gate(name, fn) {
  try {
    const detail = await fn();
    const status = detail?.notRun ? 'NOT_RUN' : 'PASS';
    results.push({ gate: name, status, detail: detail?.text ?? detail });
    console.log(`${status} ${name}: ${detail?.text ?? detail}`);
  } catch (error) {
    results.push({ gate: name, status: 'FAIL', detail: error.message });
    console.log(`FAIL ${name}: ${error.message}`);
  }
}
const lookup = (opts) => materialPropertiesFromTable(FAKE, {
  flangeMaterial: 'TEST-FLANGE', boltMaterial: 'TEST-BOLT', designTempC: fToC(300), ambientTempC: fToC(70),
  flangeThicknessMm: 25.4, boltDiameterIn: 0.75, ...opts,
});

await gate('1 the table check takes a good table and refuses bad ones', () => {
  validateFlangeMaterialTable(clone(FAKE));
  const bad = [
    ['schema', (t) => { t.schema = 'other/v1'; }],
    ['falling temperature', (t) => { t.flange[0].tempsF = [100, 90, 400]; }],
    ['no edition', (t) => { delete t.bolting[0].edition; }],
    ['missing modulus group', (t) => { t.flange[1].modulusGroup = 'NONE'; }],
  ];
  for (const [what, spoil] of bad) {
    const t = clone(FAKE);
    spoil(t);
    assert.throws(() => validateFlangeMaterialTable(t), Error, what);
  }
  return `good table taken; ${bad.map(([w]) => w).join(', ')} refused`;
});

await gate('2 allowables: first value down to the lowest temperature, linear, nothing outside', () => {
  const at = (f) => lookup({ designTempC: fToC(f) }).Sfo;
  assert.ok(near(at(-20).value, 10 * KSI, 1e-6) && near(at(50).value, 10 * KSI, 1e-6), 'first value from -20 to 100 deg F');
  assert.ok(near(at(150).value, 9.5 * KSI, 1e-6), 'linear 100..200');
  assert.ok(near(at(300).value, 8 * KSI, 1e-6), 'linear 200..400');
  assert.equal(at(-40).value, null, 'below the lowest temperature');
  assert.match(at(-40).note, /below the row's lowest temperature/);
  assert.equal(at(450).value, null, 'above the last column');
  assert.match(at(300).note, /Test table A Line 1, edition test-1/);
  const sb = lookup({ designTempC: fToC(200) }).Sb;
  assert.ok(near(sb.value, 18 * KSI, 1e-6), 'bolt linear');
  return `Sfo 10 ksi at -20 and 50 deg F, 9.5 at 150, 8 at 300; null at -40 and 450; Sb 18 ksi at 200 deg F`;
});

await gate('3 moduli: linear, the first value between -20 deg F and the first column, nothing below -20', () => {
  const e = (f) => lookup({ designTempC: fToC(f) }).Eop;
  assert.ok(near(e(170).value, 29e6 / 1000 * KSI, 1e-6), 'linear');
  const low = e(32);
  assert.ok(near(low.value, 30e3 * KSI, 1e-6), 'first value below 70 deg F');
  assert.match(low.note, /the 70 deg F value; the loaded table starts there/);
  assert.equal(e(-30).value, null);
  return `Eop 29e6 psi at 170 deg F, 30e6 at 32 deg F (noted), null at -30 deg F`;
});

await gate('4 size bands: min exclusive, max inclusive', () => {
  const s = (t, d) => lookup({ flangeThicknessMm: t * 25.4, boltDiameterIn: d, designTempC: fToC(100) });
  assert.ok(near(s(2, 1).Sfo.value, 10 * KSI, 1e-6), '2 in ring takes the up-to-2 row');
  assert.ok(near(s(2.01, 1).Sfo.value, 8 * KSI, 1e-6), 'above 2 in takes the next row');
  assert.ok(near(s(1, 1).Sb.value, 20 * KSI, 1e-6), '1 in bolt takes the up-to-1 row');
  assert.ok(near(s(1, 1.25).Sb.value, 15 * KSI, 1e-6), '1.25 in bolt takes the next row');
  const none = s(1, 5).Sb;
  assert.equal(none.value, null);
  assert.match(none.note, /no row for 5 in bolts/);
  return 'ring 2 / 2.01 in and bolt 1 / 1.25 / 5 in pick the right rows';
});

const strip = (model) => JSON.stringify({
  provenance: model.provenance.map(({ quantity, value, source }) => [quantity, value, source]),
  conditions: model.conditions,
});

// The page assumes no design pressure, so these cases enter one.
const P = '5.11';
const NO_TABLE = Object.freeze({ P, materialTable: null, tableFlangeMaterial: '', tableBoltMaterial: '' });

await gate('5 the default takes the table; no table, or no material picked, gives the input set as before', () => {
  const sourceOf = (model, q) => model.provenance.find((r) => r.quantity.startsWith(q)).source;
  const plain = createFlangeAppendix2PanelModel({ P });
  assert.ok(plain.ok, plain.error);
  assert.equal(sourceOf(plain, 'Flange allowable at design'), INPUT_SOURCES.REFERENCE_TABLE, 'default from the table');
  const noTable = createFlangeAppendix2PanelModel(NO_TABLE);
  const notPicked = createFlangeAppendix2PanelModel({ ...NO_TABLE, materialTable: clone(FAKE) });
  assert.equal(strip(notPicked), strip(noTable));
  for (const q of ['Bolt allowable at design', 'Flange allowable at ambient', 'Elastic modulus at design']) assert.equal(sourceOf(noTable, q), INPUT_SOURCES.PLACEHOLDER, q);
  const value = (q) => noTable.provenance.find((r) => r.quantity.startsWith(q)).value;
  assert.deepEqual([value('Bolt allowable at design'), value('Flange allowable at design'), value('Elastic modulus at design')], [172, 138, 200000]);
  for (const set of ['PLACEHOLDER', 'WORKBOOK_SOURCED']) {
    const a = createFlangeAppendix2PanelModel({ ...NO_TABLE, inputSet: set });
    const b = createFlangeAppendix2PanelModel({ ...NO_TABLE, inputSet: set, materialTable: clone(FAKE) });
    assert.equal(strip(b), strip(a), set);
  }
  return 'default Sfo from the table; with no table the placeholders 172 / 138 MPa and 200 GPa come back; a table with nothing picked changes nothing in either set';
});

await gate('6 typed entry > workbook table (workbook set) > material table > placeholder, each with its source', () => {
  const row = (model, quantity) => model.provenance.find((r) => r.quantity.startsWith(quantity));
  const base = { P, materialTable: clone(FAKE), tableFlangeMaterial: 'TEST-FLANGE', tableBoltMaterial: 'TEST-BOLT', designTemp: fToC(200), ambientTemp: fToC(100) };
  for (const set of ['PLACEHOLDER']) {
    const m = createFlangeAppendix2PanelModel({ ...base, inputSet: set });
    assert.ok(m.ok, m.error);
    for (const q of ['Bolt allowable at design', 'Bolt allowable at ambient', 'Flange allowable at design', 'Flange allowable at ambient', 'Elastic modulus at design', 'Elastic modulus at ambient']) {
      const r = row(m, q);
      assert.equal(r.source, INPUT_SOURCES.REFERENCE_TABLE, `${set} ${q}`);
      assert.match(r.note, /edition test-1, from the loaded table/, `${set} ${q} note`);
    }
    assert.ok(near(row(m, 'Bolt allowable at ambient').value, 15 * KSI, 1e-6), `${set} Sa (1 1/8 in bolts: the 1 to 4 in row)`);
    assert.ok(m.notices.some((n) => n.startsWith('Inputs from the flange material table')), `${set} notice`);
  }
  const typed = createFlangeAppendix2PanelModel({ ...base, overrides: { Sb: 150 } });
  assert.equal(row(typed, 'Bolt allowable at design').source, INPUT_SOURCES.OWNER_ENTRY);
  assert.equal(row(typed, 'Bolt allowable at design').value, 150);
  const workbook = createFlangeAppendix2PanelModel({ ...base, inputSet: 'WORKBOOK_SOURCED' });
  for (const q of ['Bolt allowable at design', 'Flange allowable at design', 'Elastic modulus at ambient']) {
    assert.equal(row(workbook, q).source, INPUT_SOURCES.WORKBOOK, `workbook set keeps its own ${q}`);
  }
  const boltOnly = createFlangeAppendix2PanelModel({ ...base, tableFlangeMaterial: '' });
  assert.equal(row(boltOnly, 'Flange allowable at design').source, INPUT_SOURCES.PLACEHOLDER, 'flange falls back to the placeholder');
  const hot = createFlangeAppendix2PanelModel({ ...base, designTemp: fToC(500) });
  // Owner choice 2026-12-23: a picked material past the end of its table is asked for, not given the placeholder.
  assert.ok(!hot.ok && hot.inputRequired, 'out of range is asked for');
  const asked = hot.required.find((r) => r.field === 'override:Sfo');
  assert.match(asked.reason, /above the row's last temperature/);
  const unknown = createFlangeAppendix2PanelModel({ ...base, tableBoltMaterial: 'NOT-THERE' });
  assert.ok(!unknown.ok && unknown.errorField === 'tableBoltMaterial');
  const broken = createFlangeAppendix2PanelModel({ materialTable: { schema: 'x' } });
  assert.ok(!broken.ok && broken.errorField === 'materialTable');
  return 'all six from the table in the placeholder set; the workbook set keeps its own tables; typed Sb wins; flange falls back to the placeholder with only a bolt picked; out of range is asked for with the reason; unknown material and bad table refused';
});

// Page: a small fake DOM, as in flange-page-ui-check.mjs.
class FakeDocument {
  constructor() { this.body = new FakeElement('body', this); }
  createElement(tag) { return new FakeElement(tag, this); }
  createElementNS(ns, tag) { return new FakeElement(tag, this); }
}
class FakeElement {
  constructor(tag, doc) {
    this.tagName = String(tag).toUpperCase(); this.ownerDocument = doc;
    this.dataset = {}; this.children = []; this.attributes = {}; this.style = {}; this.hidden = false; this.textContent = ''; this.value = ''; this.listeners = new Map();
  }
  append(...nodes) { for (const n of nodes) { n.parent = this; this.children.push(n); } }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((n) => n !== this); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, new Set()); this.listeners.get(type).add(fn); }
  removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
  async dispatch(type) { for (const fn of [...(this.listeners.get(type) ?? [])]) await fn({ type, target: this }); }
}
const all = (node, test, out = []) => { if (test(node)) out.push(node); for (const c of node.children ?? []) all(c, test, out); return out; };
const one = (node, test, what) => { const found = all(node, test); assert.equal(found.length, 1, `one ${what}, found ${found.length}`); return found[0]; };

await gate('7 the page loads a table, offers its materials, uses a pick, refuses a bad file, removes it', async () => {
  const doc = new FakeDocument();
  const host = doc.createElement('div');
  const panel = mountFlangeAppendix2Panel(host, { initialForm: { jointFea: 'OFF', ...NO_TABLE } });
  const before = strip(panel.getModel());
  const file = one(host, (n) => n.dataset.role === 'material-table-file', 'file input');
  const status = one(host, (n) => n.dataset.role === 'material-table-status', 'status');
  const flangeSelect = one(host, (n) => n.dataset.field === 'tableFlangeMaterial', 'flange select');
  const boltSelect = one(host, (n) => n.dataset.field === 'tableBoltMaterial', 'bolt select');
  assert.ok(flangeSelect.disabled && flangeSelect.parent.hidden, 'lists hidden until a table is loaded');
  assert.match(status.textContent, /No table: allowables and E come from the input set/);

  file.files = [{ name: 'broken.json', text: async () => '{ not json' }];
  await file.dispatch('change');
  const fileMessage = one(host, (n) => n.tagName === 'SMALL' && n.textContent.startsWith('broken.json was not loaded'), 'bad file message');
  assert.match(fileMessage.textContent, /not JSON/);
  assert.equal(panel.getForm().materialTable, null);

  file.files = [{ name: 'test.json', text: async () => JSON.stringify(FAKE) }];
  await file.dispatch('change');
  assert.ok(panel.getForm().materialTable, 'table loaded');
  assert.equal(strip(panel.getModel()), before, 'loading alone changes nothing');
  assert.deepEqual(flangeSelect.children.map((o) => o.value), ['', 'TEST-FLANGE']);
  assert.deepEqual(boltSelect.children.map((o) => o.value), ['', 'TEST-BOLT']);
  assert.match(status.textContent, /2 flange, 2 bolting and 1 modulus rows/);

  flangeSelect.value = 'TEST-FLANGE';
  await flangeSelect.dispatch('change');
  const sfa = panel.getModel().provenance.find((r) => r.quantity.startsWith('Flange allowable at ambient'));
  assert.equal(sfa.source, INPUT_SOURCES.REFERENCE_TABLE);
  const table = all(host, (n) => n.dataset.source === INPUT_SOURCES.REFERENCE_TABLE);
  assert.ok(table.length >= 4, 'provenance table shows the loaded-table rows');

  const remove = one(host, (n) => n.dataset.role === 'material-table-remove', 'remove button');
  await remove.dispatch('click');
  assert.equal(panel.getForm().materialTable, null);
  assert.equal(strip(panel.getModel()), before, 'removing goes back');
  panel.destroy();
  return 'bad file refused with a message; loading alone changes nothing; picks fill Sfo, Sfa, Eop, Eamb from the table; Remove table restores the input set';
});

await gate('8 the built-in table (and the owner\'s file, if present)', () => {
  const path = process.env.FLANGE_MATERIAL_TABLE ?? '/mnt/project-files/material-reference/flange-material-table.json';
  const fromFile = existsSync(path);
  const owner = validateFlangeMaterialTable(fromFile ? JSON.parse(readFileSync(path, 'utf8')) : DEFAULT_FLANGE_MATERIAL_TABLE);
  if (fromFile) assert.equal(owner.sourceFile.sha256, DEFAULT_FLANGE_MATERIAL_TABLE.sourceFile.sha256, 'owner file and built-in table come from the same reference file');
  const ksi = (material, bolt, f, opts = {}) => {
    const r = materialPropertiesFromTable(owner, { flangeMaterial: bolt ? null : material, boltMaterial: bolt ? material : null, designTempC: fToC(f), ambientTempC: fToC(f), flangeThicknessMm: 40, boltDiameterIn: 1, ...opts });
    return (bolt ? r.Sb : r.Sfo).value / KSI;
  };
  const flange = owner.flange.find((r) => /SA-105/.test(r.material))?.material;
  const bolt = owner.bolting.find((r) => /B7/.test(r.material))?.material;
  assert.ok(flange && bolt, 'SA-105 and B7 rows');
  assert.ok(near(ksi(flange, false, 100), 20, 1e-9), 'SA-105 20.0 at 100 deg F');
  assert.ok(near(ksi(flange, false, 650), 17.8, 1e-9), 'SA-105 17.8 at 650 deg F');
  assert.ok(near(ksi(bolt, true, 750), 23.6, 1e-9), 'B7 23.6 at 750 deg F');
  const group = owner.modulus.find((m) => /> ?0\.30|>0\.30/.test(m.group));
  assert.ok(group && near(group.msi[group.tempsF.indexOf(70)], 29.2, 1e-9), 'TM-1 C > 0.30 29.2 at 70 deg F');
  return `${fromFile ? path : 'built-in table'}: SA-105 20.0 ksi at 100 deg F and 17.8 at 650, B7 23.6 at 750, TM-1 ${group.group} 29.2 x 10^6 psi at 70`;
});

const failed = results.filter((r) => r.status === 'FAIL');
console.log(`\n${results.length - failed.length}/${results.length} not failed (${results.filter((r) => r.status === 'NOT_RUN').length} NOT_RUN)`);
process.exit(failed.length ? 1 : 0);
