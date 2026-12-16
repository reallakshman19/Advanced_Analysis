import { planeFrameXYElement } from '../src/index.js';

/*
 * Small SI fixtures for the phase 2 driver.
 *
 * clampModel: a plane frame A-B-C-D on two frictional penalty contacts (A, C)
 * and a one-way seat at D. B carries a vertical preload placed off centre, so
 * C slips before A while B is pushed sideways. Stages: preload, push,
 * unload, reverse, recenter (friction hysteresis), lift (D opens), press
 * (D closes). Total friction capacity is 0.6 * 2000 N = 1200 N.
 * Contact data follow PU-A1's history fixture: kn = kt = 1000 N/mm, mu = 0.6.
 */
export function clampModel({ mu = 0.6, pushEnd = 1000, increments = 8, beam = 'linear' } = {}) {
  const nodes = [
    { id: 'A', xyz: [0, 0, 0] },
    { id: 'B', xyz: [0.3, 0, 0] },
    { id: 'C', xyz: [1, 0, 0] },
    { id: 'D', xyz: [1.4, 0, 0] },
  ];
  const section = { elasticModulus: 200e9, area: 1e-3, secondMomentZ: 2e-6 };
  const pairs = [['AB', 'A', 'B'], ['BC', 'B', 'C'], ['CD', 'C', 'D']];
  const elements = beam === 'linear' ? pairs.map(([id, i, j]) => planeFrameXYElement({ id, nodeI: i, nodeJ: j, nodes, section })) : [];
  const nonlinearElements = beam === 'corotational'
    ? pairs.map(([id, i, j]) => ({ id, type: 'corotational-beam-2d', nodes: [i, j], E: section.elasticModulus, A: section.area, I: section.secondMomentZ, depth: 0.05 }))
    : [];
  const contact = (id, node) => ({ id, node, normalDof: 'UY', normalSign: 1, initialGap: 0, tangentDofs: ['UX'], normalStiffness: 1e6, tangentialStiffness: 1e6, mu });
  return {
    units: 'SI',
    nodes,
    elements,
    nonlinearElements,
    supports: [],
    springs: [],
    loads: [],
    contacts: [contact('CA', 'A'), contact('CC', 'C')],
    unilateralSupports: [{ id: 'SEAT-D', node: 'D', dof: 'UY', direction: 1, position: 0, initiallyClosed: true }],
    stages: [
      { name: 'preload', increments: 4, loads: [{ node: 'B', dof: 'UY', value: -2000 }] },
      { name: 'push', increments, loads: [{ node: 'B', dof: 'UX', value: pushEnd }] },
      { name: 'unload', increments, loads: [{ node: 'B', dof: 'UX', value: 0 }] },
      { name: 'reverse', increments, loads: [{ node: 'B', dof: 'UX', value: -pushEnd }] },
      { name: 'recenter', increments, loads: [{ node: 'B', dof: 'UX', value: 0 }] },
      { name: 'lift', increments: 4, loads: [{ node: 'D', dof: 'UY', value: 400 }] },
      { name: 'press', increments: 4, loads: [{ node: 'D', dof: 'UY', value: -300 }] },
    ],
  };
}
