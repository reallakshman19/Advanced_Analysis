# Flange page source data

Source data behind the flange database and the flange page (`flange.html`), saved here at the owner's request on 2026-12-19.

None of it is checked against controlled ASME copies. It is reference and regression material, not a code source.

## pvelite-data/
Text data files from the owner's PV Elite installation, as uploaded on 2026-12-18 ("PVelite data.zip").
`scripts/flange-database-fill-from-pvelite.mjs` reads three of them to fill `src/core/flange-axisymmetric/flange-database-fill.json`.

| File | What it holds | Used for |
|---|---|---|
| ANSIFlangeDimensions.txt | ASME B16.5 flange dimensions by class and size (inches) | Database fill: weld neck bores (Schedule STD) |
| ASMEFlangeRatings2009M.TXT | ASME B16.5-2009 pressure-temperature ratings by material group (metric) | Not read by the app (reference) |
| BoltData.txt | Bolt root areas and dimensions, TEMA and UNC series | Database fill: bolt root area |
| FlangeGrades.txt | B16.5 material group names | Not read by the app (reference) |
| GasketsApp2.txt | ASME VIII-1 Table 2-5.1 gasket factors m and y | Database fill: gasket type list on the page |
| ANSI_A.TXT to ANSI_D.TXT | PV Elite flange drawing files (DXF text); three carry the software vendor's contact address | Not read by the app (reference) |


## pvelite-cases/
The owner's 9 PV Elite flange cases (.FLG, binary input files, PV Elite inputs only) and an empty flange leakage check log template, as uploaded on 2026-12-18 ("ASME Sec VIII Div I Flange Check.zip").
One file was renamed: the "Example 4 Inch #600 CS" case is saved as `4inch#600.FLG`, to match the others and keep a project-style tag out of the public repo. Its contents are unchanged.

There are no PV Elite output reports for these cases, so they are a regression record, not a validation.

## results/
| File | What it holds |
|---|---|
| pvelite-flg-cases-decoded.json | Inputs read from each .FLG file. The fields for Fa and Me and a few factors were identified by inference, not from PV Elite documentation. |
| validation-record.json | 2026-12-18: the Appendix 2 hand calculation on PV Elite's exact inputs and on the database row. |
| page-comparison.md, page-comparison.json | 2026-12-19: the 9 cases on the live flange page (main faae411), against PV Elite's inputs and the 2026-12-18 record. |
| external-load-search.md | 2026-12-18 web search for a published flange example with external loads (none usable found). |

## material-reference/
| File | What it holds |
|---|---|
| asme_viii_app2_flange_reference.md | The owner's ASME VIII-1 Appendix 2 reference notes: ASME II-D allowables and moduli, B16.5 data, as collected by another agent from unofficial copies. |
| flange-material-table.json | The material table built from those notes by `scripts/flange-material-table-from-reference.mjs`; the page's built-in default (`src/workspace/flange-appendix2/flange-material-table-data.js`). |

## workbook/
`flange-leakage-check-workbook.xlsx`: the owner's flange leakage check workbook (the "source xlsx"), saved as uploaded at the owner's request on 2026-12-19. Its sheets (FLANGECHK, flange and gasket, bolt data, gasket, allowable stresses for flange and bolt, modulus of elasticity) are the source of the workbook input set on the flange page and of `src/core/flange-axisymmetric/appendix2-workbook-18in-cl300-case.json`. It carries the original project, client and document details.
