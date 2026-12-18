# Flange Appendix 2 validation record

The app's Appendix 2 hand calculation set beside published worked examples: for each case, the inputs as the source prints them beside the values the app was given, the results side by side, the equations as the app computes them with the code basis to confirm, and the assumptions made to reproduce the source.

Written by `scripts/flange-validation-record.mjs` from the same case table that `npm run check:flange-appendix2-benchmark` gates on (`scripts/lib/flange-appendix2-published-cases.mjs`). `npm run check:flange-validation-record` rebuilds it and fails if these pages no longer match the solver. Background and findings: `docs/Flange_Appendix2_Published_Benchmark.md`.

Overall: **PASS**, 9 of 9 cases.

| Case | Source | Confidence | Quantities | Largest difference | Result |
|---|---|---|---:|---|---|
| [COMPRESS sample, 600# straight hub weld neck, 24 in bore](compress-600-straight-hub.md) | Codeware COMPRESS sample report, published on lcec.com | High: every input and result is printed | 29 | factors.F -1.19% | PASS |
| [PV Elite example, channel weld neck flange, 1117.6 mm bore](pvelite-2008-ijesat-channel.md) | IJESAT paper on circular weld neck forged flange design, PV Elite 2008 output | High: inputs and results printed; ring thickness and y as PV Elite used them (see note) | 22 | seating.ST +1.54% | PASS |
| [VES example, body flange #1000, 980 mm bore](ves-ajer-body-flange-1000.md) | AJER 2020 paper comparing flange design codes, VES software output | Medium: gasket m, y and bolt root area assumed | 6 | seating.SR -5.20% | PASS |
| [PV Elite 2012 sample, channel weld neck flange, 18.125 in bore](pvelite-2012-pveng-channel.md) | Pressure Vessel Engineering, PV Elite 2012 heat exchanger calculation set (pveng.com), Ch. Flange Flng: 3 | High: vendor-published output, every input and result printed; partition gasket folded into m and y | 37 | seating.SH +1.34% | PASS |
| [PTB-4 E4.16.1, integral girth flange, 26 in bore](ptb4-e4-16-1-integral.md) | ASME PTB-3-2013 / PTB-4-2013 Example E4.16.1, as quoted on kezareng.com/validation | Medium: secondary quotation of three results; bolting not quoted (Bsc = 1) | 3 | operating.SH -0.07% | PASS |
| [ORNL 1976 Table 14, WN-RF-NPS16-CL300](ornl-1976-wn-rf-nps16-cl300.md) | ORNL/Sub/2913-3 (1976), Table 14, osti.gov | Low: OCR text, hub wall and stress definition assumed, 1976 dimensions not used | 1 | controlling.HR -8.55% | PASS |
| [ORNL 1976 Table 14, WN-RF-NPS24-CL300](ornl-1976-wn-rf-nps24-cl300.md) | ORNL/Sub/2913-3 (1976), Table 14, osti.gov | Low: OCR text, hub wall and stress definition assumed, 1976 dimensions not used | 1 | controlling.HR -6.53% | PASS |
| [ORNL 1976 Table 14, WN-RF-NPS8-CL300](ornl-1976-wn-rf-nps8-cl300.md) | ORNL/Sub/2913-3 (1976), Table 14, osti.gov | Low: OCR text, hub wall and stress definition assumed, 1976 dimensions not used | 1 | controlling.HR +8.77% | PASS |
| [ORNL 1976 Table 14, WN-RF-NPS4-CL300](ornl-1976-wn-rf-nps4-cl300.md) | ORNL/Sub/2913-3 (1976), Table 14, osti.gov | Low: OCR text, hub wall and stress definition assumed, 1976 dimensions not used | 1 | controlling.HR +6.21% | PASS |

## What this record shows and does not show

- It shows that the app reproduces the printed numbers of the software and documents listed, within each case's tolerance.
- It does not verify the equations against a controlled ASME edition. Each equation's basis is listed to be confirmed against one.
- No published case has an external axial force or moment, so the Fa and Me terms (Am and Moe) are not covered.
- Hand calculation only. The FEA ring twist is printed by the benchmark for information; no published FEA rotation exists for these cases.
- The source documents are not stored in the repository; each page gives the address it was read from.

## Common assumptions

- The hand calculation takes the corrosion allowance off t, g0 and g1 and adds it to B. A source that does not corrode t is entered with t plus the allowance; the case notes say where.
- Appendix 2 has no bolt spacing factor; the hand calculation applies the VIII-2 factor Bsc. Moments and stresses are compared after dividing by Bsc, except where the source printed them with Bsc applied. J is the same either way.
- The benchmark runs with effectiveWidth INCH_FORM (b = 0.5√b0 in inches), the form these sources use; the app default is SI_2_5.
- The equations were transcribed from the owner's flange workbook (status TRANSCRIBED_FROM_OWNER_WORKBOOK_NOT_VERIFIED_AGAINST_CONTROLLED_EDITION). Matching a published case shows the app reproduces that software; it does not confirm the equations against a controlled ASME edition.

## Versions

- `src/core/flange-axisymmetric/appendix2-hand-calc.js` sha256 `4213458bbb0fc994af4354e92f5b66b6c81c7d0b40e406eb5e801a44548c3c74`
- `scripts/lib/flange-appendix2-published-cases.mjs` sha256 `f2e9cf8c0d44a7b7a291ecdad73f4f3591e853ea4ed005d8ea96ba244d862c1a`
- `scripts/flange-validation-record.mjs` sha256 `7aa879fce5ecb08c257e2e77619f142d005a67c8b9c5d013dcd31d1f3a9fbde4`
