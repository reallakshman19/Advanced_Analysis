# PTB-4 E4.16.1, integral girth flange, 26 in bore

Result: **PASS**, 3 quantities, largest difference operating.SH -0.07%.

Written by `scripts/flange-validation-record.mjs` from the case table the published benchmark gates on. Do not edit by hand; run `npm run check:flange-validation-record` to confirm it matches the solver.

## 1. Source

- **Source:** ASME PTB-3-2013 / PTB-4-2013 Example E4.16.1, as quoted on kezareng.com/validation
- **Detail:** PTB-3-2013 pp. 219-227 and PTB-4-2013 p. 294 as quoted; https://kezareng.com/validation
- **Confidence:** Medium: secondary quotation of three results; bolting not quoted (Bsc = 1)
- **Moments and stresses compared:** hand values divided by Bsc (the source has none)
- The source document is not stored in the repository.

## 2. Inputs

| Input | Description | Source | Unit | App, source unit | App (mm, N, MPa) | Match |
|---|---|---:|---|---:|---:|---|
| A | Flange outside diameter | 32.875 | in | 32.875 | 835.025 mm | same |
| B | Flange inside diameter (bore) | 26 | in | 26 | 660.4 mm | same |
| C | Bolt circle diameter | 31.25 | in | 31.25 | 793.75 mm | same |
| t | Flange (ring) thickness | 1.4375 | in | 1.5625 | 39.6875 mm | differs, see assumptions |
| g0 | Hub thickness at small end | 0.4375 | in | 0.4375 | 11.1125 mm | same |
| g1 | Hub thickness at back of flange | 0.8125 | in | 0.8125 | 20.6375 mm | same |
| h | Hub length | 2.125 | in | 2.125 | 53.975 mm | same |
| corrosion | Corrosion allowance taken by the hand calculation | 0.125 | in | 0.125 | 3.175 mm | same |
| boltCount | Number of bolts n |  |  |  | 60 | not printed by the source |
| boltDia | Bolt nominal diameter a |  |  |  | 25.4 mm | not printed by the source |
| Ab | Total bolt root area Ab |  |  |  | 21329 mm² | not printed by the source |
| gasketId | Gasket inside diameter |  |  |  | 738.983 mm | not printed by the source |
| gasketOd | Gasket outside diameter |  |  |  | 759.617 mm | not printed by the source |
| faceId | Facing inside diameter |  |  |  | 738.983 mm | not printed by the source |
| faceOd | Facing outside diameter |  |  |  | 759.617 mm | not printed by the source |
| b0 | Basic gasket seating width b0 (computed) | 0.2031 | in | 0.2031 | 5.15874 mm | same |
| G | Gasket load reaction diameter G (computed) | 29.5 | in | 29.5 | 749.3 mm | same |
| m | Gasket factor m | 3.75 | - | 3.75 | 3.75 | same |
| y | Gasket seating stress y |  |  |  | 1 MPa | not printed by the source |
| P | Design pressure | 135 | psi | 135 | 0.930792 MPa | same |
| Fa | External axial force |  |  |  | 0 N | not printed by the source |
| Me | External moment |  |  |  | 0 N·m | not printed by the source |
| Sfo | Flange allowable stress, design |  |  |  | 1 MPa | not printed by the source |
| Sfa | Flange allowable stress, seating |  |  |  | 1 MPa | not printed by the source |
| Sb | Bolt allowable stress, design |  |  |  | 1 MPa | not printed by the source |
| Sa | Bolt allowable stress, seating |  |  |  | 1 MPa | not printed by the source |
| Eop | Flange modulus, design | 26000000 | psi | 26000000 | 179264 MPa | same |
| Eamb | Flange modulus, seating |  |  |  | 179264 MPa | not printed by the source |

## 3. Results

| Quantity | Source | App | Unit | Difference % | Tolerance % | Result |
|---|---:|---:|---|---:|---:|---|
| SH, hub longitudinal stress, design | 17789.3 | 17777.4 | psi | -0.07 | 0.5 | PASS |
| J, rigidity index, design | 0.8319 | 0.831569 | - | -0.04 | 0.5 | PASS |
| L | 0.9362 | 0.93681 | - | +0.07 | 0.5 | PASS |

## 4. Equations and basis

As computed by `src/core/flange-axisymmetric/appendix2-hand-calc.js`, with this case's values. B, g0, g1 and t are the corroded values (B + 2c, g0 − c, g1 − c, t − c). The basis column is the clause to confirm each equation against in a controlled edition: the equations were transcribed from the owner's workbook and have not been checked against one.

### Gasket

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| N | (min(gasket OD, facing OD) − max(gasket ID, facing ID)) / 2 | 10.3175 | mm | ASME VIII-1 Mandatory Appendix 2, Table 2-5.2 (width N) |
| b0 | N / 2 (flat ring gasket on a raised face) | 5.15874 | mm | ASME VIII-1 Mandatory Appendix 2, Table 2-5.2, facing sketch 1a |
| b | b0 when b0 ≤ narrowGasketLimit; else 0.5·√(b0/25.4)·25.4 (INCH_FORM, the inch rule 0.5√b0) or 2.5√b0 (SI_2_5) | 5.15874 | mm | ASME VIII-1 Mandatory Appendix 2, 2-5(c)(1) and Table 2-5.2 |
| G | mean contact diameter when b0 ≤ narrowGasketLimit; else contact OD − 2b | 749.3 | mm | ASME VIII-1 Mandatory Appendix 2, 2-3 (definition of G) |

### Bolt loads

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| H | (π/4)·G²·P | 410444 | N | ASME VIII-1 Mandatory Appendix 2, 2-3 and 2-5(c) |
| Hp | 2b·π·G·m·P | 84774.1 | N | ASME VIII-1 Mandatory Appendix 2, 2-3 and 2-5(c) |
| HD | (π/4)·B²·P | 324989 | N | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| HT | H − HD | 85455.2 | N | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| Wm1 | H + Hp | 495218 | N | ASME VIII-1 Mandatory Appendix 2, 2-5(c)(1) |
| HG | Wm1 − H | 84774.1 | N | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| Wm2 | π·b·G·y | 12143.7 | N | ASME VIII-1 Mandatory Appendix 2, 2-5(c)(2) |
| Am | max((Wm1 + Fa + 4000·\|Me\|/G) / Sb, Wm2 / Sa)  (the Fa, Me terms are the workbook's, with the size of Me) | 495218 | mm² | ASME VIII-1 Mandatory Appendix 2, 2-5(d); external loads: ASME VIII-2 4.16 |
| Ab | n × root area per bolt | 21329 | mm² | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| W | (Am + Ab)·Sa / 2 | 258274 | N | ASME VIII-1 Mandatory Appendix 2, 2-5(e) |

### Bolt spacing

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| Bs | C·sin(π/n) | 41.5417 | mm | ASME VIII-2 4.16 (bolt spacing) |
| Bs,max | 2a + 6t / (m + 0.5) | 102.347 | mm | ASME VIII-2 4.16 (maximum bolt spacing) |
| Bsc | max(√(Bs / (2a + t)), 1); multiplies MD, MT, MG and seating Mo, divides J | 1 | - | ASME VIII-2 4.16 (bolt spacing correction factor); Appendix 2 has none |

### Moment arms

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| R | (C − B)/2 − g1 | 46.0375 | mm | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| hD | R + g1/2 | 54.7687 | mm | ASME VIII-1 Mandatory Appendix 2, Table 2-6 (integral flanges) |
| hT | (R + g1 + hG)/2 | 42.8625 | mm | ASME VIII-1 Mandatory Appendix 2, Table 2-6 (integral flanges) |
| hG | (C − G)/2 | 22.225 | mm | ASME VIII-1 Mandatory Appendix 2, Table 2-6 |

### Moments

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| MD | HD·hD·Bsc | 17799242 | N·mm | ASME VIII-1 Mandatory Appendix 2, 2-6 |
| MT | HT·hT·Bsc | 3662822 | N·mm | ASME VIII-1 Mandatory Appendix 2, 2-6 |
| MG | HG·hG·Bsc | 1884105 | N·mm | ASME VIII-1 Mandatory Appendix 2, 2-6 |
| Moe | 4000·\|Me\|·(I / (0.3846·Ip + I))·(hD / (C − 2hD)) + Fa·hD | 0 | N·mm | ASME VIII-2 4.16 (external moment term) |
| Mo, design | MD + MT + MG + Moe | 23346169 | N·mm | ASME VIII-1 Mandatory Appendix 2, 2-6 |
| Mo, seating | W·hG·Bsc | 5740132 | N·mm | ASME VIII-1 Mandatory Appendix 2, 2-6 |

### Shape factors

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| K | A / B | 1.25238 | - | ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.1 |
| T | (K²(1 + 8.55246·log10 K) − 1) / ((1.0472 + 1.9448K²)(K − 1)) | 1.81746 | - | ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.1 (equation form) |
| U | (K²(1 + 8.55246·log10 K) − 1) / (1.36136(K² − 1)(K − 1)) | 9.62315 | - | ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.1 (equation form) |
| Y | (0.66845 + 5.7169·K²·log10 K / (K² − 1)) / (K − 1) | 8.75708 | - | ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.1 (equation form) |
| Z | (K² + 1) / (K² − 1) | 4.51829 | - | ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.1 (equation form) |
| h0 | √(B·g0) | 72.7484 | mm | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| XG | g1 / g0 | 2.2 | - | ASME VIII-2 4.16 (flange factors in equation form) |
| XH | min(h / h0, 2)  (the cap at 2 is the workbook's) | 0.741941 | - | ASME VIII-2 4.16 (flange factors in equation form) |
| F | VIII-2 curve fit in ln XG, ln XH (integralHubFactors) | 0.76949 | - | ASME VIII-2 4.16; ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.2 |
| V | VIII-2 curve fit, V1 for XH ≤ 0.5 else V2 | 0.157749 | - | ASME VIII-2 4.16; ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.3 |
| f | max(VIII-2 curve fit, 1) | 1 | - | ASME VIII-2 4.16; ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.6 |
| e | F / h0 | 0.0105774 | 1/mm | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| d | U·g0²·h0 / V | 279602 | mm³ | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| L | (t·e + 1)/T + t³/d | 0.93681 | - | ASME VIII-1 Mandatory Appendix 2, 2-3 |

### Stresses (M = Mo, design or seating)

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| SH | f·M / (L·g1²·B) | 122.571 design, 30.1366 seating | MPa | ASME VIII-1 Mandatory Appendix 2, 2-7 |
| SR | ((4/3)·t·e + 1)·M / (L·t²·B) | 42.4731 design, 10.4429 seating | MPa | ASME VIII-1 Mandatory Appendix 2, 2-7 (prints 1.33) |
| ST | Y·M / (t²·B) − Z·SR | 38.0946 design, 9.36633 seating | MPa | ASME VIII-1 Mandatory Appendix 2, 2-7 |
| SA | (SH + max(SR, ST)) / 2 | 82.5221 design, 20.2898 seating | MPa | ASME VIII-1 Mandatory Appendix 2, 2-8 |
| Bolt stress | Wm1 / Ab (design), Wm2 / Ab (seating) | 23.2181 design, 0.56935 seating | MPa | workbook check, compared with Sb and Sa |

### Rigidity

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| I | 0.0874·L·g0²·h0·B / V | 1586168 | mm⁴ | ASME VIII-2 4.16 (flange moment of inertia) |
| Ip | polar moment of the ring and hub rectangles (Kab + Kcd) | 1027178 | mm⁴ | ASME VIII-2 4.16 (flange moment of inertia) |
| J | 52.14·V·M / (Bsc·L·E·g0²·KR·h0), KR = 0.3 | 0.831569 design, 0.204458 seating | - | ASME VIII-1 Mandatory Appendix 2, 2-14 |

### Acceptance

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| SH | ≤ 1.5·Sf |  |  | ASME VIII-1 Mandatory Appendix 2, 2-8 |
| SR, ST, SA | ≤ Sf |  |  | ASME VIII-1 Mandatory Appendix 2, 2-8 |
| Bolt stress | ≤ Sb (design), ≤ Sa (seating) |  |  | workbook check |
| J | ≤ 1 |  |  | ASME VIII-1 Mandatory Appendix 2, 2-14 |

## 5. Assumptions

For this case:

- Secondary source: the PTB documents are not freely published; values as quoted on Kezar Engineering's validation page.
- Bolting not quoted. The quoted results carry no bolt spacing factor, so 60 bolts of 1 in are entered to give Bsc = 1.
- The quoted Mo (206,634.6 in-lb) and L match only with t = 1.4375 in not reduced by the 0.125 in allowance, so t is entered as 1.5625 in. With t reduced, L is 6% low.
- Gasket: b0 = 0.2031 in (sketch 2), so b = b0 and G = 29.5 in; the gasket is entered as a 0.4062 in wide ring centred on G.
- y, the allowables and the seating modulus are placeholders: they do not enter the three quoted results.

For every case:

- The hand calculation takes the corrosion allowance off t, g0 and g1 and adds it to B. A source that does not corrode t is entered with t plus the allowance; the case notes say where.
- Appendix 2 has no bolt spacing factor; the hand calculation applies the VIII-2 factor Bsc. Moments and stresses are compared after dividing by Bsc, except where the source printed them with Bsc applied. J is the same either way.
- The benchmark runs with effectiveWidth INCH_FORM (b = 0.5√b0 in inches), the form these sources use; the app default is SI_2_5.
- The equations were transcribed from the owner's flange workbook (status TRANSCRIBED_FROM_OWNER_WORKBOOK_NOT_VERIFIED_AGAINST_CONTROLLED_EDITION). Matching a published case shows the app reproduces that software; it does not confirm the equations against a controlled ASME edition.

## Versions

- `src/core/flange-axisymmetric/appendix2-hand-calc.js` sha256 `e067b92856391228ae9f7a1137ead83c532b985856bdeee89f2d2223395217e6`
- `scripts/lib/flange-appendix2-published-cases.mjs` sha256 `f2e9cf8c0d44a7b7a291ecdad73f4f3591e853ea4ed005d8ea96ba244d862c1a`
- `scripts/flange-validation-record.mjs` sha256 `df1f98dcd532dc7bf5d8f61c307a7d80be512f6f2f3c3f9300de4016995e74dd`
