#!/usr/bin/env node
/**
 * Flange page UI check (UI only; no solver, default or result change):
 *   1 the verdict beside the drawing shows the hand pass or fail and the governing check;
 *   2 every check row links to an explanation, and each explanation has what, failure, equation, code and ratio;
 *   3 the FEA scope panel says what the joint FEA models, checks and leaves out;
 *   4 an input error marks its own box, keeps the last results greyed and draws the newly chosen flange;
 *   5 the joint FEA bolt check compares the FEA bolt stress with the hand bolt allowables, and the hand rows are unchanged;
 *   6 the drawing colours entered and row values and hatches the section;
 *   7 every hand and joint FEA value that rests on a placeholder, assumption or simplification carries a numbered mark, listed above its table and in the verdict;
 *   8 the sourced joint data: the EN 13555 rows as published, the bolt length from the joint stack, the default still the placeholders, and no hand row changed;
 *   9 the limits follow the inputs: sourced data turns placeholders into assumptions, Me adds its own limit, bolt-up bolt values rest on the inputs only;
 *  11 the default takes Sa, Sb, Sfa, Sfo, Eamb and Eop from the flange material table (owner choice
 *     2026-12-18), marked as not checked against the licensed ASME copy; no table gives the placeholders again;
 *  10 the bolt root area comes from the database for every bolt size and m and y from the chosen Table 2-5.1 gasket row, each with its source; the workbook set keeps its own.
 *  12 the external load card: J, NC-3658.3 and Kellogg rows with sources, numbered limits, the
 *     joint FEA beside each row, the verdict line, and explanations for the new checks.
 *  13 the record's equations: each printed equation, evaluated as printed, gives the calculation's value
 *     for every flange, and each clause is one the validation record or the page already gives;
 *  14 the record page: it waits for the inputs and the joint FEA, and says what the page says.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mountFlangeAppendix2Panel } from '../src/workspace/flange-appendix2/flange-appendix2-accessory-panel.js';
import { createFlangeAppendix2PanelModel } from '../src/workspace/flange-appendix2/flange-appendix2-panel-model.js';
import { createFlangeJointRunner } from '../src/workspace/flange-appendix2/flange-joint-run.js';
import { FLANGE_FEA_SCOPE, FLANGE_MECHANISMS, mechanismFigure } from '../src/workspace/flange-appendix2/flange-mechanisms.js';
import { flangeSketchScene } from '../src/workspace/flange-appendix2/flange-sketch.js';
import { flangeRecordSteps, substituted } from '../src/workspace/flange-appendix2/flange-record-steps.js';
import { renderScene } from '../src/workspace/sketch-kit/render-svg.js';
import { SOURCED_SPIRAL_WOUND_GASKET, sourcedBoltLength } from '../src/workspace/flange-appendix2/flange-joint-data.js';
import { boltNominalDiameterMm, databaseBoltRootAreaMm2, flangeDatabaseFillSource, flangeProfileFromPinnedRows } from '../src/core/flange-axisymmetric/index.js';
import { DEFAULT_GASKET_ROW, GASKET_TABLE_ROWS, gasketTableRow } from '../src/workspace/flange-appendix2/flange-gasket-table.js';
import { defaultFlangeAppendix2Form, flangeAppendix2FlangeChoices } from '../src/workspace/flange-appendix2/flange-appendix2-panel-model.js';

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
  dispatch(type) { for (const fn of [...(this.listeners.get(type) ?? [])]) fn({ type, target: this }); }
}
const all = (node, test, out = []) => { if (test(node)) out.push(node); for (const c of node.children ?? []) all(c, test, out); return out; };
const one = (node, test, what) => { const found = all(node, test); assert.equal(found.length, 1, `one ${what}, found ${found.length}`); return found[0]; };
const role = (node, r) => one(node, (n) => n.dataset.role === r, r);
const textOf = (n) => [n.textContent, ...n.children.map(textOf)].join(' ');

const results = [];
async function gate(name, fn) {
  try { const detail = await fn(); results.push({ gate: name, status: 'PASS', detail }); console.log(`PASS ${name}: ${detail}`); }
  catch (error) { results.push({ gate: name, status: 'FAIL', detail: error.message }); console.log(`FAIL ${name}: ${error.message}`); }
}

const doc = new FakeDocument();
const host = doc.createElement('div');
const runner = createFlangeJointRunner({ mode: 'inline' });
const panel = mountFlangeAppendix2Panel(host, { jointRunner: runner });
await panel.whenJointSettled();

await gate('0 the page opens asking for the design pressure and the flange yield, and assumes neither', async () => {
  const m = panel.getModel();
  assert.equal(m.ok, false);
  assert.equal(m.inputRequired, true);
  assert.deepEqual(m.required.map((r) => r.field), ['P', 'Sy']);
  assert.equal(panel.getForm().P, '');
  assert.equal(panel.getForm().Sy, '');
  const v = role(host, 'flange-verdict');
  assert.equal(v.dataset.state, 'REQUIRED');
  assert.match(textOf(v), /Input required .*Enter the design pressure P/);
  assert.match(textOf(v), /Joint FEA: waits for the inputs marked INPUT_REQUIRED/);
  assert.equal(panel.getJointState().status, 'NO_INPUT', 'the joint FEA does not run');
  const boxOf = (field) => one(host, (n) => n.className === 'fa2-field' && all(n, (c) => c.dataset.field === field).length === 1, `${field} box`);
  const sourceOf = (field) => one(boxOf(field), (n) => n.dataset.role === 'flange-field-source', `${field} source`);
  for (const field of ['P', 'Sy']) {
    assert.equal(boxOf(field).dataset.source, 'REQUIRED');
    assert.match(sourceOf(field).textContent, /^INPUT_REQUIRED: /);
    assert.equal(sourceOf(field).hidden, false);
  }
  assert.equal(all(host, (n) => n.dataset.invalid === 'true').length, 0, 'a blank box is not a wrong entry');
  // Filled boxes say from where, before any pressure is entered.
  assert.match(sourceOf('ratingPressure').textContent, /^4\.61 MPa: B16\.5 rating table/);
  assert.match(sourceOf('override:Sfo').textContent, /^137\.9 MPa: flange material table/);
  assert.match(sourceOf('designTemp').textContent, /Starting value, not entered/);
  // No flange gets a pressure from the page.
  for (const referenceId of flangeAppendix2FlangeChoices()) {
    const blank = createFlangeAppendix2PanelModel({ referenceId });
    assert.ok(!blank.ok && blank.inputRequired && blank.errorField === 'P', `${referenceId} asks for P`);
  }
  // A wrong entry elsewhere is still reported while P is blank.
  const wrong = createFlangeAppendix2PanelModel({ Fa: 'abc' });
  assert.ok(!wrong.ok && !wrong.inputRequired && wrong.errorField === 'Fa');
  assert.deepEqual(wrong.required.map((r) => r.field), ['P']);
  // A replaced value is marked, with what it replaces.
  panel.setForm({ overrides: { Sfo: '100' } });
  assert.equal(boxOf('override:Sfo').dataset.source, 'ENTERED');
  assert.match(sourceOf('override:Sfo').textContent, /Entered here, replaces 137\.9 MPa/);
  panel.setForm({ overrides: {}, P: '5.11' });
  await panel.whenJointSettled();
  assert.equal(boxOf('P').dataset.source, 'NONE');
  assert.equal(boxOf('Sy').dataset.source, 'REQUIRED', 'Sy is still asked for');
  return `P and Sy marked INPUT_REQUIRED, no result and no FEA run; ${flangeAppendix2FlangeChoices().length} flanges ask for P; filled boxes name their source; an override says what it replaces`;
});

await gate('1 the verdict shows pass or fail and the governing check', () => {
  const v = role(host, 'flange-verdict');
  const model = panel.getModel();
  const pass = model.conditions.every((c) => c.pass);
  assert.equal(v.dataset.state, pass ? 'PASS' : 'FAIL');
  assert.match(textOf(v), /Governing: .*ratio \d/);
  assert.match(textOf(v), /Joint FEA: bolt stress (passes|fails)/);
  return `${v.dataset.state}; ${textOf(v).replace(/\s+/g, ' ').trim()}`;
});

await gate('2 every check links to its explanation, and each explanation is complete', () => {
  const ids = new Set(FLANGE_MECHANISMS.map((m) => m.id));
  for (const id of ['SH', 'SR', 'ST', 'SA', 'boltStress', 'J', 'feaBolt', 'gasket']) assert.ok(ids.has(id), `explanation for ${id}`);
  for (const m of FLANGE_MECHANISMS) {
    for (const k of ['title', 'checks', 'failure', 'equation', 'clause', 'ratio']) assert.ok(m[k]?.length > 10, `${m.id} ${k}`);
    assert.match(mechanismFigure(m.id), /^<svg [^>]*viewBox/);
  }
  const box = role(host, 'flange-mechanisms');
  for (const id of ids) one(box, (n) => n.dataset.mechanism === id, `article ${id}`);
  const links = all(host, (n) => n.tagName === 'A' && /^#fa2-mech-/.test(n.attributes.href ?? ''));
  for (const row of panel.getModel().conditions.flatMap((c) => c.rows)) assert.ok(links.some((a) => a.attributes.href === `#fa2-mech-${row.id}`), `link for ${row.id}`);
  return `${ids.size} explanations with figures; ${links.length} links from the result rows`;
});

await gate('3 the FEA scope panel answers what the FEA models and checks', () => {
  const s = role(host, 'flange-joint-scope');
  const t = textOf(s);
  assert.match(t, /whole flange, all the way round/);
  assert.match(t, /Not modelled/);
  assert.match(t, /Individual bolts and holes/);
  assert.match(t, /Bolt stress at bolt-up and operating/);
  return `${FLANGE_FEA_SCOPE.models.length} modelled, ${FLANGE_FEA_SCOPE.checks.length} checked, ${FLANGE_FEA_SCOPE.notModelled.length} not modelled`;
});

await gate('4 a blank pressure or an input error marks its box, greys the last results and draws the new flange', () => {
  const before = panel.getModel().referenceId;
  panel.setForm({ referenceId: 'WN-RF-NPS4-CL300', P: '' });
  const m = panel.getModel();
  assert.equal(m.ok, false);
  assert.equal(m.errorField, 'P');
  assert.equal(m.profile.referenceId, 'WN-RF-NPS4-CL300');
  const bad = all(host, (n) => n.dataset.source === 'REQUIRED' && all(n, (c) => c.dataset.field === 'P').length === 1);
  assert.equal(bad.length, 1, 'the P box is marked');
  assert.match(textOf(bad[0]), /INPUT_REQUIRED: every check waits for this/);
  assert.match(textOf(role(host, 'flange-appendix2-error')), /design pressure/);
  const stale = one(host, (n) => n.dataset.stale === 'true', 'out of date results');
  assert.match(textOf(stale), new RegExp(`Out of date: .*${before}`));
  assert.equal(role(host, 'flange-verdict').dataset.state, 'REQUIRED');
  assert.match(panel.sketchScene().title, /NPS4-CL300/);
  panel.setForm({ P: 'abc' });
  assert.equal(role(host, 'flange-verdict').dataset.state, 'ERROR');
  const wrong = all(host, (n) => n.dataset.invalid === 'true');
  assert.equal(wrong.length, 1);
  assert.ok(all(wrong[0], (n) => n.dataset.field === 'P').length === 1, 'the wrong P is marked');
  assert.match(textOf(wrong[0]), /Design pressure must be a number/);
  panel.setForm({ P: '5' });
  assert.equal(panel.getModel().ok, true);
  assert.equal(all(host, (n) => n.dataset.invalid === 'true').length, 0, 'mark cleared');
  return `P box marked, ${before} results greyed, drawing shows NPS4-CL300; cleared once P is entered`;
});

await gate('5 the joint FEA bolt check uses the hand bolt allowables and changes no hand row', async () => {
  await panel.whenJointSettled();
  const j = panel.getJointState();
  assert.equal(j.status, 'DONE');
  const m = panel.getModel();
  const allowed = (id) => m.conditions.find((c) => c.id === id).rows.find((r) => r.id === 'boltStress').allowed;
  const t = role(host, 'flange-joint-bolt-check');
  const rows = all(t, (n) => n.tagName === 'TR' && n.dataset.row);
  assert.deepEqual(rows.map((r) => r.dataset.row), ['BOLT_UP', 'OPERATING']);
  for (const [row, step, cond] of [[rows[0], 'BOLT_UP', 'seating'], [rows[1], 'OPERATING', 'operating']]) {
    const value = Number(one(row, (n) => n.dataset.value !== undefined, 'value').dataset.value);
    assert.equal(value, j.result[step].boltStress);
    const pass = one(row, (n) => n.dataset.pass !== undefined, 'pass').dataset.pass === 'true';
    assert.equal(pass, j.result[step].boltStress <= allowed(cond));
  }
  const fresh = createFlangeAppendix2PanelModel(panel.getForm());
  assert.deepEqual(m.conditions.map((c) => c.rows.map((r) => [r.id, r.actual, r.pass])), fresh.conditions.map((c) => c.rows.map((r) => [r.id, r.actual, r.pass])));
  return `bolt-up ${j.result.BOLT_UP.boltStress.toFixed(1)} / ${allowed('seating').toFixed(1)}, operating ${j.result.OPERATING.boltStress.toFixed(1)} / ${allowed('operating').toFixed(1)} MPa`;
});

await gate('6 the drawing colours entered and row values and hatches the section', () => {
  const m = createFlangeAppendix2PanelModel({ P: '5.11', dimensions: { flangeThickness: '52' } });
  const svg = renderScene(flangeSketchScene({ profile: m.profile, editedKeys: ['flangeThickness'], form: m.form }), { interactive: true });
  assert.match(svg, /data-tone="entered"><title>Flange thickness/);
  assert.match(svg, /data-tone="row">/);
  assert.match(svg, /data-tone="bore">/);
  const scene = flangeSketchScene({ profile: m.profile, editedKeys: [], form: m.form });
  assert.ok(scene.items.some((i) => i.id === 'hatch' && (i.d.match(/M /g) ?? []).length > 10), 'hatch lines');
  role(host, 'flange-sketch-legend');
  return 'entered blue, row grey, bore grey, section hatched, legend shown';
});

await gate('6a a picked material with no table value at the design temperature is asked for, not filled in', async () => {
  const before = panel.getForm();
  const overridesFold = one(host, (n) => n.tagName === 'DETAILS' && all(n, (c) => c.dataset.field === 'override:Sfo').length === 1, 'optional entries');
  overridesFold.open = false;
  // 426 C is inside the table (it ends at 800 F, 426.7 C); 430 C is past it.
  panel.setForm({ P: '2', designTemp: '426', overrides: {}, dimensions: {}, referenceId: 'WN-RF-NPS12-CL300', bore: '', inputSet: 'PLACEHOLDER' });
  assert.ok(panel.getModel().ok, panel.getModel().error);
  panel.setForm({ designTemp: '430' });
  const m = panel.getModel();
  assert.equal(m.ok, false);
  assert.equal(m.inputRequired, true);
  assert.deepEqual(m.required.filter((r) => r.reason).map((r) => r.field), ['override:Sb', 'override:Sfo', 'override:Eop']);
  assert.match(m.error, /Sb, .*Sfo and .*Eop .*the material table has no value here.*Nothing is calculated without them/);
  assert.equal(overridesFold.open, true, 'the section with the boxes opens');
  const box = one(host, (n) => n.className === 'fa2-field' && all(n, (c) => c.dataset.field === 'override:Sfo').length === 1, 'Sfo box');
  assert.match(textOf(box), /INPUT_REQUIRED: SA-105 at 430 deg C .*above the row's last temperature/);
  assert.equal(role(host, 'flange-verdict').dataset.state, 'REQUIRED');
  assert.equal(panel.getJointState().status, 'NO_INPUT');
  // Each typed value is taken off the list; with all three the page calculates, with no stand-in.
  panel.setForm({ overrides: { Sfo: '80', Sb: '140' } });
  assert.deepEqual(panel.getModel().required.filter((r) => r.reason).map((r) => r.field), ['override:Eop']);
  panel.setForm({ overrides: { Sfo: '80', Sb: '140', Eop: '165000' } });
  const done = panel.getModel();
  assert.ok(done.ok, done.error);
  assert.equal(done.usesPlaceholders, false);
  assert.equal(done.input.allowables.Sfo, 80);
  // The workbook set asks too, and a blank pressure is listed with them.
  for (const inputSet of ['PLACEHOLDER', 'WORKBOOK_SOURCED']) {
    const hot = createFlangeAppendix2PanelModel({ inputSet, designTemp: '700', feaRigidity: 'OFF' });
    assert.ok(!hot.ok && hot.inputRequired, inputSet);
    assert.deepEqual(hot.required.slice(0, 4).map((r) => r.field), ['P', 'override:Sb', 'override:Sfo', 'override:Eop'], inputSet);
  }
  panel.setForm({ ...before });
  await panel.whenJointSettled();
  return 'SA-105 / B7: 426 C fills from the table, 430 C asks for Sb, Sfo and Eop and calculates nothing; typed values are used';
});

const marksIn = (node) => all(node, (n) => n.className === 'fa2-mark');
const limitIds = (r) => all(role(host, r), (n) => n.tagName === 'LI').map((n) => n.attributes.id.replace(/^fa2-limit-(hand|joint)-/, ''));

await gate('7 every value resting on a limit carries a numbered mark, listed above its table and in the verdict', async () => {
  // Placeholder inputs (no material table), so every kind of limit shows; gate 11 checks the table default.
  panel.setForm({ materialTable: null, tableFlangeMaterial: '', tableBoltMaterial: '' });
  await panel.whenJointSettled();
  assert.deepEqual(limitIds('flange-appendix2-limits'), ['inputs']);
  for (const condition of all(host, (n) => n.dataset.role === 'flange-appendix2-condition')) {
    for (const row of all(condition, (n) => n.tagName === 'TR' && n.dataset.row)) {
      const value = one(row, (n) => n.dataset.value !== undefined, 'value');
      assert.deepEqual(marksIn(value).map((n) => [n.textContent, n.dataset.kind]), [['1', 'placeholder']], `hand row ${row.dataset.row}`);
      assert.match(marksIn(value)[0].attributes.href, /#fa2-limit-hand-inputs/);
    }
  }
  assert.deepEqual(limitIds('flange-joint-limits'), ['inputs', 'gasket', 'bolt', 'ring', 'thermal']);
  const summary = role(host, 'flange-joint-summary');
  for (const row of all(summary, (n) => n.tagName === 'TR' && n.dataset.row)) {
    const cells = all(row, (n) => n.dataset.value !== undefined);
    assert.equal(cells.length, 2);
    for (const cell of cells) assert.ok(marksIn(cell).length >= 1, `marks on ${row.dataset.row}`);
  }
  const v = role(host, 'flange-verdict-limits');
  assert.equal(v.hidden, false);
  assert.match(v.textContent, /^Approximate: the hand check uses placeholder inputs; the joint FEA gasket curve is one supplier's test at 23 C; the FEA is simplified \(bolts as one ring, no temperature\)/);
  assert.deepEqual(all(role(host, 'flange-joint-limits'), (n) => n.tagName === 'LI').map((n) => n.dataset.kind), ['placeholder', 'assumed', 'assumed', 'simplified', 'simplified']);
  assert.equal(role(host, 'flange-verdict').dataset.approximate, 'true');
  const total = marksIn(host).length;
  return `hand limit 1 on every check value, joint limits 1-5 (gasket and bolt assumed), ${total} marks, verdict says approximate`;
});

await gate('8 sourced joint data: EN 13555 rows as published, bolt length from the stack, sourced is the default, placeholder still an option, no hand row changed', async () => {
  const g = SOURCED_SPIRAL_WOUND_GASKET;
  assert.deepEqual(g.loading.find(([, q]) => q === 100), [0.784, 100]);
  assert.deepEqual(g.unloadingSlope.find(([q]) => q === 100), [100, 1285.1]);
  assert.deepEqual(g.loading.at(-1), [1.225, 200]);
  const cl600 = flangeProfileFromPinnedRows('WN-RF-NPS12-CL600', {});
  const stack = sourcedBoltLength(cl600, boltNominalDiameterMm(cl600.boltSize));
  assert.equal(stack.grip.toFixed(1), (2 * (66.7 + 7) + 3.3).toFixed(1));
  assert.equal(stack.effectiveLength.toFixed(2), (stack.grip + 31.75 - 25.4 / 64).toFixed(2));
  assert.equal(panel.getForm().jointData, 'SOURCED');
  const after = panel.getJointState().result;
  assert.equal(after.jointData, 'SOURCED');
  const handBefore = panel.getModel().conditions.map((c) => c.rows.map((r) => [r.id, r.actual, r.pass]));
  panel.setForm({ jointData: 'PLACEHOLDER' });
  await panel.whenJointSettled();
  const before = panel.getJointState().result;
  assert.equal(before.jointData, 'PLACEHOLDER');
  assert.deepEqual(panel.getModel().conditions.map((c) => c.rows.map((r) => [r.id, r.actual, r.pass])), handBefore);
  assert.equal(after.BOLT_UP.boltStress, before.BOLT_UP.boltStress, 'bolt-up is force controlled');
  const change = Math.abs(after.OPERATING.boltStress / before.OPERATING.boltStress - 1);
  assert.ok(change < 0.05, `operating bolt stress moved ${change}`);
  panel.setForm({ jointData: 'SOURCED' });
  await panel.whenJointSettled();
  return `CL600 stack ${stack.effectiveLength.toFixed(1)} mm; ${panel.getModel().referenceId} operating bolt stress placeholder ${before.OPERATING.boltStress.toFixed(1)} -> sourced default ${after.OPERATING.boltStress.toFixed(1)} MPa; hand rows unchanged`;
});

await gate('9 the limits follow the inputs: sourced data is assumed, Me adds its limit, bolt-up bolt values rest on the inputs only', async () => {
  assert.deepEqual(limitIds('flange-joint-limits'), ['inputs', 'gasket', 'bolt', 'ring', 'thermal']);
  const kinds = all(role(host, 'flange-joint-limits'), (n) => n.tagName === 'LI').map((n) => n.dataset.kind);
  assert.deepEqual(kinds, ['placeholder', 'assumed', 'assumed', 'simplified', 'simplified']);
  panel.setForm({ Me: '50000' });
  await panel.whenJointSettled();
  assert.deepEqual(limitIds('flange-joint-limits'), ['inputs', 'gasket', 'bolt', 'ring', 'thermal', 'moment']);
  assert.match(role(host, 'flange-verdict-limits').textContent, /Me pulled evenly all round/);
  const rows = all(role(host, 'flange-joint-bolt-check'), (n) => n.tagName === 'TR' && n.dataset.row);
  const markNumbers = (row) => marksIn(one(row, (n) => n.dataset.value !== undefined, 'value')).map((n) => n.textContent);
  assert.deepEqual(markNumbers(rows[0]), ['1']);
  assert.deepEqual(markNumbers(rows[1]), ['1', '2', '3', '5', '6']);
  panel.setForm({ Me: '0', jointData: 'PLACEHOLDER', referenceId: 'WN-RF-NPS12-CL600', P: '10' });
  await panel.whenJointSettled();
  const bolt = all(role(host, 'flange-joint-limits'), (n) => n.attributes?.id === 'fa2-limit-joint-bolt')[0];
  assert.match(textOf(bolt), /leaves out both raised faces on this Class 400\+ flange, so the bolt is 13\.6 mm short/);
  return 'sourced gasket and bolt marked assumed; Me limit 6 on operating values; bolt-up bolt stress marked 1 only; CL600 placeholder bolt 13.6 mm short';
});

await gate('10 root area from the database, m and y from the chosen Table 2-5.1 gasket row, each with its source', async () => {
  const sw = flangeDatabaseFillSource().spiralWoundGasketFactors;
  for (const row of sw) {
    const t = GASKET_TABLE_ROWS.find((r) => r.line === row.line);
    assert.deepEqual([t.m, t.yPsi, t.yMpa], [row.m, row.yPsi, row.yMpa], `table row ${row.line}`);
  }
  const def = gasketTableRow(DEFAULT_GASKET_ROW);
  assert.deepEqual([def.m, def.yPsi], [3, 10000], 'default row gives the earlier m 3.00, y 10,000 psi');
  assert.equal(defaultFlangeAppendix2Form().gasketRow, DEFAULT_GASKET_ROW);
  const prov = (m, q) => m.provenance.find((r) => r.quantity === q);
  let sizes = 0;
  for (const id of flangeAppendix2FlangeChoices()) {
    const m = createFlangeAppendix2PanelModel({ referenceId: id, P: '1', feaRigidity: 'OFF', jointFea: 'OFF' });
    if (!m.ok) continue;
    const area = prov(m, 'Bolt root area per bolt');
    assert.equal(area.source, 'DATABASE_FILL', id);
    assert.equal(area.value, databaseBoltRootAreaMm2(m.profile.boltSize, 'TEMA'), id);
    sizes += 1;
  }
  let rows = 0;
  for (const row of GASKET_TABLE_ROWS) {
    const m = createFlangeAppendix2PanelModel({ P: '5.11', gasketRow: row.id, feaRigidity: 'OFF', jointFea: 'OFF' });
    assert.ok(m.ok, `${row.label}: ${m.error}`);
    assert.equal(prov(m, 'Gasket factor m').value, row.m);
    assert.equal(prov(m, 'Gasket seating stress y').value, row.yMpa);
    assert.equal(prov(m, 'Gasket factor m').source, 'DATABASE_FILL');
    assert.match(prov(m, 'Gasket seating stress y').note, new RegExp(`line ${row.line}$`));
    rows += 1;
  }
  const wb = createFlangeAppendix2PanelModel({ P: '5.11', inputSet: 'WORKBOOK_SOURCED', gasketRow: GASKET_TABLE_ROWS[0].id, feaRigidity: 'OFF', jointFea: 'OFF' });
  assert.equal(prov(wb, 'Gasket factor m').source, 'WORKBOOK');
  assert.equal(prov(wb, 'Gasket factor m').value, 2.5);
  // On the page: the choice is there, and picking a gasket moves m and y.
  const field = one(host, (n) => n.tagName === 'SELECT' && n.dataset.field === 'gasketRow', 'gasket select');
  assert.equal(field.value, DEFAULT_GASKET_ROW);
  const sheet = GASKET_TABLE_ROWS.find((r) => /CAF\) 1\/16/.test(r.label));
  panel.setForm({ gasketRow: sheet.id });
  assert.equal(panel.getModel().handCalc.loads ? prov(panel.getModel(), 'Gasket factor m').value : null, 2.75);
  panel.setForm({ gasketRow: DEFAULT_GASKET_ROW });
  await panel.whenJointSettled();
  const placeholders = panel.getModel().provenance.filter((r) => r.source === 'PLACEHOLDER').map((r) => r.quantity);
  assert.ok(!placeholders.some((q) => /root area|Gasket/.test(q)), `still placeholders: ${placeholders.join('; ')}`);
  return `${sizes} flanges take the database root area; ${rows} gasket rows run; default m ${def.m.toFixed(2)}, y ${def.yMpa} MPa; workbook set keeps its own`;
});

panel.destroy();

await gate('11 the default takes the allowables and moduli from the material table, marked as not checked', async () => {
  const defaultForm = defaultFlangeAppendix2Form();
  assert.equal(defaultForm.tableFlangeMaterial, 'SA-105');
  assert.equal(defaultForm.tableBoltMaterial, 'SA-193 B7');
  const host2 = doc.createElement('div');
  const panel2 = mountFlangeAppendix2Panel(host2, { initialForm: { P: '5' }, jointRunner: createFlangeJointRunner({ mode: 'inline' }) });
  await panel2.whenJointSettled();
  const m = panel2.getModel();
  const limitIds = (r) => all(role(host2, r), (n) => n.tagName === 'LI').map((n) => n.attributes.id.replace(/^fa2-limit-(hand|joint)-/, ''));
  const sources = Object.fromEntries(m.provenance.filter((r) => /allowable|modulus/i.test(r.quantity)).map((r) => [r.quantity, r.source]));
  assert.ok(Object.values(sources).length === 6 && Object.values(sources).every((s) => s === 'REFERENCE_TABLE'), JSON.stringify(sources));
  // With the pressure entered nothing is a placeholder: the hand limit is the unofficial copies alone.
  assert.deepEqual(limitIds('flange-appendix2-limits'), ['inputs']);
  assert.deepEqual(all(role(host2, 'flange-appendix2-limits'), (n) => n.tagName === 'LI').map((n) => n.dataset.kind), ['assumed']);
  assert.match(textOf(role(host2, 'flange-appendix2-limits')), /Material table inputs/);
  assert.match(role(host2, 'flange-verdict-limits').textContent, /material table values not checked against the licensed ASME copy/);
  const sfo = m.provenance.find((r) => r.quantity.startsWith('Flange allowable at design'));
  assert.match(sfo.note, /SA-105 at 120 deg C .*Table 1A Line 32, edition 2013/);
  const fresh = createFlangeAppendix2PanelModel({ P: '5' });
  assert.equal(fresh.provenance.find((r) => r.quantity.startsWith('Flange allowable at design')).source, 'REFERENCE_TABLE');
  const none = createFlangeAppendix2PanelModel({ P: '5', materialTable: null, tableFlangeMaterial: '', tableBoltMaterial: '' });
  assert.equal(none.provenance.find((r) => r.quantity.startsWith('Flange allowable at design')).source, 'PLACEHOLDER');
  panel2.destroy();
  return `Sfo ${(+sfo.value).toFixed(1)} MPa from SA-105 at 120 C; the hand limit is "assumed", no placeholder left; no table gives the placeholders again`;
});

await gate('12 the external load card: J, NC-3658.3 and Kellogg with sources, limits and the FEA beside them', async () => {
  const host3 = doc.createElement('div');
  const panel3 = mountFlangeAppendix2Panel(host3, { initialForm: { P: '5.11' }, jointRunner: createFlangeJointRunner({ mode: 'inline' }) });
  await panel3.whenJointSettled();
  // Default: the rating comes from the B16.5 rating table (SA-105, Class 300, 120 C).
  const card = role(host3, 'flange-external-output');
  const rows = all(role(card, 'flange-external-checks'), (n) => n.tagName === 'TR' && n.dataset.row !== undefined && n.parent?.tagName === 'TBODY');
  assert.deepEqual(rows.map((r) => r.dataset.row), ['J', 'ncMoment', 'ncPressure', 'kellogg']);
  const stateOf = (host, id) => one(role(host, 'flange-external-checks'), (n) => n.tagName === 'TD' && n.dataset.state && n.parent?.dataset.row === id, `${id} result`).dataset.state;
  const ratingRow = one(role(card, 'flange-external-inputs'), (n) => n.tagName === 'TR' && /^B16\.5 rating/.test(n.dataset.row ?? ''), 'rating source row');
  assert.match(textOf(ratingRow), /B16\.5 rating table .*Group 1\.1.*668 psig.*Table 2-1\.1C/);
  assert.match(textOf(role(card, 'flange-external-limits')), /B16\.5 rating from the rating table/);
  assert.notEqual(stateOf(host3, 'kellogg'), 'NEEDS_INPUT');
  assert.match(role(host3, 'flange-verdict-external').textContent, /Kellogg (passes|fails)/);
  // No yield is assumed: the moment check waits, shows no limit and no ratio, and the verdict says why.
  assert.equal(stateOf(host3, 'ncMoment'), 'NEEDS_INPUT');
  assert.match(textOf(rows[1]), /needs the flange yield Sy.*INPUT_REQUIRED/);
  assert.match(textOf(rows[1]), /n\/a/);
  assert.match(role(host3, 'flange-verdict-external').textContent, /NC-3658\.3 moment needs the flange yield Sy/);
  const syRow = one(role(card, 'flange-external-inputs'), (n) => n.tagName === 'TR' && /^Flange yield/.test(n.dataset.row ?? ''), 'Sy source row');
  assert.match(textOf(syRow), /INPUT_REQUIRED, not entered/);
  assert.doesNotMatch(textOf(card), /PLACEHOLDER|248\.2/);
  // The external inputs leave the hand check's placeholder list alone.
  assert.ok(!/Flange yield/.test(textOf(role(host3, 'flange-appendix2-limits'))), 'Sy is not a hand placeholder');
  // A material the table has no group row for: the pressure checks wait for a typed rating.
  panel3.setForm({ tableFlangeMaterial: 'SA-182 F304' });
  await panel3.whenJointSettled();
  assert.equal(stateOf(host3, 'kellogg'), 'NEEDS_INPUT');
  assert.match(role(host3, 'flange-verdict-external').textContent, /Kellogg needs the B16\.5 rating/);
  // Example B loads with a typed rating: Kellogg fails, the FEA column shows the joint gasket.
  panel3.setForm({ tableFlangeMaterial: 'SA-105', P: '3.5', Fa: '16200', Me: '14755', ratingPressure: '4.19', designTemp: '250', Sy: '210' });
  await panel3.whenJointSettled();
  assert.equal(stateOf(host3, 'kellogg'), 'FAIL');
  assert.equal(stateOf(host3, 'ncMoment'), 'PASS');
  assert.equal(stateOf(host3, 'ncPressure'), 'PASS');
  const fea = all(role(host3, 'flange-external-checks'), (n) => n.dataset.role === 'flange-external-fea').map((n) => n.textContent);
  assert.match(fea[3], /Joint FEA at Fa \+ 4\|Me\|\/G = .* N: gasket face open \d+%, lowest gasket stress/);
  assert.match(fea[1], /Joint FEA operating bolt stress .* ratio \d/);
  assert.match(role(host3, 'flange-verdict-external').textContent, /Kellogg fails \(1\.\d\d\)/);
  assert.ok(!/rating from the rating table/.test(textOf(role(host3, 'flange-external-limits'))), 'typed rating: no rating table limit');
  const marked = all(role(host3, 'flange-external-checks'), (n) => n.className === 'fa2-mark');
  assert.ok(marked.length >= 4, 'limit marks next to the values');
  for (const id of ['ncMoment', 'kellogg']) {
    assert.ok(FLANGE_MECHANISMS.some((m) => m.id === id), `explanation for ${id}`);
    assert.ok(all(host3, (n) => n.tagName === 'A' && n.attributes.href === `#fa2-mech-${id}`).length >= 1, `link to ${id}`);
  }
  // An edited flange is not B16.5: NC-3658.3 and Kellogg do not apply.
  panel3.setForm({ dimensions: { flangeThickness: '40' } });
  await panel3.whenJointSettled();
  assert.equal(stateOf(host3, 'kellogg'), 'NOT_APPLICABLE');
  assert.equal(stateOf(host3, 'ncMoment'), 'NOT_APPLICABLE');
  panel3.destroy();
  return `4 rows; rating from the B16.5 table by default (typed wins, F304 waits); Kellogg fails at example B loads with the joint FEA gasket beside it; edited flange: does not apply; ${fea[3]}`;
});

await gate('13 the record prints the equations the calculation uses: each one evaluated as printed gives its value', async () => {
  const evaluate = (text, symbols) => new Function(...Object.keys(symbols), 'min', 'max', 'sqrt', 'sin', 'ln', 'log10', 'abs', 'pi', `return ${text.replace(/\^/g, '**')};`)(
    ...Object.values(symbols), Math.min, Math.max, Math.sqrt, Math.sin, Math.log, Math.log10, Math.abs, Math.PI);
  const known = [
    readFileSync(new URL('../docs/validation/flange-appendix2/pvelite-2012-pveng-channel.md', import.meta.url), 'utf8'),
    ...FLANGE_MECHANISMS.map((m) => m.clause),
  ].join('\n');
  const clauses = new Set();
  const seen = new Set();
  let steps = 0; let worst = 0; let worstPrinted = 0;
  const loads = [
    {},
    { Fa: -5000, Me: -8000, Mt: 9000, Sy: '200', ratingFactor: '1.2', loadCategory: 'OCCASIONAL' },
    { methodChoices: 'WORKBOOK', inputSet: 'WORKBOOK_SOURCED', Me: 500, Sy: '300' },
  ];
  for (const referenceId of flangeAppendix2FlangeChoices()) {
    for (const load of loads) {
      // Sb and Sa are typed because the material table has none for bolts over 2.5 in. The FEA ring twist runs on one size.
      const m = createFlangeAppendix2PanelModel({ referenceId, P: 2, jointFea: 'OFF', feaRigidity: referenceId.includes('NPS4-') ? 'ALWAYS' : 'OFF', overrides: { Sb: '150', Sa: '160' }, ...load });
      assert.ok(m.ok, `${referenceId}: ${m.error}`);
      const record = flangeRecordSteps(m);
      assert.equal(record.corrosion, 0);
      const symbols = Object.fromEntries(record.inputs.map((i) => [i.symbol, i.value]));
      for (const step of record.groups.flatMap((group) => group.steps)) {
        const scale = Math.max(Math.abs(step.value), 1e-12);
        assert.ok(!(step.symbol in symbols), `${step.symbol} is defined once`);
        const off = Math.abs(evaluate(step.equation, symbols) - step.value) / scale;
        const offPrinted = Math.abs(evaluate(substituted(step.equation, symbols), {}) - step.value) / scale;
        assert.ok(off < 1e-9, `${referenceId} ${step.symbol} = ${step.equation} is off by ${off}`);
        assert.ok(offPrinted < 1e-3, `${referenceId} ${step.symbol} with its printed values is off by ${offPrinted}`);
        worst = Math.max(worst, off); worstPrinted = Math.max(worstPrinted, offPrinted);
        symbols[step.symbol] = step.value;
        clauses.add(step.basis); seen.add(step.symbol);
        steps += 1;
      }
    }
  }
  for (const symbol of ['b', 'Wo', 'Wg', 'Am', 'W', 'M_o', 'M_g', 'SH_o', 'SA_g', 'sb_o', 'J_o', 'J_g', 'M_all', 'u_P', 'P_all']) assert.ok(seen.has(symbol), `step ${symbol}`);
  // Clauses the validation record and the page do not already name may not appear. The rest are named here.
  const own = /your flange workbook|^axisymmetric FEA ring twist, beside 2-14 \(not a code equation\)$/;
  for (const clause of clauses) {
    for (const part of clause.split('; ')) {
      const text = part.replace(/^external loads: /, '').replace(/, with the FEA beside it$/, '').replace(/ \(a\)\([12]\), as the CAESAR II User's Guide writes it$/, '').replace(/, as the CAESAR II User's Guide applies it$/, '');
      assert.ok(own.test(part) || known.includes(text), `clause not in the validation record or the page: ${part}`);
    }
  }
  return `${steps} steps over ${flangeAppendix2FlangeChoices().length} flanges; largest difference ${worst.toExponential(1)}, ${worstPrinted.toExponential(1)} with the six-figure values as printed; ${clauses.size} clauses`;
});

await gate('14 the record waits for the inputs and the joint FEA, then says what the page says', async () => {
  const host4 = doc.createElement('div');
  const panel4 = mountFlangeAppendix2Panel(host4, { jointRunner: runner });
  const buttons = () => ['flange-record-print', 'flange-record-download'].map((r) => role(host4, r).disabled);
  const status = () => role(host4, 'flange-record-status').textContent;
  const count = (html, text) => html.split(text).length - 1;
  await panel4.whenJointSettled();
  assert.deepEqual(buttons(), [true, true]);
  assert.match(status(), /waits for the inputs marked INPUT_REQUIRED/);
  assert.throws(() => panel4.recordHtml(), /waits/);
  panel4.setForm({ P: '4', Me: '-3000', overrides: { Sb: '150' } });
  assert.deepEqual(buttons(), [true, true], 'not while the joint FEA runs');
  assert.match(status(), /waits for the joint FEA/);
  assert.throws(() => panel4.recordHtml(), /waits/);
  await panel4.whenJointSettled();
  assert.deepEqual(buttons(), [false, false]);
  assert.match(status(), /INPUT_REQUIRED/);
  const m = panel4.getModel();
  let html = panel4.recordHtml();
  // Every input row, with entries marked and what an entry replaced.
  assert.equal(count(html, 'data-source="'), m.provenance.length + m.external.provenance.length);
  assert.equal(count(html, 'data-source="OWNER_ENTRY"'), [...m.provenance, ...m.external.provenance].filter((r) => r.source === 'OWNER_ENTRY').length);
  assert.match(html, /Entered here, replaces 172\.37 MPa \(flange material table\)/);
  assert.match(html, /Flange yield Sy[^<]*<\/td><td><b class="near">INPUT_REQUIRED/);
  // Every check, its result and the page's verdict; the plots; the limits.
  const verdict = role(host4, 'flange-verdict');
  for (const node of all(verdict, (n) => n.tagName === 'P' && n.textContent)) assert.ok(html.includes(node.textContent.replace(/ The numbered limits sit above.*/, '').replace(/&/g, '&amp;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;')), `verdict line: ${node.textContent}`);
  assert.equal(count(html, 'data-result="'), 12 + m.external.rows.length + 2);
  for (const plot of ['mesh', 'stress', 'gasket', 'bolt']) assert.equal(count(html, `data-plot="${plot}"`), 1, plot);
  assert.match(html, /this page makes no mesh convergence run/);
  assert.match(html, /Not for design until/);
  assert.ok(!/undefined|NaN|\[object|<script/.test(html), 'no broken text');
  // One step row for each step.
  const printed = [...html.matchAll(/data-record-step="([^"]*)"><td>.*?<\/td><td>(.*?)<br>(.*?)<\/td>/gs)];
  assert.equal(printed.length, flangeRecordSteps(m).groups.flatMap((g) => g.steps).length);
  // The notation keeps every bracket, and leaves no code word.
  for (const [, symbol, ...lines] of printed) {
    for (const line of lines) {
      const text = line.replace(/<[^>]*>/g, '');
      assert.equal(count(text, '('), count(text, ')'), `${symbol}: ${text}`);
      assert.ok(!/abs|sqrt|\*|\^|_/.test(text), `${symbol}: ${text}`);
    }
  }
  assert.ok(printed.some(([, symbol, equation]) => symbol === 'M_nc' && equation === '= max(|<i>Me</i>|, |<i>Mt</i>|)'), 'absolute values print as bars');
  // A failing check, the FEA switched off, and a material name with markup in it.
  panel4.setForm({ P: '15', jointFea: 'OFF', dimensions: { flangeOd: '530' } });
  await panel4.whenJointSettled();
  html = panel4.recordHtml();
  assert.match(html, /<div class="verdict v-fail"><strong class="fail">Fail/);
  assert.match(html, /data-joint="OFF">Not run/);
  assert.match(html, /B16\.5 row A 520/);
  assert.match(html, /Flange yield Sy[^<]*<\/td><td>blank/, 'NC-3658.3 does not apply to an edited flange, so Sy is not asked for');
  const table = JSON.parse(JSON.stringify(defaultFlangeAppendix2Form().materialTable));
  for (const material of table.flange) if (material.material === 'SA-105') material.material = 'SA-105 <img src=x>';
  panel4.setForm({ materialTable: table, tableFlangeMaterial: 'SA-105 <img src=x>' });
  await panel4.whenJointSettled();
  html = panel4.recordHtml();
  assert.ok(html.includes('SA-105 &lt;img src=x&gt;') && !html.includes('<img'), 'names from a loaded table are escaped');
  panel4.destroy();
  return 'both buttons wait, then the record holds every input, check, step and plot, with entries, blanks and limits marked';
});

const failed = results.filter((r) => r.status === 'FAIL').map((r) => r.gate);
console.log(JSON.stringify({ schema: 'flange-page-ui-check/v1', status: failed.length ? 'FAIL' : 'PASS', gates: results.length, failed }));
process.exit(failed.length ? 1 : 0);
