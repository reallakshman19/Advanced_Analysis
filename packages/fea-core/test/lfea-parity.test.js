import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { solveLinearStatic, frame3dElement, valueAt, BACKENDS } from '../src/index.js';

/*
 * LFEA parity. The fixture was captured from advanced_analysis's own LFEA
 * solver (parity/lfea/capture-lfea-parity.mjs, regenerated and diffed in CI).
 * The 1e-8 relative tolerance is the one LFEA's B-3.3/B-3.5 checks use for
 * displacements and reactions.
 */
const fixture = JSON.parse(readFileSync(new URL('../parity/lfea/lfea-b3.3-cantilever.json', import.meta.url), 'utf8'));
const TOLERANCE = 1e-8;

function close(actual, expected, label, floor) {
  const scale = Math.max(Math.abs(expected), floor);
  assert.ok(Math.abs(actual - expected) <= TOLERANCE * scale, `${label}: fea-core ${actual} vs LFEA ${expected}`);
}

function elementsFromLfeaStiffness() {
  return fixture.elements.map((e) => ({ id: e.id, nodes: e.nodes, dofs: e.dofs, stiffness: e.stiffness }));
}

function elementsFromFeaCoreKernel(nodes) {
  const { referenceVector, ...section } = fixture.section;
  return fixture.elements.map((e) => frame3dElement({ id: e.id, nodeI: e.nodes[0], nodeJ: e.nodes[1], nodes, referenceVector, section }));
}

for (const testCase of fixture.cases) {
  for (const [source, buildElements] of [['LFEA element stiffness', elementsFromLfeaStiffness], ['fea-core frame kernel', elementsFromFeaCoreKernel]]) {
    for (const backend of Object.values(BACKENDS)) {
      test(`${testCase.caseId} with ${source} matches LFEA (${backend})`, () => {
        const model = { units: 'SI', nodes: testCase.nodes, elements: buildElements(testCase.nodes), supports: testCase.supports, springs: [], loads: testCase.loads };
        const r = solveLinearStatic(model, { backend });
        const lfea = backend === BACKENDS.DENSE ? testCase.lfea.dense : testCase.lfea.sparse;
        assert.equal(lfea.status, 'QUALIFIED');
        assert.equal(r.status, 'PASS');
        assert.equal(r.displacements.length, lfea.displacement.length);
        const uFloor = Math.max(...lfea.displacement.map((e) => Math.abs(e.value))) * 1e-12;
        const rFloor = Math.max(...lfea.reactions.map((e) => Math.abs(e.value))) * 1e-12;
        for (const e of lfea.displacement) close(valueAt(r.displacements, e.node, e.dof), e.value, `u ${e.node}:${e.dof}`, uFloor);
        for (const e of lfea.reactions) close(valueAt(r.reactions, e.node, e.dof), e.value, `R ${e.node}:${e.dof}`, rFloor);
      });
    }
  }
}

test('fea-core frame kernel reproduces the LFEA global element stiffness', () => {
  const nodes = fixture.cases[0].nodes;
  elementsFromFeaCoreKernel(nodes).forEach((element, i) => {
    const expected = fixture.elements[i].stiffness;
    const scale = Math.max(...expected.map(Math.abs));
    element.stiffness.forEach((v, j) => assert.ok(Math.abs(v - expected[j]) <= 1e-12 * scale, `${element.id}[${j}]`));
  });
});
