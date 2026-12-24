#!/usr/bin/env node
/**
 * Drives the flange Appendix 2 hand calculation through its UI path: the
 * accessory panel is mounted by the real LafeaWorkbenchController (only the
 * DOM-heavy workbench view is stubbed, as in the accessory lifecycle check),
 * form fields are changed through their change events, and the numbers shown
 * in the rendered tables are checked against a direct call of the hand
 * calculation for NPS 18 Class 300.
 *
 * It also enters the owner's 18 inch workbook case through the form
 * (src/core/flange-axisymmetric/appendix2-workbook-18in-cl300-case.json, or
 * another case file with --workbook-case <path>), checks that the panel
 * equals the direct calculation for it, and prints how the panel's results
 * on the pinned metric geometry differ from the workbook's own values.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LafeaWorkbenchController } from '../src/workspace/lafea-workbench-controller.js';
import { validateLafeaAccessoryPanelDescriptor } from '../src/workspace/lafea-workbench-accessory-panels.js';
import {
  FLANGE_APPENDIX2_ACCESSORY_PANEL_DESCRIPTOR,
  FLANGE_APPENDIX2_PANEL_ID,
} from '../src/workspace/flange-appendix2/flange-appendix2-accessory-panel.js';
import { createFlangeAppendix2WorkbenchRegistration } from '../src/workspace/flange-appendix2/workbench-registration.js';
import { createFlangeAppendix2PanelModel } from '../src/workspace/flange-appendix2/flange-appendix2-panel-model.js';
import {
  HAND_CALC_DEFAULT_OPTIONS,
  WORKBOOK_HAND_CALC_OPTIONS,
  appendix2HandCalc,
  feaRingTwistRigidity,
  flangeProfileFromPinnedRows,
  handCalcInputFromProfile,
  workbookSourcedInputs,
} from '../src/core/flange-axisymmetric/index.js';

class FakeDocument {
  constructor() {
    this.head = new FakeElement('head', this);
    this.body = new FakeElement('body', this);
  }

  createElement(tagName) { return new FakeElement(tagName, this); }
  querySelector() { return null; }
}

class FakeElement {
  constructor(tagName, ownerDocument) {
    this.tagName = String(tagName).toUpperCase();
    this.ownerDocument = ownerDocument;
    this.dataset = {};
    this.children = [];
    this.attributes = {};
    this.style = {};
    this.classList = { add() {}, remove() {} };
    this.hidden = false;
    this.textContent = '';
    this.value = '';
    this.parent = null;
    this.listeners = new Map();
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

function all(node, predicate, out = []) {
  if (predicate(node)) out.push(node);
  for (const child of node.children ?? []) all(child, predicate, out);
  return out;
}
const one = (node, predicate, label) => {
  const found = all(node, predicate);
  assert.equal(found.length, 1, `expected exactly one ${label}, found ${found.length}`);
  return found[0];
};
const byRole = (node, role) => one(node, (n) => n.dataset.role === role, role);
const field = (panel, name) => one(panel, (n) => n.dataset.field === name, `field ${name}`);
const setField = (panel, name, value) => { const node = field(panel, name); node.value = String(value); node.dispatch('change'); };
const textOf = (node) => [node.textContent, ...node.children.map(textOf)].join(' ');

function shownCheck(panel, condition, id) {
  const tableNode = byRole(panel, `flange-appendix2-checks-${condition}`);
  const row = one(tableNode, (n) => n.tagName === 'TR' && n.dataset.row === id, `${condition} row ${id}`);
  const valueCell = one(row, (n) => n.dataset.value !== undefined, 'value cell');
  const passCell = one(row, (n) => n.dataset.pass !== undefined, 'pass cell');
  return { value: Number(valueCell.dataset.value), pass: passCell.dataset.pass === 'true', state: passCell.dataset.state };
}
const shownFeaRotation = (panel, condition) => {
  const block = one(panel, (n) => n.dataset.role === 'flange-appendix2-condition' && n.dataset.condition === condition, `condition ${condition}`);
  const found = all(block, (n) => n.dataset.role === 'flange-appendix2-fea-rotation');
  return found.length ? Number(found[0].dataset.value) : null;
};
const shownRotation = (panel, condition) => {
  const block = one(panel, (n) => n.dataset.role === 'flange-appendix2-condition' && n.dataset.condition === condition, `condition ${condition}`);
  return Number(byRole(block, 'flange-appendix2-rotation').dataset.value);
};
const sourcesShown = (panel) => all(byRole(panel, 'flange-appendix2-inputs'), (n) => n.dataset.source !== undefined).map((n) => n.dataset.source);
// The panel's model rebuilt from the values now in its form fields (full precision, unlike the rendered text).
const formFromFields = (panel) => {
  const form = { overrides: {}, dimensions: {} };
  for (const node of all(panel, (n) => n.dataset.field !== undefined)) {
    const name = node.dataset.field;
    if (name.startsWith('override:')) { if (node.value !== '') form.overrides[name.slice(9)] = node.value; } else if (name.startsWith('dimension:')) {
      if (node.value !== '') form.dimensions[name.slice(10)] = node.value;
    } else form[name] = node.value;
  }
  return form;
};

const args = process.argv.slice(2);
const caseIndex = args.indexOf('--workbook-case');
const workbookCasePath = caseIndex >= 0
  ? args[caseIndex + 1]
  : new URL('../src/core/flange-axisymmetric/appendix2-workbook-18in-cl300-case.json', import.meta.url);

// The descriptor meets the public accessory-panel contract, and the registration helper carries it.
validateLafeaAccessoryPanelDescriptor(FLANGE_APPENDIX2_ACCESSORY_PANEL_DESCRIPTOR);
const registration = createFlangeAppendix2WorkbenchRegistration();
assert.equal(registration.mountOptions.accessoryPanels.length, 1);
assert.equal(registration.mountOptions.accessoryPanels[0].panelId, FLANGE_APPENDIX2_PANEL_ID);
assert.throws(() => createFlangeAppendix2WorkbenchRegistration({ workbenchOptions: { accessoryPanels: [] } }));

const documentRef = new FakeDocument();
const root = new FakeElement('main', documentRef);
const controller = new LafeaWorkbenchController(root, {
  initialStage: 'LAFEA.3',
  accessoryPanels: registration.mountOptions.accessoryPanels,
  benchmarkPanelFactory: () => ({ render() {}, destroy() {} }),
});
controller.view.render = () => {};
controller.view.destroy = () => { root.replaceChildren(); };
controller.init();

const panel = byRole(root, 'flange-appendix2-panel');
const results = [];

// 1. On mount the design pressure is asked for: no pressure is assumed and nothing is calculated.
{
  const error = byRole(panel, 'flange-appendix2-error');
  assert.equal(error.dataset.kind, 'INPUT_REQUIRED');
  assert.match(error.textContent, /INPUT_REQUIRED.*design pressure P/);
  assert.equal(all(panel, (n) => n.dataset.role === 'flange-appendix2-condition').length, 0, 'no result without a pressure');
  assert.equal(all(panel, (n) => n.dataset.role === 'flange-external-checks').length, 0, 'no external check without a pressure');
  results.push({ step: 'default mount asks for the design pressure and calculates nothing', status: 'PASS' });
}

// 1'. Placeholder allowables (no temperatures, workbook set) stay marked as placeholders.
setField(panel, 'P', 5.11);
setField(panel, 'inputSet', 'WORKBOOK_SOURCED');
setField(panel, 'designTemp', '');
setField(panel, 'ambientTemp', '');
{
  const badge = byRole(panel, 'flange-appendix2-badge');
  assert.equal(badge.dataset.placeholders, 'true');
  assert.match(badge.textContent, /PLACEHOLDER/);
  assert.ok(sourcesShown(panel).includes('PLACEHOLDER'));
  for (const condition of ['operating', 'seating']) {
    const block = one(panel, (n) => n.dataset.role === 'flange-appendix2-condition' && n.dataset.condition === condition, condition);
    assert.match(textOf(block), /PLACEHOLDER inputs/);
  }
  results.push({ step: 'placeholder allowables are marked in the badge, the checks and the sources', status: 'PASS' });
}
setField(panel, 'inputSet', 'PLACEHOLDER');
setField(panel, 'designTemp', 120);
setField(panel, 'ambientTemp', 21);
setField(panel, 'P', '');

// 1a. The panel links the validation record, opened in a new tab.
{
  const record = byRole(panel, 'flange-appendix2-validation-record');
  const link = one(record, (n) => n.tagName === 'A', 'validation record link');
  assert.equal(link.attributes.href, 'https://github.com/reallakshman19/Advanced_Analysis/blob/main/docs/validation/flange-appendix2/index.md');
  assert.equal(link.attributes.target, '_blank');
  assert.match(link.attributes.rel, /noopener/);
  results.push({ step: 'panel links the validation record', status: 'PASS' });
}

// 1b. B16.5 bolting is 8UN above 1 inch, so the panel's default root areas are the 8UN (TEMA) table.
{
  const select = one(panel, (n) => n.dataset.field === 'threadSeries', 'thread series field');
  assert.equal(select.value, 'TEMA');
  results.push({ step: 'default bolt thread series is 8UN above 1 inch', status: 'PASS' });
}

// 1c. The workbook tables' defaults are the owner's 18 inch case: A-105, B7M, 120 deg C design
// (the owner's choice, 2026-12-16) and 21 deg C ambient.
{
  assert.equal(field(panel, 'designTemp').value, '120');
  assert.equal(field(panel, 'ambientTemp').value, '21');
  assert.equal(field(panel, 'flangeMaterial').value, 'ASTM A\u2013105');
  assert.equal(field(panel, 'boltMaterial').value, 'ASTM A\u2013193  GR B7M');
  results.push({ step: 'workbook table defaults are A-105, B7M, 120 deg C design and 21 deg C ambient', status: 'PASS' });
}
{
  const select = one(panel, (n) => n.dataset.field === 'excludeRaisedFace', 'raised face field');
  assert.equal(select.value, 'OFF', 'the raised face stays in t by default');
  results.push({ step: 'raised face option is off by default', status: 'PASS' });
}

// 2. NPS 18 Class 300 without a bore: the source column gives no pipe wall, so the flange database fills a
// Schedule STD bore and the only input the results still wait for is the design pressure.
setField(panel, 'referenceId', 'WN-RF-NPS18-CL300');
{
  const error = byRole(panel, 'flange-appendix2-error');
  assert.match(error.textContent, /design pressure/);
  assert.doesNotMatch(error.textContent, /bore/);
  results.push({ step: 'NPS18 CL300 without bore no longer asks for a bore (database fill); it asks only for P', status: 'PASS' });
}

// 3. NPS 18 Class 300 with a bore and a pressure entered, workbook-sourced bolt and gasket data, plain method.
const BORE = 434.94; // 18 in pipe, 11.13 mm wall (Schedule 30)
const P = 5.11; // the Class 300 pressure used for the NPS 12 reference flange
setField(panel, 'bore', BORE);
setField(panel, 'P', P);
setField(panel, 'inputSet', 'WORKBOOK_SOURCED');
// Steps 3 to 3d keep the allowables and moduli as placeholders (no temperatures); step 3e covers the workbook tables.
setField(panel, 'designTemp', '');
setField(panel, 'ambientTemp', '');
setField(panel, 'feaRigidity', 'OFF');
{
  const profile = flangeProfileFromPinnedRows('WN-RF-NPS18-CL300', { bore: BORE });
  const direct = appendix2HandCalc(handCalcInputFromProfile(profile, workbookSourcedInputs({ threadSeries: 'TEMA' }), { P }), HAND_CALC_DEFAULT_OPTIONS);
  let worst = 0;
  for (const condition of ['operating', 'seating']) {
    for (const id of ['SH', 'SR', 'ST', 'SA', 'boltStress', 'J']) {
      const shown = shownCheck(panel, condition, id);
      const expected = direct.checks[condition][id];
      worst = Math.max(worst, Math.abs(shown.value - expected.actual) / Math.abs(expected.actual));
      assert.equal(shown.pass, expected.pass, `${condition} ${id} pass flag`);
    }
    assert.ok(Math.abs(shownRotation(panel, condition) - direct[condition].J * 0.3) < 1e-12);
    // Thick hub with the FEA switched off: J passes by hand but the check is flagged incomplete.
    assert.equal(shownCheck(panel, condition, 'J').state, 'FEA_NEEDED');
    assert.equal(shownFeaRotation(panel, condition), null);
  }
  assert.match(textOf(byRole(panel, 'flange-appendix2-notices')), /can read low/);
  assert.ok(worst < 1e-12, `UI values differ from the direct hand calculation (worst ${worst})`);
  const sources = sourcesShown(panel);
  assert.ok(sources.includes('WORKBOOK'), 'workbook-sourced inputs are labelled');
  assert.ok(sources.includes('PLACEHOLDER'), 'allowables and modulus stay labelled as placeholders');
  assert.equal(byRole(panel, 'flange-appendix2-badge').dataset.placeholders, 'true');
  results.push({
    step: 'NPS18 CL300 through the panel equals the direct hand calculation',
    status: 'PASS',
    worstRelativeDifference: worst,
    shown: Object.fromEntries(['operating', 'seating'].map((c) => [c, {
      SH: shownCheck(panel, c, 'SH').value, SR: shownCheck(panel, c, 'SR').value, ST: shownCheck(panel, c, 'ST').value,
      SA: shownCheck(panel, c, 'SA').value, boltStress: shownCheck(panel, c, 'boltStress').value,
      J: shownCheck(panel, c, 'J').value, rotationDeg: shownRotation(panel, c),
    }])),
  });
}

// 3b. Rigidity check on its default (FEA ring twist beside J for thick hubs, larger governs).
setField(panel, 'feaRigidity', 'AUTO');
{
  const profile = flangeProfileFromPinnedRows('WN-RF-NPS18-CL300', { bore: BORE });
  const input = handCalcInputFromProfile(profile, workbookSourcedInputs({ threadSeries: 'TEMA' }), { P });
  const direct = appendix2HandCalc(input, HAND_CALC_DEFAULT_OPTIONS);
  const fea = feaRingTwistRigidity(profile, input, HAND_CALC_DEFAULT_OPTIONS);
  const shown = {};
  for (const condition of ['operating', 'seating']) {
    const J = shownCheck(panel, condition, 'J');
    const expected = Math.max(direct[condition].J, fea[condition].J);
    assert.ok(Math.abs(J.value - expected) <= 1e-12 * expected, `${condition} J is the larger of hand and FEA`);
    assert.ok(fea[condition].J > direct[condition].J, `${condition}: the FEA J governs on this thick hub`);
    assert.equal(J.state, 'PASS');
    assert.ok(Math.abs(shownFeaRotation(panel, condition) - fea[condition].rotationDeg) < 1e-12);
    // The other checks are unchanged by the rigidity choice.
    assert.ok(Math.abs(shownCheck(panel, condition, 'SH').value - direct.checks[condition].SH.actual) <= 1e-12 * direct.checks[condition].SH.actual);
    shown[condition] = { handJ: direct[condition].J, feaJ: fea[condition].J, shownJ: J.value, feaRotationDeg: fea[condition].rotationDeg };
  }
  assert.match(textOf(byRole(panel, 'flange-appendix2-notices')), /larger of the hand J and the FEA ring twist J/);
  results.push({ step: 'thick hub: J is the larger of hand and FEA ring twist', status: 'PASS', shown });
}

// 3c. NPS 12 Class 300 (the panel's default flange, g1/t about 0.7) also runs the FEA on AUTO.
setField(panel, 'referenceId', 'WN-RF-NPS12-CL300');
setField(panel, 'bore', '');
{
  const shown = {};
  for (const condition of ['operating', 'seating']) {
    const J = shownCheck(panel, condition, 'J');
    assert.ok(['PASS', 'FAIL'].includes(J.state), `${condition}: the rigidity check is complete`);
    assert.ok(shownFeaRotation(panel, condition) > 0, `${condition}: FEA ring twist shown`);
    shown[condition] = { J: J.value, feaRotationDeg: shownFeaRotation(panel, condition), handRotationDeg: shownRotation(panel, condition) };
  }
  results.push({ step: 'NPS12 CL300 on AUTO runs the FEA ring twist', status: 'PASS', shown });
}
setField(panel, 'referenceId', 'WN-RF-NPS18-CL300');
setField(panel, 'bore', BORE);
setField(panel, 'feaRigidity', 'OFF');

// 3d. Raised face option on NPS 18 Class 300: off keeps t = tf, on uses t = tf - 2 mm with h unchanged.
{
  const profile = flangeProfileFromPinnedRows('WN-RF-NPS18-CL300', { bore: BORE });
  const inputs = workbookSourcedInputs({ threadSeries: 'TEMA' });
  const shownFor = (setting) => {
    setField(panel, 'excludeRaisedFace', setting);
    const out = {};
    for (const condition of ['operating', 'seating']) {
      out[condition] = Object.fromEntries(['SH', 'SR', 'ST', 'SA', 'boltStress', 'J'].map((id) => [id, shownCheck(panel, condition, id)]));
    }
    return out;
  };
  const off = shownFor('OFF');
  const offInputs = textOf(byRole(panel, 'flange-appendix2-inputs'));
  const on = shownFor('ON');
  const onInputs = textOf(byRole(panel, 'flange-appendix2-inputs'));
  const onNotices = textOf(byRole(panel, 'flange-appendix2-notices'));
  const inputOff = handCalcInputFromProfile(profile, inputs, { P });
  const inputOn = handCalcInputFromProfile(profile, inputs, { P }, { excludeRaisedFace: true });
  assert.equal(inputOff.geometry.t, profile.flangeThickness);
  assert.equal(inputOn.geometry.t, profile.flangeThickness - profile.raisedFaceHeight);
  assert.equal(profile.raisedFaceHeight, 2);
  assert.equal(inputOn.geometry.h, inputOff.geometry.h, 'the hub length is unchanged');
  const directOff = appendix2HandCalc(inputOff, HAND_CALC_DEFAULT_OPTIONS);
  const directOn = appendix2HandCalc(inputOn, HAND_CALC_DEFAULT_OPTIONS);
  let worst = 0;
  for (const [shown, direct] of [[off, directOff], [on, directOn]]) {
    for (const condition of ['operating', 'seating']) {
      for (const id of ['SH', 'SR', 'ST', 'SA', 'boltStress', 'J']) {
        const expected = direct.checks[condition][id];
        worst = Math.max(worst, Math.abs(shown[condition][id].value - expected.actual) / Math.abs(expected.actual));
        assert.equal(shown[condition][id].pass, expected.pass, `${condition} ${id} pass flag`);
      }
    }
  }
  assert.ok(worst < 1e-12, `raised face option: panel differs from the direct hand calculation (worst ${worst})`);
  for (const condition of ['operating', 'seating']) {
    assert.ok(on[condition].SR.value > off[condition].SR.value, `${condition}: a thinner ring raises SR`);
    for (const id of ['SH', 'SR', 'ST', 'SA', 'J']) assert.ok(on[condition][id].pass, `${condition} ${id} still passes with the raised face out`);
  }
  assert.match(offInputs, /includes the raised face/);
  assert.match(onInputs, /less the 2 mm raised face/);
  assert.match(onNotices, /Raised face left out of the ring thickness/);
  const change = (id, condition) => on[condition][id].value / off[condition][id].value - 1;
  results.push({
    step: 'NPS18 CL300 raised face option, off and on, matches the direct hand calculation',
    status: 'PASS',
    worstRelativeDifference: worst,
    t: { off: inputOff.geometry.t, on: inputOn.geometry.t },
    changeOnVsOff: Object.fromEntries(['operating', 'seating'].map((c) => [c, Object.fromEntries(['SH', 'SR', 'ST', 'SA', 'J'].map((id) => [id, change(id, c)]))])),
  });
  setField(panel, 'excludeRaisedFace', 'OFF');
}

// 3e. Allowables and moduli from the workbook's material tables. The workbook's 18 inch case lists
// A-105 flanges, A-193 B7M bolts, 120 deg C design and 21 deg C ambient, but its six values
// (Sfo 151.73, Sfa 165.47, Sb = Sa 137.90, Eop 198,588, Eamb 202,706 MPa) are the tables at
// 93 deg C (199.4 deg F) and 70 deg F. Both are checked here.
{
  const workbookCase = JSON.parse(fs.readFileSync(workbookCasePath, 'utf8'));
  const six = ['Sfo', 'Sfa', 'Sb', 'Sa', 'Eop', 'Eamb'];
  const expected = { ...workbookCase.input.allowables, ...workbookCase.input.modulus };
  for (const key of six) assert.ok(Number.isFinite(expected[key]), `workbook case has ${key}`);
  const labels = {
    Sb: 'Bolt allowable at design Sb', Sa: 'Bolt allowable at ambient Sa',
    Sfo: 'Flange allowable at design Sfo', Sfa: 'Flange allowable at ambient Sfa',
    Eop: 'Elastic modulus at design Eop', Eamb: 'Elastic modulus at ambient Eamb',
  };
  const shownInputs = () => {
    const model = createFlangeAppendix2PanelModel(formFromFields(panel));
    const rows = Object.fromEntries(model.provenance.map((row) => [row.quantity, row]));
    // The rendered inputs table says the same source as the model for every one of the six.
    for (const key of six) {
      const cell = one(byRole(panel, 'flange-appendix2-inputs'), (n) => n.tagName === 'TR' && n.dataset.row === labels[key], labels[key]);
      assert.equal(all(cell, (n) => n.dataset.source !== undefined)[0].dataset.source, rows[labels[key]].source);
    }
    return Object.fromEntries(six.map((key) => [key, rows[labels[key]].value]));
  };
  setField(panel, 'flangeMaterial', 'ASTM A–105');
  setField(panel, 'boltMaterial', 'ASTM A–193  GR B7M');
  setField(panel, 'designTemp', 93);
  setField(panel, 'ambientTemp', (70 - 32) / 1.8);
  const at93 = shownInputs();
  let worst = 0;
  for (const key of six) worst = Math.max(worst, Math.abs(at93[key] - expected[key]) / expected[key]);
  assert.ok(worst < 1e-9, `workbook tables at 93 deg C and 70 deg F reproduce the workbook's six values (worst ${worst})`);
  assert.ok(!sourcesShown(panel).includes('PLACEHOLDER'), 'no placeholder left on NPS 18 Class 300 once the temperatures are entered');
  assert.match(textOf(byRole(panel, 'flange-appendix2-notices')), /Workbook material tables/);
  const stated = workbookCase.input.materials;
  assert.equal(stated.designTemperatureC, 120);
  setField(panel, 'designTemp', stated.designTemperatureC);
  setField(panel, 'ambientTemp', stated.ambientTemperatureC);
  const at120 = shownInputs();
  assert.ok(Math.abs(at120.Sfo - 21.616 * 6.89475728) < 1e-9, 'A-105 at 120 deg C (248 deg F) is 21.616 ksi');
  assert.ok(Math.abs(at120.Eop - 28.56 * 6894.75728) < 1e-6, 'carbon steel E at 248 deg F is 28.56 x 10^6 psi');
  assert.equal(at120.Sfa, expected.Sfa);
  assert.equal(at120.Sb, expected.Sb);
  // Blank design temperature: the design-temperature values fall back to placeholders, and say so.
  setField(panel, 'designTemp', '');
  {
    const model = createFlangeAppendix2PanelModel(formFromFields(panel));
    const placeholders = model.provenance.filter((row) => row.source === 'PLACEHOLDER').map((row) => row.quantity);
    assert.deepEqual(placeholders, ['Bolt allowable at design Sb', 'Flange allowable at design Sfo', 'Elastic modulus at design Eop']);
  }
  results.push({
    step: 'workbook material tables reproduce the 18 inch case allowables and moduli',
    status: 'PASS',
    worstRelativeDifference: worst,
    at93C70F: at93,
    atStated120C21C: at120,
  });
  setField(panel, 'ambientTemp', '');
}

// 4. Owner entries replace placeholders, and the label changes with them.
for (const [key, value] of [['Sa', 172], ['Sb', 172], ['Sfa', 138], ['Sfo', 138], ['Eamb', 200000], ['Eop', 200000]]) setField(panel, `override:${key}`, value);
{
  const sources = sourcesShown(panel);
  assert.ok(!sources.includes('PLACEHOLDER'), 'no placeholder left once every placeholder input is entered');
  assert.equal(byRole(panel, 'flange-appendix2-badge').dataset.placeholders, 'false');
  results.push({ step: 'owner entries replace the placeholder labels', status: 'PASS' });
}

// 5. The owner's workbook case entered through the form.
{
  const wbCase = JSON.parse(fs.readFileSync(workbookCasePath, 'utf8'));
  const { design, allowables, modulus } = wbCase.input;
  setField(panel, 'P', design.P);
  setField(panel, 'Fa', design.Fa);
  setField(panel, 'Me', design.Me);
  setField(panel, 'methodChoices', 'WORKBOOK');
  setField(panel, 'threadSeries', 'UNC'); // the workbook formula's root area
  for (const key of ['Sa', 'Sb', 'Sfa', 'Sfo']) setField(panel, `override:${key}`, allowables[key]);
  for (const key of ['Eamb', 'Eop']) setField(panel, `override:${key}`, modulus[key]);
  const profile = flangeProfileFromPinnedRows('WN-RF-NPS18-CL300', { bore: BORE });
  const input = handCalcInputFromProfile(profile, workbookSourcedInputs({ threadSeries: 'UNC' }), design);
  Object.assign(input.allowables, allowables);
  Object.assign(input.modulus, { Eop: modulus.Eop, Eamb: modulus.Eamb });
  const direct = appendix2HandCalc(input, WORKBOOK_HAND_CALC_OPTIONS);
  const comparison = {};
  for (const condition of ['operating', 'seating']) {
    for (const id of ['SH', 'SR', 'ST', 'SA', 'boltStress', 'J']) {
      const shown = shownCheck(panel, condition, id).value;
      assert.ok(Math.abs(shown - direct.checks[condition][id].actual) <= 1e-12 * Math.abs(shown));
      const workbook = wbCase.expected[`${condition}.${id}`];
      comparison[`${condition}.${id}`] = { panel: shown, workbook, differencePercent: workbook ? (100 * (shown - workbook)) / workbook : null };
    }
  }
  results.push({
    step: 'workbook case through the panel (pinned metric geometry vs the workbook inch geometry)',
    status: 'PASS',
    note: 'Panel equals the direct calculation; differences from the workbook come from the geometry only.',
    comparison,
  });
}

// 5b. The same case at its stated 120 deg C design and 21 deg C ambient, with the six allowables
// and moduli from the workbook tables instead of the workbook's typed-in (93 deg C) values.
{
  const wbCase = JSON.parse(fs.readFileSync(workbookCasePath, 'utf8'));
  const { design, materials } = wbCase.input;
  for (const key of ['Sa', 'Sb', 'Sfa', 'Sfo', 'Eamb', 'Eop']) setField(panel, `override:${key}`, '');
  setField(panel, 'flangeMaterial', materials.flange);
  setField(panel, 'boltMaterial', materials.bolt);
  setField(panel, 'designTemp', materials.designTemperatureC);
  setField(panel, 'ambientTemp', materials.ambientTemperatureC);
  const model = createFlangeAppendix2PanelModel(formFromFields(panel));
  const value = (quantity) => model.provenance.find((row) => row.quantity === quantity).value;
  assert.ok(!sourcesShown(panel).includes('PLACEHOLDER'), 'no placeholder at the stated conditions');
  const profile = flangeProfileFromPinnedRows('WN-RF-NPS18-CL300', { bore: BORE });
  const input = handCalcInputFromProfile(profile, workbookSourcedInputs({ threadSeries: 'UNC' }), design);
  Object.assign(input.allowables, {
    Sa: value('Bolt allowable at ambient Sa'), Sb: value('Bolt allowable at design Sb'),
    Sfa: value('Flange allowable at ambient Sfa'), Sfo: value('Flange allowable at design Sfo'),
  });
  Object.assign(input.modulus, { Eop: value('Elastic modulus at design Eop'), Eamb: value('Elastic modulus at ambient Eamb') });
  const direct = appendix2HandCalc(input, WORKBOOK_HAND_CALC_OPTIONS);
  const comparison = {};
  for (const condition of ['operating', 'seating']) {
    for (const id of ['SH', 'SR', 'ST', 'SA', 'boltStress', 'J']) {
      const shown = shownCheck(panel, condition, id);
      assert.ok(Math.abs(shown.value - direct.checks[condition][id].actual) <= 1e-12 * Math.abs(shown.value));
      assert.ok(shown.pass, `${condition} ${id} passes at 120 deg C`);
      comparison[`${condition}.${id}`] = { value: shown.value, ratio: direct.checks[condition][id].ratio };
    }
  }
  results.push({
    step: 'workbook case at its stated 120 deg C with workbook table allowables and moduli',
    status: 'PASS',
    note: 'Panel equals the direct calculation; every check passes.',
    comparison,
  });
}

// 6. Destroy: the panel removes its listeners and its section.
const listenersBefore = all(panel, (n) => n.listenerCount?.() > 0).length;
assert.ok(listenersBefore > 0);
controller.destroy();
assert.equal(all(panel, (n) => n.listenerCount?.() > 0).length, 0);
results.push({ step: 'destroy removes listeners', status: 'PASS' });

console.log(JSON.stringify({ check: 'flange-appendix2-ui', status: 'PASS', results }, null, 2));
