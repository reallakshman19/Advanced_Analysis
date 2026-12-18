import test from 'node:test';
import assert from 'node:assert/strict';
import { solveLinearStatic, frame3dElement, planeFrameXYElement, valueAt, BACKENDS, DOF_SETS } from '../src/index.js';
import { fixedSupports, trussElement, relDiff } from './helpers.js';

const E = 210e9;
const G = 81e9;
const section = { elasticModulus: E, shearModulus: G, area: 3.2e-3, secondMomentY: 4.1e-6, secondMomentZ: 9.7e-6, polarMoment: 1.3e-6 };
const L = 2.5;

function cantilever(loads, extra = {}) {
  const nodes = [{ id: 'A', xyz: [0, 0, 0] }, { id: 'B', xyz: [L / 2, 0, 0] }, { id: 'C', xyz: [L, 0, 0] }];
  return {
    units: 'SI',
    nodes,
    elements: [
      frame3dElement({ id: 'E1', nodeI: 'A', nodeJ: 'B', nodes, referenceVector: [0, 1, 0], section }),
      frame3dElement({ id: 'E2', nodeI: 'B', nodeJ: 'C', nodes, referenceVector: [0, 1, 0], section }),
    ],
    supports: fixedSupports('A'),
    springs: [],
    loads,
    ...extra,
  };
}

for (const backend of Object.values(BACKENDS)) {
  test(`3D cantilever matches closed form for every tip action (${backend})`, () => {
    const P = 1200;
    const T = 300;
    const r = solveLinearStatic(cantilever([
      { node: 'C', dof: 'UX', value: P },
      { node: 'C', dof: 'UY', value: P },
      { node: 'C', dof: 'UZ', value: -P },
      { node: 'C', dof: 'RX', value: T },
    ]), { backend });
    assert.equal(r.status, 'PASS');
    const d = (dof) => valueAt(r.displacements, 'C', dof);
    assert.ok(relDiff(d('UX'), (P * L) / (E * section.area)) < 1e-12);
    assert.ok(relDiff(d('UY'), (P * L ** 3) / (3 * E * section.secondMomentZ)) < 1e-12);
    assert.ok(relDiff(d('RZ'), (P * L ** 2) / (2 * E * section.secondMomentZ)) < 1e-12);
    assert.ok(relDiff(d('UZ'), (-P * L ** 3) / (3 * E * section.secondMomentY)) < 1e-12);
    assert.ok(relDiff(d('RY'), (P * L ** 2) / (2 * E * section.secondMomentY)) < 1e-12);
    assert.ok(relDiff(d('RX'), (T * L) / (G * section.polarMoment)) < 1e-12);
    const R = (dof) => valueAt(r.reactions, 'A', dof);
    assert.ok(relDiff(R('UY'), -P) < 1e-12);
    assert.ok(relDiff(R('RZ'), -P * L) < 1e-12);
    assert.ok(relDiff(R('RY'), -P * L) < 1e-12);
    assert.ok(relDiff(R('RX'), -T) < 1e-12);
  });
}

test('sparse and dense backends agree on displacements and reactions to 1e-12', () => {
  const loads = [{ node: 'B', dof: 'UZ', value: 500 }, { node: 'C', dof: 'RY', value: 80 }, { node: 'C', dof: 'UY', value: -700 }];
  const s = solveLinearStatic(cantilever(loads), { backend: BACKENDS.SPARSE });
  const d = solveLinearStatic(cantilever(loads), { backend: BACKENDS.DENSE });
  s.displacements.forEach((e, i) => assert.ok(Math.abs(e.value - d.displacements[i].value) <= 1e-12 * Math.max(Math.abs(d.displacements[i].value), 1e-12)));
  s.reactions.forEach((e, i) => assert.ok(Math.abs(e.value - d.reactions[i].value) <= 1e-12 * Math.max(Math.abs(d.reactions[i].value), 1e-9)));
});

test('a plane frame model gives the same in-plane answer as the 3D model with out-of-plane DOFs restrained', () => {
  const nodes = [{ id: 'A', xyz: [0, 0, 0] }, { id: 'B', xyz: [0, 3, 0] }, { id: 'C', xyz: [4, 3, 0] }, { id: 'D', xyz: [4, 0, 0] }];
  const members = [['M1', 'A', 'B'], ['M2', 'B', 'C'], ['M3', 'C', 'D']];
  const loads = [{ node: 'B', dof: 'UX', value: 10e3 }, { node: 'C', dof: 'UY', value: -25e3 }];
  const plane = solveLinearStatic({
    units: 'SI',
    nodes,
    elements: members.map(([id, i, j]) => planeFrameXYElement({ id, nodeI: i, nodeJ: j, nodes, section })),
    supports: [...fixedSupports('A', DOF_SETS.PLANE_FRAME_XY), ...fixedSupports('D', DOF_SETS.PLANE_FRAME_XY)],
    springs: [],
    loads,
  });
  const full = solveLinearStatic({
    units: 'SI',
    nodes,
    /* Reference vector Z x member axis puts local z on global Z, so in-plane bending uses Iz as in the plane element. */
    elements: members.map(([id, i, j]) => {
      const a = nodes.find((n) => n.id === i).xyz;
      const b = nodes.find((n) => n.id === j).xyz;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      return frame3dElement({ id, nodeI: i, nodeJ: j, nodes, referenceVector: [-dy, dx, 0], section });
    }),
    supports: [
      ...fixedSupports('A'),
      ...fixedSupports('D'),
      ...['B', 'C'].flatMap((n) => ['UZ', 'RX', 'RY'].map((dof) => ({ node: n, dof, value: 0 }))),
    ],
    springs: [],
    loads,
  });
  assert.equal(plane.status, 'PASS');
  assert.equal(full.status, 'PASS');
  assert.equal(plane.dofMap.dofCount, 12);
  assert.equal(full.dofMap.dofCount, 24);
  for (const e of plane.displacements) {
    assert.ok(Math.abs(e.value - valueAt(full.displacements, e.node, e.dof)) <= 1e-12 * Math.max(Math.abs(e.value), 1e-9), `${e.node}:${e.dof}`);
  }
  for (const e of plane.reactions) {
    assert.ok(Math.abs(e.value - valueAt(full.reactions, e.node, e.dof)) <= 1e-9 * Math.max(Math.abs(e.value), 1), `${e.node}:${e.dof}`);
  }
});

test('mixed DOF sets: a truss bar (3 DOFs per node) hangs off a frame node (6 DOFs)', () => {
  const nodes = [{ id: 'A', xyz: [0, 0, 0] }, { id: 'B', xyz: [L, 0, 0] }, { id: 'S', xyz: [L, 0, 2] }];
  const EA = 2e7;
  const model = {
    units: 'SI',
    nodes,
    elements: [
      frame3dElement({ id: 'BEAM', nodeI: 'A', nodeJ: 'B', nodes, referenceVector: [0, 1, 0], section }),
      trussElement({ id: 'TIE', nodeI: 'B', nodeJ: 'S', nodes, EA }),
    ],
    supports: [...fixedSupports('A'), ...fixedSupports('S', DOF_SETS.TRUSS_3D)],
    springs: [],
    loads: [{ node: 'B', dof: 'UZ', value: -4000 }],
  };
  const r = solveLinearStatic(model);
  assert.equal(r.status, 'PASS');
  assert.deepEqual(r.dofMap.nodeDofs.S, ['UX', 'UY', 'UZ']);
  assert.deepEqual(r.dofMap.nodeDofs.B, ['UX', 'UY', 'UZ', 'RX', 'RY', 'RZ']);
  /* Beam tip (stiffness 3EIy/L^3) in parallel with the tie (EA/h). */
  const kBeam = (3 * E * section.secondMomentY) / L ** 3;
  const kTie = EA / 2;
  assert.ok(relDiff(valueAt(r.displacements, 'B', 'UZ'), -4000 / (kBeam + kTie)) < 1e-12);
  assert.ok(relDiff(valueAt(r.reactions, 'S', 'UZ'), (4000 * kTie) / (kBeam + kTie)) < 1e-12);
});

test('a grounded spring is reported as a support action and closes equilibrium', () => {
  const k = 5e5;
  const r = solveLinearStatic(cantilever([{ node: 'C', dof: 'UY', value: 1000 }], { springs: [{ node: 'C', dof: 'UY', k }] }));
  assert.equal(r.status, 'PASS');
  const kBeam = (3 * E * section.secondMomentZ) / L ** 3;
  const u = valueAt(r.displacements, 'C', 'UY');
  assert.ok(relDiff(u, 1000 / (kBeam + k)) < 1e-12);
  const spring = r.reactions.find((e) => e.node === 'C' && e.dof === 'UY' && e.kind === 'SPRING');
  assert.ok(relDiff(spring.value, -k * u) < 1e-12);
});

test('a prescribed settlement is applied as a value, and its reaction is reported', () => {
  const delta = -0.004;
  const model = cantilever([], { supports: [...fixedSupports('A'), { node: 'C', dof: 'UZ', value: delta }] });
  const r = solveLinearStatic(model);
  assert.equal(r.status, 'PASS');
  assert.equal(valueAt(r.displacements, 'C', 'UZ'), delta);
  assert.ok(relDiff(valueAt(r.reactions, 'C', 'UZ'), (3 * E * section.secondMomentY * delta) / L ** 3) < 1e-12);
});

test('results do not depend on the order of nodes, elements, supports or loads', () => {
  const loads = [{ node: 'C', dof: 'UY', value: 100 }, { node: 'B', dof: 'UZ', value: -50 }];
  const a = solveLinearStatic(cantilever(loads));
  const m = cantilever([...loads].reverse());
  const b = solveLinearStatic({ ...m, nodes: [...m.nodes].reverse(), elements: [...m.elements].reverse(), supports: [...m.supports].reverse() });
  assert.deepEqual(JSON.stringify(a.displacements), JSON.stringify(b.displacements));
  assert.deepEqual(JSON.stringify(a.reactions), JSON.stringify(b.reactions));
});
