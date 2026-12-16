/**
 * Axisymmetric (r, z) T6/Q8 continuum formulation for the local-continuum
 * kernel.
 *
 * This is a separately identified formulation. It does not reinterpret the
 * planar PLANE_STRESS / PLANE_STRAIN / PLANE_STRAIN_BBAR contracts and it is
 * not added to `FORMULATIONS`, so nothing that validates or hashes the
 * planar canonical model changes. It reuses only this kernel's own T6/Q8
 * shape functions and numeric primitives.
 *
 * Coordinates: r is the radial coordinate (r >= 0), z is the axial coordinate.
 * Element node order and CCW orientation are the same as the planar T6/Q8
 * elements with (x, y) read as (r, z). DOF order per node: UR, UZ.
 *
 * Strain vector:  [epsilon_r, epsilon_z, epsilon_theta, gamma_rz]
 *                 epsilon_r = du_r/dr, epsilon_z = du_z/dz,
 *                 epsilon_theta = u_r / r, gamma_rz = du_r/dz + du_z/dr.
 * Stress vector:  [sigma_r, sigma_z, sigma_theta, tau_rz] (isotropic, 4x4 D).
 *
 * Integration measure: dV = 2 pi r detJ w (full 360 degree circumference).
 * Every nodal force, reaction and energy produced by this formulation is the
 * total over the full circumference.
 *
 * Axis (r = 0): nodes may lie on the axis. Integration points of an element
 * with a positive Jacobian lie strictly inside it, so r > 0 at every point
 * used for stiffness and loads. The radial displacement of an axis node must
 * be zero for a continuous field; the solver applies that condition itself.
 * Where a field is evaluated exactly on the axis (nodal sampling),
 * epsilon_theta = u_r / r is replaced by its limit du_r/dr (L'Hopital, with
 * u_r = 0 on the axis).
 */
import { numericalError, modelError } from './errors.js';
import { canonicalNumber, maxAbs } from './numeric.js';
import { symmetryResidual } from './matrix.js';
import { t6ShapeFunctionsAndDerivatives } from './t6-element.js';
import { Q8_GAUSS_POINTS, q8ShapeFunctionsAndDerivatives } from './q8-element.js';

export const AXISYMMETRIC_FORMULATION = 'AXISYMMETRIC';
export const AXISYMMETRIC_DOFS = Object.freeze({ UR: 'UR', UZ: 'UZ' });
export const AXISYMMETRIC_STRAIN_ORDER = Object.freeze(['epsilonR', 'epsilonZ', 'epsilonTheta', 'gammaRZ']);
export const AXISYMMETRIC_STRESS_ORDER = Object.freeze(['sigmaR', 'sigmaZ', 'sigmaTheta', 'tauRZ']);

/**
 * Same conservative near-incompressibility boundary as the displacement-only
 * plane-strain formulation: the axisymmetric displacement element also locks
 * volumetrically as nu -> 0.5, and no locking-resistant axisymmetric variant
 * is qualified here.
 */
export const AXISYMMETRIC_POISSON_BLOCK = 0.45;

export const AXISYMMETRIC_FORMULA_IDS = Object.freeze({
  D: 'ISOTROPIC_AXISYMMETRIC_CONSTITUTIVE_MATRIX_V1',
  B: 'AXISYMMETRIC_RZ_STRAIN_DISPLACEMENT_WITH_HOOP_ROW_V1',
  T6_QUADRATURE: 'AXI_T6_SIX_POINT_DEGREE_4_TRIANGLE_QUADRATURE_V1',
  Q8_QUADRATURE: 'AXI_Q8_THREE_BY_THREE_GAUSS_QUADRATURE_V1',
  STIFFNESS: 'AXISYMMETRIC_FULL_CIRCUMFERENCE_2PI_R_STIFFNESS_V1',
  AXIS_LIMIT: 'AXIS_HOOP_STRAIN_LHOPITAL_LIMIT_V1',
});

const A6 = 0.445948490915965;
const B6 = 0.091576213509771;
const WA6 = 0.223381589678011 / 2;
const WB6 = 0.109951743655322 / 2;

/**
 * Dunavant degree-4, 6-point triangle rule (weights sum to 1/2, the reference
 * triangle area). The axisymmetric T6 integrand carries an extra factor r and
 * a rational hoop term, so the planar 3-point rule is not reused here.
 */
export const AXI_T6_GAUSS_POINTS = Object.freeze([
  Object.freeze({ pointId: 'GP1', xi: A6, eta: A6, weight: WA6 }),
  Object.freeze({ pointId: 'GP2', xi: 1 - 2 * A6, eta: A6, weight: WA6 }),
  Object.freeze({ pointId: 'GP3', xi: A6, eta: 1 - 2 * A6, weight: WA6 }),
  Object.freeze({ pointId: 'GP4', xi: B6, eta: B6, weight: WB6 }),
  Object.freeze({ pointId: 'GP5', xi: 1 - 2 * B6, eta: B6, weight: WB6 }),
  Object.freeze({ pointId: 'GP6', xi: B6, eta: 1 - 2 * B6, weight: WB6 }),
]);

export const AXI_Q8_GAUSS_POINTS = Q8_GAUSS_POINTS;

export const AXISYMMETRIC_ELEMENT_RULES = Object.freeze({
  T6: Object.freeze({
    nodeCount: 6,
    shape: t6ShapeFunctionsAndDerivatives,
    gaussPoints: AXI_T6_GAUSS_POINTS,
    quadratureFormulaId: AXISYMMETRIC_FORMULA_IDS.T6_QUADRATURE,
    // corner-midside-corner, CCW
    edges: Object.freeze([[0, 3, 1], [1, 4, 2], [2, 5, 0]]),
    naturalNodes: Object.freeze([[0, 0], [1, 0], [0, 1], [0.5, 0], [0.5, 0.5], [0, 0.5]]),
  }),
  Q8: Object.freeze({
    nodeCount: 8,
    shape: q8ShapeFunctionsAndDerivatives,
    gaussPoints: AXI_Q8_GAUSS_POINTS,
    quadratureFormulaId: AXISYMMETRIC_FORMULA_IDS.Q8_QUADRATURE,
    edges: Object.freeze([[0, 4, 1], [1, 5, 2], [2, 6, 3], [3, 7, 0]]),
    naturalNodes: Object.freeze([
      [-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [1, 0], [0, 1], [-1, 0],
    ]),
  }),
});

export function elementRule(elementType) {
  const rule = AXISYMMETRIC_ELEMENT_RULES[elementType];
  if (!rule) {
    throw modelError(
      'AXISYMMETRIC_ELEMENT_TYPE_UNSUPPORTED',
      'elements.elementType',
      `Axisymmetric formulation supports T6 and Q8 only, not ${elementType}.`,
    );
  }
  return rule;
}

export function axisymmetricConstitutiveMatrix(material) {
  const e = material.elasticModulus;
  const nu = material.poissonRatio;
  if (!(e > 0) || !Number.isFinite(e)) {
    throw modelError('AXISYMMETRIC_MODULUS_INVALID', `materials.${material.materialId}`, 'Elastic modulus must be positive.');
  }
  if (!Number.isFinite(nu) || nu <= -1 || nu >= AXISYMMETRIC_POISSON_BLOCK) {
    throw modelError(
      'AXISYMMETRIC_POISSON_RATIO_BLOCKED',
      `materials.${material.materialId}`,
      `Poisson ratio must be in (-1, ${AXISYMMETRIC_POISSON_BLOCK}) for the displacement-only axisymmetric formulation.`,
    );
  }
  const f = e / ((1 + nu) * (1 - 2 * nu));
  const d = f * (1 - nu);
  const l = f * nu;
  const g = e / (2 * (1 + nu));
  return [
    [d, l, l, 0],
    [l, d, l, 0],
    [l, l, d, 0],
    [0, 0, 0, g],
  ].map((row) => row.map((value) => canonicalNumber(value, 'axisymmetric D')));
}

/**
 * Maps a natural point to (r, z), Jacobian and physical shape-function
 * derivatives. Rejects a non-positive Jacobian.
 */
export function axisymmetricMap(elementType, nodes, xi, eta) {
  const rule = elementRule(elementType);
  const { N, dNdXi, dNdEta } = rule.shape(xi, eta);
  let r = 0; let z = 0;
  let drDxi = 0; let dzDxi = 0; let drDeta = 0; let dzDeta = 0;
  for (let i = 0; i < rule.nodeCount; i += 1) {
    r += N[i] * nodes[i].r; z += N[i] * nodes[i].z;
    drDxi += dNdXi[i] * nodes[i].r; dzDxi += dNdXi[i] * nodes[i].z;
    drDeta += dNdEta[i] * nodes[i].r; dzDeta += dNdEta[i] * nodes[i].z;
  }
  const determinant = drDxi * dzDeta - drDeta * dzDxi;
  if (!(determinant > 0) || !Number.isFinite(determinant)) {
    throw numericalError(
      'AXISYMMETRIC_NONPOSITIVE_JACOBIAN',
      'element formulation',
      `${elementType} axisymmetric Jacobian determinant ${determinant} is not positive at (${xi},${eta}).`,
    );
  }
  const inv = 1 / determinant;
  const dNdr = []; const dNdz = [];
  for (let i = 0; i < rule.nodeCount; i += 1) {
    dNdr.push(inv * (dzDeta * dNdXi[i] - dzDxi * dNdEta[i]));
    dNdz.push(inv * (-drDeta * dNdXi[i] + drDxi * dNdEta[i]));
  }
  return { N, dNdr, dNdz, r, z, determinant };
}

/**
 * 4 x 2n strain-displacement matrix at a natural point. When `onAxis` is
 * true (the point is on r = 0) the hoop row uses the axis limit
 * epsilon_theta = du_r/dr; it is never used for stiffness integration.
 */
export function axisymmetricBMatrixAt(elementType, nodes, xi, eta, { onAxis = false } = {}) {
  const map = axisymmetricMap(elementType, nodes, xi, eta);
  if (!onAxis && !(map.r > 0)) {
    throw numericalError(
      'AXISYMMETRIC_NONPOSITIVE_RADIUS',
      'element formulation',
      `Axisymmetric point radius ${map.r} is not positive at (${xi},${eta}).`,
    );
  }
  const n = map.N.length;
  const B = [Array(2 * n).fill(0), Array(2 * n).fill(0), Array(2 * n).fill(0), Array(2 * n).fill(0)];
  for (let i = 0; i < n; i += 1) {
    B[0][2 * i] = map.dNdr[i];
    B[1][2 * i + 1] = map.dNdz[i];
    B[2][2 * i] = onAxis ? map.dNdr[i] : map.N[i] / map.r;
    B[3][2 * i] = map.dNdz[i];
    B[3][2 * i + 1] = map.dNdr[i];
  }
  return { B, r: map.r, z: map.z, determinant: map.determinant, N: map.N };
}

/** Full-circumference element stiffness K = sum 2 pi r detJ w B^T D B. */
export function axisymmetricStiffnessMatrix(elementType, nodes, dMatrix) {
  const rule = elementRule(elementType);
  const size = 2 * rule.nodeCount;
  const K = Array.from({ length: size }, () => Array(size).fill(0));
  const gaussEvidence = [];
  for (const gp of rule.gaussPoints) {
    const { B, r, z, determinant } = axisymmetricBMatrixAt(elementType, nodes, gp.xi, gp.eta);
    const measure = 2 * Math.PI * r * determinant * gp.weight;
    const DB = dMatrix.map((row) => B[0].map((_, column) => (
      row[0] * B[0][column] + row[1] * B[1][column] + row[2] * B[2][column] + row[3] * B[3][column]
    )));
    for (let i = 0; i < size; i += 1) {
      for (let j = 0; j < size; j += 1) {
        K[i][j] += measure * (B[0][i] * DB[0][j] + B[1][i] * DB[1][j] + B[2][i] * DB[2][j] + B[3][i] * DB[3][j]);
      }
    }
    gaussEvidence.push(Object.freeze({
      pointId: gp.pointId, xi: gp.xi, eta: gp.eta, weight: gp.weight,
      r: canonicalNumber(r, 'axisymmetric GP r'), z: canonicalNumber(z, 'axisymmetric GP z'),
      jacobianDeterminant: canonicalNumber(determinant, 'axisymmetric Jacobian'),
      integrationMeasure: canonicalNumber(measure, 'axisymmetric integration measure'),
      B: Object.freeze(B.map((row) => Object.freeze(row.map((value) => canonicalNumber(value, 'axisymmetric B'))))),
    }));
  }
  return {
    stiffness: K.map((row) => row.map((value) => canonicalNumber(value, 'axisymmetric stiffness'))),
    gaussEvidence: Object.freeze(gaussEvidence),
  };
}

/**
 * Element evidence with the formulation's own qualification checks:
 * stiffness symmetry, zero strain under rigid axial translation, non-zero
 * hoop strain under radial translation (which is not a rigid motion in
 * axisymmetry), and exact recovery of the three constant-strain fields the
 * quadratic interpolation must reproduce: (u_r, u_z) = (r, 0), (0, z), (0, r).
 */
export function axisymmetricElementEvidence(element, nodes, material) {
  const rule = elementRule(element.elementType);
  if (nodes.length !== rule.nodeCount) {
    throw modelError(
      'AXISYMMETRIC_NODE_COUNT_MISMATCH',
      `elements.${element.elementId}`,
      `${element.elementType} requires ${rule.nodeCount} nodes.`,
    );
  }
  const D = axisymmetricConstitutiveMatrix(material);
  const { stiffness, gaussEvidence } = axisymmetricStiffnessMatrix(element.elementType, nodes, D);
  const scale = Math.max(1, maxAbs(stiffness));
  const symmetry = symmetryResidual(stiffness);
  if (symmetry > 1e-12 * scale) {
    throw numericalError('ELEMENT_STIFFNESS_SYMMETRY_FAILURE', `elements.${element.elementId}`, 'Axisymmetric element stiffness symmetry did not qualify.');
  }
  const lengthScale = Math.max(1, ...nodes.flatMap((node) => [Math.abs(node.r), Math.abs(node.z)]));
  const axial = nodes.flatMap(() => [0, 1]);
  const radial = nodes.flatMap(() => [1, 0]);
  const axialResidual = maxAbs(gaussEvidence.map((gp) => times(gp.B, axial)));
  if (axialResidual > 1e-11 * lengthScale) {
    throw numericalError('RIGID_BODY_STRAIN_FAILURE', `elements.${element.elementId}`, 'Axisymmetric axial translation produced strain.');
  }
  const radialHoop = Math.min(...gaussEvidence.map((gp) => Math.abs(times(gp.B, radial)[2])));
  if (!(radialHoop > 0)) {
    throw numericalError('RADIAL_TRANSLATION_HOOP_STRAIN_MISSING', `elements.${element.elementId}`, 'Radial translation must produce hoop strain.');
  }
  const patchFields = [
    { field: nodes.flatMap((node) => [node.r, 0]), strain: [1, 0, 1, 0] },
    { field: nodes.flatMap((node) => [0, node.z]), strain: [0, 1, 0, 0] },
    { field: nodes.flatMap((node) => [0, node.r]), strain: [0, 0, 0, 1] },
  ];
  const patchResidual = maxAbs(patchFields.flatMap(({ field, strain }) => gaussEvidence.map((gp) => (
    times(gp.B, field).map((value, index) => value - strain[index])
  ))));
  if (patchResidual > 1e-11 * lengthScale) {
    throw numericalError('AFFINE_PATCH_STRAIN_FAILURE', `elements.${element.elementId}`, 'Axisymmetric constant-strain patch did not qualify.');
  }
  return Object.freeze({
    elementId: element.elementId,
    elementType: element.elementType,
    formulation: AXISYMMETRIC_FORMULATION,
    nodeIds: Object.freeze([...element.nodeIds]),
    materialId: element.materialId,
    dMatrix: D,
    localDofOrdering: Object.freeze(element.nodeIds.flatMap((id) => [`${id}:UR`, `${id}:UZ`])),
    localStiffnessMatrix: stiffness,
    gaussEvidence,
    touchesAxis: nodes.some((node) => node.r === 0),
    qualification: Object.freeze({
      stiffnessSymmetryResidual: symmetry,
      axialTranslationStrainResidual: canonicalNumber(axialResidual),
      minimumRadialTranslationHoopStrain: canonicalNumber(radialHoop),
      constantStrainPatchResidual: canonicalNumber(patchResidual),
      accepted: true,
    }),
    formulaIds: Object.freeze([
      AXISYMMETRIC_FORMULA_IDS.D,
      AXISYMMETRIC_FORMULA_IDS.B,
      rule.quadratureFormulaId,
      AXISYMMETRIC_FORMULA_IDS.STIFFNESS,
    ].sort()),
  });
}

function times(matrix, vector) {
  return matrix.map((row) => row.reduce((sum, value, index) => sum + value * vector[index], 0));
}
