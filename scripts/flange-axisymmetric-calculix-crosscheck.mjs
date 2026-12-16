#!/usr/bin/env node
/**
 * Optional independent-solver cross-check of the NPS 4 Class 150 reference
 * flange model against CalculiX CAX8, bolt-up and operating.
 *
 * --flange <pinned id> [--schedule STD|160] runs another pinned flange
 * instead, with the pinned pipe schedule's ID as a test bore and the sweep's
 * scale-free test loads (P = 1 MPa, W = 2 P pi (gasket OD / 2)^2), for
 * example --flange WN-RF-NPS4-CL900 to cover a Class 400+ raised face and a
 * hub wider than the raised face.
 *
 * The same mesh, materials (including the smeared bolt-hole band) and
 * support are written to a CalculiX deck. Every load is written as a
 * distributed face pressure (*DLOAD), so CalculiX integrates the loads
 * itself rather than reusing our nodal forces. For that, this flange's mesh
 * has a mesh line at every load-window edge; the script checks that.
 *
 * Compared: every nodal displacement and the flange rotations; and, at the
 * Appendix 2 locations, stresses linearized the same way from each solver's
 * own averaged nodal stresses (CalculiX .frd versus our nodal samples,
 * averaged over the elements at a node). Stresses are not recomputed from
 * CalculiX's printed displacements: those carry about six significant
 * digits, which the strain differences do not survive.
 *
 * When CalculiX is not installed it reports NOT_RUN and exits 0: this is an
 * offline evidence script, not a CI gate.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BORE_SOURCES, analyseFlange, boundaryEdges, cellEdge, extractFlangeResults, flangeProfileFromPinnedRows, pinnedPipeRows,
} from '../src/core/flange-axisymmetric/index.js';

const CCX = process.env.CCX || 'ccx';
const argument = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
const REFERENCE = argument('--flange') ?? 'WN-RF-NPS4-CL150';
const SCHEDULE = argument('--schedule') ?? 'STD';
const WALL_DIVISIONS = 8;
const FACE_OF_SIDE = { bottom: 1, right: 2, top: 3, left: 4 };
const OUTWARD = { bottom: [0, -1], right: [1, 0], top: [0, 1], left: [-1, 0] };

const probe = spawnSync(CCX, ['-v'], { encoding: 'utf8' });
if (probe.error) {
  console.log(`NOT_RUN  CalculiX executable "${CCX}" is not available; cross-check skipped.`);
  process.exit(0);
}
const version = `${probe.stdout}${probe.stderr}`.match(/Version\s+([\d.]+)/)?.[1] ?? 'unknown';

function runOptions() {
  if (!argument('--flange')) return { wallDivisions: WALL_DIVISIONS };
  const nps = REFERENCE.match(/NPS(.+)-CL/)[1];
  const pipe = pinnedPipeRows().find((row) => row.nps === nps && row.schedule === SCHEDULE);
  if (!pipe) throw new Error(`No pinned Schedule ${SCHEDULE} pipe row for NPS ${nps}.`);
  const profile = flangeProfileFromPinnedRows(REFERENCE, { bore: pipe.idMm, boreBasis: BORE_SOURCES.PIPE_SCHEDULE_TEST_BORE });
  const W = 2 * Math.PI * (profile.gasket.sealingElementOd / 2) ** 2;
  console.log(`${REFERENCE} with Schedule ${SCHEDULE} test bore ${pipe.idMm} mm and test loads P = 1 MPa, W = ${W.toFixed(0)} N.`);
  return {
    wallDivisions: WALL_DIVISIONS, bore: pipe.idMm, boreBasis: BORE_SOURCES.PIPE_SCHEDULE_TEST_BORE,
    loads: { pressure: 1, boltLoadSeating: W, boltLoadOperating: W },
  };
}
const run = analyseFlange(REFERENCE, runOptions());
const { mesh, built } = run;
const R = mesh.radii;
const t = built.tractions;

/** Face pressures (CalculiX sign: positive presses into the face) for a load case. */
function facePressures(loadCaseId) {
  const windows = loadCaseId === 'BOLT_UP'
    ? [
      ['RING_BACK', t.boltBand.from, t.boltBand.to, [0, t.boltBand.tzBoltUp]],
      ['FACE', t.gasket.from, t.gasket.to, [0, t.gasket.tzBoltUp]],
    ]
    : [
      ['RING_BACK', t.boltBand.from, t.boltBand.to, [0, t.boltBand.tzOperating]],
      ['FACE', t.gasket.from, t.gasket.to, [0, t.gasket.tzOperating]],
      ['FACE', R.bore, R.gasketInner, [0, t.pressure]],
      ['BORE', 0, mesh.levels.zEnd, [t.pressure, 0]],
      ['PIPE_END', R.bore, R.hubAtWeld, [0, t.pipeEndTz]],
    ];
  const out = new Map();
  for (const [which, from, to, traction] of windows) {
    for (const edge of boundaryEdges(mesh, which)) {
      const [a, , c] = edge.nodes;
      const alongR = Math.abs(a.z - c.z) < 1e-12;
      const lo = Math.min(alongR ? a.r : a.z, alongR ? c.r : c.z);
      const hi = Math.max(alongR ? a.r : a.z, alongR ? c.r : c.z);
      const inside = lo >= from - 1e-9 && hi <= to + 1e-9;
      const outside = hi <= from + 1e-9 || lo >= to - 1e-9;
      if (!inside && !outside) throw new Error(`${which} edge ${lo}..${hi} is cut by the load window ${from}..${to}; DLOAD needs mesh lines at window edges.`);
      if (!inside) continue;
      const [nr, nz] = OUTWARD[edge.side];
      const pressure = -(traction[0] * nr + traction[1] * nz);
      const key = `${edge.element.elementId}:${edge.side}`;
      out.set(key, (out.get(key) ?? 0) + pressure);
    }
  }
  return out;
}

function deck(loadCaseId) {
  const number = new Map(mesh.nodes.map((n, i) => [n.nodeId, i + 1]));
  const elementNumber = new Map(mesh.elements.map((e, i) => [e.elementId, i + 1]));
  const lines = ['*HEADING', `${REFERENCE} ${loadCaseId} axisymmetric flange cross-check`, '*NODE, NSET=NALL'];
  mesh.nodes.forEach((n, i) => lines.push(`${i + 1}, ${n.r}, ${n.z}, 0`));
  for (const material of built.model.materials) {
    const members = mesh.elements.filter((e) => e.materialId === material.materialId);
    lines.push(`*ELEMENT, TYPE=CAX8, ELSET=${material.materialId}`);
    members.forEach((e) => lines.push(`${elementNumber.get(e.elementId)}, ${e.nodeIds.map((id) => number.get(id)).join(', ')}`));
    lines.push(`*MATERIAL, NAME=M_${material.materialId}`, '*ELASTIC', `${material.elasticModulus}, ${material.poissonRatio}`);
    lines.push(`*SOLID SECTION, ELSET=${material.materialId}, MATERIAL=M_${material.materialId}`);
  }
  lines.push('*BOUNDARY', `${number.get(built.supportNodeId)}, 2, 2, 0`);
  lines.push('*STEP', '*STATIC', '*DLOAD');
  for (const [key, pressure] of facePressures(loadCaseId)) {
    const [elementId, side] = key.split(':');
    lines.push(`${elementNumber.get(elementId)}, P${FACE_OF_SIDE[side]}, ${pressure}`);
  }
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
    const values = Array.from({ length: 4 }, (_, k) => Number(line.slice(13 + 12 * k, 25 + 12 * k)));
    map.set(Number(line.slice(3, 13)), { sigmaR: values[0], sigmaZ: values[1], sigmaTheta: values[2] });
  }
  return map;
}

const COMPONENTS = ['sigmaR', 'sigmaZ', 'sigmaTheta'];

/** Sections at the Appendix 2 locations, as edges with the coordinate that runs along them. */
function sections() {
  const { idx } = mesh;
  const range = (n, f) => Array.from({ length: n }, (_, k) => f(k));
  // As in extractFlangeResults: where the hub at the ring is at or outside the
  // raised face edge, the ring section starts at the raised face top.
  const jRing = idx.iHub < idx.iRf ? 0 : idx.jRf;
  return [
    { label: 'SH large end (sigma_z)', component: 'sigmaZ', alongR: true, start: R.bore, end: R.hubAtRing, edges: range(idx.iHub, (i) => cellEdge(mesh, i, idx.jTf, 'bottom')) },
    { label: 'SH small end (sigma_z)', component: 'sigmaZ', alongR: true, start: R.bore, end: R.hubAtWeld, edges: range(idx.iHub, (i) => cellEdge(mesh, i, idx.jY - 1, 'top')) },
    { label: 'SR at hub OD (sigma_r)', component: 'sigmaR', alongR: false, start: jRing === 0 ? 0 : mesh.levels.zRf, end: mesh.levels.zTf, edges: range(idx.jTf - jRing, (j) => cellEdge(mesh, idx.iHub, jRing + j, 'left')) },
    { label: 'ST at bore (sigma_theta)', component: 'sigmaTheta', alongR: false, start: 0, end: mesh.levels.zTf, edges: range(idx.jTf, (j) => cellEdge(mesh, 0, j, 'left')) },
  ];
}

/** Membrane and the two linearized surface values from nodal values, quadratic along each edge. */
function linearizeNodal(section, nodal) {
  const t = section.end - section.start;
  let m = 0; let k = 0;
  const gauss = [[-0.7745966692414834, 5 / 9], [0, 8 / 9], [0.7745966692414834, 5 / 9]];
  for (const edge of section.edges) {
    const [a, , c] = edge.nodes;
    const values = edge.nodes.map((n) => nodal.get(n.nodeId)[section.component]);
    const x0 = section.alongR ? a.r : a.z; const x2 = section.alongR ? c.r : c.z;
    for (const [g, w] of gauss) {
      const N = [(g * (g - 1)) / 2, 1 - g * g, (g * (g + 1)) / 2];
      const value = N.reduce((sum, n, q) => sum + n * values[q], 0);
      const x = x0 + ((x2 - x0) * (g + 1)) / 2;
      const dx = (w * Math.abs(x2 - x0)) / 2;
      m += value * dx; k += value * (x - section.start - t / 2) * dx;
    }
  }
  m /= t;
  const slope = (12 * k) / (t * t * t);
  return { membrane: m, atStart: m - (slope * t) / 2, atEnd: m + (slope * t) / 2 };
}

const directory = mkdtempSync(join(tmpdir(), 'flange-ccx-'));
let failures = 0;
const summary = [];
for (const loadCase of run.result.loadCaseResults) {
  const { text, number } = deck(loadCase.loadCaseId);
  const job = join(directory, `${REFERENCE}-${loadCase.loadCaseId}`);
  writeFileSync(`${job}.inp`, text);
  const solve = spawnSync(CCX, [job], { cwd: directory, encoding: 'utf8' });
  if (solve.status !== 0) throw new Error(`ccx failed for ${loadCase.loadCaseId}: ${solve.stdout}${solve.stderr}`);
  const ccxU = parseDisplacements(readFileSync(`${job}.dat`, 'utf8'));
  const ccxS = parseNodalStress(readFileSync(`${job}.frd`, 'utf8'));

  const uScale = Math.max(...loadCase.nodalDisplacements.map((n) => Math.max(Math.abs(n.ur), Math.abs(n.uz))));
  const uDiff = Math.max(...loadCase.nodalDisplacements.map((n) => {
    const [ur, uz] = ccxU.get(number.get(n.nodeId));
    return Math.max(Math.abs(n.ur - ur), Math.abs(n.uz - uz));
  })) / uScale;

  const ours = run.results[loadCase.loadCaseId];
  const theirs = extractFlangeResults(mesh, built.model, {
    nodalDisplacements: mesh.nodes.map((n) => {
      const [ur, uz] = ccxU.get(number.get(n.nodeId));
      return { nodeId: n.nodeId, ur, uz };
    }),
    elementResults: [], supportReactions: [], equilibrium: null,
  });

  // Our averaged nodal stresses, built the same way CalculiX builds its .frd values.
  const sums = new Map();
  for (const sample of loadCase.elementResults.flatMap((e) => e.nodalSamples)) {
    const prior = sums.get(sample.nodeId) ?? { n: 0, sigmaR: 0, sigmaZ: 0, sigmaTheta: 0 };
    prior.n += 1;
    COMPONENTS.forEach((key) => { prior[key] += sample.stress[key]; });
    sums.set(sample.nodeId, prior);
  }
  const ourNodal = new Map([...sums].map(([id, s]) => [id, Object.fromEntries(COMPONENTS.map((key) => [key, s[key] / s.n]))]));
  const ccxNodal = new Map(mesh.nodes.map((n) => [n.nodeId, ccxS.get(number.get(n.nodeId))]));

  const rows = [];
  const lin = sections().map((section) => ({ section, a: linearizeNodal(section, ourNodal), b: linearizeNodal(section, ccxNodal) }));
  const stressScale = Math.max(...lin.flatMap(({ a }) => [Math.abs(a.atStart), Math.abs(a.atEnd)]));
  for (const { section, a, b } of lin) {
    for (const [key, name] of [['atStart', section.alongR ? 'bore side' : 'face side'], ['atEnd', section.alongR ? 'outer side' : 'back side']]) {
      rows.push({ quantity: `${section.label}, ${name}`, ours: Number(a[key].toPrecision(5)), CalculiX: Number(b[key].toPrecision(5)), difference: `${((100 * Math.abs(a[key] - b[key])) / stressScale).toFixed(3)}%`, diff: Math.abs(a[key] - b[key]) / stressScale });
    }
  }
  for (const key of ['ringRotationDeg', 'faceRotationDeg']) {
    rows.push({ quantity: key === 'ringRotationDeg' ? 'ring rotation (deg)' : 'face rotation (deg)', ours: Number(ours[key].toPrecision(5)), CalculiX: Number(theirs[key].toPrecision(5)), difference: `${((100 * Math.abs(ours[key] - theirs[key])) / Math.abs(ours[key])).toFixed(3)}%`, diff: Math.abs(ours[key] - theirs[key]) / Math.abs(ours[key]) });
  }
  const pass = uDiff < 1e-3 && rows.every((row) => row.diff < 5e-3);
  if (!pass) failures += 1;
  console.log(`\n${REFERENCE} ${loadCase.loadCaseId}: ${mesh.elements.length} CAX8 / Q8 elements, ${mesh.nodes.length} nodes`);
  console.log(`  max nodal displacement difference ${(100 * uDiff).toFixed(4)}% of max |u| (${uScale.toExponential(3)} mm)`);
  console.table(rows.map(({ diff: _diff, ...rest }) => rest));
  summary.push({ case: loadCase.loadCaseId, displacement: `${(100 * uDiff).toFixed(4)}%`, status: pass ? 'PASS' : 'FAIL' });
}
console.log(`\nCalculiX ${version} cross-check (displacement tolerance 0.1% of max |u|, linearized nodal stresses 0.5% of the case's largest, rotations 0.5%):`);
console.table(summary);
if (failures) {
  console.error(`${failures} CalculiX flange cross-check case(s) failed.`);
  process.exit(1);
}
console.log('All CalculiX flange cross-check cases passed.');
