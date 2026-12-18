#!/usr/bin/env node
/**
 * Flange page UI check (UI only; no solver, default or result change):
 *   1 the verdict beside the drawing shows the hand pass or fail and the governing check;
 *   2 every check row links to an explanation, and each explanation has what, failure, equation, code and ratio;
 *   3 the FEA scope panel says what the joint FEA models, checks and leaves out;
 *   4 an input error marks its own box, keeps the last results greyed and draws the newly chosen flange;
 *   5 the joint FEA bolt check compares the FEA bolt stress with the hand bolt allowables, and the hand rows are unchanged;
 *   6 the drawing colours entered and row values and hatches the section.
 */
import assert from 'node:assert/strict';
import { mountFlangeAppendix2Panel } from '../src/workspace/flange-appendix2/flange-appendix2-accessory-panel.js';
import { createFlangeAppendix2PanelModel } from '../src/workspace/flange-appendix2/flange-appendix2-panel-model.js';
import { createFlangeJointRunner } from '../src/workspace/flange-appendix2/flange-joint-run.js';
import { FLANGE_FEA_SCOPE, FLANGE_MECHANISMS, mechanismFigure } from '../src/workspace/flange-appendix2/flange-mechanisms.js';
import { flangeSketchScene } from '../src/workspace/flange-appendix2/flange-sketch.js';
import { renderScene } from '../src/workspace/sketch-kit/render-svg.js';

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

await gate('4 an input error marks its box, greys the last results and draws the new flange', () => {
  const before = panel.getModel().referenceId;
  panel.setForm({ referenceId: 'WN-RF-NPS4-CL300', P: '' });
  const m = panel.getModel();
  assert.equal(m.ok, false);
  assert.equal(m.errorField, 'P');
  assert.equal(m.profile.referenceId, 'WN-RF-NPS4-CL300');
  const bad = all(host, (n) => n.dataset.invalid === 'true');
  assert.equal(bad.length, 1);
  assert.ok(all(bad[0], (n) => n.dataset.field === 'P').length === 1, 'the P box is marked');
  assert.match(textOf(bad[0]), /Enter a design pressure/);
  assert.match(textOf(role(host, 'flange-appendix2-error')), /design pressure/);
  const stale = one(host, (n) => n.dataset.stale === 'true', 'out of date results');
  assert.match(textOf(stale), new RegExp(`Out of date: .*${before}`));
  assert.equal(role(host, 'flange-verdict').dataset.state, 'ERROR');
  assert.match(panel.sketchScene().title, /NPS4-CL300/);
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
  const m = createFlangeAppendix2PanelModel({ dimensions: { flangeThickness: '52' } });
  const svg = renderScene(flangeSketchScene({ profile: m.profile, editedKeys: ['flangeThickness'], form: m.form }), { interactive: true });
  assert.match(svg, /data-tone="entered"><title>Flange thickness/);
  assert.match(svg, /data-tone="row">/);
  assert.match(svg, /data-tone="bore">/);
  const scene = flangeSketchScene({ profile: m.profile, editedKeys: [], form: m.form });
  assert.ok(scene.items.some((i) => i.id === 'hatch' && (i.d.match(/M /g) ?? []).length > 10), 'hatch lines');
  role(host, 'flange-sketch-legend');
  return 'entered blue, row grey, bore grey, section hatched, legend shown';
});

panel.destroy();
const failed = results.filter((r) => r.status === 'FAIL').map((r) => r.gate);
console.log(JSON.stringify({ schema: 'flange-page-ui-check/v1', status: failed.length ? 'FAIL' : 'PASS', gates: results.length, failed }));
process.exit(failed.length ? 1 : 0);
