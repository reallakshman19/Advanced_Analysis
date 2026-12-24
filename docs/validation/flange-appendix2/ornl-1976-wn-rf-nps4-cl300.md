# ORNL 1976 Table 14, WN-RF-NPS4-CL300

Result: **PASS**, 1 quantities, largest difference controlling.HR +6.21%.

Written by `scripts/flange-validation-record.mjs` from the case table the published benchmark gates on. Do not edit by hand; run `npm run check:flange-validation-record` to confirm it matches the solver.

## 1. Source

- **Source:** ORNL/Sub/2913-3 (1976), Table 14, osti.gov
- **Detail:** Rodabaugh and Moore, ORNL/Sub/2913-3 (1976), Table 14, read from OCR text on osti.gov
- **Confidence:** Low: OCR text, hub wall and stress definition assumed, 1976 dimensions not used
- **Moments and stresses compared:** hand values divided by Bsc (the source has none)
- The source document is not stored in the repository.

## 2. Inputs

| Input | Description | Source | Unit | App, source unit | App (mm, N, MPa) | Match |
|---|---|---:|---|---:|---:|---|
| A | Flange outside diameter |  |  |  | 255 mm | not printed by the source |
| B | Flange inside diameter (bore) |  |  |  | 95.25 mm | not printed by the source |
| C | Bolt circle diameter |  |  |  | 200 mm | not printed by the source |
| t | Flange (ring) thickness |  |  |  | 30.2 mm | not printed by the source |
| g0 | Hub thickness at small end |  |  |  | 9.525 mm | not printed by the source |
| g1 | Hub thickness at back of flange |  |  |  | 25.375 mm | not printed by the source |
| h | Hub length |  |  |  | 53.8 mm | not printed by the source |
| corrosion | Corrosion allowance taken by the hand calculation |  |  |  | 0 mm | not printed by the source |
| boltCount | Number of bolts n |  |  |  | 8 | not printed by the source |
| boltDia | Bolt nominal diameter a |  |  |  | 19.05 mm | not printed by the source |
| Ab | Total bolt root area Ab |  |  |  | 1558.71 mm² | not printed by the source |
| gasketId | Gasket inside diameter | 114.3 | mm | 114.3 | 114.3 mm | same |
| gasketOd | Gasket outside diameter |  |  |  | 157.2 mm | not printed by the source |
| faceId | Facing inside diameter |  |  |  | 114.3 mm | not printed by the source |
| faceOd | Facing outside diameter |  |  |  | 157.2 mm | not printed by the source |
| b0 | Basic gasket seating width b0 (computed) |  |  |  | 10.725 mm | not printed by the source |
| G | Gasket load reaction diameter G (computed) |  |  |  | 140.695 mm | not printed by the source |
| m | Gasket factor m | 2.75 | - | 2.75 | 2.75 | same |
| y | Gasket seating stress y | 3700 | psi | 3700 | 25.5106 MPa | same |
| P | Design pressure | 720 | psi | 720 | 4.96423 MPa | same |
| Fa | External axial force |  |  |  | 0 N | not printed by the source |
| Me | External moment |  |  |  | 0 N·m | not printed by the source |
| Sfo | Flange allowable stress, design |  |  |  | 240.972 MPa | not printed by the source |
| Sfa | Flange allowable stress, seating |  |  |  | 240.972 MPa | not printed by the source |
| Sb | Bolt allowable stress, design | 25000 | psi | 25000 | 172.369 MPa | same |
| Sa | Bolt allowable stress, seating |  |  |  | 172.369 MPa | not printed by the source |
| Eop | Flange modulus, design |  |  |  | 206843 MPa | not printed by the source |
| Eamb | Flange modulus, seating |  |  |  | 206843 MPa | not printed by the source |

## 3. Results

| Quantity | Source | App | Unit | Difference % | Tolerance % | Result |
|---|---:|---:|---|---:|---:|---|
| Controlling stress (SH + SR)/2, larger of design and seating | 10800 | 11470.7 | psi | +6.21 | 10 | PASS |

## 4. Equations and basis

As computed by `src/core/flange-axisymmetric/appendix2-hand-calc.js`, with this case's values. B, g0, g1 and t are the corroded values (B + 2c, g0 − c, g1 − c, t − c). The basis column is the clause to confirm each equation against in a controlled edition: the equations were transcribed from the owner's workbook and have not been checked against one.

### Gasket

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| N | (min(gasket OD, facing OD) − max(gasket ID, facing ID)) / 2 | 21.45 | mm | ASME VIII-1 Mandatory Appendix 2, Table 2-5.2 (width N) |
| b0 | N / 2 (flat ring gasket on a raised face) | 10.725 | mm | ASME VIII-1 Mandatory Appendix 2, Table 2-5.2, facing sketch 1a |
| b | b0 when b0 ≤ narrowGasketLimit; else 0.5·√(b0/25.4)·25.4 (INCH_FORM, the inch rule 0.5√b0) or 2.5√b0 (SI_2_5) | 8.2525 | mm | ASME VIII-1 Mandatory Appendix 2, 2-5(c)(1) and Table 2-5.2 |
| G | mean contact diameter when b0 ≤ narrowGasketLimit; else contact OD − 2b | 140.695 | mm | ASME VIII-1 Mandatory Appendix 2, 2-3 (definition of G) |

### Bolt loads

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| H | (π/4)·G²·P | 77178.9 | N | ASME VIII-1 Mandatory Appendix 2, 2-3 and 2-5(c) |
| Hp | 2b·π·G·m·P | 99592.9 | N | ASME VIII-1 Mandatory Appendix 2, 2-3 and 2-5(c) |
| HD | (π/4)·B²·P | 35373 | N | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| HT | H − HD | 41806 | N | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| Wm1 | H + Hp | 176772 | N | ASME VIII-1 Mandatory Appendix 2, 2-5(c)(1) |
| HG | Wm1 − H | 99592.9 | N | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| Wm2 | π·b·G·y | 93053.9 | N | ASME VIII-1 Mandatory Appendix 2, 2-5(c)(2) |
| Am | max((Wm1 + Fa + 4000·\|Me\|/G) / Sb, Wm2 / Sa)  (the Fa, Me terms are the workbook's, with the size of Me) | 1025.54 | mm² | ASME VIII-1 Mandatory Appendix 2, 2-5(d); external loads: ASME VIII-2 4.16 |
| Ab | n × root area per bolt | 1558.71 | mm² | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| W | (Am + Ab)·Sa / 2 | 222722 | N | ASME VIII-1 Mandatory Appendix 2, 2-5(e) |

### Bolt spacing

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| Bs | C·sin(π/n) | 76.5367 | mm | ASME VIII-2 4.16 (bolt spacing) |
| Bs,max | 2a + 6t / (m + 0.5) | 93.8538 | mm | ASME VIII-2 4.16 (maximum bolt spacing) |
| Bsc | max(√(Bs / (2a + t)), 1); multiplies MD, MT, MG and seating Mo, divides J | 1.05858 | - | ASME VIII-2 4.16 (bolt spacing correction factor); Appendix 2 has none |

### Moment arms

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| R | (C − B)/2 − g1 | 27 | mm | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| hD | R + g1/2 | 39.6875 | mm | ASME VIII-1 Mandatory Appendix 2, Table 2-6 (integral flanges) |
| hT | (R + g1 + hG)/2 | 41.0137 | mm | ASME VIII-1 Mandatory Appendix 2, Table 2-6 (integral flanges) |
| hG | (C − G)/2 | 29.6525 | mm | ASME VIII-1 Mandatory Appendix 2, Table 2-6 |

### Moments

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| MD | HD·hD·Bsc | 1486105 | N·mm | ASME VIII-1 Mandatory Appendix 2, 2-6 |
| MT | HT·hT·Bsc | 1815065 | N·mm | ASME VIII-1 Mandatory Appendix 2, 2-6 |
| MG | HG·hG·Bsc | 3126180 | N·mm | ASME VIII-1 Mandatory Appendix 2, 2-6 |
| Moe | 4000·\|Me\|·(I / (0.3846·Ip + I))·(hD / (C − 2hD)) + Fa·hD | 0 | N·mm | ASME VIII-2 4.16 (external moment term) |
| Mo, design | MD + MT + MG + Moe | 6427350 | N·mm | ASME VIII-1 Mandatory Appendix 2, 2-6 |
| Mo, seating | W·hG·Bsc | 6991160 | N·mm | ASME VIII-1 Mandatory Appendix 2, 2-6 |

### Shape factors

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| K | A / B | 2.67717 | - | ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.1 |
| T | (K²(1 + 8.55246·log10 K) − 1) / ((1.0472 + 1.9448K²)(K − 1)) | 1.2884 | - | ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.1 (equation form) |
| U | (K²(1 + 8.55246·log10 K) − 1) / (1.36136(K² − 1)(K − 1)) | 2.29971 | - | ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.1 (equation form) |
| Y | (0.66845 + 5.7169·K²·log10 K / (K² − 1)) / (K − 1) | 2.09274 | - | ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.1 (equation form) |
| Z | (K² + 1) / (K² − 1) | 1.3243 | - | ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.1 (equation form) |
| h0 | √(B·g0) | 30.1207 | mm | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| XG | g1 / g0 | 2.66404 | - | ASME VIII-2 4.16 (flange factors in equation form) |
| XH | min(h / h0, 2)  (the cap at 2 is the workbook's) | 1.78615 | - | ASME VIII-2 4.16 (flange factors in equation form) |
| F | VIII-2 curve fit in ln XG, ln XH (integralHubFactors) | 0.620681 | - | ASME VIII-2 4.16; ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.2 |
| V | VIII-2 curve fit, V1 for XH ≤ 0.5 else V2 | 0.0686863 | - | ASME VIII-2 4.16; ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.3 |
| f | max(VIII-2 curve fit, 1) | 1 | - | ASME VIII-2 4.16; ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.6 |
| e | F / h0 | 0.0206065 | 1/mm | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| d | U·g0²·h0 / V | 91495.2 | mm³ | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| L | (t·e + 1)/T + t³/d | 1.56021 | - | ASME VIII-1 Mandatory Appendix 2, 2-3 |

### Stresses (M = Mo, design or seating)

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| SH | f·M / (L·g1²·B) | 67.1693 design, 73.0614 seating | MPa | ASME VIII-1 Mandatory Appendix 2, 2-7 |
| SR | ((4/3)·t·e + 1)·M / (L·t²·B) | 86.7685 design, 94.3798 seating | MPa | ASME VIII-1 Mandatory Appendix 2, 2-7 (prints 1.33) |
| ST | Y·M / (t²·B) − Z·SR | 39.9278 design, 43.4302 seating | MPa | ASME VIII-1 Mandatory Appendix 2, 2-7 |
| SA | (SH + max(SR, ST)) / 2 | 76.9689 design, 83.7206 seating | MPa | ASME VIII-1 Mandatory Appendix 2, 2-8 |
| Bolt stress | Wm1 / Ab (design), Wm2 / Ab (seating) | 113.409 design, 59.6995 seating | MPa | workbook check, compared with Sb and Sa |

### Rigidity

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| I | 0.0874·L·g0²·h0·B / V | 516756 | mm⁴ | ASME VIII-2 4.16 (flange moment of inertia) |
| Ip | polar moment of the ring and hub rectangles (Kab + Kcd) | 644519 | mm⁴ | ASME VIII-2 4.16 (flange moment of inertia) |
| J | 52.14·V·M / (Bsc·L·E·g0²·KR·h0), KR = 0.3 | 0.082188 design, 0.0893975 seating | - | ASME VIII-1 Mandatory Appendix 2, 2-14 |

### Acceptance

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| SH | ≤ 1.5·Sf |  |  | ASME VIII-1 Mandatory Appendix 2, 2-8 |
| SR, ST, SA | ≤ Sf |  |  | ASME VIII-1 Mandatory Appendix 2, 2-8 |
| Bolt stress | ≤ Sb (design), ≤ Sa (seating) |  |  | workbook check |
| J | ≤ 1 |  |  | ASME VIII-1 Mandatory Appendix 2, 2-14 |

## 5. Assumptions

For this case:

- Flange dimensions from the pinned B16.5 row (today's edition), not the 1976 dimensions.
- Bore = pipe OD less two standard walls (0.375 in); gasket from the pipe OD to the raised face.
- Controlling stress taken as (SH + SR)/2, the larger of operating and seating, after dividing by Bsc.
- Allowables are placeholders (34,950 psi, bolts 25,000 psi); E = 30e6 psi.

For every case:

- The hand calculation takes the corrosion allowance off t, g0 and g1 and adds it to B. A source that does not corrode t is entered with t plus the allowance; the case notes say where.
- Appendix 2 has no bolt spacing factor; the hand calculation applies the VIII-2 factor Bsc. Moments and stresses are compared after dividing by Bsc, except where the source printed them with Bsc applied. J is the same either way.
- The benchmark runs with effectiveWidth INCH_FORM (b = 0.5√b0 in inches), the form these sources use; the app default is SI_2_5.
- The equations were transcribed from the owner's flange workbook (status TRANSCRIBED_FROM_OWNER_WORKBOOK_NOT_VERIFIED_AGAINST_CONTROLLED_EDITION). Matching a published case shows the app reproduces that software; it does not confirm the equations against a controlled ASME edition.

## Versions

- `src/core/flange-axisymmetric/appendix2-hand-calc.js` sha256 `e067b92856391228ae9f7a1137ead83c532b985856bdeee89f2d2223395217e6`
- `scripts/lib/flange-appendix2-published-cases.mjs` sha256 `f2e9cf8c0d44a7b7a291ecdad73f4f3591e853ea4ed005d8ea96ba244d862c1a`
- `scripts/flange-validation-record.mjs` sha256 `df1f98dcd532dc7bf5d8f61c307a7d80be512f6f2f3c3f9300de4016995e74dd`
