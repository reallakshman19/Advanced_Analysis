#!/usr/bin/env node
/**
 * Optional independent-solver cross-check of the axisymmetric local-continuum
 * formulation against CalculiX CAX8 / CAX6.
 *
 * Writes one deck per case from the same mesh, loads and supports, runs
 * `ccx` (override with CCX=/path/to/ccx), and compares every nodal
 * displacement plus the averaged nodal stress at a reporting node.
 * Only distributed face pressure is used, so the comparison does not depend
 * on CalculiX's convention for concentrated loads on axisymmetric elements.
 *
 * When CalculiX is not installed it reports NOT_RUN and exits 0: this is an
 * offline evidence script, not a CI gate.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { calculateAxisymmetricContinuum } from '../src/core/local-continuum/index.js';
import { STEEL, lame, model, rectangleMesh } from './lafea-axisymmetric-fixtures.mjs';

const CCX = process.env.CCX || 'ccx';
const FACES = { Q8: [[0, 4, 1], [1, 5, 2], [2, 6, 3], [3, 7, 0]], T6: [[0, 3, 1], [1, 4, 2], [2, 5, 0]] };

const probe = spawnSync(CCX, ['-v'], { encoding: 'utf8' });
if (probe.error) {
  console.log(`NOT_RUN  CalculiX executable "${CCX}" is not available; cross-check skipped.`);
  process.exit(0);
}
const version = `${probe.stdout}${probe.stderr}`.match(/Version\s+([\d.]+)/)?.[1] ?? 'unknown';

function cases() {
  const out = [];
  for (const type of ['Q8', 'T6']) {
    {
      const a = 100; const b = 200; const h = 20; const p = 10;
      const mesh = rectangleMesh({ r0: a, r1: b, z0: 0, z1: h, nr: 8, nz: 1, elementType: type });
      const ref = lame({ a, b, p, E: STEEL.elasticModulus, nu: STEEL.poissonRatio, end: 'CLOSED' });
      const constraints = mesh.nodes.filter((n) => n.z === 0).map((n) => ({ nodeId: n.nodeId, dof: 'UZ', value: 0 }));
      const pressures = [
        ...mesh.edgesWhere((n) => n.r === a).map((e) => ({ ...e, pressure: p })),
        // closed-end axial stress as a negative pressure on the top face (pulls outward)
        ...mesh.edgesWhere((n) => n.z === h).map((e) => ({ ...e, pressure: -ref.sigmaZ() })),
      ];
      const exact = { sigmaR: -p, sigmaTheta: (p * (b * b + a * a)) / (b * b - a * a) };
      out.push({ id: `LAME_CLOSED_${type}`, mesh, constraints, pressures, exact, report: mesh.nodes.find((n) => n.r === a && n.z === 0) });
    }
    {
      const a = 100; const t = 5; const q = 1;
      const mesh = rectangleMesh({ r0: 0, r1: a, z0: 0, z1: t, nr: 20, nz: 2, elementType: type });
      const support = mesh.nodes.find((n) => n.r === a && n.z === t / 2);
      const constraints = [{ nodeId: support.nodeId, dof: 'UZ', value: 0 }];
      const pressures = mesh.edgesWhere((n) => n.z === t).map((e) => ({ ...e, pressure: q }));
      const centre = (3 * (3 + STEEL.poissonRatio) * q * a * a) / (8 * t * t);
      const exact = { sigmaR: centre, sigmaTheta: centre };
      out.push({ id: `PLATE_SS_UNIFORM_${type}`, mesh, constraints, pressures, exact, report: mesh.nodes.find((n) => n.r === 0 && n.z === 0) });
    }
  }
  return out;
}

function deck({ mesh, constraints, pressures }) {
  const number = new Map(mesh.nodes.map((n, i) => [n.nodeId, i + 1]));
  const elementIndex = new Map(mesh.elements.map((e, i) => [e.elementId, i]));
  const type = mesh.elements[0].elementType === 'Q8' ? 'CAX8' : 'CAX6';
  const lines = ['*HEADING', 'axisymmetric local-continuum cross-check', '*NODE, NSET=NALL'];
  mesh.nodes.forEach((n, i) => lines.push(`${i + 1}, ${n.r}, ${n.z}, 0`));
  lines.push(`*ELEMENT, TYPE=${type}, ELSET=EALL`);
  mesh.elements.forEach((e, i) => lines.push(`${i + 1}, ${e.nodeIds.map((id) => number.get(id)).join(', ')}`));
  lines.push('*MATERIAL, NAME=STEEL', '*ELASTIC', `${STEEL.elasticModulus}, ${STEEL.poissonRatio}`);
  lines.push('*SOLID SECTION, ELSET=EALL, MATERIAL=STEEL', '*BOUNDARY');
  constraints.forEach((c) => lines.push(`${number.get(c.nodeId)}, ${c.dof === 'UR' ? 1 : 2}, ${c.dof === 'UR' ? 1 : 2}, ${c.value}`));
  mesh.nodes.filter((n) => n.r === 0).forEach((n) => lines.push(`${number.get(n.nodeId)}, 1, 1, 0`));
  lines.push('*STEP', '*STATIC', '*DLOAD');
  pressures.forEach((load) => {
    const index = elementIndex.get(load.elementId);
    const element = mesh.elements[index];
    const face = FACES[element.elementType].findIndex((f) => f.map((k) => element.nodeIds[k]).join() === load.edgeNodeIds.join());
    assert.ok(face >= 0, 'pressure edge not found');
    lines.push(`${index + 1}, P${face + 1}, ${load.pressure}`);
  });
  lines.push('*NODE PRINT, NSET=NALL', 'U', '*NODE FILE', 'U', '*EL FILE', 'S', '*END STEP');
  return { text: `${lines.join('\n')}\n`, number };
}

function parseDisplacements(dat) {
  const map = new Map();
  for (const line of dat.split('\n')) {
    const match = line.match(/^\s+(\d+)\s+(\S+)\s+(\S+)\s+(\S+)\s*$/);
    if (match) map.set(Number(match[1]), [Number(match[2]), Number(match[3])]);
  }
  return map;
}

function parseNodalStress(frd) {
  const lines = frd.split('\n');
  const start = lines.findIndex((line) => line.startsWith(' -4  STRESS'));
  const map = new Map();
  for (let i = start + 7; i < lines.length && lines[i].startsWith(' -1'); i += 1) {
    const line = lines[i];
    const node = Number(line.slice(3, 13));
    const values = Array.from({ length: 4 }, (_, k) => Number(line.slice(13 + 12 * k, 25 + 12 * k)));
    map.set(node, { sigmaR: values[0], sigmaZ: values[1], sigmaTheta: values[2], tauRZ: values[3] });
  }
  return map;
}

const directory = mkdtempSync(join(tmpdir(), 'axi-ccx-'));
const rows = [];
let failures = 0;
for (const spec of cases()) {
  const ours = calculateAxisymmetricContinuum(model({
    modelIdentity: spec.id,
    mesh: spec.mesh,
    constraints: spec.constraints,
    loadCases: [{ loadCaseId: 'LC1', edgePressures: spec.pressures.map((p, i) => ({ loadId: `P${i}`, ...p })) }],
  }));
  assert.equal(ours.qualification.state, 'ACCEPTED', JSON.stringify(ours.diagnostics));
  const { text, number } = deck(spec);
  const job = join(directory, spec.id);
  writeFileSync(`${job}.inp`, text);
  const run = spawnSync(CCX, [job], { cwd: directory, encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`ccx failed for ${spec.id}: ${run.stdout}${run.stderr}`);
  const ccxU = parseDisplacements(readFileSync(`${job}.dat`, 'utf8'));
  const ccxS = parseNodalStress(readFileSync(`${job}.frd`, 'utf8'));
  const lc = ours.loadCaseResults[0];
  const uScale = Math.max(...lc.nodalDisplacements.map((n) => Math.max(Math.abs(n.ur), Math.abs(n.uz))));
  const uDiff = Math.max(...lc.nodalDisplacements.map((n) => {
    const [ur, uz] = ccxU.get(number.get(n.nodeId));
    return Math.max(Math.abs(n.ur - ur), Math.abs(n.uz - uz));
  })) / uScale;
  const samples = lc.elementResults.flatMap((e) => e.nodalSamples).filter((s) => s.nodeId === spec.report.nodeId);
  const ourStress = Object.fromEntries(['sigmaR', 'sigmaZ', 'sigmaTheta'].map((key) => [key, samples.reduce((s, x) => s + x.stress[key], 0) / samples.length]));
  const theirStress = ccxS.get(number.get(spec.report.nodeId));
  const sScale = Math.max(...Object.values(ourStress).map(Math.abs));
  const sDiff = Math.max(...['sigmaR', 'sigmaZ', 'sigmaTheta'].map((key) => Math.abs(ourStress[key] - theirStress[key]))) / sScale;
  // Q8/CAX8 share the 3x3 Gauss rule, so nodal stresses are directly comparable.
  // CAX6 integrates with 3 points (ours: 6), so its extrapolated nodal stress is a
  // different recovery; for T6 the stress comparison is reported, not gated.
  const stressGated = spec.mesh.elements[0].elementType === 'Q8';
  const exactError = (stress) => Math.max(...['sigmaR', 'sigmaTheta'].map((key) => Math.abs(stress[key] - spec.exact[key]))) / sScale;
  const pass = uDiff < 1e-3 && (!stressGated || sDiff < 1e-2);
  if (!pass) failures += 1;
  rows.push({
    case: spec.id,
    nodes: spec.mesh.nodes.length,
    'max nodal displacement difference': `${(100 * uDiff).toFixed(4)}%`,
    'report node (r, z)': `(${spec.report.r}, ${spec.report.z})`,
    'sigma_r ours / ccx': `${ourStress.sigmaR.toPrecision(5)} / ${theirStress.sigmaR.toPrecision(5)}`,
    'sigma_theta ours / ccx': `${ourStress.sigmaTheta.toPrecision(5)} / ${theirStress.sigmaTheta.toPrecision(5)}`,
    'stress difference': `${(100 * sDiff).toFixed(3)}%${stressGated ? '' : ' (not gated)'}`,
    'stress error vs closed form ours / ccx': `${(100 * exactError(ourStress)).toFixed(2)}% / ${(100 * exactError(theirStress)).toFixed(2)}%`,
    status: pass ? 'PASS' : 'FAIL',
  });
}
console.log(`CalculiX ${version} cross-check (displacement tolerance 0.1% of max |u|, Q8 stress tolerance 1% at the report node):`);
console.table(rows);
if (failures) {
  console.error(`${failures} CalculiX cross-check case(s) failed.`);
  process.exit(1);
}
console.log('All CalculiX cross-check cases passed.');
