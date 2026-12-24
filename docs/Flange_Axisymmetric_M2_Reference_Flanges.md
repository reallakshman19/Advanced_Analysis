# Milestone 2: two reference weld neck flanges on the axisymmetric route

Status: evidence for review. Linear-elastic FEA with PLACEHOLDER inputs (Appendix 2 values, hub fillet radius, bolt torque and nut factor).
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
- Hub taper is straight from X to A, with a hub-to-ring fillet (radius from the inputs,
  see below).
- Only the spiral wound sealing element carries gasket load.

### Placeholders the owner must replace

| Input | Placeholder used | Where it comes from |
|---|---|---|
| Gasket factor m | 3.0 | VIII-1 Appendix 2, Table 2-5.1 |
| Gasket seating stress y | 69 MPa | VIII-1 Appendix 2, Table 2-5.1 |
| Bolt allowable Sa (ambient), Sb (design) | 172 MPa, 172 MPa | Section II-D, bolting material |
| Flange allowable Sfa, Sfo | 138 MPa, 138 MPa (not used yet) | Section II-D, flange material |
| Bolt root area | 130.3 mm2 (5/8), 469.7 mm2 (1-1/8) | the thread table used for Appendix 2 |
| Design pressure | 1.96 MPa (NPS 4 CL150), 5.11 MPa (NPS 12 CL300) | design basis or B16.5 rating |
| E, nu | 200000 MPa, 0.3 | Section II-D, at the design temperature |
| Hub fillet radius | 0.25 x ring thickness: 5.08 mm (NPS 4 CL150), 11.83 mm (NPS 12 CL300) | the flange drawing or purchase specification |
| Bolt torque | 130 N m (5/8), 750 N m (1-1/8) per bolt | the owner's bolting procedure |
| Nut factor K | 0.2 | the lubricant used, from the bolting procedure |
| Preload scatter | +/-30% around target | the owner's view of the tightening method |

PipeComponentData has a "hub rad" column, but it is not a usable fillet radius: small
values for Class 150 (3.175 mm for NPS 4), N/A for Class 300 and 600, values close to
the pipe size for Class 400 (115.9 mm for NPS 4) and 0 for Class 900 and above. The
adapter keeps it as read (`sourceHubRadColumn`) and does not use it.

The Appendix 2 load equations (`appendix2LoadEstimate`) are implemented as read and are
marked `IMPLEMENTED_AS_READ_NOT_VERIFIED_AGAINST_CONTROLLED_EDITION`: facing sketch 1a,
b0 = N/2, b = b0 when b0 <= 6 mm otherwise b = 2.5 sqrt(b0), G at the sealing element
mean diameter or OD - 2b, H = pi/4 G^2 P, Hp = 2 b pi G m P, Wm1 = H + Hp,
Wm2 = pi b G y, W(seating) = (Am + Ab) Sa / 2.

| Reference | b0 | b | G | Wm1 (N) | Wm2 (N) | Am / Ab (mm2) | Bolt-up W (N) | Operating W (N) |
|---|---|---|---|---|---|---|---|---|
| NPS 4 CL150 | 5.6 | 5.6 | 138.2 | 57,994 | 167,763 | 975 / 1,042 | 173,528 | 57,994 |
| NPS 12 CL300 | 8.7 | 7.37 | 359.95 | 775,658 | 575,365 | 4,510 / 7,515 | 1,034,136 | 775,658 |

Torque preload (`torquePreloadEstimate`): F = T / (K d) per bolt with d the nominal bolt
diameter, total W = n F at target, and a low and a high case at 0.7 and 1.3 of target.

| Reference | Torque | d | Per bolt at target | Low W (N) | Target W (N) | High W (N) | Appendix 2 bolt-up W |
|---|---|---|---|---|---|---|---|
| NPS 4 CL150 | 130 N m | 15.875 mm | 40.9 kN (314 MPa on root area) | 229,291 | 327,559 | 425,827 | 173,528, below the low case |
| NPS 12 CL300 | 750 N m | 28.575 mm | 131.2 kN (279 MPa on root area) | 1,469,816 | 2,099,738 | 2,729,659 | 1,034,136, below the low case |

## Model

Model choices settled by the owner on 16 Dec 2026: the smeared bolt-hole band, a modelled
hub fillet, and torque preload cases beside the Appendix 2 bolt-up load, which stays the
code check.

- Structured Q8 mesh in (r, z); z = 0 is the gasket contact plane. Mesh lines at the bore,
  hub OD at the ring, raised face, bolt-hole band, flange OD and (where not too close to
  one of those) the sealing element edges. Hub cells are mapped between the bore and the
  tapered hub surface so they share nodes with the ring.
- Hub fillet: a circular arc tangent to the ring back face and to the hub taper. The arc
  is split half way between X/2 and its foot: the lower part tops the ring columns (mesh
  lines meet it across, not along, where it is nearly flat), the upper part bounds the hub
  cells, mapped by transfinite interpolation up to the fillet top. Nodes on the arc lie on
  it. Cells in the fillet zone are sized min(h, radius / elements across the hub), so the
  fillet is refined with the mesh. Radius 0 gives the earlier sharp corner.
- Bolt holes: smeared. The ring band between the hole inner and outer edges has its
  modulus scaled by 1 - n d / (pi C), the fraction of the bolt circle that is not hole:
  0.745 for NPS 4 CL150, 0.641 for NPS 12 CL300. Ignoring the holes (solid ring) makes
  the ring 3 to 5 percent stiffer in rotation and lowers the hub large-end stress by
  about 1.5 to 2 percent (table below). `SOLID_RING` stays available as a comparison.
- Loads, as uniform tractions over exact annuli converted to consistent nodal ring forces:
  bolt load on the ring back face across the bolt-hole band; gasket reaction on the
  sealing element annulus; in operation, pressure on the bore and on the face inside the
  sealing element, and the end-cap force P pi B^2 / 4 on the pipe end. The operating
  gasket reaction is Wm1 minus the pressure end forces, so the loads are self-equilibrated
  and the single axial support at the pipe end only removes the rigid-body mode. Each
  case keeps its traction windows (`loadWindows`), which the CalculiX cross-check writes
  as face pressures.

| Case | Bolt load | Gasket reaction | Pressure |
|---|---|---|---|
| BOLT_UP | W seating (Appendix 2) | = W seating | none |
| BOLT_UP_TORQUE_LOW | 0.7 x torque target | = bolt load | none |
| BOLT_UP_TORQUE_HIGH | 1.3 x torque target | = bolt load | none |
| OPERATING | Wm1 | Wm1 - P pi (seal ID/2)^2 | bore, face inside seal, pipe end cap |

The torque cases are assembly states only. Operating with a torque preload needs the
bolt and gasket stiffness to share the pressure load, which this linear model does not
have.

## Results (finest mesh, 16 elements across the hub at the ring)

Locations, with the Appendix 2 counterpart:

- SH large end: sigma_z linearized across the hub at the fillet top (z = 26.40 mm for
  NPS 4 CL150, 57.51 mm for NPS 12 CL300), the lowest level where the hub has a free
  outer surface. A line at z = tf would end inside the fillet and miss the material
  beyond X/2. Without a fillet it is read at z = tf, as before.
- SH small end: sigma_z linearized across the hub at the weld end (z = Y).
- SR: sigma_r linearized through the full flange thickness at the hub OD (r = X/2).
- ST: sigma_theta at the bore, at the gasket face and at the ring back plane.
- Rotation: from the axial displacement of the ring back face at the hub OD and at the
  flange OD; positive means the OD moves towards the gasket.

| Quantity (MPa, deg) | NPS 4 CL150 bolt-up | NPS 4 CL150 operating | NPS 12 CL300 bolt-up | NPS 12 CL300 operating |
|---|---|---|---|---|
| SH large end, outer | 93.4 | 39.1 | 93.4 | 80.0 |
| SH large end, bore | -102.0 | -36.8 | -99.6 | -62.8 |
| SH small end, outer | -11.9 | 7.2 | 17.2 | 84.7 |
| SH small end, bore | 12.4 | 8.7 | -17.5 | -5.6 |
| SR at hub OD, face side | -74.2 | -25.1 | -50.9 | -36.3 |
| SR at hub OD, back side | 68.6 | 21.6 | 46.9 | 30.6 |
| ST at bore, gasket face | -80.3 | -31.3 | -82.6 | -73.1 |
| ST at bore, ring back | -4.8 | 3.6 | -3.8 | 20.4 |
| Ring rotation | 0.106 | 0.041 | 0.116 | 0.110 |
| Face rotation across gasket | 0.082 | 0.034 | 0.100 | 0.101 |

Torque preload cases (bolt-up, same locations):

| Quantity (MPa, deg) | NPS 4 low | NPS 4 high | NPS 12 low | NPS 12 high |
|---|---|---|---|---|
| Bolt load (kN) | 229.3 | 425.8 | 1,469.8 | 2,729.7 |
| SH large end, outer | 123.5 | 229.3 | 132.8 | 246.6 |
| SR at hub OD, back side | 90.6 | 168.3 | 66.7 | 123.8 |
| ST at bore, average over tf | -49.6 | -92.1 | -55.7 | -103.4 |
| Ring rotation | 0.139 | 0.259 | 0.165 | 0.307 |
| Face rotation across gasket | 0.109 | 0.202 | 0.141 | 0.263 |

The model is linear, so these are the bolt-up results scaled by the bolt load (the check
confirms it to 1e-13). The high case is 1.86 times the low case, which shows how much the
assumed scatter matters next to the 3 to 5 percent from the bolt-hole treatment.

Mesh convergence (2, 4, 8, 16 elements across the hub): between the two finest meshes
every stress changes by less than 0.33 percent of the case's largest stress and every
rotation by less than 0.05 percent. With the fillet there is no re-entrant corner. The
peak Gauss-point von Mises now sits in the fillet (182 MPa, NPS 4 bolt-up; 159 MPa,
NPS 12 bolt-up); it is a local peak at the placeholder fillet radius, not a linearized
value. `npm run check:flange-axisymmetric` prints the full tables.

Bolt-hole sensitivity (8 elements across the hub):

| Reference, case | Ring rotation smeared | Ring rotation solid | Change |
|---|---|---|---|
| NPS 4 CL150 bolt-up | 0.1055 | 0.1015 | -3.7% |
| NPS 4 CL150 operating | 0.0408 | 0.0394 | -3.4% |
| NPS 12 CL300 bolt-up | 0.1163 | 0.1100 | -5.4% |
| NPS 12 CL300 operating | 0.1099 | 0.1050 | -4.5% |

Hub fillet sensitivity (8 elements across the hub; sharp corner read at z = tf):

| Reference, case | Ring rotation fillet / sharp | SH large end outer fillet / sharp | SR back fillet / sharp |
|---|---|---|---|
| NPS 4 CL150 bolt-up | 0.1055 / 0.1117 | 93.7 / 108.9 | 68.3 / 106.4 |
| NPS 4 CL150 operating | 0.0408 / 0.0432 | 39.2 / 44.7 | 21.5 / 35.7 |
| NPS 12 CL300 bolt-up | 0.1163 / 0.1215 | 93.6 / 100.8 | 46.9 / 76.2 |
| NPS 12 CL300 operating | 0.1099 / 0.1140 | 80.1 / 85.8 | 30.6 / 53.5 |

The fillet makes the ring 3.6 to 5.6 percent stiffer in rotation, lowers SH by 7 to 14
percent and SR at the ring back by 36 to 43 percent. Most of the SR drop is the removed
corner singularity: in the sharp model the SR section ends at the re-entrant corner.
These numbers depend on the placeholder radius.

## Checks

`node scripts/flange-axisymmetric-reference-check.mjs` (PASS, about 4 minutes):

- pinned rows reach the profile unchanged;
- every load component's nodal forces sum to its analytic resultant (1e-9);
- solver accepts every mesh, support reaction below 1e-8 of the bolt load;
- pipe end versus closed-end Lame under operating pressure (within 0.4 percent);
- convergence as above; the solid ring is stiffer than the smeared band; the fillet makes
  the ring stiffer than the sharp corner; the torque cases are the bolt-up case scaled by
  their bolt loads.

`node scripts/flange-axisymmetric-calculix-crosscheck.mjs` (PASS with CalculiX 2.21,
NPS 4 CL150 with the fillet, 1072 CAX8 elements, all four load cases, loads written as
*DLOAD face pressures so CalculiX integrates them itself): nodal displacements within
0.004 percent of max |u|, stresses linearized from each solver's averaged nodal stresses
within 0.07 percent of the case's largest, rotations identical to the printed precision.
Reports NOT_RUN without `ccx`.

Note on reading SH at the large end: with the fillet the section sits on the fillet top,
away from the ring, and the two readings now agree: averaged nodal stresses give 93.2 MPa
outer surface for NPS 4 bolt-up at 8 elements across the hub, hub-side elements give
93.7 MPa (0.5 percent). In the sharp-corner model they gave 96 and 108.9 MPa.

## Standard weld neck flanges with spiral wound gaskets

Scope set by the owner: B16.5 weld neck RF flanges with B16.20 spiral wound gaskets
first; slip-on, blind, lap joint, RTJ, flat gaskets and non-standard flanges later.
This part was done before the owner settled the modelling choices; at that stage the
reference check gave the same 381 values to the last digit as before. The sweep now runs
every flange with the bolt-hole band and the placeholder hub fillet (`--no-fillet` runs
sharp corners); the fillet fits every pinned flange with at least 3.5 mm to the bolt
holes.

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

`node scripts/flange-axisymmetric-standard-sweep.mjs` (PASS, about 100 s) runs every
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
(up to 18% of the ring rotation). `--levels 4,8` gates it at 5% of the ring rotation:
PASS, 312 cases, 0 failures, about 17 minutes. The worst rotation change from 4 to 8
elements is 1.2% for Class 150 to 900 and 4.2% for Class 1500 and 2500; the worst
through-wall Lame error is 0.97%.

`node scripts/flange-axisymmetric-calculix-crosscheck.mjs --flange WN-RF-NPS4-CL900`
(PASS, CalculiX 2.21, Schedule STD test bore, fillet, 935 CAX8 elements) covers a Class
400+ raised face and a hub wider than the raised face: nodal displacements within
0.006% of max |u|, linearized stresses within 0.07% of the case's largest.

## Appendix 2 hand calculation (empirical method)

`src/core/flange-axisymmetric/appendix2-hand-calc.js` is an integral weld neck flange
hand calculation: Appendix 2 loads and moment arms, the VIII-2 4.16 curve fits for F, V
and f, the 4.16 external moment term Moe, the SH, SR, ST and SA stresses and the rigidity
index J for operating and gasket seating. Its status is
`TRANSCRIBED_FROM_OWNER_WORKBOOK_NOT_VERIFIED_AGAINST_CONTROLLED_EDITION`: the equations
and curve-fit coefficients were transcribed from the formulas in the owner's flange
leakage workbook, not from a controlled ASME edition, and must be confirmed against the
owner's copy before design use.

Benchmarked against published worked examples (Flange_Appendix2_Published_Benchmark.md,
`npm run check:flange-appendix2-benchmark`): a Codeware COMPRESS sample report and a
PV Elite example match within 1.6% on every stress and on J, a VES example within 1.4%
operating and 5% seating (assumed gasket and bolt inputs), and four 1976 ORNL table
values within 9% (low confidence).

Where the workbook makes a choice that a plain reading of the method does not, the choice
is an option, and the default is the plain reading:

| Option | Default | Workbook |
|---|---|---|
| pi/4 in H and HD | pi/4 | 0.785 |
| pi in Hp | pi | 3.14 |
| effective gasket width b for b0 > 6 mm | 2.5 sqrt(b0) | 0.5 sqrt(b0 / 25.4) x 25.4 |
| multiplier on Sb for the operating bolt check and Am | 1 | 2 |
| multiplier on J | 1 | 1.013 |

Two workbook choices are kept because they define the method rather than a constant: XH
is capped at 2, and the external loads enter Am and Moe but not Wo or the operating bolt
stress. The seating bolt stress is Wg / Ab while the seating moment uses W, as in the
workbook. By default the ring thickness t is the B16.5 tf, which includes the raised face
for Class 150 and 300, and the hub length is h = Y - tf. An option (owner choice
2026-12-16, off by default) leaves the raised face out: t = tf - 2 mm for Class 150 and 300,
with h unchanged; Class 400 and above are not affected, because their tf already leaves the
raised face out.

Bolt root areas (UNC and the workbook's TEMA table) and the spiral wound gasket factors
m and y can be taken from the workbook as a separate input set
(`workbookSourcedInputs`, status `FROM_OWNER_WORKBOOK_NOT_VERIFIED_AGAINST_CONTROLLED_EDITION`).
The placeholder input set is unchanged. The workbook labels its thread series TEMA on the
calculation sheet but uses the UNC root area in its formula, so both series are offered;
the default is the TEMA (8UN above 1 inch) table, which is what B16.5 bolting uses (see
"Independent equation check").

The workbook also has material tables, and the workbook input set now uses them for the
allowables and moduli (`materialPropertiesFromWorkbook`, same status). They hold 10 flange
materials (A-105, A-182 F316L, F316 and F55, A-350 LF2 Class 1, A-516 Gr 60, A-240 S32760,
B-564 and B-443 N06625) and 5 bolting materials (A-193 B7M, B7 and B8M Class 2, A-320 L7M and
B8M Class 2), with allowables in ksi from 100 to 1500 or 1650 deg F and moduli in 10^6 psi
from -325 to 1500 deg F. The lookup converts deg C to deg F as 1.8 T + 32, interpolates
linearly in deg F, uses the 100 deg F value from -20 to 100 deg F, picks the flange row by
ring thickness and the bolting row by bolt diameter, and converts with 1 ksi = 6.89475728
MPa, all as the workbook does. Outside the tabulated span, or for a size with no row, it
returns nothing and the placeholder stays, with the reason in the notices.

The workbook's own 18 inch case lists A-105 flanges, A-193 B7M bolts, 120 deg C design and
21 deg C ambient, but its six values (Sfo 151.7, Sfa 165.5, Sb = Sa 137.9, Eop 198,588 and
Eamb 202,706 MPa) are typed in rather than looked up, and they are the tables at 93 deg C
(199.4 deg F) and 70 deg F, as on its interpolation sheet. The lookup gives all six exactly
at those temperatures. At the stated 120 deg C it gives Sfo 149.0 and Eop 196,914 MPa (1.8%
and 0.8% lower); Sfa, Sb and Sa do not change, and Eamb at 21 deg C is 202,713 MPa (0.004%
higher). The owner chose 120 deg C (2026-12-16): it is the panel's default design
temperature, and the case file records it with the materials. The case keeps the
workbook's typed-in values so it still reproduces the workbook's results, and the 93 deg C
check stays as the record of what the workbook used. With the tables at 120 deg C every
NPS 18 Class 300 check on the case still passes (largest ratio 0.54, seating SR).

`node scripts/flange-appendix2-hand-calc-check.mjs` (PASS, about 20 s) checks that the hand
calculation's Appendix 2 loads equal the FEA load estimate on both reference flanges,
checks HG = Hp, f >= 1, Bsc >= 1 and XH <= 2, and prints the hand calculation against
the FEA on the same loads (bolt load W at bolt-up, Wo in operation, gasket reaction on a
band of width b at diameter G, no external loads). It also reproduces the owner's 18 inch
workbook case (`src/core/flange-axisymmetric/appendix2-workbook-18in-cl300-case.json`,
project identifiers removed, added with the owner's agreement; `--workbook-case <file>`
takes another): with the workbook options it matches all 56 listed values to 2e-15. With
the plain options the stresses move by 0.4 percent or less and J by up to 1.7 percent.

On the pinned metric NPS 18 Class 300 geometry (A 710, t 58.8 mm against the workbook's
711.2 and 60.45 mm), with the workbook's bore, pressure and allowables and no external
loads, gasket seating gives SH 76.9 MPa by hand against 72.4 / 69.3 MPa from the FEA
(sharp / fillet), and a ring rotation of 0.079 degrees by hand against 0.110 / 0.107
degrees. The FEA rotation is converged (0.1104 at 8 and 0.1107 at 16 elements across the
hub).

Hand calculation against FEA, placeholder inputs, plain options, 8 elements across the
hub (MPa and degrees; App 2 gives magnitudes, the FEA gives signed values):

| Flange | Case | SH hand / FEA sharp / FEA fillet | SR hand / FEA back face sharp / fillet | Rotation hand / FEA sharp / fillet |
|---|---|---|---|---|
| NPS 4 CL150 | seating | 141.4 / 109.3 / 94.0 | 130.7 / 109.4 / 71.0 | 0.061 / 0.112 / 0.106 |
| NPS 4 CL150 | operating | 55.9 / 45.0 / 39.5 | 51.6 / 36.4 / 22.1 | 0.024 / 0.043 / 0.041 |
| NPS 12 CL300 | seating | 104.1 / 98.1 / 91.0 | 91.5 / 76.1 / 47.3 | 0.088 / 0.119 / 0.114 |
| NPS 12 CL300 | operating | 90.9 / 85.5 / 79.8 | 79.9 / 53.4 / 30.6 | 0.076 / 0.114 / 0.110 |

The hand calculation is above the FEA for SH and SR, and its ring rotation J x KR is 25 to
45 percent below the FEA ring rotation. The FEA rotation is converged with mesh, and the
bolt-hole band explains only about 5 percent of it (solid ring against smeared band). ST
is not comparable directly: App 2 gives a tangential stress magnitude, while the FEA bore
hoop stress is compressive at the gasket face and small at the ring back.

### Independent equation check (not against the controlled edition)

On 16 Dec 2026 the owner asked for the equations to be checked without his ASME copy. This
is that check: it compares each equation with Appendix 2 and VIII-2 4.16 as published and
as Waters (Taylor Forge) theory derives them, and checks every constant that can be
derived. It is not a check against the owner's controlled edition, so the module keeps its
status `TRANSCRIBED_FROM_OWNER_WORKBOOK_NOT_VERIFIED_AGAINST_CONTROLLED_EDITION`.
`node scripts/flange-appendix2-equation-check.mjs` (PASS) runs the numeric parts.

Numeric checks:

- Every constant in Y, T and U (8.55246, 1.36136, 1.0472, 1.9448, 0.66845, 5.71690)
  comes from Poisson's ratio 0.3, ln 10 and pi/3, to the printed digits. The hand
  calculation's Y, T, U and Z satisfy the Waters identities Y = (1 - nu^2) U and
  T = (1 - nu^2)(K^2 - 1) U / ((1 - nu) + (1 + nu) K^2) to 2e-6 for K from 1.2 to 4.
- 52.14 in J is (180 / pi)(1 - nu^2), so J x KR is the ring rotation in degrees;
  0.0874 in I is 1 / (4 pi (1 - nu^2)) and 0.3846 in Moe is G / E = 1 / (2 (1 + nu)).
- The straight-hub values Appendix 2 quotes, F = 0.908920 and V = 0.550103, are the
  exact thin-shell values [3(1 - nu^2)]^(1/4) / sqrt(2) and 1 / (2F). The curve fits
  reach them within 1.9% (F) and 0.2% (V) on a long straight hub, and the two V fits meet
  within 0.8% at XH = 0.5 for g1/g0 from 1 to 5. A mistyped coefficient would break these.
- The workbook's bolt root areas equal pi/4 (D - 1.299038 / n)^2, the thread root
  diameter, within 0.23% in both tables. The UNC table's 1-5/8 and 1-7/8 inch values
  have no coarse-series pitch and are not checked.

Equation by equation (confidence is in the comparison, not in the edition):

| Equation | Result | Confidence |
|---|---|---|
| b0 = N/2, b = b0 up to 6 mm, else 2.5 sqrt(b0) mm; G | Matches App 2 Table 2-5.2 (facing 1a). The workbook's 0.5 sqrt(b0) inch form is the same rule in inches. | High |
| H, Hp, Wm1, Wm2, HD, HT, HG | Match App 2-3 and 2-5 | High |
| Am = max(Wm1 / Sb, Wm2 / Sa), Ab from the root diameter, seating W = (Am + Ab) Sa / 2 | Match App 2-5. The workbook's x2 on Sb is not in App 2 (default 1). | High |
| hD = R + g1/2, hT = (R + g1 + hG)/2, hG = (C - G)/2 | Match App 2 Table 2-6 for integral flanges | High |
| Operating Mo = MD + MT + MG, seating Mo = W hG | Match App 2-6 | High |
| K, Y, T, U, Z | Match the App 2 Figure 2-7.1 closed forms; derived above | High |
| h0, e = F/h0, d = U h0 g0^2 / V, L = (te + 1)/T + t^3/d | Match App 2-3 | High |
| F, V, f curve fits | Match the VIII-2 4.16 fits as published; checked as above. Tapered-hub values cannot be checked against the figures without the edition. This flange has g1/g0 = 4.42: confirm the fits' stated range covers it. | Medium-high |
| XH capped at 2 | The App 2 figures stop at h/h0 = 2, where the curves are flat | Medium |
| SH = f Mo / (L g1^2 B), SR = (4/3 te + 1) Mo / (L t^2 B), ST = Y Mo / (t^2 B) - Z SR | Match App 2-7. VIII-1 prints 1.33 for 4/3 (0.25% on the te term). App 2 also allows B1 = B + g0 in SH when B < 20 g1, which would lower SH; not used. | High |
| SH <= 1.5 Sf, SR and ST <= Sf, (SH + max(SR, ST))/2 <= Sf | Match App 2-8. App 2 also limits SH to 2.5 Sn when the neck is a different material; not modelled. | High |
| J = 52.14 V Mo / (L E g0^2 KI h0) <= 1, KI = 0.3 | Matches App 2-14. The code divides J by Bsc, as the workbook does; no effect when Bsc = 1, as here. | High (Bsc: medium) |
| Bs, Bs max = 2a + 6t/(m + 0.5), Bsc = max(sqrt(Bs / (2a + t)), 1) | Match VIII-2 4.16 and TEMA; not part of VIII-1 App 2 | Medium-high |
| Moe = 4 \|Me\| [I / (0.3846 Ip + I)] [hD / (C - 2 hD)] + Fa hD, with I and Ip | Match VIII-2 4.16 external loads (not part of VIII-1 App 2). Kab and Kcd are the rectangle torsion constants (Kcd is half of a 2C x D rectangle). | Medium-high |
| Fa + 4 \|Me\| / G added to Wm1 for Am only | A workbook choice, not App 2. The size of Me is used here and in Moe, so a negative moment cannot lower the result (owner decision, 2026-12-23; the workbook takes the sign as typed). Fa keeps its sign. It is the H part of an equivalent pressure and leaves out the gasket part. | Medium-low: confirm the intended method |
| Gasket m, y for spiral wound | Match Table 2-5.1 (carbon filler 2.5 / 69 MPa; stainless, Monel and nickel 3.0 / 69 MPa). That table is non-mandatory. | High |
| Ring thickness t includes the 2 mm raised face (Class 150 and 300) | Not settled by the published text checked here. Leaving it out (h unchanged) raises SR by about 8.5%, SA by about 6% and SH, ST and J by 1 to 3% on NPS 18 Class 300; every check still passes. The panel's raised face option (off by default) gives either reading. | Confirm convention |

Only the controlled edition can settle: allowable stresses and moduli (Section II
Part D), figure readings for tapered hubs, the stated range of the curve fits, any change
in the owner's edition, the raised face convention, and how external loads should enter.

One input was corrected. ASME B16.5 specifies stud bolts in the coarse series up to
1 inch and the 8-thread series from 1-1/8 inch up. The workbook's sheet labels its
thread series TEMA (the 8UN table) but its formula uses the UNC root area. The panel and
`workbookSourcedInputs` now default to the 8UN table; UNC stays selectable, and the
workbook regression case keeps the workbook's own value. NPS 18 Class 300, workbook
inputs and choices (24 bolts of 1-1/4 inch):

| Quantity | UNC (before) | 8UN (after) | Change |
|---|---|---|---|
| Root area per bolt | 0.890 in2 | 0.929 in2 | +4.4% |
| Bolt area Ab | 13,781 mm2 | 14,384 mm2 | +4.4% |
| Seating bolt load W | 1,452,763 N | 1,494,398 N | +2.9% |
| Seating SH / SR / ST / SA | 75.0 / 83.9 / 41.6 / 79.5 MPa | 77.2 / 86.3 / 42.8 / 81.8 MPa | +2.9% |
| Seating bolt stress | 72.9 MPa | 69.9 MPa | -4.2% |
| Operating bolt stress | 54.1 MPa | 51.8 MPa | -4.2% |
| Seating J | 0.259 | 0.267 | +2.9% |

Operating stresses and J do not change. All checks still pass.

### In the LAFEA workbench

The hand calculation is offered as an accessory panel of the LAFEA workbench,
"Flange Appendix 2 hand calculation" (`src/workspace/flange-appendix2/`), through the same
public accessory-panel seam (`lafea-workbench-accessory-panel/v1`) that the template
panel uses. It is UI composition only: it reads no workbench state, imports no document
and changes no solver, template, registry or release state. Mount it with
`mountLafeaFlangeAppendix2Workbench(root)`, or pass
`FLANGE_APPENDIX2_ACCESSORY_PANEL_DESCRIPTOR` in `accessoryPanels`. The standalone LAFEA
app entry (`src/lafea-app/main.js`) does not mount it yet, because that entry is held to
mounting the standalone controller without options by the stage 16 composition check.

The panel takes a pinned weld neck RF flange, the bore, P, Fa and Me, the input set
(placeholders or workbook-sourced), the thread series, the gasket type and the method
choices, and accepts typed values for the bolt root area, m, y, Sa, Sb, Sfa, Sfo, Eamb
and Eop. With the workbook input set, the flange material, bolting material, design
temperature (default 120 deg C) and ambient temperature (default 21 deg C) pick Sa, Sb,
Sfa, Sfo, Eamb and Eop
from the workbook tables; a typed value still wins, and a blank design temperature keeps
Sb, Sfo and Eop as placeholders. Every input is listed with its source: pinned B16.5 /
B16.20 row, PLACEHOLDER, owner workbook, or entered; a value nobody entered or picked says
"Starting value of this page". The design pressure P is required: the page opens with it
blank, says INPUT_REQUIRED and calculates nothing until it is entered. The flange yield Sy
is required for the NC-3658.3 moment check alone, which waits for it. An allowable or modulus
that the picked material's table does not give (above 800 deg F, or SA-193 B7 bolts over
2.5 in) is required too; it does not fall back to the placeholder. The line under each
box says where its value comes from, or what a typed value replaces. While any placeholder is in use the
results carry a PLACEHOLDER label. On NPS 18 Class 300 with the workbook set and both
temperatures entered, no placeholder is left.

**Print record** and **Download record** (2026-12-23) give one self-contained page: every input
with its value, origin and source, the drawing, each calculation step with its equation, values
and the clause to confirm it against, the checks with utilisation bars, the joint FEA with its
plots, and the numbered limits (`flange-record.js`, `flange-record-steps.js`). It waits for the
required inputs and the joint FEA. `npm run check:flange-page-ui` evaluates every printed equation
for all 128 flanges and compares it with the calculation.

The "Rigidity check" choice sets how J is checked: by default the panel runs the FEA ring
twist beside J for thick hubs and uses the larger (see "Rigidity check" below); it can
also run it for every flange, or show the hand J only. The J row then names both values,
each condition shows the FEA ring twist under the hand rotation, and a thick hub checked
by hand only shows "Pass by hand, FEA not run". The FEA takes about half a second.

"Leave the raised face out of ring thickness t" is off by default. Turned on, the hand
calculation uses t = tf - raised face height for Class 150 and 300, the input list names t
as "B16.5 tf less the 2 mm raised face" and a notice says so. On NPS 18 Class 300 with the
workbook-sourced inputs and P = 5.11 MPa (t 58.8 to 56.8 mm):

| Quantity (MPa unless noted), operating / seating | Off (t = tf) | On (t = tf - 2) | Change |
|---|---|---|---|
| SR | 101.8 / 119.5 | 110.4 / 129.6 | +8.4% |
| SA | 94.8 / 111.2 | 100.2 / 117.6 | +5.7% |
| SH | 87.8 / 103.0 | 90.0 / 105.6 | +2.6% |
| ST | 48.1 / 56.4 | 48.7 / 57.1 | +1.3% |
| Hand J, operating / seating | 0.304 / 0.357 | 0.312 / 0.366 | +2.6% |
| FEA J, operating / seating | 0.445 / 0.452 | 0.445 / 0.452 | none |

The same changes hold for both conditions and every check still passes. The FEA J does not
move: the FEA models the real ring, and its flexibility ratio scales the hand J it is
compared with, so the hand t cancels out.

`node scripts/flange-appendix2-ui-check.mjs` (PASS, a few seconds) mounts the panel through
the real workbench controller (only the DOM-heavy view is stubbed), sets the fields for
NPS 18 Class 300 with a 434.94 mm bore, P = 5.11 MPa and the workbook-sourced bolt and
gasket data, and checks that every shown stress, bolt stress, J and rotation equals the
direct hand calculation, that the placeholder and workbook labels are shown, that typed
values replace them, and that destroying the workbench removes the panel's listeners. It
also enters the owner's 18 inch case through the form: the panel equals the direct
calculation, and on the pinned metric geometry it gives stresses 1.6 to 7 percent and J
3 percent above the workbook's own values, from the geometry difference alone.
With the rigidity check on its default it also checks that the shown J is the larger of
the hand J and an independent FEA run, and that the FEA J governs on that thick hub.
It checks that the raised face option is off by default, and that with it off and on every
shown stress, bolt stress and J equals the direct hand calculation with t = tf and
t = tf - 2 mm, that SR rises and every check still passes.
It sets A-105 and B7M at 93 deg C and 70 deg F and checks that the panel's six allowables
and moduli equal the workbook's case to 1e-9 with no placeholder left, that the case's
stated 120 deg C and 21 deg C give the table values and pass every check, and that a blank design temperature leaves only Sb, Sfo
and Eop as placeholders.

## Ring rotation: FEA against the Appendix 2 rigidity index

For NPS 18 Class 300 with the owner's workbook inputs, the FEA turns the ring about 40%
more than the hand calculation at gasket seating (0.110 degrees against J x KR = 0.079
degrees). `node scripts/flange-appendix2-rotation-study.mjs` reproduces the numbers below.
It is a study, printed and not gated. No solver change was made or needed.

How each side measures rotation.

- The hand calculation (Waters / Taylor Forge theory behind Appendix 2) treats the ring
  as a rigid cross-section on a thin-shell hub. Its rotation is the angle the section
  twists, which is what strains the ring in hoop.
- The FEA result reports a two-point slope of the ring back face, from the hub outer
  radius to the OD. That includes local bending of the ring between the hub and the
  bolt circle.
- The study also measures a least-squares ring twist (slope of radial displacement
  through the ring thickness, the theory's definition) and a rigid-body fit.

Results (4 elements across the hub, sharp corner, degrees):

| Model | App 2 | FEA 2 point | FEA twist | 2 point / App 2 | twist / App 2 |
| --- | --- | --- | --- | --- | --- |
| Smeared bolt-hole band | 0.0788 | 0.1097 | 0.0999 | 1.39 | 1.27 |
| Solid ring | 0.0788 | 0.1038 | 0.0957 | 1.32 | 1.21 |

The measure explains about 10% of the gap and the bolt holes about 5%. With a solid ring
and the theory's own measure the FEA is still about 21% above the hand calculation.

Hub replaced by a uniform cylinder of thickness g (solid ring, t = 58.8 mm):

| g (mm) | g / t | App 2 | FEA twist | twist / App 2 |
| --- | --- | --- | --- | --- |
| 11.0 (pipe wall) | 0.19 | 0.365 | 0.327 | 0.90 |
| 20 | 0.34 | 0.205 | 0.208 | 1.02 |
| 30 | 0.51 | 0.107 | 0.134 | 1.26 |
| 40 | 0.68 | 0.061 | 0.092 | 1.52 |
| 49.0 (hub at ring) | 0.83 | 0.039 | 0.069 | 1.75 |

Cause. The thin-shell hub of the theory restrains the ring more than a thick hub really
does, because the theory leaves out the flexibility of the hub-to-ring junction and of
the hub through its thickness. For a thin hub the hand calculation matches the FEA or
is slightly conservative. Once the hub is more than about a third of the ring
thickness, the hand calculation under-predicts rotation, and the error grows with
hub thickness. This flange's hub is 0.83 of the ring thickness at the ring.

Other checks.

- An independent closed-form rigid ring on a semi-infinite thin cylinder gives 0.0486
  degrees for the g = 49 mm cylinder against 0.0463 from the Appendix 2 code path with
  placeholder loads, so the hand calculation implements the theory as published.
- CalculiX on the same NPS 18 Class 300 model (`flange-axisymmetric-calculix-crosscheck`)
  gives the same ring rotation to 0.000%, and doubling the mesh (8 to 16 elements across
  the hub) changes the two-point rotation from 0.1104 to 0.1107 degrees.

What it means for J. On heavy-hub flanges like this one, J from the hand calculation can
read low, so the rigidity check can pass where the ring actually turns more. With the
workbook's seating J of 0.26 (rotation 0.079 degrees) the FEA twist corresponds to about
J = 0.33 and the two-point slope to about J = 0.37, both still under 1.0 here.

### Rigidity check: the larger of the hand J and the FEA ring twist

The owner decided on 16 Dec 2026 that, for thick-hub flanges, the rigidity check shows
the FEA ring twist beside J and uses the larger of the two
(`src/core/flange-axisymmetric/appendix2-fea-rigidity.js`). The hand calculation itself
is unchanged.

- A hub counts as thick when g1 / t is above 1/3, where the sweep above crosses 1.0.
  Every pinned B16.5 weld neck flange checked so far is above it (about 0.66 to 1.0),
  so in practice the FEA runs for all of them.
- The FEA result now reports `ringTwistDeg` beside `ringRotationDeg`: the
  radius-weighted least-squares slope of radial displacement through the ring section,
  which is the rotation the hand calculation's J describes.
- The FEA runs a reference case: the hand calculation's loads with Fa = Me = 0 and one
  modulus (Eamb), on a 4-element mesh with the smeared bolt-hole band and a sharp hub
  corner (the placeholder fillet would lower the twist a little). Its twist over the
  reference J x KR is a flexibility ratio for each condition, and the FEA J is the
  actual hand J times that ratio. That is exact without external loads and with one
  modulus. With Fa or Me, it assumes they turn the ring in the same ratio as the flange
  moments, and the panel says so.
- `governingRigidity` gives each condition a state: PASS, FAIL, or FEA_NEEDED when a
  thick hub passes by hand but has no FEA value beside it.

NPS 18 Class 300 with the workbook inputs (pinned geometry, no external loads):

| Condition | Hand J | FEA J | FEA / hand | J used |
| --- | --- | --- | --- | --- |
| Operating | 0.159 | 0.232 | 1.46 | 0.232 (FEA) |
| Gasket seating | 0.263 | 0.333 | 1.27 | 0.333 (FEA) |

The operating ratio is higher than the seating one because pressure on the hub and the
end force add rotation that the hand calculation's moment does not carry the same way.

## Open items for the owner

1. Replace every placeholder above: the ASME values from the controlled copy and the
   design basis, the hub fillet radius from the drawing or purchase specification, and
   the torque, nut factor and scatter from the bolting procedure.
2. Confirm the Appendix 2 load equations against the controlled edition. An independent
   check without it is done (see "Independent equation check"); no equation error found.
3. Confirm against the controlled edition what that check could not settle: figure
   readings and the curve fits' range, the raised face in t (about 8.5% on SR; the panel now has an option for it, off by default),
   how external loads enter Am, Bsc in J, and which workbook choices (table above) to keep.
4. Supply the bore (pipe schedule) for the flanges you want analysed: the source has no
   usable bore for 72 of the 128 standard flanges, and for the rest it is the long neck
   ID, not necessarily your pipe.
5. Say whether the hand calculation panel should go into the standalone LAFEA app; that
   needs a change to the stage 16 composition check.
6. Decided 16 Dec 2026: the rigidity check uses the larger of the hand J and the FEA
   ring twist for thick-hub flanges (see "Ring rotation" above).
