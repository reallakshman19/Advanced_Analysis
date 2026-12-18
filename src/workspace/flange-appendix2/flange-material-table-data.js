/**
 * The built-in flange material table, the flange page default (owner's choice and
 * publishing approval, 2026-12-18). Built by scripts/flange-material-table-from-reference.mjs
 * from the owner's ASME VIII-1 Appendix 2 reference notes: ASME II-D values taken from
 * unofficial copies, not checked against the licensed ASME copy. Each value carries its
 * table, line and edition in the lookup's note.
 */
export const DEFAULT_FLANGE_MATERIAL_TABLE = Object.freeze({
 "schema": "flange-material-table/v1",
 "sourceFile": {
  "name": "asme_viii_app2_flange_reference.md",
  "sha256": "28d24d5b83e9dd1610a043dba388cedf8cc0d9998ebf985645c025e3d729ca91"
 },
 "caveat": "Values as listed in the owner's reference file, which another agent copied from non-ASME copies of ASME II-D; not checked against a controlled ASME copy.",
 "flange": [
  {
   "id": "SA-105||",
   "material": "SA-105",
   "minIn": null,
   "maxIn": null,
   "description": "SA-105 (Line 32; Notes G10, S1, T2) / SA-105 (Line 32; Note T2 time-dependent)",
   "lowestF": -20,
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
   "ksi": [
    20,
    20,
    20,
    20,
    19.6,
    18.4,
    17.8,
    17.2,
    14.8,
    12
   ],
   "table": "Table 1A",
   "edition": "2013 (checked unrevised in 2019 Metric)",
   "source": "ASME BPVC Section II Part D (Customary) [NON-ASME MIRROR]",
   "page": "Printed pp. 18-20 (PDF pp. 67-69) | Non-ASME mirror: https://fastcdn.pro/filegallery/fouladline.com/DOCUMENT-STANDARD/ASME%20CODE/Asme-Section-II-materials-part-d-properties-customary-2013-www.fouladline.com.pdf",
   "modulusGroup": "Carbon steels with C > 0.30%"
  },
  {
   "id": "SA-350 LF2 Cl.1||",
   "material": "SA-350 LF2 Cl.1",
   "minIn": null,
   "maxIn": null,
   "description": "SA-350 LF2 Cl.1 (Line 37; Notes G10, T2) / SA-350 LF2 Cl.1 (Line 37; Note T2 time-dependent)",
   "lowestF": -20,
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
   "ksi": [
    20,
    20,
    20,
    20,
    19.6,
    18.4,
    17.8,
    17.2,
    14.8,
    12
   ],
   "table": "Table 1A",
   "edition": "2013 (checked unrevised in 2019 Metric)",
   "source": "ASME BPVC Section II Part D (Customary) [NON-ASME MIRROR]",
   "page": "Printed pp. 18-20 (PDF pp. 67-69) | Non-ASME mirror: https://fastcdn.pro/filegallery/fouladline.com/DOCUMENT-STANDARD/ASME%20CODE/Asme-Section-II-materials-part-d-properties-customary-2013-www.fouladline.com.pdf",
   "modulusGroup": "Carbon steels with C <= 0.30%"
  },
  {
   "id": "SA-182 F304||",
   "material": "SA-182 F304",
   "minIn": null,
   "maxIn": null,
   "description": "SA-182 F304 (<=5 in. Line 36 & >5 in. Line 20; flange-rec non-G5; Notes G12, T8)",
   "lowestF": -20,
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
   "ksi": [
    20,
    16.7,
    15,
    13.8,
    12.9,
    12.3,
    12,
    11.7,
    11.5,
    11.2
   ],
   "table": "Table 1A",
   "edition": "2013 (checked unrevised in 2019 Metric)",
   "source": "ASME BPVC Section II Part D (Customary) [NON-ASME MIRROR]",
   "page": "Printed pp. 90-92 (PDF pp. 139-141) | Non-ASME mirror: https://fastcdn.pro/filegallery/fouladline.com/DOCUMENT-STANDARD/ASME%20CODE/Asme-Section-II-materials-part-d-properties-customary-2013-www.fouladline.com.pdf",
   "modulusGroup": "Material Group G"
  },
  {
   "id": "SA-182 F304L||",
   "material": "SA-182 F304L",
   "minIn": null,
   "maxIn": null,
   "description": "SA-182 F304L (<=5 in. Line 40 & >5 in. Line 36; flange-rec non-G5; Notes G21, T6)",
   "lowestF": -20,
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
   "ksi": [
    16.7,
    14.3,
    12.8,
    11.7,
    10.9,
    10.4,
    10.2,
    10,
    9.8,
    9.7
   ],
   "table": "Table 1A",
   "edition": "2013 (checked unrevised in 2019 Metric)",
   "source": "ASME BPVC Section II Part D (Customary) [NON-ASME MIRROR]",
   "page": "Printed pp. 86-88 (PDF pp. 135-137) | Non-ASME mirror: https://fastcdn.pro/filegallery/fouladline.com/DOCUMENT-STANDARD/ASME%20CODE/Asme-Section-II-materials-part-d-properties-customary-2013-www.fouladline.com.pdf",
   "modulusGroup": "Material Group G"
  },
  {
   "id": "SA-182 F316||5",
   "material": "SA-182 F316",
   "minIn": null,
   "maxIn": 5,
   "description": "SA-182 F316 (<=5 in. Line 2; flange-rec non-G5; Notes G12, T9)",
   "lowestF": -20,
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
   "ksi": [
    20,
    17.3,
    15.6,
    14.3,
    13.3,
    12.6,
    12.3,
    12.1,
    11.9,
    11.8
   ],
   "table": "Table 1A",
   "edition": "2013 (checked unrevised in 2019 Metric)",
   "source": "ASME BPVC Section II Part D (Customary) [NON-ASME MIRROR]",
   "page": "Printed pp. 78-80 (PDF pp. 127-129) | Non-ASME mirror: https://fastcdn.pro/filegallery/fouladline.com/DOCUMENT-STANDARD/ASME%20CODE/Asme-Section-II-materials-part-d-properties-customary-2013-www.fouladline.com.pdf",
   "modulusGroup": "Material Group G"
  },
  {
   "id": "SA-182 F316|5|",
   "material": "SA-182 F316",
   "minIn": 5,
   "maxIn": null,
   "description": "SA-182 F316 (>5 in. Line 36; flange-rec non-G5; Notes G12, T9)",
   "lowestF": -20,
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
   "ksi": [
    20,
    17.3,
    15.6,
    14.3,
    13.3,
    12.6,
    12.3,
    12.1,
    11.9,
    11.8
   ],
   "table": "Table 1A",
   "edition": "2013 (checked unrevised in 2019 Metric)",
   "source": "ASME BPVC Section II Part D (Customary) [NON-ASME MIRROR]",
   "page": "Printed pp. 74-76 (PDF pp. 123-125) | Non-ASME mirror: https://fastcdn.pro/filegallery/fouladline.com/DOCUMENT-STANDARD/ASME%20CODE/Asme-Section-II-materials-part-d-properties-customary-2013-www.fouladline.com.pdf",
   "modulusGroup": "Material Group G"
  },
  {
   "id": "SA-182 F316L||",
   "material": "SA-182 F316L",
   "minIn": null,
   "maxIn": null,
   "description": "SA-182 F316L (<=5 in. Line 6 & >5 in. Line 2; flange-rec non-G5; Note G21)",
   "lowestF": -20,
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
   "ksi": [
    16.7,
    14.2,
    12.7,
    11.7,
    10.9,
    10.4,
    10.2,
    10,
    9.8,
    9.6
   ],
   "table": "Table 1A",
   "edition": "2013 (checked unrevised in 2019 Metric)",
   "source": "ASME BPVC Section II Part D (Customary) [NON-ASME MIRROR]",
   "page": "Printed pp. 74-76 (PDF pp. 123-125) | Non-ASME mirror: https://fastcdn.pro/filegallery/fouladline.com/DOCUMENT-STANDARD/ASME%20CODE/Asme-Section-II-materials-part-d-properties-customary-2013-www.fouladline.com.pdf",
   "modulusGroup": "Material Group G"
  }
 ],
 "bolting": [
  {
   "id": "SA-193 B7||2.5",
   "material": "SA-193 B7",
   "minIn": null,
   "maxIn": 2.5,
   "description": "SA-193 B7 (<=2-1/2 in.; Line 31) / SA-193 B7 (<=2-1/2 in.; Line 31; Note T5)",
   "lowestF": -20,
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
   "ksi": [
    25,
    25,
    25,
    25,
    25,
    25,
    25,
    25,
    23.6,
    21
   ],
   "table": "Table 3",
   "edition": "2013 (checked unrevised in 2019 Metric)",
   "source": "ASME BPVC Section II Part D (Customary) [NON-ASME MIRROR]",
   "page": "Printed pp. 352-354 (PDF pp. 401-403) | Non-ASME mirror: https://fastcdn.pro/filegallery/fouladline.com/DOCUMENT-STANDARD/ASME%20CODE/Asme-Section-II-materials-part-d-properties-customary-2013-www.fouladline.com.pdf"
  },
  {
   "id": "SA-320 L7||2.5",
   "material": "SA-320 L7",
   "minIn": null,
   "maxIn": 2.5,
   "description": "SA-320 L7 (<=2-1/2 in.; Line 32; VIII-1 max 800 F)",
   "lowestF": -20,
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
   "ksi": [
    25,
    25,
    25,
    25,
    25,
    25,
    25,
    25,
    23.6,
    21
   ],
   "table": "Table 3",
   "edition": "2013 (checked unrevised in 2019 Metric)",
   "source": "ASME BPVC Section II Part D (Customary) [NON-ASME MIRROR]",
   "page": "Printed pp. 352-354 (PDF pp. 401-403) | Non-ASME mirror: https://fastcdn.pro/filegallery/fouladline.com/DOCUMENT-STANDARD/ASME%20CODE/Asme-Section-II-materials-part-d-properties-customary-2013-www.fouladline.com.pdf"
  },
  {
   "id": "SA-193 B8M Cl.1||",
   "material": "SA-193 B8M Cl.1",
   "minIn": null,
   "maxIn": null,
   "description": "SA-193 B8M Cl.1 (Line 5; Notes G5, G6, T11)",
   "lowestF": -20,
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
   "ksi": [
    18.8,
    17.7,
    15.6,
    14.3,
    13.3,
    12.6,
    12.3,
    12.1,
    11.9,
    11.7
   ],
   "table": "Table 3",
   "edition": "2013 (checked unrevised in 2019 Metric)",
   "source": "ASME BPVC Section II Part D (Customary) [NON-ASME MIRROR]",
   "page": "Printed pp. 360-362 (PDF pp. 409-411) | Non-ASME mirror: https://fastcdn.pro/filegallery/fouladline.com/DOCUMENT-STANDARD/ASME%20CODE/Asme-Section-II-materials-part-d-properties-customary-2013-www.fouladline.com.pdf"
  },
  {
   "id": "SA-193 B8M Cl.2||0.75",
   "material": "SA-193 B8M Cl.2",
   "minIn": null,
   "maxIn": 0.75,
   "description": "SA-193 B8M Cl.2 (<=3/4 in.; Line 17; Note G8)",
   "lowestF": -20,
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
   "ksi": [
    22,
    22,
    22,
    22,
    22,
    22,
    22,
    22,
    22,
    22
   ],
   "table": "Table 3",
   "edition": "2013 (checked unrevised in 2019 Metric)",
   "source": "ASME BPVC Section II Part D (Customary) [NON-ASME MIRROR]",
   "page": "Printed pp. 360-362 (PDF pp. 409-411) | Non-ASME mirror: https://fastcdn.pro/filegallery/fouladline.com/DOCUMENT-STANDARD/ASME%20CODE/Asme-Section-II-materials-part-d-properties-customary-2013-www.fouladline.com.pdf"
  },
  {
   "id": "SA-193 B8M Cl.2|0.75|1",
   "material": "SA-193 B8M Cl.2",
   "minIn": 0.75,
   "maxIn": 1,
   "description": "SA-193 B8M Cl.2 (3/4 < t <= 1 in.; Line 15; Note G8)",
   "lowestF": -20,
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
   "ksi": [
    20,
    20,
    20,
    20,
    20,
    20,
    20,
    20,
    20,
    20
   ],
   "table": "Table 3",
   "edition": "2013 (checked unrevised in 2019 Metric)",
   "source": "ASME BPVC Section II Part D (Customary) [NON-ASME MIRROR]",
   "page": "Printed pp. 360-362 (PDF pp. 409-411) | Non-ASME mirror: https://fastcdn.pro/filegallery/fouladline.com/DOCUMENT-STANDARD/ASME%20CODE/Asme-Section-II-materials-part-d-properties-customary-2013-www.fouladline.com.pdf"
  },
  {
   "id": "SA-193 B8M Cl.2|1|1.25",
   "material": "SA-193 B8M Cl.2",
   "minIn": 1,
   "maxIn": 1.25,
   "description": "SA-193 B8M Cl.2 (1 < t <= 1-1/4 in.; Line 12; Note G8)",
   "lowestF": -20,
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
   "ksi": [
    18.8,
    17.7,
    16.3,
    16.3,
    16.3,
    16.3,
    16.3,
    16.3,
    16.3,
    16.3
   ],
   "table": "Table 3",
   "edition": "2013 (checked unrevised in 2019 Metric)",
   "source": "ASME BPVC Section II Part D (Customary) [NON-ASME MIRROR]",
   "page": "Printed pp. 360-362 (PDF pp. 409-411) | Non-ASME mirror: https://fastcdn.pro/filegallery/fouladline.com/DOCUMENT-STANDARD/ASME%20CODE/Asme-Section-II-materials-part-d-properties-customary-2013-www.fouladline.com.pdf"
  },
  {
   "id": "SA-193 B8M Cl.2|1.25|1.5",
   "material": "SA-193 B8M Cl.2",
   "minIn": 1.25,
   "maxIn": 1.5,
   "description": "SA-193 B8M Cl.2 (1-1/4 < t <= 1-1/2 in.; Line 9; Note G8)",
   "lowestF": -20,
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
   "ksi": [
    18.8,
    17.7,
    15.6,
    14.3,
    13.3,
    12.6,
    12.5,
    12.5,
    12.5,
    12.5
   ],
   "table": "Table 3",
   "edition": "2013 (checked unrevised in 2019 Metric)",
   "source": "ASME BPVC Section II Part D (Customary) [NON-ASME MIRROR]",
   "page": "Printed pp. 360-362 (PDF pp. 409-411) | Non-ASME mirror: https://fastcdn.pro/filegallery/fouladline.com/DOCUMENT-STANDARD/ASME%20CODE/Asme-Section-II-materials-part-d-properties-customary-2013-www.fouladline.com.pdf"
  }
 ],
 "modulus": [
  {
   "group": "Carbon steels with C <= 0.30%",
   "description": "Carbon steels with C <= 0.30% (SA-350 LF2 Cl.1; optional <=0.30% C SA-105)",
   "tempsF": [
    70,
    200,
    300,
    400,
    500,
    600,
    700,
    800
   ],
   "msi": [
    29.4,
    28.8,
    28.3,
    27.9,
    27.3,
    26.5,
    25.5,
    24.2
   ],
   "table": "Table TM-1",
   "edition": "2013",
   "source": "ASME BPVC Section II Part D (Customary) [NON-ASME MIRROR]",
   "page": "Printed pp. 785-787 (PDF pp. 834-836) | Non-ASME mirror: https://fastcdn.pro/filegallery/fouladline.com/DOCUMENT-STANDARD/ASME%20CODE/Asme-Section-II-materials-part-d-properties-customary-2013-www.fouladline.com.pdf"
  },
  {
   "group": "Carbon steels with C > 0.30%",
   "description": "Carbon steels with C > 0.30% (SA-105 spec max 0.35% C)",
   "tempsF": [
    70,
    200,
    300,
    400,
    500,
    600,
    700,
    800
   ],
   "msi": [
    29.2,
    28.6,
    28.1,
    27.7,
    27.1,
    26.4,
    25.3,
    24
   ],
   "table": "Table TM-1",
   "edition": "2013",
   "source": "ASME BPVC Section II Part D (Customary) [NON-ASME MIRROR]",
   "page": "Printed pp. 785-787 (PDF pp. 834-836) | Non-ASME mirror: https://fastcdn.pro/filegallery/fouladline.com/DOCUMENT-STANDARD/ASME%20CODE/Asme-Section-II-materials-part-d-properties-customary-2013-www.fouladline.com.pdf"
  },
  {
   "group": "Material Group C",
   "description": "Material Group C (Note 3: 1Cr-1/5Mo; SA-193 B7 & SA-320 L7)",
   "tempsF": [
    70,
    200,
    300,
    400,
    500,
    600,
    700,
    800
   ],
   "msi": [
    29.6,
    29,
    28.5,
    28,
    27.4,
    26.9,
    26.2,
    25.6
   ],
   "table": "Table TM-1",
   "edition": "2013",
   "source": "ASME BPVC Section II Part D (Customary) [NON-ASME MIRROR]",
   "page": "Printed pp. 785-787 (PDF pp. 834-836) | Non-ASME mirror: https://fastcdn.pro/filegallery/fouladline.com/DOCUMENT-STANDARD/ASME%20CODE/Asme-Section-II-materials-part-d-properties-customary-2013-www.fouladline.com.pdf"
  },
  {
   "group": "Material Group G",
   "description": "Material Group G (Note 7: 18Cr-8Ni & 16Cr-12Ni-2Mo; F304/L, F316/L, B8M Cl.1/2)",
   "tempsF": [
    70,
    200,
    300,
    400,
    500,
    600,
    700,
    800
   ],
   "msi": [
    28.3,
    27.5,
    27,
    26.4,
    25.9,
    25.3,
    24.8,
    24.1
   ],
   "table": "Table TM-1",
   "edition": "2013",
   "source": "ASME BPVC Section II Part D (Customary) [NON-ASME MIRROR]",
   "page": "Printed pp. 785-787 (PDF pp. 834-836) | Non-ASME mirror: https://fastcdn.pro/filegallery/fouladline.com/DOCUMENT-STANDARD/ASME%20CODE/Asme-Section-II-materials-part-d-properties-customary-2013-www.fouladline.com.pdf"
  }
 ],
 "excludedRows": [
  {
   "description": "SA-182 F304 (<=5 in. Line 37; Notes G5 not-for-flanges, G12, T7)",
   "reason": "Note G5: not recommended for flanges of gasketed joints"
  },
  {
   "description": "SA-182 F304 (>5 in. Line 19; Notes G5 not-for-flanges, G12, T7)",
   "reason": "Note G5: not recommended for flanges of gasketed joints"
  },
  {
   "description": "SA-182 F304L (<=5 in. Line 39; Notes G5 not-for-flanges, G21, T4)",
   "reason": "Note G5: not recommended for flanges of gasketed joints"
  },
  {
   "description": "SA-182 F304L (>5 in. Line 35; Notes G5 not-for-flanges, G21, T4)",
   "reason": "Note G5: not recommended for flanges of gasketed joints"
  },
  {
   "description": "SA-182 F316 (<=5 in. Line 1; Notes G5 not-for-flanges, G12, T8)",
   "reason": "Note G5: not recommended for flanges of gasketed joints"
  },
  {
   "description": "SA-182 F316 (>5 in. Line 35; Notes G5 not-for-flanges, G12, T8)",
   "reason": "Note G5: not recommended for flanges of gasketed joints"
  },
  {
   "description": "SA-182 F316L (<=5 in. Line 5 & >5 in. Line 1; Notes G5 not-for-flanges, G21)",
   "reason": "Note G5: not recommended for flanges of gasketed joints"
  },
  {
   "description": "SA-105 (Line 42; ASME VIII Div. 2 / Sec. III / XII)",
   "reason": "Allowable stress (VIII-2 comparison): another code's value, kept for comparison only"
  },
  {
   "description": "ASTM A105 (ASME B31.3 Ch. IX High-Pressure Piping)",
   "reason": "Allowable stress S (B31.3 High-Pressure comparison): another code's value, kept for comparison only"
  },
  {
   "description": "SA-105 (Line 15; ASME III Cl.1 & pre-2007 VIII-2)",
   "reason": "Design stress intensity Sm (Sec. III Cl.1 comparison): another code's value, kept for comparison only"
  }
 ]
});
