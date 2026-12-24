#!/usr/bin/env node
/**
 * Editable flange dimensions and the flange input sketch (the WRC-style
 * drawing with dimensions that can be edited on it).
 *
 * Gates:
 *   1 no edit, no change: a profile built with no dimensions, with {} and
 *     with every row value typed back in is the same pinned flange
 *     (geometrySource PINNED_STANDARD, nothing listed as edited), so every
 *     result for an unchanged B16.5 flange stays as it was;
 *   2 each edit lands: every editable dimension changes the profile field it
 *     names and is listed with its row value; the hand calculation reads it;
 *   3 bad edits are refused with a reason: unknown key, 0 or less, a bolt
 *     count that is not a whole number of 2 or more, geometry out of order;
 *   4 the edited flange reaches the FEA: a thicker ring lowers the hand J,
 *     the FEA ring twist and the bolted joint FEA twist, and the joint run
 *     input carries the edits to the worker;
 *   5 the drawing keeps the shared sketch kit's adapter contract on five
 *     flanges (Class 150, 300, 600, a typed bore and an edited one);
 *   6 the drawing is to scale: every diameter is drawn as half its value
 *     times one scale from the axis, every vertical length at the same
 *     scale, and each editable dimension appears once;
 *   7 the panel: an edit on the drawing goes through the panel's one writer,
 *     the dimension box follows, the inputs table marks it as entered here,
 *     undo and redo step through it, the row button clears it, picking
 *     another flange starts from its row, and a bad edit keeps the last good
 *     drawing with the reason shown until undo;
 *   8 the sketch kit stays engine-free: nothing in src/workspace/sketch-kit/
 *     imports outside that folder, and the printed drawing has no edit hooks.
 * Usage: node scripts/flange-sketch-check.mjs
 */

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  EDITABLE_FLANGE_DIMENSIONS,
  GEOMETRY_SOURCES,
  PLACEHOLDER_INPUTS,
  appendix2HandCalc,
  feaRingTwistRigidity,
  flangeProfileFromPinnedRows,
  handCalcInputFromProfile,
  pinnedFlangeDimensions,
  analyseFlangeJoint,
} from '../src/core/flange-axisymmetric/index.js';
import { SOURCED_SPIRAL_WOUND_GASKET, sourcedBoltLength } from '../src/workspace/flange-appendix2/flange-joint-data.js';
import { boltNominalDiameterMm } from '../src/core/flange-axisymmetric/index.js';
import { createFlangeAppendix2PanelModel } from '../src/workspace/flange-appendix2/flange-appendix2-panel-model.js';
import { jointRunInputFromPanelModel, runFlangeJointForPanel } from '../src/workspace/flange-appendix2/flange-joint-run.js';
import { FLANGE_SKETCH_FIELDS, createFlangeSketchAdapter, flangeSketchScene, profileFieldValue } from '../src/workspace/flange-appendix2/flange-sketch.js';
import { mountFlangeAppendix2Panel } from '../src/workspace/flange-appendix2/flange-appendix2-accessory-panel.js';
import { checkAdapter } from '../src/workspace/sketch-kit/adapter-contract.js';
import { renderScene } from '../src/workspace/sketch-kit/render-svg.js';
import { validateScene, walkItems } from '../src/workspace/sketch-kit/scene.js';

// The page default since PR 260: the sourced EN 13555 gasket curve and the
// bolt length from the joint stack, built here on their own.
function sourcedJointOptions(profile) {
  const d = boltNominalDiameterMm(profile.boltSize);
  const stack = sourcedBoltLength(profile, d);
  const allowance = (stack.effectiveLength - (2 * profile.flangeThickness + profile.gasket.thickness)) / d;
  return { gasketCurve: SOURCED_SPIRAL_WOUND_GASKET, effectiveLengthAllowance: allowance };
}

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const wbCase = JSON.parse(read('src/core/flange-axisymmetric/appendix2-workbook-18in-cl300-case.json'));
const ID = 'WN-RF-NPS18-CL300';
const BORE = wbCase.input.geometry.B;
const KEYS = Object.keys(EDITABLE_FLANGE_DIMENSIONS);

const results = [];
const gate = (name, fn) => {
  try {
    const detail = fn() ?? '';
    results.push({ gate: name, status: 'PASS', detail });
    console.log(`PASS ${name}${detail ? `: ${detail}` : ''}`);
  } catch (error) {
    results.push({ gate: name, status: 'FAIL', detail: error.message });
    console.log(`FAIL ${name}: ${error.message}`);
  }
};
const throwsWith = (fn, pattern, label) => assert.throws(fn, pattern, label);

// 1. No edit, no change.
gate('1 no edit gives the pinned flange unchanged', () => {
  const ids = ['WN-RF-NPS4-CL150', 'WN-RF-NPS12-CL300', ID];
  for (const id of ids) {
    const opts = id === ID ? { bore: BORE } : {};
    const plain = flangeProfileFromPinnedRows(id, opts);
    const empty = flangeProfileFromPinnedRows(id, { ...opts, dimensions: {} });
    const typedBack = flangeProfileFromPinnedRows(id, { ...opts, dimensions: pinnedFlangeDimensions(id) });
    assert.equal(plain.geometrySource, GEOMETRY_SOURCES.PINNED_STANDARD, `${id} plain is pinned`);
    assert.equal(plain.editedDimensions.length, 0);
    assert.deepEqual(empty, plain, `${id}: {} is the same flange`);
    assert.deepEqual(typedBack, plain, `${id}: the row values typed back are the same flange`);
    for (const key of KEYS) assert.equal(profileFieldValue(plain, key), pinnedFlangeDimensions(id)[key], `${id} ${key} is the row value`);
  }
  return `${ids.length} flanges identical with no edits, {} and the row values typed back`;
});

// 2. Each edit lands and the hand calculation reads it.
gate('2 every editable dimension changes its profile field', () => {
  const row = pinnedFlangeDimensions(ID);
  // A small change each way that keeps the geometry in order.
  const change = {
    flangeOd: 5, boltCircleDia: 2, flangeThickness: 3, lengthThroughHub: 4, hubDiaAtRing: -4, hubDiaAtWeld: -1,
    raisedFaceDia: -2, raisedFaceHeight: 0.5, boltHoleDia: 1, boltCount: 4, gasketSealingId: 1, gasketSealingOd: -1,
  };
  assert.deepEqual(Object.keys(change).sort(), [...KEYS].sort(), 'every key tried');
  for (const key of KEYS) {
    const value = row[key] + change[key];
    const p = flangeProfileFromPinnedRows(ID, { bore: BORE, dimensions: { [key]: value } });
    assert.equal(profileFieldValue(p, key), value, `${key} set`);
    assert.equal(p.geometrySource, GEOMETRY_SOURCES.EDITED_FROM_PINNED_STANDARD);
    assert.deepEqual(p.editedDimensions.map((e) => [e.key, e.pinned, e.value]), [[key, row[key], value]]);
    assert.ok(p.conventions.some((c) => c.includes('not a B16.5 flange')), `${key}: the profile says it is not B16.5`);
    for (const other of KEYS.filter((k) => k !== key)) assert.equal(profileFieldValue(p, other), row[other], `${key} leaves ${other}`);
  }
  const edited = flangeProfileFromPinnedRows(ID, { bore: BORE, dimensions: { flangeOd: row.flangeOd + 5, flangeThickness: row.flangeThickness + 3, boltCount: row.boltCount + 4 } });
  const input = handCalcInputFromProfile(edited, { ...PLACEHOLDER_INPUTS, boltRootArea: { [edited.boltSize]: 600 } }, { P: 2 });
  assert.equal(input.geometry.A, row.flangeOd + 5);
  assert.equal(input.geometry.t, row.flangeThickness + 3);
  assert.equal(input.geometry.boltCount, row.boltCount + 4);
  assert.equal(edited.boltSize, flangeProfileFromPinnedRows(ID, { bore: BORE }).boltSize, 'bolt size stays the row\'s');
  return `${KEYS.length} dimensions, each alone; the hand calculation reads A, t and the bolt count`;
});

// 3. Bad edits are refused.
gate('3 bad edits are refused with a reason', () => {
  const row = pinnedFlangeDimensions(ID);
  const build = (dimensions) => flangeProfileFromPinnedRows(ID, { bore: BORE, dimensions });
  throwsWith(() => build({ flangeOD: 500 }), /unknown flange dimensions: flangeOD/, 'unknown key');
  throwsWith(() => build({ flangeThickness: 0 }), /must be more than 0/, 'zero');
  throwsWith(() => build({ flangeThickness: -4 }), /must be more than 0/, 'negative');
  throwsWith(() => build({ flangeThickness: 'abc' }), /./, 'not a number');
  throwsWith(() => build({ boltCount: 16.5 }), /whole number of 2 or more/, 'half a bolt');
  throwsWith(() => build({ boltCount: 1 }), /whole number of 2 or more/, 'one bolt');
  throwsWith(() => build({ boltCircleDia: row.flangeOd + 10 }), /radius must exceed/, 'bolt circle past the OD');
  throwsWith(() => build({ boltCount: 60 }), /bolt holes overlap/, 'holes overlap');
  throwsWith(() => build({ hubDiaAtWeld: row.hubDiaAtRing + 10 }), /taper outwards/, 'hub tapers the wrong way');
  throwsWith(() => build({ gasketSealingOd: row.raisedFaceDia + 5 }), /gasket sealing element must sit on the raised face/, 'gasket off the face');
  throwsWith(() => build({ flangeThickness: row.lengthThroughHub + 5 }), /Y > tf/, 'tf past Y');
  const panel = createFlangeAppendix2PanelModel({ referenceId: ID, bore: BORE, inputSet: 'WORKBOOK_SOURCED', dimensions: { boltCircleDia: String(row.flangeOd + 10) } });
  assert.equal(panel.ok, false);
  assert.match(panel.error, /radius must exceed/);
  assert.doesNotMatch(panel.error, /Enter the bore/, 'an edit error is not blamed on the bore');
  return '11 refusals, and the panel shows the edit\'s own reason';
});

// 4. The edited flange reaches the FEA.
gate('4 a thicker ring lowers J in the hand calculation, the FEA ring twist and the joint FEA', () => {
  const row = pinnedFlangeDimensions(ID);
  const form = { referenceId: ID, bore: BORE, P: wbCase.input.design.P, feaRigidity: 'ALWAYS', inputSet: 'WORKBOOK_SOURCED' };
  const base = createFlangeAppendix2PanelModel(form);
  const thick = createFlangeAppendix2PanelModel({ ...form, dimensions: { flangeThickness: String(row.flangeThickness + 10) } });
  assert.ok(base.ok && thick.ok, base.error ?? thick.error);
  assert.ok(thick.handCalc.operating.J < base.handCalc.operating.J, 'hand J falls');
  assert.ok(thick.feaRigidity.operating.rotationDeg < base.feaRigidity.operating.rotationDeg, 'FEA ring twist falls');
  // The panel's FEA ring twist is the one the core gives for the edited profile.
  const direct = feaRingTwistRigidity(thick.profile, thick.input, thick.options);
  assert.equal(thick.feaRigidity.operating.rotationDeg, direct.operating.rotationDeg);
  const hand = appendix2HandCalc(thick.input, thick.options);
  assert.equal(hand.operating.J, thick.handCalc.operating.J);
  // The joint run input carries the edits, and the worker-side run builds the edited flange.
  const runBase = jointRunInputFromPanelModel(base);
  const runThick = jointRunInputFromPanelModel(thick);
  assert.deepEqual(runBase.dimensions, {});
  assert.deepEqual(runThick.dimensions, { flangeThickness: row.flangeThickness + 10 });
  const cloned = structuredClone(runThick);
  const jointThick = runFlangeJointForPanel(cloned);
  const jointBase = runFlangeJointForPanel(structuredClone(runBase));
  assert.equal(jointThick.geometrySource, GEOMETRY_SOURCES.EDITED_FROM_PINNED_STANDARD);
  assert.equal(jointBase.geometrySource, GEOMETRY_SOURCES.PINNED_STANDARD);
  assert.ok(jointThick.OPERATING.ringTwistDeg < jointBase.OPERATING.ringTwistDeg, 'joint twist falls');
  // Same as calling the joint model directly on the edited profile.
  const sourced = sourcedJointOptions(thick.profile);
  const directJoint = analyseFlangeJoint(thick.profile, {
    material: { ...PLACEHOLDER_INPUTS.material, elasticModulus: runThick.elasticModulus, poissonRatio: runThick.poissonRatio },
    preload: runThick.preload, pressure: runThick.pressure, externalLoads: runThick.externalLoads,
    bolt: { rootArea: runThick.boltRootArea, effectiveLengthAllowance: sourced.effectiveLengthAllowance }, gasketCurve: sourced.gasketCurve,
  });
  const rel = Math.abs(directJoint.OPERATING.results.ringTwistDeg - jointThick.OPERATING.ringTwistDeg) / directJoint.OPERATING.results.ringTwistDeg;
  assert.ok(rel < 1e-12, `joint run equals direct (${rel})`);
  return `tf +10 mm: hand J ${base.handCalc.operating.J.toFixed(3)} to ${thick.handCalc.operating.J.toFixed(3)}, `
    + `FEA twist ${base.feaRigidity.operating.rotationDeg.toFixed(4)} to ${thick.feaRigidity.operating.rotationDeg.toFixed(4)} deg, `
    + `joint twist ${jointBase.OPERATING.ringTwistDeg.toFixed(4)} to ${jointThick.OPERATING.ringTwistDeg.toFixed(4)} deg`;
});

// Sketch fixtures: the model the panel gives the adapter.
const fixture = (name, form) => {
  const m = createFlangeAppendix2PanelModel(form);
  assert.ok(m.ok, `${name}: ${m.error}`);
  return { name, model: { profile: m.profile, editedKeys: m.profile.editedDimensions.map((e) => e.key), boreEdited: form.bore !== undefined, form: m.form } };
};
const fixtures = [
  fixture('NPS4 Class 150', { referenceId: 'WN-RF-NPS4-CL150', P: 1.96 }),
  fixture('NPS12 Class 300', { referenceId: 'WN-RF-NPS12-CL300', P: 5.11 }),
  fixture('NPS18 Class 300 typed bore', { referenceId: ID, bore: BORE, P: 2, inputSet: 'WORKBOOK_SOURCED' }),
  fixture('NPS18 Class 600 (raised face added)', { referenceId: 'WN-RF-NPS18-CL600', bore: BORE, P: 5, inputSet: 'WORKBOOK_SOURCED' }),
  fixture('NPS18 Class 300 edited', { referenceId: ID, bore: BORE, P: 2, inputSet: 'WORKBOOK_SOURCED', dimensions: { flangeThickness: '66', boltCount: '20', gasketSealingOd: '520' } }),
];

gate('5 the drawing keeps the sketch kit adapter contract', () => {
  const adapter = createFlangeSketchAdapter({ onCommit: () => true });
  const problems = checkAdapter(adapter, fixtures);
  assert.deepEqual(problems, []);
  return `${fixtures.length} flanges, SI and US, no problems`;
});

gate('6 the drawing is to scale and shows each editable dimension once', () => {
  for (const { name, model } of fixtures) {
    const scene = flangeSketchScene(model);
    assert.deepEqual(validateScene(scene), [], name);
    const items = walkItems(scene.items);
    const dims = items.filter((i) => i.field);
    const fieldsDrawn = dims.map((i) => i.field).sort();
    assert.deepEqual(fieldsDrawn, Object.keys(FLANGE_SKETCH_FIELDS).sort(), `${name}: each field once`);
    const axis = items.find((i) => i.id === 'axis');
    const p = model.profile;
    const horizontal = dims.filter((i) => i.kind === 'dimension' && i.y1 === i.y2 && i.x1 === axis.x1);
    const scales = horizontal.map((i) => (i.x2 - i.x1) / (profileFieldValue(p, i.field) / 2));
    const s = scales[0];
    for (const [i, scale] of scales.entries()) assert.ok(Math.abs(scale - s) < 1e-9, `${name}: ${horizontal[i].field} at the drawing scale`);
    const hole = dims.find((i) => i.field === 'boltHoleDia');
    assert.ok(Math.abs((hole.x2 - hole.x1) - p.boltHoleDia * s) < 1e-9, `${name}: bolt hole to scale`);
    const tfBase = p.raisedFaceIncludedInTf ? 0 : p.raisedFaceHeight;
    const vertical = { raisedFaceHeight: p.raisedFaceHeight, flangeThickness: p.ringBackLevel - tfBase, lengthThroughHub: p.hubEndLevel - tfBase };
    for (const [field, length] of Object.entries(vertical)) {
      const d = dims.find((i) => i.field === field);
      assert.ok(Math.abs(Math.abs(d.y2 - d.y1) - length * s) < 1e-9, `${name}: ${field} to scale`);
    }
    assert.equal(vertical.flangeThickness, p.flangeThickness, `${name}: the tf dimension spans tf`);
    assert.equal(vertical.lengthThroughHub, p.lengthThroughHub, `${name}: the Y dimension spans Y`);
    const starred = dims.filter((i) => / [\d.]+\*$|\*$/.test(i.text)).map((i) => i.field).sort();
    const expected = [...model.editedKeys, ...(model.boreEdited ? ['bore'] : [])].sort();
    assert.deepEqual(starred, expected, `${name}: changed values carry a star`);
  }
  return `${fixtures.length} flanges: diameters, hole, tf, Y and raised face at one scale; changed values starred`;
});

// 7. The panel, on a fake DOM (the box itself needs a browser; see the PR for the browser run).
class FakeDocument {
  constructor() { this.body = new FakeElement('body', this); }
  createElement(tagName) { return new FakeElement(tagName, this); }
}
class FakeElement {
  constructor(tagName, ownerDocument) {
    this.tagName = String(tagName).toUpperCase();
    this.ownerDocument = ownerDocument;
    this.dataset = {}; this.children = []; this.attributes = {}; this.style = {};
    this.textContent = ''; this.value = ''; this.parent = null; this.listeners = new Map();
  }
  append(...nodes) { for (const node of nodes) { node.parent = this; this.children.push(node); } }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((node) => node !== this); this.parent = null; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  addEventListener(type, handler) { if (!this.listeners.has(type)) this.listeners.set(type, new Set()); this.listeners.get(type).add(handler); }
  removeEventListener(type, handler) { this.listeners.get(type)?.delete(handler); }
  dispatch(type) { for (const handler of [...(this.listeners.get(type) ?? [])]) handler({ type, target: this }); }
  listenerCount() { let n = 0; for (const set of this.listeners.values()) n += set.size; return n; }
}
const all = (node, predicate, out = []) => {
  if (predicate(node)) out.push(node);
  for (const child of node.children ?? []) all(child, predicate, out);
  return out;
};
const one = (node, predicate, label) => {
  const found = all(node, predicate);
  assert.equal(found.length, 1, `expected one ${label}, found ${found.length}`);
  return found[0];
};
const byRole = (node, role) => one(node, (n) => n.dataset.role === role, role);
const fieldNode = (root, name) => one(root, (n) => n.dataset.field === name, `field ${name}`);
const quietRunner = { run: () => new Promise(() => {}), destroy() {} };

gate('7 the panel: edit on the drawing, box follows, undo, redo, reset, flange change, bad edit', () => {
  const doc = new FakeDocument();
  const host = doc.createElement('div');
  const panel = mountFlangeAppendix2Panel(host, { initialForm: { referenceId: ID, bore: String(BORE), P: '2', jointFea: 'OFF', inputSet: 'WORKBOOK_SOURCED' }, jointRunner: quietRunner });
  const row = pinnedFlangeDimensions(ID);
  const slot = byRole(host, 'flange-sketch-slot');
  assert.match(slot.innerHTML, /<svg class="vsketch__view" data-view="section"/, 'the drawing is in the slot');
  assert.match(slot.innerHTML, /data-field="flangeThickness" class="vsketch__edit" tabindex="0" role="button"/, 'its dimensions can be edited');
  assert.equal(panel.canUndo(), false);
  // An edit made on the drawing: the adapter's commit is the panel's writer.
  assert.equal(panel.sketchAdapter.commit('flangeThickness', String(row.flangeThickness + 6)), true, 'a new value is written');
  assert.equal(panel.sketchAdapter.commit('flangeThickness', String(row.flangeThickness + 6)), false, 'the same value again is not');
  assert.equal(fieldNode(host, 'dimension:flangeThickness').value, String(row.flangeThickness + 6), 'the box follows');
  let model = panel.getModel();
  assert.equal(model.profile.flangeThickness, row.flangeThickness + 6);
  const tRow = model.provenance.find((r) => r.quantity.startsWith('Ring thickness t'));
  assert.equal(tRow.source, 'OWNER_ENTRY');
  assert.match(tRow.note, new RegExp(`B16.5 row tf ${row.flangeThickness}`));
  assert.ok(model.notices.some((n) => n.includes('not a B16.5 flange')));
  assert.match(slot.innerHTML, new RegExp(`tf ${row.flangeThickness + 6}\\*`), 'the drawing shows the new value, starred');
  // The bore from the drawing.
  assert.equal(panel.sketchAdapter.commit('bore', '430'), true);
  assert.equal(fieldNode(host, 'bore').value, '430');
  // Typing the row value back removes the entry.
  assert.equal(panel.sketchAdapter.commit('flangeThickness', String(row.flangeThickness)), true);
  assert.equal(panel.getForm().dimensions.flangeThickness, undefined, 'the row value is no edit');
  // Undo twice, redo once.
  panel.undo();
  assert.equal(panel.getModel().profile.flangeThickness, row.flangeThickness + 6, 'undo brings the edit back');
  panel.undo();
  assert.equal(panel.getForm().bore, String(BORE), 'undo brings the bore back');
  assert.equal(fieldNode(host, 'bore').value, String(BORE), 'and its box');
  panel.redo();
  assert.equal(panel.getForm().bore, '430', 'redo');
  // The row button.
  panel.sketchAdapter.commit('boltCount', String(row.boltCount + 4));
  byRole(host, 'flange-dimensions-reset').dispatch('click');
  assert.deepEqual(panel.getForm().dimensions, {}, 'back to the row');
  assert.equal(fieldNode(host, 'dimension:boltCount').value, '');
  // Picking another flange starts from its row.
  panel.sketchAdapter.commit('boltCount', String(row.boltCount + 4));
  panel.setForm({ referenceId: 'WN-RF-NPS18-CL600', P: '5' });
  assert.deepEqual(panel.getForm().dimensions, {}, 'another flange clears the edits');
  assert.equal(panel.getModel().profile.boltCount, pinnedFlangeDimensions('WN-RF-NPS18-CL600').boltCount);
  panel.undo();
  assert.equal(panel.getForm().referenceId, ID, 'undo goes back to the edited flange');
  assert.equal(panel.getModel().profile.boltCount, row.boltCount + 4);
  // A bad edit: the drawing keeps the last good flange and says why.
  const goodSvg = slot.innerHTML;
  panel.sketchAdapter.commit('boltCircleDia', String(row.flangeOd + 20));
  assert.equal(panel.getModel().ok, false);
  const note = byRole(host, 'flange-sketch-note');
  assert.equal(note.dataset.state, 'ERROR');
  assert.match(note.textContent, /could not be used: .*radius must exceed.*Undo/);
  assert.equal(slot.innerHTML, goodSvg, 'the last good drawing stays');
  panel.undo();
  assert.equal(panel.getModel().ok, true, 'undo recovers');
  assert.equal(note.dataset.state, 'OK');
  // Destroy removes every handler.
  const section = byRole(host, 'flange-appendix2-panel');
  assert.ok(all(section, (n) => n.listenerCount() > 0).length > 0);
  panel.destroy();
  assert.equal(all(section, (n) => n.listenerCount() > 0).length, 0, 'no handler left');
  return 'commit, box sync, provenance, star, undo/redo, row button, flange change, bad edit, destroy';
});

gate('8 the sketch kit stays engine-free and the printed drawing has no edit hooks', () => {
  const dir = new URL('../src/workspace/sketch-kit/', import.meta.url);
  for (const file of readdirSync(dir)) {
    const src = readFileSync(new URL(file, dir), 'utf8');
    for (const [, spec] of src.matchAll(/from\s+'([^']+)'/g)) assert.match(spec, /^\.\/[\w-]+\.js$/, `${file} imports ${spec}`);
  }
  for (const { model } of fixtures) {
    const print = renderScene(flangeSketchScene(model), { theme: 'print', interactive: true });
    assert.doesNotMatch(print, /data-field=|vsketch__edit|tabindex|var\(--/);
  }
  return 'only same-folder imports; print drawings clean';
});

const failed = results.filter((r) => r.status !== 'PASS');
console.log(JSON.stringify({ schema: 'flange-sketch-check/v1', status: failed.length ? 'FAIL' : 'PASS', gates: results.length, failed: failed.map((r) => r.gate) }));
if (failed.length) process.exit(1);
