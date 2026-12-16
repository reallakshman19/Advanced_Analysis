/**
 * Material allowables and elastic moduli read from the owner's 18 inch flange
 * leakage workbook (its ALLOWABLE STRESS FLANGE, ALLOWABLE STRESS BOLT and
 * MODULUS OF ELASTICITY sheets), offered with the workbook input set. They are
 * NOT checked against the owner's controlled ASME copy; each value carries
 * WORKBOOK_SOURCED_STATUS so the UI and reports can show where it came from.
 *
 * Only the rows the workbook keys for selection (its UNIQUEKEY column) are
 * kept: 13 flange rows, 12 bolting rows and the 4 modulus rows those flange
 * rows point to. Values are as tabulated: allowables in ksi against deg F
 * (100 to 1500 or 1650), moduli in 10^6 psi against deg F (-325 to 1500).
 * Empty and "..." cells are null.
 *
 * Lookup (materialPropertiesFromWorkbook):
 *  - temperature deg C -> deg F as 1.8 T + 32, as in the workbook;
 *  - allowables: linear in deg F between the nearest tabulated values; at or
 *    below 100 deg F the 100 deg F value (the tables start at -20 to 100 deg F),
 *    and nothing below -20 deg F or above the last tabulated value;
 *  - moduli: linear in deg F between tabulated values, nothing outside them;
 *  - size ranges: the flange row by ring thickness in inches, the bolting row
 *    by nominal bolt diameter in inches, both from the row's size text;
 *  - 1 ksi = 6.89475728 MPa, as in the workbook.
 * A value that cannot be looked up comes back null with the reason, and the
 * caller keeps its placeholder.
 */

import { WORKBOOK_SOURCED_STATUS } from './workbook-sourced-inputs.js';

const KSI_TO_MPA = 6.89475728;
const MIN_TABLE_TEMP_F = -20;

export const FLANGE_TABLE_TEMPS_F = Object.freeze([100, 150, 200, 250, 300, 350, 400, 450, 500, 550, 600, 650, 700, 750, 800, 850, 900, 950, 1000, 1050, 1100, 1150, 1200, 1250, 1300, 1350, 1400, 1450, 1500]);
export const FLANGE_ALLOWABLE_ROWS = Object.freeze([
  Object.freeze({ sheetRow: 3, key: "ASTM A\u2013105", spec: "ASTM A\u2013105", grade: "...", uns: "K03504", size: "...", pNo: "1", group: "2", modulusRow: 1, ksi: Object.freeze([24, 22.6, 22, 21.6, 21.2, 20.9, 20.5, 20.1, 19.6, 19, 18.4, 17.8, 17.2, 14.8, 12, 9.3, 6.7, 4, 2.5, null, null, null, null, null, null, null, null, null, null]) }),
  Object.freeze({ sheetRow: 24, key: "ASTM A\u2013182 Gr-F316L", spec: "ASTM A\u2013182", grade: "F316L", uns: "S31603", size: "t  > 5", pNo: "8", group: "1", modulusRow: 9, ksi: Object.freeze([16.7, 16.7, 16.7, 16.7, 16.7, 16.4, 15.7, 15.2, 14.8, 14.4, 14, 13.7, 13.5, 13.2, 12.9, 12.7, null, null, null, null, null, null, null, null, null, null, null, null, null]) }),
  Object.freeze({ sheetRow: 25, key: "ASTM A\u2013182 Gr-F316L", spec: "ASTM A\u2013182", grade: "F316L", uns: "S31603", size: "t \u2264 5", pNo: "8", group: "1", modulusRow: 9, ksi: Object.freeze([16.7, 16.7, 16.7, 16.7, 16.7, 16.4, 15.7, 15.2, 14.8, 14.4, 14, 13.7, 13.5, 13.2, 12.9, 12.7, null, null, null, null, null, null, null, null, null, null, null, null, null]) }),
  Object.freeze({ sheetRow: 26, key: "ASTM A\u2013182 Gr-F316", spec: "ASTM A\u2013182", grade: "F316", uns: "S31600", size: "t  > 5", pNo: "8", group: "1", modulusRow: 9, ksi: Object.freeze([20, 20, 20, 20, 20, 20, 19.3, 18.6, 18, 17.4, 17, 16.6, 16.3, 16.1, 15.9, 15.7, 15.6, 15.4, 15.3, 15.1, 12.4, 9.8, 7.4, 5.6, 4.2, 3.2, 2.4, 1.8, 1.4]) }),
  Object.freeze({ sheetRow: 28, key: "ASTM A\u2013182 Gr-F316", spec: "ASTM A\u2013182", grade: "F316", uns: "S31600", size: "t \u2264 5", pNo: "8", group: "1", modulusRow: 9, ksi: Object.freeze([20, 20, 20, 20, 20, 20, 19.3, 18.6, 18, 17.4, 17, 16.6, 16.3, 16.1, 15.9, 15.7, 15.6, 15.4, 15.3, 15.1, 12.4, 9.8, 7.4, 5.6, 4.2, 3.2, 2.4, 1.8, 1.4]) }),
  Object.freeze({ sheetRow: 74, key: "ASTM A\u2013350 Gr-LF2  Class 1", spec: "ASTM A\u2013350", grade: "LF2", uns: "K03011", size: "...", pNo: "1", group: "2", modulusRow: 1, ksi: Object.freeze([24, 22.6, 22, 21.6, 21.2, 20.9, 20.5, 20.1, 19.6, 19, 18.4, 17.8, 16.9, 13.9, 11.4, 8.7, 5.9, 4, 2.5, null, null, null, null, null, null, null, null, null, null]) }),
  Object.freeze({ sheetRow: 161, key: "ASTM A\u2013516  Gr-60", spec: "ASTM A\u2013516", grade: "60", uns: "K02100", size: "...", pNo: "1", group: "1", modulusRow: 1, ksi: Object.freeze([21.3, 20, 19.5, 19.2, 18.9, 18.6, 18.2, 17.8, 17.4, 16.9, 16.4, 15.8, 15.3, 13.9, 11.4, 8.7, 5.9, 4, 2.5, null, null, null, null, null, null, null, null, null, null]) }),
  Object.freeze({ sheetRow: 322, key: "ASTM A\u2013182  Gr-F55", spec: "ASTM A\u2013182", grade: "F55", uns: "S32760", size: "...", pNo: "10H", group: "1", modulusRow: 120, ksi: Object.freeze([31.1, null, 30.2, null, 29.2, 29.2, 29.2, 29.2, 29.2, 29.2, 29.2, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null]) }),
  Object.freeze({ sheetRow: 323, key: "ASTM A-240 UNS-S32760", spec: "ASTM A-240", grade: "...", uns: "S32760", size: "...", pNo: "10H", group: "1", modulusRow: 120, ksi: Object.freeze([31.1, null, 30.2, null, 29.2, 29.2, 29.2, 29.2, 29.2, 29.2, 29.2, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null]) }),
  Object.freeze({ sheetRow: 324, key: "ASTM B-564 UNS-N06625", spec: "ASTM B-564", grade: "...", uns: "N06625", size: "4<t \u2264 10", pNo: "43", group: "...", modulusRow: 85, ksi: Object.freeze([31.4, null, 31.4, null, 31.4, null, 30.8, null, 30.2, null, 29.7, 29.4, 29.1, 28.9, 28.6, 28.3, 28, 27.7, 27.4, 27, 26.6, 21, 13.2, null, null, null, null, null, null]) }),
  Object.freeze({ sheetRow: 325, key: "ASTM B-564 UNS-N06625", spec: "ASTM B-564", grade: "...", uns: "N06625", size: "\u2264 4", pNo: "43", group: "...", modulusRow: 85, ksi: Object.freeze([34.3, null, 34.3, null, 34.3, null, 33.6, null, 32.9, null, 32.4, 32.1, 31.8, 31.5, 31.2, 30.9, 30.6, 30.3, 29.9, 29.5, 29, 21, 13.2, null, null, null, null, null, null]) }),
  Object.freeze({ sheetRow: 327, key: "ASTM B-443, GR-2 UNS-N06625", spec: "ASTM B-443", grade: "2", uns: "N06625", size: "...", pNo: "43", group: "...", modulusRow: 85, ksi: Object.freeze([26.7, null, 24.6, null, 23.4, null, 22.4, null, 21.7, null, 21, 20.8, 20.5, 20.3, 20.1, 20, 19.8, 19.7, 19.6, 19.5, 19.4, 19.3, 19.3, 15, 11.6, 8.5, 6.7, 4.9, 3.8]) }),
  Object.freeze({ sheetRow: 328, key: "ASTM B-443, GR-1 UNS-N06625", spec: "ASTM B-443", grade: "1", uns: "N06625", size: "...", pNo: "43", group: "...", modulusRow: 85, ksi: Object.freeze([31.4, null, 31.4, null, 31.4, null, 30.8, null, 30.2, null, 29.7, 29.4, 29.1, 28.9, 28.6, 28.3, 28, 27.7, 27.4, 27, 26.6, 21, 13.2, null, null, null, null, null, null]) }),
]);
export const BOLT_TABLE_TEMPS_F = Object.freeze([100, 150, 200, 250, 300, 350, 400, 450, 500, 550, 600, 650, 700, 750, 800, 850, 900, 950, 1000, 1050, 1100, 1150, 1200, 1250, 1300, 1350, 1400, 1450, 1500, 1550, 1600, 1650]);
export const BOLT_ALLOWABLE_ROWS = Object.freeze([
  Object.freeze({ sheetRow: 30, key: "ASTM A\u2013193  GR B7M", spec: "ASTM A\u2013193", grade: "B7M", cls: "...", size: "\u226421/2", ksi: Object.freeze([20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 18.5, 16.3, 12.5, 8.5, 4.5, null, null, null, null, null, null, null, null, null, null, null, null, null]) }),
  Object.freeze({ sheetRow: 31, key: "ASTM A\u2013320  GR L7M", spec: "ASTM A\u2013320", grade: "L7M", cls: "...", size: "\u226421/2", ksi: Object.freeze([20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 18.5, 16.3, 12.5, 8.5, 4.5, null, null, null, null, null, null, null, null, null, null, null, null, null]) }),
  Object.freeze({ sheetRow: 32, key: "ASTM A\u2013193  GR B7", spec: "ASTM A\u2013193", grade: "B7", cls: "...", size: "21/2  < t \u2264 4", ksi: Object.freeze([23, 23, 23, 23, 23, 23, 23, 23, 23, 23, 23, 23, 23, 22.2, 20, 16.3, 12.5, 8.5, 4.5, null, null, null, null, null, null, null, null, null, null, null, null, null]) }),
  Object.freeze({ sheetRow: 33, key: "ASTM A\u2013193  GR B7", spec: "ASTM A\u2013193", grade: "B7", cls: "...", size: "\u2264 21/2", ksi: Object.freeze([25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 23.6, 21, 16.3, 12.5, 8.5, 4.5, null, null, null, null, null, null, null, null, null, null, null, null, null]) }),
  Object.freeze({ sheetRow: 84, key: "ASTM A\u2013193  GR B8M Class 2", spec: "ASTM A\u2013193", grade: "B8M", cls: "2", size: "11/4  < t \u2264 11/2", ksi: Object.freeze([18.8, null, 17.7, null, 15.6, null, 14.3, null, 13.3, null, 12.6, 12.5, 12.5, 12.5, 12.5, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null]) }),
  Object.freeze({ sheetRow: 85, key: "ASTM A\u2013320  GR B8M Class 2", spec: "ASTM A\u2013320", grade: "B8M", cls: "2", size: "11/4  < t \u2264 11/2", ksi: Object.freeze([18.8, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null]) }),
  Object.freeze({ sheetRow: 87, key: "ASTM A\u2013193  GR B8M Class 2", spec: "ASTM A\u2013193", grade: "B8M", cls: "2", size: "1 < t \u2264 11/4", ksi: Object.freeze([18.8, null, 17.7, null, 16.3, null, 16.3, null, 16.3, null, 16.3, 16.3, 16.3, 16.3, 16.3, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null]) }),
  Object.freeze({ sheetRow: 88, key: "ASTM A\u2013320  GR B8M Class 2", spec: "ASTM A\u2013320", grade: "B8M", cls: "2", size: "1 < t \u2264 11/4", ksi: Object.freeze([18.8, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null]) }),
  Object.freeze({ sheetRow: 90, key: "ASTM A\u2013193  GR B8M Class 2", spec: "ASTM A\u2013193", grade: "B8M", cls: "2", size: "3/4  < t \u2264 1", ksi: Object.freeze([20, null, 20, null, 20, null, 20, null, 20, null, 20, 20, 20, 20, 20, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null]) }),
  Object.freeze({ sheetRow: 91, key: "ASTM A\u2013320  GR B8M Class 2", spec: "ASTM A\u2013320", grade: "B8M", cls: "2", size: "3/4  < t \u2264 1", ksi: Object.freeze([20, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null]) }),
  Object.freeze({ sheetRow: 92, key: "ASTM A\u2013193  GR B8M Class 2", spec: "ASTM A\u2013193", grade: "B8M", cls: "2", size: "\u22643/4", ksi: Object.freeze([22, null, 22, null, 22, null, 22, null, 22, null, 22, 22, 22, 22, 22, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null]) }),
  Object.freeze({ sheetRow: 93, key: "ASTM A\u2013320  GR B8M Class 2", spec: "ASTM A\u2013320", grade: "B8M", cls: "2", size: "\u22643/4", ksi: Object.freeze([22, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null]) }),
]);
export const MODULUS_TABLE_TEMPS_F = Object.freeze([-325, -200, -100, 70, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100, 1200, 1300, 1400, 1500]);
export const MODULUS_ROWS = Object.freeze({
  1: Object.freeze({ sheetRow: 3, table: "TM-1", name: "Carbon Steels with C<= 0.3%", msi: Object.freeze([31.4, 30.8, 30.3, 29.4, 28.8, 28.3, 27.9, 27.3, 26.5, 25.5, 24.2, 22.5, 20.4, 18, null, null, null, null]) }),
  9: Object.freeze({ sheetRow: 11, table: "TM-1", name: "Material Group G", msi: Object.freeze([30.3, 29.7, 29.2, 28.3, 27.5, 27, 26.4, 25.9, 25.3, 24.8, 24.1, 23.5, 22.8, 22, 21.2, 20.3, 19.2, 18.1]) }),
  85: Object.freeze({ sheetRow: 87, table: "TM-4", name: "N06625", msi: Object.freeze([32.2, 31.4, 30.9, 30, 29.4, 28.9, 28.5, 28.1, 27.6, 27.2, 26.7, 26.2, 25.7, 25.1, 24.5, 23.8, 23.1, 22.4]) }),
  120: Object.freeze({ sheetRow: 122, table: "TM-1", name: "Material Group H", msi: Object.freeze([30.2, 30.2, 30.2, 29, 28.2, 27.5, 27, 26.4, 26, 25.5, 25.1, null, null, null, null, null, null, null]) }),
});

/** Flange materials the workbook offers, in table order. */
export const WORKBOOK_FLANGE_MATERIALS = Object.freeze([...new Set(FLANGE_ALLOWABLE_ROWS.map((row) => row.key))]);
/** Bolting materials the workbook offers, in table order. */
export const WORKBOOK_BOLT_MATERIALS = Object.freeze([...new Set(BOLT_ALLOWABLE_ROWS.map((row) => row.key))]);

export function celsiusToFahrenheit(celsius) {
  return 1.8 * celsius + 32;
}

/** Inches from a workbook size token: "3/4", "1", "11/4" (1-1/4) or "21/2" (2-1/2). */
function inches(token) {
  const mixed = /^(\d)(\d)\/(\d)$/.exec(token);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const fraction = /^(\d)\/(\d)$/.exec(token);
  if (fraction) return Number(fraction[1]) / Number(fraction[2]);
  if (/^\d+(\.\d+)?$/.test(token)) return Number(token);
  throw new Error(`Unreadable workbook size "${token}".`);
}

/** { min, max } in inches (min exclusive, max inclusive) from a workbook size text; "..." covers every size. */
export function workbookSizeRange(text) {
  const s = String(text).replace(/\s+/g, '');
  if (s === '...' || s === '') return { min: -Infinity, max: Infinity };
  let m = /^(?:t)?≤(.+)$/.exec(s);
  if (m) return { min: -Infinity, max: inches(m[1]) };
  m = /^t>(.+)$/.exec(s);
  if (m) return { min: inches(m[1]), max: Infinity };
  m = /^(.+)<t≤(.+)$/.exec(s);
  if (m) return { min: inches(m[1]), max: inches(m[2]) };
  throw new Error(`Unreadable workbook size range "${text}".`);
}

function inRange(text, size) {
  const { min, max } = workbookSizeRange(text);
  return size > min && size <= max;
}

/** Linear interpolation in a table with null gaps; null outside the tabulated span. */
function interpolate(temps, values, x) {
  const points = temps.map((t, i) => [t, values[i]]).filter(([, v]) => Number.isFinite(v));
  if (!points.length || x < points[0][0] || x > points[points.length - 1][0]) return null;
  for (let i = 0; i < points.length; i += 1) {
    const [t, v] = points[i];
    if (x === t) return v;
    const next = points[i + 1];
    if (next && x > t && x < next[0]) return v + ((x - t) * (next[1] - v)) / (next[0] - t);
  }
  return null;
}

function allowableAt(temps, ksi, tempF) {
  if (tempF < MIN_TABLE_TEMP_F) return { ksi: null, reason: `below the tables' lowest temperature (${MIN_TABLE_TEMP_F} deg F)` };
  const firstF = temps[ksi.findIndex((v) => Number.isFinite(v))];
  const value = interpolate(temps, ksi, Math.max(tempF, firstF));
  return value === null ? { ksi: null, reason: 'above the last tabulated temperature for this material' } : { ksi: value, reason: '' };
}

function pickRow(rows, key, size, what) {
  const candidates = rows.filter((row) => row.key === key);
  if (!candidates.length) throw new Error(`Unknown workbook ${what} material ${key}.`);
  return candidates.find((row) => inRange(row.size, size)) ?? null;
}

/**
 * Allowables and moduli at the design and ambient temperatures (deg C) for a
 * workbook flange and bolting material. flangeThicknessMm picks the flange
 * row's size range; boltDiameterIn the bolting row's. Returns, for each of
 * Sfo, Sfa, Sb, Sa, Eop and Eamb (MPa), { value | null, status, note }.
 */
export function materialPropertiesFromWorkbook({ flangeMaterial, boltMaterial, designTempC, ambientTempC, flangeThicknessMm, boltDiameterIn }) {
  const flangeRow = pickRow(FLANGE_ALLOWABLE_ROWS, flangeMaterial, flangeThicknessMm / 25.4, 'flange');
  const boltRow = pickRow(BOLT_ALLOWABLE_ROWS, boltMaterial, boltDiameterIn, 'bolting');
  const modulusRow = flangeRow ? MODULUS_ROWS[flangeRow.modulusRow] : null;
  const out = {};
  const put = (key, value, note) => {
    out[key] = Object.freeze({ value, status: value === null ? null : WORKBOOK_SOURCED_STATUS, note });
  };
  for (const [suffix, tempC, label] of [['o', designTempC, 'design'], ['a', ambientTempC, 'ambient']]) {
    const known = Number.isFinite(tempC);
    const tempF = known ? celsiusToFahrenheit(tempC) : null;
    const at = known ? `${round(tempC)} deg C (${round(tempF)} deg F)` : '';
    // Flange allowable
    if (!known) put(`Sf${suffix}`, null, `No ${label} temperature entered.`);
    else if (!flangeRow) put(`Sf${suffix}`, null, `${flangeMaterial} has no workbook row for a ${round(flangeThicknessMm)} mm ring.`);
    else {
      const a = allowableAt(FLANGE_TABLE_TEMPS_F, flangeRow.ksi, tempF);
      put(`Sf${suffix}`, a.ksi === null ? null : a.ksi * KSI_TO_MPA, a.ksi === null
        ? `${flangeMaterial} at ${at}: ${a.reason}.`
        : `${flangeMaterial} at ${at}: ${round(a.ksi, 4)} ksi (workbook flange table row ${flangeRow.sheetRow}).`);
    }
    // Bolt allowable
    const boltKey = suffix === 'o' ? 'Sb' : 'Sa';
    if (!known) put(boltKey, null, `No ${label} temperature entered.`);
    else if (!boltRow) put(boltKey, null, `${boltMaterial} has no workbook row for ${round(boltDiameterIn, 3)} in bolts.`);
    else {
      const a = allowableAt(BOLT_TABLE_TEMPS_F, boltRow.ksi, tempF);
      put(boltKey, a.ksi === null ? null : a.ksi * KSI_TO_MPA, a.ksi === null
        ? `${boltMaterial} at ${at}: ${a.reason}.`
        : `${boltMaterial} at ${at}: ${round(a.ksi, 4)} ksi (workbook bolting table row ${boltRow.sheetRow}).`);
    }
    // Flange modulus
    const eKey = suffix === 'o' ? 'Eop' : 'Eamb';
    if (!known) put(eKey, null, `No ${label} temperature entered.`);
    else if (!modulusRow) put(eKey, null, `${flangeMaterial} has no workbook modulus row.`);
    else {
      const msi = interpolate(MODULUS_TABLE_TEMPS_F, modulusRow.msi, tempF);
      put(eKey, msi === null ? null : msi * 1000 * KSI_TO_MPA, msi === null
        ? `${modulusRow.table} ${modulusRow.name} at ${at}: outside the tabulated temperatures.`
        : `${modulusRow.table} ${modulusRow.name} at ${at}: ${round(msi, 4)} x 10^6 psi (workbook modulus table row ${modulusRow.sheetRow}).`);
    }
  }
  return Object.freeze(out);
}

function round(value, digits = 1) {
  return Number(value.toFixed(digits));
}
