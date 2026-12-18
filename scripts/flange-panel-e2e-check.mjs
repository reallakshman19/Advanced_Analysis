#!/usr/bin/env node
/**
 * End-to-end check of the flange design page: the page mounts the flange
 * panel, the owner's inputs go in through the form fields, the panel builds
 * the hand calculation, the bolted joint FEA (mesh, preloaded bolts,
 * nonlinear gasket, Fa + 4|Me|/G in the model) runs through the background
 * runner, and the results table and the four plots appear on the page.
 *
 * Gates:
 *   1 page wiring: flange.html loads the page entry, the entry mounts the
 *     panel, the build config takes flange.html and emits ES module workers,
 *     the runner's default worker is the module worker file;
 *   2 newest inputs win: several quick changes give one finished run, for
 *     the last inputs;
 *   3 the page's joint result equals analyseFlangeJoint called directly on
 *     the same flange, preload, pressure, bolt area and modulus;
 *   4 the page shows it: summary values, mesh (one polygon per element),
 *     stress on the deformed shape (both steps), gasket stress (one point
 *     per gasket node), bolt load (one point per increment);
 *   5 Fa and Me reach the FEA: Fa + 4|Me|/G is applied, the operating ring
 *     twist rises and the gasket reaction falls, and the result equals a
 *     direct run with the same external loads;
 *   6 pressure reaches the FEA: a higher P changes the operating results;
 *   7 the worker path: a run through the worker message handler, after a
 *     structured clone each way, equals the inline run, and the panel works
 *     through a worker-mode runner;
 *   8 off and bad input: jointFea OFF runs nothing, a bad bore runs nothing;
 *   9 no default changed: the panel's checks, J values and pass/fail rows are
 *     the same with the joint FEA on and off.
 * Usage: node scripts/flange-panel-e2e-check.mjs
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mountFlangeApp } from '../src/flange-app/flange-app.js';
import { createFlangeAppendix2PanelModel } from '../src/workspace/flange-appendix2/flange-appendix2-panel-model.js';
import {
  FLANGE_JOINT_MESSAGE_SCHEMA,
  createFlangeJointRunner,
  handleFlangeJointMessage,
  jointRunInputFromPanelModel,
  runFlangeJointForPanel,
} from '../src/workspace/flange-appendix2/flange-joint-run.js';
import {
  PLACEHOLDER_INPUTS,
  analyseFlangeJoint,
  equivalentAxialForce,
  flangeProfileFromPinnedRows,
} from '../src/core/flange-axisymmetric/index.js';
import { SOURCED_SPIRAL_WOUND_GASKET, sourcedBoltLength } from '../src/workspace/flange-appendix2/flange-joint-data.js';
import { boltNominalDiameterMm } from '../src/core/flange-axisymmetric/index.js';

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
const P = wbCase.input.design.P;
const FA = wbCase.input.design.Fa;
const ME = wbCase.input.design.Me;

class FakeDocument {
  createElement(tagName) { return new FakeElement(tagName, this, null); }
  createElementNS(ns, tagName) { return new FakeElement(tagName, this, ns); }
}
class FakeElement {
  constructor(tagName, ownerDocument, namespaceURI) {
    this.localName = String(tagName);
    this.tagName = namespaceURI ? this.localName : this.localName.toUpperCase();
    this.namespaceURI = namespaceURI;
    this.ownerDocument = ownerDocument;
    this.dataset = {};
    this.children = [];
    this.attributes = {};
    this.style = {};
    this.textContent = '';
    this.value = '';
    this.parent = null;
    this.listeners = new Map();
  }
  append(...nodes) { for (const node of nodes) { node.parent = this; this.children.push(node); } }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((node) => node !== this); this.parent = null; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  addEventListener(type, handler) { if (!this.listeners.has(type)) this.listeners.set(type, new Set()); this.listeners.get(type).add(handler); }
  removeEventListener(type, handler) { this.listeners.get(type)?.delete(handler); }
  dispatch(type) { for (const handler of [...(this.listeners.get(type) ?? [])]) handler({ type, target: this }); }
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
const setField = (root, name, value) => {
  const node = one(root, (n) => n.dataset.field === name, `field ${name}`);
  node.value = String(value);
  node.dispatch('change');
};

const results = [];
const gate = (name, pass, detail = '') => {
  results.push({ gate: name, status: pass ? 'PASS' : 'FAIL', detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`);
};
const rel = (a, b) => Math.abs(a - b) / Math.max(Math.abs(b), 1e-30);

/** A runner that counts the runs that finished (not superseded). */
function countingRunner(inner) {
  const runner = {
    finished: 0,
    inputs: [],
    run(input) {
      return inner.run(input).then((reply) => {
        if (!reply.superseded) { runner.finished += 1; runner.inputs.push(input); }
        return reply;
      });
    },
    destroy: () => inner.destroy(),
  };
  return runner;
}

function directJoint(model, { withExternal }) {
  const profile = flangeProfileFromPinnedRows(ID, { bore: BORE });
  const sourced = sourcedJointOptions(profile);
  return analyseFlangeJoint(profile, {
    material: { ...PLACEHOLDER_INPUTS.material, elasticModulus: model.input.modulus.Eamb },
    preload: model.handCalc.loads.W,
    pressure: model.input.design.P,
    bolt: { rootArea: model.input.geometry.boltRootArea, effectiveLengthAllowance: sourced.effectiveLengthAllowance },
    gasketCurve: sourced.gasketCurve,
    externalLoads: withExternal ? { axialForce: FA, momentNm: ME, gasketReactionDiameter: model.handCalc.gasket.G } : null,
  });
}

const sameAsDirect = (shown, direct) => Math.max(
  rel(shown.BOLT_UP.boltForce, direct.BOLT_UP.boltForce),
  rel(shown.OPERATING.boltForce, direct.OPERATING.boltForce),
  rel(shown.OPERATING.gasketReaction, direct.OPERATING.gasketReaction),
  rel(shown.OPERATING.ringTwistDeg, direct.OPERATING.results.ringTwistDeg),
  rel(shown.BOLT_UP.ringTwistDeg, direct.BOLT_UP.results.ringTwistDeg),
);

// 1 page wiring.
{
  const html = read('flange.html');
  const entry = read('src/flange-app/main.js');
  const config = read('vite.flange.config.js');
  const runSource = read('src/workspace/flange-appendix2/flange-joint-run.js');
  const worker = read('src/workspace/flange-appendix2/flange-joint-worker.js');
  const ok = html.includes('src="/src/flange-app/main.js"')
    && entry.includes("from './flange-app.js'") && entry.includes('mountFlangeApp(root)')
    && config.includes("'./flange.html'") && /worker:\s*\{\s*format:\s*'es'/u.test(config)
    && runSource.includes("new Worker(new URL('./flange-joint-worker.js', import.meta.url), { type: 'module' })")
    && worker.includes("from './flange-joint-run.js'") && worker.includes('self.postMessage(handleFlangeJointMessage(event.data))');
  gate('1 page wiring: flange.html -> entry -> panel; module worker for the joint FEA', ok);
}

const doc = new FakeDocument();
const root = doc.createElement('main');
const runner = countingRunner(createFlangeJointRunner({ mode: 'inline' }));
const app = mountFlangeApp(root, { jointRunner: runner });
const panel = app.panel;

// 2 newest inputs win: six changes in a row.
setField(root, 'referenceId', ID);
setField(root, 'bore', BORE);
setField(root, 'P', P);
setField(root, 'inputSet', 'WORKBOOK_SOURCED');
setField(root, 'Fa', 0);
setField(root, 'Me', 0);
const runningStatus = byRole(root, 'flange-joint-status').dataset.status;
let state = await panel.whenJointSettled();
gate('2 newest inputs win', runningStatus === 'RUNNING' && state.status === 'DONE' && runner.finished === 1
  && runner.inputs[0].referenceId === ID && runner.inputs[0].bore === BORE && runner.inputs[0].externalLoads === null,
  `7 changes (incl. mount), ${runner.finished} finished run, for ${runner.inputs[0]?.referenceId} bore ${runner.inputs[0]?.bore}`);

// 3 equals a direct call.
const modelNoExt = panel.getModel();
const directNoExt = directJoint(modelNoExt, { withExternal: false });
const resultNoExt = state.result;
const err3 = sameAsDirect(resultNoExt, directNoExt);
gate('3 page result equals analyseFlangeJoint called directly', err3 < 1e-12,
  `largest relative difference ${err3.toExponential(2)}; op bolt ${resultNoExt.OPERATING.boltForce.toFixed(0)} N, twist ${resultNoExt.OPERATING.ringTwistDeg.toFixed(4)} deg`);

// 4 the page shows it.
{
  const out = byRole(root, 'flange-joint-output');
  const summary = byRole(out, 'flange-joint-summary');
  const cell = (label, column) => {
    const row = one(summary, (n) => n.tagName === 'TR' && n.dataset.row === label, label);
    return Number(row.children[column].dataset.value);
  };
  const plot = (id) => one(out, (n) => n.localName === 'svg' && n.attributes['data-plot'] === id, `plot ${id}`);
  const elements = resultNoExt.mesh.elements.length;
  const meshPolys = all(plot('mesh'), (n) => n.localName === 'polygon').length;
  const stressGroups = all(plot('stress'), (n) => n.attributes['data-role'] === 'stress-elements');
  const coloured = stressGroups.map((g) => all(g, (n) => n.localName === 'polygon' && n.attributes['data-von-mises'] !== undefined).length);
  const gasketLines = all(plot('gasket'), (n) => n.localName === 'polyline').map((n) => Number(n.attributes['data-points']));
  const boltLine = one(plot('bolt'), (n) => n.localName === 'polyline', 'bolt line');
  const ok = cell('Total bolt load', 2) === resultNoExt.OPERATING.boltForce
    && cell('Ring twist', 2) === resultNoExt.OPERATING.ringTwistDeg
    && cell('Gasket reaction', 2) === resultNoExt.OPERATING.gasketReaction
    && meshPolys === elements
    && stressGroups.length === 2 && coloured.every((n) => n === elements)
    && gasketLines.length === 2 && gasketLines.every((n) => n === resultNoExt.mesh.gasketNodeIds.length)
    && Number(boltLine.attributes['data-points']) === resultNoExt.increments.length;
  gate('4 page shows the summary and the four plots', ok,
    `${elements} elements; mesh ${meshPolys} polygons; stress ${coloured.join(' + ')} coloured; gasket ${gasketLines.join('/')} points; bolt ${boltLine.attributes['data-points']} points`);
}

// 5 Fa and Me reach the FEA.
setField(root, 'Fa', FA);
setField(root, 'Me', ME);
state = await panel.whenJointSettled();
const modelExt = panel.getModel();
const resultExt = state.result;
const directExt = directJoint(modelExt, { withExternal: true });
const feq = equivalentAxialForce({ axialForce: FA, momentNm: ME, gasketReactionDiameter: modelExt.handCalc.gasket.G });
const err5 = sameAsDirect(resultExt, directExt);
gate('5 Fa and Me reach the FEA', state.status === 'DONE' && rel(resultExt.equivalentAxialForce, feq) < 1e-12 && err5 < 1e-12
  && resultExt.OPERATING.ringTwistDeg > resultNoExt.OPERATING.ringTwistDeg && resultExt.OPERATING.gasketReaction < resultNoExt.OPERATING.gasketReaction,
  `Fa + 4Me/G ${feq.toFixed(0)} N; op twist ${resultNoExt.OPERATING.ringTwistDeg.toFixed(4)} -> ${resultExt.OPERATING.ringTwistDeg.toFixed(4)} deg; gasket reaction ${resultNoExt.OPERATING.gasketReaction.toFixed(0)} -> ${resultExt.OPERATING.gasketReaction.toFixed(0)} N; equals direct run to ${err5.toExponential(2)}`);

// 6 pressure reaches the FEA.
setField(root, 'P', 4);
state = await panel.whenJointSettled();
const resultP4 = state.result;
gate('6 pressure reaches the FEA', state.status === 'DONE' && resultP4.pressure === 4
  && resultP4.OPERATING.ringTwistDeg > resultExt.OPERATING.ringTwistDeg && resultP4.OPERATING.gasketReaction < resultExt.OPERATING.gasketReaction,
  `P ${P} -> 4 MPa: op twist ${resultExt.OPERATING.ringTwistDeg.toFixed(4)} -> ${resultP4.OPERATING.ringTwistDeg.toFixed(4)} deg, gasket reaction ${resultExt.OPERATING.gasketReaction.toFixed(0)} -> ${resultP4.OPERATING.gasketReaction.toFixed(0)} N`);
setField(root, 'P', P);
await panel.whenJointSettled();

// 7 the worker path.
{
  const input = jointRunInputFromPanelModel(modelExt);
  const reply = structuredClone(handleFlangeJointMessage(structuredClone({ schema: FLANGE_JOINT_MESSAGE_SCHEMA, id: 7, input })));
  const viaHandler = reply.ok ? sameAsDirect(reply.result, directExt) : Infinity;
  class FakeWorker {
    constructor() { this.terminated = false; }
    postMessage(message) {
      setTimeout(() => { if (!this.terminated) this.onmessage?.({ data: structuredClone(handleFlangeJointMessage(structuredClone(message))) }); }, 0);
    }
    terminate() { this.terminated = true; }
  }
  const workerRunner = createFlangeJointRunner({ mode: 'worker', createWorker: () => new FakeWorker() });
  const root2 = doc.createElement('main');
  const app2 = mountFlangeApp(root2, {
    jointRunner: workerRunner,
    initialForm: { referenceId: ID, bore: BORE, P, inputSet: 'WORKBOOK_SOURCED', Fa: FA, Me: ME },
  });
  const s2 = await app2.panel.whenJointSettled();
  const viaWorker = s2.status === 'DONE' ? sameAsDirect(s2.result, directExt) : Infinity;
  app2.destroy();
  gate('7 worker path equals the direct run', reply.id === 7 && viaHandler < 1e-12 && viaWorker < 1e-12 && workerRunner.mode === 'worker',
    `message handler ${viaHandler.toExponential(2)}, worker-mode panel ${viaWorker.toExponential(2)}`);
}

// 8 off and bad input.
{
  const before = runner.finished;
  setField(root, 'jointFea', 'OFF');
  const off = await panel.whenJointSettled();
  setField(root, 'jointFea', 'AUTO');
  setField(root, 'bore', 'abc');
  const bad = await panel.whenJointSettled();
  const badStatus = byRole(root, 'flange-joint-status').dataset.status;
  setField(root, 'bore', BORE);
  const back = await panel.whenJointSettled();
  gate('8 off and bad input run nothing', off.status === 'OFF' && bad.status === 'NO_INPUT' && badStatus === 'NO_INPUT' && back.status === 'DONE' && runner.finished === before + 1,
    `off ${off.status}, bad bore ${bad.status}, then ${back.status}; runs ${runner.finished - before}`);
}

// 9 no default changed.
{
  const form = { referenceId: ID, bore: BORE, P, inputSet: 'WORKBOOK_SOURCED', Fa: FA, Me: ME };
  const on = createFlangeAppendix2PanelModel({ ...form, jointFea: 'AUTO' });
  const offModel = createFlangeAppendix2PanelModel({ ...form, jointFea: 'OFF' });
  const strip = (m) => JSON.stringify({ conditions: m.conditions, summary: m.summary, rigidity: m.rigidity, notices: m.notices });
  const defaultForm = createFlangeAppendix2PanelModel({}).form;
  gate('9 checks, J and pass/fail rows unchanged by the joint FEA', strip(on) === strip(offModel) && defaultForm.feaRigidity === 'AUTO' && defaultForm.jointFea === 'AUTO',
    `operating J ${on.rigidity.operating.J.toFixed(3)} with joint on and off`);
}

app.destroy();
const failed = results.filter((r) => r.status !== 'PASS');
console.log(JSON.stringify({ schema: 'flange-panel-e2e-check/v1', status: failed.length ? 'FAIL' : 'PASS', gates: results.length, failed: failed.map((r) => r.gate) }));
if (failed.length) process.exit(1);
