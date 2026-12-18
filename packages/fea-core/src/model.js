import { fail } from './errors.js';
import { UNIT_SYSTEM, isDof } from './dofs.js';

/**
 * Linear static model accepted by fea-core (phase 1).
 *
 *   {
 *     units: 'SI',
 *     nodes:    [{ id, xyz: [x, y, z] }],                        m
 *     elements: [{ id, nodes: [..], dofs: [..], stiffness, load? }]
 *     supports: [{ node, dof, value }],                          prescribed value, 0 = fixed
 *     springs:  [{ node, dof, k }],                              grounded linear spring
 *     loads:    [{ node, dof, value }],                          N or N*m, applied to the structure
 *   }
 *
 * An element's `stiffness` is a flat row-major matrix in the element's own
 * DOF layout: node by node in the order of `nodes`, and within each node the
 * order of `dofs` (for a 3D frame this is the linear-fea-contract layout
 * I:UX..I:RZ, J:UX..J:RZ). `load` is the element's equivalent nodal load in
 * the same layout. Both are already in global axes.
 *
 * Missing physical data is an error, never a default: a support without an
 * explicit `value`, a spring without `k` or a load without `value` is refused.
 */
export function requireModel(model) {
  if (model === null || typeof model !== 'object') fail('Model must be an object.', 'MODEL_INVALID');
  if (model.units !== UNIT_SYSTEM) {
    fail(`Model units must be declared as '${UNIT_SYSTEM}'; adapters convert at the boundary.`, 'MODEL_UNITS_NOT_SI', { units: model.units ?? null });
  }
  for (const key of ['nodes', 'elements', 'supports', 'springs', 'loads']) {
    if (!Array.isArray(model[key])) fail(`model.${key} must be an array (use [] when empty).`, 'MODEL_INVALID', { key });
  }
  if (model.nodes.length === 0) fail('Model has no nodes.', 'MODEL_INVALID');

  model.nodes.forEach((node, i) => {
    requireId(node.id, `nodes[${i}].id`);
    if (!Array.isArray(node.xyz) || node.xyz.length !== 3 || !node.xyz.every(Number.isFinite)) {
      fail(`Node ${node.id} needs finite xyz [x, y, z].`, 'MODEL_NODE_COORDINATES_MISSING', { node: node.id });
    }
  });

  const elementIds = new Set();
  model.elements.forEach((element, i) => {
    requireId(element.id, `elements[${i}].id`);
    if (elementIds.has(element.id)) fail(`Element id ${element.id} is used twice.`, 'MODEL_ELEMENT_DUPLICATE', { element: element.id });
    elementIds.add(element.id);
    if (!Array.isArray(element.nodes) || element.nodes.length === 0) fail(`Element ${element.id} has no nodes.`, 'MODEL_INVALID', { element: element.id });
    if (new Set(element.nodes).size !== element.nodes.length) fail(`Element ${element.id} repeats a node.`, 'MODEL_INVALID', { element: element.id });
    if (!Array.isArray(element.dofs) || element.dofs.length === 0) fail(`Element ${element.id} declares no DOFs.`, 'MODEL_INVALID', { element: element.id });
    if (new Set(element.dofs).size !== element.dofs.length) fail(`Element ${element.id} repeats a DOF.`, 'MODEL_INVALID', { element: element.id });
    element.dofs.forEach((dof) => { if (!isDof(dof)) fail(`Element ${element.id} declares unknown DOF ${dof}.`, 'MODEL_UNKNOWN_DOF', { element: element.id, dof }); });
    const size = element.nodes.length * element.dofs.length;
    requireFiniteArray(element.stiffness, size * size, `Element ${element.id} stiffness`);
    if (element.load !== undefined && element.load !== null) requireFiniteArray(element.load, size, `Element ${element.id} load`);
  });

  const supportKeys = new Set();
  model.supports.forEach((support) => {
    requireNodeDof(support, 'Support');
    if (!Number.isFinite(support.value)) {
      fail(`Support ${support.node}:${support.dof} needs an explicit finite value (0 for fixed).`, 'MODEL_SUPPORT_VALUE_MISSING', { node: support.node, dof: support.dof });
    }
    const key = `${support.node}:${support.dof}`;
    if (supportKeys.has(key)) fail(`Support ${key} is declared twice.`, 'MODEL_SUPPORT_DUPLICATE', { node: support.node, dof: support.dof });
    supportKeys.add(key);
  });
  model.springs.forEach((spring) => {
    requireNodeDof(spring, 'Spring');
    if (!(Number.isFinite(spring.k) && spring.k >= 0)) {
      fail(`Spring ${spring.node}:${spring.dof} needs a finite stiffness k >= 0.`, 'MODEL_SPRING_STIFFNESS_MISSING', { node: spring.node, dof: spring.dof });
    }
  });
  model.loads.forEach((load) => {
    requireNodeDof(load, 'Load');
    if (!Number.isFinite(load.value)) fail(`Load ${load.node}:${load.dof} needs a finite value.`, 'MODEL_LOAD_VALUE_MISSING', { node: load.node, dof: load.dof });
  });
  return model;
}

function requireId(value, field) {
  if (typeof value !== 'string' || value.length === 0) fail(`${field} must be a non-empty string.`, 'MODEL_INVALID', { field });
}

function requireNodeDof(record, label) {
  requireId(record.node, `${label}.node`);
  if (!isDof(record.dof)) fail(`${label} at ${record.node} declares unknown DOF ${record.dof}.`, 'MODEL_UNKNOWN_DOF', { node: record.node, dof: record.dof });
}

function requireFiniteArray(value, length, label) {
  if (!Array.isArray(value) && !(ArrayBuffer.isView(value) && !(value instanceof DataView))) {
    fail(`${label} must be an array of ${length} numbers.`, 'MODEL_INVALID');
  }
  if (value.length !== length) fail(`${label} has ${value.length} entries; expected ${length}.`, 'MODEL_ELEMENT_SIZE_MISMATCH', { expected: length, actual: value.length });
  for (let i = 0; i < value.length; i += 1) {
    if (!Number.isFinite(value[i])) fail(`${label} entry ${i} is not finite.`, 'MODEL_NON_FINITE', { index: i });
  }
}
