# Search for a published flange example with external loads (Fa, Me)

Date: 2026-12-18. Asked by the owner ("Search for one").

Goal: a published ASME VIII-1 Appendix 2 / VIII-2 4.16 flange example with a nonzero
external axial force (FA) and/or bending moment (ME), with full inputs and printed
results, to check the app's 4ME/G term in Am and its Moe term.

Result: none found that is usable. The Fa/Me terms still have no published check.

## What was read (official or publisher pages only)

| Source | What it holds | Usable? |
|---|---|---|
| kezareng.com/validation (Kezar Engineering) | Flange cases E4.16.1, E4.16.2 (PTB-3-2013) and Jawad & Farr 10.13; its own notes say the flange module does not check external axial force or bending moment | No external loads |
| kezareng.com/doc/bfd | Describes eq. 4.16.7 Am = max[(Wm1 + FA + 4ME/G)/Sb, Wm2/Sa] and Moe from eq. 4.16.16, Moe not multiplied by Bsc; no numeric case with FA/ME | Equations only |
| kezareng.com/articles/asme-viii-1-2025-flange-design-changes | One line: ME = 50 kN m on its example flange (G = 857.75 mm) gives 4ME/G = 233 kN and +17% required bolt area; no Moe, stresses or full inputs printed with ME | No |
| pipingtoolset.com/guides/bolted-flange-external-loads | NPS 6 Cl 300 example: Kellogg equivalent pressure (Peq 756.8 psig) and NC-3658.3 only; says "run Part 4.16 with ME = 24,000 in-lb, FA = 2,000 lbf" but prints no 4.16 results; several inputs marked assumed | No 4.16 results |
| pveng.com Loads_On_Flanges.pdf (Pressure Vessel Engineering Ltd) | Appendix 2 sheets, internal pressure only (external terms printed as 0) | No |
| questjournals.org JRME 7(11) A07110106, Stikvoort 2021 | NPS 16 Cl 300 WN, allowable-moment approaches (equivalent pressure, NC-3658.3 etc.); no hub/radial/tangential stresses, no 4.16 | No (different method) |
| thinkcei.atlassian.net CEI DesignCalcs knowledge base | Field definitions for Fa and moment inputs; no numeric example | No |
| docs.hexagonppm.com CodeCalc/PV Elite help | PV Elite turns external loads into an equivalent pressure; no example | No (different method) |
| Code Case 2901 (engineering.com copy of ASME text) | FM table for B16.5 flanges; no worked example | No |
| ANSI webstore PTB-3-2013 preview; ASME PTB-4-2021 table of contents | E4.16.1 integral and E4.16.2 loose; titles do not mention external loads | Not shown |

Not read: engineering.moonish.biz comparison PDF (host blocked here); ScienceDirect
"Comparative study of design methods for bolted flanges subjected to external loading"
(paywalled, abstract page did not load). Scribd/studocu/studmed copies skipped as unofficial.

## Note on method
PV Elite, CodeCalc, the Kellogg screen and Code Case 2901 handle external loads by an
equivalent pressure or an allowable-moment check, not by the VIII-2 4.16 Moe term the app
uses. A result from those methods would not check the app's Moe.

## Ways that would close the gap
- A licensed PV Elite (VIII-2 4.16 flange option) or COMPRESS run with FA/ME, output printed.
- The PTB-3/PTB-4 E4.16 example pages, if they carry nonzero FA/ME (not visible in the previews).
