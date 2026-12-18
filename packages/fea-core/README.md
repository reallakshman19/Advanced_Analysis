# fea-core

A shared linear finite element core for the tools in this repository, built as
a separate path. It does not import LFEA, LAFEA or the 3D modeller, and they do
not import it (`scripts/check-import-boundary.mjs` enforces both directions).

**Status: phases 1 to 3 of the FEA solver plan, draft.** Phase 1 is the
linear static core. Phase 2 adds the contact, seat, ring and beam kernels and
a nonlinear static driver. Phase 3 adds a staged path driver and the first app
adapter, PU-A1's full U-bolt model; phase 3c adds a plane Q4 element and the
CL-A1 continuum adapter that runs every case of the FEA Benchmark Workbench.
The apps themselves (in 3D_Converters) are not changed; the adapters are the
path they can opt in to.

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

## Phase 3: staged path driver and the PU-A1 adapter

- **Staged path driver** (`src/nonlinear/path-driver.js`): runs any app model
  given as a problem object (unknowns, residual, active-set rules, event
  rules) through named load stages. It keeps PU-A1 R10's path rules: Newton
  on the force residual with 14 halvings, forward-difference tangent by
  column groups, an active-set loop with cycle detection, halving cutbacks to
  a minimum step, growth by 1.5, refinement to the first occurrence of an
  event, and pause after a stage with a checksummed checkpoint that is
  replayed to equilibrium before it resumes. No app units or names are in it.
- **PU-A1 adapter** (`adapters/pu-a1/`): R10's RG-01 U-bolt model in SI on
  fea-core's kernels: corotational rod beams, penalty Coulomb contacts at
  seats, nuts and guides, carrier ring modes, bracket translation and
  rotation, and the rigid or flexible member chain. `runUBolt(case, options)`
  takes a PU-A1 case in PU-A1 units and returns R10's step records and
  summary in the same units.
- **Design screens stay with the app.** PU-A1's section, flange, hardware and
  carrier screens are design checks, not FE. R10 refines steps on their first
  events, so the adapter takes them as an `options.screens` hook. Without it
  the path differs only in step sizes and the result says the screens were
  not assessed.
- **An adapter imports only `src/` and its own folder**, and `src/` never
  imports an adapter (`scripts/check-import-boundary.mjs`).

### What the PU-A1 full-model parity covers

`parity/pu-a1/full-model/r10-full-model-oracle.json` holds R10's own results
for 14 cases (1033 accepted steps), written by
`capture-r10-full-model.mjs` from draft PR460's `pu-a1-r10.html` at a pinned
blob. Eight cases are the saved PR460 history and scaling cases; six more
cover left-then-right tightening, torque, coupled ring harmonics and guide
clearance. With R10's screens passed in, fea-core takes the same steps,
stages, active sets and cutbacks as R10 in every case, and matches its
values step by step (coordinates to 1e-6 mm, forces to 1e-3 N, stresses to
1e-4 MPa). The tests also check PR460's saved history receipt and scaling
rows, pause and resume, refusal of damaged or mismatched checkpoints, and
equilibrium at every accepted step. 3D_Converters is not in this repository,
so CI reads the stored oracle and does not rerun the capture.

## Phase 3b: coupled seat compliance in the PU-A1 adapter

- **Seat kernel** (`src/kernels/seat-compliance.js`): R10's seat on a
  flexible flange strip, in SI. `condensedSeatCompliance` condenses the strip
  (cantilever of length `lever`, bending stiffness `EI`) and the
  compression-only annulus into one axial compliance.
  `progressiveSeatProfile` gives the progressive inclined seat under a force
  (displacement from first touch, moment, contact share, pressures, energy,
  tangent), and `progressiveSeatDisplacement` the force for a displacement.
- **PU-A1 adapter**: the two seat options PR460 added to R10, "Coupled axial
  compliance" and "Progressive inclined seat", from PR460 head beb1680. Each
  closed seat gets one axial unknown, and the seat law balances the leg
  force. `adapters/pu-a1/seat.js` picks the law with R10's checks and refusal
  words; when the inputs are missing, the run keeps the rigid seat and gives
  R10's warning, as R10 does. Step records carry the seat feedback in PU-A1
  units.
- **Terminal biaxial screen event** (from PR460 head 4c66f4f): with a
  progressive seat, the app's screens hook gets the seat profiles
  (`seatProfiles`, moment and contact share per leg, PU-A1 units), and a
  `sectionAudit.terminalBending` utilization above 1 is an event for step
  refinement, as in R10.

### What the seat parity covers

`parity/pu-a1/full-model/r10-seat-oracle.json` holds R10's own results,
written by `capture-r10-seat.mjs` from PR460's `pu-a1-r10.html` at blob
639d464 (head beb1680): the seat condensation for PR460's six strip and seat
stiffnesses, the progressive profile for its six substructures at four
forces, and 16 assemblies taken from PR460's seat-axial, progressive-seat
and progressive-displacement verification scripts. In 14 of them fea-core
takes the same steps, stages, active sets and cutbacks as R10 and matches
its values step by step, seat displacement, force and energy included. Two
progressive cases with small inclinations on a soft seat end in R10's state,
but their first Installation increments differ: at first touch the seat
force for about 1e-6 mm of displacement is below R10's own resolution, so
the two codes cut back a different number of times there. The tests also
check that an unassessed seat runs the reference path unchanged, the seat
law at every accepted step, pause and resume with a progressive seat, and
R10's refusals.

## Phase 3d: PU-A1 app-unit model and installed-state transfer

These let PU-A1 drop its own copies of the R10 solver (RG tab and PL coupled
path) and run on fea-core alone.

- **App-unit model** (`adapters/pu-a1/app-model.js`): `createUBoltModel(case,
  { screens })` replaces R10 `RGSolver.model(case)` for app code that drives
  its own load path, such as the PL coupled installation. Same calls and
  PU-A1 units (mm, N, N*mm, MPa): `solve(stage, prev, seed)` solves one load
  level with fea-core's active-set Newton, `commit(state, prev)` adds the
  accumulated work and energy. A stage can hold a locked draw at a
  prescribed value (`prescribedDraw`, mm), as the PL path needs.
- **Views** (`adapters/pu-a1/views.js`): fea-core's SI states in R10's field
  names and units (state, mesh, member path, seat and ring feedback), and
  back. Unit scaling only.
- **Installed-state transfer** (`adapters/pu-a1/installed-state.js`): R10
  PLReplay. The PL tab writes a receipt (schema `PL-installed-state-1`) for
  the state it tightened to; `runUBolt` replays it at fixed draw with R10's
  checks and tolerances and continues from it instead of tightening again,
  or refuses it with R10's words when the case changed. Receipts written by
  R10 are read unchanged.
- **Run progress**: `runUBolt(case, { progress })` reports each accepted step
  as R10 did. The path driver takes `acceptedBefore` so a replayed
  installation counts as step 1.

### What the installed-state parity covers

`parity/pu-a1/installed-state/r10-installed-state-oracle.json` holds R10's
own results, written by `capture-r10-installed-state.mjs` from 3D_Converters
main 7673b3e at a pinned blob: R10's PL tab tightens a rigid and a flexible
M1 member and writes the receipt, and R10's RG tab replays it (case
unchanged) or refuses it (carrier wall changed), 198 accepted steps in all.
fea-core replays and refuses the same receipts, takes the same steps,
stages, active sets and cutbacks, and matches R10's values step by step to
the full-model tolerances. Every warning fea-core writes is R10's word for
word. The tests also check the receipt and signature, R10's refusals,
copies of app states, `prescribedDraw` and the progress calls.

## Phase 3c: the FEA Benchmark Workbench on fea-core

3D_Converters PR465 (merged to main on Dec 17, 2026) added the FEA Benchmark
Workbench: a frozen catalog of 35 cases (CATALOG_VERSION 2026-12-16.4) in
seven modules, run on CL-A1's continuum solvers and PU-A1's cast-ring platen
solver. fea-core now runs all 35.

- **Plane Q4 element** (`src/elements/q4-plane.js`): CL-A1's `material`,
  `shape` and `stress` (plane stress or strain, 2x2 Gauss), exported as
  `q4Material`, `q4Shape`, `q4Stress`, `Q4_GAUSS`. Arithmetic unchanged.
- **Jacobi PCG** (`src/linear-solve/jacobi-pcg.js`, `jacobiPcg`): CL-A1's
  `solveCG` with its tolerances.
- **CL-A1 adapter** (`adapters/cl-a1`, export `fea-core/adapters/cl-a1`):
  closed annulus, split ring halves, guided normal contact (nodal or segment),
  rotational slip, combined rotation and axial slip, local strip and the
  parametric joint (hole, fillet, elastic pin). `runClA1(kind, input)` takes
  the workbench's solver ids. The meshes, contact, Newton and cap iteration
  are CL-A1's code; the element, the PCG and both friction return maps are
  fea-core's. Units stay N, mm, MPa inside the adapter because CL-A1's
  convergence references are written in those units.
- **PU-A1 platen** (`adapters/pu-a1/platen.js`, export
  `fea-core/adapters/pu-a1/platen`): the quarter-symmetry annulus that the
  workbench's six CAST cases use, arithmetic unchanged.
- **One friction law.** CL-A1's scalar and vector return maps are now calls
  to `frictionReturn`. The scalar map keeps CL-A1's strict stick test. For
  the vector map the Newton tangent at a zero cap with no trial motion is a
  named convention, `input.tangentConvention`: `'cl-a1'` (default, CL-A1
  R02's stick tangent) or `'fea-core'` (zero tangent). On the four resolved
  combined cases both give the same accepted states (displacements within
  3e-13 relative); the default stays CL-A1's until the owner decides.

### What the workbench parity covers

`parity/cl-a1/workbench-oracle.json` holds the workbench's own results,
written by `capture-workbench.mjs` from 3D_Converters main aec1e39 (every file
it reads is blob-checked): each case's input, the values the workbench shows
(through the workbench's own reducers, copied in `parity/cl-a1/workbench`)
and a summary of the whole solver result (every number by path; long arrays
as norm, sum, largest value and a SHA-256 of their bytes).

- 25 cases (annulus, platen, split, normal contact, local, joint) match bit
  for bit, field hashes included.
- The 10 slip cases run on fea-core's friction kernel and match within 1e-7
  relative (measured differences are about 1e-13 on displacements); Newton
  counts may differ by one iteration, and every accepted step stays under
  CL-A1's own acceptance limits. The three cases the workbench leaves
  unresolved (low closure, open) are unresolved in the same way.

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
| `test/path-driver.test.js` | Staged path driver on small problems: Newton, cutbacks and minimum step, event refinement, pause and resume, checkpoint refusals, input refusals |
| `test/pu-a1-full-model.test.js` | PU-A1 full U-bolt model on fea-core against R10 step by step for 14 cases, PR460's saved history receipt and scaling rows, pause and resume, checkpoint refusals, a run without screens, equilibrium per step |
| `test/pu-a1-installed-state.test.js` | PU-A1 installed-state transfer against R10 (3D_Converters 7673b3e): replay and refusal of R10's own receipts step by step, signature and receipt, refusals, app-unit model copies, `prescribedDraw`, progress |
| `test/pu-a1-seat.test.js` | Coupled and progressive seat against R10 (PR460 head beb1680): kernels, 16 assemblies, unassessed seats, seat law per step, pause and resume, refusals |
| `test/kernel-fast-paths.test.js` | Penalty contact equal bit for bit to its frictionReturn-based form on 3,200+ inputs, edges included; contact and beam refusals and messages unchanged |
| `test/q4-plane.test.js` | Q4 plane stress and strain constants, patch test on a distorted element, Jacobian and PCG refusals |
| `test/cl-a1-workbench-parity.test.js` | All 35 FEA Benchmark Workbench cases against the workbench's own results, both tangent conventions, CL-A1 return-map edges, refusals |
| `parity/lfea/capture-lfea-parity.mjs --check` | The LFEA fixture still matches a fresh run of the LFEA solver |

## Not yet here

Bundle build and byte-identical rebuild check, phase 0 golden capture,
iterative refinement, element releases, offsets and member loads, a sparse
nonsymmetric solver for large nonlinear models (both drivers use dense LU; on
PU-A1's model, n about 58, the LU is about 6% of run time). The CL-A1
adapter covers the solvers the workbench runs; CL-A1's pin contact, bearing
and joint stand inside it as CL-A1 wrote them, and the CL-A1 app itself
still runs its own copies until its owner opts in.

## Speed on PU-A1

A profile on Dec 17 2026 (31 PU-A1 parity cases, warm runs, Node 22) found
that fea-core and R10 do the same work (260k residual evaluations, 8k linear
solves, same steps) and fea-core was about 1.65 times slower per evaluation.
The time went into the penalty contact kernel, which built the general return
map's tangent and state records on every call, and into the beam kernel's
per-call input loops. From 0.4.1 the contact kernel computes the 1D return
directly and both kernels check inputs with one fast test, keeping the full
named refusals for bad input. Results are the same bit for bit
(test/kernel-fast-paths.test.js); fea-core's run time on those cases fell by
about 48%, to slightly under R10's.
