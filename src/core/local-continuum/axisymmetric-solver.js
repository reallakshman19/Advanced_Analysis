/**
 * Axisymmetric (r, z) linear-elastic solve for the local-continuum kernel.
 *
 * Input schema `local-continuum-axisymmetric-model/v1`, canonical units
 * mm / N / MPa:
 *   {
 *     schema, modelIdentity,
 *     materials:   [{ materialId, elasticModulus, poissonRatio }],
 *     nodes:       [{ nodeId, r, z }]                       r >= 0
 *     elements:    [{ elementId, elementType: 'T6'|'Q8', nodeIds, materialId }]
 *     constraints: [{ nodeId, dof: 'UR'|'UZ', value }]
 *     loadCases:   [{ loadCaseId,
 *                     nodalRingForces: [{ loadId, nodeId, fr, fz }],   N, total over 360 deg
 *                     ringLineLoads:   [{ loadId, nodeId, qr, qz }],   N/mm of circumference
 *                     edgePressures:   [{ loadId, elementId, edgeNodeIds, pressure }],  MPa
 *                     edgeTractions:   [{ loadId, elementId, edgeNodeIds, tr, tz }] }]  MPa
 *   }
 *
 * The radial DOF of every node on the axis (r = 0) is fixed to zero by the
 * solver (AXIS_RADIAL_CONSTRAINT); a user constraint asking for a non-zero
 * radial displacement there is rejected. Integration-point stresses are the
 * recovery authority; on-axis values use the hoop-strain axis limit.
 *
 * Out of scope here, and rejected rather than ignored: T3 elements, thermal
 * strain, body force, non-axisymmetric (harmonic) loads, contact, gaskets
 * and bolt pre-strain.
 */
import { deepFreeze } from '../shared-primitives/immutable.js';
import { semanticHash } from '../shared-primitives/canonical-json.js';
import {
  assembleSparseSymmetric,
  partitionSparseSystem,
  reconstructFullDisplacement,
  sparseCholeskyFactorize,
  sparseCholeskySolve,
} from '../lafea-linear-solve/index.js';
import {
  AXISYMMETRIC_DOFS,
  AXISYMMETRIC_FORMULA_IDS,
  AXISYMMETRIC_FORMULATION,
  AXISYMMETRIC_STRAIN_ORDER,
  AXISYMMETRIC_STRESS_ORDER,
  axisymmetricBMatrixAt,
  axisymmetricElementEvidence,
  elementRule,
} from './axisymmetric-element.js';
import {
  AXISYMMETRIC_LOAD_FORMULA_IDS,
  axisymmetricPressureForces,
  axisymmetricTractionForces,
  ringLineLoadForce,
} from './axisymmetric-loads.js';
import { ContinuumError, loadError, modelError, singularError } from './errors.js';
import { QUALIFICATION_STATES } from './constants.js';
import { canonicalNumber } from './numeric.js';

export const AXISYMMETRIC_MODEL_SCHEMA = 'local-continuum-axisymmetric-model/v1';
export const AXISYMMETRIC_RESULT_SCHEMA = 'local-continuum-axisymmetric-result/v1';
export const AXISYMMETRIC_ENGINEERING_LEVEL = 'LINEAR_AXISYMMETRIC_CONTINUUM_T6_Q8';
export const AXISYMMETRIC_LIMITATIONS = Object.freeze([
  'AXISYMMETRIC_GEOMETRY_LOAD_AND_SUPPORT_ONLY',
  'NO_BODY_FORCE',
  'NO_BOLT_PRESTRAIN',
  'NO_CODE_COMPLIANCE',
  'NO_CONTACT',
  'NO_GASKET_MODEL',
  'NO_LARGE_DISPLACEMENT',
  'NO_MATERIAL_NONLINEARITY',
  'NO_NON_AXISYMMETRIC_HARMONIC_LOADS',
  'NO_T3_ELEMENTS',
  'NO_THERMAL_STRAIN',
]);
export const AXISYMMETRIC_SOLVER_FORMULA_IDS = Object.freeze({
  AXIS_CONSTRAINT: 'AXIS_NODE_RADIAL_DISPLACEMENT_ZERO_V1',
  ASSEMBLY: 'DETERMINISTIC_LOWER_TRIANGLE_SPARSE_ASSEMBLY_V1',
  CHOLESKY: 'LAFEA_SPARSE_CHOLESKY_PARTITIONED_SOLVE_V1',
  REACTION: 'REACTION_KU_MINUS_F_V1',
  AXIAL_EQUILIBRIUM: 'TOTAL_AXIAL_FORCE_BALANCE_V1',
  ENERGY: 'GAUSS_POINT_ENERGY_EQUALS_HALF_UT_K_U_V1',
  VON_MISES: 'AXISYMMETRIC_FOUR_COMPONENT_VON_MISES_V1',
});

const PIVOT_RELATIVE_TOLERANCE = 1e-12;
const RESIDUAL_RELATIVE_TOLERANCE = 1e-8;

export function calculateAxisymmetricContinuum(input) {
  try {
    const model = validateAxisymmetricModel(input);
    return accepted(model);
  } catch (error) {
    return rejected(input, error);
  }
}

export function validateAxisymmetricModel(input) {
  const model = JSON.parse(JSON.stringify(input ?? null));
  if (!model || model.schema !== AXISYMMETRIC_MODEL_SCHEMA) {
    throw modelError('SCHEMA_MISMATCH', 'schema', `schema must be ${AXISYMMETRIC_MODEL_SCHEMA}.`);
  }
  text(model.modelIdentity, 'modelIdentity');
  const materials = list(model.materials, 'materials').map((row, index) => ({
    materialId: text(row.materialId, `materials[${index}].materialId`),
    elasticModulus: finite(row.elasticModulus, `materials[${index}].elasticModulus`),
    poissonRatio: finite(row.poissonRatio, `materials[${index}].poissonRatio`),
  }));
  const nodes = list(model.nodes, 'nodes').map((row, index) => {
    const r = finite(row.r, `nodes[${index}].r`);
    if (r < 0) throw modelError('AXISYMMETRIC_NEGATIVE_RADIUS', `nodes[${index}].r`, 'Node radius must be >= 0.');
    return { nodeId: text(row.nodeId, `nodes[${index}].nodeId`), r, z: finite(row.z, `nodes[${index}].z`) };
  });
  unique(materials, 'materialId', 'materials');
  unique(nodes, 'nodeId', 'nodes');
  const nodeIds = new Set(nodes.map((row) => row.nodeId));
  const materialIds = new Set(materials.map((row) => row.materialId));
  const elements = list(model.elements, 'elements').map((row, index) => {
    const path = `elements[${index}]`;
    const rule = elementRule(row.elementType);
    const ids = list(row.nodeIds, `${path}.nodeIds`);
    if (ids.length !== rule.nodeCount || ids.some((id) => !nodeIds.has(id)) || new Set(ids).size !== ids.length) {
      throw modelError('ELEMENT_CONNECTIVITY_INVALID', `${path}.nodeIds`, `${row.elementType} needs ${rule.nodeCount} distinct known nodes.`);
    }
    if (!materialIds.has(row.materialId)) throw modelError('UNKNOWN_MATERIAL', `${path}.materialId`, 'Unknown material.');
    return { elementId: text(row.elementId, `${path}.elementId`), elementType: row.elementType, nodeIds: [...ids], materialId: row.materialId };
  });
  unique(elements, 'elementId', 'elements');
  const constraints = list(model.constraints, 'constraints').map((row, index) => {
    const path = `constraints[${index}]`;
    if (!nodeIds.has(row.nodeId)) throw modelError('UNKNOWN_NODE', `${path}.nodeId`, 'Unknown node.');
    if (!Object.values(AXISYMMETRIC_DOFS).includes(row.dof)) throw modelError('ENUM_VALUE_INVALID', `${path}.dof`, 'dof must be UR or UZ.');
    return { nodeId: row.nodeId, dof: row.dof, value: finite(row.value, `${path}.value`) };
  });
  const loadCases = list(model.loadCases, 'loadCases').map((row, index) => validateLoadCase(row, `loadCases[${index}]`, nodeIds, elements));
  unique(loadCases, 'loadCaseId', 'loadCases');
  if (!loadCases.length) throw modelError('LOAD_CASE_REQUIRED', 'loadCases', 'At least one load case is required.');
  return { schema: AXISYMMETRIC_MODEL_SCHEMA, modelIdentity: model.modelIdentity.trim(), materials, nodes, elements, constraints, loadCases };
}

function validateLoadCase(row, path, nodeIds, elements) {
  const elementIds = new Set(elements.map((element) => element.elementId));
  const allowed = ['loadCaseId', 'nodalRingForces', 'ringLineLoads', 'edgePressures', 'edgeTractions'];
  const extra = Object.keys(row ?? {}).filter((key) => !allowed.includes(key));
  if (extra.length) {
    throw loadError('AXISYMMETRIC_LOAD_TYPE_UNSUPPORTED', `${path}.${extra[0]}`, `Unsupported axisymmetric load entry ${extra.join(', ')}.`);
  }
  const node = (value, at) => {
    if (!nodeIds.has(value)) throw loadError('UNKNOWN_NODE', at, 'Unknown node.');
    return value;
  };
  const edge = (load, at) => {
    if (!elementIds.has(load.elementId)) throw loadError('UNKNOWN_ELEMENT', `${at}.elementId`, 'Unknown element.');
    const ids = list(load.edgeNodeIds, `${at}.edgeNodeIds`);
    if (ids.length !== 3) throw loadError('EDGE_NODE_COUNT_INVALID', `${at}.edgeNodeIds`, 'Edge loads need corner, midside, corner node ids.');
    return { elementId: load.elementId, edgeNodeIds: [...ids] };
  };
  return {
    loadCaseId: text(row.loadCaseId, `${path}.loadCaseId`),
    nodalRingForces: (row.nodalRingForces ?? []).map((load, i) => ({
      loadId: text(load.loadId, `${path}.nodalRingForces[${i}].loadId`),
      nodeId: node(load.nodeId, `${path}.nodalRingForces[${i}].nodeId`),
      fr: finite(load.fr, `${path}.nodalRingForces[${i}].fr`),
      fz: finite(load.fz, `${path}.nodalRingForces[${i}].fz`),
    })),
    ringLineLoads: (row.ringLineLoads ?? []).map((load, i) => ({
      loadId: text(load.loadId, `${path}.ringLineLoads[${i}].loadId`),
      nodeId: node(load.nodeId, `${path}.ringLineLoads[${i}].nodeId`),
      qr: finite(load.qr, `${path}.ringLineLoads[${i}].qr`),
      qz: finite(load.qz, `${path}.ringLineLoads[${i}].qz`),
    })),
    edgePressures: (row.edgePressures ?? []).map((load, i) => ({
      loadId: text(load.loadId, `${path}.edgePressures[${i}].loadId`),
      ...edge(load, `${path}.edgePressures[${i}]`),
      pressure: finite(load.pressure, `${path}.edgePressures[${i}].pressure`),
    })),
    edgeTractions: (row.edgeTractions ?? []).map((load, i) => ({
      loadId: text(load.loadId, `${path}.edgeTractions[${i}].loadId`),
      ...edge(load, `${path}.edgeTractions[${i}]`),
      tr: finite(load.tr, `${path}.edgeTractions[${i}].tr`),
      tz: finite(load.tz, `${path}.edgeTractions[${i}].tz`),
    })),
  };
}

function accepted(model) {
  const nodeMap = new Map(model.nodes.map((row) => [row.nodeId, row]));
  const materialMap = new Map(model.materials.map((row) => [row.materialId, row]));
  const elements = model.elements.map((element) => axisymmetricElementEvidence(
    element,
    element.nodeIds.map((id) => nodeMap.get(id)),
    materialMap.get(element.materialId),
  ));
  const dofOrdering = model.nodes.flatMap((row) => [`${row.nodeId}:UR`, `${row.nodeId}:UZ`]);
  const dofIndex = new Map(dofOrdering.map((id, index) => [id, index]));
  const matrix = assembleSparseSymmetric(dofOrdering.length, elements.map((element) => ({
    indices: element.localDofOrdering.map((id) => dofIndex.get(id)),
    localMatrix: element.localStiffnessMatrix,
  })));
  const prescribed = prescribedDisplacements(model, nodeMap, dofIndex);
  const empty = Array(dofOrdering.length).fill(0);
  const partition = partitionSparseSystem(matrix, empty, prescribed.map);
  if (!partition.freeIndices.length) {
    throw singularError('NO_FREE_DOF', 'constraints', 'Every DOF is constrained.');
  }
  const pivotScale = Math.max(...partition.freeMatrix.rows.map((row, index) => Math.abs(row.get(index) ?? 0)));
  let factor;
  try {
    factor = sparseCholeskyFactorize(partition.freeMatrix, PIVOT_RELATIVE_TOLERANCE * pivotScale);
  } catch (error) {
    throw singularError(
      'AXISYMMETRIC_STIFFNESS_NOT_POSITIVE_DEFINITE',
      'constraints',
      `Free stiffness is not positive definite; the model is probably not restrained axially (${error.message}).`,
    );
  }
  const loadCaseResults = model.loadCases.map((loadCase) => solveLoadCase({
    model, loadCase, nodeMap, elements, matrix, dofOrdering, dofIndex, prescribed, factor,
  }));
  const base = {
    schema: AXISYMMETRIC_RESULT_SCHEMA,
    modelIdentity: model.modelIdentity,
    canonicalModelSemanticHash: semanticHash(model),
    qualification: { state: QUALIFICATION_STATES.ACCEPTED, engineeringLevel: AXISYMMETRIC_ENGINEERING_LEVEL },
    formulation: AXISYMMETRIC_FORMULATION,
    circumferenceConvention: 'FULL_360_DEGREE_TOTALS',
    units: { length: 'mm', force: 'N', stress: 'MPa' },
    meshEvidence: {
      dofOrdering,
      axisRadialConstraints: prescribed.axisDofs,
      elementEvidence: elements.map((row) => ({
        elementId: row.elementId,
        elementType: row.elementType,
        touchesAxis: row.touchesAxis,
        qualification: row.qualification,
        formulaIds: row.formulaIds,
      })),
    },
    loadCaseResults,
    formulaTrace: [...new Set([
      ...elements.flatMap((row) => row.formulaIds),
      ...Object.values(AXISYMMETRIC_SOLVER_FORMULA_IDS),
      ...loadCaseResults.flatMap((row) => row.formulaIds),
    ])].sort(),
    diagnostics: [],
    limitations: [...AXISYMMETRIC_LIMITATIONS],
  };
  return deepFreeze({ ...base, resultSemanticHash: semanticHash(base) });
}

function prescribedDisplacements(model, nodeMap, dofIndex) {
  const map = new Map();
  const axisDofs = [];
  for (const node of model.nodes) {
    if (node.r === 0) {
      map.set(dofIndex.get(`${node.nodeId}:UR`), 0);
      axisDofs.push(`${node.nodeId}:UR`);
    }
  }
  model.constraints.forEach((row, index) => {
    const key = dofIndex.get(`${row.nodeId}:${row.dof}`);
    const node = nodeMap.get(row.nodeId);
    if (row.dof === 'UR' && node.r === 0 && row.value !== 0) {
      throw modelError('AXIS_RADIAL_DISPLACEMENT_MUST_BE_ZERO', `constraints[${index}]`, 'A node on the axis cannot move radially.');
    }
    if (map.has(key) && map.get(key) !== row.value) {
      throw modelError('CONFLICTING_CONSTRAINT', `constraints[${index}]`, 'Conflicting prescribed values for one DOF.');
    }
    map.set(key, row.value);
  });
  return { map, axisDofs };
}

function solveLoadCase({ model, loadCase, nodeMap, elements, matrix, dofOrdering, dofIndex, prescribed, factor }) {
  const { forceVector, contributions } = assembleAxisymmetricLoads(loadCase, model, nodeMap, dofIndex, dofOrdering.length);
  const partition = partitionSparseSystem(matrix, forceVector, prescribed.map);
  const freeSolution = sparseCholeskySolve(factor, partition.rightHandSide);
  const u = reconstructFullDisplacement(dofOrdering.length, partition.freeIndices, freeSolution, prescribed.map);
  const ku = symmetricLowerAction(matrix, u);
  const residual = ku.map((value, index) => value - forceVector[index]);
  const forceScale = Math.max(1, ...forceVector.map(Math.abs), ...ku.map(Math.abs));
  const freeResidual = Math.max(0, ...partition.freeIndices.map((index) => Math.abs(residual[index])));
  if (freeResidual > RESIDUAL_RELATIVE_TOLERANCE * forceScale) {
    throw new ContinuumError(QUALIFICATION_STATES.NUMERICAL_FAILURE, 'FREE_DOF_RESIDUAL_FAILURE', `loadCases.${loadCase.loadCaseId}`, `Free-DOF residual ${freeResidual} exceeds tolerance.`);
  }
  const constrained = [...prescribed.map.keys()].sort((a, b) => a - b);
  const reactions = constrained.map((index) => ({ dof: dofOrdering[index], reaction: canonicalNumber(residual[index]) }));
  const appliedAxial = sumAxial(forceVector, dofOrdering);
  const reactionAxial = sumAxial(residual.map((value, index) => (prescribed.map.has(index) ? value : 0)), dofOrdering);
  const axialImbalance = appliedAxial + reactionAxial;
  if (Math.abs(axialImbalance) > RESIDUAL_RELATIVE_TOLERANCE * forceScale) {
    throw new ContinuumError(QUALIFICATION_STATES.NUMERICAL_FAILURE, 'AXIAL_EQUILIBRIUM_FAILURE', `loadCases.${loadCase.loadCaseId}`, `Axial force imbalance ${axialImbalance}.`);
  }
  const elementResults = elements.map((element) => recoverElement(element, nodeMap, u, dofIndex));
  const gaussEnergy = elementResults.reduce((sum, row) => sum + row.strainEnergy, 0);
  const globalEnergy = 0.5 * u.reduce((sum, value, index) => sum + value * ku[index], 0);
  const energyResidual = gaussEnergy - globalEnergy;
  if (Math.abs(energyResidual) > 1e-9 * Math.max(1, Math.abs(globalEnergy))) {
    throw new ContinuumError(QUALIFICATION_STATES.NUMERICAL_FAILURE, 'STRAIN_ENERGY_RECONSTRUCTION_FAILURE', `loadCases.${loadCase.loadCaseId}`, 'Gauss-point and global strain energy disagree.');
  }
  return {
    loadCaseId: loadCase.loadCaseId,
    loadCaseInputSemanticHash: semanticHash(loadCase),
    forceEvidence: { forceVector: forceVector.map((value) => canonicalNumber(value)), contributions },
    nodalDisplacements: model.nodes.map((node) => ({
      nodeId: node.nodeId,
      r: node.r,
      z: node.z,
      ur: canonicalNumber(u[dofIndex.get(`${node.nodeId}:UR`)]),
      uz: canonicalNumber(u[dofIndex.get(`${node.nodeId}:UZ`)]),
    })),
    supportReactions: reactions,
    equilibrium: {
      appliedAxialForce: canonicalNumber(appliedAxial),
      reactionAxialForce: canonicalNumber(reactionAxial),
      axialImbalance: canonicalNumber(axialImbalance),
      maximumFreeDofResidual: canonicalNumber(freeResidual),
      forceScale,
      accepted: true,
    },
    elementResults,
    totalStrainEnergy: canonicalNumber(globalEnergy),
    energyQualification: { gaussPointEnergy: canonicalNumber(gaussEnergy), globalEnergy: canonicalNumber(globalEnergy), residual: canonicalNumber(energyResidual), accepted: true },
    formulaIds: [...new Set(contributions.map((row) => row.formulaId))].sort(),
  };
}

export function assembleAxisymmetricLoads(loadCase, model, nodeMap, dofIndex, size) {
  const forceVector = Array(size).fill(0);
  const contributions = [];
  const elementMap = new Map(model.elements.map((row) => [row.elementId, row]));
  const add = (nodeId, fr, fz) => {
    forceVector[dofIndex.get(`${nodeId}:UR`)] += fr;
    forceVector[dofIndex.get(`${nodeId}:UZ`)] += fz;
  };
  loadCase.nodalRingForces.forEach((load, index) => {
    const node = nodeMap.get(load.nodeId);
    if (node.r === 0 && load.fr !== 0) {
      throw loadError('AXISYMMETRIC_RADIAL_FORCE_ON_AXIS', `${loadCase.loadCaseId}.nodalRingForces[${index}]`, 'A radial force on the axis is not axisymmetric.');
    }
    add(load.nodeId, load.fr, load.fz);
    contributions.push({ type: 'NODAL_RING_FORCE', identity: load.loadId, nodeIds: [load.nodeId], forcePerNode: [[load.fr, load.fz]], formulaId: AXISYMMETRIC_LOAD_FORMULA_IDS.NODAL_RING_FORCE });
  });
  loadCase.ringLineLoads.forEach((load, index) => {
    const force = ringLineLoadForce(nodeMap.get(load.nodeId), load.qr, load.qz, `${loadCase.loadCaseId}.ringLineLoads[${index}]`);
    add(load.nodeId, force[0], force[1]);
    contributions.push({ type: 'RING_LINE_LOAD', identity: load.loadId, nodeIds: [load.nodeId], lineLoad: [load.qr, load.qz], forcePerNode: [force], formulaId: AXISYMMETRIC_LOAD_FORMULA_IDS.RING_LINE_LOAD });
  });
  const edgeLoad = (load, index, kind) => {
    const sequence = orientedEdge(elementMap.get(load.elementId), load.edgeNodeIds, `${loadCase.loadCaseId}.${kind}[${index}]`);
    const nodes = sequence.map((id) => nodeMap.get(id));
    const result = kind === 'edgePressures'
      ? axisymmetricPressureForces(nodes, load.pressure)
      : axisymmetricTractionForces(nodes, load.tr, load.tz);
    sequence.forEach((id, i) => add(id, result.forces[i][0], result.forces[i][1]));
    contributions.push({
      type: kind === 'edgePressures' ? 'EDGE_PRESSURE' : 'EDGE_TRACTION',
      identity: load.loadId,
      elementId: load.elementId,
      nodeIds: sequence,
      meridianLength: result.length,
      sweptArea: result.sweptArea,
      forcePerNode: result.forces,
      formulaId: kind === 'edgePressures' ? AXISYMMETRIC_LOAD_FORMULA_IDS.EDGE_PRESSURE : AXISYMMETRIC_LOAD_FORMULA_IDS.EDGE_TRACTION,
    });
  };
  loadCase.edgePressures.forEach((load, index) => edgeLoad(load, index, 'edgePressures'));
  loadCase.edgeTractions.forEach((load, index) => edgeLoad(load, index, 'edgeTractions'));
  contributions.sort((a, b) => (a.identity < b.identity ? -1 : a.identity > b.identity ? 1 : 0));
  return { forceVector, contributions };
}

/** Returns the edge node ids in the element's CCW traversal order, or rejects a non-edge. */
function orientedEdge(element, edgeNodeIds, path) {
  const rule = elementRule(element.elementType);
  const wanted = new Set(edgeNodeIds);
  for (const edge of rule.edges) {
    const ids = edge.map((local) => element.nodeIds[local]);
    if (ids.every((id) => wanted.has(id)) && ids[1] === edgeNodeIds[1]) return ids;
  }
  throw loadError('EDGE_NOT_ON_ELEMENT', path, `Nodes ${edgeNodeIds.join(', ')} are not an edge of element ${element.elementId}.`);
}

function recoverElement(element, nodeMap, u, dofIndex) {
  const nodes = element.nodeIds.map((id) => nodeMap.get(id));
  const ue = element.localDofOrdering.map((id) => u[dofIndex.get(id)]);
  let energy = 0;
  const gaussPointResults = element.gaussEvidence.map((gp) => {
    const strain = times(gp.B, ue);
    const stress = times(element.dMatrix, strain);
    energy += 0.5 * dotProduct(strain, stress) * gp.integrationMeasure;
    return {
      pointId: gp.pointId, r: gp.r, z: gp.z,
      strain: record(AXISYMMETRIC_STRAIN_ORDER, strain),
      stress: record(AXISYMMETRIC_STRESS_ORDER, stress),
      vonMises: canonicalNumber(vonMises(stress)),
    };
  });
  const nodalSamples = element.nodeIds.map((nodeId, local) => {
    const [xi, eta] = elementRule(element.elementType).naturalNodes[local];
    const onAxis = nodes[local].r === 0;
    const { B } = axisymmetricBMatrixAt(element.elementType, nodes, xi, eta, { onAxis });
    const strain = times(B, ue);
    const stress = times(element.dMatrix, strain);
    return {
      nodeId, r: nodes[local].r, z: nodes[local].z, onAxis,
      stress: record(AXISYMMETRIC_STRESS_ORDER, stress),
      vonMises: canonicalNumber(vonMises(stress)),
      formulaId: onAxis ? AXISYMMETRIC_FORMULA_IDS.AXIS_LIMIT : AXISYMMETRIC_FORMULA_IDS.B,
    };
  });
  return {
    elementId: element.elementId,
    elementType: element.elementType,
    gaussPointResults,
    nodalSamples,
    nodalSampleAuthority: 'DISPLAY_ONLY_UNAVERAGED_ELEMENT_EXTRAPOLATION',
    strainEnergy: canonicalNumber(energy),
  };
}

export function vonMises([sr, sz, st, trz]) {
  return Math.sqrt(0.5 * ((sr - sz) ** 2 + (sz - st) ** 2 + (st - sr) ** 2) + 3 * trz ** 2);
}

function symmetricLowerAction(matrix, vector) {
  const out = Array(matrix.size).fill(0);
  matrix.rows.forEach((row, i) => {
    for (const [j, value] of row) {
      out[i] += value * vector[j];
      if (j !== i) out[j] += value * vector[i];
    }
  });
  return out;
}

function sumAxial(vector, dofOrdering) {
  return vector.reduce((sum, value, index) => (dofOrdering[index].endsWith(':UZ') ? sum + value : sum), 0);
}

function rejected(input, error) {
  const diagnostic = error instanceof ContinuumError
    ? { state: error.state, code: error.code, path: error.path, message: error.message }
    : { state: QUALIFICATION_STATES.NUMERICAL_FAILURE, code: 'UNEXPECTED_NUMERICAL_FAILURE', path: 'calculation', message: error instanceof Error ? error.message : 'Unknown failure.' };
  const base = {
    schema: AXISYMMETRIC_RESULT_SCHEMA,
    modelIdentity: typeof input?.modelIdentity === 'string' ? input.modelIdentity : null,
    qualification: { state: diagnostic.state, engineeringLevel: AXISYMMETRIC_ENGINEERING_LEVEL },
    formulation: AXISYMMETRIC_FORMULATION,
    loadCaseResults: [],
    formulaTrace: [],
    diagnostics: [diagnostic],
    limitations: [...AXISYMMETRIC_LIMITATIONS, 'NO_AUTHORITATIVE_CONTINUUM_SOLVE_EVIDENCE'].sort(),
  };
  return deepFreeze({ ...base, resultSemanticHash: semanticHash(base) });
}

function times(matrix, vector) {
  return matrix.map((row) => row.reduce((sum, value, index) => sum + value * vector[index], 0));
}
function dotProduct(a, b) { return a.reduce((sum, value, index) => sum + value * b[index], 0); }
function record(keys, values) { return Object.fromEntries(keys.map((key, index) => [key, canonicalNumber(values[index])])); }
function list(value, path) {
  if (!Array.isArray(value)) throw modelError('ARRAY_REQUIRED', path, `${path} must be an array.`);
  return value;
}
function text(value, path) {
  if (typeof value !== 'string' || !value.trim()) throw modelError('NON_EMPTY_STRING_REQUIRED', path, `${path} must be a non-empty string.`);
  return value.trim();
}
function finite(value, path) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw modelError('FINITE_NUMBER_REQUIRED', path, `${path} must be a finite number.`);
  return Object.is(value, -0) ? 0 : value;
}
function unique(rows, key, path) {
  const seen = new Set();
  rows.forEach((row, index) => {
    if (seen.has(row[key])) throw modelError('DUPLICATE_IDENTITY', `${path}[${index}].${key}`, `Duplicate ${key} ${row[key]}.`);
    seen.add(row[key]);
  });
}
