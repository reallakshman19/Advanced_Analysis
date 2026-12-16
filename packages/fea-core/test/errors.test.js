import test from 'node:test';
import assert from 'node:assert/strict';
import { solveLinearStatic, frame3dElement, BACKENDS, FeaCoreError } from '../src/index.js';
import { fixedSupports } from './helpers.js';

const section = { elasticModulus: 2e11, shearModulus: 8e10, area: 1e-3, secondMomentY: 1e-6, secondMomentZ: 1e-6, polarMoment: 2e-6 };
const nodes = [{ id: 'A', xyz: [0, 0, 0] }, { id: 'B', xyz: [1, 0, 0] }];
const beam = () => frame3dElement({ id: 'E', nodeI: 'A', nodeJ: 'B', nodes, referenceVector: [0, 1, 0], section });
const base = (over = {}) => ({ units: 'SI', nodes, elements: [beam()], supports: fixedSupports('A'), springs: [], loads: [], ...over });
const code = (c) => (e) => e instanceof FeaCoreError && e.code === c;

test('a model not declared in SI is refused', () => {
  assert.throws(() => solveLinearStatic(base({ units: 'N-mm' })), code('MODEL_UNITS_NOT_SI'));
});

test('missing physical values are refused, never defaulted', () => {
  assert.throws(() => solveLinearStatic(base({ supports: [{ node: 'A', dof: 'UX' }] })), code('MODEL_SUPPORT_VALUE_MISSING'));
  assert.throws(() => solveLinearStatic(base({ springs: [{ node: 'B', dof: 'UX' }] })), code('MODEL_SPRING_STIFFNESS_MISSING'));
  assert.throws(() => solveLinearStatic(base({ loads: [{ node: 'B', dof: 'UX' }] })), code('MODEL_LOAD_VALUE_MISSING'));
});

test('a part with no support is refused as a floating mechanism before factorisation', () => {
  assert.throws(() => solveLinearStatic(base({ supports: [] })), code('SOLVER_MECHANISM_FLOATING_COMPONENT'));
});

for (const backend of Object.values(BACKENDS)) {
  test(`a partial mechanism is refused at its pivot, naming the node and DOF (${backend})`, () => {
    /* Pinned root without torsion restraint: RX is free everywhere. */
    const supports = ['UX', 'UY', 'UZ', 'RY', 'RZ'].map((dof) => ({ node: 'A', dof, value: 0 }));
    assert.throws(
      () => solveLinearStatic(base({ supports }), { backend }),
      (e) => e instanceof FeaCoreError && e.code === 'SOLVER_NEAR_ZERO_PIVOT' && e.evidence && e.evidence.dof === 'RX',
    );
  });
}

test('an indefinite stiffness is refused, not regularised', () => {
  const negative = { id: 'NEG', nodes: ['B'], dofs: ['UX'], stiffness: [-1e12] };
  assert.throws(() => solveLinearStatic(base({ elements: [beam(), negative] })), code('SOLVER_SYSTEM_INDEFINITE'));
});

test('an asymmetric element is refused at assembly', () => {
  const asym = { id: 'ASYM', nodes: ['A', 'B'], dofs: ['UX'], stiffness: [1, -1, -2, 1] };
  assert.throws(() => solveLinearStatic(base({ elements: [beam(), asym] })), code('ASSEMBLY_ASYMMETRIC'));
});

test('loads and supports on a DOF the node does not carry are refused', () => {
  const bar = { id: 'BAR', nodes: ['A', 'B'], dofs: ['UX'], stiffness: [1, -1, -1, 1] };
  assert.throws(
    () => solveLinearStatic({ units: 'SI', nodes, elements: [bar], supports: [{ node: 'A', dof: 'UX', value: 0 }], springs: [], loads: [{ node: 'B', dof: 'UY', value: 1 }] }),
    (e) => e instanceof FeaCoreError && (e.code === 'DOF_MAP_DOF_NOT_CARRIED' || e.code === 'MODEL_UNKNOWN_DOF'),
  );
});
