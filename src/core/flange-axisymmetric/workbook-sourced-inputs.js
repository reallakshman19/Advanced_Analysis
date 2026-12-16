/**
 * Inputs read from the owner's 18 inch flange leakage workbook (its BOLT DATA
 * and GASKET sheets), offered beside the placeholders for the hand
 * calculation. They are NOT checked against the owner's controlled ASME copy
 * or thread standard; each value carries that status so the UI and reports
 * can show where it came from.
 *
 * Only generic reference data is kept here (bolt root areas by thread
 * series, gasket factors by gasket type). The workbook's material tables
 * (allowables and moduli against temperature) are kept in
 * workbook-material-properties.js. The workbook's project data (design
 * conditions, the values typed in for its own case, results) is not.
 *
 * The workbook's bolting sheets give root areas in square inches; they are
 * converted to mm^2 with 1 in^2 = 645.16 mm^2. Note that the workbook labels
 * its thread series "TEMA" on the calculation sheet but takes the UNC root
 * area in its formula; both series are offered and the caller picks one.
 */

import { PLACEHOLDER_INPUTS } from './flange-profile.js';

export const WORKBOOK_SOURCED_STATUS = 'FROM_OWNER_WORKBOOK_NOT_VERIFIED_AGAINST_CONTROLLED_EDITION';

const IN2_TO_MM2 = 645.16;

// Root area per bolt (in^2) by nominal size, as tabulated in the workbook.
const ROOT_AREA_IN2 = Object.freeze({
  UNC: {
    '0+1/2': 0.126, '0+5/8': 0.202, '0+3/4': 0.302, '0+7/8': 0.419, '1': 0.551,
    '1+1/8': 0.693, '1+1/4': 0.890, '1+3/8': 1.054, '1+1/2': 1.294, '1+5/8': 1.535,
    '1+3/4': 1.744, '1+7/8': 2.041, '2': 2.300, '2+1/4': 3.021, '2+1/2': 3.716,
    '2+3/4': 4.619, '3': 5.621, '3+1/4': 6.721, '3+1/2': 7.918, '3+3/4': 9.214, '4': 10.608,
  },
  TEMA: {
    '0+1/2': 0.126, '0+5/8': 0.202, '0+3/4': 0.302, '0+7/8': 0.419, '1': 0.551,
    '1+1/8': 0.728, '1+1/4': 0.929, '1+3/8': 1.155, '1+1/2': 1.405, '1+5/8': 1.680,
    '1+3/4': 1.980, '1+7/8': 2.304, '2': 2.652, '2+1/4': 3.423, '2+1/2': 4.292,
    '2+3/4': 5.259, '3': 6.324, '3+1/4': 7.487, '3+1/2': 8.749, '3+3/4': 10.108, '4': 11.566,
  },
});

export const WORKBOOK_THREAD_SERIES = Object.freeze(Object.keys(ROOT_AREA_IN2));

export const WORKBOOK_BOLT_ROOT_AREA_MM2 = Object.freeze(Object.fromEntries(
  Object.entries(ROOT_AREA_IN2).map(([series, table]) => [series, Object.freeze(Object.fromEntries(
    Object.entries(table).map(([size, in2]) => [size, in2 * IN2_TO_MM2]),
  ))]),
));

/** Gasket factors m and y (MPa) for the spiral wound rows of the workbook's gasket table. */
export const WORKBOOK_GASKET_FACTORS = Object.freeze({
  SPIRAL_WOUND_CARBON_FILLED: Object.freeze({ label: 'Spiral wound metal, fibre filled: carbon', m: 2.5, y: 69 }),
  SPIRAL_WOUND_MONEL_NICKEL: Object.freeze({ label: 'Spiral wound metal, Monel and nickel-base alloys', m: 3.0, y: 68.95 }),
});

/**
 * The placeholder input set with the bolt root area and gasket factors
 * replaced by the workbook's values. Everything else stays a placeholder.
 */
export function workbookSourcedInputs({ threadSeries = 'TEMA', gasketType = 'SPIRAL_WOUND_CARBON_FILLED', base = PLACEHOLDER_INPUTS } = {}) {
  const areas = WORKBOOK_BOLT_ROOT_AREA_MM2[threadSeries];
  if (!areas) throw new Error(`Unknown workbook thread series ${threadSeries}; expected one of ${WORKBOOK_THREAD_SERIES.join(', ')}.`);
  const gasket = WORKBOOK_GASKET_FACTORS[gasketType];
  if (!gasket) throw new Error(`Unknown workbook gasket type ${gasketType}.`);
  return Object.freeze({
    ...base,
    gasket: Object.freeze({
      status: WORKBOOK_SOURCED_STATUS,
      note: `Gasket factors for "${gasket.label}" from the owner's workbook gasket table; confirm against Table 2-5.1 of the controlled copy.`,
      m: gasket.m,
      y: gasket.y,
    }),
    boltRootArea: Object.freeze({
      status: WORKBOOK_SOURCED_STATUS,
      note: `Root area per bolt, ${threadSeries} series, from the owner's workbook bolt table (in^2 x 645.16); confirm against the thread standard the owner uses.`,
      threadSeries,
      ...areas,
    }),
  });
}
