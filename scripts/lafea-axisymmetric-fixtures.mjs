/**
 * Structured (r, z) meshes and closed-form references for the axisymmetric
 * local-continuum checks. Test fixtures only; nothing here is production
 * numerics.
 */
import { AXISYMMETRIC_MODEL_SCHEMA } from '../src/core/local-continuum/axisymmetric-solver.js';

export const STEEL = Object.freeze({ materialId: 'STEEL', elasticModulus: 200000, poissonRatio: 0.3 });

/**
 * Rectangle r0..r1 x z0..z1 split into nr x nz cells. Q8: one element per
 * cell. T6: each cell split into two triangles along alternating diagonals.
 * Nodes are numbered along the shorter direction first to keep the profile
 * of the stiffness matrix small. Optional `radialGrading` > 1 grows cell
 * widths geometrically in r.
 */
export function rectangleMesh({ r0, r1, z0, z1, nr, nz, elementType, radialGrading = 1 }) {
  const rEdges = gradedEdges(r0, r1, nr, radialGrading);
  const zEdges = gradedEdges(z0, z1, nz, 1);
  const rs = refine(rEdges);
  const zs = refine(zEdges);
  const zFast = nz <= nr;
  const id = (i, j) => `N${i}_${j}`;
  const used = new Set();
  const elements = [];
  for (let ci = 0; ci < nr; ci += 1) {
    for (let cj = 0; cj < nz; cj += 1) {
      const i = 2 * ci; const j = 2 * cj;
      if (elementType === 'Q8') {
        const nodeIds = [id(i, j), id(i + 2, j), id(i + 2, j + 2), id(i, j + 2),
          id(i + 1, j), id(i + 2, j + 1), id(i + 1, j + 2), id(i, j + 1)];
        elements.push({ elementId: `E${ci}_${cj}`, elementType: 'Q8', nodeIds, materialId: STEEL.materialId });
        nodeIds.forEach((n) => used.add(n));
      } else {
        const flip = (ci + cj) % 2 === 1;
        const tris = flip
          ? [[id(i, j), id(i + 2, j), id(i, j + 2), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)],
            [id(i + 2, j), id(i + 2, j + 2), id(i, j + 2), id(i + 2, j + 1), id(i + 1, j + 2), id(i + 1, j + 1)]]
          : [[id(i, j), id(i + 2, j), id(i + 2, j + 2), id(i + 1, j), id(i + 2, j + 1), id(i + 1, j + 1)],
            [id(i, j), id(i + 2, j + 2), id(i, j + 2), id(i + 1, j + 1), id(i + 1, j + 2), id(i, j + 1)]];
        tris.forEach((nodeIds, k) => {
          elements.push({ elementId: `E${ci}_${cj}_${k}`, elementType: 'T6', nodeIds, materialId: STEEL.materialId });
          nodeIds.forEach((n) => used.add(n));
        });
      }
    }
  }
  const nodes = [];
  const outer = zFast ? rs.length : zs.length;
  const inner = zFast ? zs.length : rs.length;
  for (let a = 0; a < outer; a += 1) {
    for (let b = 0; b < inner; b += 1) {
      const i = zFast ? a : b; const j = zFast ? b : a;
      if (used.has(id(i, j))) nodes.push({ nodeId: id(i, j), r: rs[i], z: zs[j] });
    }
  }
  const edgesWhere = (predicate) => {
    const out = [];
    for (const element of elements) {
      const local = element.elementType === 'Q8'
        ? [[0, 4, 1], [1, 5, 2], [2, 6, 3], [3, 7, 0]]
        : [[0, 3, 1], [1, 4, 2], [2, 5, 0]];
      const byId = new Map(nodes.map((n) => [n.nodeId, n]));
      for (const edge of local) {
        const ids = edge.map((k) => element.nodeIds[k]);
        if (ids.every((n) => predicate(byId.get(n)))) out.push({ elementId: element.elementId, edgeNodeIds: ids });
      }
    }
    return out;
  };
  return { nodes, elements, rs, zs, id, edgesWhere, nr, nz };
}

function gradedEdges(a, b, n, ratio) {
  const widths = Array.from({ length: n }, (_, k) => ratio ** k);
  const total = widths.reduce((s, w) => s + w, 0);
  const edges = [a];
  widths.forEach((w) => edges.push(edges[edges.length - 1] + (b - a) * w / total));
  edges[n] = b;
  return edges;
}

function refine(edges) {
  const out = [];
  for (let k = 0; k < edges.length - 1; k += 1) out.push(edges[k], (edges[k] + edges[k + 1]) / 2);
  out.push(edges[edges.length - 1]);
  return out;
}

export function model({ modelIdentity, mesh, constraints, loadCases, material = STEEL }) {
  return {
    schema: AXISYMMETRIC_MODEL_SCHEMA,
    modelIdentity,
    materials: [material],
    nodes: mesh.nodes,
    elements: mesh.elements,
    constraints,
    loadCases,
  };
}

/** Lame thick cylinder, internal pressure p, radii a < b. */
export function lame({ a, b, p, E, nu, end }) {
  const A = p * a * a / (b * b - a * a);
  const B = p * a * a * b * b / (b * b - a * a);
  const sigmaZ = end === 'CLOSED' ? A : end === 'PLANE_STRAIN' ? 2 * nu * A : 0;
  return {
    sigmaR: (r) => A - B / (r * r),
    sigmaTheta: (r) => A + B / (r * r),
    sigmaZ: () => sigmaZ,
    ur: (r) => (r / E) * ((A + B / (r * r)) - nu * ((A - B / (r * r)) + sigmaZ)),
    epsilonZ: (sigmaZ - nu * 2 * A) / E,
  };
}

export function plateRigidity(E, nu, t) { return E * t ** 3 / (12 * (1 - nu * nu)); }

/**
 * Kirchhoff centre deflection of a simply supported solid circular plate,
 * radius a, under a ring load of total P at radius b. Derived from
 * d/dr[(1/r) d/dr(r phi)] = Q/D with Q = P/(2 pi r) outside the ring,
 * regular at r = 0, continuous slope and moment at r = b and M_r(a) = 0.
 * Limits: b -> 0 gives P a^2 (3+nu) / (16 pi (1+nu) D) (Timoshenko central
 * point load) and integrating q 2 pi b db over 0..a gives
 * (5+nu) q a^4 / (64 (1+nu) D) (uniform load); the check script asserts both.
 */
export function ssPlateRingLoadCentreDeflection({ P, a, b, nu, D }) {
  const k = P / (2 * Math.PI * D);
  const C3 = k * b * b / 4;
  const C2 = -k * (0.5 * Math.log(a) + (1 - nu) / (4 * (1 + nu))) + (1 - nu) / (1 + nu) * k * b * b / (4 * a * a);
  const C1 = C2 + P / (4 * Math.PI * D) * Math.log(b);
  const slopeIntegral = C1 * b * b / 2
    + k * ((a * a / 4 * Math.log(a) - a * a / 4) - (b * b / 4 * Math.log(b) - b * b / 4))
    + C2 * (a * a - b * b) / 2 + C3 * Math.log(a / b);
  return -slopeIntegral;
}

/** Mindlin transverse-shear addition at the centre for the same ring load (kappa = 5/6). */
export function ringLoadShearDeflection({ P, a, b, G, t }) {
  return P / (2 * Math.PI * (5 / 6) * G * t) * Math.log(a / b);
}

export function ssPlateUniformCentreDeflection({ q, a, nu, D }) { return (5 + nu) * q * a ** 4 / (64 * (1 + nu) * D); }
export function uniformLoadShearDeflection({ q, a, G, t }) { return q * a * a / (4 * (5 / 6) * G * t); }
export function ssPlateUniformCentreSurfaceStress({ q, a, nu, t }) { return 3 * (3 + nu) * q * a * a / (8 * t * t); }
