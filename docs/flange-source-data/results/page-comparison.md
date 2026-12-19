# Your 9 PV Elite cases on the live flange page (2026-12-19)

Run: `node page-comparison.mjs <Advanced_Analysis clone>` on main faae411 (PRs 261 and 263 merged). Output: page-comparison.json.
Saved in the repo at the owner's request on 2026-12-19 (docs/flange-source-data/).

What was run: each case filled in on the page as a user would to repeat the PV Elite run (B16.5 row, P, Fa, Me, design temperature, the case's materials from the built-in table, the Table 2-5.1 spiral wound row with PV Elite's m and y; ambient 21 C; joint FEA off).
There are no PV Elite output reports for these cases, so this is a comparison of inputs and of the app against itself, not a validation against PV Elite.

## Inputs: page against PV Elite
- Allowables Sfo, Sfa, Sb, Sa: the page's table values equal PV Elite's in all 9 cases (to 0.01 MPa), including SA-182 F304 at 360 C (81.50 MPa, 11.82 ksi).
- Gasket m, y: equal (y 68.95 against 69.0 MPa, rounding).
- Moduli differ:
  - SA-105 at 300 C: Eop +0.36%, Eamb -0.34%.
  - SA-105 at 120 C: Eop -0.7%, Eamb -1.19%. At 185 C: Eop +4.2%, Eamb +3.0%.
  - SA-182 F304 at 360 C: Eop -10.8%, Eamb -4.2%. PV Elite's 192.4 / 203.8 GPa are close to carbon steel values; the page uses TM-1 Group G (austenitic), 24.9 / 28.3 x 10^6 psi.
  - The modulus changes J only. Pass or fail does not change in any case.
- The case named "3 Inch #150 SS" uses SA-105 in PV Elite, so the page uses SA-105 too.

## Results (governing ratio; above 1 fails)
| Case | Hand calc on PV Elite inputs | Page | Page, 2026-12-18 baseline |
|---|---|---|---|
| 1 in #1500 | 1.146 F | 1.163 F | 1.163 |
| 1 in #600 | 1.587 F | 1.646 F | 1.646 |
| 1.5 in #1500 | 1.592 F | 1.530 F | 1.530 |
| 1.5 in #600 | 2.015 F | 2.179 F | 2.180 |
| 3 in #150 | 1.280 F | 1.280 F | 1.280 |
| 4 in #150 | 0.994 P | 1.016 F | 1.016 |
| 4 in #600 | 0.663 P | 0.655 P | 0.655 |
| 6 in #150 | 1.029 F | 1.034 F | 1.035 |
| 6 in #600 | 0.693 P | 0.664 P | 0.664 |

- Page against the 2026-12-18 baseline: every ratio within 0.001. The new material table, root area and gasket rows give the same answer as PV Elite's own inputs did.
- Page against PV Elite inputs: the differences come from geometry. The page uses the B16.5 row and the database Schedule STD bore; PV Elite's files carry other bores and hub thicknesses (for example 1.5 in #600: B 40.1 against 38.1 mm, g0 4.08 against 5.1 mm).
- 4 in #150 is the one case that changes verdict: 0.994 on PV Elite's geometry, 1.016 on the B16.5 row (seating SA). Its PV Elite bore is 100.26 mm, the page's 102.3 mm; g1 17.37 against 16.35 mm.
- Six cases fail on both. Fa and Me are large for small flanges (for example 1.5 in with Me 4.7 kN m), and the Fa/Me field identities in the .FLG files are inferred, not documented.
- Bolt area is short in the same four cases on both (1.5 in #1500, 1.5 in #600, 3 in #150, 6 in #150).
- The FEA ring twist option (page default) does not change any governing ratio here.

## What would make this a validation
PV Elite's output report (or a screenshot of its results) for any of these cases. Without one, these stay a regression record.
