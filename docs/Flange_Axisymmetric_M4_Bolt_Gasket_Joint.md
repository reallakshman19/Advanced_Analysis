# Flange FEA milestone 4: bolt bar, nonlinear gasket, face separation

Status: evidence tooling on placeholder gasket and bolt data. Not a code check.
Code: `src/core/flange-axisymmetric/flange-joint.js`. Check: `npm run check:flange-joint`
(`scripts/flange-joint-check.mjs`, about 75 s; `--quick` skips the mesh gate, about 45 s).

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
  in five increments with the bolt as a spring.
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

## Open items for the owner

1. Gasket data: the results depend mostly on the unloading slope. Supplier or EN 13555 data for
   the gasket in use would replace the placeholder curve.
2. Bolt stiffness: stud length, nut allowance and stiffness area.
3. Preload and the rigidity check: assemble at W, at a torque target, or at a target bolt stress;
   and whether the FEA J in the panel should use the joint's operating bolt load instead of Wo.
4. CalculiX in CI: the cross-check prints NOT_RUN where ccx is not installed, so it is not part
   of repo CI; adding CalculiX to a CI job is a workflow change for you to decide.
5. Not yet in the Appendix 2 panel: the joint model is a library function and a check script.
