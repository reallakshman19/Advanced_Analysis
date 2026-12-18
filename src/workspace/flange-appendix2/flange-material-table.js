/**
 * Allowables and elastic moduli from a flange material table that the owner
 * loads on the page from a file on his own computer (schema
 * flange-material-table/v1, built by scripts/flange-material-table-from-reference.mjs).
 * The table holds code values that may not be redistributed, so it is never
 * part of this repository or the published site; with no table loaded nothing
 * here changes the page.
 *
 * Lookup, temperatures in deg F (deg C -> 1.8 T + 32):
 *  - allowables (ksi): the first tabulated value from the row's lowest
 *    temperature (-20 deg F for "-20 to 100") up to its first column, then
 *    linear between tabulated values; nothing below the lowest temperature or
 *    above the last column;
 *  - moduli (10^6 psi, Table TM-1): linear between tabulated values; between
 *    -20 deg F and the first column (70 deg F) the first value, said so in the
 *    note; nothing below -20 deg F or above the last column;
 *  - size: the flange row by ring thickness, the bolting row by nominal bolt
 *    diameter, both in inches (min exclusive, max inclusive);
 *  - 1 ksi = 6.89475728 MPa.
 * A value that cannot be looked up comes back null with the reason, and the
 * caller keeps the input set's value.
 */

export const FLANGE_MATERIAL_TABLE_SCHEMA = 'flange-material-table/v1';
const KSI_TO_MPA = 6.89475728;
const LOWEST_F = -20;

const isArrayOf = (value, test) => Array.isArray(value) && value.every(test);
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const text = (value) => typeof value === 'string' && value.trim() !== '';
const sizeBound = (value) => value === null || finite(value);

function checkCurve(where, temps, values) {
  if (!isArrayOf(temps, finite) || !isArrayOf(values, finite) || temps.length < 1 || temps.length !== values.length) {
    throw new Error(`${where}: temperatures and values must be numbers of the same count.`);
  }
  temps.forEach((t, i) => { if (i && t <= temps[i - 1]) throw new Error(`${where}: temperatures must increase.`); });
}

/** Throws with a plain message when the object is not a usable table; returns it otherwise. */
export function validateFlangeMaterialTable(table) {
  if (!table || typeof table !== 'object') throw new Error('The file is not a material table.');
  if (table.schema !== FLANGE_MATERIAL_TABLE_SCHEMA) throw new Error(`The file is not a ${FLANGE_MATERIAL_TABLE_SCHEMA} table.`);
  for (const kind of ['flange', 'bolting', 'modulus']) {
    if (!Array.isArray(table[kind]) || !table[kind].length) throw new Error(`The table has no ${kind} rows.`);
  }
  for (const kind of ['flange', 'bolting']) {
    for (const row of table[kind]) {
      if (!text(row.material) || !sizeBound(row.minIn) || !sizeBound(row.maxIn)) throw new Error(`A ${kind} row has no material or an unreadable size range.`);
      checkCurve(`${kind} row ${row.material}`, row.tempsF, row.ksi);
      if (row.lowestF !== null && row.lowestF !== undefined && !finite(row.lowestF)) throw new Error(`${kind} row ${row.material}: unreadable lowest temperature.`);
      if (!text(row.table) || !text(row.edition)) throw new Error(`${kind} row ${row.material}: no table or edition.`);
    }
  }
  for (const row of table.modulus) {
    if (!text(row.group)) throw new Error('A modulus row has no group.');
    checkCurve(`modulus row ${row.group}`, row.tempsF, row.msi);
  }
  for (const row of table.flange) {
    if (row.modulusGroup && !table.modulus.some((m) => m.group === row.modulusGroup)) throw new Error(`Flange row ${row.material}: no ${row.modulusGroup} modulus row.`);
  }
  return table;
}

/** Material names in table order. */
export function flangeMaterialTableChoices(table) {
  if (!table) return { flange: [], bolting: [] };
  return {
    flange: [...new Set(table.flange.map((row) => row.material))],
    bolting: [...new Set(table.bolting.map((row) => row.material))],
  };
}

function interpolate(temps, values, x) {
  if (x < temps[0] || x > temps[temps.length - 1]) return null;
  for (let i = 0; i < temps.length; i += 1) {
    if (x === temps[i]) return values[i];
    if (i + 1 < temps.length && x > temps[i] && x < temps[i + 1]) {
      return values[i] + ((x - temps[i]) * (values[i + 1] - values[i])) / (temps[i + 1] - temps[i]);
    }
  }
  return null;
}

function allowableAt(row, tempF) {
  const lowest = Number.isFinite(row.lowestF) ? row.lowestF : row.tempsF[0];
  if (tempF < lowest) return { ksi: null, reason: `below the row's lowest temperature (${lowest} deg F)` };
  const value = interpolate(row.tempsF, row.ksi, Math.max(tempF, row.tempsF[0]));
  return value === null ? { ksi: null, reason: `above the row's last temperature (${row.tempsF[row.tempsF.length - 1]} deg F)` } : { ksi: value, reason: '' };
}

function modulusAt(row, tempF) {
  if (tempF < LOWEST_F) return { msi: null, reason: `below ${LOWEST_F} deg F` };
  if (tempF < row.tempsF[0]) return { msi: row.msi[0], reason: '', clamped: true };
  const value = interpolate(row.tempsF, row.msi, tempF);
  return value === null ? { msi: null, reason: `above the row's last temperature (${row.tempsF[row.tempsF.length - 1]} deg F)` } : { msi: value, reason: '' };
}

const fits = (row, sizeIn) => (row.minIn === null || row.minIn === undefined || sizeIn > row.minIn) && (row.maxIn === null || row.maxIn === undefined || sizeIn <= row.maxIn);
const lines = (row) => [...new Set((row.description ?? '').match(/Line \d+/g) ?? [])].join(', ');
const round = (value, digits = 1) => Number(value.toFixed(digits));
const where = (row) => `${row.table}${lines(row) ? ` ${lines(row)}` : ''}, edition ${row.edition}, from the loaded table`;

/**
 * Sfo, Sfa, Sb, Sa, Eop and Eamb (MPa) for the chosen materials, each
 * { value | null, note }. A key is left out when its material is not chosen
 * ('' or null), so the caller keeps the input set's value.
 */
export function materialPropertiesFromTable(table, { flangeMaterial, boltMaterial, designTempC, ambientTempC, flangeThicknessMm, boltDiameterIn }) {
  const out = {};
  if (!table) return Object.freeze(out);
  const put = (key, value, note) => { out[key] = Object.freeze({ value, note }); };
  const flangeRows = flangeMaterial ? table.flange.filter((row) => row.material === flangeMaterial) : [];
  const boltRows = boltMaterial ? table.bolting.filter((row) => row.material === boltMaterial) : [];
  if (flangeMaterial && !flangeRows.length) throw new Error(`The loaded table has no flange material ${flangeMaterial}.`);
  if (boltMaterial && !boltRows.length) throw new Error(`The loaded table has no bolting material ${boltMaterial}.`);
  const flangeRow = flangeRows.find((row) => fits(row, flangeThicknessMm / 25.4)) ?? null;
  const boltRow = boltRows.find((row) => fits(row, boltDiameterIn)) ?? null;
  const modulusRow = flangeRow?.modulusGroup ? table.modulus.find((m) => m.group === flangeRow.modulusGroup) : null;

  for (const [suffix, tempC, label] of [['o', designTempC, 'design'], ['a', ambientTempC, 'ambient']]) {
    const known = Number.isFinite(tempC);
    const tempF = known ? 1.8 * tempC + 32 : null;
    const at = known ? `${round(tempC)} deg C (${round(tempF)} deg F)` : '';
    if (flangeMaterial) {
      const sKey = `Sf${suffix}`;
      const eKey = suffix === 'o' ? 'Eop' : 'Eamb';
      if (!known) {
        put(sKey, null, `No ${label} temperature entered.`);
        put(eKey, null, `No ${label} temperature entered.`);
      } else if (!flangeRow) {
        put(sKey, null, `${flangeMaterial} has no row for a ${round(flangeThicknessMm)} mm ring in the loaded table.`);
        put(eKey, null, `${flangeMaterial} has no row for a ${round(flangeThicknessMm)} mm ring in the loaded table.`);
      } else {
        const a = allowableAt(flangeRow, tempF);
        put(sKey, a.ksi === null ? null : a.ksi * KSI_TO_MPA, a.ksi === null
          ? `${flangeMaterial} at ${at}: ${a.reason}.`
          : `${flangeMaterial} at ${at}: ${round(a.ksi, 3)} ksi; ${where(flangeRow)}.`);
        if (!modulusRow) put(eKey, null, `${flangeMaterial} has no modulus group in the loaded table.`);
        else {
          const e = modulusAt(modulusRow, tempF);
          put(eKey, e.msi === null ? null : e.msi * 1000 * KSI_TO_MPA, e.msi === null
            ? `${modulusRow.table} ${modulusRow.group} at ${at}: ${e.reason}.`
            : `${modulusRow.table} ${modulusRow.group} at ${at}: ${round(e.msi, 3)} x 10^6 psi${e.clamped ? ` (the ${modulusRow.tempsF[0]} deg F value; the loaded table starts there)` : ''}; edition ${modulusRow.edition}, from the loaded table.`);
        }
      }
    }
    if (boltMaterial) {
      const bKey = suffix === 'o' ? 'Sb' : 'Sa';
      if (!known) put(bKey, null, `No ${label} temperature entered.`);
      else if (!boltRow) put(bKey, null, `${boltMaterial} has no row for ${round(boltDiameterIn, 3)} in bolts in the loaded table.`);
      else {
        const a = allowableAt(boltRow, tempF);
        put(bKey, a.ksi === null ? null : a.ksi * KSI_TO_MPA, a.ksi === null
          ? `${boltMaterial} at ${at}: ${a.reason}.`
          : `${boltMaterial} at ${at}: ${round(a.ksi, 3)} ksi; ${where(boltRow)}.`);
      }
    }
  }
  return Object.freeze(out);
}
