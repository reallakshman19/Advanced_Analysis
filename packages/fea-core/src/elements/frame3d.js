import { fail } from '../errors.js';
import { DOF_SETS } from '../dofs.js';

/**
 * Straight two-node 3D frame element (Euler-Bernoulli, optional Timoshenko
 * shear flexibility) in SI units.
 *
 * `shearFlexibility`, `frameLocalStiffness`, `frameTransformationMatrix` and
 * `transformStiffnessToGlobal` are copied from
 * src/core/linear-fea-frame-element/frame-element-stiffness.js at
 * advanced_analysis 11eca8e (see SOURCE_MANIFEST.json). The arithmetic is
 * unchanged. Changes from the source: the LFEA contract helpers
 * (requireFinite, requirePositive, normalizeLinearFeaNumber) are replaced by
 * the local ones below, which apply the same checks and the same -0 -> 0
 * normalisation; end releases, offsets and member loads are not copied in
 * phase 1.
 *
 * New in fea-core: `localAxes` (the LFEA package takes axes from its
 * local-axis authority instead), `frame3dElement`, which builds a model
 * element from node coordinates, and `planeFrameXYElement`, which keeps only
 * the in-plane DOFs [UX, UY, RZ] of a member lying in the global X-Y plane.
 */

export const ELEMENT_DOF_COUNT = 12;
const KERNEL_CODE = 'FRAME_ELEMENT_KERNEL_INVALID';

function requireFinite(value, field, code) {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${field} must be a finite number.`, code);
  return Object.is(value, -0) ? 0 : value;
}

function requirePositive(value, field, code) {
  const number = requireFinite(value, field, code);
  if (!(number > 0)) fail(`${field} must be greater than zero.`, code);
  return number;
}

function normalize(value) {
  return requireFinite(value, 'matrix entry', KERNEL_CODE);
}

function index(row, column) {
  return row * ELEMENT_DOF_COUNT + column;
}

function zeroMatrix12() {
  return new Array(ELEMENT_DOF_COUNT * ELEMENT_DOF_COUNT).fill(0);
}

function setSymmetric(matrix, row, column, value) {
  matrix[index(row, column)] = value;
  matrix[index(column, row)] = value;
}

function cleanMatrix(matrix) {
  return matrix.map((value) => normalize(value));
}

/* ---- copied from frame-element-stiffness.js (arithmetic unchanged) ---- */

export function shearFlexibility({
  elasticModulus,
  shearModulus,
  area,
  secondMomentY,
  secondMomentZ,
  length,
  shearDeformation,
  shearCorrectionFactorY,
  shearCorrectionFactorZ,
}) {
  if (!shearDeformation) return { phiXY: 0, phiXZ: 0 };
  const kappaY = requirePositive(shearCorrectionFactorY, 'shearCorrectionFactorY', KERNEL_CODE);
  const kappaZ = requirePositive(shearCorrectionFactorZ, 'shearCorrectionFactorZ', KERNEL_CODE);
  return {
    phiXY: (12 * elasticModulus * secondMomentZ) / (shearModulus * kappaY * area * length * length),
    phiXZ: (12 * elasticModulus * secondMomentY) / (shearModulus * kappaZ * area * length * length),
  };
}

export function frameLocalStiffness(properties) {
  const elasticModulus = requirePositive(properties.elasticModulus, 'elasticModulus', KERNEL_CODE);
  const shearModulus = requirePositive(properties.shearModulus, 'shearModulus', KERNEL_CODE);
  const area = requirePositive(properties.area, 'area', KERNEL_CODE);
  const secondMomentY = requirePositive(properties.secondMomentY, 'secondMomentY', KERNEL_CODE);
  const secondMomentZ = requirePositive(properties.secondMomentZ, 'secondMomentZ', KERNEL_CODE);
  const polarMoment = requirePositive(properties.polarMoment, 'polarMoment', KERNEL_CODE);
  const length = requirePositive(properties.length, 'length', KERNEL_CODE);
  const { phiXY, phiXZ } = shearFlexibility({ ...properties, elasticModulus, shearModulus, area, secondMomentY, secondMomentZ, length });

  const matrix = zeroMatrix12();

  const axial = (elasticModulus * area) / length;
  setSymmetric(matrix, 0, 0, axial);
  setSymmetric(matrix, 6, 6, axial);
  setSymmetric(matrix, 0, 6, -axial);

  const torsion = (shearModulus * polarMoment) / length;
  setSymmetric(matrix, 3, 3, torsion);
  setSymmetric(matrix, 9, 9, torsion);
  setSymmetric(matrix, 3, 9, -torsion);

  /* Bending about local z: DOFs UY (1, 7) and RZ (5, 11), inertia Iz. */
  const az = (12 * elasticModulus * secondMomentZ) / ((1 + phiXY) * length ** 3);
  const bz = (6 * elasticModulus * secondMomentZ) / ((1 + phiXY) * length ** 2);
  const cz = ((4 + phiXY) * elasticModulus * secondMomentZ) / ((1 + phiXY) * length);
  const dz = ((2 - phiXY) * elasticModulus * secondMomentZ) / ((1 + phiXY) * length);
  setSymmetric(matrix, 1, 1, az);
  setSymmetric(matrix, 1, 5, bz);
  setSymmetric(matrix, 1, 7, -az);
  setSymmetric(matrix, 1, 11, bz);
  setSymmetric(matrix, 5, 5, cz);
  setSymmetric(matrix, 5, 7, -bz);
  setSymmetric(matrix, 5, 11, dz);
  setSymmetric(matrix, 7, 7, az);
  setSymmetric(matrix, 7, 11, -bz);
  setSymmetric(matrix, 11, 11, cz);

  /* Bending about local y: DOFs UZ (2, 8) and RY (4, 10), inertia Iy. */
  const ay = (12 * elasticModulus * secondMomentY) / ((1 + phiXZ) * length ** 3);
  const by = (6 * elasticModulus * secondMomentY) / ((1 + phiXZ) * length ** 2);
  const cy = ((4 + phiXZ) * elasticModulus * secondMomentY) / ((1 + phiXZ) * length);
  const dy = ((2 - phiXZ) * elasticModulus * secondMomentY) / ((1 + phiXZ) * length);
  setSymmetric(matrix, 2, 2, ay);
  setSymmetric(matrix, 2, 4, -by);
  setSymmetric(matrix, 2, 8, -ay);
  setSymmetric(matrix, 2, 10, -by);
  setSymmetric(matrix, 4, 4, cy);
  setSymmetric(matrix, 4, 8, by);
  setSymmetric(matrix, 4, 10, dy);
  setSymmetric(matrix, 8, 8, ay);
  setSymmetric(matrix, 8, 10, by);
  setSymmetric(matrix, 10, 10, cy);

  return { matrix: cleanMatrix(matrix), phiXY, phiXZ };
}

export function frameTransformationMatrix(axes) {
  const rows = [axes.x, axes.y, axes.z];
  const matrix = zeroMatrix12();
  for (let block = 0; block < 4; block += 1) {
    for (let row = 0; row < 3; row += 1) {
      for (let column = 0; column < 3; column += 1) {
        matrix[index(block * 3 + row, block * 3 + column)] = requireFinite(
          rows[row][column],
          `axes[${row}][${column}]`,
          KERNEL_CODE,
        );
      }
    }
  }
  return matrix;
}

export function transformStiffnessToGlobal(local, transformation) {
  const size = ELEMENT_DOF_COUNT;
  const kt = new Array(size * size).fill(0);
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      let sum = 0;
      for (let inner = 0; inner < size; inner += 1) {
        sum += local[index(row, inner)] * transformation[index(inner, column)];
      }
      kt[index(row, column)] = sum;
    }
  }
  const global = new Array(size * size).fill(0);
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      let sum = 0;
      for (let inner = 0; inner < size; inner += 1) {
        sum += transformation[index(inner, row)] * kt[index(inner, column)];
      }
      global[index(row, column)] = sum;
    }
  }
  return cleanMatrix(global);
}

/* ---- fea-core additions ---- */

const sub = (a, b) => a.map((v, i) => v - b[i]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length3 = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => {
  const l = length3(a);
  return a.map((v) => v / l);
};

/**
 * Local axes: x from node I to node J; the reference vector lies in the
 * local x-y plane, so z = x cross reference (normalised) and y = z cross x.
 */
export function localAxes(xyzI, xyzJ, referenceVector) {
  const d = sub(xyzJ, xyzI);
  const length = length3(d);
  if (!(length > 0)) fail('Frame element has zero length.', 'FRAME_ELEMENT_ZERO_LENGTH');
  const x = unit(d);
  const zRaw = cross(x, referenceVector);
  if (!(length3(zRaw) > 1e-9 * length3(referenceVector))) {
    fail('Frame element reference vector is parallel to the member axis.', 'FRAME_ELEMENT_REFERENCE_PARALLEL');
  }
  const z = unit(zRaw);
  const y = cross(z, x);
  return { x, y, z, length };
}

/** Global 12x12 stiffness for a member, in [I:UX..I:RZ, J:UX..J:RZ] order. */
export function frameGlobalStiffness({ xyzI, xyzJ, referenceVector, section }) {
  const axes = localAxes(xyzI, xyzJ, referenceVector);
  const { matrix } = frameLocalStiffness({ ...section, length: axes.length });
  return transformStiffnessToGlobal(matrix, frameTransformationMatrix(axes));
}

function coordinatesOf(nodes, id) {
  const node = nodes.find((n) => n.id === id);
  if (!node) fail(`Frame element node ${id} is not in the node list.`, 'FRAME_ELEMENT_NODE_UNKNOWN', { node: id });
  return node.xyz;
}

/**
 * Model element for a full 3D frame member.
 * section: { elasticModulus, shearModulus, area, secondMomentY,
 * secondMomentZ, polarMoment, shearDeformation?, ... } in Pa, m^2, m^4.
 */
export function frame3dElement({ id, nodeI, nodeJ, nodes, referenceVector, section }) {
  const stiffness = frameGlobalStiffness({
    xyzI: coordinatesOf(nodes, nodeI),
    xyzJ: coordinatesOf(nodes, nodeJ),
    referenceVector,
    section,
  });
  return Object.freeze({ id, nodes: Object.freeze([nodeI, nodeJ]), dofs: DOF_SETS.FRAME_3D, stiffness: Object.freeze(stiffness) });
}

const PLANE_XY_POSITIONS = Object.freeze([0, 1, 5, 6, 7, 11]);

/**
 * Model element for a member in the global X-Y plane carrying only
 * [UX, UY, RZ] per node. Local z is global +Z, so the in-plane block holds
 * only axial (E A) and bending about local z (E Iz). Out-of-plane section
 * values do not enter that block; when they are not given, placeholders of 1
 * are used only to satisfy the 3D kernel's positivity checks.
 */
export function planeFrameXYElement({ id, nodeI, nodeJ, nodes, section }) {
  const xyzI = coordinatesOf(nodes, nodeI);
  const xyzJ = coordinatesOf(nodes, nodeJ);
  if (Math.abs(xyzI[2]) > 0 || Math.abs(xyzJ[2]) > 0) {
    fail(`Plane frame element ${id} must lie in the global X-Y plane (z = 0).`, 'FRAME_ELEMENT_NOT_IN_PLANE', { id });
  }
  const x = unit(sub(xyzJ, xyzI));
  const referenceVector = cross([0, 0, 1], x);
  const full = frameGlobalStiffness({
    xyzI,
    xyzJ,
    referenceVector,
    section: { shearModulus: 1, secondMomentY: 1, polarMoment: 1, ...section },
  });
  const stiffness = [];
  for (const r of PLANE_XY_POSITIONS) for (const c of PLANE_XY_POSITIONS) stiffness.push(full[index(r, c)]);
  return Object.freeze({ id, nodes: Object.freeze([nodeI, nodeJ]), dofs: DOF_SETS.PLANE_FRAME_XY, stiffness: Object.freeze(stiffness) });
}
