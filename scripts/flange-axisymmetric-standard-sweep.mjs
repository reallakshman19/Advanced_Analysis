#!/usr/bin/env node
/**
 * Robustness sweep: every pinned ASME B16.5 weld neck raised-face flange
 * (Class 150 to 2500) with its B16.20 spiral wound gasket goes through the
 * adapter, the mesh, the solver and the result extraction.
 *
 * Each flange runs with up to three bores:
 *   SOURCE  the source's long neck ID column, where it gives a valid profile;
 *   STD     the Schedule STD pipe ID for the same size (test bore);
 *   SCH160  the Schedule 160 pipe ID for the same size (test bore).
 * The two pipe bores bracket thin and thick hubs. They are test inputs for
 * robustness, not a statement of which pipe the owner uses.
 *
 * Loads are scale-free test loads, not design loads and not the Appendix 2
 * placeholders: internal pressure P = 1 MPa, and a bolt load
 * W = 2 P pi (gasket OD / 2)^2 in both bolt-up and operating, which keeps the
 * operating gasket in compression for every size.
 *
 * Every model has the smeared bolt-hole band and a hub fillet at the
 * placeholder radius (hubFilletRadiusFor); --no-fillet runs sharp corners.
 *
 * Gated (exit 1 on failure), for every pipe-bore case and every source-bore
 * case that builds:
 *   - the pinned pipe OD matches the flange hub diameter at the weld (A)
 *     within 0.5 mm (the two tables round differently);
 *   - the solver accepts the model at every mesh level;
 *   - each load case is self-equilibrated (nodal Fz sums to < 1e-9 of W) and
 *     the rigid-body support reaction is round-off (< 1e-8 of W);
 *   - the pipe end section reproduces the closed-end Lame through-wall
 *     average stresses within 1% of the mean hoop stress;
 *   - bolt-up turns the ring and the gasket face the same way as the two
 *     reference flanges (positive rotation) at every mesh level;
 *   - with --levels 4,8 (or any finest level >= 8): ring and face rotations
 *     change by < 5% of the ring rotation between the two finest meshes. On
 *     the default wall 2 and 4 the change is reported, not gated.
 * Flanges whose source bore is missing or gives an invalid profile are listed
 * with the reason; they still run with the two pipe bores.
 * Pass --json <path> to write the full table.
 */
import { writeFileSync } from 'node:fs';
import { calculateAxisymmetricContinuum } from '../src/core/local-continuum/axisymmetric-solver.js';
import { axisymmetricBMatrixAt, axisymmetricConstitutiveMatrix } from '../src/core/local-continuum/axisymmetric-element.js';
import {
  BORE_SOURCES,
  PLACEHOLDER_INPUTS,
  buildFlangeMesh,
  hubFilletRadiusFor,
  buildFlangeModel,
  extractFlangeResults,
  flangeProfileFromPinnedRows,
  pinnedExclusions,
  pinnedPipeRows,
  pinnedStandardIds,
  radii,
} from '../src/core/flange-axisymmetric/index.js';

// The default levels keep the sweep near a minute and check robustness only.
// The rotation change between the two levels is gated only when the finest
// level is at least CONVERGENCE_GATE_MIN_WALL (run with --levels 4,8, about
// 15 minutes): wall 2 is too coarse for the face rotation of small Class 900
// and above flanges, whose raised face sits under the hub.
const LEVELS = process.argv.includes('--levels')
  ? process.argv[process.argv.indexOf('--levels') + 1].split(',').map(Number)
  : [2, 4];
const CONVERGENCE_TOLERANCE = 0.05;
const CONVERGENCE_GATE_MIN_WALL = 8;
const convergenceGated = Math.max(...LEVELS) >= CONVERGENCE_GATE_MIN_WALL;
const withFillet = !process.argv.includes('--no-fillet');
const LAME_TOLERANCE = 0.01;
const TEST_PRESSURE = 1;
// The flange hub diameter at the weld and the pipe OD come from different
// tables and can differ by rounding (457.2 vs 457 mm).
const PIPE_OD_TOLERANCE_MM = 0.5;
const odRoundings = new Set();
const jsonPath = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null;
const material = PLACEHOLDER_INPUTS.material;

const failures = [];
const fail = (label, detail) => failures.push(`${label}: ${detail}`);
const pipes = pinnedPipeRows();
const rows = [];
const sourceBoreNotUsable = [];

function testLoads(profile) {
  const W = 2 * TEST_PRESSURE * Math.PI * (profile.gasket.sealingElementOd / 2) ** 2;
  return { pressure: TEST_PRESSURE, boltLoadSeating: W, boltLoadOperating: W };
}

const GAUSS5 = [
  [-0.9061798459386640, 0.2369268850561891], [-0.5384693101056831, 0.4786286704993665], [0, 0.5688888888888889],
  [0.5384693101056831, 0.4786286704993665], [0.9061798459386640, 0.2369268850561891],
];

/**
 * Through-wall averages of sigma_r, sigma_z and sigma_theta on the pipe end
 * section against the closed-end Lame averages: -P a/(a+b), P a^2/(b^2-a^2)
 * and P a/(b-a). Averages are used because two to four Q8 elements across a
 * thick wall do not resolve the 1/r^2 surface values, while the averages
 * still check the sign and size of every pressure load.
 */
function lameError(mesh, lcOp) {
  const R = mesh.radii;
  const disp = new Map(lcOp.nodalDisplacements.map((row) => [row.nodeId, [row.ur, row.uz]]));
  const D = axisymmetricConstitutiveMatrix({ materialId: 'STEEL', ...material });
  const sums = [0, 0, 0];
  for (let i = 0; i < mesh.idx.iHubColumns; i += 1) {
    const cell = mesh.cells.get(`${i},${mesh.idx.jEnd - 1}`);
    const nodes = cell.nodeIds.map((id) => mesh.nodeMap.get(id));
    const ue = cell.nodeIds.flatMap((id) => disp.get(id));
    const length = Math.abs(nodes[2].r - nodes[3].r);
    for (const [xi, w] of GAUSS5) {
      const { B } = axisymmetricBMatrixAt('Q8', nodes, xi, 1);
      const strain = B.map((row) => row.reduce((s, v, k) => s + v * ue[k], 0));
      const [sr, sz, st] = D.map((row) => row.reduce((s, v, k) => s + v * strain[k], 0));
      sums[0] += sr * w * (length / 2); sums[1] += sz * w * (length / 2); sums[2] += st * w * (length / 2);
    }
  }
  const a = R.bore; const b = R.hubAtWeld; const P = TEST_PRESSURE;
  const mean = sums.map((v) => v / (b - a));
  const lame = [-(P * a) / (a + b), (P * a * a) / (b * b - a * a), (P * a) / (b - a)];
  return Math.max(...mean.map((v, k) => Math.abs(v - lame[k]))) / lame[2];
}

function runCase(id, bore, profile) {
  const label = `${id} ${bore.label}`;
  const loads = testLoads(profile);
  const W = loads.boltLoadSeating;
  const levels = [];
  for (const wallDivisions of LEVELS) {
    const mesh = buildFlangeMesh(profile, { wallDivisions, hubFilletRadius: withFillet ? hubFilletRadiusFor(profile) : 0 });
    const built = buildFlangeModel(mesh, loads, material);
    const result = calculateAxisymmetricContinuum(built.model);
    if (result.qualification.state !== 'ACCEPTED') {
      fail(label, `solver rejected wall ${wallDivisions}: ${JSON.stringify(result.diagnostics).slice(0, 200)}`);
      return null;
    }
    for (const lc of built.model.loadCases) {
      const sumFz = lc.nodalRingForces.reduce((s, f) => s + f.fz, 0);
      if (!(Math.abs(sumFz) < 1e-9 * W)) fail(label, `${lc.loadCaseId} wall ${wallDivisions} nodal Fz sums to ${sumFz.toExponential(2)} N`);
    }
    const reaction = Math.max(...result.loadCaseResults.map((lc) => Math.abs(lc.supportReactions.find((row) => row.dof.endsWith(':UZ')).reaction) / W));
    if (!(reaction < 1e-8)) fail(label, `support reaction ${reaction.toExponential(2)} of W at wall ${wallDivisions}`);
    const byCase = Object.fromEntries(result.loadCaseResults.map((lc) => [lc.loadCaseId, extractFlangeResults(mesh, built.model, lc)]));
    const up = byCase.BOLT_UP;
    if (!(up.ringRotationRad > 0 && up.faceRotationRad > 0)) {
      fail(label, `bolt-up rotation sign at wall ${wallDivisions}: ring ${up.ringRotationDeg.toExponential(3)}, face ${up.faceRotationDeg.toExponential(3)} deg`);
    }
    levels.push({ wallDivisions, elements: mesh.elements.length, mesh, result, byCase });
  }
  const finest = levels[levels.length - 1];
  const lame = lameError(finest.mesh, finest.result.loadCaseResults.find((lc) => lc.loadCaseId === 'OPERATING'));
  if (!(lame < LAME_TOLERANCE)) fail(label, `pipe end differs from closed-end Lame by ${(100 * lame).toFixed(2)}%`);
  const [prev, last] = levels.slice(-2);
  const change = {};
  // Both rotations are judged against the ring rotation of the same load
  // case: on small high-class flanges the raised face sits inside the hub and
  // the face rotation is near zero, where a relative change means nothing.
  for (const lc of ['BOLT_UP', 'OPERATING']) {
    const scale = Math.abs(last.byCase[lc].ringRotationRad);
    for (const key of ['ringRotationRad', 'faceRotationRad']) {
      const v0 = last.byCase[lc][key]; const v1 = prev.byCase[lc][key];
      change[`${lc}.${key}`] = Math.abs(v0 - v1) / scale;
    }
  }
  const worstChange = Math.max(...Object.values(change));
  if (convergenceGated && !(worstChange < CONVERGENCE_TOLERANCE)) {
    const [key] = Object.entries(change).sort((a, b) => b[1] - a[1])[0];
    fail(label, `${key} changes ${(100 * worstChange).toFixed(2)}% between wall ${prev.wallDivisions} and ${last.wallDivisions}`);
  }
  const up = last.byCase.BOLT_UP; const op = last.byCase.OPERATING;
  return {
    referenceId: id, bore: bore.label, boreMm: profile.bore, boreSource: profile.boreSource,
    rfIncludedInTf: profile.raisedFaceIncludedInTf, hubWiderThanRaisedFace: radii(profile).hubAtRing >= radii(profile).raisedFace,
    elements: levels.map((l) => l.elements), lameError: lame, worstRotationChange: worstChange,
    boltLoadN: loads.boltLoadSeating,
    boltUp: { ringRotationDeg: up.ringRotationDeg, faceRotationDeg: up.faceRotationDeg, hubLargeOuter: up.hubLargeEnd.outerSurface, ringRadialBack: up.ringRadialAtHub.backSurface },
    operating: { ringRotationDeg: op.ringRotationDeg, faceRotationDeg: op.faceRotationDeg, hubLargeOuter: op.hubLargeEnd.outerSurface, ringRadialBack: op.ringRadialAtHub.backSurface },
  };
}

const started = Date.now();
for (const id of pinnedStandardIds()) {
  const nps = id.match(/NPS(.+)-CL/)[1];
  let source = null;
  try { source = flangeProfileFromPinnedRows(id, { fillBore: false }); } catch (error) { sourceBoreNotUsable.push({ referenceId: id, reason: error.message.replace(/^[^:]+: /, '') }); }
  const cases = source ? [{ label: 'SOURCE', profile: source }] : [];
  for (const [label, schedule] of [['STD', 'STD'], ['SCH160', '160']]) {
    const pipe = pipes.find((p) => p.nps === nps && p.schedule === schedule);
    let profile;
    try {
      profile = flangeProfileFromPinnedRows(id, { bore: pipe.idMm, boreBasis: BORE_SOURCES.PIPE_SCHEDULE_TEST_BORE });
    } catch (error) { fail(`${id} ${label}`, error.message); continue; }
    if (Math.abs(pipe.odMm - profile.hubDiaAtWeld) > PIPE_OD_TOLERANCE_MM) fail(`${id} ${label}`, `pipe OD ${pipe.odMm} differs from hub diameter at weld ${profile.hubDiaAtWeld}`);
    if (pipe.odMm !== profile.hubDiaAtWeld) odRoundings.add(`${id.replace('WN-RF-', '')} A ${profile.hubDiaAtWeld} vs pipe ${pipe.odMm}`);
    cases.push({ label, profile });
  }
  for (const c of cases) {
    try {
      const row = runCase(id, c, c.profile);
      if (row) rows.push(row);
    } catch (error) { fail(`${id} ${c.label}`, error.message); }
  }
}
const seconds = (Date.now() - started) / 1000;

const byClass = {};
for (const row of rows) {
  const cls = row.referenceId.match(/CL(\d+)$/)[1];
  byClass[cls] ??= { flanges: new Set(), cases: 0, worstLame: 0, worstRotationChange: 0, ringRotationDeg: [Infinity, -Infinity] };
  const c = byClass[cls];
  c.flanges.add(row.referenceId); c.cases += 1;
  c.worstLame = Math.max(c.worstLame, row.lameError);
  c.worstRotationChange = Math.max(c.worstRotationChange, row.worstRotationChange);
  c.ringRotationDeg = [Math.min(c.ringRotationDeg[0], row.boltUp.ringRotationDeg), Math.max(c.ringRotationDeg[1], row.boltUp.ringRotationDeg)];
}
console.log(`Sweep of ${pinnedStandardIds().length} pinned flanges, ${rows.length} cases solved at wall ${LEVELS.join('/')} in ${seconds.toFixed(0)} s (test loads: P = ${TEST_PRESSURE} MPa, W = 2 P pi (gasket OD/2)^2; ${withFillet ? 'hub fillet at the placeholder radius' : 'sharp hub corner'}; bolt-hole band).`);
console.table(Object.fromEntries(Object.entries(byClass).sort((a, b) => Number(a[0]) - Number(b[0])).map(([cls, c]) => [`Class ${cls}`, {
  flanges: c.flanges.size, cases: c.cases,
  'worst Lame error': `${(100 * c.worstLame).toFixed(3)}%`,
  [`worst rotation change${convergenceGated ? '' : ' (reported, not gated)'}`]: `${(100 * c.worstRotationChange).toFixed(2)}%`,
  'bolt-up ring rotation range (deg, test load)': `${c.ringRotationDeg[0].toFixed(4)} to ${c.ringRotationDeg[1].toFixed(4)}`,
}])));
console.log(`\nSource bore not usable for ${sourceBoreNotUsable.length} flanges (they ran with the two pipe bores only):`);
const reasons = {};
for (const row of sourceBoreNotUsable) (reasons[row.reason] ??= []).push(row.referenceId.replace('WN-RF-', ''));
for (const [reason, ids] of Object.entries(reasons)) console.log(`  ${ids.length}  ${reason}\n      ${ids.join(' ')}`);
if (odRoundings.size) console.log(`\nPipe OD and hub diameter at weld differ by rounding (within ${PIPE_OD_TOLERANCE_MM} mm): ${[...odRoundings].join('; ')}`);
console.log(`\nNot pinned (${pinnedExclusions().length}): ${pinnedExclusions().map((e) => `${e.referenceId.replace('WN-RF-', '')} (${e.reason})`).join('; ')}`);
if (jsonPath) writeFileSync(jsonPath, `${JSON.stringify({ levels: LEVELS, testPressure: TEST_PRESSURE, rows, sourceBoreNotUsable, excluded: pinnedExclusions(), failures }, null, 1)}\n`);
console.log(`\n${failures.length === 0 ? 'PASS' : 'FAIL'}  ${rows.length} cases; ${failures.length} failures`);
for (const f of failures) console.log(`FAIL  ${f}`);
process.exit(failures.length === 0 ? 0 : 1);
