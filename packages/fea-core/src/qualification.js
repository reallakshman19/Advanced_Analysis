import { TRANSLATION_DOFS, ROTATION_DOFS } from './dofs.js';
import { hasDof, indexOf } from './dof-map.js';

/**
 * Post-solve checks, adapted from src/core/linear-fea-solver/qualification.js
 * (advanced_analysis 11eca8e): normalised algebraic residual, global force
 * and moment equilibrium (applied + support actions, moments about the first
 * canonical node) and energy balance. Only the DOFs a node carries enter its
 * sums, so plane models and shells are checked the same way as 3D frames.
 *
 * Each check returns { value, limit, status } with status PASS or FAIL.
 */

function norm2(v) {
  let s = 0;
  for (const x of v) s += x * x;
  return Math.sqrt(s);
}

function gate(value, limit) {
  return Object.freeze({ value, limit, status: value <= limit ? 'PASS' : 'FAIL' });
}

export function residualCheck({ KffU, Ffree, limit }) {
  const residual = KffU.map((v, i) => v - Ffree[i]);
  return gate(norm2(residual) / Math.max(norm2(Ffree), Number.MIN_VALUE), limit);
}

function componentsAt(vector, dofMap, nodeId, dofs) {
  return dofs.map((dof) => (hasDof(dofMap, nodeId, dof) ? vector[indexOf(dofMap, nodeId, dof)] : 0));
}

/**
 * @param {object} args
 * @param {number[]} args.F Applied plus element-equivalent loads, full size.
 * @param {number[]} args.support Support actions on the structure (reactions and spring actions), full size.
 */
export function equilibriumChecks({ model, dofMap, F, support, forceLimit, momentLimit, absoluteForceFloor, absoluteMomentFloor }) {
  const nodesById = new Map(model.nodes.map((n) => [n.id, n]));
  const origin = nodesById.get(dofMap.nodeOrder[0]).xyz;
  const sumF = [0, 0, 0];
  const sumM = [0, 0, 0];
  let forceReference = 0;
  let momentReference = 0;
  for (const nodeId of dofMap.nodeOrder) {
    const r = nodesById.get(nodeId).xyz.map((x, i) => x - origin[i]);
    const appliedF = componentsAt(F, dofMap, nodeId, TRANSLATION_DOFS);
    const supportF = componentsAt(support, dofMap, nodeId, TRANSLATION_DOFS);
    const appliedM = componentsAt(F, dofMap, nodeId, ROTATION_DOFS);
    const supportM = componentsAt(support, dofMap, nodeId, ROTATION_DOFS);
    const f = appliedF.map((v, i) => v + supportF[i]);
    const m = appliedM.map((v, i) => v + supportM[i]);
    for (let i = 0; i < 3; i += 1) sumF[i] += f[i];
    sumM[0] += r[1] * f[2] - r[2] * f[1] + m[0];
    sumM[1] += r[2] * f[0] - r[0] * f[2] + m[1];
    sumM[2] += r[0] * f[1] - r[1] * f[0] + m[2];
    const lever = Math.hypot(...r);
    forceReference += Math.hypot(...appliedF) + Math.hypot(...supportF);
    momentReference += (Math.hypot(...appliedF) + Math.hypot(...supportF)) * lever + Math.hypot(...appliedM) + Math.hypot(...supportM);
  }
  const forceImbalance = Math.hypot(...sumF);
  const momentImbalance = Math.hypot(...sumM);
  return {
    force: Object.freeze({ ...gate(forceImbalance / Math.max(forceReference, absoluteForceFloor), forceLimit), imbalance: forceImbalance }),
    moment: Object.freeze({ ...gate(momentImbalance / Math.max(momentReference, absoluteMomentFloor), momentLimit), imbalance: momentImbalance }),
  };
}

/** Strain energy u'Ku against external work u'(F + support), relative. */
export function energyCheck({ KU, U, F, support, limit }) {
  let internal = 0;
  let external = 0;
  for (let i = 0; i < U.length; i += 1) {
    internal += U[i] * KU[i];
    external += U[i] * (F[i] + support[i]);
  }
  const scale = Math.max(Math.abs(internal), Math.abs(external), Number.MIN_VALUE);
  return Object.freeze({ ...gate(Math.abs(internal - external) / scale, limit), strainEnergy: 0.5 * internal });
}
