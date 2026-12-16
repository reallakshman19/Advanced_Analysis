# Milestone 2: two reference weld neck flanges on the axisymmetric route

Status: evidence for review. Linear-elastic FEA with PLACEHOLDER Appendix 2 inputs.
Nothing in this document is an ASME VIII-1 code result.

Stacks on milestone 1 (draft PR #243, axisymmetric T6/Q8 route). Solver, element,
load and recovery files are unchanged; the frozen BB-11 flange-hub study and the
C2D-FLANGE-HUB template are untouched.

## Inputs

Geometry comes from a pinned copy of PipeComponentData at commit
`7f40546aa539a42718da0b788257e0e74e906a92`
(`src/core/flange-axisymmetric/pipecomponentdata-pinned-rows.json`): the normalized
B16.5 weld neck rows, the raw CSV row for the bore and bolt-hole size, and the B16.20
spiral wound gasket row. The pinned file now holds every standard B16.5 weld neck RF
flange that has a spiral wound gasket (see "Standard weld neck flanges" below); it is
regenerated read-only by `scripts/flange-axisymmetric-pin-pipecomponentdata.mjs`.

| Reference | OD | tf | X | A | Y | Bore | RF dia | Bolt circle | Bolts | Hole | Sealing element |
|---|---|---|---|---|---|---|---|---|---|---|---|
| NPS 4 Class 150 WN RF | 230 | 22.3 | 135 | 114.3 | 75 | 102.3 | 157.2 | 190.5 | 8 x 5/8 | 19.05 | 127.0 to 149.4 |
| NPS 12 Class 300 WN RF | 520 | 49.3 | 375 | 323.8 | 129 | 304.8 | 381 | 450.8 | 16 x 1-1/8 | 31.75 | 339.9 to 374.7 |

All mm. Conventions applied by the adapter:

- B16.5 Class 150 and 300 include the 2 mm raised face in tf and Y.
- Pipe OD = A, pipe bore = flange bore; pipe stub length 4 sqrt(R t) beyond the hub (72 mm and 155 mm).
- Hub taper is straight from X to A; the hub-to-ring fillet is not modelled.
- Only the spiral wound sealing element carries gasket load.

### Placeholders the owner must replace from the controlled ASME copy

| Input | Placeholder used | Where it comes from |
|---|---|---|
| Gasket factor m | 3.0 | VIII-1 Appendix 2, Table 2-5.1 |
| Gasket seating stress y | 69 MPa | VIII-1 Appendix 2, Table 2-5.1 |
| Bolt allowable Sa (ambient), Sb (design) | 172 MPa, 172 MPa | Section II-D, bolting material |
| Flange allowable Sfa, Sfo | 138 MPa, 138 MPa (not used yet) | Section II-D, flange material |
| Bolt root area | 130.3 mm2 (5/8), 469.7 mm2 (1-1/8) | the thread table used for Appendix 2 |
| Design pressure | 1.96 MPa (NPS 4 CL150), 5.11 MPa (NPS 12 CL300) | design basis or B16.5 rating |
| E, nu | 200000 MPa, 0.3 | Section II-D, at the design temperature |

The Appendix 2 load equations (`appendix2LoadEstimate`) are implemented as read and are
marked `IMPLEMENTED_AS_READ_NOT_VERIFIED_AGAINST_CONTROLLED_EDITION`: facing sketch 1a,
b0 = N/2, b = b0 when b0 <= 6 mm otherwise b = 2.5 sqrt(b0), G at the sealing element
mean diameter or OD - 2b, H = pi/4 G^2 P, Hp = 2 b pi G m P, Wm1 = H + Hp,
Wm2 = pi b G y, W(seating) = (Am + Ab) Sa / 2.

| Reference | b0 | b | G | Wm1 (N) | Wm2 (N) | Am / Ab (mm2) | Bolt-up W (N) | Operating W (N) |
|---|---|---|---|---|---|---|---|---|
| NPS 4 CL150 | 5.6 | 5.6 | 138.2 | 57,994 | 167,763 | 975 / 1,042 | 173,528 | 57,994 |
| NPS 12 CL300 | 8.7 | 7.37 | 359.95 | 775,658 | 575,365 | 4,510 / 7,515 | 1,034,136 | 775,658 |

## Model

- Structured Q8 mesh in (r, z); z = 0 is the gasket contact plane. Mesh lines at the bore,
  hub OD at the ring, raised face, bolt-hole band, flange OD and (where not too close to
  one of those) the sealing element edges. Hub cells are mapped between the bore and the
  tapered hub surface so they share nodes with the ring.
- Bolt holes: smeared. The ring band between the hole inner and outer edges has its
  modulus scaled by 1 - n d / (pi C), the fraction of the bolt circle that is not hole:
  0.745 for NPS 4 CL150, 0.641 for NPS 12 CL300. Ignoring the holes (solid ring) makes
  the ring 3 to 5 percent stiffer in rotation and lowers the hub large-end stress by
  about 1.5 to 2 percent (table below). The smeared band also softens the band radially
  and axially, which a real ring with holes does not do to the same degree, so the true
  stiffness lies between the two.
- Loads, as uniform tractions over exact annuli converted to consistent nodal ring forces:
  bolt load on the ring back face across the bolt-hole band; gasket reaction on the
  sealing element annulus; in operation, pressure on the bore and on the face inside the
  sealing element, and the end-cap force P pi B^2 / 4 on the pipe end. The operating
  gasket reaction is Wm1 minus the pressure end forces, so the loads are self-equilibrated
  and the single axial support at the pipe end only removes the rigid-body mode.

| Case | Bolt load | Gasket reaction | Pressure |
|---|---|---|---|
| BOLT_UP | W seating | = W seating | none |
| OPERATING | Wm1 | Wm1 - P pi (seal ID/2)^2 | bore, face inside seal, pipe end cap |

## Results (finest mesh, 16 elements across the hub at the ring)

Locations, with the Appendix 2 counterpart:

- SH large end: sigma_z linearized across the hub at the ring back face (z = tf),
  hub-side elements. Outer surface is the Appendix 2 SH location.
- SH small end: sigma_z linearized across the hub at the weld end (z = Y).
- SR: sigma_r linearized through the full flange thickness at the hub OD (r = X/2).
- ST: sigma_theta at the bore, at the gasket face and at the ring back plane.
- Rotation: from the axial displacement of the ring back face at the hub OD and at the
  flange OD; positive means the OD moves towards the gasket.

| Quantity (MPa, deg) | NPS 4 CL150 bolt-up | NPS 4 CL150 operating | NPS 12 CL300 bolt-up | NPS 12 CL300 operating |
|---|---|---|---|---|
| SH large end, outer | 107.4 | 44.2 | 99.8 | 85.1 |
| SH large end, bore | -115.8 | -42.2 | -105.7 | -69.6 |
| SH small end, outer | -11.7 | 7.2 | 16.6 | 84.1 |
| SH small end, bore | 12.2 | 8.6 | -16.9 | -5.1 |
| SR at hub OD, face side | -93.6 | -32.3 | -67.4 | -49.0 |
| SR at hub OD, back side | 105.7 | 35.5 | 76.9 | 54.0 |
| ST at bore, gasket face | -83.5 | -32.5 | -84.3 | -74.4 |
| ST at bore, ring back | -5.6 | 3.3 | -4.7 | 19.8 |
| Ring rotation | 0.112 | 0.043 | 0.122 | 0.114 |
| Face rotation across gasket | 0.088 | 0.036 | 0.103 | 0.104 |

Mesh convergence (2, 4, 8, 16 elements across the hub): between the two finest meshes
every stress changes by less than 1.4 percent of the case's largest stress and every
rotation by less than 0.4 percent. The hub large-end values converge slowest because the
section passes through the unfilleted re-entrant corner; Richardson estimates are about
2 to 3 percent below the finest-mesh values (NPS 4 bolt-up: 107.4 to 103.9 MPa).
`npm run check:flange-axisymmetric` prints the full tables.

Peak Gauss-point von Mises sits at that corner (307 MPa, NPS 4 bolt-up) and does not
converge; it is a modelling singularity, not a result.

Bolt-hole sensitivity (8 elements across the hub):

| Reference, case | Ring rotation smeared | Ring rotation solid | Change |
|---|---|---|---|
| NPS 4 CL150 bolt-up | 0.1117 | 0.1076 | -3.7% |
| NPS 4 CL150 operating | 0.0432 | 0.0417 | -3.3% |
| NPS 12 CL300 bolt-up | 0.1215 | 0.1150 | -5.3% |
| NPS 12 CL300 operating | 0.1140 | 0.1089 | -4.5% |

## Checks

`node scripts/flange-axisymmetric-reference-check.mjs` (PASS, about 80 s):

- pinned rows reach the profile unchanged;
- every load component's nodal forces sum to its analytic resultant (1e-9);
- solver accepts every mesh, support reaction below 1e-8 of the bolt load;
- pipe end versus closed-end Lame under operating pressure (within 0.4 percent);
- convergence as above; the solid ring is stiffer than the smeared band.

`node scripts/flange-axisymmetric-calculix-crosscheck.mjs` (PASS with CalculiX 2.21,
NPS 4 CL150, 812 CAX8 elements, loads written as *DLOAD face pressures so CalculiX
integrates them itself): nodal displacements within 0.004 percent of max |u|, stresses
linearized from each solver's averaged nodal stresses within 0.02 percent, rotations
identical to the printed precision. Reports NOT_RUN without `ccx`.

Note on reading SH at the large end: averaged nodal stresses (as CalculiX reports them)
give 96 MPa outer surface for NPS 4 bolt-up at 8 elements across the hub, against
108.9 MPa from hub-side elements only, because averaging mixes ring and hub elements
along the corner line. Both solvers agree on each method; the method matters, and
modelling the fillet is the cleaner fix.

## Standard weld neck flanges with spiral wound gaskets

Scope set by the owner: B16.5 weld neck RF flanges with B16.20 spiral wound gaskets
first; slip-on, blind, lap joint, RTJ, flat gaskets and non-standard flanges later.
The bolt-hole treatment and the hub fillet stay as they were (both still open, items 3
and 4 below). The two reference flanges' numbers are unchanged: the reference check
gives the same 381 values to the last digit before and after this change.

Pinned: 128 flanges, Class 150 to 2500, NPS 1/2 to 24 (19 sizes per class, 14 for
Class 2500, which the source stops at NPS 12). Not pinned: NPS 3-1/2 in every class
(no spiral wound gasket row for Class 150 to 600; a PARTIAL flange row for Class 900
and above). For Class 600 NPS 2 to 10, two other normalized files hold a different
length through hub Y; the pinned row from `flanges.json` matches the raw CSV, and the
adapter now checks every normalized value against the raw CSV.

What the adapter now handles:

- Class 400 and above, where the 7 mm raised face is not included in tf and Y: the ring
  back face sits at RF height + tf and the hub weld end at RF height + Y.
- Hubs at least as wide as the raised face (80 of the 128, at Class 300 to 2500; at
  Class 900 and above almost every size): the radial ring section at the hub then
  starts at the raised face top.
- A bore supplied with the input. B16.5 leaves the weld neck bore to the purchaser, and
  the source's only bore column is the long neck ID. It is missing for Class 150 NPS 14
  to 24, all of Class 400, 1500 and 2500 (57 flanges), equals the pipe OD for NPS 14 to
  20 at Class 300, 600 and 900 (12 flanges), and leaves a 0.2 mm wall at NPS 24 Class
  300, 600 and 900 (3 flanges). The adapter rejects these with the reason and takes a
  bore from the caller; a minimum 1 mm pipe wall check catches the last case.

`node scripts/flange-axisymmetric-standard-sweep.mjs` (PASS, about 70 s) runs every
pinned flange with the source bore where it is usable and with two test bores from the
pinned Schedule STD and Schedule 160 pipe rows, which bracket thin and thick hubs. These
bores are test inputs, not a statement of which pipe is used. Loads are scale-free test
loads, not the placeholders: P = 1 MPa and W = 2 P pi (gasket OD / 2)^2 for bolt-up and
operating. 312 cases at 2 and 4 elements across the hub, gated on:

- pipe OD matches the flange A within 0.5 mm (NPS 18 Class 150 lists A = 457.2 against a
  457 mm pipe);
- solver accepts every model, every load case sums to zero axial force (1e-9 of W) and
  the support reaction is round-off (1e-8 of W);
- pipe end through-wall average stresses match closed-end Lame within 1% (worst 0.97%,
  NPS 16 Class 150 with the STD bore, where the flange's effect has not fully died out
  4 sqrt(R t) along the pipe);
- bolt-up turns the ring and the gasket face the same way as the reference flanges.

The change in ring and face rotation between the two meshes is reported, not gated, at
2 and 4 elements: 2 elements across the hub is too coarse for the face rotation of NPS
1-1/2 and smaller Class 900 to 2500 flanges, whose raised face sits under the hub
(up to 17% of the ring rotation). `--levels 4,8` gates it at 5% of the ring rotation
(about 12 minutes): PASS, 312 cases, 0 failures. The worst rotation change from 4 to 8
elements is 2.0% for Class 150 to 900 and 4.1% for Class 1500 and 2500; the worst
through-wall Lame error is 0.96%.

`node scripts/flange-axisymmetric-calculix-crosscheck.mjs --flange WN-RF-NPS4-CL900`
(PASS, CalculiX 2.21, Schedule STD test bore, 727 CAX8 elements) covers both new
geometry paths: nodal displacements within 0.006% of max |u|, linearized stresses
within 0.07% of the case's largest.

## Open items for the owner

1. Replace every placeholder above from the controlled ASME copy and the design basis.
2. Confirm the Appendix 2 load equations against the controlled edition.
3. Choose the bolt-hole treatment for the Appendix 2 comparison (smeared band, solid ring,
   or a bounded pair).
4. Decide whether to model the hub fillet (PipeComponentData gives 3.175 mm for NPS 4
   CL150 and nothing for NPS 12 CL300) and which SH reading (hub-side or averaged) to
   compare with Appendix 2.
5. The Appendix 2 stress comparison itself (SH, SR, ST, J) is the next milestone.
6. Supply the bore (pipe schedule) for the flanges you want analysed: the source has no
   usable bore for 72 of the 128 standard flanges, and for the rest it is the long neck
   ID, not necessarily your pipe.
