# fea-core

A shared linear finite element core for the tools in this repository, built as
a separate path. It does not import LFEA, LAFEA or the 3D modeller, and they do
not import it (`scripts/check-import-boundary.mjs` enforces both directions).

**Status: phases 1 and 2 of the FEA solver plan, draft.** Phase 1 is the
linear static core. Phase 2 adds the contact, seat, ring and beam kernels and
a nonlinear static driver. No app uses fea-core yet; each app opts in through
an adapter in phase 3.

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

## Phase 2: kernels and nonlinear driver

- **One friction algorithm** (`src/kernels/friction-return.js`): elastic
  predictor and radial return with the friction cap fixed for each evaluation,
  plus its consistent tangent, in 1 to 3 tangential directions. This is the
  arithmetic of PU-A1's `fixedCapFriction`. CL-A1's vector return and PU-A1's
  `coulomb` are the same law; the CAESAR stick-spring/constant-force method is
  the same law solved by fixed-point iteration, so it was not carried over.
- **Kernels in `src/kernels/`**: `annularSeat` (PU-A1 `transverseSeat`),
  `ringModeStiffness` and `ringContactResponse` (PU-A1 carrier ring),
  `corotationalBeam2D` (PU-A1 `beam`). Inputs are SI quantities, and missing
  physical inputs are refused.
- **Nonlinear driver** (`solveNonlinearStatic`): Newton with line search, an
  active set for one-way supports and contacts, staged load stepping with
  cutbacks and event refinement, and PU-A1's rules for each (from
  `solveActive`, `solve` and the path stepping in `pu-a1-r10.html`). A trial
  never touches the committed state, so a rejected or failed step leaves the
  last accepted state as it was. Every accepted step reports its residuals,
  force balance and an equilibrium PASS/FAIL, energy, cumulative friction
  dissipation, and each contact's and support's state.
- **Restart**: a run can pause after a stage or a number of steps and return a
  checkpoint (committed operator states plus the load-step position, with a
  checksum and a hash of the model and settings). Resuming reproduces the
  continuous run exactly; a corrupted checkpoint, or one for a changed model
  or settings, is refused. A run that stops returns a checkpoint of its last
  accepted state.

### What the PU-A1 parity covers

- The kernels reproduce PR460's saved values behind 45 of its 59 mechanism
  checks (ring 15, seat 18, Cornell 6, steel 6), plus the 12 Coulomb and 5
  seat receipt cases and 12 friction rows. Phase 1 already covers M1 (9); the
  corotational beam kernel reproduces those app values too. The 3 section
  checks use PU-A1 app code that is not in the library, and the 2 general
  checks are bookkeeping.
- On a clamp model (beam on two frictional contacts and a one-way seat, with
  preload, push, unload, reverse, recentre, lift and press), the driver gives
  the same accepted steps, load fractions, stick/slip/open and seat states as
  a harness of PU-A1 R10's own solution logic, with displacements within
  1e-6 mm and forces within 1e-3 N, with and without event refinement.
- Running the full PU-A1 U-bolt model on fea-core is the phase 3 adapter.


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
| `test/pu-a1-kernels.test.js` | Friction, seat, ring, Cornell and steel kernels against PR460's saved values (`parity/pu-a1/kernel-saved-results.json`) in SI |
| `test/nonlinear-driver.test.js` | Driver against the PU-A1 R10 logic harness, M1 values from the corotational beam, 15 restart, rollback and reversal cases, equilibrium at every step, input refusals |
| `parity/lfea/capture-lfea-parity.mjs --check` | The LFEA fixture still matches a fresh run of the LFEA solver |

## Not yet here

Bundle build and byte-identical rebuild check, phase 0 golden capture,
PCG, iterative refinement, element releases, offsets and member loads, a
sparse nonsymmetric solver for large nonlinear models (the driver uses dense
LU), and the app adapters (phase 3).
