# fea-core

A shared linear finite element core for the tools in this repository, built as
a separate path. It does not import LFEA, LAFEA or the 3D modeller, and they do
not import it (`scripts/check-import-boundary.mjs` enforces both directions).

**Status: phase 1 of the FEA solver plan, draft.** Linear static analysis only.

## What is here

- **3D library with 2D as a special case.** Every node lives in one global 3D
  frame and carries the DOFs its elements declare (`UX UY UZ RX RY RZ`, any
  subset). A plane frame is a 3D model whose nodes carry `UX UY RZ`; a truss
  node carries `UX UY UZ`. Mixed sets in one model are allowed.
- **SI units inside** (m, N, Pa, rad, N·m). The model must say `units: 'SI'`;
  adapters convert at the boundary (PU-A1 works in N, mm, MPa).
- **Linear core copied from `src/core/linear-fea-solver`** and
  `src/core/shared-linear-solve`: canonical DOF numbering, deterministic
  triplet assembly with a symmetry gate, prescribed values by partition,
  diagonal scaling, sparse and dense Cholesky/LDLT with pivot refusals that
  name the node and DOF, reactions `R = K u − F`, and residual, equilibrium
  and energy checks. Where each file came from, and how much it was changed,
  is in `SOURCE_MANIFEST.json`; `scripts/check-source-manifest.mjs` confirms
  the recorded source blobs and that files marked `COPIED` still match.
- **3D frame element** whose stiffness and transformation arithmetic is
  copied from `src/core/linear-fea-frame-element`, plus a plane-frame helper.

Missing physical input is an error, never a default: a support needs a value,
a spring needs `k`, a load needs a value.

## Use

```js
import { solveLinearStatic, frame3dElement } from './src/index.js';

const nodes = [{ id: 'A', xyz: [0, 0, 0] }, { id: 'B', xyz: [2, 0, 0] }];
const section = { elasticModulus: 210e9, shearModulus: 81e9, area: 3e-3,
  secondMomentY: 4e-6, secondMomentZ: 9e-6, polarMoment: 1.3e-6 };
const result = solveLinearStatic({
  units: 'SI',
  nodes,
  elements: [frame3dElement({ id: 'E1', nodeI: 'A', nodeJ: 'B', nodes, referenceVector: [0, 1, 0], section })],
  supports: ['UX', 'UY', 'UZ', 'RX', 'RY', 'RZ'].map((dof) => ({ node: 'A', dof, value: 0 })),
  springs: [],
  loads: [{ node: 'B', dof: 'UY', value: 1000 }],
});
```

## Checks

Run from this folder (no install step; there are no dependencies):

```
npm run check
```

| Check | What it shows |
| --- | --- |
| `test/dof-map.test.js` | Per-node DOF sets, canonical ordering, refusals |
| `test/solve.test.js` | 3D cantilever closed forms, sparse = dense, plane = restrained 3D, mixed truss/frame, springs, settlements, order independence |
| `test/errors.test.js` | Non-SI, missing values, floating parts, partial mechanisms, indefinite and asymmetric stiffness |
| `test/lfea-parity.test.js` | Same answers as the LFEA solver on its B-3.3 cantilever fixtures (1e-8, LFEA's own tolerance), using both LFEA's element matrices and fea-core's kernel |
| `test/pu-a1-parity.test.js` | PU-A1 mechanism checks M1-1..M1-3 from draft PR460 in SI, and PU-A1 R10's own `beamK` + `linear` on a portal frame |
| `parity/lfea/capture-lfea-parity.mjs --check` | The LFEA fixture still matches a fresh run of the LFEA solver |

## Not in phase 1

Bundle build and byte-identical rebuild check, phase 0 golden capture,
PCG, iterative refinement, element releases, offsets and member loads, and
the PU-A1 contact, preload, ring and pressure kernels (phase 2).
