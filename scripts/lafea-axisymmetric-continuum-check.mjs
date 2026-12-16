#!/usr/bin/env node
/**
 * Axisymmetric local-continuum formulation check (flange FEA milestone 1).
 *
 * Verifies the T6/Q8 axisymmetric element, loads and solver against:
 *   - element qualification (symmetry, axial rigid mode, radial translation
 *     is not rigid, constant-strain patch, no spurious zero-energy modes),
 *     including elements with nodes on the axis and distorted elements;
 *   - the independently written Bucket B BB-10 axisymmetric Q8 kernel
 *     (stiffness on a distorted element, r > 0);
 *   - Lame thick cylinder (open end, closed end, plane strain) with a mesh
 *     convergence sequence;
 *   - simply supported solid circular plate under uniform pressure and under
 *     a ring load (Kirchhoff, plus the Mindlin shear addition), including
 *     on-axis stress recovery;
 *   - axis and input rejection rules, full-circumference load totals and
 *     deterministic replay.
 *
 * Prints a table of errors against closed form and exits non-zero on any
 * failure. `--json <path>` also writes the measured errors.
 */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import {
  AXISYMMETRIC_FORMULATION,
  axisymmetricElementEvidence,
  axisymmetricConstitutiveMatrix,
  axisymmetricStiffnessMatrix,
  calculateAxisymmetricContinuum,
  FORMULATIONS,
} from '../src/core/local-continuum/index.js';
import { axisymmetricQ8Element } from '../src/core/bucket-b/axisymmetric-q8-kernel.js';
import {
  sparseCholeskyFactorize,
  assembleSparseSymmetric,
  partitionSparseSystem,
} from '../src/core/lafea-linear-solve/index.js';
import {
  STEEL, lame, model, plateRigidity, rectangleMesh,
  ringLoadShearDeflection, ssPlateRingLoadCentreDeflection,
  ssPlateUniformCentreDeflection, ssPlateUniformCentreSurfaceStress,
  uniformLoadShearDeflection,
} from './lafea-axisymmetric-fixtures.mjs';

const E = STEEL.elasticModulus;
const NU = STEEL.poissonRatio;
const G = E / (2 * (1 + NU));
const results = [];
let failures = 0;

function check(id, fn) {
  try {
    const detail = fn();
    results.push({ id, status: 'PASS', ...(detail ?? {}) });
  } catch (error) {
    failures += 1;
    results.push({ id, status: 'FAIL', message: error.message });
  }
}

function solve(m) {
  const result = calculateAxisymmetricContinuum(m);
  assert.equal(result.qualification.state, 'ACCEPTED', JSON.stringify(result.diagnostics));
  return result;
}

const rel = (actual, expected) => Math.abs(actual - expected) / Math.abs(expected);

// ---------------------------------------------------------------- element
const elementCases = {
  Q8_REGULAR: { type: 'Q8', nodes: [[50, 0], [60, 0], [60, 12], [50, 12], [55, 0], [60, 6], [55, 12], [50, 6]] },
  Q8_DISTORTED: { type: 'Q8', nodes: [[40, -2], [63, 1], [58, 15], [45, 11], [51, -0.5], [61, 8], [52, 13.5], [42, 4]] },
  Q8_ON_AXIS: { type: 'Q8', nodes: [[0, 0], [10, 0], [10, 5], [0, 5], [5, 0], [10, 2.5], [5, 5], [0, 2.5]] },
  T6_REGULAR: { type: 'T6', nodes: [[50, 0], [60, 0], [50, 12], [55, 0], [55, 6], [50, 6]] },
  T6_CURVED: { type: 'T6', nodes: [[50, 0], [62, 1], [51, 12], [56, -0.6], [57.5, 6.8], [49.4, 6]] },
  T6_ON_AXIS_EDGE: { type: 'T6', nodes: [[0, 0], [10, 0], [0, 6], [5, 0], [5, 3], [0, 3]] },
  T6_ON_AXIS_VERTEX: { type: 'T6', nodes: [[0, 0], [10, 0], [10, 6], [5, 0], [10, 3], [5, 3]] },
};

for (const [name, spec] of Object.entries(elementCases)) {
  check(`ELEMENT_QUALIFICATION_${name}`, () => {
    const nodes = spec.nodes.map(([r, z], i) => ({ nodeId: `N${i}`, r, z }));
    const evidence = axisymmetricElementEvidence(
      { elementId: name, elementType: spec.type, nodeIds: nodes.map((n) => n.nodeId), materialId: 'STEEL' },
      nodes,
      STEEL,
    );
    assert.equal(evidence.qualification.accepted, true);
    // No spurious zero-energy modes: with one axial DOF fixed (removing the
    // only rigid mode) and the radial DOF of axis nodes fixed (the solver's
    // own condition), the element stiffness must be positive definite.
    const fixed = new Map([[1, 0]]);
    nodes.forEach((node, i) => { if (node.r === 0) fixed.set(2 * i, 0); });
    const size = 2 * nodes.length;
    const matrix = assembleSparseSymmetric(size, [{ indices: [...Array(size).keys()], localMatrix: evidence.localStiffnessMatrix }]);
    const { freeMatrix } = partitionSparseSystem(matrix, Array(size).fill(0), fixed);
    const scale = Math.max(...evidence.localStiffnessMatrix.map((row, i) => row[i]));
    sparseCholeskyFactorize(freeMatrix, 1e-12 * scale);
    return { patchResidual: evidence.qualification.constantStrainPatchResidual };
  });
}

check('CROSS_CHECK_Q8_STIFFNESS_VS_BB10_KERNEL', () => {
  const spec = elementCases.Q8_DISTORTED;
  const nodes = spec.nodes.map(([r, z], i) => ({ nodeId: `N${i}`, r, z }));
  const ours = axisymmetricStiffnessMatrix('Q8', nodes, axisymmetricConstitutiveMatrix(STEEL)).stiffness;
  const theirs = axisymmetricQ8Element({ elementId: 'X', nodes, material: { youngsModulus: E, poissonRatio: NU } }).stiffness;
  const scale = Math.max(...theirs.flat().map(Math.abs));
  const diff = Math.max(...ours.flatMap((row, i) => row.map((value, j) => Math.abs(value - theirs[i][j]))));
  assert.ok(diff <= 1e-12 * scale, `max difference ${diff} vs scale ${scale}`);
  return { maximumRelativeDifference: diff / scale };
});

check('PLANAR_FORMULATIONS_UNCHANGED', () => {
  assert.deepEqual(Object.keys(FORMULATIONS).sort(), ['PLANE_STRAIN', 'PLANE_STRAIN_BBAR', 'PLANE_STRESS']);
  assert.equal(AXISYMMETRIC_FORMULATION, 'AXISYMMETRIC');
});

// ---------------------------------------------------------------- Lame
const A_IN = 100; const B_OUT = 200; const P = 10; const H = 20;

function lameModel(type, nr, end) {
  const mesh = rectangleMesh({ r0: A_IN, r1: B_OUT, z0: 0, z1: H, nr, nz: 1, elementType: type });
  const constraints = mesh.nodes.filter((n) => n.z === 0).map((n) => ({ nodeId: n.nodeId, dof: 'UZ', value: 0 }));
  if (end === 'PLANE_STRAIN') {
    mesh.nodes.filter((n) => n.z === H).forEach((n) => constraints.push({ nodeId: n.nodeId, dof: 'UZ', value: 0 }));
  }
  const ref = lame({ a: A_IN, b: B_OUT, p: P, E, nu: NU, end });
  const edgePressures = mesh.edgesWhere((n) => n.r === A_IN).map((e, i) => ({ loadId: `P${i}`, ...e, pressure: P }));
  const edgeTractions = end === 'CLOSED'
    ? mesh.edgesWhere((n) => n.z === H).map((e, i) => ({ loadId: `T${i}`, ...e, tr: 0, tz: ref.sigmaZ() }))
    : [];
  return { mesh, ref, m: model({ modelIdentity: `lame-${type}-${nr}-${end}`, mesh, constraints, loadCases: [{ loadCaseId: 'LC1', edgePressures, edgeTractions }] }) };
}

function lameErrors(type, nr, end) {
  const { ref, m } = lameModel(type, nr, end);
  const lc = solve(m).loadCaseResults[0];
  const uScale = ref.ur(A_IN);
  const sScale = ref.sigmaTheta(A_IN);
  let ur = 0; let uz = 0; let sr = 0; let st = 0; let sz = 0; let trz = 0;
  for (const n of lc.nodalDisplacements) {
    ur = Math.max(ur, Math.abs(n.ur - ref.ur(n.r)) / uScale);
    uz = Math.max(uz, Math.abs(n.uz - ref.epsilonZ * n.z) / uScale);
  }
  for (const e of lc.elementResults) {
    for (const g of e.gaussPointResults) {
      sr = Math.max(sr, Math.abs(g.stress.sigmaR - ref.sigmaR(g.r)) / sScale);
      st = Math.max(st, Math.abs(g.stress.sigmaTheta - ref.sigmaTheta(g.r)) / sScale);
      sz = Math.max(sz, Math.abs(g.stress.sigmaZ - ref.sigmaZ()) / sScale);
      trz = Math.max(trz, Math.abs(g.stress.tauRZ) / sScale);
    }
  }
  return { lc, ur, uz, stress: Math.max(sr, st, sz, trz), sr, st, sz };
}

const lameTable = [];
for (const type of ['Q8', 'T6']) {
  for (const end of ['OPEN', 'CLOSED', 'PLANE_STRAIN']) {
    check(`LAME_${end}_${type}_CONVERGENCE`, () => {
      const levels = [2, 4, 8, 16].map((nr) => ({ nr, ...lameErrors(type, nr, end) }));
      levels.forEach((row) => lameTable.push({ case: `Lame ${end.toLowerCase()} ${type}`, nr: row.nr, urError: row.ur, stressError: row.stress }));
      for (let k = 1; k < levels.length; k += 1) {
        assert.ok(levels[k].ur < levels[k - 1].ur, `radial displacement error did not decrease at nr=${levels[k].nr}`);
        assert.ok(levels[k].stress < levels[k - 1].stress, `stress error did not decrease at nr=${levels[k].nr}`);
      }
      const finest = levels[levels.length - 1];
      const rate = Math.log2(levels[2].stress / finest.stress);
      assert.ok(finest.ur < 1e-4, `finest radial displacement error ${finest.ur}`);
      assert.ok(finest.uz < 1e-4, `finest axial displacement error ${finest.uz}`);
      assert.ok(finest.stress < 5e-3, `finest stress error ${finest.stress} exceeds 0.5%`);
      assert.ok(rate > 1.5, `stress convergence rate ${rate}`);
      return { finestUrError: finest.ur, finestStressError: finest.stress, stressRate: rate };
    });
  }
}

check('LAME_FULL_CIRCUMFERENCE_LOAD_AND_REACTION_TOTALS', () => {
  const { ref, m } = lameModel('Q8', 4, 'CLOSED');
  const lc = solve(m).loadCaseResults[0];
  const pressureRadialTotal = lc.forceEvidence.contributions
    .filter((c) => c.type === 'EDGE_PRESSURE')
    .reduce((sum, c) => sum + c.forcePerNode.reduce((s, f) => s + f[0], 0), 0);
  assert.ok(rel(pressureRadialTotal, P * 2 * Math.PI * A_IN * H) < 1e-12, `pressure total ${pressureRadialTotal}`);
  const endForce = ref.sigmaZ() * Math.PI * (B_OUT ** 2 - A_IN ** 2);
  assert.ok(rel(lc.equilibrium.appliedAxialForce, endForce) < 1e-12, 'closed-end axial load total');
  assert.ok(rel(-lc.equilibrium.reactionAxialForce, endForce) < 1e-9, 'axial reaction total');
  return { closedEndForce: endForce };
});

// ---------------------------------------------------------------- plates
const PLATE_A = 100; const PLATE_T = 5; const Q = 1; const RING_B = 50; const RING_P = 10000;
const D = plateRigidity(E, NU, PLATE_T);

function plateModel(type, nr, load) {
  const mesh = rectangleMesh({ r0: 0, r1: PLATE_A, z0: 0, z1: PLATE_T, nr, nz: 2, elementType: type });
  const mid = PLATE_T / 2;
  const support = mesh.nodes.find((n) => n.r === PLATE_A && n.z === mid);
  const constraints = [{ nodeId: support.nodeId, dof: 'UZ', value: 0 }];
  const loadCase = { loadCaseId: load };
  if (load === 'UNIFORM') {
    loadCase.edgePressures = mesh.edgesWhere((n) => n.z === PLATE_T).map((e, i) => ({ loadId: `Q${i}`, ...e, pressure: Q }));
  } else {
    const node = mesh.nodes.find((n) => Math.abs(n.r - RING_B) < 1e-9 && n.z === PLATE_T);
    assert.ok(node, 'mesh needs a top-surface node at the ring radius');
    loadCase.nodalRingForces = [{ loadId: 'RING', nodeId: node.nodeId, fr: 0, fz: -RING_P }];
  }
  return model({ modelIdentity: `plate-${type}-${nr}-${load}`, mesh, constraints, loadCases: [loadCase] });
}

function centreDeflection(lc) {
  const centre = lc.nodalDisplacements.find((n) => n.r === 0 && n.z === PLATE_T / 2);
  return -centre.uz;
}

const plateTable = [];
for (const type of ['Q8', 'T6']) {
  check(`PLATE_SS_UNIFORM_${type}`, () => {
    const kirchhoff = ssPlateUniformCentreDeflection({ q: Q, a: PLATE_A, nu: NU, D });
    const mindlin = kirchhoff + uniformLoadShearDeflection({ q: Q, a: PLATE_A, G, t: PLATE_T });
    const levels = [10, 20, 40].map((nr) => {
      const lc = solve(plateModel(type, nr, 'UNIFORM')).loadCaseResults[0];
      const w = centreDeflection(lc);
      return { nr, lc, w, errKirchhoff: rel(w, kirchhoff), errMindlin: rel(w, mindlin) };
    });
    levels.forEach((row) => plateTable.push({ case: `SS plate uniform ${type}`, nr: row.nr, w: row.w, kirchhoff, mindlin, errKirchhoff: row.errKirchhoff, errMindlin: row.errMindlin }));
    const finest = levels[levels.length - 1];
    assert.ok(finest.errKirchhoff < 0.02, `Kirchhoff deflection error ${finest.errKirchhoff}`);
    assert.ok(finest.errMindlin < 0.01, `Mindlin deflection error ${finest.errMindlin}`);
    assert.ok(Math.abs(levels[2].w - levels[1].w) < Math.abs(levels[1].w - levels[0].w) + 1e-15, 'deflection not converging');
    // On-axis stress recovery at the bottom-surface centre node (tension).
    const sample = finest.lc.elementResults
      .flatMap((e) => e.nodalSamples)
      .find((s) => s.r === 0 && s.z === 0);
    assert.equal(sample.onAxis, true);
    const surface = ssPlateUniformCentreSurfaceStress({ q: Q, a: PLATE_A, nu: NU, t: PLATE_T });
    const stressError = rel(sample.stress.sigmaR, surface);
    assert.ok(stressError < 0.03, `centre surface stress error ${stressError}`);
    assert.ok(rel(sample.stress.sigmaTheta, sample.stress.sigmaR) < 1e-9, 'sigma_theta must equal sigma_r on the axis');
    plateTable.push({ case: `SS plate uniform ${type} centre bottom stress`, nr: finest.nr, sigmaR: sample.stress.sigmaR, sigmaTheta: sample.stress.sigmaTheta, reference: surface, error: stressError });
    return { finestKirchhoffError: finest.errKirchhoff, finestMindlinError: finest.errMindlin, centreStressError: stressError };
  });

  check(`PLATE_SS_RING_LOAD_${type}`, () => {
    const kirchhoff = ssPlateRingLoadCentreDeflection({ P: RING_P, a: PLATE_A, b: RING_B, nu: NU, D });
    const mindlin = kirchhoff + ringLoadShearDeflection({ P: RING_P, a: PLATE_A, b: RING_B, G, t: PLATE_T });
    const levels = [10, 20, 40].map((nr) => {
      const lc = solve(plateModel(type, nr, 'RING')).loadCaseResults[0];
      const w = centreDeflection(lc);
      return { nr, w, errKirchhoff: rel(w, kirchhoff), errMindlin: rel(w, mindlin) };
    });
    levels.forEach((row) => plateTable.push({ case: `SS plate ring load ${type}`, nr: row.nr, w: row.w, kirchhoff, mindlin, errKirchhoff: row.errKirchhoff, errMindlin: row.errMindlin }));
    const finest = levels[levels.length - 1];
    assert.ok(finest.errKirchhoff < 0.02, `Kirchhoff deflection error ${finest.errKirchhoff}`);
    assert.ok(finest.errMindlin < 0.01, `Mindlin deflection error ${finest.errMindlin}`);
    return { finestKirchhoffError: finest.errKirchhoff, finestMindlinError: finest.errMindlin };
  });
}

check('RING_LOAD_REFERENCE_LIMITS', () => {
  const point = ssPlateRingLoadCentreDeflection({ P: 1, a: 100, b: 1e-6, nu: NU, D: 1 });
  assert.ok(rel(point, 100 ** 2 * (3 + NU) / (16 * Math.PI * (1 + NU))) < 1e-9, 'central point load limit');
  let uniform = 0; const n = 20000;
  for (let i = 0; i < n; i += 1) {
    const b = (i + 0.5) * 100 / n;
    uniform += ssPlateRingLoadCentreDeflection({ P: 2 * Math.PI * b * 100 / n, a: 100, b, nu: NU, D: 1 });
  }
  assert.ok(rel(uniform, ssPlateUniformCentreDeflection({ q: 1, a: 100, nu: NU, D: 1 })) < 1e-6, 'uniform load limit');
});

// ---------------------------------------------------------------- shell edge decay
// Long thin cylinder (R/t = 50) with a radial end shear Q0 per unit
// circumference: beam-on-elastic-foundation solution
// w(z) = Q0 / (2 beta^3 D) e^(-beta z) cos(beta z), beta^4 = 3(1-nu^2)/(R t)^2.
const SHELL_R = 500; const SHELL_T = 10; const SHELL_Q0 = 10;
const shellTable = [];
for (const type of ['Q8', 'T6']) {
  check(`SHELL_EDGE_SHEAR_DECAY_${type}`, () => {
    const Ds = plateRigidity(E, NU, SHELL_T);
    const beta = (3 * (1 - NU * NU) / (SHELL_R * SHELL_T) ** 2) ** 0.25;
    const length = 8 / beta;
    const w = (z) => SHELL_Q0 / (2 * beta ** 3 * Ds) * Math.exp(-beta * z) * Math.cos(beta * z);
    const levels = [20, 40, 80].map((nz) => {
      const mesh = rectangleMesh({ r0: SHELL_R - SHELL_T / 2, r1: SHELL_R + SHELL_T / 2, z0: 0, z1: length, nr: 2, nz, elementType: type });
      const constraints = mesh.nodes.filter((n) => Math.abs(n.z - length) < 1e-9).map((n) => ({ nodeId: n.nodeId, dof: 'UZ', value: 0 }));
      const edgeTractions = mesh.edgesWhere((n) => n.z === 0).map((e, i) => ({ loadId: `T${i}`, ...e, tr: SHELL_Q0 / SHELL_T, tz: 0 }));
      const lc = solve(model({ modelIdentity: `shell-${type}-${nz}`, mesh, constraints, loadCases: [{ loadCaseId: 'Q0', edgeTractions }] })).loadCaseResults[0];
      const midSurface = lc.nodalDisplacements.filter((n) => Math.abs(n.r - SHELL_R) < 1e-9 && n.z <= 3 / beta);
      const end = midSurface.find((n) => n.z === 0);
      const profile = Math.max(...midSurface.map((n) => Math.abs(n.ur - w(n.z)))) / w(0);
      return { nz, endError: rel(end.ur, w(0)), profile, ur: end.ur };
    });
    levels.forEach((row) => shellTable.push({ case: `Cylinder end shear ${type}`, nz: row.nz, ur: row.ur, reference: w(0), endError: row.endError, profileError: row.profile }));
    const finest = levels[levels.length - 1];
    assert.ok(finest.endError < 0.01, `end deflection error ${finest.endError}`);
    assert.ok(finest.profile < 0.01, `decay profile error ${finest.profile}`);
    return { finestEndError: finest.endError, finestProfileError: finest.profile };
  });
}

// ---------------------------------------------------------------- rules
function expectRejected(m, code) {
  const result = calculateAxisymmetricContinuum(m);
  assert.notEqual(result.qualification.state, 'ACCEPTED');
  assert.equal(result.diagnostics[0].code, code, JSON.stringify(result.diagnostics));
}

check('AXIS_RADIAL_DOF_FIXED_AUTOMATICALLY', () => {
  const result = solve(plateModel('Q8', 10, 'UNIFORM'));
  const axisNodes = result.loadCaseResults[0].nodalDisplacements.filter((n) => n.r === 0);
  assert.ok(axisNodes.length > 0);
  axisNodes.forEach((n) => assert.equal(n.ur, 0));
  assert.equal(result.meshEvidence.axisRadialConstraints.length, axisNodes.length);
});

check('REJECTIONS', () => {
  const base = plateModel('Q8', 4, 'UNIFORM');
  const axisNode = base.nodes.find((n) => n.r === 0).nodeId;
  expectRejected({ ...base, nodes: base.nodes.map((n, i) => (i === 0 ? { ...n, r: -1 } : n)) }, 'AXISYMMETRIC_NEGATIVE_RADIUS');
  expectRejected({ ...base, constraints: [...base.constraints, { nodeId: axisNode, dof: 'UR', value: 0.1 }] }, 'AXIS_RADIAL_DISPLACEMENT_MUST_BE_ZERO');
  expectRejected({ ...base, loadCases: [{ loadCaseId: 'X', nodalRingForces: [{ loadId: 'F', nodeId: axisNode, fr: 1, fz: 0 }] }] }, 'AXISYMMETRIC_RADIAL_FORCE_ON_AXIS');
  expectRejected({ ...base, loadCases: [{ loadCaseId: 'X', ringLineLoads: [{ loadId: 'F', nodeId: axisNode, qr: 0, qz: 1 }] }] }, 'AXISYMMETRIC_RING_LOAD_ON_AXIS');
  expectRejected({ ...base, loadCases: [{ loadCaseId: 'X', temperatureLoads: [] }] }, 'AXISYMMETRIC_LOAD_TYPE_UNSUPPORTED');
  expectRejected({ ...base, constraints: [] }, 'AXISYMMETRIC_STIFFNESS_NOT_POSITIVE_DEFINITE');
  expectRejected({ ...base, elements: [{ ...base.elements[0], elementType: 'T3', nodeIds: base.elements[0].nodeIds.slice(0, 3) }] }, 'AXISYMMETRIC_ELEMENT_TYPE_UNSUPPORTED');
  expectRejected({ ...base, materials: [{ ...STEEL, poissonRatio: 0.49 }] }, 'AXISYMMETRIC_POISSON_RATIO_BLOCKED');
});

check('DETERMINISTIC_REPLAY', () => {
  const m = lameModel('T6', 4, 'CLOSED').m;
  assert.equal(solve(m).resultSemanticHash, solve(m).resultSemanticHash);
});

// ---------------------------------------------------------------- report
const pct = (value) => `${(100 * value).toFixed(4)}%`;
console.log('\nLame thick cylinder (a=100, b=200 mm, p=10 MPa); errors relative to u_r(a) and sigma_theta(a):');
console.table(lameTable.map((row) => ({ case: row.case, nr: row.nr, 'u_r max error': pct(row.urError), 'stress max error': pct(row.stressError) })));
console.log('Simply supported solid plate (a=100, t=5 mm); centre mid-plane deflection:');
console.table(plateTable.map((row) => (row.w !== undefined
  ? { case: row.case, nr: row.nr, 'w FE (mm)': row.w.toPrecision(6), 'Kirchhoff (mm)': row.kirchhoff.toPrecision(6), 'vs Kirchhoff': pct(row.errKirchhoff), 'Kirchhoff+shear (mm)': row.mindlin.toPrecision(6), 'vs Kirchhoff+shear': pct(row.errMindlin) }
  : { case: row.case, nr: row.nr, 'w FE (mm)': `sigma_r ${row.sigmaR.toPrecision(5)}, sigma_theta ${row.sigmaTheta.toPrecision(5)} MPa`, 'Kirchhoff (mm)': `${row.reference.toPrecision(5)} MPa`, 'vs Kirchhoff': pct(row.error) })));
console.log('Long cylinder R=500, t=10 mm, end shear Q0=10 N/mm; mid-surface radial displacement vs beam on elastic foundation:');
console.table(shellTable.map((row) => ({ case: row.case, nz: row.nz, 'u_r(0) FE (mm)': row.ur.toPrecision(6), 'theory (mm)': row.reference.toPrecision(6), 'end error': pct(row.endError), 'profile max error / w(0)': pct(row.profileError) })));
for (const row of results) console.log(`${row.status}  ${row.id}${row.message ? `  ${row.message}` : ''}`);

const jsonIndex = process.argv.indexOf('--json');
if (jsonIndex > 0) {
  writeFileSync(process.argv[jsonIndex + 1], `${JSON.stringify({ results, lameTable, plateTable, shellTable }, null, 2)}\n`);
}
if (failures) {
  console.error(`\n${failures} axisymmetric check(s) failed.`);
  process.exit(1);
}
console.log(`\nAll ${results.length} axisymmetric checks passed.`);
