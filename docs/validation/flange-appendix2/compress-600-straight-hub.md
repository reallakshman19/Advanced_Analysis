# COMPRESS sample, 600# straight hub weld neck, 24 in bore

Result: **PASS**, 29 quantities, largest difference factors.F -1.19%.

Written by `scripts/flange-validation-record.mjs` from the case table the published benchmark gates on. Do not edit by hand; run `npm run check:flange-validation-record` to confirm it matches the solver.

## 1. Source

- **Source:** Codeware COMPRESS sample report, published on lcec.com
- **Detail:** COMPRESS 2016 Build 7600, ASME VIII-1 2015; Standard HB Flange 600#, p. 42/183; https://www.lcec.com/objects/catalog/product/extras/110420_5.pdf
- **Confidence:** High: every input and result is printed
- **Moments and stresses compared:** hand values divided by Bsc (the source has none)
- The source document is not stored in the repository.

## 2. Inputs

| Input | Description | Source | Unit | App, source unit | App (mm, N, MPa) | Match |
|---|---|---:|---|---:|---:|---|
| A | Flange outside diameter | 37 | in | 37 | 939.8 mm | same |
| B | Flange inside diameter (bore) | 24 | in | 24.25 | 615.95 mm | differs, see assumptions |
| C | Bolt circle diameter | 33 | in | 33 | 838.2 mm | same |
| t | Flange (ring) thickness | 4 | in | 4 | 101.6 mm | same |
| g0 | Hub thickness at small end | 3.03 | in | 2.905 | 73.787 mm | differs, see assumptions |
| g1 | Hub thickness at back of flange | 3.03 | in | 2.905 | 73.787 mm | differs, see assumptions |
| h | Hub length | 6 | in | 6 | 152.4 mm | same |
| corrosion | Corrosion allowance taken by the hand calculation | 0.125 | in | 0 | 0 mm | differs, see assumptions |
| boltCount | Number of bolts n | 24 | - | 24 | 24 | same |
| boltDia | Bolt nominal diameter a | 1.5 | in | 1.5 | 38.1 mm | same |
| Ab | Total bolt root area Ab | 33.72 | in² | 33.72 | 21754.8 mm² | same |
| gasketId | Gasket inside diameter | 27 | in | 27 | 685.8 mm | same |
| gasketOd | Gasket outside diameter | 29.5 | in | 29.5 | 749.3 mm | same |
| faceId | Facing inside diameter |  |  |  | 685.8 mm | not printed by the source |
| faceOd | Facing outside diameter |  |  |  | 749.3 mm | not printed by the source |
| b0 | Basic gasket seating width b0 (computed) |  |  |  | 15.875 mm | not printed by the source |
| G | Gasket load reaction diameter G (computed) |  |  |  | 729.22 mm | not printed by the source |
| m | Gasket factor m | 2 | - | 2 | 2 | same |
| y | Gasket seating stress y | 2500 | psi | 2500 | 17.2369 MPa | same |
| P | Design pressure | 1067.68 | psi | 1067.68 | 7.36139 MPa | same |
| Fa | External axial force |  |  |  | 0 N | not printed by the source |
| Me | External moment |  |  |  | 0 N·m | not printed by the source |
| Sfo | Flange allowable stress, design | 17800 | psi | 17800 | 122.727 MPa | same |
| Sfa | Flange allowable stress, seating | 20000 | psi | 20000 | 137.895 MPa | same |
| Sb | Bolt allowable stress, design | 25000 | psi | 25000 | 172.369 MPa | same |
| Sa | Bolt allowable stress, seating | 25000 | psi | 25000 | 172.369 MPa | same |
| Eop | Flange modulus, design | 25850000 | psi | 25850000 | 178229 MPa | same |
| Eamb | Flange modulus, seating | 29200000 | psi | 29200000 | 201327 MPa | same |

## 3. Results

| Quantity | Source | App | Unit | Difference % | Tolerance % | Result |
|---|---:|---:|---|---:|---:|---|
| b, effective gasket seating width | 0.3953 | 0.395285 | in | 0.00 | 1.5 | PASS |
| G, gasket load reaction diameter | 28.7094 | 28.7094 | in | 0.00 | 1.5 | PASS |
| Wm1, bolt load, design | 843001 | 843422 | lb | +0.05 | 1.5 | PASS |
| Wm2, bolt load, seating | 89088.3 | 89130.1 | lb | +0.05 | 1.5 | PASS |
| HD, end force on the bore area | 492873 | 493122 | lb | +0.05 | 1.5 | PASS |
| HT, H less HD | 197939 | 198040 | lb | +0.05 | 1.5 | PASS |
| HG, gasket load | 152189 | 152260 | lb | +0.05 | 1.5 | PASS |
| hD, moment arm of HD | 2.9225 | 2.9225 | in | 0.00 | 1.5 | PASS |
| hT, moment arm of HT | 3.2602 | 3.26014 | in | 0.00 | 1.5 | PASS |
| hG, moment arm of HG | 2.1453 | 2.14528 | in | 0.00 | 1.5 | PASS |
| Mo, moment, design | 2412222 | 2413430 | in·lb | +0.05 | 1.5 | PASS |
| Mo, moment, seating | 1808489 | 1808928 | in·lb | +0.02 | 1.5 | PASS |
| K = A/B | 1.5258 | 1.52577 | - | 0.00 | 1.5 | PASS |
| T | 1.6995 | 1.69951 | - | 0.00 | 1.5 | PASS |
| Z | 2.506 | 2.50604 | - | 0.00 | 1.5 | PASS |
| Y | 4.7689 | 4.7689 | - | 0.00 | 1.5 | PASS |
| U | 5.2405 | 5.24054 | - | 0.00 | 1.5 | PASS |
| F | 0.9089 | 0.89805 | - | -1.19 | 1.5 | PASS |
| V | 0.5501 | 0.552896 | - | +0.51 | 1.5 | PASS |
| f, hub stress correction factor | 1 | 1 | - | 0.00 | 1.5 | PASS |
| L | 0.9381 | 0.935566 | - | -0.27 | 1.5 | PASS |
| SH, hub longitudinal stress, design | 12565 | 12605.4 | psi | +0.32 | 1.5 | PASS |
| SR, radial stress, design | 10445 | 10442.6 | psi | -0.02 | 1.5 | PASS |
| ST, tangential stress, design | 3473 | 3493.84 | psi | +0.60 | 1.5 | PASS |
| SH, hub longitudinal stress, seating | 9420 | 9448.06 | psi | +0.30 | 1.5 | PASS |
| SR, radial stress, seating | 7831 | 7826.99 | psi | -0.05 | 1.5 | PASS |
| ST, tangential stress, seating | 2604 | 2618.72 | psi | +0.57 | 1.5 | PASS |
| J, rigidity index, design | 0.1343 | 0.135385 | - | +0.81 | 1.5 | PASS |
| J, rigidity index, seating | 0.0891 | 0.089833 | - | +0.82 | 1.5 | PASS |

## 4. Equations and basis

As computed by `src/core/flange-axisymmetric/appendix2-hand-calc.js`, with this case's values. B, g0, g1 and t are the corroded values (B + 2c, g0 − c, g1 − c, t − c). The basis column is the clause to confirm each equation against in a controlled edition: the equations were transcribed from the owner's workbook and have not been checked against one.

### Gasket

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| N | (min(gasket OD, facing OD) − max(gasket ID, facing ID)) / 2 | 31.75 | mm | ASME VIII-1 Mandatory Appendix 2, Table 2-5.2 (width N) |
| b0 | N / 2 (flat ring gasket on a raised face) | 15.875 | mm | ASME VIII-1 Mandatory Appendix 2, Table 2-5.2, facing sketch 1a |
| b | b0 when b0 ≤ narrowGasketLimit; else 0.5·√(b0/25.4)·25.4 (INCH_FORM, the inch rule 0.5√b0) or 2.5√b0 (SI_2_5) | 10.0402 | mm | ASME VIII-1 Mandatory Appendix 2, 2-5(c)(1) and Table 2-5.2 |
| G | mean contact diameter when b0 ≤ narrowGasketLimit; else contact OD − 2b | 729.22 | mm | ASME VIII-1 Mandatory Appendix 2, 2-3 (definition of G) |

### Bolt loads

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| H | (π/4)·G²·P | 3074444 | N | ASME VIII-1 Mandatory Appendix 2, 2-3 and 2-5(c) |
| Hp | 2b·π·G·m·P | 677286 | N | ASME VIII-1 Mandatory Appendix 2, 2-3 and 2-5(c) |
| HD | (π/4)·B²·P | 2193516 | N | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| HT | H − HD | 880927 | N | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| Wm1 | H + Hp | 3751730 | N | ASME VIII-1 Mandatory Appendix 2, 2-5(c)(1) |
| HG | Wm1 − H | 677286 | N | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| Wm2 | π·b·G·y | 396471 | N | ASME VIII-1 Mandatory Appendix 2, 2-5(c)(2) |
| Am | max((Wm1 + Fa + 4000·\|Me\|/G) / Sb, Wm2 / Sa)  (the Fa, Me terms are the workbook's, with the size of Me) | 21765.7 | mm² | ASME VIII-1 Mandatory Appendix 2, 2-5(d); external loads: ASME VIII-2 4.16 |
| Ab | n × root area per bolt | 21754.8 | mm² | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| W | (Am + Ab)·Sa / 2 | 3750790 | N | ASME VIII-1 Mandatory Appendix 2, 2-5(e) |

### Bolt spacing

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| Bs | C·sin(π/n) | 109.407 | mm | ASME VIII-2 4.16 (bolt spacing) |
| Bs,max | 2a + 6t / (m + 0.5) | 320.04 | mm | ASME VIII-2 4.16 (maximum bolt spacing) |
| Bsc | max(√(Bs / (2a + t)), 1); multiplies MD, MT, MG and seating Mo, divides J | 1 | - | ASME VIII-2 4.16 (bolt spacing correction factor); Appendix 2 has none |

### Moment arms

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| R | (C − B)/2 − g1 | 37.338 | mm | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| hD | R + g1/2 | 74.2315 | mm | ASME VIII-1 Mandatory Appendix 2, Table 2-6 (integral flanges) |
| hT | (R + g1 + hG)/2 | 82.8076 | mm | ASME VIII-1 Mandatory Appendix 2, Table 2-6 (integral flanges) |
| hG | (C − G)/2 | 54.4902 | mm | ASME VIII-1 Mandatory Appendix 2, Table 2-6 |

### Moments

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| MD | HD·hD·Bsc | 162828014 | N·mm | ASME VIII-1 Mandatory Appendix 2, 2-6 |
| MT | HT·hT·Bsc | 72947498 | N·mm | ASME VIII-1 Mandatory Appendix 2, 2-6 |
| MG | HG·hG·Bsc | 36905461 | N·mm | ASME VIII-1 Mandatory Appendix 2, 2-6 |
| Moe | 4000·\|Me\|·(I / (0.3846·Ip + I))·(hD / (C − 2hD)) + Fa·hD | 0 | N·mm | ASME VIII-2 4.16 (external moment term) |
| Mo, design | MD + MT + MG + Moe | 272680973 | N·mm | ASME VIII-1 Mandatory Appendix 2, 2-6 |
| Mo, seating | W·hG·Bsc | 204381428 | N·mm | ASME VIII-1 Mandatory Appendix 2, 2-6 |

### Shape factors

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| K | A / B | 1.52577 | - | ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.1 |
| T | (K²(1 + 8.55246·log10 K) − 1) / ((1.0472 + 1.9448K²)(K − 1)) | 1.69951 | - | ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.1 (equation form) |
| U | (K²(1 + 8.55246·log10 K) − 1) / (1.36136(K² − 1)(K − 1)) | 5.24054 | - | ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.1 (equation form) |
| Y | (0.66845 + 5.7169·K²·log10 K / (K² − 1)) / (K − 1) | 4.7689 | - | ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.1 (equation form) |
| Z | (K² + 1) / (K² − 1) | 2.50604 | - | ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.1 (equation form) |
| h0 | √(B·g0) | 213.188 | mm | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| XG | g1 / g0 | 1 | - | ASME VIII-2 4.16 (flange factors in equation form) |
| XH | min(h / h0, 2)  (the cap at 2 is the workbook's) | 0.714862 | - | ASME VIII-2 4.16 (flange factors in equation form) |
| F | VIII-2 curve fit in ln XG, ln XH (integralHubFactors) | 0.89805 | - | ASME VIII-2 4.16; ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.2 |
| V | VIII-2 curve fit, V1 for XH ≤ 0.5 else V2 | 0.552896 | - | ASME VIII-2 4.16; ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.3 |
| f | max(VIII-2 curve fit, 1) | 1 | - | ASME VIII-2 4.16; ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.6 |
| e | F / h0 | 0.00421248 | 1/mm | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| d | U·g0²·h0 / V | 11001562 | mm³ | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| L | (t·e + 1)/T + t³/d | 0.935566 | - | ASME VIII-1 Mandatory Appendix 2, 2-3 |

### Stresses (M = Mo, design or seating)

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| SH | f·M / (L·g1²·B) | 86.9111 design, 65.1421 seating | MPa | ASME VIII-1 Mandatory Appendix 2, 2-7 |
| SR | ((4/3)·t·e + 1)·M / (L·t²·B) | 71.9991 design, 53.9652 seating | MPa | ASME VIII-1 Mandatory Appendix 2, 2-7 (prints 1.33) |
| ST | Y·M / (t²·B) − Z·SR | 24.0892 design, 18.0555 seating | MPa | ASME VIII-1 Mandatory Appendix 2, 2-7 |
| SA | (SH + max(SR, ST)) / 2 | 79.4551 design, 59.5536 seating | MPa | ASME VIII-1 Mandatory Appendix 2, 2-8 |
| Bolt stress | Wm1 / Ab (design), Wm2 / Ab (seating) | 172.455 design, 18.2245 seating | MPa | workbook check, compared with Sb and Sa |

### Rigidity

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| I | 0.0874·L·g0²·h0·B / V | 105732929 | mm⁴ | ASME VIII-2 4.16 (flange moment of inertia) |
| Ip | polar moment of the ring and hub rectangles (Kab + Kcd) | 51816424 | mm⁴ | ASME VIII-2 4.16 (flange moment of inertia) |
| J | 52.14·V·M / (Bsc·L·E·g0²·KR·h0), KR = 0.3 | 0.135385 design, 0.089833 seating | - | ASME VIII-1 Mandatory Appendix 2, 2-14 |

### Acceptance

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| SH | ≤ 1.5·Sf |  |  | ASME VIII-1 Mandatory Appendix 2, 2-8 |
| SR, ST, SA | ≤ Sf |  |  | ASME VIII-1 Mandatory Appendix 2, 2-8 |
| Bolt stress | ≤ Sb (design), ≤ Sa (seating) |  |  | workbook check |
| J | ≤ 1 |  |  | ASME VIII-1 Mandatory Appendix 2, 2-14 |

## 5. Assumptions

For this case:

- Results at the MAWP (1067.68 psi) as printed.
- Corrosion 0.125 in is applied in the inputs (B grown, g0 = g1 reduced) and the hand calculation is given corrosion 0.
- Bolt root area per bolt is the printed Ab (33.72 in2) over 24 bolts.

For every case:

- The hand calculation takes the corrosion allowance off t, g0 and g1 and adds it to B. A source that does not corrode t is entered with t plus the allowance; the case notes say where.
- Appendix 2 has no bolt spacing factor; the hand calculation applies the VIII-2 factor Bsc. Moments and stresses are compared after dividing by Bsc, except where the source printed them with Bsc applied. J is the same either way.
- The benchmark runs with effectiveWidth INCH_FORM (b = 0.5√b0 in inches), the form these sources use; the app default is SI_2_5.
- The equations were transcribed from the owner's flange workbook (status TRANSCRIBED_FROM_OWNER_WORKBOOK_NOT_VERIFIED_AGAINST_CONTROLLED_EDITION). Matching a published case shows the app reproduces that software; it does not confirm the equations against a controlled ASME edition.

## Versions

- `src/core/flange-axisymmetric/appendix2-hand-calc.js` sha256 `e067b92856391228ae9f7a1137ead83c532b985856bdeee89f2d2223395217e6`
- `scripts/lib/flange-appendix2-published-cases.mjs` sha256 `f2e9cf8c0d44a7b7a291ecdad73f4f3591e853ea4ed005d8ea96ba244d862c1a`
- `scripts/flange-validation-record.mjs` sha256 `df1f98dcd532dc7bf5d8f61c307a7d80be512f6f2f3c3f9300de4016995e74dd`
