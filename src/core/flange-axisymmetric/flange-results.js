/**
 * Result extraction for the axisymmetric weld neck flange model at the
 * locations Appendix 2 reports, plus flange rotation.
 *
 * Stresses are evaluated inside one element from its own displacements
 * (no averaging across elements) and linearized along straight sections:
 *   membrane m = (1/t) integral s dx,
 *   surface values m -/+ (6/t^2) integral s (x - t/2) dx ... written below as
 *   s(x) = m + k (x - t/2), k = (12/t^3) integral s (x - t/2) dx,
 * with x measured from the section start. No axisymmetric curvature
 * correction is applied to the linearization.
 *
 * Sections (Appendix 2 counterpart in brackets):
 *   HUB_LARGE_END  sharp corner: z = tf, bore -> X/2 (thickness g1);
 *                  with a hub fillet: z = fillet top, bore -> hub taper,
 *                  the lowest level where the hub has a free outer
 *                  surface (a line at z = tf would end inside the fillet
 *                  and miss the material beyond X/2). Hub-side elements,
 *                  sigma_z  [SH at the hub large end]
 *   HUB_SMALL_END  z = Y, bore -> hub outer at the weld end, hub-side
 *                  elements, sigma_z  [SH at the small end, via f]
 *   RING_AT_HUB    r = X/2, face -> ring back, ring-side elements, sigma_r
 *                  [SR, the ring radial stress at the hub junction]
 *   BORE_HOOP      r = B/2, face -> ring back, sigma_theta at the bore
 *                  [ST, the tangential stress at the flange inside diameter]
 * Without a hub fillet the hub-to-ring corner is a sharp re-entrant corner,
 * so peak point stresses there do not converge; linearized values do.
 *
 * Rotation (radians, positive when the flange OD moves towards the gasket):
 *   ringRotation  from the axial displacement of the ring back face at the
 *                 hub outer radius and at the flange OD;
 *   faceRotation  the same across the gasket sealing element on the face;
 *   ringTwist     least-squares slope d(ur)/dz of the radial displacement over
 *                 the ring section (hub outer radius to OD, face to ring
 *                 back), each node weighted by its radius. This is the
 *                 rotation that strains the ring in hoop, the ring rotation
 *                 of the Appendix 2 (Waters) theory, and the FEA value the
 *                 rigidity check compares with J x KR. ringRotation also
 *                 picks up local bending of the ring between the hub and
 *                 the bolt circle, so it reads higher.
 */
import {
  axisymmetricBMatrixAt,
  axisymmetricConstitutiveMatrix,
} from '../local-continuum/axisymmetric-element.js';
import { cellEdge } from './flange-model.js';

const GAUSS5 = [
  [-0.9061798459386640, 0.2369268850561891], [-0.5384693101056831, 0.4786286704993665],
  [0, 0.5688888888888889],
  [0.5384693101056831, 0.4786286704993665], [0.9061798459386640, 0.2369268850561891],
];
const COMPONENT = { sigmaR: 0, sigmaZ: 1, sigmaTheta: 2, tauRZ: 3 };
const LOCAL = { bottom: ['eta', -1], top: ['eta', 1], left: ['xi', -1], right: ['xi', 1] };

/** The hub large end section: level, radial extent and the cells whose bottom edges lie on it. */
export function hubLargeEndSection(mesh) {
  const { idx, radii: R, levels, hubFillet } = mesh;
  if (!hubFillet) return { level: levels.zTf, start: R.bore, end: R.hubAtRing, row: idx.jTf, columns: idx.iHub };
  const z = hubFillet.topLevel;
  const end = R.hubAtRing + ((R.hubAtWeld - R.hubAtRing) * (z - levels.zTf)) / (levels.zY - levels.zTf);
  return { level: z, start: R.bore, end, row: idx.jFilletTop, columns: idx.iHubColumns };
}

export function extractFlangeResults(mesh, model, loadCaseResult) {
  const displacement = new Map(loadCaseResult.nodalDisplacements.map((row) => [row.nodeId, [row.ur, row.uz]]));
  const materials = new Map(model.materials.map((row) => [row.materialId, axisymmetricConstitutiveMatrix(row)]));
  const stressAt = (element, xi, eta) => {
    const nodes = element.nodeIds.map((id) => mesh.nodeMap.get(id));
    const { B, r, z } = axisymmetricBMatrixAt('Q8', nodes, xi, eta);
    const ue = element.nodeIds.flatMap((id) => displacement.get(id));
    const strain = B.map((row) => row.reduce((sum, value, k) => sum + value * ue[k], 0));
    const D = materials.get(element.materialId);
    return { r, z, stress: D.map((row) => row.reduce((sum, value, k) => sum + value * strain[k], 0)) };
  };
  const { idx, radii: R, levels } = mesh;

  const sectionPoints = (edges, alongR) => {
    const points = [];
    for (const edge of edges) {
      const [which, fixed] = LOCAL[edge.side];
      const [a, , c] = edge.nodes;
      const length = Math.hypot(c.r - a.r, c.z - a.z);
      for (const [g, w] of GAUSS5) {
        // Edge node 0 -> 2 runs with the free natural coordinate for bottom/right, against it for top/left.
        const forward = edge.side === 'bottom' || edge.side === 'right';
        const s = forward ? g : -g;
        const sample = which === 'eta' ? stressAt(edge.element, s, fixed) : stressAt(edge.element, fixed, s);
        points.push({ x: alongR ? sample.r : sample.z, weight: (w * length) / 2, ...sample });
      }
    }
    return points.sort((p, q) => p.x - q.x);
  };
  const linearize = (points, component, start, end) => {
    const t = end - start;
    let m = 0; let k = 0;
    for (const p of points) {
      const s = p.stress[COMPONENT[component]];
      m += s * p.weight;
      k += s * (p.x - start - t / 2) * p.weight;
    }
    m /= t;
    const slope = (12 * k) / (t * t * t);
    const peak = points.reduce((best, p) => (Math.abs(p.stress[COMPONENT[component]]) > Math.abs(best) ? p.stress[COMPONENT[component]] : best), 0);
    return { thickness: t, membrane: m, atStart: m - (slope * t) / 2, atEnd: m + (slope * t) / 2, peakSampled: peak };
  };

  const hubLargeEdges = []; const hubSmallEdges = [];
  const largeEnd = hubLargeEndSection(mesh);
  for (let i = 0; i < largeEnd.columns; i += 1) hubLargeEdges.push(cellEdge(mesh, i, largeEnd.row, 'bottom'));
  for (let i = 0; i < idx.iHubColumns; i += 1) hubSmallEdges.push(cellEdge(mesh, i, idx.jY - 1, 'top'));
  const ringAtHubEdges = []; const boreEdges = [];
  // Where the hub at the ring is at or outside the raised face edge (small
  // high-class flanges), the section at r = X/2 starts at the raised face top.
  const jRingStart = idx.iHub < idx.iRf ? 0 : idx.jRf;
  const zRingStart = jRingStart === 0 ? 0 : levels.zRf;
  for (let j = 0; j < idx.jTf; j += 1) {
    if (j >= jRingStart) ringAtHubEdges.push(cellEdge(mesh, idx.iHub, j, 'left'));
    boreEdges.push(cellEdge(mesh, 0, j, 'left'));
  }
  const hubLarge = { ...linearize(sectionPoints(hubLargeEdges, true), 'sigmaZ', largeEnd.start, largeEnd.end), level: largeEnd.level };
  const hubSmall = linearize(sectionPoints(hubSmallEdges, true), 'sigmaZ', R.bore, R.hubAtWeld);
  const ringAtHub = { ...linearize(sectionPoints(ringAtHubEdges, false), 'sigmaR', zRingStart, levels.zTf), sectionStartZ: zRingStart };
  const borePoints = sectionPoints(boreEdges, false);
  const boreHoop = linearize(borePoints, 'sigmaTheta', 0, levels.zTf);
  // Surface hoop stress at the two ends of the bore line, evaluated in the end elements.
  const boreFace = stressAt(mesh.cells.get(`0,0`), -1, -1).stress[COMPONENT.sigmaTheta];
  const boreBack = stressAt(mesh.cells.get(`0,${idx.jTf - 1}`), -1, 1).stress[COMPONENT.sigmaTheta];

  const uzOnLine = (edges, r) => {
    for (const edge of edges) {
      const [a, b, c] = edge.nodes;
      const lo = Math.min(a.r, c.r); const hi = Math.max(a.r, c.r);
      if (r >= lo - 1e-9 && r <= hi + 1e-9) {
        const s = (2 * (r - a.r)) / (c.r - a.r) - 1;
        const N = [(s * (s - 1)) / 2, 1 - s * s, (s * (s + 1)) / 2];
        return [a, b, c].reduce((sum, node, k) => sum + N[k] * displacement.get(node.nodeId)[1], 0);
      }
    }
    throw new Error(`No edge spans r = ${r}.`);
  };
  const backEdges = []; const faceEdges = [];
  for (let i = idx.iHub; i < idx.iOd; i += 1) backEdges.push(cellEdge(mesh, i, idx.jTf - 1, 'top'));
  for (let i = 0; i < idx.iRf; i += 1) faceEdges.push(cellEdge(mesh, i, 0, 'bottom'));
  const ringRotation = -(uzOnLine(backEdges, R.outer) - uzOnLine(backEdges, R.hubAtRing)) / (R.outer - R.hubAtRing);
  const faceRotation = -(uzOnLine(faceEdges, R.gasketOuter) - uzOnLine(faceEdges, R.gasketInner)) / (R.gasketOuter - R.gasketInner);

  const ringTwist = ringTwistRad(mesh, displacement);

  let peakVonMises = { value: 0 };
  for (const element of loadCaseResult.elementResults) {
    for (const gp of element.gaussPointResults) {
      if (gp.vonMises > peakVonMises.value) peakVonMises = { value: gp.vonMises, elementId: element.elementId, r: gp.r, z: gp.z };
    }
  }
  return {
    hubLargeEnd: { component: 'sigmaZ', ...hubLarge, boreSurface: hubLarge.atStart, outerSurface: hubLarge.atEnd },
    hubSmallEnd: { component: 'sigmaZ', ...hubSmall, boreSurface: hubSmall.atStart, outerSurface: hubSmall.atEnd },
    ringRadialAtHub: { component: 'sigmaR', ...ringAtHub, faceSurface: ringAtHub.atStart, backSurface: ringAtHub.atEnd },
    boreHoop: { component: 'sigmaTheta', ...boreHoop, atFace: boreFace, atRingBack: boreBack },
    ringRotationRad: ringRotation,
    ringRotationDeg: (ringRotation * 180) / Math.PI,
    faceRotationRad: faceRotation,
    faceRotationDeg: (faceRotation * 180) / Math.PI,
    ringTwistRad: ringTwist,
    ringTwistDeg: (ringTwist * 180) / Math.PI,
    peakGaussPointVonMises: peakVonMises,
    supportReaction: loadCaseResult.supportReactions,
    equilibrium: loadCaseResult.equilibrium,
  };
}

/** Least-squares ring twist d(ur)/dz over the ring section, radius-weighted (radians). */
function ringTwistRad(mesh, displacement) {
  const { radii: R, levels } = mesh;
  const tol = 1e-6;
  const ring = mesh.nodes.filter((node) => node.r >= R.hubAtRing - tol && node.z <= levels.zTf + tol && displacement.has(node.nodeId));
  let w = 0; let zc = 0; let ur0 = 0;
  for (const node of ring) { w += node.r; zc += node.r * node.z; ur0 += node.r * displacement.get(node.nodeId)[0]; }
  zc /= w; ur0 /= w;
  let num = 0; let den = 0;
  for (const node of ring) {
    const dz = node.z - zc;
    num += node.r * (displacement.get(node.nodeId)[0] - ur0) * dz;
    den += node.r * dz * dz;
  }
  return num / den;
}
