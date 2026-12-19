/**
 * B16.5 pressure-temperature ratings for the flange page's NC-3658.3 and
 * Kellogg checks. Written by scripts/flange-rating-table-from-reference.mjs
 * from the owner's ASME reference notes (docs/flange-source-data/); do not
 * edit by hand. ASME B16.5 values taken from unofficial copies, not checked
 * against the licensed ASME copy.
 */
export const DEFAULT_FLANGE_RATING_TABLE = Object.freeze({
 "schema": "flange-rating-table/v1",
 "sourceFile": {
  "name": "asme_viii_app2_flange_reference.md",
  "path": "docs/flange-source-data/material-reference/",
  "sha256": "28d24d5b83e9dd1610a043dba388cedf8cc0d9998ebf985645c025e3d729ca91"
 },
 "caveat": "ASME B16.5 pressure-temperature ratings as listed in the owner's reference notes, which another agent copied from a non-ASME mirror of B16.5-2025 and the Fike TB8106 bulletin (B16.5-2017); not checked against the licensed ASME copy.",
 "materials": [
  {
   "material": "SA-105",
   "group": "1.1",
   "line": 30
  },
  {
   "material": "SA-350 LF2 Cl.1",
   "group": "1.1",
   "line": 30
  },
  {
   "material": "SA-182 F316",
   "group": "2.2",
   "line": 30
  },
  {
   "material": "SA-182 F304",
   "group": "2.1",
   "line": 30
  },
  {
   "material": "SA-182 F304L",
   "group": "2.3",
   "line": 30
  },
  {
   "material": "SA-182 F316L",
   "group": "2.3",
   "line": 30
  }
 ],
 "ratings": [
  {
   "group": "1.1",
   "flangeClass": 150,
   "tempsF": [
    100,
    200,
    300,
    400,
    500,
    600,
    650,
    700,
    750,
    800
   ],
   "psig": [
    285,
    260,
    230,
    200,
    170,
    140,
    125,
    110,
    95,
    80
   ],
   "lowestF": -20,
   "table": "Table 2-1.1C",
   "edition": "2025 (2017 via Fike)",
   "source": "ASME B16.5 [NON-ASME MIRROR]; corroborated via Fike TB8106 [NON-ASME VENDOR]",
   "page": "Printed p. 26 (PDF p. 47)"
  },
  {
   "group": "1.1",
   "flangeClass": 300,
   "tempsF": [
    100,
    200,
    300,
    400,
    500,
    600,
    650,
    700,
    750,
    800
   ],
   "psig": [
    740,
    680,
    655,
    635,
    605,
    570,
    550,
    530,
    505,
    410
   ],
   "lowestF": -20,
   "table": "Table 2-1.1C",
   "edition": "2025 (2017 via Fike)",
   "source": "ASME B16.5 [NON-ASME MIRROR]; corroborated via Fike TB8106 [NON-ASME VENDOR]",
   "page": "Printed p. 26 (PDF p. 47)"
  },
  {
   "group": "1.1",
   "flangeClass": 400,
   "tempsF": [
    100,
    200,
    300,
    400,
    500,
    600,
    650,
    700,
    750,
    800
   ],
   "psig": [
    985,
    905,
    870,
    845,
    805,
    755,
    730,
    710,
    675,
    550
   ],
   "lowestF": -20,
   "table": "Table 2-1.1C",
   "edition": "2025",
   "source": "ASME B16.5 [NON-ASME MIRROR]",
   "page": "Printed p. 26 (PDF p. 47)"
  },
  {
   "group": "1.1",
   "flangeClass": 600,
   "tempsF": [
    100,
    200,
    300,
    400,
    500,
    600,
    650,
    700,
    750,
    800
   ],
   "psig": [
    1480,
    1360,
    1310,
    1265,
    1205,
    1135,
    1100,
    1060,
    1015,
    825
   ],
   "lowestF": -20,
   "table": "Table 2-1.1C",
   "edition": "2025 (2017 via Fike)",
   "source": "ASME B16.5 [NON-ASME MIRROR]; corroborated via Fike TB8106 [NON-ASME VENDOR]",
   "page": "Printed p. 26 (PDF p. 47)"
  },
  {
   "group": "1.1",
   "flangeClass": 900,
   "tempsF": [
    100,
    200,
    300,
    400,
    500,
    600,
    650,
    700,
    750,
    800
   ],
   "psig": [
    2220,
    2035,
    1965,
    1900,
    1810,
    1705,
    1650,
    1590,
    1520,
    1235
   ],
   "lowestF": -20,
   "table": "Table 2-1.1C",
   "edition": "2025 (2017 via Fike)",
   "source": "ASME B16.5 [NON-ASME MIRROR]; corroborated via Fike TB8106 [NON-ASME VENDOR]",
   "page": "Printed p. 26 (PDF p. 47)"
  },
  {
   "group": "1.1",
   "flangeClass": 1500,
   "tempsF": [
    100,
    200,
    300,
    400,
    500,
    600,
    650,
    700,
    750,
    800
   ],
   "psig": [
    3705,
    3395,
    3270,
    3170,
    3015,
    2840,
    2745,
    2655,
    2535,
    2055
   ],
   "lowestF": -20,
   "table": "Table 2-1.1C",
   "edition": "2025 (2017 via Fike)",
   "source": "ASME B16.5 [NON-ASME MIRROR]; corroborated via Fike TB8106 [NON-ASME VENDOR]",
   "page": "Printed p. 26 (PDF p. 47)"
  },
  {
   "group": "1.1",
   "flangeClass": 2500,
   "tempsF": [
    100,
    200,
    300,
    400,
    500,
    600,
    650,
    700,
    750,
    800
   ],
   "psig": [
    6170,
    5655,
    5450,
    5280,
    5025,
    4730,
    4575,
    4425,
    4230,
    3430
   ],
   "lowestF": -20,
   "table": "Table 2-1.1C",
   "edition": "2025 (2017 via Fike)",
   "source": "ASME B16.5 [NON-ASME MIRROR]; corroborated via Fike TB8106 [NON-ASME VENDOR]",
   "page": "Printed p. 26 (PDF p. 47)"
  },
  {
   "group": "2.2",
   "flangeClass": 150,
   "tempsF": [
    100,
    200,
    300,
    400,
    500,
    600,
    650,
    700,
    750,
    800
   ],
   "psig": [
    275,
    235,
    215,
    195,
    170,
    140,
    125,
    110,
    95,
    80
   ],
   "lowestF": -20,
   "table": "Table 2-2.2C",
   "edition": "2025 (2017 via Fike)",
   "source": "ASME B16.5 [NON-ASME MIRROR]; corroborated via Fike TB8106 [NON-ASME VENDOR]",
   "page": "Printed p. 56 (PDF p. 77)"
  },
  {
   "group": "2.2",
   "flangeClass": 300,
   "tempsF": [
    100,
    200,
    300,
    400,
    500,
    600,
    650,
    700,
    750,
    800
   ],
   "psig": [
    720,
    620,
    560,
    515,
    480,
    450,
    440,
    435,
    425,
    420
   ],
   "lowestF": -20,
   "table": "Table 2-2.2C",
   "edition": "2025 (2017 via Fike)",
   "source": "ASME B16.5 [NON-ASME MIRROR]; corroborated via Fike TB8106 [NON-ASME VENDOR]",
   "page": "Printed p. 56 (PDF p. 77)"
  },
  {
   "group": "2.2",
   "flangeClass": 400,
   "tempsF": [
    100,
    200,
    300,
    400,
    500,
    600,
    650,
    700,
    750,
    800
   ],
   "psig": [
    960,
    825,
    745,
    685,
    635,
    600,
    590,
    580,
    570,
    565
   ],
   "lowestF": -20,
   "table": "Table 2-2.2C",
   "edition": "2025",
   "source": "ASME B16.5 [NON-ASME MIRROR]",
   "page": "Printed p. 56 (PDF p. 77)"
  },
  {
   "group": "2.2",
   "flangeClass": 600,
   "tempsF": [
    100,
    200,
    300,
    400,
    500,
    600,
    650,
    700,
    750,
    800
   ],
   "psig": [
    1440,
    1240,
    1120,
    1025,
    955,
    900,
    885,
    870,
    855,
    845
   ],
   "lowestF": -20,
   "table": "Table 2-2.2C",
   "edition": "2025 (2017 via Fike)",
   "source": "ASME B16.5 [NON-ASME MIRROR]; corroborated via Fike TB8106 [NON-ASME VENDOR]",
   "page": "Printed p. 56 (PDF p. 77)"
  },
  {
   "group": "2.2",
   "flangeClass": 900,
   "tempsF": [
    100,
    200,
    300,
    400,
    500,
    600,
    650,
    700,
    750,
    800
   ],
   "psig": [
    2160,
    1860,
    1680,
    1540,
    1435,
    1355,
    1325,
    1305,
    1280,
    1265
   ],
   "lowestF": -20,
   "table": "Table 2-2.2C",
   "edition": "2025 (2017 via Fike)",
   "source": "ASME B16.5 [NON-ASME MIRROR]; corroborated via Fike TB8106 [NON-ASME VENDOR]",
   "page": "Printed p. 56 (PDF p. 77)"
  },
  {
   "group": "2.2",
   "flangeClass": 1500,
   "tempsF": [
    100,
    200,
    300,
    400,
    500,
    600,
    650,
    700,
    750,
    800
   ],
   "psig": [
    3600,
    3095,
    2795,
    2570,
    2390,
    2255,
    2210,
    2170,
    2135,
    2110
   ],
   "lowestF": -20,
   "table": "Table 2-2.2C",
   "edition": "2025 (2017 via Fike)",
   "source": "ASME B16.5 [NON-ASME MIRROR]; corroborated via Fike TB8106 [NON-ASME VENDOR]",
   "page": "Printed p. 56 (PDF p. 77)"
  },
  {
   "group": "2.2",
   "flangeClass": 2500,
   "tempsF": [
    100,
    200,
    300,
    400,
    500,
    600,
    650,
    700,
    750,
    800
   ],
   "psig": [
    6000,
    5160,
    4660,
    4280,
    3980,
    3760,
    3680,
    3620,
    3560,
    3520
   ],
   "lowestF": -20,
   "table": "Table 2-2.2C",
   "edition": "2025 (2017 via Fike)",
   "source": "ASME B16.5 [NON-ASME MIRROR]; corroborated via Fike TB8106 [NON-ASME VENDOR]",
   "page": "Printed p. 56 (PDF p. 77)"
  }
 ]
});
