# PV Elite 2012 sample, channel weld neck flange, 18.125 in bore

Result: **PASS**, 37 quantities, largest difference seating.SH +1.34%.

Written by `scripts/flange-validation-record.mjs` from the case table the published benchmark gates on. Do not edit by hand; run `npm run check:flange-validation-record` to confirm it matches the solver.

## 1. Source

- **Source:** Pressure Vessel Engineering, PV Elite 2012 heat exchanger calculation set (pveng.com), Ch. Flange Flng: 3
- **Detail:** PV Elite 2012 (January 2012), ASME VIII-1 2010 edition, 2011a addenda; pp. 11-15; https://www.pveng.com/wp-content/uploads/2016/06/HeatExchanger_Calcs.pdf
- **Confidence:** High: vendor-published output, every input and result printed; partition gasket folded into m and y
- **Moments and stresses compared:** as printed (the source applies Bsc)
- The source document is not stored in the repository.

## 2. Inputs

| Input | Description | Source | Unit | App, source unit | App (mm, N, MPa) | Match |
|---|---|---:|---|---:|---:|---|
| A | Flange outside diameter | 23.5 | in | 23.5 | 596.9 mm | same |
| B | Flange inside diameter (bore) | 18.125 | in | 18.125 | 460.375 mm | same |
| C | Bolt circle diameter | 21.75 | in | 21.75 | 552.45 mm | same |
| t | Flange (ring) thickness | 1.75 | in | 1.8125 | 46.0375 mm | differs, see assumptions |
| g0 | Hub thickness at small end | 0.1875 | in | 0.1875 | 4.7625 mm | same |
| g1 | Hub thickness at back of flange | 0.5625 | in | 0.5625 | 14.2875 mm | same |
| h | Hub length | 1.125 | in | 1.125 | 28.575 mm | same |
| corrosion | Corrosion allowance taken by the hand calculation | 0.0625 | in | 0.0625 | 1.5875 mm | same |
| boltCount | Number of bolts n | 16 | - | 16 | 16 | same |
| boltDia | Bolt nominal diameter a | 0.625 | in | 0.625 | 15.875 mm | same |
| Ab | Total bolt root area Ab | 3.232 | in² | 3.232 | 2085.16 mm² | same |
| gasketId | Gasket inside diameter | 18.125 | in | 18.125 | 460.375 mm | same |
| gasketOd | Gasket outside diameter | 19.125 | in | 19.125 | 485.775 mm | same |
| faceId | Facing inside diameter | 18.125 | in | 18.125 | 460.375 mm | same |
| faceOd | Facing outside diameter | 19.75 | in | 19.75 | 501.65 mm | same |
| b0 | Basic gasket seating width b0 (computed) |  |  |  | 6.35 mm | not printed by the source |
| G | Gasket load reaction diameter G (computed) |  |  |  | 473.075 mm | not printed by the source |
| m | Gasket factor m | 2.5 | - | 2.98478 | 2.98478 | differs, see assumptions |
| y | Gasket seating stress y | 2900 | psi | 3462.35 | 23.872 MPa | differs, see assumptions |
| P | Design pressure | 150 | psi | 150 | 1.03421 MPa | same |
| Fa | External axial force |  |  |  | 0 N | not printed by the source |
| Me | External moment |  |  |  | 0 N·m | not printed by the source |
| Sfo | Flange allowable stress, design | 17800 | psi | 17800 | 122.727 MPa | same |
| Sfa | Flange allowable stress, seating | 20000 | psi | 20000 | 137.895 MPa | same |
| Sb | Bolt allowable stress, design | 25000 | psi | 25000 | 172.369 MPa | same |
| Sa | Bolt allowable stress, seating | 25000 | psi | 25000 | 172.369 MPa | same |
| Eop | Flange modulus, design | 26000000 | psi | 26000000 | 179264 MPa | same |
| Eamb | Flange modulus, seating | 29400000 | psi | 29400000 | 202706 MPa | same |

## 3. Results

| Quantity | Source | App | Unit | Difference % | Tolerance % | Result |
|---|---:|---:|---|---:|---:|---|
| b, effective gasket seating width | 0.25 | 0.25 | in | 0.00 | 1.5 | PASS |
| G, gasket load reaction diameter | 18.625 | 18.625 | in | 0.00 | 1.5 | PASS |
| H, hydrostatic end force | 40867.1 | 40867.1 | lb | 0.00 | 1.5 | PASS |
| Hp, joint contact compression load | 13098.5 | 13098.5 | lb | 0.00 | 1.5 | PASS |
| HD, end force on the bore area | 39238 | 39238 | lb | 0.00 | 1.5 | PASS |
| HT, H less HD | 1629.09 | 1629.09 | lb | 0.00 | 1.5 | PASS |
| Wm1, bolt load, design | 53965.5 | 53965.5 | lb | 0.00 | 1.5 | PASS |
| Wm2, bolt load, seating | 50647.4 | 50647.3 | lb | 0.00 | 1.5 | PASS |
| Am, required bolt area | 2.159 | 2.15862 | in² | -0.02 | 1.5 | PASS |
| W, seating design bolt load | 67382.8 | 67382.8 | lb | 0.00 | 1.5 | PASS |
| hD, moment arm of HD | 1.5 | 1.5 | in | 0.00 | 1.5 | PASS |
| hT, moment arm of HT | 1.6562 | 1.65625 | in | 0.00 | 1.5 | PASS |
| hG, moment arm of HG | 1.5625 | 1.5625 | in | 0.00 | 1.5 | PASS |
| Bsc, bolt spacing factor | 1.1893 | 1.18929 | - | 0.00 | 1.5 | PASS |
| Mo, moment, design | 8129 | 8128.93 | ft·lb | 0.00 | 1.5 | PASS |
| Mo, moment, seating | 10435 | 10434.6 | ft·lb | 0.00 | 1.5 | PASS |
| K = A/B | 1.288 | 1.28767 | - | -0.03 | 1.5 | PASS |
| T | 1.803 | 1.80261 | - | -0.02 | 1.5 | PASS |
| U | 8.595 | 8.59523 | - | 0.00 | 1.5 | PASS |
| Y | 7.822 | 7.82168 | - | 0.00 | 1.5 | PASS |
| Z | 4.039 | 4.03906 | - | 0.00 | 1.5 | PASS |
| F | 0.736 | 0.734497 | - | -0.20 | 1.5 | PASS |
| V | 0.081 | 0.0801314 | - | -1.07 | 1.5 | PASS |
| f, hub stress correction factor | 2.93 | 2.95382 | - | +0.81 | 1.5 | PASS |
| L | 3.161 | 3.14401 | - | -0.54 | 1.5 | PASS |
| SH, hub longitudinal stress, design | 19821 | 20086.8 | psi | +1.34 | 1.5 | PASS |
| SR, radial stress, design | 1180.33 | 1185.03 | psi | +0.40 | 1.5 | PASS |
| ST, tangential stress, design | 8883.92 | 8864.95 | psi | -0.21 | 1.5 | PASS |
| SA, average stress, design | 14352.5 | 14475.9 | psi | +0.86 | 1.5 | PASS |
| SH, hub longitudinal stress, seating | 25442.9 | 25784.1 | psi | +1.34 | 1.5 | PASS |
| SR, radial stress, seating | 1515.11 | 1521.14 | psi | +0.40 | 1.5 | PASS |
| ST, tangential stress, seating | 11403.7 | 11379.3 | psi | -0.21 | 1.5 | PASS |
| SA, average stress, seating | 18423.3 | 18581.7 | psi | +0.86 | 1.5 | PASS |
| Bolt stress, design | 16697.3 | 16697.3 | psi | 0.00 | 1.5 | PASS |
| Bolt stress, seating | 15670.6 | 15670.6 | psi | 0.00 | 1.5 | PASS |
| J, rigidity index, design | 0.593 | 0.592129 | - | -0.15 | 1.5 | PASS |
| J, rigidity index, seating | 0.674 | 0.672177 | - | -0.27 | 1.5 | PASS |

## 4. Equations and basis

As computed by `src/core/flange-axisymmetric/appendix2-hand-calc.js`, with this case's values. B, g0, g1 and t are the corroded values (B + 2c, g0 − c, g1 − c, t − c). The basis column is the clause to confirm each equation against in a controlled edition: the equations were transcribed from the owner's workbook and have not been checked against one.

### Gasket

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| N | (min(gasket OD, facing OD) − max(gasket ID, facing ID)) / 2 | 12.7 | mm | ASME VIII-1 Mandatory Appendix 2, Table 2-5.2 (width N) |
| b0 | N / 2 (flat ring gasket on a raised face) | 6.35 | mm | ASME VIII-1 Mandatory Appendix 2, Table 2-5.2, facing sketch 1a |
| b | b0 when b0 ≤ narrowGasketLimit; else 0.5·√(b0/25.4)·25.4 (INCH_FORM, the inch rule 0.5√b0) or 2.5√b0 (SI_2_5) | 6.35 | mm | ASME VIII-1 Mandatory Appendix 2, 2-5(c)(1) and Table 2-5.2 |
| G | mean contact diameter when b0 ≤ narrowGasketLimit; else contact OD − 2b | 473.075 | mm | ASME VIII-1 Mandatory Appendix 2, 2-3 (definition of G) |

### Bolt loads

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| H | (π/4)·G²·P | 181786 | N | ASME VIII-1 Mandatory Appendix 2, 2-3 and 2-5(c) |
| Hp | 2b·π·G·m·P | 58264.8 | N | ASME VIII-1 Mandatory Appendix 2, 2-3 and 2-5(c) |
| HD | (π/4)·B²·P | 174539 | N | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| HT | H − HD | 7246.54 | N | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| Wm1 | H + Hp | 240051 | N | ASME VIII-1 Mandatory Appendix 2, 2-5(c)(1) |
| HG | Wm1 − H | 58264.8 | N | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| Wm2 | π·b·G·y | 225291 | N | ASME VIII-1 Mandatory Appendix 2, 2-5(c)(2) |
| Am | max((Wm1 + Fa + 4000·\|Me\|/G) / Sb, Wm2 / Sa)  (the Fa, Me terms are the workbook's, with the size of Me) | 1392.66 | mm² | ASME VIII-1 Mandatory Appendix 2, 2-5(d); external loads: ASME VIII-2 4.16 |
| Ab | n × root area per bolt | 2085.16 | mm² | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| W | (Am + Ab)·Sa / 2 | 299733 | N | ASME VIII-1 Mandatory Appendix 2, 2-5(e) |

### Bolt spacing

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| Bs | C·sin(π/n) | 107.778 | mm | ASME VIII-2 4.16 (bolt spacing) |
| Bs,max | 2a + 6t / (m + 0.5) | 108.283 | mm | ASME VIII-2 4.16 (maximum bolt spacing) |
| Bsc | max(√(Bs / (2a + t)), 1); multiplies MD, MT, MG and seating Mo, divides J | 1.18929 | - | ASME VIII-2 4.16 (bolt spacing correction factor); Appendix 2 has none |

### Moment arms

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| R | (C − B)/2 − g1 | 31.75 | mm | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| hD | R + g1/2 | 38.1 | mm | ASME VIII-1 Mandatory Appendix 2, Table 2-6 (integral flanges) |
| hT | (R + g1 + hG)/2 | 42.0687 | mm | ASME VIII-1 Mandatory Appendix 2, Table 2-6 (integral flanges) |
| hG | (C − G)/2 | 39.6875 | mm | ASME VIII-1 Mandatory Appendix 2, Table 2-6 |

### Moments

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| MD | HD·hD·Bsc | 7908701 | N·mm | ASME VIII-1 Mandatory Appendix 2, 2-6 |
| MT | HT·hT·Bsc | 362558 | N·mm | ASME VIII-1 Mandatory Appendix 2, 2-6 |
| MG | HG·hG·Bsc | 2750091 | N·mm | ASME VIII-1 Mandatory Appendix 2, 2-6 |
| Moe | 4000·\|Me\|·(I / (0.3846·Ip + I))·(hD / (C − 2hD)) + Fa·hD | 0 | N·mm | ASME VIII-2 4.16 (external moment term) |
| Mo, design | MD + MT + MG + Moe | 11021349 | N·mm | ASME VIII-1 Mandatory Appendix 2, 2-6 |
| Mo, seating | W·hG·Bsc | 14147376 | N·mm | ASME VIII-1 Mandatory Appendix 2, 2-6 |

### Shape factors

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| K | A / B | 1.28767 | - | ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.1 |
| T | (K²(1 + 8.55246·log10 K) − 1) / ((1.0472 + 1.9448K²)(K − 1)) | 1.80261 | - | ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.1 (equation form) |
| U | (K²(1 + 8.55246·log10 K) − 1) / (1.36136(K² − 1)(K − 1)) | 8.59523 | - | ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.1 (equation form) |
| Y | (0.66845 + 5.7169·K²·log10 K / (K² − 1)) / (K − 1) | 7.82168 | - | ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.1 (equation form) |
| Z | (K² + 1) / (K² − 1) | 4.03906 | - | ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.1 (equation form) |
| h0 | √(B·g0) | 38.3637 | mm | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| XG | g1 / g0 | 4 | - | ASME VIII-2 4.16 (flange factors in equation form) |
| XH | min(h / h0, 2)  (the cap at 2 is the workbook's) | 0.744845 | - | ASME VIII-2 4.16 (flange factors in equation form) |
| F | VIII-2 curve fit in ln XG, ln XH (integralHubFactors) | 0.734497 | - | ASME VIII-2 4.16; ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.2 |
| V | VIII-2 curve fit, V1 for XH ≤ 0.5 else V2 | 0.0801314 | - | ASME VIII-2 4.16; ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.3 |
| f | max(VIII-2 curve fit, 1) | 2.95382 | - | ASME VIII-2 4.16; ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.6 |
| e | F / h0 | 0.0191456 | 1/mm | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| d | U·g0²·h0 / V | 41482.3 | mm³ | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| L | (t·e + 1)/T + t³/d | 3.14401 | - | ASME VIII-1 Mandatory Appendix 2, 2-3 |

### Stresses (M = Mo, design or seating)

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| SH | f·M / (L·g1²·B) | 138.494 design, 177.775 seating | MPa | ASME VIII-1 Mandatory Appendix 2, 2-7 |
| SR | ((4/3)·t·e + 1)·M / (L·t²·B) | 8.17047 design, 10.4879 seating | MPa | ASME VIII-1 Mandatory Appendix 2, 2-7 (prints 1.33) |
| ST | Y·M / (t²·B) − Z·SR | 61.1217 design, 78.4578 seating | MPa | ASME VIII-1 Mandatory Appendix 2, 2-7 |
| SA | (SH + max(SR, ST)) / 2 | 99.8077 design, 128.117 seating | MPa | ASME VIII-1 Mandatory Appendix 2, 2-8 |
| Bolt stress | Wm1 / Ab (design), Wm2 / Ab (seating) | 115.124 design, 108.045 seating | MPa | workbook check, compared with Sb and Sa |

### Rigidity

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| I | 0.0874·L·g0²·h0·B / V | 614748 | mm⁴ | ASME VIII-2 4.16 (flange moment of inertia) |
| Ip | polar moment of the ring and hub rectangles (Kab + Kcd) | 1149942 | mm⁴ | ASME VIII-2 4.16 (flange moment of inertia) |
| J | 52.14·V·M / (Bsc·L·E·g0²·KR·h0), KR = 0.3 | 0.592129 design, 0.672177 seating | - | ASME VIII-1 Mandatory Appendix 2, 2-14 |

### Acceptance

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| SH | ≤ 1.5·Sf |  |  | ASME VIII-1 Mandatory Appendix 2, 2-8 |
| SR, ST, SA | ≤ Sf |  |  | ASME VIII-1 Mandatory Appendix 2, 2-8 |
| Bolt stress | ≤ Sb (design), ≤ Sa (seating) |  |  | workbook check |
| J | ≤ 1 |  |  | ASME VIII-1 Mandatory Appendix 2, 2-14 |

## 5. Assumptions

For this case:

- Pass-partition gasket (length 18.125 in, width bPart 0.1565 in, mPart 2.5, yPart 2900 psi): the hand calculation has no term for it, so m and y are multiplied by k = 1 + lp bPart / (b pi G) = 1.19391, which reproduces the printed Hp and Wm2 exactly.
- PV Elite does not take the 0.0625 in corrosion allowance off t, so t is entered as 1.8125 in (the hand calculation takes the allowance off t).
- Bolt root area per bolt is the printed Ab (3.232 in2) over 16 bolts (5/8 in UNC).
- This PV Elite version prints moments and stresses with the bolt spacing factor Bsc applied (1.1893), so they are compared as printed.

For every case:

- The hand calculation takes the corrosion allowance off t, g0 and g1 and adds it to B. A source that does not corrode t is entered with t plus the allowance; the case notes say where.
- Appendix 2 has no bolt spacing factor; the hand calculation applies the VIII-2 factor Bsc. Moments and stresses are compared after dividing by Bsc, except where the source printed them with Bsc applied. J is the same either way.
- The benchmark runs with effectiveWidth INCH_FORM (b = 0.5√b0 in inches), the form these sources use; the app default is SI_2_5.
- The equations were transcribed from the owner's flange workbook (status TRANSCRIBED_FROM_OWNER_WORKBOOK_NOT_VERIFIED_AGAINST_CONTROLLED_EDITION). Matching a published case shows the app reproduces that software; it does not confirm the equations against a controlled ASME edition.

## Versions

- `src/core/flange-axisymmetric/appendix2-hand-calc.js` sha256 `e067b92856391228ae9f7a1137ead83c532b985856bdeee89f2d2223395217e6`
- `scripts/lib/flange-appendix2-published-cases.mjs` sha256 `f2e9cf8c0d44a7b7a291ecdad73f4f3591e853ea4ed005d8ea96ba244d862c1a`
- `scripts/flange-validation-record.mjs` sha256 `df1f98dcd532dc7bf5d8f61c307a7d80be512f6f2f3c3f9300de4016995e74dd`
