/**
 * Bolted joint half model for a weld neck flange on the axisymmetric
 * local-continuum route (milestone 4 of the 2D flange FEA plan): a
 * preloaded bolt bar, a gasket with a loading and an unloading curve, face
 * separation and pressure penetration, and a bolt-up then operating load
 * sequence. Evidence tooling: the gasket curve and the bolt stiffness
 * allowance are placeholders, not supplier or code data.
 *
 * Model. Two identical flanges on one gasket are symmetric about the gasket
 * mid-plane, so one flange is modelled and the mid-plane is fixed:
 *   gasket  one nonlinear spring per face node on the sealing element,
 *           acting over the node's consistent share of the band area A_i.
 *           Its compression is twice the face node's movement towards the
 *           gasket (both flanges close on it): delta_i = -2 uz_i.
 *   bolt    one bar from the ring back face to the mid-plane, stiffness
 *           n Ab Eb / (L / 2) for half the effective length L. It acts on the
 *           ring back face over the bolt-hole band as a uniform traction, the
 *           same pattern as the load-controlled model, and stretches by the
 *           matching weighted mean axial movement of that band.
 * The flange itself stays linear elastic and is solved by the qualified
 * axisymmetric solver, unchanged: its flexibility at the gasket nodes and the
 * bolt band comes from unit loads, so the small nonlinear problem in the
 * gasket and bolt is solved on that condensed flexibility, exactly, and the
 * final state is solved once more as an ordinary load case for stresses and
 * rotations. The flange's one UZ support only removes the rigid-body mode;
 * the joint's own axial position c is solved with the interface.
 *
 * Load sequence:
 *   BOLT_UP    the bolt force is raised to the preload F0 in increments
 *              (force controlled, as when tightening); the gasket follows its
 *              loading curve. At the end the bolt length is locked.
 *   OPERATING  pressure is raised in increments with the bolt as a spring of
 *              locked length; each gasket node unloads along its unloading
 *              line from the largest compression it reached, reloads along it
 *              and rejoins the loading curve past that point. A node whose
 *              stress reaches zero opens (face separation). Open nodes
 *              connected to the bore through open nodes take the pressure
 *              (pressure penetration).
 *
 * Gasket models: NONLINEAR (above), NONLINEAR_ELASTIC (unloads along the
 * loading curve; used for the CalculiX contact cross-check, whose tabular
 * pressure-overclosure has no hysteresis), LINEAR (one modulus, bonded, can
 * carry tension; the linear gasket the plan started from).
 */
import { calculateAxisymmetricContinuum } from '../local-continuum/axisymmetric-solver.js';
import { annularTractionForces, boundaryEdges, buildFlangeMesh } from './flange-model.js';
import { PLACEHOLDER_STATUS, boltNominalDiameterMm, radii } from './flange-profile.js';
import { extractFlangeResults } from './flange-results.js';

export const FLANGE_JOINT_STATUS = 'BOLTED_JOINT_HALF_MODEL_PLACEHOLDER_GASKET_CURVE_AND_BOLT_LENGTH';
export const GASKET_MODELS = Object.freeze(['NONLINEAR', 'NONLINEAR_ELASTIC', 'LINEAR']);
export const JOINT_STEP_IDS = Object.freeze({ BOLT_UP: 'BOLT_UP', OPERATING: 'OPERATING' });

/**
 * PLACEHOLDER spiral wound gasket (graphite filled, with inner and outer
 * rings). The shape follows published loading and unloading curves for this
 * gasket type; the numbers are round values, not a supplier's data. The
 * owner supplies the real curve (for example EN 13555 loading data and the
 * unloading modulus EG at each stress).
 *   loading         [total compression mm, stress MPa] on the sealing element,
 *                   linear between points, last slope beyond the last point;
 *   unloadingSlope  [largest stress reached MPa, unloading slope MPa per mm
 *                   of compression], linear between points;
 *   the compression stop is reached when the winding is down to the guide
 *   ring thickness: initialThickness - guideRingThickness.
 */
export const PLACEHOLDER_SPIRAL_WOUND_GASKET = Object.freeze({
  status: PLACEHOLDER_STATUS,
  note: 'Round values shaped like published spiral wound gasket curves; not supplier or EN 13555 data.',
  initialThickness: 4.5,
  guideRingThickness: 3.0,
  loading: Object.freeze([[0, 0], [0.2, 3], [0.4, 8], [0.6, 17], [0.8, 32], [1.0, 55], [1.1, 72], [1.2, 95], [1.3, 130], [1.4, 180]]),
  unloadingSlope: Object.freeze([[0, 300], [100, 900], [200, 1500]]),
});

/**
 * PLACEHOLDER bolt bar. Effective length = grip (two ring thicknesses plus the
 * compressed gasket) plus effectiveLengthAllowance x the nominal diameter
 * for the nuts; area = the bolt root area used by Appendix 2.
 */
export const PLACEHOLDER_BOLT_BAR = Object.freeze({
  status: PLACEHOLDER_STATUS,
  note: 'Nut allowance and root-area stiffness are round assumptions; the owner may give the stud length and the stiffness area.',
  effectiveLengthAllowance: 1.0,
});

function interpolate(table, x) {
  if (x <= table[0][0]) return { value: table[0][1], slope: (table[1][1] - table[0][1]) / (table[1][0] - table[0][0]) };
  for (let k = 1; k < table.length; k += 1) {
    if (x < table[k][0] || k === table.length - 1) {
      const [x0, y0] = table[k - 1]; const [x1, y1] = table[k];
      const slope = (y1 - y0) / (x1 - x0);
      return { value: y0 + slope * (x - x0), slope };
    }
  }
  throw new Error('unreachable');
}

/** Loading curve stress and tangent at a total compression (zero below zero compression). */
export function gasketLoadingStress(curve, delta) {
  if (!(delta >= 0)) return { stress: 0, tangent: 0 };
  const { value, slope } = interpolate(curve.loading, delta);
  return { stress: value, tangent: slope };
}

/** Unloading slope (MPa/mm) after the gasket has reached stressMax. */
export function gasketUnloadingSlope(curve, stressMax) {
  return interpolate(curve.unloadingSlope, Math.max(0, stressMax)).value;
}

/** Compression on the loading curve at a stress (inverse, for the secant modulus). */
export function gasketCompressionAt(curve, stress) {
  const table = curve.loading;
  for (let k = 1; k < table.length; k += 1) {
    if (stress <= table[k][1] || k === table.length - 1) {
      const [x0, y0] = table[k - 1]; const [x1, y1] = table[k];
      return x0 + ((stress - y0) * (x1 - x0)) / (y1 - y0);
    }
  }
  throw new Error('unreachable');
}

/**
 * Gasket stress and tangent dσ/dδ at total compression delta for one
 * gasket node. history = { deltaMax, stressMax } from the last converged
 * increment. state: LOADING, UNLOADING (on the unloading line), OPEN, LINEAR.
 */
export function gasketResponse(model, curve, delta, history, linearModulus) {
  if (model === 'LINEAR') return { stress: linearModulus * delta, tangent: linearModulus, state: 'LINEAR' };
  if (model === 'NONLINEAR_ELASTIC' || delta >= history.deltaMax) {
    const loading = gasketLoadingStress(curve, delta);
    return { ...loading, state: loading.stress > 0 ? 'LOADING' : 'OPEN' };
  }
  const slope = gasketUnloadingSlope(curve, history.stressMax);
  const stress = history.stressMax - slope * (history.deltaMax - delta);
  return stress > 0 ? { stress, tangent: slope, state: 'UNLOADING' } : { stress: 0, tangent: 0, state: 'OPEN' };
}

/** Bolt bar of the half model. */
export function boltBarStiffness(profile, { rootArea, modulus, gasketThickness, effectiveLengthAllowance = PLACEHOLDER_BOLT_BAR.effectiveLengthAllowance }) {
  const nominal = boltNominalDiameterMm(profile.boltSize);
  const grip = 2 * profile.flangeThickness + gasketThickness;
  const effectiveLength = grip + effectiveLengthAllowance * nominal;
  const area = profile.boltCount * rootArea;
  const fullJoint = (area * modulus) / effectiveLength;
  return { nominalDiameter: nominal, grip, effectiveLength, area, modulus, fullJoint, halfModel: 2 * fullJoint };
}

/** Dense solve with partial pivoting (small interface systems only). */
function solveDense(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let k = 0; k < n; k += 1) {
    let p = k;
    for (let i = k + 1; i < n; i += 1) if (Math.abs(M[i][k]) > Math.abs(M[p][k])) p = i;
    if (!(Math.abs(M[p][k]) > 1e-300)) throw new Error('Interface system is singular.');
    [M[k], M[p]] = [M[p], M[k]];
    for (let i = k + 1; i < n; i += 1) {
      const f = M[i][k] / M[k][k];
      if (f !== 0) for (let j = k; j <= n; j += 1) M[i][j] -= f * M[k][j];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i -= 1) {
    let s = M[i][n];
    for (let j = i + 1; j < n; j += 1) s -= M[i][j] * x[j];
    x[i] = s / M[i][i];
  }
  return x;
}

function solveOrThrow(model, label) {
  const result = calculateAxisymmetricContinuum(model);
  if (result.qualification.state !== 'ACCEPTED') throw new Error(`${label}: solver rejected the model: ${JSON.stringify(result.diagnostics)}`);
  return result;
}

/**
 * Builds the half-model mesh, the gasket nodes and the condensed
 * flexibility. Unit load cases: one 1 N axial ring force per gasket node, one
 * unit bolt pull (1 N in total towards the gasket over the bolt-hole band),
 * and the external loads: pressure P plus, when given, an equivalent axial
 * force spread over the pipe end with the pressure end load.
 */
export function buildJointFlexibility(profile, {
  wallDivisions = 4, gasketDivisions = 8, holeTreatment = 'SMEARED_MODULUS_BAND', hubFilletRadius = 0, material, pressure,
  equivalentAxialForce = 0,
} = {}) {
  const R = radii(profile);
  const band = { inner: R.gasketInner, outer: R.gasketOuter };
  const mesh = buildFlangeMesh(profile, { wallDivisions, holeTreatment, hubFilletRadius, gasketMesh: { ...band, divisions: gasketDivisions } });
  const { zEnd } = mesh.levels;
  const edges = Object.fromEntries(['FACE', 'RING_BACK', 'BORE', 'PIPE_END'].map((which) => [which, boundaryEdges(mesh, which)]));
  const areaMap = annularTractionForces(edges.FACE, { from: band.inner, to: band.outer, tz: 1 });
  const gasketNodes = [...areaMap].map(([nodeId, [, area]]) => ({ nodeId, r: mesh.nodeMap.get(nodeId).r, area }))
    .sort((a, b) => a.r - b.r);
  if (gasketNodes.some((node) => !(node.area > 0))) throw new Error(`${profile.referenceId}: a gasket node has no positive area; the band edges must be mesh lines.`);
  const boltArea = Math.PI * (R.holeOuter ** 2 - R.holeInner ** 2);
  const boltPattern = [...annularTractionForces(edges.RING_BACK, { from: R.holeInner, to: R.holeOuter, tz: 1 / boltArea })]
    .map(([nodeId, [, w]]) => ({ nodeId, weight: w }));
  if (boltPattern.some((row) => !(row.weight > 0))) throw new Error(`${profile.referenceId}: bolt band edges must be mesh lines.`);

  const P = pressure;
  const endCap = P * Math.PI * R.bore * R.bore;
  const extWindows = [
    { boundary: 'BORE', from: 0, to: zEnd, tr: P, tz: 0 },
    { boundary: 'FACE', from: R.bore, to: band.inner, tr: 0, tz: P },
    { boundary: 'PIPE_END', from: R.bore, to: R.hubAtWeld, tr: 0, tz: (endCap + equivalentAxialForce) / (Math.PI * (R.hubAtWeld ** 2 - R.bore ** 2)) },
  ];
  const extForces = new Map();
  for (const window of extWindows) {
    for (const [id, [fr, fz]] of annularTractionForces(edges[window.boundary], window)) {
      const prior = extForces.get(id) ?? [0, 0];
      extForces.set(id, [prior[0] + fr, prior[1] + fz]);
    }
  }
  const asLoads = (map) => [...map].map(([nodeId, [fr, fz]], k) => ({ loadId: `F${k}`, nodeId, fr, fz }));
  const loadCases = [
    ...gasketNodes.map((node) => ({ loadCaseId: `UNIT_GASKET_${node.nodeId}`, nodalRingForces: [{ loadId: 'F0', nodeId: node.nodeId, fr: 0, fz: 1 }] })),
    { loadCaseId: 'UNIT_BOLT_PULL', nodalRingForces: boltPattern.map((row, k) => ({ loadId: `F${k}`, nodeId: row.nodeId, fr: 0, fz: -row.weight })) },
    { loadCaseId: 'EXTERNAL', nodalRingForces: P > 0 || equivalentAxialForce !== 0 ? asLoads(extForces) : [{ loadId: 'F0', nodeId: gasketNodes[0].nodeId, fr: 0, fz: 0 }] },
  ];
  const materials = [{ materialId: 'STEEL', elasticModulus: material.elasticModulus, poissonRatio: material.poissonRatio }];
  if (mesh.elements.some((e) => e.materialId === 'STEEL_HOLE_BAND')) {
    materials.push({ materialId: 'STEEL_HOLE_BAND', elasticModulus: material.elasticModulus * mesh.holeBandModulusFactor, poissonRatio: material.poissonRatio });
  }
  const support = mesh.nodeAt(R.bore, zEnd);
  const baseModel = {
    schema: 'local-continuum-axisymmetric-model/v1',
    modelIdentity: `${profile.referenceId}/joint/${holeTreatment}/wall${wallDivisions}/gasket${gasketDivisions}`,
    materials,
    nodes: mesh.nodes.map(({ nodeId, r, z }) => ({ nodeId, r, z })),
    elements: mesh.elements.map(({ elementId, elementType, nodeIds, materialId }) => ({ elementId, elementType, nodeIds, materialId })),
    constraints: [{ nodeId: support.nodeId, dof: 'UZ', value: 0 }],
  };
  const result = solveOrThrow({ ...baseModel, loadCases }, `${profile.referenceId} joint flexibility`);
  const uzOf = (loadCaseId) => {
    const lc = result.loadCaseResults.find((row) => row.loadCaseId === loadCaseId);
    return new Map(lc.nodalDisplacements.map((row) => [row.nodeId, row.uz]));
  };
  const boltMean = (uz) => boltPattern.reduce((sum, row) => sum + row.weight * uz.get(row.nodeId), 0);
  const n = gasketNodes.length;
  const C = Array.from({ length: n }, () => new Array(n).fill(0));
  const Cw = new Array(n).fill(0);
  gasketNodes.forEach((node, j) => {
    const uz = uzOf(`UNIT_GASKET_${node.nodeId}`);
    gasketNodes.forEach((other, i) => { C[i][j] = uz.get(other.nodeId); });
    Cw[j] = boltMean(uz);
  });
  const pull = uzOf('UNIT_BOLT_PULL');
  const ext = uzOf('EXTERNAL');
  return {
    profile, mesh, band, gasketNodes, boltPattern, boltBandArea: boltArea, baseModel, extForces, extWindows,
    pressure: P,
    externalAxialForce: P * Math.PI * band.inner * band.inner + equivalentAxialForce,
    equivalentAxialForce,
    flexibility: {
      C, Cw,
      uPull: gasketNodes.map((node) => pull.get(node.nodeId)), wPull: boltMean(pull),
      uExt: gasketNodes.map((node) => ext.get(node.nodeId)), wExt: boltMean(ext),
    },
  };
}

/**
 * Solves the interface for one increment. state: { u: [], w, c } start;
 * bolt: { mode: 'FORCE', force } or { mode: 'SPRING', stiffness, preStretch };
 * loadFactor scales the external loads (pressure ramp).
 */
function solveIncrement(flex, { gasketModel, curve, linearModulus, histories, bolt, loadFactor, start, pressurePenetration }) {
  const { C, Cw, uPull, wPull, uExt, wExt } = flex.flexibility;
  const nodes = flex.gasketNodes;
  const n = nodes.length;
  const P = flex.pressure * loadFactor;
  const Fext0 = flex.externalAxialForce * loadFactor;
  let x = [...start.u, start.w, start.c];
  let wetted = new Array(n).fill(false);
  const evaluate = (xv, wet) => {
    const q = new Array(n); const dq = new Array(n); const states = new Array(n);
    for (let i = 0; i < n; i += 1) {
      const response = gasketResponse(gasketModel, curve, -2 * xv[i], histories[i], linearModulus);
      states[i] = response;
      if (wet[i]) { q[i] = P * nodes[i].area; dq[i] = 0; } else { q[i] = nodes[i].area * response.stress; dq[i] = -2 * nodes[i].area * response.tangent; }
    }
    const w = xv[n]; const c = xv[n + 1];
    const F = bolt.mode === 'FORCE' ? bolt.force : bolt.stiffness * (w + bolt.preStretch);
    const dF = bolt.mode === 'FORCE' ? 0 : bolt.stiffness;
    const R = new Array(n + 2).fill(0);
    for (let i = 0; i < n; i += 1) {
      let s = loadFactor * uExt[i] + uPull[i] * F + c;
      for (let j = 0; j < n; j += 1) s += C[i][j] * q[j];
      R[i] = xv[i] - s;
    }
    let sw = loadFactor * wExt + wPull * F + c;
    for (let j = 0; j < n; j += 1) sw += Cw[j] * q[j];
    R[n] = w - sw;
    // Axial equilibrium, scaled to a displacement-like size by C[0][0].
    const scale = C[0][0];
    R[n + 1] = scale * (q.reduce((a, b) => a + b, 0) - F + Fext0 + extraWetForce(nodes, wet, P, flex));
    return { q, dq, F, dF, R, states, scale };
  };
  let outer = 0;
  for (;;) {
    let it = 0;
    let ev = evaluate(x, wetted);
    let norm = Math.max(...ev.R.map(Math.abs));
    while (norm > 1e-11) {
      it += 1;
      if (it > 200) throw new Error(`${flex.profile.referenceId}: gasket and bolt interface did not converge (residual ${norm.toExponential(3)} mm).`);
      const J = Array.from({ length: n + 2 }, () => new Array(n + 2).fill(0));
      for (let i = 0; i < n; i += 1) {
        for (let j = 0; j < n; j += 1) J[i][j] = (i === j ? 1 : 0) - C[i][j] * ev.dq[j];
        J[i][n] = -uPull[i] * ev.dF; J[i][n + 1] = -1;
        J[n][i] = -Cw[i] * ev.dq[i];
        J[n + 1][i] = ev.scale * ev.dq[i];
      }
      J[n][n] = 1 - wPull * ev.dF; J[n][n + 1] = -1;
      J[n + 1][n] = -ev.scale * ev.dF; J[n + 1][n + 1] = 0;
      const dx = solveDense(J, ev.R.map((v) => -v));
      let step = 1;
      for (let k = 0; k < 30; k += 1) {
        const trial = x.map((v, i) => v + step * dx[i]);
        const tEv = evaluate(trial, wetted);
        const tNorm = Math.max(...tEv.R.map(Math.abs));
        if (tNorm < norm || k === 29) { x = trial; ev = tEv; norm = tNorm; break; }
        step /= 2;
      }
    }
    // Pressure penetration: open nodes reachable from the bore through open nodes.
    const next = new Array(n).fill(false);
    if (pressurePenetration && P > 0) {
      for (let i = 0; i < n; i += 1) {
        const open = wetted[i] || ev.states[i].state === 'OPEN';
        if (!open) break;
        next[i] = true;
      }
    }
    if (next.every((v, i) => v === wetted[i])) {
      return { u: x.slice(0, n), w: x[n], c: x[n + 1], q: ev.q, boltForce: ev.F, states: ev.states.map((s, i) => (wetted[i] ? { ...s, state: 'OPEN_PRESSURISED' } : s)), wetted, iterations: it, penetrationPasses: outer + 1 };
    }
    wetted = next;
    outer += 1;
    if (outer > n + 2) throw new Error(`${flex.profile.referenceId}: pressure penetration front did not settle.`);
  }
}

// The face inside the gasket already carries P in the external loads; a wetted
// gasket node's force P A_i is in q, so nothing extra is needed here.
function extraWetForce() { return 0; }

/** Full-circumference nodal forces of the converged interface, for the final linear solve. */
function interfaceLoadCase(flex, solved, loadCaseId, loadFactor) {
  const forces = new Map();
  const add = (id, fr, fz) => { const p = forces.get(id) ?? [0, 0]; forces.set(id, [p[0] + fr, p[1] + fz]); };
  if (loadFactor > 0) for (const [id, [fr, fz]] of flex.extForces) add(id, fr * loadFactor, fz * loadFactor);
  flex.gasketNodes.forEach((node, i) => add(node.nodeId, 0, solved.q[i]));
  for (const row of flex.boltPattern) add(row.nodeId, 0, -solved.boltForce * row.weight);
  return { loadCaseId, nodalRingForces: [...forces].map(([nodeId, [fr, fz]], k) => ({ loadId: `F${k}`, nodeId, fr, fz })) };
}

/**
 * Plotting field of one solved step: nodal displacements [nodeId, ur, uz]
 * (pipe-end support frame) and element-average von Mises stress (MPa).
 */
function stepField(loadCase) {
  return {
    displacements: loadCase.nodalDisplacements.map((row) => [row.nodeId, row.ur, row.uz]),
    elementVonMises: loadCase.elementResults.map((row) => [
      row.elementId,
      row.gaussPointResults.reduce((sum, gp) => sum + gp.vonMises, 0) / row.gaussPointResults.length,
    ]),
  };
}

/**
 * Equivalent axial force of an external axial force Fa (N) and bending moment
 * Me (N m) on the joint: Fa + 4 |Me| / G, the term ASME VIII-2 4.16 adds to
 * the operating bolt load (G gasket reaction diameter, mm).
 */
export function equivalentAxialForce({ axialForce = 0, momentNm = 0, gasketReactionDiameter } = {}) {
  if (momentNm !== 0 && !(gasketReactionDiameter > 0)) throw new Error('externalLoads with a moment need gasketReactionDiameter (mm).');
  return axialForce + (momentNm !== 0 ? (4 * Math.abs(momentNm) * 1000) / gasketReactionDiameter : 0);
}

/**
 * Bolt-up then operating analysis of one flange joint.
 * options: wallDivisions, gasketDivisions, holeTreatment, hubFilletRadius,
 *   material { elasticModulus, poissonRatio },
 *   preload    total bolt preload F0 (N),
 *   pressure   design pressure (MPa),
 *   bolt       { rootArea, modulus?, effectiveLengthAllowance?, gasketThickness? },
 *   gasketModel, gasketCurve, linearModulus (MPa/mm, LINEAR only),
 *   boltUpSteps, pressureSteps, pressurePenetration (default true),
 *   externalLoads { axialForce N, momentNm N m, gasketReactionDiameter mm }
 *              (optional): applied in the operating step, ramped with the
 *              pressure, as the equivalent axial force Fa + 4 |Me| / G at
 *              the pipe end. This is the tension-side value the ASME VIII-2
 *              4.16 bolt load uses; an axisymmetric model cannot carry the
 *              moment itself, so applying it all round is conservative for
 *              the gasket and overstates the mean bolt load change.
 *   includeFields (default false): add each step's nodal displacements and
 *              element-average von Mises stress (field) for plotting.
 */
export function analyseFlangeJoint(profile, {
  wallDivisions = 4, gasketDivisions = 8, holeTreatment = 'SMEARED_MODULUS_BAND', hubFilletRadius = 0, material,
  preload, pressure, bolt, gasketModel = 'NONLINEAR', gasketCurve = PLACEHOLDER_SPIRAL_WOUND_GASKET, linearModulus,
  boltUpSteps = 4, pressureSteps = 5, pressurePenetration = true, externalLoads = null, includeFields = false,
} = {}) {
  if (!GASKET_MODELS.includes(gasketModel)) throw new Error(`Unknown gasket model ${gasketModel}.`);
  if (gasketModel === 'LINEAR' && !(linearModulus > 0)) throw new Error('A LINEAR gasket needs linearModulus (MPa per mm of compression).');
  if (!(preload > 0) || !(pressure >= 0)) throw new Error('preload must be positive and pressure not negative.');
  const Feq = externalLoads ? equivalentAxialForce(externalLoads) : 0;
  const flex = buildJointFlexibility(profile, { wallDivisions, gasketDivisions, holeTreatment, hubFilletRadius, material, pressure, equivalentAxialForce: Feq });
  const gasketThickness = bolt.gasketThickness ?? profile.gasket.thickness;
  const barStiffness = boltBarStiffness(profile, {
    rootArea: bolt.rootArea, modulus: bolt.modulus ?? material.elasticModulus, gasketThickness,
    effectiveLengthAllowance: bolt.effectiveLengthAllowance ?? PLACEHOLDER_BOLT_BAR.effectiveLengthAllowance,
  });
  const n = flex.gasketNodes.length;
  const histories = flex.gasketNodes.map(() => ({ deltaMax: 0, stressMax: 0 }));
  const common = { gasketModel, curve: gasketCurve, linearModulus, histories, pressurePenetration };
  const record = (solved) => {
    solved.states.forEach((s, i) => {
      const delta = -2 * solved.u[i];
      if (delta > histories[i].deltaMax) { histories[i].deltaMax = delta; histories[i].stressMax = s.stress; }
    });
  };
  const increments = [];
  // Start from a uniform compression at the first increment's mean gasket stress.
  const firstStress = preload / boltUpSteps / flex.gasketNodes.reduce((a, node) => a + node.area, 0);
  const firstDelta = gasketModel === 'LINEAR' ? firstStress / linearModulus : gasketCompressionAt(gasketCurve, firstStress);
  let state = { u: new Array(n).fill(-firstDelta / 2), w: 0, c: 0 };
  for (let k = 1; k <= boltUpSteps; k += 1) {
    const solved = solveIncrement(flex, { ...common, bolt: { mode: 'FORCE', force: (preload * k) / boltUpSteps }, loadFactor: 0, start: state, pressurePenetration: false });
    if (gasketModel === 'NONLINEAR') record(solved);
    increments.push({ step: JOINT_STEP_IDS.BOLT_UP, fraction: k / boltUpSteps, boltForce: solved.boltForce, iterations: solved.iterations });
    state = solved;
  }
  const boltUp = state;
  const preStretch = preload / barStiffness.halfModel - boltUp.w;
  const springBolt = { mode: 'SPRING', stiffness: barStiffness.halfModel, preStretch };
  for (let k = 1; k <= pressureSteps; k += 1) {
    const solved = solveIncrement(flex, { ...common, bolt: springBolt, loadFactor: k / pressureSteps, start: state });
    if (gasketModel === 'NONLINEAR') record(solved);
    increments.push({ step: JOINT_STEP_IDS.OPERATING, fraction: k / pressureSteps, boltForce: solved.boltForce, iterations: solved.iterations });
    state = solved;
  }
  const operating = state;

  const final = solveOrThrow({
    ...flex.baseModel,
    loadCases: [interfaceLoadCase(flex, boltUp, JOINT_STEP_IDS.BOLT_UP, 0), interfaceLoadCase(flex, operating, JOINT_STEP_IDS.OPERATING, 1)],
  }, `${profile.referenceId} joint final states`);
  const R = radii(profile);
  const stepResult = (solved, loadCaseId) => {
    const lc = final.loadCaseResults.find((row) => row.loadCaseId === loadCaseId);
    const uz = new Map(lc.nodalDisplacements.map((row) => [row.nodeId, row.uz]));
    // The final solve is held by the pipe-end support, the interface solve by the joint: they differ by c.
    const consistency = Math.max(...flex.gasketNodes.map((node, i) => Math.abs(uz.get(node.nodeId) + solved.c - solved.u[i])));
    const gasket = flex.gasketNodes.map((node, i) => ({
      nodeId: node.nodeId, r: node.r, area: node.area, compression: -2 * solved.u[i], stress: solved.q[i] / node.area,
      state: solved.states[i].state,
    }));
    const contact = gasket.filter((g) => g.state === 'LOADING' || g.state === 'UNLOADING' || g.state === 'LINEAR');
    const reaction = solved.q.reduce((a, b) => a + b, 0);
    const reactionRadius = solved.q.reduce((a, q, i) => a + q * flex.gasketNodes[i].r, 0) / reaction;
    return {
      boltForce: solved.boltForce,
      boltStress: solved.boltForce / barStiffness.area,
      gasketReaction: reaction,
      gasketReactionDiameter: 2 * reactionRadius,
      gasket,
      contactInnerRadius: contact.length ? contact[0].r : null,
      contactOuterRadius: contact.length ? contact.at(-1).r : null,
      openFraction: gasket.filter((g) => g.state.startsWith('OPEN')).reduce((a, g) => a + g.area, 0) / gasket.reduce((a, g) => a + g.area, 0),
      maxCompression: Math.max(...gasket.map((g) => g.compression)),
      compressionStopReached: gasketModel !== 'LINEAR' && Math.max(...gasket.map((g) => g.compression)) >= gasketCurve.initialThickness - gasketCurve.guideRingThickness,
      boltStretchHalf: solved.w + preStretch,
      rigidTranslation: solved.c,
      interfaceConsistencyMm: consistency,
      supportReaction: lc.supportReactions,
      results: extractFlangeResults(flex.mesh, { materials: flex.baseModel.materials }, lc),
      ...(includeFields ? { field: stepField(lc) } : {}),
    };
  };
  return {
    status: FLANGE_JOINT_STATUS,
    referenceId: profile.referenceId,
    gasketModel,
    gasketCurveStatus: gasketModel === 'LINEAR' ? null : gasketCurve.status,
    bolt: barStiffness,
    preload, pressure,
    externalLoads: externalLoads ? { ...externalLoads, equivalentAxialForce: Feq } : null,
    preStretchHalf: preStretch,
    mesh: { wallDivisions, gasketDivisions, nodes: flex.mesh.nodes.length, elements: flex.mesh.elements.length, gasketNodes: n, holeTreatment, hubFilletRadius },
    radii: R,
    increments,
    [JOINT_STEP_IDS.BOLT_UP]: stepResult(boltUp, JOINT_STEP_IDS.BOLT_UP),
    [JOINT_STEP_IDS.OPERATING]: stepResult(operating, JOINT_STEP_IDS.OPERATING),
    flexibility: flex,
  };
}
