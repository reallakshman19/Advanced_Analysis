import { compareAscii } from './dof-map.js';

/**
 * Topological mechanism detection, adapted from
 * src/core/linear-fea-solver/mechanism-diagnostics.js (advanced_analysis
 * 11eca8e). Elements of any node count join their nodes into one connected
 * component; a component with no support and no grounded spring on any of
 * its nodes is a rigid-body mechanism and is refused before factorisation.
 * Partial mechanisms are left to the pivot checks in factorize.js.
 */

class UnionFind {
  constructor(keys) {
    this.parent = new Map(keys.map((key) => [key, key]));
  }

  find(key) {
    let root = key;
    while (this.parent.get(root) !== root) root = this.parent.get(root);
    let cursor = key;
    while (this.parent.get(cursor) !== root) {
      const next = this.parent.get(cursor);
      this.parent.set(cursor, root);
      cursor = next;
    }
    return root;
  }

  union(left, right) {
    const a = this.find(left);
    const b = this.find(right);
    if (a !== b) this.parent.set(a, b);
  }
}

export function connectedComponents(model) {
  const nodeIds = model.nodes.map((node) => node.id);
  const unionFind = new UnionFind(nodeIds);
  for (const element of model.elements) {
    for (let i = 1; i < element.nodes.length; i += 1) unionFind.union(element.nodes[0], element.nodes[i]);
  }
  const groups = new Map();
  for (const nodeId of nodeIds) {
    const root = unionFind.find(nodeId);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(nodeId);
  }
  return [...groups.values()]
    .map((members) => {
      const sorted = [...members].sort(compareAscii);
      return { componentId: sorted[0], nodeIds: sorted };
    })
    .sort((a, b) => compareAscii(a.componentId, b.componentId));
}

/** Components with no ground restraint. Nodes that carry no DOF are ignored. */
export function detectFloatingComponents(model, dofMap) {
  const grounded = new Set([
    ...model.supports.map((s) => s.node),
    ...model.springs.filter((s) => s.k > 0).map((s) => s.node),
  ]);
  return connectedComponents(model).filter((component) => {
    const carriesDofs = component.nodeIds.some((id) => dofMap.nodeDofs[id].length > 0);
    return carriesDofs && !component.nodeIds.some((id) => grounded.has(id));
  });
}
