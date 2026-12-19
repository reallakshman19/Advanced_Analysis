/**
 * B16.5 flange rating at the design temperature, from the built-in rating
 * table (flange-rating-table-data.js, schema flange-rating-table/v1).
 *
 * Lookup, temperatures in deg F (deg C -> 1.8 T + 32):
 *  - the flange material's B16.5 group from the table's material list;
 *  - the group and class row; the first value from the row's lowest
 *    temperature (-20 deg F for "-20 to 100") up to 100 deg F, then linear
 *    between tabulated temperatures, as B16.5 permits; nothing below the
 *    lowest temperature or above the last column;
 *  - 1 psi = 0.00689475729 MPa (psig, so the rating is a gauge pressure, as P is).
 * A rating that cannot be looked up comes back with value null and the reason.
 */

export const FLANGE_RATING_TABLE_SCHEMA = 'flange-rating-table/v1';
const PSI_TO_MPA = 0.00689475729;

const round = (value, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;

/**
 * { value (MPa) | null, psig, group, note } for a flange material (the
 * material table's name), a class (150 ... 2500) and a temperature in deg C.
 */
export function flangeRatingFromTable(table, { material, flangeClass, tempC }) {
  if (table?.schema !== FLANGE_RATING_TABLE_SCHEMA) return { value: null, note: 'No B16.5 rating table.' };
  if (!material) return { value: null, note: 'No flange material picked from the material table, so the B16.5 group is not known.' };
  const mapped = table.materials.find((row) => row.material === material);
  if (!mapped) return { value: null, note: `The rating table does not give the B16.5 group of ${material}.` };
  const row = table.ratings.find((r) => r.group === mapped.group && r.flangeClass === Number(flangeClass));
  if (!row) return { value: null, group: mapped.group, note: `The rating table has no Group ${mapped.group} Class ${flangeClass} ratings (it holds Groups ${[...new Set(table.ratings.map((r) => r.group))].join(' and ')}).` };
  if (!Number.isFinite(tempC)) return { value: null, group: mapped.group, note: 'No design temperature entered.' };
  const tempF = 1.8 * tempC + 32;
  const lowest = row.lowestF ?? row.tempsF[0];
  if (tempF < lowest - 1e-9) return { value: null, group: mapped.group, note: `${round(tempC)} deg C is below the table's lowest temperature, ${lowest} deg F.` };
  const last = row.tempsF.length - 1;
  if (tempF > row.tempsF[last] + 1e-9) return { value: null, group: mapped.group, note: `${round(tempC)} deg C is above the table's last column, ${row.tempsF[last]} deg F.` };
  let psig;
  let how;
  if (tempF <= row.tempsF[0]) {
    psig = row.psig[0];
    how = `the ${lowest} to ${row.tempsF[0]} deg F value`;
  } else {
    const i = row.tempsF.findIndex((t) => t >= tempF);
    const t0 = row.tempsF[i - 1]; const t1 = row.tempsF[i];
    psig = row.psig[i - 1] + ((tempF - t0) / (t1 - t0)) * (row.psig[i] - row.psig[i - 1]);
    how = t1 === tempF ? `the ${t1} deg F value` : `linear between ${t0} deg F (${row.psig[i - 1]} psig) and ${t1} deg F (${row.psig[i]} psig)`;
  }
  return {
    value: psig * PSI_TO_MPA,
    psig,
    group: mapped.group,
    note: `${material} is Group ${mapped.group} (reference notes line ${mapped.line}); Class ${row.flangeClass} at ${round(tempC)} deg C (${round(tempF)} deg F): ${round(psig)} psig, ${how}; ${row.table}, ${row.page}, edition ${row.edition}. ${row.source}.`,
  };
}
