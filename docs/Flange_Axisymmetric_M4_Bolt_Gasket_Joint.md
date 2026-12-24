# Flange FEA milestone 4: bolt bar, nonlinear gasket, face separation

Status: evidence tooling on placeholder gasket and bolt data. Not a code check.
Code: `src/core/flange-axisymmetric/flange-joint.js`. Check: `npm run check:flange-joint`
(`scripts/flange-joint-check.mjs`, about 95 s; `--quick` skips the mesh gate, about 60 s).

## What the model adds

The milestone 2 and 3 model is load controlled: the bolt load and the gasket reaction are
given, uniform, and the operating bolt load is whatever Appendix 2 says (Wo). The joint model
lets the bolt and gasket find their own loads.

- **Half joint.** Two identical flanges on one gasket are symmetric about the gasket mid-plane,
  so one flange is modelled and the mid-plane is held.
- **Bolt bar.** One bar from the ring back face to the mid-plane, stiffness n Ab Eb / (L / 2).
  It loads the ring back face over the bolt-hole band with the same uniform traction as before
  and stretches with the matching weighted mean movement of that band.
  L = grip (2 tf + compressed gasket) + 1.0 x nominal diameter for the nuts (placeholder).
- **Gasket.** One nonlinear spring per face node on the sealing element, over the node's
  consistent share of the band area. Compression = twice the face node's movement towards the
  gasket. Loading curve, then an unloading line from the largest compression reached, whose
  slope rises with the largest stress reached; reloading goes back up the line and rejoins the
  loading curve. A node whose stress reaches zero opens.
- **Pressure penetration.** Open nodes connected to the bore through open nodes carry the
  pressure.
- **Load sequence.** Bolt-up: the bolt force is raised to the preload in four increments, force
  controlled, as when tightening; then the bolt length is locked. Operating: pressure is raised
  in five increments with the bolt as a spring; external force and moment, when given, are
  ramped with it as the equivalent axial force Fa + 4 |Me| / G at the pipe end.
- **Gasket models.** NONLINEAR (above), NONLINEAR_ELASTIC (unloads down the loading curve, for
  the CalculiX contact cross-check), LINEAR (one modulus, bonded, the linear gasket of the
  plan).

The solver formulation is unchanged. The flange stays linear elastic and is solved by the
milestone 1 solver: its flexibility at the gasket nodes and the bolt band comes from unit
loads, the small gasket and bolt problem is solved on that flexibility by Newton iteration, and
the final state is solved once more as an ordinary load case for stresses and rotations. The
only change to an earlier file is an optional `gasketMesh` argument to `buildFlangeMesh`, which
puts mesh lines at the sealing element edges and divides the band evenly; without it the mesh is
exactly as before (gate 7).

## Placeholders (owner to replace)

| Input | Placeholder | What would replace it |
|---|---|---|
| Gasket loading curve | 0 to 180 MPa over 0 to 1.4 mm compression, shaped like published spiral wound curves | Supplier or EN 13555 loading data for the gasket in use |
| Unloading slope | 300 + 6 x (largest stress) MPa per mm | EN 13555 unloading modulus EG at each stress |
| Bolt length | grip + 1.0 d | Stud length and nut type |
| Bolt stiffness area | root area (as in Appendix 2) | Tensile stress area or shank area if preferred |
| Preload | Appendix 2 bolt-up load W | Torque or tension target from the bolting procedure |

## Checks (`npm run check:flange-joint`, all PASS on this branch)

1. Gasket law: loading points, unloading continuity, opening, reloading.
2. Rigid flanges (modulus x 1e4) against the joint diagram, kb / (kb + kg) x P pi (gasket ID / 2)^2:
   linear gasket 0.00%, nonlinear 0.03%; bolt-up gasket stress uniform.
3. The full-model solve reproduces the interface solve: displacements within 1e-15 mm, support
   reaction about 2e-6 N.
4. Zero pressure leaves the bolt-up state unchanged.
5. Separation at 6.5 MPa: open nodes contiguous from the inner edge and carrying the pressure;
   5 and 20 pressure increments agree.
6. Mesh: 8 to 16 gasket cells moves the bolt load change by 3 N; 4 to 8 elements across the hub
   moves it by 63 N and the ring twist by 0.5%.
7. The default flange mesh is unchanged.
8. External loads alone, rigid flanges, against the joint diagram kb / (kb + kg) x (Fa + 4 Me / G):
   linear gasket 0.00%, nonlinear 0.02%.
9. Superposition with a linear gasket: pressure with external loads equals pressure alone plus
   external loads alone (bolt load change exact, twist within 1e-14).

Earlier checks rerun on this branch, all PASS: flange reference, Appendix 2 hand calc, equations,
published benchmark, UI, axisymmetric solver (26/26), imports, `git diff --check`.
Not run: lint (project packages not installed).

## CalculiX contact cross-check (`npm run check:flange-joint-calculix`, all PASS)

The same flange mesh is written as a CalculiX 2.21 deck: CAX8 elements, the gasket as
node-to-surface contact of the flange face on a fixed stiff block at the gasket mid-plane with a
tabular pressure-overclosure law p(h) = sigma(2 h) (the placeholder loading curve, so the joint is
run with its NONLINEAR_ELASTIC gasket: CalculiX contact has no unloading branch), and the bolt as
one sleeve element of stiffness n Ab Eb / (L / 2) tied by *EQUATION to the same weighted mean
movement of the bolt-hole band. Step 1 pulls the sleeve with the preload; step 2 holds the
sleeve end where step 1 left it and applies the pressure. Neither code has pressure penetration
in this comparison, because CalculiX has none. Ring twist and stresses come from the CalculiX
displacements through the same post-processing.

| P (MPa) | | Joint | CalculiX | Difference |
|---|---|---|---|---|
| 2.7 (design) | operating bolt force (N) | 1,636,884 | 1,636,877 | 0.00% |
| | bolt load change (N) | 187,555 | 187,548 | 0.00% |
| | ring twist, bolt-up / operating (deg) | 0.1047 / 0.1344 | 0.1046 / 0.1343 | 0.01% |
| | hub large end, outer surface (MPa) | 90.8 | 90.8 | |
| 2.7 with external Fa + 4Me/G 197,172 N | operating bolt force (N) | 1,746,682 | 1,746,595 | 0.00% |
| | bolt load change (N) | 297,353 | 297,266 | 0.03% |
| | ring twist, operating (deg) | 0.1440 | 0.1440 | 0.02% |
| 20 (only to open the gasket) | bolt load change (N) | 2,143,101 | 2,143,600 | 0.02% |
| | gasket force (N) | 52,796 | 53,297 | 0.03% of preload |
| | ring twist, operating (deg) | 0.3794 | 0.3794 | 0.00% |
| | open gasket nodes | 5 of 17 | 5 of 17 | |

CalculiX's own equilibrium (gasket force = bolt force less the pressure end load) closes within
2 N. The cross-check confirms the condensed interface solve, the bolt coupling and the contact
opening; it does not cover the gasket hysteresis or pressure penetration, which CalculiX contact
does not model. The two codes share the mesh, so this is not a mesh study (check 6 is).

## NPS 18 Class 300, owner's workbook case (P 2.7 MPa, 120 deg C)

Pinned metric geometry, bore 434.94 mm, E 202,706 MPa, preload = Appendix 2 bolt-up load W
(1,449 kN), Wo 745 kN. J here is the ring twist over 0.3 deg (KR 0.3), the same measure as the
FEA J of milestone 3 without external loads.

| Model | Bolt-up F (kN) | Operating F (kN) | Change | Twist bolt-up (deg) | Twist op (deg) | J bolt-up | J op |
|---|---|---|---|---|---|---|---|
| Linear, Appendix 2 loads (W, Wo), gasket on G +/- b/2 | 1,449 | 745 | -48.6% | 0.0999 | 0.0696 | 0.333 | 0.232 |
| Linear, joint's bolt loads, uniform gasket | 1,449 | 1,408 | -2.8% | 0.1053 | 0.1183 | 0.351 | 0.394 |
| Joint, linear bonded gasket (42.5 MPa/mm secant) | 1,449 | 1,746 | +20.5% | 0.1052 | 0.1426 | 0.351 | 0.475 |
| Joint, nonlinear gasket | 1,449 | 1,408 | -2.8% | 0.1047 | 0.1172 | 0.349 | 0.391 |
| Joint, nonlinear gasket, external Fa + 4Me/G (197 kN) | 1,449 | 1,432 | -1.2% | 0.1047 | 0.1205 | 0.349 | 0.402 |

What this shows, on placeholder gasket data:

- **Bolt load change.** With the nonlinear gasket the bolt load falls 2.8% under pressure: the
  gasket unloads on its stiff unloading line, so the joint pivots on the gasket and the bolt end
  of the ring moves towards the gasket. A linear gasket at the loading secant is far softer than
  that, so the pressure load goes into the bolts instead (+20.5%).
- **Rotation.** On this flange the linear gasket overstates the operating ring twist by about
  22% (0.143 against 0.117 deg); it does not understate it. With the bolt load right, the
  gasket's own load distribution moves the twist by under 1% (rows 2 and 4).
- **J.** The joint's operating J (0.39) is higher than the milestone 3 FEA J at Appendix 2 loads
  (0.23) because Appendix 2 takes the operating moment from Wo, the minimum bolt load, while the
  real joint keeps nearly all of its preload. Both pass. Which bolt load the rigidity check
  should use is the owner's decision (open item 3).
- **Separation.** At the design pressure no part of the gasket opens. With this curve the inner
  edge starts to open near 5.4 MPa (2.0 x P), about half the band is open at 6.5 MPa and the
  whole band opens near 7 MPa, after which only the bolts hold the pressure.
- **Gasket compression** 0.87 mm at bolt-up, well short of the 1.5 mm guide ring stop. Mean
  gasket stress at bolt-up is 35 MPa, below the gasket factor y = 69 MPa: W is a minimum bolt
  load, not a typical assembly preload.

## External force and moment (owner's yes, 2026-12-17)

The workbook's external axial force Fa 14,391 N and bending moment Me 23,259 N m are applied in
the operating step, ramped with the pressure, as the equivalent axial force

    Feq = Fa + 4 |Me| / G = 14,391 + 182,781 = 197,172 N  (G 509.0 mm)

spread over the pipe end with the pressure end load (`externalLoads` option of
`analyseFlangeJoint`). This is the term ASME VIII-2 4.16 adds to the operating bolt load. An
axisymmetric model cannot carry a moment, so the tension-side value is applied all round: this
is conservative for the gasket and overstates the mean bolt load change.

The Appendix 2 side keeps the workbook's form, with the size of Me: Moe = 4 |Me| (I / (0.3846 Ip + I)) (hD / (C - 2 hD))
+ Fa hD added to Mop. The FEA J is taken from the ring twist, which already carries Feq, so Moe is
not added to it a second time.

| Result (NPS 18, P 2.7 MPa, nonlinear placeholder gasket) | Without | With external loads | Change |
|---|---|---|---|
| Operating bolt force (N) | 1,408,204 | 1,432,195 | +1.7% |
| Operating gasket reaction (N) | 930,353 | 757,172 | -18.6% |
| Lowest operating gasket stress (MPa) | 15.1 | 10.2 | |
| Operating ring twist (deg) / FEA J | 0.1172 / 0.391 | 0.1205 / 0.402 | +2.8% |
| Appendix 2 Mop (N mm, repo profile) | 52,300,512 | 64,265,965 (Moe 11,965,453) | +22.9% |
| Appendix 2 operating J | 0.159 | 0.195 | +22.9% |

The two J measures respond very differently. Appendix 2 builds the operating moment on Wo, the
minimum bolt load, so Moe is a large share of it. In the joint, the retained preload sets the
ring moment and the external load mainly unloads the gasket. No gasket node opens at the design
pressure with the external loads, but the lowest gasket stress falls to 10 MPa on the tension
side. Published EN 13555 data for a graphite spiral wound gasket (Flexitallic CGI) gives
Qmin(L) of 20 MPa for its loosest tightness class at 40 bar, so with W as the preload the
tension side would be below it; that is a leakage question for the owner, not a change here.
The repo's required bolt area does not change, because gasket seating governs Am.

## Web check of the placeholders (2026-12-17)

- Gasket: EN 13555 sheets for graphite-filled spiral wound gaskets are published (Flexitallic CGI
  graphite/321, KLINGER-Kempchen SpV2I, on gasketdata.org). A curve built from the Flexitallic
  sheet (loading at 23 deg C, EG at 120 deg C) moved the operating bolt load 0.9%, the gasket
  reaction 1.4% and the twist 0.8% against the placeholder. Under the owner's 5% threshold, so
  not coded.
- Bolt length: published B16.5 tables give a 7-3/4 in raised face stud for NPS 18 Class 300.
  The workbook's 60.45 mm flange and 4.5 mm gasket make the effective length 157.2 mm instead of
  152.6 mm; even the full 197 mm stud length moves the operating bolt load by under 0.2%. Not
  coded.

## Flange design page, end to end (owner's yes, 2026-12-17)

`flange.html` (entry `src/flange-app/main.js`) puts the flange panel on its own page. Every
form change rebuilds the hand calculation at once and reruns the bolted joint FEA in a module
Web Worker (`flange-joint-worker.js`), newest inputs first, so the page does not freeze during
the few seconds a run takes. The panel shows the joint results (bolt load, gasket reaction and
stress, face opening, ring twist, joint J beside the hand J, highest von Mises stress) and four
plots: the mesh, von Mises stress on the deformed shape for bolt-up and operating, gasket stress
across the face, and bolt load through the load steps.

Chain: form -> pinned B16.5 profile and hand calculation -> run input (preload = Appendix 2 W,
P, bolt root area, ambient E, Fa, Me and G) -> worker -> `analyseFlangeJoint` (mesh, bolt bar,
nonlinear gasket, Fa + 4|Me|/G at the pipe end) -> results and plots on the page.
The joint J is shown beside the panel's checks and does not change any pass or fail row.

The page is separate from `lafea.html`, because the LAFEA production composition checks fix
that page's entry and controller. Build: `npm run build:flange` (`vite.flange.config.js`).

`npm run check:flange-panel-e2e` (9 gates, all PASS, about 40 s) drives the page through its form
fields: page wiring, newest inputs win, the page result equals a direct `analyseFlangeJoint`
call, the table and four plots are on the page, Fa and Me and pressure reach the FEA, the worker
message path gives the same result, off and bad input run nothing, and the panel's checks are
unchanged. NPS 18 Class 300, workbook set, P 2.7 MPa: operating ring twist 0.1200 deg without
external loads and 0.1234 deg with the workbook Fa and Me; gasket reaction 970,599 to 797,269 N.

## Open items for the owner

1. Gasket data: published EN 13555 data moves results under 1.5% (see the web check), so the
   placeholder stays unless the supplier's data for the gasket in use differs a lot.
2. Bolt stiffness: the published stud length moves results under 0.2%; no change planned.
3. Preload and the rigidity check: assemble at W, at a torque target, or at a target bolt stress;
   and whether the FEA J in the panel should use the joint's operating bolt load instead of Wo.
4. CalculiX in CI: the cross-check prints NOT_RUN where ccx is not installed, so it is not part
   of repo CI; adding CalculiX to a CI job is a workflow change for you to decide.
5. The flange design page has not been opened in a browser yet: that needs the project's npm
   packages installed. The end-to-end check drives the same page code in Node.
6. Whether the joint J should govern the rigidity check (today it is shown beside it).
