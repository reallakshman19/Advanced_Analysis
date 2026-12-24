# PV Elite example, channel weld neck flange, 1117.6 mm bore

Result: **PASS**, 22 quantities, largest difference seating.ST +1.54%.

Written by `scripts/flange-validation-record.mjs` from the case table the published benchmark gates on. Do not edit by hand; run `npm run check:flange-validation-record` to confirm it matches the solver.

## 1. Source

- **Source:** IJESAT paper on circular weld neck forged flange design, PV Elite 2008 output
- **Detail:** https://ijesat.com/ijesat/files/IEEEFlangeJournalPaper1Updated_1775889194.pdf
- **Confidence:** High: inputs and results printed; ring thickness and y as PV Elite used them (see note)
- **Moments and stresses compared:** hand values divided by Bsc (the source has none)
- The source document is not stored in the repository.

## 2. Inputs

| Input | Description | Source | Unit | App, source unit | App (mm, N, MPa) | Match |
|---|---|---:|---|---:|---:|---|
| A | Flange outside diameter | 1325 | mm | 1325 | 1325 mm | same |
| B | Flange inside diameter (bore) | 1117.6 | mm | 1120.6 | 1120.6 mm | differs, see assumptions |
| C | Bolt circle diameter | 1230 | mm | 1230 | 1230 mm | same |
| t | Flange (ring) thickness | 34 | mm | 32.5 | 32.5 mm | differs, see assumptions |
| g0 | Hub thickness at small end | 18 | mm | 16.5 | 16.5 mm | differs, see assumptions |
| g1 | Hub thickness at back of flange | 18 | mm | 16.5 | 16.5 mm | differs, see assumptions |
| h | Hub length | 50 | mm | 50 | 50 mm | same |
| corrosion | Corrosion allowance taken by the hand calculation | 1.5 | mm | 0 | 0 mm | differs, see assumptions |
| boltCount | Number of bolts n | 24 | - | 24 | 24 | same |
| boltDia | Bolt nominal diameter a | 24 | mm | 24 | 24 mm | same |
| Ab | Total bolt root area Ab | 7506 | mm² | 7506 | 7506 mm² | same |
| gasketId | Gasket inside diameter | 1117.6 | mm | 1117.6 | 1117.6 mm | same |
| gasketOd | Gasket outside diameter |  |  |  | 1180 mm | not printed by the source |
| faceId | Facing inside diameter |  |  |  | 1117.6 mm | not printed by the source |
| faceOd | Facing outside diameter |  |  |  | 1180 mm | not printed by the source |
| b0 | Basic gasket seating width b0 (computed) |  |  |  | 15.6 mm | not printed by the source |
| G | Gasket load reaction diameter G (computed) |  |  |  | 1160.09 mm | not printed by the source |
| m | Gasket factor m | 1 | - | 1 | 1 | same |
| y | Gasket seating stress y | 0.01 | MPa | 0.00689476 | 0.00689476 MPa | differs, see assumptions |
| P | Design pressure | 0.6895 | MPa | 0.6895 | 0.6895 MPa | same |
| Fa | External axial force |  |  |  | 0 N | not printed by the source |
| Me | External moment |  |  |  | 0 N·m | not printed by the source |
| Sfo | Flange allowable stress, design | 118 | MPa | 118 | 118 MPa | same |
| Sfa | Flange allowable stress, seating | 118 | MPa | 118 | 118 MPa | same |
| Sb | Bolt allowable stress, design | 172.37 | MPa | 172.37 | 172.37 MPa | same |
| Sa | Bolt allowable stress, seating | 172.37 | MPa | 172.37 | 172.37 MPa | same |
| Eop | Flange modulus, design | 196094 | MPa | 196094 | 196094 MPa | same |
| Eamb | Flange modulus, seating |  |  |  | 196094 MPa | not printed by the source |

## 3. Results

| Quantity | Source | App | Unit | Difference % | Tolerance % | Result |
|---|---:|---:|---|---:|---:|---|
| b, effective gasket seating width | 9.953 | 9.95289 | mm | 0.00 | 2 | PASS |
| G, gasket load reaction diameter | 1160.09 | 1160.09 | mm | 0.00 | 2 | PASS |
| H, hydrostatic end force | 74315.9 | 74317.3 | kgf | 0.00 | 2 | PASS |
| Hp, joint contact compression load | 5100.68 | 5100.77 | kgf | 0.00 | 2 | PASS |
| Wm1, bolt load, design | 79416.6 | 79418.1 | kgf | 0.00 | 2 | PASS |
| Wm2, bolt load, seating | 25.892 | 25.503 | kgf | -1.50 | 2 | PASS |
| Am, required bolt area | 4518.2 | 4518.33 | mm² | 0.00 | 2 | PASS |
| Ab, actual bolt root area | 7506 | 7506 | mm² | 0.00 | 2 | PASS |
| MD | 3221 | 3221 | kgf·m | 0.00 | 2 | PASS |
| MT | 223 | 222.966 | kgf·m | -0.02 | 2 | PASS |
| MG | 178 | 178.287 | kgf·m | +0.16 | 2 | PASS |
| Mo, moment, design | 3622 | 3622.25 | kgf·m | +0.01 | 2 | PASS |
| Mo, moment, seating | 3694 | 3693.64 | kgf·m | -0.01 | 2 | PASS |
| SH, hub longitudinal stress, design | 166.54 | 166.419 | MPa | -0.07 | 2 | PASS |
| SR, radial stress, design | 55.36 | 55.3494 | MPa | -0.02 | 2 | PASS |
| ST, tangential stress, design | 16.8 | 16.9288 | MPa | +0.77 | 2 | PASS |
| SA, average stress, design | 110.95 | 110.884 | MPa | -0.06 | 2 | PASS |
| SH, hub longitudinal stress, seating | 170 | 169.7 | MPa | -0.18 | 2 | PASS |
| SR, radial stress, seating | 56 | 56.4404 | MPa | +0.79 | 2 | PASS |
| ST, tangential stress, seating | 17 | 17.2625 | MPa | +1.54 | 2 | PASS |
| SA, average stress, seating | 113 | 113.07 | MPa | +0.06 | 2 | PASS |
| J, rigidity index, design | 0.681 | 0.672132 | - | -1.30 | 2 | PASS |

## 4. Equations and basis

As computed by `src/core/flange-axisymmetric/appendix2-hand-calc.js`, with this case's values. B, g0, g1 and t are the corroded values (B + 2c, g0 − c, g1 − c, t − c). The basis column is the clause to confirm each equation against in a controlled edition: the equations were transcribed from the owner's workbook and have not been checked against one.

### Gasket

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| N | (min(gasket OD, facing OD) − max(gasket ID, facing ID)) / 2 | 31.2 | mm | ASME VIII-1 Mandatory Appendix 2, Table 2-5.2 (width N) |
| b0 | N / 2 (flat ring gasket on a raised face) | 15.6 | mm | ASME VIII-1 Mandatory Appendix 2, Table 2-5.2, facing sketch 1a |
| b | b0 when b0 ≤ narrowGasketLimit; else 0.5·√(b0/25.4)·25.4 (INCH_FORM, the inch rule 0.5√b0) or 2.5√b0 (SI_2_5) | 9.95289 | mm | ASME VIII-1 Mandatory Appendix 2, 2-5(c)(1) and Table 2-5.2 |
| G | mean contact diameter when b0 ≤ narrowGasketLimit; else contact OD − 2b | 1160.09 | mm | ASME VIII-1 Mandatory Appendix 2, 2-3 (definition of G) |

### Bolt loads

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| H | (π/4)·G²·P | 728804 | N | ASME VIII-1 Mandatory Appendix 2, 2-3 and 2-5(c) |
| Hp | 2b·π·G·m·P | 50021.5 | N | ASME VIII-1 Mandatory Appendix 2, 2-3 and 2-5(c) |
| HD | (π/4)·B²·P | 680026 | N | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| HT | H − HD | 48778.1 | N | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| Wm1 | H + Hp | 778825 | N | ASME VIII-1 Mandatory Appendix 2, 2-5(c)(1) |
| HG | Wm1 − H | 50021.5 | N | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| Wm2 | π·b·G·y | 250.099 | N | ASME VIII-1 Mandatory Appendix 2, 2-5(c)(2) |
| Am | max((Wm1 + Fa + 4000·\|Me\|/G) / Sb, Wm2 / Sa)  (the Fa, Me terms are the workbook's, with the size of Me) | 4518.33 | mm² | ASME VIII-1 Mandatory Appendix 2, 2-5(d); external loads: ASME VIII-2 4.16 |
| Ab | n × root area per bolt | 7506 | mm² | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| W | (Am + Ab)·Sa / 2 | 1036317 | N | ASME VIII-1 Mandatory Appendix 2, 2-5(e) |

### Bolt spacing

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| Bs | C·sin(π/n) | 160.547 | mm | ASME VIII-2 4.16 (bolt spacing) |
| Bs,max | 2a + 6t / (m + 0.5) | 178 | mm | ASME VIII-2 4.16 (maximum bolt spacing) |
| Bsc | max(√(Bs / (2a + t)), 1); multiplies MD, MT, MG and seating Mo, divides J | 1.41222 | - | ASME VIII-2 4.16 (bolt spacing correction factor); Appendix 2 has none |

### Moment arms

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| R | (C − B)/2 − g1 | 38.2 | mm | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| hD | R + g1/2 | 46.45 | mm | ASME VIII-1 Mandatory Appendix 2, Table 2-6 (integral flanges) |
| hT | (R + g1 + hG)/2 | 44.8264 | mm | ASME VIII-1 Mandatory Appendix 2, Table 2-6 (integral flanges) |
| hG | (C − G)/2 | 34.9529 | mm | ASME VIII-1 Mandatory Appendix 2, Table 2-6 |

### Moments

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| MD | HD·hD·Bsc | 44608185 | N·mm | ASME VIII-1 Mandatory Appendix 2, 2-6 |
| MT | HT·hT·Bsc | 3087895 | N·mm | ASME VIII-1 Mandatory Appendix 2, 2-6 |
| MG | HG·hG·Bsc | 2469125 | N·mm | ASME VIII-1 Mandatory Appendix 2, 2-6 |
| Moe | 4000·\|Me\|·(I / (0.3846·Ip + I))·(hD / (C − 2hD)) + Fa·hD | 0 | N·mm | ASME VIII-2 4.16 (external moment term) |
| Mo, design | MD + MT + MG + Moe | 50165205 | N·mm | ASME VIII-1 Mandatory Appendix 2, 2-6 |
| Mo, seating | W·hG·Bsc | 51153962 | N·mm | ASME VIII-1 Mandatory Appendix 2, 2-6 |

### Shape factors

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| K | A / B | 1.1824 | - | ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.1 |
| T | (K²(1 + 8.55246·log10 K) − 1) / ((1.0472 + 1.9448K²)(K − 1)) | 1.846 | - | ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.1 (equation form) |
| U | (K²(1 + 8.55246·log10 K) − 1) / (1.36136(K² − 1)(K − 1)) | 12.8291 | - | ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.1 (equation form) |
| Y | (0.66845 + 5.7169·K²·log10 K / (K² − 1)) / (K − 1) | 11.6745 | - | ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.1 (equation form) |
| Z | (K² + 1) / (K² − 1) | 6.02418 | - | ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.1 (equation form) |
| h0 | √(B·g0) | 135.978 | mm | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| XG | g1 / g0 | 1 | - | ASME VIII-2 4.16 (flange factors in equation form) |
| XH | min(h / h0, 2)  (the cap at 2 is the workbook's) | 0.367708 | - | ASME VIII-2 4.16 (flange factors in equation form) |
| F | VIII-2 curve fit in ln XG, ln XH (integralHubFactors) | 0.911104 | - | ASME VIII-2 4.16; ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.2 |
| V | VIII-2 curve fit, V1 for XH ≤ 0.5 else V2 | 0.552945 | - | ASME VIII-2 4.16; ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.3 |
| f | max(VIII-2 curve fit, 1) | 1 | - | ASME VIII-2 4.16; ASME VIII-1 Mandatory Appendix 2, Fig. 2-7.6 |
| e | F / h0 | 0.0067004 | 1/mm | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| d | U·g0²·h0 / V | 858911 | mm³ | ASME VIII-1 Mandatory Appendix 2, 2-3 |
| L | (t·e + 1)/T + t³/d | 0.699643 | - | ASME VIII-1 Mandatory Appendix 2, 2-3 |

### Stresses (M = Mo, design or seating)

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| SH | f·M / (L·g1²·B) | 235.022 design, 239.654 seating | MPa | ASME VIII-1 Mandatory Appendix 2, 2-7 |
| SR | ((4/3)·t·e + 1)·M / (L·t²·B) | 78.1658 design, 79.7064 seating | MPa | ASME VIII-1 Mandatory Appendix 2, 2-7 (prints 1.33) |
| ST | Y·M / (t²·B) − Z·SR | 23.9073 design, 24.3785 seating | MPa | ASME VIII-1 Mandatory Appendix 2, 2-7 |
| SA | (SH + max(SR, ST)) / 2 | 156.594 design, 159.68 seating | MPa | ASME VIII-1 Mandatory Appendix 2, 2-8 |
| Bolt stress | Wm1 / Ab (design), Wm2 / Ab (seating) | 103.76 design, 0.0333198 seating | MPa | workbook check, compared with Sb and Sa |

### Rigidity

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| I | 0.0874·L·g0²·h0·B / V | 4587667 | mm⁴ | ASME VIII-2 4.16 (flange moment of inertia) |
| Ip | polar moment of the ring and hub rectangles (Kab + Kcd) | 1002442 | mm⁴ | ASME VIII-2 4.16 (flange moment of inertia) |
| J | 52.14·V·M / (Bsc·L·E·g0²·KR·h0), KR = 0.3 | 0.672132 design, 0.68538 seating | - | ASME VIII-1 Mandatory Appendix 2, 2-14 |

### Acceptance

| Symbol | As computed | Value | Unit | Basis (to confirm) |
|---|---|---:|---|---|
| SH | ≤ 1.5·Sf |  |  | ASME VIII-1 Mandatory Appendix 2, 2-8 |
| SR, ST, SA | ≤ Sf |  |  | ASME VIII-1 Mandatory Appendix 2, 2-8 |
| Bolt stress | ≤ Sb (design), ≤ Sa (seating) |  |  | workbook check |
| J | ≤ 1 |  |  | ASME VIII-1 Mandatory Appendix 2, 2-14 |

## 5. Assumptions

For this case:

- Ring thickness 32.5 mm: the listed 34 mm less the 1.5 mm corrosion allowance, as PV Elite used it. With 34 mm, operating SR is 9.2% low.
- Gasket seating stress y = 1 psi: the paper prints 0.01 MPa, but PV Elite's seating load Wm2 matches 1 psi. Wm2 does not govern.
- Gasket OD 1180 mm inferred from the printed G and b.
- Moments and stresses compared after dividing the hand values by Bsc (Appendix 2 prints them without it).

For every case:

- The hand calculation takes the corrosion allowance off t, g0 and g1 and adds it to B. A source that does not corrode t is entered with t plus the allowance; the case notes say where.
- Appendix 2 has no bolt spacing factor; the hand calculation applies the VIII-2 factor Bsc. Moments and stresses are compared after dividing by Bsc, except where the source printed them with Bsc applied. J is the same either way.
- The benchmark runs with effectiveWidth INCH_FORM (b = 0.5√b0 in inches), the form these sources use; the app default is SI_2_5.
- The equations were transcribed from the owner's flange workbook (status TRANSCRIBED_FROM_OWNER_WORKBOOK_NOT_VERIFIED_AGAINST_CONTROLLED_EDITION). Matching a published case shows the app reproduces that software; it does not confirm the equations against a controlled ASME edition.

## Versions

- `src/core/flange-axisymmetric/appendix2-hand-calc.js` sha256 `e067b92856391228ae9f7a1137ead83c532b985856bdeee89f2d2223395217e6`
- `scripts/lib/flange-appendix2-published-cases.mjs` sha256 `f2e9cf8c0d44a7b7a291ecdad73f4f3591e853ea4ed005d8ea96ba244d862c1a`
- `scripts/flange-validation-record.mjs` sha256 `df1f98dcd532dc7bf5d8f61c307a7d80be512f6f2f3c3f9300de4016995e74dd`
