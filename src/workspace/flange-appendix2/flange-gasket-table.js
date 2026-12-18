/**
 * Gasket factors m and y by gasket type: the ASME rows of the owner's PV Elite
 * GasketsApp2.txt (PV Elite's copy of ASME VIII-1 Table 2-5.1), as recorded in
 * the flange database fill (asmeGasketFactors, with the file's SHA-256). The
 * self-energizing row is left out: Appendix 2's gasket loads do not apply to it.
 */
import databaseFill from '../../core/flange-axisymmetric/flange-database-fill.json' with { type: 'json' };

const slug = (label) => label.toLowerCase().replace(/</g, ' lt ').replace(/>/g, ' gt ').replace(/%/g, ' pct ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export const GASKET_TABLE_SOURCE = Object.freeze({
  ...databaseFill.sources.find((s) => /GasketsApp2/.test(s.file)),
  table: 'ASME VIII-1 Table 2-5.1, as copied in PV Elite GasketsApp2.txt',
});

export const GASKET_TABLE_ROWS = Object.freeze(databaseFill.asmeGasketFactors
  .filter((row) => !/self energizing/i.test(row.label))
  .map((row) => Object.freeze({ id: slug(row.label), ...row })));

if (new Set(GASKET_TABLE_ROWS.map((r) => r.id)).size !== GASKET_TABLE_ROWS.length) {
  throw new Error('Gasket table labels must be unique.');
}

/** The row that gives the earlier placeholder's m 3.00 and y 10,000 psi. */
export const DEFAULT_GASKET_ROW = GASKET_TABLE_ROWS.find((r) => /spiral wound metal, monel/i.test(r.label)).id;

export function gasketTableRow(id) {
  return GASKET_TABLE_ROWS.find((r) => r.id === id) ?? null;
}
