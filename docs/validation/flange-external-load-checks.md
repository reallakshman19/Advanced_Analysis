# Flange external load checks: validation record

Written by `scripts/flange-external-load-checks-check.mjs --write`; CI runs it with `--check`.
Equations: `src/core/flange-axisymmetric/flange-external-load-checks.js`, as the CAESAR II User's Guide (Hexagon, version 13) and the owner's workbooks give them, not checked against a controlled ASME III copy.

| Case | Source | Quantity | Published / workbook | This code | Difference |
|---|---|---|---|---|---|
| Kellogg A, NPS 6 Cl 300 | [pipingtoolset.com, Bolted flange external loads](https://pipingtoolset.com/guides/bolted-flange-external-loads/) | P + Peq, psig | 756.8 | 756.66 | -0.019% |
| Kellogg A | [pipingtoolset.com, Bolted flange external loads](https://pipingtoolset.com/guides/bolted-flange-external-loads/) | ratio to 635 psig | 1.192 (fails) | 1.192 (fails) | -0.035% |
| Kellogg B, NPS 12 Cl 300 | [IRJMETS, Evaluation methods for flange rating (2025)](https://www.irjmets.com/upload_newfiles/irjmets70900023036/paper_file/irjmets70900023036.pdf) | P + Peq, MPa | 5.306 (above 4.19) | 5.306 (ratio 1.27) | 0.001% |
| NC-3658.3, 12 x 3/4 in | [pipingtoolset.com, Bolted flange external loads](https://pipingtoolset.com/guides/bolted-flange-external-loads/) | Mfs allowed at Sy/36,000 = 1, in-lb | 120,272 | 120271.5 | -0.000% |
| NC-3658.3 | [pipingtoolset.com, Bolted flange external loads](https://pipingtoolset.com/guides/bolted-flange-external-loads/) | Mfs allowed at Sy/36,000 = 0.5, in-lb | 60,136 | 60135.8 | -0.000% |
| NC workbook, NPS 12 Cl 2500, Sy 420 | Owner workbook (Ithaca D15C, regression) | Mfs allowed, N m | 480,519.7 | 480519.7 | 0.000%; exact psi constants -0.709% |
| NC workbook, NPS 3 Cl 1500, Sy 236 | Owner workbook (regression) | Mfs allowed, N m | 14,888.33 | 14888.33 | 0.000%; exact psi constants 0.006% |
| App M workbook, A 152.4 B 49.22 | Owner workbook (unchecked, regression) | J | 0.11875 | 0.11875 | 0.000% |
| App M workbook | Closed-form T, U (App 2 Fig 2-7.1 equations) vs the chart reads | T / U / J | 1.228 / 2.117 / 0.11875 | 1.183 / 1.993 / 0.114 | -3.669% / -5.872% / -3.998% |

## Joint FEA beside Kellogg

Example B loads (P 3.5 MPa, F 16,200 N, M 14,755 N m) on the pinned B16.5 NPS 12 Class 300 weld neck flange, page defaults (SA-105 / SA-193 B7 at 250 C, sourced gasket curve): Kellogg gives P + Peq 5.270 MPa against the 4.19 MPa rating (ratio 1.258, fails).
The joint FEA at the same equivalent load (180166 N all round) keeps the gasket face 0% open with a lowest gasket stress of 19.86 MPa and operating bolt stress 137.5 MPa: Kellogg is the conservative screen it is known to be.
| Rating table, Group 1.1 Class 300 at 400 F | [pipingtoolset.com, Bolted flange external loads](https://pipingtoolset.com/guides/bolted-flange-external-loads/) | PR, psig | 635 | 635 | 0.000% |
| Rating table, Group 1.1 Class 300 at 250 C | [IRJMETS, Evaluation methods for flange rating (2025)](https://www.irjmets.com/upload_newfiles/irjmets70900023036/paper_file/irjmets70900023036.pdf) | PR, MPa | 4.19 (B16.5 metric table) | 4.209 (inch table, linear in deg F) | 0.443% |

## Gates

- PASS 1 published Kellogg example A (NPS 6 Class 300)
- PASS 2 published Kellogg example B (NPS 12 Class 300, 250 C)
- PASS 3 published NC-3658.3 example (12 x 3/4 in bolts, C 10.62 in)
- PASS 4 owner workbook regression: Ithaca NC-3658.3 (21.7 (Sy/250) C Ab)
- PASS 5 owner workbook regression: App M rigidity (M-400(1)), chart factors
- PASS 6 the factor form of J reproduces the hand calculation J
- PASS 7 the Kellogg equivalent force is the load the joint FEA applies
- PASS 8 NC-3658.3 rules: Sy cap, torsion, occasional limit, bolting test
- PASS 9 the flange page model: rows, states and sources
- PASS 10 joint FEA beside Kellogg (example B loads, pinned NPS 12 Class 300)
- PASS 11 the B16.5 rating table

## Notes

- Example B uses the paper's G of 357.5 mm. The page computes G from the B16.20 sealing element and the Appendix 2 width rule, 360.0 mm for this flange, so its Peq is about 0.7% lower.
- The rating table holds the B16.5 inch ratings (psig, deg F) of Groups 1.1 and 2.2 from the reference notes; the page interpolates linearly in deg F, so at a metric temperature it can differ slightly from the B16.5 metric table (+0.44% at 250 C for Group 1.1 Class 300).
- The App M workbook reads T and U off the charts. The closed-form equations give lower values for its K, which raises J by the amount shown; the page uses the closed form.
- NC-3658.3 also gives Mfd <= [11,250 Ab - (pi/16) Df^2 Pfd] C (Sy/36,000) for some service levels (quoted by the pipingtoolset guide as its eq. (17)). It is not on the page.
