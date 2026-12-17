/**
 * Structured Q8 mesh, loads and solver model for one weld neck flange
 * profile on the axisymmetric local-continuum route.
 *
 * Mesh: a logical (i, j) cell grid. Radial cell edges are the union of the
 * geometric breakpoints (bore, hub at ring, fillet foot, raised face,
 * bolt-hole band, flange OD) and, where they are not too close to one of
 * those, the gasket sealing element edges. Axial cell edges break at the
 * raised face top, the ring back face, the fillet top, the hub weld end and
 * the pipe end. Cells exist where the profile has material:
 *   0 .. RF height      bore .. raised face
 *   RF height .. tf     bore .. flange OD             (ring)
 *   tf .. Y .. end      bore .. hub outer surface      (fillet, hub, then pipe)
 * Above the ring back face the hub cells keep their radial index and are
 * mapped linearly between the bore and the tapered outer surface, so the hub
 * bottom nodes coincide with the ring top nodes. Without a fillet every
 * element is straight sided with mid-side nodes at edge mid-points.
 *
 * Hub fillet (hubFilletRadius > 0): a circular arc tangent to the ring back
 * face and to the straight hub taper. Its foot on the ring back face is at
 * radius X/2 + rho (1 + dx) / dz and its top on the hub at z = tf + rho (1 + dx),
 * where (dx, dz) is the unit vector along the taper from the ring to the weld
 * end. The arc is split at the radius half way between X/2 and the foot:
 * below the split it tops the ring columns, which are stretched up to it (so
 * mesh lines meet the arc across it, not along it, where it is nearly flat at
 * the foot); above the split it bounds the hub columns, which are mapped onto
 * the zone between the ring and the fillet top by transfinite interpolation.
 * Every node on the arc lies on it, so those edges are quadratic. Cells in
 * the fillet zone (X/2 to the foot, tf to the fillet top) are sized
 * min(h, rho / wallDivisions), so the fillet is refined with the mesh even
 * when it is small next to the hub thickness.
 * hubFilletRadius = 0 gives the sharp corner of the earlier model.
 *
 * Gasket band mesh (gasketMesh = { inner, outer, divisions }, optional, for
 * the bolted joint model in flange-joint.js): the two radii are always mesh
 * lines, even when close to another break, and the band between them gets
 * `divisions` equal cells. Without it the mesh is exactly the earlier one.
 *
 * Bolt holes: the ring is a solid of revolution. With
 * holeTreatment = 'SMEARED_MODULUS_BAND' (default) the ring band between the
 * bolt-hole inner and outer edges gets its elastic modulus scaled by the
 * fraction of the bolt circle that is not hole, 1 - n d / (pi C). The
 * alternative 'SOLID_RING' ignores the holes (stiffer ring).
 *
 * Loads (all uniform tractions over exact annuli, converted to consistent
 * nodal ring forces, so an annulus edge need not coincide with a mesh line):
 *   bolt      -W / (pi (ro^2 - ri^2)) axial on the ring back face across the
 *             bolt-hole band, resultant W at the bolt circle region;
 *   gasket    +R / area axial on the sealing element annulus of the face;
 *   pressure  P radial on the bore, P axial on the face from the bore to the
 *             sealing element inside diameter, and the pipe end pulled by the
 *             end-cap force P pi B^2 / 4.
 * The gasket reaction R closes axial equilibrium, so the single UZ support
 * at the pipe end bore node only removes the rigid-body mode and its
 * reaction is round-off.
 */
import { AXISYMMETRIC_MODEL_SCHEMA } from '../local-continuum/axisymmetric-solver.js';
import { radii } from './flange-profile.js';

export const HOLE_TREATMENTS = Object.freeze(['SMEARED_MODULUS_BAND', 'SOLID_RING']);
export const LOAD_CASE_IDS = Object.freeze({
  BOLT_UP: 'BOLT_UP',
  OPERATING: 'OPERATING',
  BOLT_UP_TORQUE_LOW: 'BOLT_UP_TORQUE_LOW',
  BOLT_UP_TORQUE_HIGH: 'BOLT_UP_TORQUE_HIGH',
});

/**
 * Geometry of the hub-to-ring fillet, or null for a sharp corner. Throws when
 * the fillet does not fit between the hub and the bolt holes or within the hub
 * length.
 */
export function hubFilletGeometry(profile, radius) {
  if (!(radius > 0)) return null;
  const R = radii(profile);
  const zTf = profile.ringBackLevel; const zY = profile.hubEndLevel;
  const length = Math.hypot(R.hubAtWeld - R.hubAtRing, zY - zTf);
  const dx = (R.hubAtWeld - R.hubAtRing) / length; const dz = (zY - zTf) / length;
  const centre = { r: R.hubAtRing + (radius * (1 + dx)) / dz, z: zTf + radius };
  const footRadius = centre.r;
  const topLevel = zTf + radius * (1 + dx);
  if (!(footRadius < R.holeInner)) {
    throw new Error(`${profile.referenceId}: a ${radius} mm hub fillet reaches r = ${footRadius.toFixed(2)} mm, past the bolt-hole edge at ${R.holeInner.toFixed(2)} mm.`);
  }
  if (!(topLevel < zY)) {
    throw new Error(`${profile.referenceId}: a ${radius} mm hub fillet reaches z = ${topLevel.toFixed(2)} mm, past the hub end at ${zY} mm.`);
  }
  // Arc points by the angle at the centre, from the foot (0) to the top on the hub.
  const arcPoint = (phi) => ({ r: centre.r - radius * Math.sin(phi), z: centre.z - radius * Math.cos(phi) });
  const topAngle = Math.atan2(dz, -dx);
  const splitRadius = (R.hubAtRing + footRadius) / 2;
  const splitAngle = Math.asin((footRadius - splitRadius) / radius);
  const split = arcPoint(splitAngle);
  return {
    radius, centre, footRadius, topLevel, topRadius: arcPoint(topAngle).r,
    splitRadius, splitLevel: split.z, splitAngle, topAngle, arcPoint,
    arcLevelAt: (r) => centre.z - Math.sqrt(Math.max(0, radius * radius - (centre.r - r) ** 2)),
  };
}

const Q8_EDGES = Object.freeze({ bottom: [0, 4, 1], right: [1, 5, 2], top: [2, 6, 3], left: [3, 7, 0] });

/**
 * @param {object} profile  from flangeProfileFromPinnedRows
 * @param {object} options  { wallDivisions: elements across the hub at the ring (>= 2), holeTreatment,
 *                          hubFilletRadius: mm, 0 for a sharp hub-to-ring corner }
 */
export function buildFlangeMesh(profile, {
  wallDivisions = 4, holeTreatment = 'SMEARED_MODULUS_BAND', hubFilletRadius = 0, gasketMesh = null,
} = {}) {
  if (!HOLE_TREATMENTS.includes(holeTreatment)) throw new Error(`Unknown hole treatment ${holeTreatment}.`);
  const fillet = hubFilletGeometry(profile, hubFilletRadius);
  const R = radii(profile);
  const h = (R.hubAtRing - R.bore) / wallDivisions;
  const zRf = profile.raisedFaceHeight;
  const zTf = profile.ringBackLevel;
  const zY = profile.hubEndLevel;
  const pipeWall = R.hubAtWeld - R.bore;
  const pipeLength = 4 * Math.sqrt(((R.hubAtWeld + R.bore) / 2) * pipeWall);
  const zEnd = zY + pipeLength;

  // Radius where the hub columns end at the ring: the fillet split, or the hub itself.
  const rHubBase = fillet ? fillet.splitRadius : R.hubAtRing;
  const geometric = [R.bore, R.hubAtRing, R.raisedFace, R.holeInner, R.holeOuter, R.outer];
  if (fillet) geometric.push(fillet.splitRadius, fillet.footRadius);
  const breaks = [...geometric];
  if (gasketMesh) {
    const { inner, outer, divisions } = gasketMesh;
    if (!(inner > R.bore && outer > inner && outer <= R.raisedFace + 1e-9 && Number.isInteger(divisions) && divisions >= 1)) {
      throw new Error(`${profile.referenceId}: gasket mesh band must lie on the raised face, outside the bore, with a whole number of divisions.`);
    }
    // The band edges replace any geometric break closer than 1e-6 mm.
    for (const edge of [inner, outer]) {
      for (let k = breaks.length - 1; k >= 0; k -= 1) if (Math.abs(breaks[k] - edge) < 1e-6 && breaks[k] !== R.bore) breaks.splice(k, 1);
      breaks.push(edge);
    }
  } else {
    for (const extra of [R.gasketInner, R.gasketOuter]) {
      if (breaks.every((value) => Math.abs(value - extra) > 0.25 * h)) breaks.push(extra);
    }
  }
  breaks.sort((a, b) => a - b);
  // The hub at the ring can coincide with the raised face edge; keep one break.
  for (let k = breaks.length - 1; k > 0; k -= 1) if (breaks[k] - breaks[k - 1] < 1e-9) breaks.splice(k, 1);
  const hFillet = fillet ? Math.min(h, fillet.radius / wallDivisions) : h;
  const inFilletZone = (a, b, lo, hi) => fillet && a >= lo - 1e-9 && b <= hi + 1e-9;
  const inGasketBand = (a, b) => gasketMesh && a >= gasketMesh.inner - 1e-9 && b <= gasketMesh.outer + 1e-9;
  const gasketCell = gasketMesh ? (gasketMesh.outer - gasketMesh.inner) / gasketMesh.divisions : h;
  const rCells = subdivide(breaks, h, (a, b) => {
    if (inGasketBand(a, b)) return Math.min(gasketCell, inFilletZone(a, b, R.hubAtRing, fillet?.footRadius) ? hFillet : h);
    return inFilletZone(a, b, R.hubAtRing, fillet?.footRadius) ? hFillet : h;
  });
  const zCells = subdivide(fillet ? [0, zRf, zTf, fillet.topLevel, zY, zEnd] : [0, zRf, zTf, zY, zEnd], h,
    (a, b) => (inFilletZone(a, b, zTf, fillet?.topLevel) ? hFillet : h));
  const iOf = (value) => rCells.findIndex((r) => Math.abs(r - value) < 1e-9);
  const jOf = (value) => zCells.findIndex((z) => Math.abs(z - value) < 1e-9);
  const idx = {
    iHub: iOf(R.hubAtRing), iHubColumns: iOf(rHubBase), iFilletFoot: fillet ? iOf(fillet.footRadius) : iOf(R.hubAtRing), iRf: iOf(R.raisedFace), iHoleIn: iOf(R.holeInner), iHoleOut: iOf(R.holeOuter), iOd: iOf(R.outer),
    jRf: jOf(zRf), jTf: jOf(zTf), jFilletTop: fillet ? jOf(fillet.topLevel) : jOf(zTf), jY: jOf(zY), jEnd: zCells.length - 1,
  };

  const rFine = refine(rCells);
  const zFine = refine(zCells);
  const taperAt = (z) => R.hubAtRing + ((R.hubAtWeld - R.hubAtRing) * (z - zTf)) / (zY - zTf);
  const outerAt = (z) => (z <= zY ? taperAt(z) : R.hubAtWeld);
  // Top of the ring columns: tf, rising on a straight line from X/2 to the
  // fillet split point, then on the arc down to the foot.
  const ringTop = (r) => {
    if (!fillet || r <= R.hubAtRing + 1e-12 || r >= fillet.footRadius - 1e-12) return zTf;
    if (r <= fillet.splitRadius) return zTf + ((r - R.hubAtRing) * (fillet.splitLevel - zTf)) / (fillet.splitRadius - R.hubAtRing);
    return fillet.arcLevelAt(r);
  };
  const coordinate = (I, J) => {
    const z = zFine[J];
    const r0 = rFine[I];
    if (z <= zTf + 1e-12) {
      if (!fillet || z <= zRf + 1e-12) return { r: r0, z };
      return { r: r0, z: zRf + ((z - zRf) * (ringTop(r0) - zRf)) / (zTf - zRf) };
    }
    if (fillet && z <= fillet.topLevel + 1e-12) {
      // Coons patch: bottom = ring top, right = arc from the split to the top,
      // top = the level z = fillet top, left = the bore.
      const s = (r0 - R.bore) / (rHubBase - R.bore);
      const t = (z - zTf) / (fillet.topLevel - zTf);
      const bottom = { r: r0, z: ringTop(r0) };
      const top = { r: R.bore + s * (fillet.topRadius - R.bore), z: fillet.topLevel };
      const left = { r: R.bore, z };
      const right = fillet.arcPoint(fillet.splitAngle + t * (fillet.topAngle - fillet.splitAngle));
      const c00 = { r: R.bore, z: zTf }; const c10 = { r: fillet.splitRadius, z: fillet.splitLevel };
      const c01 = { r: R.bore, z: fillet.topLevel }; const c11 = { r: fillet.topRadius, z: fillet.topLevel };
      const blend = (key) => (1 - t) * bottom[key] + t * top[key] + (1 - s) * left[key] + s * right[key]
        - ((1 - s) * (1 - t) * c00[key] + s * (1 - t) * c10[key] + (1 - s) * t * c01[key] + s * t * c11[key]);
      return { r: blend('r'), z: blend('z') };
    }
    return { r: R.bore + ((r0 - R.bore) * (outerAt(z) - R.bore)) / (rHubBase - R.bore), z };
  };
  const columns = (j) => (j < idx.jRf ? idx.iRf : j < idx.jTf ? idx.iOd : idx.iHubColumns);

  const nodeId = (I, J) => `N${I}_${J}`;
  const used = new Set();
  const elements = [];
  const cells = new Map();
  const reduction = 1 - (profile.boltCount * profile.boltHoleDia) / (Math.PI * profile.boltCircleDia);
  for (let j = 0; j < zCells.length - 1; j += 1) {
    for (let i = 0; i < columns(j); i += 1) {
      const I = 2 * i; const J = 2 * j;
      const nodeIds = [nodeId(I, J), nodeId(I + 2, J), nodeId(I + 2, J + 2), nodeId(I, J + 2),
        nodeId(I + 1, J), nodeId(I + 2, J + 1), nodeId(I + 1, J + 2), nodeId(I, J + 1)];
      nodeIds.forEach((id) => used.add(id));
      const inHoleBand = holeTreatment === 'SMEARED_MODULUS_BAND' && j >= idx.jRf && j < idx.jTf && i >= idx.iHoleIn && i < idx.iHoleOut;
      const element = { elementId: `E${i}_${j}`, elementType: 'Q8', nodeIds, materialId: inHoleBand ? 'STEEL_HOLE_BAND' : 'STEEL', cell: [i, j] };
      elements.push(element);
      cells.set(`${i},${j}`, element);
    }
  }
  // Number nodes row by row (z outer, r inner) to keep the profile small.
  const nodes = [];
  for (let J = 0; J < zFine.length; J += 1) {
    for (let I = 0; I < rFine.length; I += 1) {
      if (used.has(nodeId(I, J))) nodes.push({ nodeId: nodeId(I, J), ...coordinate(I, J) });
    }
  }
  const nodeMap = new Map(nodes.map((n) => [n.nodeId, n]));
  return {
    profile, holeTreatment, wallDivisions, elementSize: h, hubFillet: fillet, gasketMesh,
    holeBandModulusFactor: holeTreatment === 'SMEARED_MODULUS_BAND' ? reduction : 1,
    radii: R, levels: { zRf, zTf, zY, zEnd, pipeLength },
    rCells, zCells, idx, nodes, nodeMap, elements, cells,
    nodeAt: (r, z) => nodes.find((n) => Math.abs(n.r - r) < 1e-9 && Math.abs(n.z - z) < 1e-9),
  };
}

/** Q8 edge of a cell as [corner, mid, corner] node objects. */
export function cellEdge(mesh, i, j, side) {
  const element = mesh.cells.get(`${i},${j}`);
  if (!element) return null;
  return { element, side, nodes: Q8_EDGES[side].map((k) => mesh.nodeMap.get(element.nodeIds[k])) };
}

/** Free-surface edges along one of the model boundaries. */
export function boundaryEdges(mesh, which) {
  const { idx } = mesh;
  const out = [];
  if (which === 'FACE') for (let i = 0; i < idx.iRf; i += 1) out.push(cellEdge(mesh, i, 0, 'bottom'));
  if (which === 'RING_BACK') for (let i = idx.iFilletFoot; i < idx.iOd; i += 1) out.push(cellEdge(mesh, i, idx.jTf - 1, 'top'));
  if (which === 'BORE') for (let j = 0; j < idx.jEnd; j += 1) out.push(cellEdge(mesh, 0, j, 'left'));
  if (which === 'PIPE_END') for (let i = 0; i < idx.iHubColumns; i += 1) out.push(cellEdge(mesh, i, idx.jEnd - 1, 'top'));
  return out;
}

const GAUSS4 = [
  [-0.8611363115940526, 0.3478548451374538], [-0.3399810435848563, 0.6521451548625461],
  [0.3399810435848563, 0.6521451548625461], [0.8611363115940526, 0.3478548451374538],
];

/**
 * Consistent full-circumference nodal forces of a uniform traction (tr, tz)
 * acting on the part of straight quadratic edges that lies inside
 * [from, to] of the edge's running coordinate (r for an edge at constant z,
 * z for an edge at constant r). Exact for this polynomial integrand.
 */
export function annularTractionForces(edges, { from, to, tr = 0, tz = 0 }) {
  const forces = new Map();
  for (const edge of edges) {
    const [a, , c] = edge.nodes;
    const alongR = Math.abs(a.z - c.z) < 1e-12;
    const x0 = alongR ? a.r : a.z; const x2 = alongR ? c.r : c.z;
    const lo = Math.max(Math.min(x0, x2), from); const hi = Math.min(Math.max(x0, x2), to);
    if (!(hi > lo + 1e-12)) continue;
    const sOf = (x) => (2 * (x - x0)) / (x2 - x0) - 1;
    const s1 = sOf(lo); const s2 = sOf(hi);
    const half = (s2 - s1) / 2; const mid = (s2 + s1) / 2;
    const length = Math.hypot(c.r - a.r, c.z - a.z);
    const f = [0, 0, 0];
    for (const [g, w] of GAUSS4) {
      const s = mid + half * g;
      const N = [(s * (s - 1)) / 2, 1 - s * s, (s * (s + 1)) / 2];
      const r = a.r + ((c.r - a.r) * (s + 1)) / 2;
      const weight = w * Math.abs(half) * (length / 2) * 2 * Math.PI * r;
      N.forEach((value, k) => { f[k] += value * weight; });
    }
    edge.nodes.forEach((node, k) => {
      const prior = forces.get(node.nodeId) ?? [0, 0];
      forces.set(node.nodeId, [prior[0] + f[k] * tr, prior[1] + f[k] * tz]);
    });
  }
  return forces;
}

function annulusArea(r1, r2) { return Math.PI * (r2 * r2 - r1 * r1); }

/**
 * Builds the axisymmetric solver model with the bolt-up and operating load
 * cases. `loads` comes from appendix2LoadEstimate. When `loads.torquePreload`
 * is present (from torquePreloadEstimate), two more assembly cases load the
 * flange like bolt-up with the low and high torque preload.
 *
 * Every load is a list of traction windows, { boundary, from, to, tr, tz },
 * kept on the result as loadWindows so another solver can apply the same
 * tractions itself.
 */
export function buildFlangeModel(mesh, loads, material) {
  const R = mesh.radii;
  const { zEnd } = mesh.levels;
  const P = loads.pressure;
  // The gasket reaction acts over the sealing element unless loads.gasketBand
  // ({ innerRadius, outerRadius }) narrows it, e.g. to the Appendix 2
  // effective width around the reaction diameter G for a hand-calc comparison.
  const band = loads.gasketBand ?? { innerRadius: R.gasketInner, outerRadius: R.gasketOuter };
  if (!(band.innerRadius > R.bore && band.outerRadius > band.innerRadius && band.outerRadius <= R.raisedFace + 1e-9)) {
    throw new Error(`${mesh.profile.referenceId}: gasket reaction band must lie on the raised face, outside the bore.`);
  }
  const gasketArea = annulusArea(band.innerRadius, band.outerRadius);
  const boltArea = annulusArea(R.holeInner, R.holeOuter);

  const boltUp = loads.boltLoadSeating;
  const boltOp = loads.boltLoadOperating;
  const faceInsideGasket = P * annulusArea(R.bore, band.innerRadius);
  const endCap = P * Math.PI * R.bore * R.bore;
  const gasketOp = boltOp - faceInsideGasket - endCap;
  if (!(gasketOp > 0)) throw new Error(`${mesh.profile.referenceId}: operating bolt load does not keep the gasket in compression.`);

  const bolt = (W) => ({ boundary: 'RING_BACK', from: R.holeInner, to: R.holeOuter, tr: 0, tz: -W / boltArea });
  const gasket = (Rg) => ({ boundary: 'FACE', from: band.innerRadius, to: band.outerRadius, tr: 0, tz: Rg / gasketArea });
  const loadWindows = {
    [LOAD_CASE_IDS.BOLT_UP]: [bolt(boltUp), gasket(boltUp)],
    [LOAD_CASE_IDS.OPERATING]: [
      bolt(boltOp),
      gasket(gasketOp),
      { boundary: 'BORE', from: 0, to: zEnd, tr: P, tz: 0 },
      { boundary: 'FACE', from: R.bore, to: band.innerRadius, tr: 0, tz: P },
      { boundary: 'PIPE_END', from: R.bore, to: R.hubAtWeld, tr: 0, tz: endCap / annulusArea(R.bore, R.hubAtWeld) },
    ],
  };
  const appliedResultants = {
    [LOAD_CASE_IDS.BOLT_UP]: { boltLoad: boltUp, gasketReaction: boltUp },
    [LOAD_CASE_IDS.OPERATING]: {
      boltLoad: boltOp, gasketReaction: gasketOp, faceInsideGasket, endCap,
      boreRadialTotal: P * 2 * Math.PI * R.bore * zEnd,
    },
  };
  if (loads.torquePreload) {
    for (const [id, W] of [[LOAD_CASE_IDS.BOLT_UP_TORQUE_LOW, loads.torquePreload.totalLow], [LOAD_CASE_IDS.BOLT_UP_TORQUE_HIGH, loads.torquePreload.totalHigh]]) {
      if (!(W > 0)) throw new Error(`${mesh.profile.referenceId}: torque preload ${id} is not positive.`);
      loadWindows[id] = [bolt(W), gasket(W)];
      appliedResultants[id] = { boltLoad: W, gasketReaction: W };
    }
  }

  const edgesOf = Object.fromEntries(['FACE', 'RING_BACK', 'BORE', 'PIPE_END'].map((which) => [which, boundaryEdges(mesh, which)]));
  const loadCases = Object.entries(loadWindows).map(([loadCaseId, windows]) => {
    const total = new Map();
    for (const window of windows) {
      for (const [id, [fr, fz]] of annularTractionForces(edgesOf[window.boundary], window)) {
        const prior = total.get(id) ?? [0, 0];
        total.set(id, [prior[0] + fr, prior[1] + fz]);
      }
    }
    return { loadCaseId, nodalRingForces: [...total].map(([nodeId, [fr, fz]], k) => ({ loadId: `F${k}`, nodeId, fr, fz })) };
  });
  const support = mesh.nodeAt(R.bore, zEnd);
  const materials = [
    { materialId: 'STEEL', elasticModulus: material.elasticModulus, poissonRatio: material.poissonRatio },
  ];
  if (mesh.elements.some((e) => e.materialId === 'STEEL_HOLE_BAND')) {
    materials.push({ materialId: 'STEEL_HOLE_BAND', elasticModulus: material.elasticModulus * mesh.holeBandModulusFactor, poissonRatio: material.poissonRatio });
  }
  const filletTag = mesh.hubFillet ? `/fillet${mesh.hubFillet.radius}` : '';
  return {
    model: {
      schema: AXISYMMETRIC_MODEL_SCHEMA,
      modelIdentity: `${mesh.profile.referenceId}/${mesh.holeTreatment}${filletTag}/wall${mesh.wallDivisions}`,
      materials,
      nodes: mesh.nodes.map(({ nodeId, r, z }) => ({ nodeId, r, z })),
      elements: mesh.elements.map(({ elementId, elementType, nodeIds, materialId }) => ({ elementId, elementType, nodeIds, materialId })),
      constraints: [{ nodeId: support.nodeId, dof: 'UZ', value: 0 }],
      loadCases,
    },
    appliedResultants,
    loadWindows,
    tractions: {
      boltBand: { from: R.holeInner, to: R.holeOuter, tzBoltUp: -boltUp / boltArea, tzOperating: -boltOp / boltArea },
      gasket: { from: band.innerRadius, to: band.outerRadius, tzBoltUp: boltUp / gasketArea, tzOperating: gasketOp / gasketArea },
      pressure: P,
      pipeEndTz: endCap / annulusArea(R.bore, R.hubAtWeld),
    },
    supportNodeId: support.nodeId,
  };
}

function subdivide(breaks, h, sizeOf = () => h) {
  const out = [breaks[0]];
  for (let k = 1; k < breaks.length; k += 1) {
    const a = breaks[k - 1]; const b = breaks[k];
    const n = Math.max(1, Math.round((b - a) / sizeOf(a, b)));
    for (let m = 1; m <= n; m += 1) out.push(m === n ? b : a + ((b - a) * m) / n);
  }
  return out;
}

function refine(edges) {
  const out = [];
  edges.forEach((value, k) => {
    if (k > 0) out.push((edges[k - 1] + value) / 2);
    out.push(value);
  });
  return out;
}
