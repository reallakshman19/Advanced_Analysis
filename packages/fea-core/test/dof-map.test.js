import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDofMap, indexOf, hasDof, DOF_SETS, FeaCoreError } from '../src/index.js';

const nodes = [{ id: 'N2', xyz: [1, 0, 0] }, { id: 'N10', xyz: [2, 0, 0] }, { id: 'N1', xyz: [0, 0, 0] }];

test('six DOFs on every node gives the LFEA layout: canonical ASCII node order, UX..RZ within a node', () => {
  const map = buildDofMap({
    nodes,
    elements: [{ id: 'E1', nodes: ['N1', 'N2'], dofs: DOF_SETS.FRAME_3D }, { id: 'E2', nodes: ['N2', 'N10'], dofs: DOF_SETS.FRAME_3D }],
  });
  assert.deepEqual(map.nodeOrder, ['N1', 'N10', 'N2']);
  assert.equal(map.dofCount, 18);
  assert.equal(indexOf(map, 'N1', 'UX'), 0);
  assert.equal(indexOf(map, 'N10', 'UX'), 6);
  assert.equal(indexOf(map, 'N2', 'RZ'), 17);
});

test('each node carries the union of the DOFs its elements declare', () => {
  const map = buildDofMap({
    nodes,
    elements: [
      { id: 'BAR', nodes: ['N1', 'N2'], dofs: DOF_SETS.TRUSS_3D },
      { id: 'BEAM', nodes: ['N2', 'N10'], dofs: DOF_SETS.PLANE_FRAME_XY },
    ],
  });
  assert.deepEqual(map.nodeDofs.N1, ['UX', 'UY', 'UZ']);
  assert.deepEqual(map.nodeDofs.N2, ['UX', 'UY', 'UZ', 'RZ']);
  assert.deepEqual(map.nodeDofs.N10, ['UX', 'UY', 'RZ']);
  assert.equal(map.dofCount, 10);
  assert.equal(hasDof(map, 'N1', 'RZ'), false);
  assert.equal(hasDof(map, 'N2', 'RZ'), true);
});

test('element DOF declaration order does not change the map', () => {
  const a = buildDofMap({ nodes, elements: [{ id: 'E', nodes: ['N1', 'N2'], dofs: ['RZ', 'UY', 'UX'] }] });
  const b = buildDofMap({ nodes, elements: [{ id: 'E', nodes: ['N1', 'N2'], dofs: ['UX', 'UY', 'RZ'] }] });
  assert.deepEqual(a.entries, b.entries);
});

test('a spring adds its DOF to a node', () => {
  const map = buildDofMap({ nodes, elements: [{ id: 'E', nodes: ['N1', 'N2'], dofs: DOF_SETS.PLANE_XY }], springs: [{ node: 'N2', dof: 'UZ', k: 1 }] });
  assert.deepEqual(map.nodeDofs.N2, ['UX', 'UY', 'UZ']);
});

test('asking for a DOF a node does not carry is refused, not defaulted', () => {
  const map = buildDofMap({ nodes, elements: [{ id: 'E', nodes: ['N1', 'N2'], dofs: DOF_SETS.PLANE_XY }] });
  assert.throws(() => indexOf(map, 'N1', 'RZ'), (e) => e instanceof FeaCoreError && e.code === 'DOF_MAP_DOF_NOT_CARRIED');
  assert.throws(() => indexOf(map, 'NX', 'UX'), (e) => e.code === 'DOF_MAP_NODE_UNKNOWN');
});

test('unknown DOF names, unknown nodes and duplicate node ids are refused', () => {
  assert.throws(() => buildDofMap({ nodes, elements: [{ id: 'E', nodes: ['N1', 'N2'], dofs: ['UW'] }] }), (e) => e.code === 'DOF_MAP_UNKNOWN_DOF');
  assert.throws(() => buildDofMap({ nodes, elements: [{ id: 'E', nodes: ['N1', 'N9'], dofs: ['UX'] }] }), (e) => e.code === 'DOF_MAP_UNKNOWN_NODE');
  assert.throws(() => buildDofMap({ nodes: [...nodes, { id: 'N1', xyz: [0, 0, 0] }], elements: [] }), (e) => e.code === 'DOF_MAP_DUPLICATE_NODE');
});
