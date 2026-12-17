#!/usr/bin/env node
/**
 * Milestone 2 evidence: two B16.5 weld neck reference flanges on the
 * axisymmetric local-continuum route, bolt-up and operating, with mesh
 * convergence, bolt-hole treatment and hub fillet sensitivities, and the
 * low and high torque preload assembly cases.
 *
 * Model choices (owner's decision, 16 Dec 2026): smeared bolt-hole band and
 * a hub-to-ring fillet. The fillet radius, the torque, the nut factor and the
 * scatter are placeholders.
 *
 * Gated (exit 1 on failure):
 *   - pinned PipeComponentData values feed the profile unchanged;
 *   - every load component's nodal forces sum to its analytic resultant;
 *   - the solver accepts every model and the rigid-body support reaction is
 *     round-off (< 1e-8 of the bolt load);
 *   - the pipe end, far from the flange, reproduces the closed-end Lame
 *     stresses under the operating load (sign and size of every pressure load);
 *   - between the two finest meshes every reported stress changes by < 2% of
 *     the largest reported stress of its load case, and every rotation by
 *     < 2% of itself;
 *   - the solid ring (holes ignored) is stiffer than the smeared hole band;
 *   - the hub fillet makes the ring stiffer than the sharp corner;
 *   - the torque cases are the bolt-up case scaled by their bolt loads
 *     (linear model, 1e-9).
 *
 * Every number is linear-elastic FEA driven by PLACEHOLDER Appendix 2 inputs;
 * none is a code result. Pass --json <path> to write the full result table.
 */
import { writeFileSync } from 'node:fs';
import {
  LOAD_CASE_IDS,
  PLACEHOLDER_INPUTS,
  analyseReferenceFlange,
  annularTractionForces,
  boundaryEdges,
  pinnedReferenceIds,
} from '../src/core/flange-axisymmetric/index.js';
import { axisymmetricBMatrixAt, axisymmetricConstitutiveMatrix } from '../src/core/local-continuum/axisymmetric-element.js';

const LEVELS = [2, 4, 8, 16];
const CONVERGENCE_TOLERANCE = 0.02;
const jsonPath = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null;

let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`);
};

const QUANTITIES = [
  ['hubLargeEnd.outerSurface', 'SH large end, outer surface (linearized sigma_z)'],
  ['hubLargeEnd.boreSurface', 'SH large end, bore surface'],
  ['hubSmallEnd.outerSurface', 'SH small end, outer surface (linearized sigma_z)'],
  ['hubSmallEnd.boreSurface', 'SH small end, bore surface'],
  ['ringRadialAtHub.faceSurface', 'SR at hub OD, gasket-face surface (linearized sigma_r)'],
  ['ringRadialAtHub.backSurface', 'SR at hub OD, ring back surface'],
  ['boreHoop.atFace', 'ST at bore, gasket face (sigma_theta)'],
  ['boreHoop.atRingBack', 'ST at bore, ring back plane'],
  ['boreHoop.membrane', 'ST at bore, average over tf'],
  ['ringRotationDeg', 'ring rotation (deg)'],
  ['faceRotationDeg', 'face rotation across gasket (deg)'],
];
const get = (object, path) => path.split('.').reduce((value, key) => value[key], object);

const report = { placeholderInputs: PLACEHOLDER_INPUTS, levels: LEVELS, flanges: {} };

for (const referenceId of pinnedReferenceIds()) {
  console.log(`\n=== ${referenceId} ===`);
  const runs = LEVELS.map((wallDivisions) => analyseReferenceFlange(referenceId, { wallDivisions }));
  const finest = runs.at(-1);
  const { profile, loads, mesh, built } = finest;

  // Pinned values reach the profile unchanged.
  const expected = {
    'WN-RF-NPS4-CL150': { flangeOd: 230, flangeThickness: 22.3, hubDiaAtRing: 135, hubDiaAtWeld: 114.3, lengthThroughHub: 75, bore: 102.3, boltCircleDia: 190.5, boltCount: 8, boltHoleDia: 19.05, raisedFaceDia: 157.2 },
    'WN-RF-NPS12-CL300': { flangeOd: 520, flangeThickness: 49.3, hubDiaAtRing: 375, hubDiaAtWeld: 323.8, lengthThroughHub: 129, bore: 304.8, boltCircleDia: 450.8, boltCount: 16, boltHoleDia: 31.75, raisedFaceDia: 381 },
  }[referenceId];
  check('pinned rows reach the profile unchanged', Object.entries(expected).every(([key, value]) => profile[key] === value));

  // Load resultants.
  const R = mesh.radii;
  const tr = built.tractions;
  const sumFz = (forces) => [...forces.values()].reduce((s, f) => s + f[1], 0);
  const sumFr = (forces) => [...forces.values()].reduce((s, f) => s + f[0], 0);
  const face = boundaryEdges(mesh, 'FACE');
  const back = boundaryEdges(mesh, 'RING_BACK');
  const bore = boundaryEdges(mesh, 'BORE');
  const op = built.appliedResultants.OPERATING;
  const resultants = [
    ['bolt load, bolt-up', -sumFz(annularTractionForces(back, { from: tr.boltBand.from, to: tr.boltBand.to, tz: tr.boltBand.tzBoltUp })), loads.boltLoadSeating],
    ['gasket reaction, operating', sumFz(annularTractionForces(face, { from: tr.gasket.from, to: tr.gasket.to, tz: tr.gasket.tzOperating })), op.gasketReaction],
    ['pressure on face inside gasket', sumFz(annularTractionForces(face, { from: R.bore, to: R.gasketInner, tz: tr.pressure })), op.faceInsideGasket],
    ['pressure on bore (radial total)', sumFr(annularTractionForces(bore, { from: 0, to: mesh.levels.zEnd, tr: tr.pressure })), op.boreRadialTotal],
  ];
  for (const [label, got, want] of resultants) check(`resultant: ${label}`, Math.abs(got - want) <= 1e-9 * Math.abs(want), `${got.toFixed(3)} N vs ${want.toFixed(3)} N`);
  check('operating gasket reaction closes axial balance', Math.abs(op.boltLoad - op.gasketReaction - op.faceInsideGasket - op.endCap) < 1e-6 * op.boltLoad);

  // Solver acceptance and support reaction.
  const worstReaction = Math.max(...runs.flatMap((run) => run.result.loadCaseResults.map((lc) => (
    Math.abs(lc.supportReactions.find((row) => row.dof.endsWith(':UZ')).reaction) / run.loads.boltLoadSeating))));
  check('solver accepted every mesh; support reaction < 1e-8 of bolt load', worstReaction < 1e-8, `worst ${worstReaction.toExponential(2)}`);

  // Pipe end versus closed-end Lame (operating case, finest mesh).
  const lcOp = finest.result.loadCaseResults.find((lc) => lc.loadCaseId === 'OPERATING');
  const disp = new Map(lcOp.nodalDisplacements.map((row) => [row.nodeId, [row.ur, row.uz]]));
  const corner = mesh.cells.get(`0,${mesh.idx.jEnd - 1}`);
  const nodes = corner.nodeIds.map((id) => mesh.nodeMap.get(id));
  const { B } = axisymmetricBMatrixAt('Q8', nodes, -1, 1);
  const ue = corner.nodeIds.flatMap((id) => disp.get(id));
  const strain = B.map((row) => row.reduce((s, v, k) => s + v * ue[k], 0));
  const D = axisymmetricConstitutiveMatrix({ materialId: 'STEEL', ...PLACEHOLDER_INPUTS.material });
  const [sr, sz, st] = D.map((row) => row.reduce((s, v, k) => s + v * strain[k], 0));
  const a = R.bore; const b = R.hubAtWeld; const P = loads.pressure;
  const lame = { sr: -P, sz: (P * a * a) / (b * b - a * a), st: (P * (a * a + b * b)) / (b * b - a * a) };
  const lameError = Math.max(Math.abs(sr - lame.sr), Math.abs(sz - lame.sz), Math.abs(st - lame.st)) / lame.st;
  check('pipe end bore stresses match closed-end Lame', lameError < 0.01,
    `sigma_theta ${st.toFixed(3)} vs ${lame.st.toFixed(3)}, sigma_z ${sz.toFixed(3)} vs ${lame.sz.toFixed(3)}, sigma_r ${sr.toFixed(3)} vs ${lame.sr.toFixed(3)} MPa`);

  // Convergence table.
  const unconverged = [];
  const flangeReport = { profile, loads, pipeLength: mesh.levels.pipeLength, holeBandModulusFactor: mesh.holeBandModulusFactor, meshes: runs.map((run) => ({ wallDivisions: run.mesh.wallDivisions, ...run.counts })), cases: {} };
  for (const lc of ['BOLT_UP', 'OPERATING']) {
    const rows = [];
    flangeReport.cases[lc] = {};
    // Stresses are judged against the largest reported stress of the case, so a
    // near-zero stress is not held to a relative tolerance it cannot meet;
    // rotations are judged relative to themselves.
    const stressScale = Math.max(...QUANTITIES.filter(([path]) => !path.includes('Rotation'))
      .map(([path]) => Math.abs(get(finest.results[lc], path))));
    for (const [path, label] of QUANTITIES) {
      const values = runs.map((run) => get(run.results[lc], path));
      const [v2, v1, v0] = values.slice(-3);
      const scale = path.includes('Rotation') ? Math.abs(v0) : stressScale;
      const change = Math.abs(v0 - v1) / scale;
      // Richardson estimate from the three finest meshes, when the sequence is monotone.
      const ratio = (v1 - v2) !== 0 ? (v0 - v1) / (v1 - v2) : 0;
      const extrapolated = ratio > 0 && ratio < 1 ? v0 + ((v0 - v1) * ratio) / (1 - ratio) : null;
      if (change >= CONVERGENCE_TOLERANCE) unconverged.push(`${lc} ${label}: ${(100 * change).toFixed(2)}%`);
      rows.push({ quantity: label, ...Object.fromEntries(values.map((v, k) => [`wall ${LEVELS[k]}`, Number(v.toPrecision(5))])), 'last change (of scale)': `${(100 * change).toFixed(2)}%`, extrapolated: extrapolated === null ? '-' : Number(extrapolated.toPrecision(5)) });
      flangeReport.cases[lc][path] = { values, lastChange: change, extrapolated };
    }
    console.log(`\n${referenceId} ${lc} (MPa unless noted; elements: ${runs.map((run) => run.counts.elements).join(' / ')})`);
    console.table(rows);
    flangeReport.cases[lc].peakGaussPointVonMises = finest.results[lc].peakGaussPointVonMises;
  }
  check(`${referenceId} reported quantities change < ${100 * CONVERGENCE_TOLERANCE}% between the two finest meshes`, unconverged.length === 0, unconverged.join('; '));

  // Bolt-hole treatment sensitivity at the second finest mesh.
  const smeared = runs.at(-2);
  const solid = analyseReferenceFlange(referenceId, { wallDivisions: smeared.mesh.wallDivisions, holeTreatment: 'SOLID_RING' });
  const sens = ['BOLT_UP', 'OPERATING'].map((lc) => ({
    case: lc,
    'ring rotation smeared (deg)': Number(smeared.results[lc].ringRotationDeg.toPrecision(4)),
    'ring rotation solid (deg)': Number(solid.results[lc].ringRotationDeg.toPrecision(4)),
    'rotation change': `${(100 * (solid.results[lc].ringRotationDeg / smeared.results[lc].ringRotationDeg - 1)).toFixed(1)}%`,
    'SH large end smeared': Number(smeared.results[lc].hubLargeEnd.outerSurface.toPrecision(4)),
    'SH large end solid': Number(solid.results[lc].hubLargeEnd.outerSurface.toPrecision(4)),
  }));
  console.log(`\n${referenceId} bolt-hole treatment (hole band modulus factor ${smeared.mesh.holeBandModulusFactor.toFixed(3)}, wall ${smeared.mesh.wallDivisions})`);
  console.table(sens);
  check(`${referenceId} solid ring is stiffer than the smeared hole band`, sens.every((row) => row['ring rotation solid (deg)'] < row['ring rotation smeared (deg)']));
  flangeReport.holeSensitivity = sens;

  // Hub fillet sensitivity at the second finest mesh.
  const sharp = analyseReferenceFlange(referenceId, { wallDivisions: smeared.mesh.wallDivisions, hubFilletRadius: 0 });
  const filletRows = ['BOLT_UP', 'OPERATING'].map((lc) => ({
    case: lc,
    'ring rotation fillet (deg)': Number(smeared.results[lc].ringRotationDeg.toPrecision(4)),
    'ring rotation sharp (deg)': Number(sharp.results[lc].ringRotationDeg.toPrecision(4)),
    'SH large end fillet': Number(smeared.results[lc].hubLargeEnd.outerSurface.toPrecision(4)),
    'SH large end sharp': Number(sharp.results[lc].hubLargeEnd.outerSurface.toPrecision(4)),
    'SR back fillet': Number(smeared.results[lc].ringRadialAtHub.backSurface.toPrecision(4)),
    'SR back sharp': Number(sharp.results[lc].ringRadialAtHub.backSurface.toPrecision(4)),
  }));
  console.log(`\n${referenceId} hub fillet (placeholder radius ${smeared.mesh.hubFillet.radius.toFixed(2)} mm, SH read at z = ${smeared.results.BOLT_UP.hubLargeEnd.level.toFixed(2)} mm with the fillet and at tf without, wall ${smeared.mesh.wallDivisions})`);
  console.table(filletRows);
  check(`${referenceId} hub fillet makes the ring stiffer than the sharp corner`, filletRows.every((row) => row['ring rotation fillet (deg)'] < row['ring rotation sharp (deg)']));
  flangeReport.hubFillet = { radius: smeared.mesh.hubFillet.radius, footRadius: smeared.mesh.hubFillet.footRadius, topLevel: smeared.mesh.hubFillet.topLevel, sensitivity: filletRows };

  // Torque preload assembly cases at the finest mesh.
  const tq = loads.torquePreload;
  const torqueRows = [];
  let worstLinearity = 0;
  for (const lc of [LOAD_CASE_IDS.BOLT_UP_TORQUE_LOW, LOAD_CASE_IDS.BOLT_UP, LOAD_CASE_IDS.BOLT_UP_TORQUE_HIGH]) {
    const r = finest.results[lc];
    const W = built.appliedResultants[lc].boltLoad;
    if (lc !== LOAD_CASE_IDS.BOLT_UP) {
      const scaled = (value) => value * (W / loads.boltLoadSeating);
      const base = finest.results.BOLT_UP;
      for (const [path] of QUANTITIES) {
        const scale = path.includes('Rotation') ? Math.abs(get(base, path)) : Math.abs(base.hubLargeEnd.outerSurface);
        worstLinearity = Math.max(worstLinearity, Math.abs(get(r, path) - scaled(get(base, path))) / (scale * (W / loads.boltLoadSeating)));
      }
    }
    torqueRows.push({
      case: lc, 'bolt load (kN)': Number((W / 1000).toPrecision(5)),
      'SH large end outer': Number(r.hubLargeEnd.outerSurface.toPrecision(4)),
      'SR back': Number(r.ringRadialAtHub.backSurface.toPrecision(4)),
      'ST bore membrane': Number(r.boreHoop.membrane.toPrecision(4)),
      'ring rotation (deg)': Number(r.ringRotationDeg.toPrecision(4)),
      'face rotation (deg)': Number(r.faceRotationDeg.toPrecision(4)),
    });
  }
  const where = loads.boltLoadSeating < tq.totalLow ? 'below the low torque case' : loads.boltLoadSeating > tq.totalHigh ? 'above the high torque case' : 'inside the torque range';
  console.log(`\n${referenceId} torque preload (placeholder ${tq.torqueNm} N m per bolt, K = ${tq.nutFactor}, d = ${tq.nominalDiameter.toFixed(3)} mm, +/-${100 * tq.scatter}%; target ${(tq.perBoltTarget / 1000).toFixed(1)} kN per bolt${tq.boltStressOnRootArea ? `, ${tq.boltStressOnRootArea.target.toFixed(0)} MPa on the placeholder root area` : ''}). Appendix 2 bolt-up load is ${where}.`);
  console.table(torqueRows);
  check(`${referenceId} torque cases are the bolt-up case scaled by bolt load`, worstLinearity < 1e-9, `worst ${worstLinearity.toExponential(2)}`);
  flangeReport.torquePreload = { estimate: tq, appendix2BoltUpIs: where, cases: torqueRows };
  report.flanges[referenceId] = flangeReport;
}

if (jsonPath) writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
console.log('\nAll values above use PLACEHOLDER inputs (gasket m and y, bolt allowables, root areas, design pressure, E, hub fillet radius, bolt torque, nut factor and scatter). They are not code values.');
if (failures) {
  console.error(`${failures} check(s) failed.`);
  process.exit(1);
}
console.log('All flange reference checks passed.');
