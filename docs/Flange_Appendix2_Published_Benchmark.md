# Flange Appendix 2 hand calculation: benchmark against published examples

Status: evidence for review. The examples come from web pages and papers (secondary
sources, not controlled ASME editions). Only their numbers are used; no text is copied.
Run with `npm run check:flange-appendix2-benchmark`
(`scripts/flange-appendix2-published-benchmark.mjs`; `--no-fea` skips the FEA,
`--json <path>` writes the results).

The cases and their published values are in one table,
`scripts/lib/flange-appendix2-published-cases.mjs`, with each value kept in the source's
own units. The same table writes the side-by-side validation record in
`docs/validation/flange-appendix2/` (one page per case: source, inputs, results,
equations with their basis to confirm, and assumptions);
`npm run check:flange-validation-record` fails if that record no longer matches the solver.

## How the comparison is made

- The hand calculation (`appendix2HandCalc`) runs with its plain defaults except the
  effective gasket width, which uses Appendix 2's own b = 0.5 sqrt(b0) in inches.
- The hand calculation applies the VIII-2 bolt spacing factor Bsc to the moments;
  Appendix 2 has none. Moments and stresses are divided by Bsc before comparison
  (Bsc is 1.000 for every case here except PV Elite 2008, 1.412, and ORNL NPS 8 and 4,
  1.008 and 1.059). PV Elite 2012 prints its moments and stresses with Bsc (1.1893)
  applied, so that case is compared as printed. J does not depend on Bsc.
- The FEA ring twist (`feaRingTwistRigidity`) is run on a profile built from each
  case's dimensions, with a 1.6 mm raised face under the gasket that is not counted in
  the ring thickness. It is printed beside the published J, not gated.

## Cases and results

| Case | Source | Confidence | Quantities | Largest difference | Gate |
|---|---|---|---|---|---|
| 600# straight hub weld neck, 24 in bore | Codeware COMPRESS sample report (lcec.com) | High: all inputs and results printed | 29 | F -1.19% | 1.5% |
| Channel weld neck flange, 1117.6 mm bore | PV Elite 2008 output in an IJESAT paper | High, with two inferred inputs (below) | 22 | seating ST +1.54% | 2% |
| Body flange #1000, 980 mm bore | VES output in an AJER 2020 paper | Medium: gasket m, y and bolt root area assumed | 6 | seating SR -5.20% | 2% operating, 6% seating |
| Channel weld neck flange, 18.125 in bore | PV Elite 2012 sample calculations published by Pressure Vessel Engineering (pveng.com) | High: all inputs and results printed; partition gasket folded into m and y (below) | 37 | seating SH +1.34% | 1.5% |
| Integral girth flange, 26 in bore | ASME PTB-3/PTB-4-2013 Example E4.16.1, as quoted on kezareng.com/validation | Medium: three results quoted, no bolting | 3 | SH -0.07% | 0.5% |
| B16.5 Class 300 NPS 16, 24, 8, 4 | ORNL/Sub/2913-3 (1976), Table 14 | Low: OCR text, assumptions below | 1 each | -8.55% to +8.77% | 10% |

### COMPRESS sample

Every load, moment arm, factor and stress, and J in both conditions, is within 1.2%;
loads and moments within 0.05%, stresses within 0.6%, J +0.8%. The largest difference
is the factor F (0.898 against 0.9089), from the VIII-2 4.16 curve fit at g1/g0 = 1;
V is +0.5% for the same reason. Their effect on the stresses is under 1%, so no change
is made (owner decision, 2026-12-17: improvements under 5% need the owner's approval).

### PV Elite example

Loads and moments match within 0.2%, and every stress and J within 1.6%, with two
inputs as PV Elite used them:

- Ring thickness 32.5 mm, the listed 34 mm less the 1.5 mm corrosion allowance. With
  34 mm, operating SR is 9.2% low (50.29 against 55.36 MPa) and J 2.9% low; the
  script prints this.
- Gasket seating stress y = 1 psi. The paper prints 0.01 MPa, but PV Elite's seating
  load Wm2 matches 1 psi. Wm2 does not govern.

The gasket OD (1180 mm) is inferred from the printed G and b. The seating stresses are
printed to whole MPa, hence the 2% gate.

### VES example

Operating SH, SR and ST are within 1.4%. The seating stresses are 5% low. The paper
gives no gasket factors or bolt root area, so m 5.5, y 18,000 psi (solid flat Monel)
and the 1-1/8 in 8UN root area are assumed; the seating bolt load W = (Am + Ab) Sa / 2
depends directly on these, which accounts for a few percent.

### PV Elite 2012 sample

Pressure Vessel Engineering publishes a PV Elite 2012 heat exchanger calculation set
(https://www.pveng.com/wp-content/uploads/2016/06/HeatExchanger_Calcs.pdf); the channel
flange (Flng: 3, pp. 11-15) prints every input and result. Gasket loads, bolt loads,
moment arms, Bsc, moments and bolt stresses match exactly; K, T, U, Y, Z within 0.03%;
F, V, f, L within 1.1% (curve fits against PV Elite's own); stresses within 1.34%; J
within 0.3%. Two inputs as PV Elite used them:

- The flange seats a pass-partition gasket, which the hand calculation has no term for.
  m and y are scaled by k = 1 + lp bPart / (b pi G) = 1.194, which gives the printed Hp
  and Wm2 exactly with the same G and b.
- PV Elite does not take the 0.0625 in corrosion allowance off t, so t is entered as
  1.8125 in (the hand calculation takes the allowance off t).

### PTB-4 E4.16.1

ASME's PTB-3-2013 Example E4.16.1 (reworked to VIII-1 in PTB-4-2013) is not freely
published; its operating SH (17,789.3 psi), J (0.8319) and L (0.9362) are taken as quoted
on Kezar Engineering's validation page (https://kezareng.com/validation). The bolting is
not quoted and the quoted results carry no bolt spacing factor, so 60 bolts of 1 in are
entered to give Bsc = 1. As in the PV Elite case, the quoted Mo and L match only with
t = 1.4375 in not reduced by the 0.125 in allowance (with it reduced, L is 6% low).

No published case found so far has external loads (Fa, Me), so the external-load terms
(Moe and 4 |Me| / G in the bolt area) are still not checked against a published result.

### ORNL 1976 Table 14

The report tabulates the controlling VIII-1 flange stress for B16.5 Class 300 weld
neck flanges at the rated 720 psi, m 2.75 and y 3,700 psi, gasket from the pipe OD to
the raised face, bolts at 25,000 psi. The text was read from OCR, the hub wall g0 is
taken as standard wall, the controlling stress as (SH + SR)/2, and today's B16.5
dimensions (the pinned rows) are used in place of the 1976 ones. The differences
(-8.6% NPS 16, -6.5% NPS 24, +8.8% NPS 8, +6.2% NPS 4) are within what those
assumptions can explain; these cases carry little weight.

## FEA ring twist against the published J

| Case | Published J (operating) | Hand J | FEA J | FEA against published |
|---|---|---|---|---|
| COMPRESS sample | 0.1343 | 0.1354 | 0.208 | +55% |
| COMPRESS sample, seating | 0.0891 | 0.0898 | 0.132 | +48% |
| PV Elite example | 0.681 | 0.672 | 0.809 | +19% |

No published FEA rotation was found for any of these flanges, so this benchmark does
not validate the FEA. The published J is itself Appendix 2's beam-on-ring formula, so
the comparison shows the same gap seen on the reference flanges: on thick hubs the FEA
ring twist exceeds the Appendix 2 rigidity, which is why the rigidity check uses the
larger of the two (see "Ring rotation" in Flange_Axisymmetric_M2_Reference_Flanges.md).
The FEA J for the VES and ORNL cases (no published J) is printed by the script.

## Sources looked at and not used

Worked examples without complete inputs or results, with inconsistent numbers, without
flange stress results (loose and blind flanges only), behind a sign-in or bot check, or
in copyrighted books were not used.
