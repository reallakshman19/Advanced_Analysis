import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { solveLinearStatic, frame3dElement, planeFrameXYElement, valueAt, DOF_SETS, BACKENDS } from '../src/index.js';
import { beamK, linear } from '../parity/pu-a1/pu-a1-r10-oracle.js';
import { fixedSupports } from './helpers.js';

/*
 * PU-A1 parity, run inside fea-core.
 *
 * 1. PR460's saved mechanism checks M1-1..M1-3 (parity/pu-a1/mechanism-m1.json),
 *    converted once from N, mm, MPa to SI here at the boundary.
 * 2. PU-A1 R10's own linear frame stiffness and solver (beamK + linear,
 *    copied verbatim into parity/pu-a1/pu-a1-r10-oracle.js) on a portal
 *    frame, against fea-core on the same frame.
 */
const m1 = JSON.parse(readFileSync(new URL('../parity/pu-a1/mechanism-m1.json', import.meta.url), 'utf8'));
const MM = 1e-3;
const MPA = 1e6;

function cantileverSI({ L, E, b, h }, variant) {
  const length = L * MM;
  const nodes = [{ id: 'ROOT', xyz: [0, 0, 0] }, { id: 'TIP', xyz: [length, 0, 0] }];
  const area = b * h * MM * MM;
  const Iz = (b * h ** 3 / 12) * MM ** 4;
  const Iy = (h * b ** 3 / 12) * MM ** 4;
  if (variant === 'plane') {
    return {
      nodes,
      element: planeFrameXYElement({ id: 'BEAM', nodeI: 'ROOT', nodeJ: 'TIP', nodes, section: { elasticModulus: E * MPA, area, secondMomentZ: Iz } }),
      rootSupports: fixedSupports('ROOT', DOF_SETS.PLANE_FRAME_XY),
      tipOutOfPlane: [],
    };
  }
  return {
    nodes,
    element: frame3dElement({
      id: 'BEAM', nodeI: 'ROOT', nodeJ: 'TIP', nodes, referenceVector: [0, 1, 0],
      section: { elasticModulus: E * MPA, shearModulus: (E * MPA) / 2.6, area, secondMomentY: Iy, secondMomentZ: Iz, polarMoment: Iy + Iz },
    }),
    rootSupports: fixedSupports('ROOT'),
    tipOutOfPlane: ['UZ', 'RX', 'RY'].map((dof) => ({ node: 'TIP', dof, value: 0 })),
  };
}

for (const row of m1.rows) {
  for (const variant of ['3d', 'plane']) {
    for (const backend of Object.values(BACKENDS)) {
      test(`${row.id} PU-A1 cantilever, prescribed tip delta and theta (${variant}, ${backend})`, () => {
        const { L, F, delta, theta } = row.inputs;
        const c = cantileverSI(row.inputs, variant);
        const r = solveLinearStatic({
          units: 'SI',
          nodes: c.nodes,
          elements: [c.element],
          supports: [
            ...c.rootSupports,
            ...c.tipOutOfPlane,
            { node: 'TIP', dof: 'UY', value: delta * MM },
            { node: 'TIP', dof: 'RZ', value: theta },
            { node: 'TIP', dof: 'UX', value: 0 },
          ],
          springs: [],
          loads: [],
        }, { backend });
        assert.equal(r.status, 'PASS');
        const tipReaction = valueAt(r.reactions, 'TIP', 'UY');
        const tipMoment = valueAt(r.reactions, 'TIP', 'RZ');
        const rootMomentNmm = Math.abs(valueAt(r.reactions, 'ROOT', 'RZ')) / MM;
        /* Against the Euler-Bernoulli reference PU-A1 itself compares to. */
        assert.ok(Math.abs(tipReaction - row.reference) <= 1e-9 * row.reference, `tip reaction ${tipReaction} vs F ${row.reference}`);
        assert.ok(Math.abs(rootMomentNmm - row.detail.referenceMoment_Nmm) <= 1e-9 * row.detail.referenceMoment_Nmm);
        assert.ok(Math.abs(tipMoment) <= 1e-9 * F * L * MM);
        /* Against PU-A1's saved app value, within PU-A1's own recorded error to F. */
        const allowed = Math.abs(row.app - row.reference) + 1e-9 * row.reference;
        assert.ok(Math.abs(tipReaction - row.app) <= allowed, `tip reaction ${tipReaction} vs PU-A1 ${row.app}`);
        const allowedMoment = Math.abs(row.detail.rootMoment_Nmm - row.detail.referenceMoment_Nmm) + 1e-9 * row.detail.referenceMoment_Nmm;
        assert.ok(Math.abs(rootMomentNmm - row.detail.rootMoment_Nmm) <= allowedMoment);
      });
    }
  }

  test(`${row.id} PU-A1 cantilever, forward: tip load F gives PU-A1's delta and theta`, () => {
    const c = cantileverSI(row.inputs, 'plane');
    const r = solveLinearStatic({
      units: 'SI', nodes: c.nodes, elements: [c.element], supports: c.rootSupports, springs: [],
      loads: [{ node: 'TIP', dof: 'UY', value: row.inputs.F }],
    });
    assert.ok(Math.abs(valueAt(r.displacements, 'TIP', 'UY') / MM - row.inputs.delta) <= 1e-12 * row.inputs.delta);
    assert.ok(Math.abs(valueAt(r.displacements, 'TIP', 'RZ') - row.inputs.theta) <= 1e-12 * row.inputs.theta);
  });
}

/* ---- PU-A1 R10 linear frame solve vs fea-core ---- */

/* Portal frame in mm: columns 1200 mm, beam 1800 mm, both bases fixed. */
const portal = {
  E: 200000,
  A: 2400,
  I: 7.2e5,
  nodes: [['A', 0, 0], ['B', 0, 1200], ['C', 1800, 1200], ['D', 1800, 0]],
  members: [['M1', 'A', 'B'], ['M2', 'B', 'C'], ['M3', 'C', 'D']],
  fixed: ['A', 'D'],
  loads: [['B', 0, 5000], ['C', 1, -12000], ['C', 2, 3.0e5]],
};

/*
 * Harness around the copied PU-A1 functions: three DOFs per node (x, y,
 * rotation), the same member rotation PU-A1 R10 uses at line 242
 * (local u = c ux + s uy, local v = -s ux + c uy), fixed DOFs removed, and
 * PU-A1's linear() for the reduced system.
 */
function solveWithPuA1Oracle() {
  const index = new Map(portal.nodes.map(([id], i) => [id, i]));
  const n = portal.nodes.length * 3;
  const K = Array.from({ length: n }, () => new Array(n).fill(0));
  for (const [, i, j] of portal.members) {
    const [, xi, yi] = portal.nodes[index.get(i)];
    const [, xj, yj] = portal.nodes[index.get(j)];
    const L = Math.hypot(xj - xi, yj - yi);
    const c = (xj - xi) / L;
    const s = (yj - yi) / L;
    const k = beamK(portal.E, portal.A, portal.I, L);
    const T = Array.from({ length: 6 }, () => new Array(6).fill(0));
    for (const off of [0, 3]) {
      T[off][off] = c; T[off][off + 1] = s;
      T[off + 1][off] = -s; T[off + 1][off + 1] = c;
      T[off + 2][off + 2] = 1;
    }
    const dofs = [...[0, 1, 2].map((d) => index.get(i) * 3 + d), ...[0, 1, 2].map((d) => index.get(j) * 3 + d)];
    for (let a = 0; a < 6; a += 1) for (let b = 0; b < 6; b += 1) {
      let v = 0;
      for (let p = 0; p < 6; p += 1) for (let q = 0; q < 6; q += 1) v += T[p][a] * k[p][q] * T[q][b];
      K[dofs[a]][dofs[b]] += v;
    }
  }
  const F = new Array(n).fill(0);
  for (const [node, d, v] of portal.loads) F[index.get(node) * 3 + d] += v;
  const fixed = new Set(portal.fixed.flatMap((id) => [0, 1, 2].map((d) => index.get(id) * 3 + d)));
  const free = [...Array(n).keys()].filter((g) => !fixed.has(g));
  const A = free.map((r) => free.map((c, j) => [j, K[r][c]]).filter(([, v]) => v !== 0));
  const x = linear(A, free.map((g) => F[g]));
  const U = new Array(n).fill(0);
  free.forEach((g, i) => { U[g] = x[i]; });
  const R = new Array(n).fill(0);
  for (const g of fixed) R[g] = K[g].reduce((sum, v, c) => sum + v * U[c], 0) - F[g];
  return { index, U, R };
}

const DOF_NAMES = ['UX', 'UY', 'RZ'];

function solveWithFeaCore(variant, backend) {
  const nodes = portal.nodes.map(([id, x, y]) => ({ id, xyz: [x * MM, y * MM, 0] }));
  const sectionSI = { elasticModulus: portal.E * MPA, area: portal.A * MM * MM, secondMomentZ: portal.I * MM ** 4 };
  const elements = portal.members.map(([id, i, j]) => {
    if (variant === 'plane') return planeFrameXYElement({ id, nodeI: i, nodeJ: j, nodes, section: sectionSI });
    const a = nodes.find((p) => p.id === i).xyz;
    const b = nodes.find((p) => p.id === j).xyz;
    return frame3dElement({
      id, nodeI: i, nodeJ: j, nodes, referenceVector: [-(b[1] - a[1]), b[0] - a[0], 0],
      section: { ...sectionSI, shearModulus: sectionSI.elasticModulus / 2.6, secondMomentY: sectionSI.secondMomentZ, polarMoment: 2 * sectionSI.secondMomentZ },
    });
  });
  const supports = variant === 'plane'
    ? portal.fixed.flatMap((id) => fixedSupports(id, DOF_SETS.PLANE_FRAME_XY))
    : [...portal.fixed.flatMap((id) => fixedSupports(id)), ...['B', 'C'].flatMap((id) => ['UZ', 'RX', 'RY'].map((dof) => ({ node: id, dof, value: 0 })))];
  /* N and N*mm to N and N*m. */
  const loads = portal.loads.map(([node, d, v]) => ({ node, dof: DOF_NAMES[d], value: d === 2 ? v * MM : v }));
  return solveLinearStatic({ units: 'SI', nodes, elements, supports, springs: [], loads }, { backend });
}

for (const variant of ['plane', '3d']) {
  for (const backend of Object.values(BACKENDS)) {
    test(`PU-A1 R10 linear frame solve and fea-core agree on a portal frame (${variant}, ${backend})`, () => {
      const oracle = solveWithPuA1Oracle();
      const r = solveWithFeaCore(variant, backend);
      assert.equal(r.status, 'PASS');
      const uScale = Math.max(...oracle.U.map(Math.abs));
      for (const [id] of portal.nodes) {
        DOF_NAMES.forEach((dof, d) => {
          const g = oracle.index.get(id) * 3 + d;
          /* mm and rad from PU-A1; fea-core reports m and rad. */
          const expected = d === 2 ? oracle.U[g] : oracle.U[g] * MM;
          const scale = d === 2 ? Math.max(Math.abs(oracle.U[g]), 1e-12) : uScale * MM;
          assert.ok(Math.abs(valueAt(r.displacements, id, dof) - expected) <= 1e-9 * scale, `u ${id}:${dof}`);
        });
      }
      for (const id of portal.fixed) {
        DOF_NAMES.forEach((dof, d) => {
          const g = oracle.index.get(id) * 3 + d;
          const expected = d === 2 ? oracle.R[g] * MM : oracle.R[g];
          assert.ok(Math.abs(valueAt(r.reactions, id, dof) - expected) <= 1e-8 * Math.max(Math.abs(expected), 1), `R ${id}:${dof}`);
        });
      }
    });
  }
}
