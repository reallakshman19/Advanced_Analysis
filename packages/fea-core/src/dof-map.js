import { fail } from './errors.js';
import { DOF_ORDER, dofRank, isDof } from './dofs.js';

/**
 * Canonical DOF map with a DOF set per node.
 *
 * Adapted from src/core/linear-fea-solver/dof-map.js (advanced_analysis
 * 11eca8e). The source lays out the frozen six-DOF order on every node; this
 * version gives each node the union of the DOFs that the elements touching
 * it declare, plus any DOFs a spring declares on it. Ordering rules are kept
 * from the source: nodes in canonical ascending ASCII order of their ids, and
 * within a node the global DOF order UX, UY, UZ, RX, RY, RZ. A node that only
 * carries six DOFs on every node therefore gets exactly the source layout.
 *
 * The map is a plain frozen record. `indexOf` is the only sanctioned way to
 * turn a node/DOF pair into an equation number.
 */

export const NODE_ORDERING_RULE = 'CANONICAL_ASCII_LEXICOGRAPHIC_ASCENDING_V1';

export function compareAscii(left, right) {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

/**
 * @param {object} args
 * @param {Array<{id:string}>} args.nodes
 * @param {Array<{id:string, nodes:string[], dofs:string[]}>} args.elements
 * @param {Array<{node:string, dof:string}>} [args.springs]
 */
export function buildDofMap({ nodes, elements, springs = [] }) {
  const nodeIds = nodes.map((node) => node.id);
  const known = new Set(nodeIds);
  if (known.size !== nodeIds.length) fail('Node ids must be unique.', 'DOF_MAP_DUPLICATE_NODE');

  const carried = new Map(nodeIds.map((id) => [id, new Set()]));
  for (const element of elements) {
    for (const dof of element.dofs) {
      if (!isDof(dof)) fail(`Element ${element.id} declares unknown DOF ${dof}.`, 'DOF_MAP_UNKNOWN_DOF', { element: element.id, dof });
    }
    for (const nodeId of element.nodes) {
      if (!known.has(nodeId)) fail(`Element ${element.id} references unknown node ${nodeId}.`, 'DOF_MAP_UNKNOWN_NODE', { element: element.id, node: nodeId });
      for (const dof of element.dofs) carried.get(nodeId).add(dof);
    }
  }
  for (const spring of springs) {
    if (!known.has(spring.node)) fail(`Spring references unknown node ${spring.node}.`, 'DOF_MAP_UNKNOWN_NODE', { node: spring.node });
    if (!isDof(spring.dof)) fail(`Spring declares unknown DOF ${spring.dof}.`, 'DOF_MAP_UNKNOWN_DOF', { node: spring.node, dof: spring.dof });
    carried.get(spring.node).add(spring.dof);
  }

  const nodeOrder = [...nodeIds].sort(compareAscii);
  const entries = [];
  const nodeDofs = {};
  for (const nodeId of nodeOrder) {
    const dofs = [...carried.get(nodeId)].sort((a, b) => dofRank(a) - dofRank(b));
    nodeDofs[nodeId] = Object.freeze(dofs);
    for (const dof of dofs) entries.push(Object.freeze({ node: nodeId, dof, index: entries.length }));
  }
  const lookup = new Map(entries.map((entry) => [`${entry.node}\u0000${entry.dof}`, entry.index]));

  return Object.freeze({
    orderingRule: NODE_ORDERING_RULE,
    dofOrder: DOF_ORDER,
    nodeOrder: Object.freeze(nodeOrder),
    nodeDofs: Object.freeze(nodeDofs),
    dofCount: entries.length,
    entries: Object.freeze(entries),
    lookup,
  });
}

/** Equation number of one node/DOF pair; refuses a DOF the node does not carry. */
export function indexOf(dofMap, nodeId, dof) {
  const index = dofMap.lookup.get(`${nodeId}\u0000${dof}`);
  if (index === undefined) {
    if (!dofMap.nodeDofs[nodeId]) fail(`DOF map has no node ${nodeId}.`, 'DOF_MAP_NODE_UNKNOWN', { node: nodeId });
    fail(
      `Node ${nodeId} carries DOFs ${dofMap.nodeDofs[nodeId].join(', ') || '(none)'}, not ${dof}.`,
      'DOF_MAP_DOF_NOT_CARRIED',
      { node: nodeId, dof },
    );
  }
  return index;
}

export function hasDof(dofMap, nodeId, dof) {
  return dofMap.lookup.has(`${nodeId}\u0000${dof}`);
}
