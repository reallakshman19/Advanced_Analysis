/**
 * Full-circumference consistent loads for the axisymmetric formulation.
 *
 * Every nodal force produced here is the total over 360 degrees:
 *   f_i = integral_edge N_i t(s) 2 pi r(s) |dX/ds| ds.
 * The 3-point edge rule integrates N (degree 2) x r (degree <= 2) x |J|
 * exactly for straight quadratic edges and to degree 5 for curved ones.
 *
 * Pressure sign follows the planar kernel: positive pressure acts along the
 * inward normal (it compresses the face it acts on). Edge traction (tr, tz)
 * is a force per unit surface area in the global r/z directions.
 *
 * A ring line load (qr, qz) is a force per unit circumferential length
 * applied at one node: its total nodal force is 2 pi r (qr, qz). It is
 * rejected on the axis, where a line load has no length. A nodal ring force
 * (fr, fz) is already the total over the circumference; on the axis only an
 * axial force is admissible.
 */
import { edgeGeometryAt, edgeShapeFunctionsAt } from './edge-traction-loads.js';
import { loadError } from './errors.js';
import { canonicalNumber } from './numeric.js';

export const AXISYMMETRIC_LOAD_FORMULA_IDS = Object.freeze({
  NODAL_RING_FORCE: 'AXI_TOTAL_CIRCUMFERENCE_NODAL_RING_FORCE_V1',
  RING_LINE_LOAD: 'AXI_RING_LINE_LOAD_2PI_R_V1',
  EDGE_PRESSURE: 'AXI_EDGE_PRESSURE_CONSISTENT_2PI_R_V1',
  EDGE_TRACTION: 'AXI_EDGE_TRACTION_CONSISTENT_2PI_R_V1',
});

const EDGE_GAUSS = Object.freeze([
  Object.freeze({ s: -Math.sqrt(3 / 5), w: 5 / 9 }),
  Object.freeze({ s: 0, w: 8 / 9 }),
  Object.freeze({ s: Math.sqrt(3 / 5), w: 5 / 9 }),
]);

/**
 * Integrates `tractionAt(geometry) => [tr, tz]` over a 3-node (corner,
 * midside, corner) edge given in element CCW order, with the 2 pi r weight.
 * Returns the nodal forces, the meridian arc length and the swept area.
 */
export function integrateAxisymmetricEdgeLoad(nodes, tractionAt) {
  const forces = nodes.map(() => [0, 0]);
  let length = 0;
  let sweptArea = 0;
  for (const gp of EDGE_GAUSS) {
    const { N, dNds } = edgeShapeFunctionsAt(gp.s, nodes.length);
    const geometry = edgeGeometryAt(nodes.map((node) => ({ x: node.r, y: node.z })), dNds);
    const r = N.reduce((sum, value, i) => sum + value * nodes[i].r, 0);
    const [tr, tz] = tractionAt(geometry);
    const factor = gp.w * geometry.jacobian * 2 * Math.PI * r;
    length += gp.w * geometry.jacobian;
    sweptArea += factor;
    N.forEach((value, i) => {
      forces[i][0] += value * tr * factor;
      forces[i][1] += value * tz * factor;
    });
  }
  return {
    length: canonicalNumber(length, 'axisymmetric edge length'),
    sweptArea: canonicalNumber(sweptArea, 'axisymmetric swept area'),
    forces: forces.map((row) => row.map((value) => canonicalNumber(value, 'axisymmetric edge force'))),
  };
}

export function axisymmetricPressureForces(nodes, pressure) {
  return integrateAxisymmetricEdgeLoad(nodes, (geometry) => [
    -pressure * geometry.outwardNormal[0],
    -pressure * geometry.outwardNormal[1],
  ]);
}

export function axisymmetricTractionForces(nodes, tr, tz) {
  return integrateAxisymmetricEdgeLoad(nodes, () => [tr, tz]);
}

export function ringLineLoadForce(node, qr, qz, path) {
  if (!(node.r > 0)) {
    throw loadError('AXISYMMETRIC_RING_LOAD_ON_AXIS', path, 'A ring line load needs a node with r > 0.');
  }
  const circumference = 2 * Math.PI * node.r;
  return [canonicalNumber(qr * circumference), canonicalNumber(qz * circumference)];
}
