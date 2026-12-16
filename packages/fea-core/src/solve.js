import { fail } from './errors.js';
import { requireModel } from './model.js';
import { buildDofMap, compareAscii, indexOf } from './dof-map.js';
import { assembleSystem, denseFromTriplets, multiplyTriplets, sparseFromTriplets } from './assembly.js';
import { partitionSparseSystem } from './linear-solve/bc-elimination.js';
import { sparseMultiply } from './linear-solve/sparse-matrix.js';
import { detectFloatingComponents } from './mechanism.js';
import { BACKENDS, factorizeFree } from './factorize.js';
import { energyCheck, equilibriumChecks, residualCheck } from './qualification.js';
import { UNIT_SYSTEM } from './dofs.js';

export const ENGINE = Object.freeze({ id: 'fea-core', version: '0.1.0', phase: 'phase-1-linear-core' });

/**
 * Numerical policy, not physics. Values follow the LFEA B-3.3 fixture
 * solver profile in advanced_analysis (scripts/lfea-b3.3-solver-fixtures.mjs)
 * so the copied core is judged by the same limits it was qualified with.
 * Every value used is reported back in the result.
 */
export const DEFAULT_SOLVER_SETTINGS = Object.freeze({
  backend: BACKENDS.SPARSE,
  nearZeroPivotTolerance: 1e-6,
  residualLimit: 1e-9,
  equilibriumRelativeLimit: 1e-6,
  equilibriumAbsoluteForceFloor: 1e-3,
  equilibriumAbsoluteMomentFloor: 1e-3,
  energyBalanceLimit: 1e-7,
});

/**
 * Linear static solve: K u = F with supports eliminated.
 *
 * Reactions follow the linear-fea-contract convention R = K u - F at
 * supported DOFs (support action on the structure). A grounded spring's
 * support action is reported as -k u.
 */
export function solveLinearStatic(model, settings = {}) {
  requireModel(model);
  const policy = Object.freeze({ ...DEFAULT_SOLVER_SETTINGS, ...settings });
  if (!Object.values(BACKENDS).includes(policy.backend)) fail(`Backend ${policy.backend} is not supported.`, 'SOLVER_BACKEND_UNSUPPORTED');

  const dofMap = buildDofMap(model);
  const assembly = assembleSystem(model, dofMap);
  const n = dofMap.dofCount;

  const F = [...assembly.elementLoad];
  for (const load of model.loads) F[indexOf(dofMap, load.node, load.dof)] += load.value;

  const prescribed = new Map();
  for (const support of model.supports) prescribed.set(indexOf(dofMap, support.node, support.dof), support.value);

  const floating = detectFloatingComponents(model, dofMap);
  if (floating.length > 0) {
    fail(
      `Nodes ${floating[0].nodeIds.join(', ')} form a part with no support or grounded spring; it is a rigid-body mechanism.`,
      'SOLVER_MECHANISM_FLOATING_COMPONENT',
      { nodeIds: floating[0].nodeIds },
    );
  }

  const sparseK = sparseFromTriplets(n, assembly.triplets);
  const partition = partitionSparseSystem(sparseK, F, prescribed);
  const freeIndices = [...partition.freeIndices];
  const m = freeIndices.length;
  const describe = (freeIndex) => {
    const entry = dofMap.entries[freeIndices[freeIndex]];
    return { node: entry.node, dof: entry.dof };
  };

  /* With every DOF prescribed there is nothing to factorise: u is known and only reactions are computed. */
  let factorization = null;
  let Ufree = [];
  const Ffree = [...partition.rightHandSide];
  if (m > 0) {
    let denseFree;
    if (policy.backend === BACKENDS.DENSE) {
      const K = denseFromTriplets(n, assembly.triplets);
      denseFree = new Array(m * m);
      for (let r = 0; r < m; r += 1) for (let c = 0; c < m; c += 1) denseFree[r * m + c] = K[freeIndices[r] * n + freeIndices[c]];
    }
    factorization = factorizeFree({
      backend: policy.backend,
      sparseFree: partition.freeMatrix,
      denseFree,
      m,
      nearZeroPivotTolerance: policy.nearZeroPivotTolerance,
      describe,
    });
    Ufree = factorization.solve(Ffree);
  }
  const U = new Array(n).fill(0);
  freeIndices.forEach((g, i) => { U[g] = Ufree[i]; });
  for (const [g, value] of prescribed) U[g] = value;

  const KU = multiplyTriplets(n, assembly.triplets, U);
  const reactionVector = new Array(n).fill(0);
  for (const g of prescribed.keys()) reactionVector[g] = KU[g] - F[g];
  const springVector = new Array(n).fill(0);
  for (const spring of model.springs) {
    const g = indexOf(dofMap, spring.node, spring.dof);
    springVector[g] += -spring.k * U[g];
  }
  const supportVector = reactionVector.map((v, i) => v + springVector[i]);

  const residual = m > 0
    ? residualCheck({ KffU: sparseMultiply(partition.freeMatrix, Ufree), Ffree, limit: policy.residualLimit })
    : Object.freeze({ value: 0, limit: policy.residualLimit, status: 'PASS' });
  const equilibrium = equilibriumChecks({
    model,
    dofMap,
    F,
    support: supportVector,
    forceLimit: policy.equilibriumRelativeLimit,
    momentLimit: policy.equilibriumRelativeLimit,
    absoluteForceFloor: policy.equilibriumAbsoluteForceFloor,
    absoluteMomentFloor: policy.equilibriumAbsoluteMomentFloor,
  });
  const energy = energyCheck({ KU, U, F, support: reactionVector, limit: policy.energyBalanceLimit });
  const diagnostics = Object.freeze({ residual, forceEquilibrium: equilibrium.force, momentEquilibrium: equilibrium.moment, energyBalance: energy });
  const status = Object.values(diagnostics).every((d) => d.status === 'PASS') ? 'PASS' : 'FAIL';

  const displacements = dofMap.entries.map((e) => Object.freeze({ node: e.node, dof: e.dof, value: U[e.index] }));
  const reactions = [
    ...[...prescribed.keys()].map((g) => ({ node: dofMap.entries[g].node, dof: dofMap.entries[g].dof, kind: 'SUPPORT', value: reactionVector[g] })),
    ...model.springs.map((s) => ({ node: s.node, dof: s.dof, kind: 'SPRING', value: -s.k * U[indexOf(dofMap, s.node, s.dof)] })),
  ].sort((a, b) => compareAscii(`${a.node}:${a.dof}:${a.kind}`, `${b.node}:${b.dof}:${b.kind}`)).map(Object.freeze);

  return Object.freeze({
    engine: ENGINE,
    units: UNIT_SYSTEM,
    settings: policy,
    status,
    dofMap: Object.freeze({ nodeOrder: dofMap.nodeOrder, nodeDofs: dofMap.nodeDofs, dofCount: n, freeCount: m }),
    displacements: Object.freeze(displacements),
    reactions: Object.freeze(reactions),
    diagnostics,
    assembly: Object.freeze({
      tripletCount: assembly.tripletCount,
      lowerTriangleNonzeroCount: assembly.lowerTriangleNonzeroCount,
      symmetryResidual: assembly.symmetryResidual,
    }),
    factorization: factorization === null
      ? Object.freeze({ backend: policy.backend, kind: 'NONE_ALL_DOFS_PRESCRIBED' })
      : Object.freeze({
        backend: factorization.backend,
        kind: factorization.kind,
        scalingId: factorization.scaling.scalingId,
        pivotStatistics: factorization.pivotStatistics,
        conditionEstimate: factorization.conditionEstimate,
        conditionEstimateMethod: factorization.conditionEstimateMethod,
      }),
  });
}

/** Convenience lookup of one result value by node and DOF. */
export function valueAt(entries, node, dof) {
  const hit = entries.find((e) => e.node === node && e.dof === dof && (e.kind === undefined || e.kind === 'SUPPORT'));
  if (!hit) fail(`No result at ${node}:${dof}.`, 'RESULT_NOT_FOUND', { node, dof });
  return hit.value;
}
