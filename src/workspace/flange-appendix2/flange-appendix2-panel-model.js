/**
 * View model for the flange Appendix 2 hand calculation panel.
 *
 * Pure function of the panel's form state: it builds the flange profile from
 * the pinned B16.5 / B16.20 rows, takes every other input from the same input
 * sets the axisymmetric adapter uses (placeholders, or the workbook-sourced
 * set) unless the owner typed a value, runs the hand calculation, and labels
 * where each input came from. It changes no solver, registry or release
 * state; the panel only displays what this returns.
 */

import {
  APPENDIX_2_HAND_CALC_STATUS,
  HAND_CALC_DEFAULT_OPTIONS,
  PLACEHOLDER_INPUTS,
  PLACEHOLDER_STATUS,
  WORKBOOK_GASKET_FACTORS,
  WORKBOOK_HAND_CALC_OPTIONS,
  WORKBOOK_SOURCED_STATUS,
  WORKBOOK_THREAD_SERIES,
  WORKBOOK_FLANGE_MATERIALS,
  WORKBOOK_BOLT_MATERIALS,
  THICK_HUB_G1_OVER_T,
  EDITABLE_FLANGE_DIMENSIONS,
  appendix2HandCalc,
  databaseBoltRootAreaMm2,
  feaRingTwistRigidity,
  flangeProfileFromPinnedRows,
  governingRigidity,
  handCalcInputFromProfile,
  materialPropertiesFromWorkbook,
  pinnedFlangeDimensions,
  pinnedStandardIds,
  rigidityRotationDeg,
  workbookSourcedInputs,
  LOAD_CATEGORIES,
  NC_3658_3_PLAIN,
  NC_3658_3_WORKBOOK,
  kelloggEquivalentPressure,
  nc3658_3Check,
} from '../../core/flange-axisymmetric/index.js';

export const FLANGE_APPENDIX2_PANEL_MODEL_SCHEMA = 'flange-appendix2-panel-model/v1';
export const FLANGE_APPENDIX2_PANEL_STATUS = 'EMPIRICAL_HAND_CALCULATION_UI_ONLY';

import { DEFAULT_GASKET_ROW, GASKET_TABLE_SOURCE, gasketTableRow } from './flange-gasket-table.js';
import { flangeMaterialTableChoices, materialPropertiesFromTable, validateFlangeMaterialTable } from './flange-material-table.js';
import { DEFAULT_FLANGE_MATERIAL_TABLE } from './flange-material-table-data.js';
import { flangeRatingFromTable } from './flange-rating-table.js';
import { DEFAULT_FLANGE_RATING_TABLE } from './flange-rating-table-data.js';

export const INPUT_SOURCES = Object.freeze({
  PINNED_STANDARD: 'PINNED_STANDARD',
  PLACEHOLDER: 'PLACEHOLDER',
  WORKBOOK: 'WORKBOOK',
  OWNER_ENTRY: 'OWNER_ENTRY',
  DATABASE_FILL: 'DATABASE_FILL',
  REFERENCE_TABLE: 'REFERENCE_TABLE',
  RATING_TABLE: 'RATING_TABLE',
  STARTING_VALUE: 'STARTING_VALUE',
  INPUT_REQUIRED: 'INPUT_REQUIRED',
});

export const INPUT_SOURCE_LABELS = Object.freeze({
  PINNED_STANDARD: 'B16.5 / B16.20 pinned row',
  PLACEHOLDER: 'PLACEHOLDER, not a code value',
  WORKBOOK: 'From owner workbook, not checked against controlled ASME',
  OWNER_ENTRY: 'Entered here',
  DATABASE_FILL: 'Filled by the flange database (owner PV Elite data, then PipeComponentData), not checked against controlled ASME',
  REFERENCE_TABLE: 'From the flange material table (ASME II-D values from unofficial copies), not checked against the licensed ASME copy',
  RATING_TABLE: 'From the B16.5 rating table (ASME B16.5 values from unofficial copies, in your reference notes), not checked against the licensed ASME copy',
  STARTING_VALUE: 'Starting value of this page, not entered: change it if yours differs',
  INPUT_REQUIRED: 'INPUT_REQUIRED, not entered',
});

/** The same sources in a few words, for the line under a box. */
const SHORT_SOURCE = Object.freeze({
  PINNED_STANDARD: 'B16.5 / B16.20 row',
  PLACEHOLDER: 'PLACEHOLDER, not a code value',
  WORKBOOK: 'your workbook',
  DATABASE_FILL: 'flange database',
  REFERENCE_TABLE: 'flange material table',
  RATING_TABLE: 'B16.5 rating table',
});

export const INPUT_SETS = Object.freeze(['PLACEHOLDER', 'WORKBOOK_SOURCED']);
export const METHOD_CHOICES = Object.freeze(['PLAIN', 'WORKBOOK']);
/**
 * When to run the FEA ring twist beside J: AUTO for thick hubs only
 * (g1 / t above 1/3, where J can read low), ALWAYS, or OFF.
 */
export const FEA_RIGIDITY_CHOICES = Object.freeze(['AUTO', 'ALWAYS', 'OFF']);
/** Leave the raised face out of the ring thickness t (owner choice 2026-12-16: off by default). */
export const EXCLUDE_RAISED_FACE_CHOICES = Object.freeze(['OFF', 'ON']);
/** Run the bolted joint FEA (bolts, gasket, Fa and Me in the model) after each change, or not. */
export const JOINT_FEA_FORM_CHOICES = Object.freeze(['AUTO', 'OFF']);
/** Gasket curve and bolt length the joint FEA uses: the model's placeholders (default) or sourced values (flange-joint-data.js). */
export const JOINT_DATA_FORM_CHOICES = Object.freeze(['PLACEHOLDER', 'SOURCED']);
export const OVERRIDE_KEYS = Object.freeze(['boltRootArea', 'm', 'y', 'Sa', 'Sb', 'Sfa', 'Sfo', 'Eop', 'Eamb']);
/** Load category for the NC-3658.3 limit (Mfs or Mfd): sustained or occasional. */
export const LOAD_CATEGORY_CHOICES = LOAD_CATEGORIES;
/** Flange dimensions the owner may change from the pinned row (form.dimensions; blank keeps the row value). */
export const DIMENSION_KEYS = Object.freeze(Object.keys(EDITABLE_FLANGE_DIMENSIONS));

const FORM_KEYS = Object.freeze([
  'referenceId', 'bore', 'P', 'Fa', 'Me', 'inputSet', 'threadSeries', 'gasketType', 'methodChoices', 'feaRigidity', 'excludeRaisedFace', 'jointFea', 'jointData', 'gasketRow',
  'flangeMaterial', 'boltMaterial', 'designTemp', 'ambientTemp', 'overrides', 'dimensions',
  'materialTable', 'tableFlangeMaterial', 'tableBoltMaterial',
  'Mt', 'Sy', 'ratingPressure', 'ratingFactor', 'loadCategory',
]);

/** Weld neck raised face flanges the panel offers. */
export function flangeAppendix2FlangeChoices() {
  return pinnedStandardIds().filter((id) => id.startsWith('WN-RF-'));
}

/**
 * Default form state. The design pressure P and the flange yield Sy start blank
 * and stay blank until entered: nothing is assumed for them.
 */
export function defaultFlangeAppendix2Form() {
  return Object.freeze({
    referenceId: 'WN-RF-NPS12-CL300',
    bore: '',
    P: '',
    Fa: 0,
    Me: 0,
    inputSet: 'PLACEHOLDER',
    threadSeries: 'TEMA',
    gasketType: 'SPIRAL_WOUND_CARBON_FILLED',
    methodChoices: 'PLAIN',
    feaRigidity: 'AUTO',
    excludeRaisedFace: 'OFF',
    jointFea: 'AUTO',
    jointData: 'SOURCED',
    gasketRow: DEFAULT_GASKET_ROW,
    flangeMaterial: 'ASTM A–105',
    boltMaterial: 'ASTM A–193  GR B7M',
    designTemp: 120, // the owner's stated design temperature for the 18 inch case (owner choice 2026-12-16)
    ambientTemp: 21,
    overrides: Object.freeze({}),
    dimensions: Object.freeze({}),
    // The flange material table and its SA-105 / SA-193 B7 rows are the default (owner choice
    // 2026-12-18, Switch the default). "Not used" in either list, or no table, gives the input set's values.
    materialTable: DEFAULT_FLANGE_MATERIAL_TABLE,
    tableFlangeMaterial: 'SA-105',
    tableBoltMaterial: 'SA-193 B7',
    // External load checks (NC-3658.3, Kellogg): torsion, flange yield, the B16.5 rating at
    // the design temperature and its factor, and whether the loads are sustained or occasional.
    Mt: 0,
    Sy: '',
    ratingPressure: '',
    ratingFactor: 1,
    loadCategory: 'SUSTAINED',
  });
}

/**
 * The owner's dimension entries as numbers, without blanks. Throws on an
 * unknown key or an entry that is not a number.
 */
export function dimensionEditsFromForm(dimensions = {}) {
  const unknown = Object.keys(dimensions ?? {}).filter((key) => !DIMENSION_KEYS.includes(key));
  if (unknown.length) throw new Error(`Unknown flange dimensions: ${unknown.sort().join(', ')}.`);
  const out = {};
  for (const key of DIMENSION_KEYS) {
    const value = optionalNumber(dimensions?.[key], EDITABLE_FLANGE_DIMENSIONS[key].name, `dimension:${key}`);
    if (value !== null) out[key] = value;
  }
  return out;
}

/**
 * Build the panel's view model from a form state. Never throws for bad
 * input: an input error comes back as { ok: false, error }.
 */
export function createFlangeAppendix2PanelModel(formValue = {}) {
  const form = { ...defaultFlangeAppendix2Form(), ...formValue };
  const partial = {};
  try {
    const unknown = Object.keys(formValue).filter((key) => !FORM_KEYS.includes(key));
    if (unknown.length) throw new Error(`Unknown form fields: ${unknown.sort().join(', ')}.`);
    return computeModel(form, partial);
  } catch (error) {
    // errorField: the form field the error is about (a data-field name), or null.
    // profile: the flange as chosen, when it was built before the error, so the
    // drawing can show the new flange while another entry is wrong.
    // inputRequired: a required box is blank, which is not a wrong entry.
    return Object.freeze({
      schema: FLANGE_APPENDIX2_PANEL_MODEL_SCHEMA,
      status: FLANGE_APPENDIX2_PANEL_STATUS,
      ok: false,
      form,
      error: error instanceof Error ? error.message : String(error),
      errorField: typeof error?.field === 'string' ? error.field : null,
      inputRequired: error?.inputRequired === true,
      required: Object.freeze([...(partial.required ?? [])]),
      fieldNotes: Object.freeze({ ...(partial.fieldNotes ?? {}) }),
      profile: partial.profile ?? null,
    });
  }
}

function computeModel(form, partial = {}) {
  if (!INPUT_SETS.includes(form.inputSet)) throw new Error(`Unknown input set ${form.inputSet}.`);
  if (!FEA_RIGIDITY_CHOICES.includes(form.feaRigidity)) throw new Error(`Unknown FEA rigidity choice ${form.feaRigidity}.`);
  if (!JOINT_FEA_FORM_CHOICES.includes(form.jointFea)) throw new Error(`Unknown joint FEA choice ${form.jointFea}.`);
  if (!JOINT_DATA_FORM_CHOICES.includes(form.jointData ?? 'SOURCED')) throw new Error(`Unknown joint data choice ${form.jointData}.`);
  if (!gasketTableRow(form.gasketRow ?? DEFAULT_GASKET_ROW)) throw new Error(`Unknown gasket type ${form.gasketRow}.`);
  if (!EXCLUDE_RAISED_FACE_CHOICES.includes(form.excludeRaisedFace)) throw new Error(`Unknown raised face choice ${form.excludeRaisedFace}.`);
  if (!WORKBOOK_FLANGE_MATERIALS.includes(form.flangeMaterial)) throw new Error(`Unknown workbook flange material ${form.flangeMaterial}.`);
  if (!WORKBOOK_BOLT_MATERIALS.includes(form.boltMaterial)) throw new Error(`Unknown workbook bolting material ${form.boltMaterial}.`);
  if (!METHOD_CHOICES.includes(form.methodChoices)) throw new Error(`Unknown method choices ${form.methodChoices}.`);
  if (!WORKBOOK_THREAD_SERIES.includes(form.threadSeries)) throw new Error(`Unknown thread series ${form.threadSeries}.`);
  if (!WORKBOOK_GASKET_FACTORS[form.gasketType]) throw new Error(`Unknown gasket type ${form.gasketType}.`);
  if (!LOAD_CATEGORY_CHOICES.includes(form.loadCategory ?? 'SUSTAINED')) throw new Error(`Unknown load category ${form.loadCategory}.`);
  if (!flangeAppendix2FlangeChoices().includes(form.referenceId)) throw new Error(`Flange ${form.referenceId} is not an offered weld neck raised face flange.`);
  const materialTable = form.materialTable ?? null;
  if (materialTable !== null) {
    try {
      validateFlangeMaterialTable(materialTable);
    } catch (error) {
      throw fieldError(`Material table: ${error.message}`, 'materialTable');
    }
  }
  const tableChoices = flangeMaterialTableChoices(materialTable);
  if (form.tableFlangeMaterial && !tableChoices.flange.includes(form.tableFlangeMaterial)) {
    throw fieldError(`The loaded material table has no flange material ${form.tableFlangeMaterial}.`, 'tableFlangeMaterial');
  }
  if (form.tableBoltMaterial && !tableChoices.bolting.includes(form.tableBoltMaterial)) {
    throw fieldError(`The loaded material table has no bolting material ${form.tableBoltMaterial}.`, 'tableBoltMaterial');
  }

  const boreEntry = optionalNumber(form.bore, 'Bore', 'bore');
  const dimensionEdits = dimensionEditsFromForm(form.dimensions);
  const rowDimensions = pinnedFlangeDimensions(form.referenceId);
  let profile;
  try {
    profile = flangeProfileFromPinnedRows(form.referenceId, { ...(boreEntry === null ? {} : { bore: boreEntry }), dimensions: dimensionEdits });
  } catch (error) {
    // The bore hint is for the row as pinned; with edited dimensions the error is the edit's.
    const edits = Object.keys(dimensionEdits).some((key) => dimensionEdits[key] !== rowDimensions[key]);
    if (boreEntry !== null || edits) throw fieldError(error.message, edits ? 'dimensions' : 'bore');
    throw fieldError(`${error.message} Enter the bore: B16.5 leaves the weld neck bore to the pipe schedule, and the source's bore column does not fit this flange.`, 'bore');
  }
  partial.profile = profile;

  const workbookSet = form.inputSet === 'WORKBOOK_SOURCED';
  const inputs = workbookSet
    ? workbookSourcedInputs({ threadSeries: form.threadSeries, gasketType: form.gasketType })
    : PLACEHOLDER_INPUTS;
  const setSource = (entry) => (entry.status === WORKBOOK_SOURCED_STATUS ? INPUT_SOURCES.WORKBOOK : INPUT_SOURCES.PLACEHOLDER);

  const pressureEntry = optionalNumber(form.P, 'Design pressure', 'P');
  // Blank boxes that every check needs. No value is assumed for them. The rest of the form is
  // still read, with a stand-in in their place, so the other boxes can show their fills and any
  // wrong entry; the stand-in results are thrown away at the end (see "Nothing is returned").
  const missing = [];
  partial.required = missing;
  if (pressureEntry === null) missing.push(Object.freeze({ field: 'P', label: 'design pressure P', blocks: 'every check' }));
  const P = pressureEntry ?? 1;
  const Fa = optionalNumber(form.Fa, 'Axial force Fa', 'Fa') ?? 0;
  const Me = optionalNumber(form.Me, 'External moment Me', 'Me') ?? 0;

  const overrides = form.overrides ?? {};
  const unknownOverrides = Object.keys(overrides).filter((key) => !OVERRIDE_KEYS.includes(key));
  if (unknownOverrides.length) throw new Error(`Unknown override fields: ${unknownOverrides.sort().join(', ')}.`);
  const entry = (key, label) => optionalNumber(overrides[key], label, `override:${key}`);

  const rootAreaEntry = entry('boltRootArea', 'Bolt root area');
  // Without the workbook set the root area is the database's (PV Elite BoltData.txt) for the
  // row's bolt size and the chosen thread series; the workbook set keeps its own table.
  const filledRootArea = rootAreaEntry === null && (!workbookSet || !Number.isFinite(inputs.boltRootArea[profile.boltSize]))
    ? databaseBoltRootAreaMm2(profile.boltSize, form.threadSeries ?? 'TEMA')
    : null;
  if (rootAreaEntry === null && filledRootArea === null && !Number.isFinite(inputs.boltRootArea[profile.boltSize])) {
    throw fieldError(`No ${workbookSet ? 'workbook' : 'placeholder'} bolt root area for bolt size ${profile.boltSize}; enter one, or use the workbook-sourced input set.`, 'override:boltRootArea');
  }
  const rootAreaValue = rootAreaEntry ?? filledRootArea;
  const rootAreaInputs = rootAreaValue === null ? inputs : { ...inputs, boltRootArea: { ...inputs.boltRootArea, [profile.boltSize]: rootAreaValue } };
  const excludeRaisedFace = form.excludeRaisedFace === 'ON';
  const input = handCalcInputFromProfile(profile, rootAreaInputs, { P, Fa, Me }, { excludeRaisedFace });
  const raisedFaceRemoved = excludeRaisedFace && profile.raisedFaceIncludedInTf;

  const provenance = [];
  const record = (quantity, value, unit, source, note = '') => {
    provenance.push(Object.freeze({ quantity, value, unit, source, sourceLabel: INPUT_SOURCE_LABELS[source], note }));
  };
  // The line under a box: the value a blank box takes with its source, or that a typed
  // value replaces a filled one. Display only.
  const fieldNotes = {};
  const noteField = (field, { typed, value, unit = '', source, note = '' }) => {
    const known = value !== null && value !== undefined && value !== '';
    const shown = known ? `${round(value)}${unit ? ` ${unit}` : ''}` : '';
    if (typed !== null) {
      fieldNotes[field] = Object.freeze({ state: 'ENTERED', text: known && source !== INPUT_SOURCES.PLACEHOLDER ? `Entered here, replaces ${shown} (${SHORT_SOURCE[source]})` : 'Entered here', detail: note });
    } else if (known) {
      fieldNotes[field] = Object.freeze({ state: source === INPUT_SOURCES.PLACEHOLDER ? 'PLACEHOLDER' : 'FILLED', text: `${shown}: ${SHORT_SOURCE[source]}`, detail: note });
    }
  };
  // A value still at the page's own starting value was not entered by anyone.
  const defaults = defaultFlangeAppendix2Form();
  const entrySource = (field, blank = false) => {
    const value = form[field];
    const untouched = blank || value === undefined || value === null || String(value) === String(defaults[field]);
    if (untouched) fieldNotes[field] = Object.freeze({ state: 'STARTING', text: 'Starting value, not entered', detail: INPUT_SOURCE_LABELS.STARTING_VALUE });
    return untouched ? INPUT_SOURCES.STARTING_VALUE : INPUT_SOURCES.OWNER_ENTRY;
  };
  // A blank load or factor takes its starting value (0, or 1), so it reads the same as an untouched one.
  const loadSource = (field) => entrySource(field, form[field] === '');

  // Geometry from the pinned rows; the bore is the owner's entry or the source column.
  const gm = input.geometry;
  const editedKeys = new Set(profile.editedDimensions.map((e) => e.key));
  const geomSource = (...keys) => (keys.some((key) => editedKeys.has(key)) ? INPUT_SOURCES.OWNER_ENTRY : INPUT_SOURCES.PINNED_STANDARD);
  const rowNote = (...keys) => keys.filter((key) => editedKeys.has(key)).map((key) => `B16.5 row ${EDITABLE_FLANGE_DIMENSIONS[key].symbol} ${rowDimensions[key]}`).join('; ');
  record('Flange OD A', gm.A, 'mm', geomSource('flangeOd'), rowNote('flangeOd'));
  if (boreEntry !== null) record('Bore B', gm.B, 'mm', INPUT_SOURCES.OWNER_ENTRY, '');
  else if (profile.boreFill) {
    record('Bore B', gm.B, 'mm', INPUT_SOURCES.DATABASE_FILL,
      `Schedule STD bore from ${profile.boreFill.file} line ${profile.boreFill.line} (${profile.boreFill.sourceValue}); the source bore column does not fit this flange. Enter the bore for another schedule.`);
  } else record('Bore B', gm.B, 'mm', INPUT_SOURCES.PINNED_STANDARD, 'Source long neck ID column');
  noteField('bore', boreEntry !== null ? { typed: boreEntry } : { typed: null, value: gm.B, unit: 'mm', source: provenance.at(-1).source, note: provenance.at(-1).note });
  record('Bolt circle C', gm.C, 'mm', geomSource('boltCircleDia'), rowNote('boltCircleDia'));
  record(raisedFaceRemoved
    ? `Ring thickness t (B16.5 tf ${round(profile.flangeThickness)} less the ${round(profile.raisedFaceHeight)} mm raised face)`
    : `Ring thickness t (B16.5 tf; ${profile.raisedFaceIncludedInTf ? 'includes' : 'leaves out'} the raised face)`,
  gm.t, 'mm', geomSource('flangeThickness', ...(raisedFaceRemoved ? ['raisedFaceHeight'] : [])),
  [excludeRaisedFace && !profile.raisedFaceIncludedInTf ? 'Raised face option on, but this class leaves it out of tf already' : '',
    rowNote('flangeThickness', ...(raisedFaceRemoved ? ['raisedFaceHeight'] : []))].filter(Boolean).join('; '));
  record('Hub g0 / g1', `${round(gm.g0)} / ${round(gm.g1)}`, 'mm', geomSource('hubDiaAtWeld', 'hubDiaAtRing'),
    ['From the bore and the hub diameters', rowNote('hubDiaAtWeld', 'hubDiaAtRing')].filter(Boolean).join('; '));
  record('Hub length h', gm.h, 'mm', geomSource('lengthThroughHub', 'flangeThickness'), rowNote('lengthThroughHub', 'flangeThickness'));
  record(`Bolts (${gm.boltCount} x ${profile.boltSize})`, gm.boltDia, 'mm', geomSource('boltCount'),
    [editedKeys.size ? `Bolt size stays the row's ${profile.boltSize}` : '', rowNote('boltCount')].filter(Boolean).join('; '));
  record('Bolt hole diameter', profile.boltHoleDia, 'mm', geomSource('boltHoleDia'), rowNote('boltHoleDia'));
  record('Raised face diameter R / height', `${profile.raisedFaceDia} / ${profile.raisedFaceHeight}`, 'mm',
    geomSource('raisedFaceDia', 'raisedFaceHeight'), rowNote('raisedFaceDia', 'raisedFaceHeight'));
  record('Gasket sealing element ID / OD', `${gm.gasketId} / ${gm.gasketOd}`, 'mm', geomSource('gasketSealingId', 'gasketSealingOd'),
    rowNote('gasketSealingId', 'gasketSealingOd'));

  record('Bolt root area per bolt', input.geometry.boltRootArea, 'mm2',
    rootAreaEntry !== null ? INPUT_SOURCES.OWNER_ENTRY : filledRootArea !== null ? INPUT_SOURCES.DATABASE_FILL : setSource(inputs.boltRootArea),
    filledRootArea !== null ? `${form.threadSeries ?? 'TEMA'} series, bolt size ${profile.boltSize}, from PV Elite BoltData.txt${workbookSet ? ' (the workbook table has no value for this size)' : ''}`
      : rootAreaEntry === null && workbookSet ? `${form.threadSeries} series` : '');
  noteField('override:boltRootArea', {
    typed: rootAreaEntry, unit: 'mm2',
    value: rootAreaEntry === null ? input.geometry.boltRootArea : workbookSet && Number.isFinite(inputs.boltRootArea[profile.boltSize]) ? inputs.boltRootArea[profile.boltSize] : databaseBoltRootAreaMm2(profile.boltSize, form.threadSeries ?? 'TEMA'),
    source: workbookSet && Number.isFinite(inputs.boltRootArea[profile.boltSize]) ? setSource(inputs.boltRootArea) : INPUT_SOURCES.DATABASE_FILL,
  });

  const gasket = { m: entry('m', 'Gasket factor m'), y: entry('y', 'Gasket seating stress y') };
  // Without the workbook set, m and y come from the chosen gasket type's Table 2-5.1 row;
  // the workbook set keeps the workbook's gasket table.
  const gasketRow = workbookSet ? null : gasketTableRow(form.gasketRow ?? DEFAULT_GASKET_ROW);
  const tableNote = gasketRow
    ? `${gasketRow.label}: m ${gasketRow.m.toFixed(2)}, y ${gasketRow.yPsi} psi (${gasketRow.yMpa} MPa); ${GASKET_TABLE_SOURCE.table}, line ${gasketRow.line}`
    : '';
  if (gasketRow) {
    input.gasket.m = gasketRow.m;
    input.gasket.y = gasketRow.yMpa;
  }
  for (const key of ['m', 'y']) {
    noteField(`override:${key}`, {
      typed: gasket[key], value: input.gasket[key], unit: key === 'y' ? 'MPa' : '',
      source: gasketRow ? INPUT_SOURCES.DATABASE_FILL : setSource(inputs.gasket), note: tableNote,
    });
    if (gasket[key] !== null) input.gasket[key] = gasket[key];
  }
  const gasketSource = (key) => (gasket[key] !== null ? INPUT_SOURCES.OWNER_ENTRY : gasketRow ? INPUT_SOURCES.DATABASE_FILL : setSource(inputs.gasket));
  record('Gasket factor m', input.gasket.m, '', gasketSource('m'), gasket.m === null ? tableNote : '');
  record('Gasket seating stress y', input.gasket.y, 'MPa', gasketSource('y'), gasket.y === null ? tableNote : '');

  // Workbook set: allowables and moduli from the workbook's material tables at
  // the entered temperatures; a value the tables cannot give keeps its placeholder.
  const designTemp = optionalNumber(form.designTemp, 'Design temperature', 'designTemp');
  const ambientTemp = optionalNumber(form.ambientTemp, 'Ambient temperature', 'ambientTemp');
  let material = null;
  if (workbookSet) {
    material = materialPropertiesFromWorkbook({
      flangeMaterial: form.flangeMaterial,
      boltMaterial: form.boltMaterial,
      designTempC: designTemp ?? NaN,
      ambientTempC: ambientTemp ?? NaN,
      flangeThicknessMm: profile.flangeThickness,
      boltDiameterIn: input.geometry.boltDia / 25.4,
    });
    record('Flange material (workbook table)', form.flangeMaterial, '', entrySource('flangeMaterial'));
    record('Bolting material (workbook table)', form.boltMaterial, '', entrySource('boltMaterial'));
    record('Design temperature', designTemp ?? '', 'deg C', designTemp === null ? INPUT_SOURCES.INPUT_REQUIRED : entrySource('designTemp'), designTemp === null ? 'Not entered: design-temperature values stay placeholders' : '');
    record('Ambient temperature', ambientTemp ?? '', 'deg C', ambientTemp === null ? INPUT_SOURCES.INPUT_REQUIRED : entrySource('ambientTemp'), ambientTemp === null ? 'Not entered: ambient values stay placeholders' : '');
  }
  // The material table: the chosen materials' values at the entered temperatures, ahead of the
  // placeholders, behind a typed entry and (with the workbook set) the workbook's own tables.
  const useTable = materialTable !== null && Boolean(form.tableFlangeMaterial || form.tableBoltMaterial);
  const loaded = useTable
    ? materialPropertiesFromTable(materialTable, {
      flangeMaterial: form.tableFlangeMaterial || null,
      boltMaterial: form.tableBoltMaterial || null,
      designTempC: designTemp ?? NaN,
      ambientTempC: ambientTemp ?? NaN,
      flangeThicknessMm: profile.flangeThickness,
      boltDiameterIn: input.geometry.boltDia / 25.4,
    })
    : {};
  if (useTable) {
    const fileNote = materialTable.sourceFile?.name ? `Table built from ${materialTable.sourceFile.name}` : '';
    if (form.tableFlangeMaterial) record('Flange material (loaded table)', form.tableFlangeMaterial, '', entrySource('tableFlangeMaterial'), fileNote);
    if (form.tableBoltMaterial) record('Bolting material (loaded table)', form.tableBoltMaterial, '', entrySource('tableBoltMaterial'), fileNote);
    if (!workbookSet) {
      record('Design temperature', designTemp ?? '', 'deg C', designTemp === null ? INPUT_SOURCES.INPUT_REQUIRED : entrySource('designTemp'), designTemp === null ? 'Not entered: design-temperature values stay as the input set gives them' : '');
      record('Ambient temperature', ambientTemp ?? '', 'deg C', ambientTemp === null ? INPUT_SOURCES.INPUT_REQUIRED : entrySource('ambientTemp'), ambientTemp === null ? 'Not entered: ambient values stay as the input set gives them' : '');
    }
  }
  const tableNotes = [];
  const materialNotes = [];
  const materialValue = (key, target, label, group) => {
    const typed = entry(key, label);
    const fromLoaded = loaded[key] ?? null;
    const fromTable = material?.[key] ?? null;
    const fill = fromTable && fromTable.value !== null ? { value: fromTable.value, source: INPUT_SOURCES.WORKBOOK, note: fromTable.note }
      : fromLoaded && fromLoaded.value !== null ? { value: fromLoaded.value, source: INPUT_SOURCES.REFERENCE_TABLE, note: fromLoaded.note }
        : { value: target[key], source: setSource(group), note: (fromTable ?? fromLoaded)?.note ?? '' };
    noteField(`override:${key}`, { typed, unit: 'MPa', ...fill });
    let source;
    if (typed !== null) {
      target[key] = typed;
      source = INPUT_SOURCES.OWNER_ENTRY;
    } else if (fromTable && fromTable.value !== null) {
      // The workbook set keeps its own material tables; the material table fills what they cannot.
      target[key] = fromTable.value;
      source = INPUT_SOURCES.WORKBOOK;
      materialNotes.push(`${key} ${fromTable.note}`);
    } else if (fromLoaded && fromLoaded.value !== null) {
      target[key] = fromLoaded.value;
      source = INPUT_SOURCES.REFERENCE_TABLE;
      tableNotes.push(`${key} ${fromLoaded.note}`);
      record(label, target[key], 'MPa', source, fromLoaded.note);
      return;
    } else {
      source = setSource(group);
      // A material is picked and the temperature entered, but the tables have no value for it (above
      // 800 deg F, or B7 bolts over 2.5 in, for example): the stand-in could read high, so the value
      // is asked for (owner choice 2026-12-23).
      const temperature = ['Sb', 'Sfo', 'Eop'].includes(key) ? designTemp : ambientTemp;
      if ((fromTable || fromLoaded) && temperature !== null) {
        missing.push(Object.freeze({ field: `override:${key}`, label: `${label[0].toLowerCase()}${label.slice(1)}`, blocks: 'every check', reason: (fromLoaded ?? fromTable).note }));
      }
      if (fromTable) materialNotes.push(`${key} stays a placeholder: ${fromTable.note}`);
    }
    if (typed === null && fromLoaded && !(fromTable && fromTable.value !== null)) tableNotes.push(`${key} not from the material table: ${fromLoaded.note}`);
    const note = typed === null ? [fromLoaded ? `Loaded table: ${fromLoaded.note}` : '', fromTable ? fromTable.note : ''].filter(Boolean).join(' ') : '';
    record(label, target[key], 'MPa', source, note);
  };
  materialValue('Sb', input.allowables, 'Bolt allowable at design Sb', inputs.boltAllowable);
  materialValue('Sa', input.allowables, 'Bolt allowable at ambient Sa', inputs.boltAllowable);
  materialValue('Sfo', input.allowables, 'Flange allowable at design Sfo', inputs.flangeAllowable);
  materialValue('Sfa', input.allowables, 'Flange allowable at ambient Sfa', inputs.flangeAllowable);
  materialValue('Eop', input.modulus, 'Elastic modulus at design Eop', inputs.material);
  materialValue('Eamb', input.modulus, 'Elastic modulus at ambient Eamb', inputs.material);
  record('Design pressure P', P, 'MPa', INPUT_SOURCES.OWNER_ENTRY);
  record('Axial force Fa', Fa, 'N', loadSource('Fa'));
  record('External moment Me', Me, 'N m', loadSource('Me'));

  // External load check inputs (NC-3658.3 and Kellogg).
  const Mt = optionalNumber(form.Mt, 'Torsional moment Mt', 'Mt') ?? 0;
  const syEntry = optionalNumber(form.Sy, 'Flange yield Sy', 'Sy');
  if (syEntry !== null && !(syEntry > 0)) throw fieldError('Flange yield Sy must be above 0.', 'Sy');
  const ratingEntry = optionalNumber(form.ratingPressure, 'B16.5 rating', 'ratingPressure');
  if (ratingEntry !== null && !(ratingEntry > 0)) throw fieldError('The B16.5 rating must be above 0.', 'ratingPressure');
  // Blank rating: the B16.5 rating table, for the flange material picked from the material
  // table, the flange class and the design temperature. A typed rating wins.
  const ratingLookup = flangeRatingFromTable(DEFAULT_FLANGE_RATING_TABLE, { material: form.tableFlangeMaterial || null, flangeClass: profile.classRating, tempC: designTemp ?? Number.NaN });
  const ratingPressure = ratingEntry ?? ratingLookup.value ?? null;
  noteField('ratingPressure', { typed: ratingEntry, value: ratingLookup.value, unit: 'MPa', source: INPUT_SOURCES.RATING_TABLE, note: ratingLookup.note });
  const ratingFactor = optionalNumber(form.ratingFactor, 'Rating factor', 'ratingFactor') ?? 1;
  if (!(ratingFactor > 0)) throw fieldError('The rating factor must be above 0.', 'ratingFactor');
  const loadCategory = form.loadCategory ?? 'SUSTAINED';
  // These inputs feed only the external load checks, so they are listed with them and
  // do not count as placeholders of the Appendix 2 hand calculation.
  const externalProvenance = [];
  const externalRecord = (quantity, value, unit, source, note = '') => {
    externalProvenance.push(Object.freeze({ quantity, value, unit, source, sourceLabel: INPUT_SOURCE_LABELS[source], note }));
  };
  externalRecord('Torsional moment Mt (NC-3658.3)', Mt, 'N m', loadSource('Mt'));
  externalRecord('Flange yield Sy at design temperature (NC-3658.3)', syEntry ?? '', 'MPa',
    syEntry === null ? INPUT_SOURCES.INPUT_REQUIRED : INPUT_SOURCES.OWNER_ENTRY,
    syEntry === null ? 'The NC-3658.3 moment check waits for it. Enter Sy at the design temperature (ASME II-D Table Y-1).' : '');
  externalRecord('B16.5 rating at design temperature (NC-3658.3, Kellogg)', ratingPressure ?? '', 'MPa',
    ratingEntry !== null ? INPUT_SOURCES.OWNER_ENTRY : ratingPressure !== null ? INPUT_SOURCES.RATING_TABLE : INPUT_SOURCES.INPUT_REQUIRED,
    ratingEntry !== null ? '' : ratingPressure !== null ? ratingLookup.note
      : `Not available: ${ratingLookup.note} The pressure checks wait for it; enter the rating from B16.5 Table 2 for the flange material group, class and design temperature.`);
  externalRecord('Rating factor (Kellogg)', ratingFactor, '', loadSource('ratingFactor'),
    ratingFactor === 1 ? '' : 'Multiplies the rating in the Kellogg check, as for an occasional load allowance.');
  externalRecord('Load category (NC-3658.3)', loadCategory === 'SUSTAINED' ? 'Sustained (Mfs)' : 'Occasional (Mfd)', '', entrySource('loadCategory'));

  const options = form.methodChoices === 'WORKBOOK' ? WORKBOOK_HAND_CALC_OPTIONS : HAND_CALC_DEFAULT_OPTIONS;
  const hand = appendix2HandCalc(input, options);

  // Rigidity: the owner chose to show the FEA ring twist beside J for thick
  // hubs and use the larger of the two.
  const thickHubBeforeFea = governingRigidity(hand, null).thickHub;
  const runFea = !missing.length && (form.feaRigidity === 'ALWAYS' || (form.feaRigidity === 'AUTO' && thickHubBeforeFea));
  let fea = null;
  let feaError = null;
  if (runFea) {
    try {
      fea = feaRingTwistRigidity(profile, input, options);
    } catch (error) {
      feaError = error instanceof Error ? error.message : String(error);
    }
  }
  const rigidity = governingRigidity(hand, fea);

  const external = externalLoadChecks({
    hand, input, profile, rigidity, Fa, Me, Mt, Sy: syEntry, ratingPressure, ratingFactor, loadCategory, externalProvenance,
    constants: form.methodChoices === 'WORKBOOK' ? NC_3658_3_WORKBOOK : NC_3658_3_PLAIN,
  });

  // Blank boxes that hold up a check, each with the checks that wait for it.
  const waits = (id) => external.rows.some((row) => row.id === id && row.state === 'NEEDS_INPUT');
  const required = [
    ...(waits('ncMoment') ? [Object.freeze({ field: 'Sy', label: 'flange yield Sy', blocks: 'the NC-3658.3 moment check' })] : []),
    ...(waits('ncPressure') || waits('kellogg') ? [Object.freeze({ field: 'ratingPressure', label: 'B16.5 rating', blocks: waits('ncPressure') ? 'the NC-3658.3 pressure check and Kellogg' : 'Kellogg' })] : []),
  ];

  // Nothing is returned while a box every check needs is blank.
  if (missing.length) {
    partial.required = [...missing, ...required];
    partial.fieldNotes = fieldNotes;
    const list = missing.map((entry) => entry.label);
    const names = list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0];
    const error = fieldError(`Enter the ${names} for ${form.referenceId}${missing.some((entry) => entry.reason) ? ': the material table has no value here, and each box says why' : ''}. Nothing is calculated without ${list.length > 1 ? 'them' : 'it'}.`, missing[0].field);
    error.inputRequired = true;
    throw error;
  }

  const placeholderQuantities = provenance.filter((row) => row.source === INPUT_SOURCES.PLACEHOLDER).map((row) => row.quantity);
  const workbookQuantities = provenance.filter((row) => row.source === INPUT_SOURCES.WORKBOOK).map((row) => row.quantity);
  const tableQuantities = provenance.filter((row) => row.source === INPUT_SOURCES.REFERENCE_TABLE).map((row) => row.quantity);
  const notices = [
    `Method: Appendix 2 style integral flange hand calculation, ${APPENDIX_2_HAND_CALC_STATUS}. Confirm every equation against the controlled copy before using a result for design.`,
  ];
  if (profile.editedDimensions.length) {
    notices.push(`Geometry edited from the ${form.referenceId} row, so this is not a B16.5 flange: ${profile.editedDimensions
      .map((e) => `${EDITABLE_FLANGE_DIMENSIONS[e.key].symbol} ${e.value} (row ${e.pinned})`).join(', ')} mm. The bolt size stays ${profile.boltSize}.`);
  }
  if (placeholderQuantities.length) notices.push(`PLACEHOLDER inputs in use (not code values): ${placeholderQuantities.join('; ')}.`);
  if (workbookQuantities.length) notices.push(`Inputs from the owner workbook, not checked against controlled ASME: ${workbookQuantities.join('; ')}.`);
  if (form.methodChoices === 'WORKBOOK') notices.push('Workbook method choices: 0.785 for pi/4, 3.14 in Hp, inch form of b, operating bolt allowable x2, J x1.013.');
  if (tableQuantities.length) notices.push(`Inputs from the flange material table (ASME II-D values from unofficial copies), not checked against the licensed ASME copy: ${tableQuantities.join('; ')}.`);
  if (tableNotes.length) notices.push(`Flange material table (linear in deg F, 1 ksi = 6.89475728 MPa): ${tableNotes.join(' ')}`);
  if (materialNotes.length) notices.push(`Workbook material tables (linear in deg F, 1 ksi = 6.89475728 MPa): ${materialNotes.join(' ')}`);
  if (raisedFaceRemoved) notices.push(`Raised face left out of the ring thickness: t = ${round(gm.t)} mm instead of tf ${round(profile.flangeThickness)} mm; the hub length h is unchanged.`);
  if (hand.factors.XHcapped) notices.push('XH was above 2 and is capped at 2, as in the workbook.');
  if (!hand.boltSpacing.withinMax) notices.push('Bolt spacing exceeds the maximum spacing.');
  const g1t = round(rigidity.hubThicknessRatio);
  if (fea) {
    notices.push(`Rigidity: hub g1/t = ${g1t}. J is the larger of the hand J and the FEA ring twist J (axisymmetric model, ${fea.mesh.elements} elements, smeared bolt-hole band, sharp hub corner).`);
    if (fea.scaledForExternalLoads) notices.push('The FEA cannot carry Fa and Me, so its operating J scales the hand J by the FEA-to-hand flexibility ratio without them.');
  } else if (feaError) {
    notices.push(`Rigidity: the FEA ring twist could not be run (${feaError}). J is the hand value only.`);
  } else if (rigidity.thickHub) {
    notices.push(`Rigidity: hub g1/t = ${g1t}, above ${round(THICK_HUB_G1_OVER_T)}, so the hand J can read low. Run the FEA ring twist to complete the check.`);
  }

  const condition = (name, key) => {
    const c = hand.checks[key];
    const rows = [
      ['Longitudinal hub stress SH', 'SH'],
      ['Radial ring stress SR', 'SR'],
      ['Tangential ring stress ST', 'ST'],
      ['Combined SA', 'SA'],
      ['Bolt stress', 'boltStress'],
      ['Rigidity index J', 'J'],
    ].map(([label, id]) => {
      if (id !== 'J') {
        return Object.freeze({ id, label, actual: c[id].actual, allowed: c[id].allowed, ratio: c[id].ratio, pass: c[id].pass, unit: 'MPa' });
      }
      const r = rigidity[key];
      return Object.freeze({
        id,
        label: r.feaJ === null ? label : `${label} (larger of hand ${r.handJ.toFixed(3)} and FEA ${r.feaJ.toFixed(3)})`,
        actual: r.J, allowed: r.allowed, ratio: r.ratio, pass: r.pass, unit: '',
        handJ: r.handJ, feaJ: r.feaJ, governs: r.governs, state: r.state,
      });
    });
    return Object.freeze({
      id: key,
      name,
      moment: hand[key].M,
      rotationDeg: rigidityRotationDeg(hand[key].J, options),
      feaRotationDeg: fea ? fea[key].rotationDeg : null,
      rigidityState: rigidity[key].state,
      rows: Object.freeze(rows),
      pass: rows.every((row) => row.pass),
    });
  };

  return Object.freeze({
    schema: FLANGE_APPENDIX2_PANEL_MODEL_SCHEMA,
    status: FLANGE_APPENDIX2_PANEL_STATUS,
    methodStatus: APPENDIX_2_HAND_CALC_STATUS,
    ok: true,
    form,
    referenceId: form.referenceId,
    usesPlaceholders: placeholderQuantities.length > 0,
    usesWorkbookInputs: workbookQuantities.length > 0,
    usesTableInputs: tableQuantities.length > 0,
    provenance: Object.freeze(provenance),
    required: Object.freeze(required),
    fieldNotes: Object.freeze(fieldNotes),
    notices: Object.freeze(notices),
    summary: Object.freeze([
      Object.freeze({ label: 'Gasket reaction diameter G', value: hand.gasket.G, unit: 'mm' }),
      Object.freeze({ label: 'Effective gasket width b', value: hand.gasket.b, unit: 'mm' }),
      Object.freeze({ label: 'Operating bolt load Wo', value: hand.loads.Wo, unit: 'N' }),
      Object.freeze({ label: 'Seating bolt load Wg', value: hand.loads.Wg, unit: 'N' }),
      Object.freeze({ label: 'Design bolt load W', value: hand.loads.W, unit: 'N' }),
      Object.freeze({ label: 'Required bolt area Am', value: hand.loads.Am, unit: 'mm2' }),
      Object.freeze({ label: 'Bolt area provided Ab', value: hand.loads.Ab, unit: 'mm2' }),
    ]),
    conditions: Object.freeze([condition('Operating', 'operating'), condition('Gasket seating', 'seating')]),
    boltAreaAdequate: hand.loads.boltAreaAdequate,
    rigidity,
    external,
    feaRigidity: fea,
    feaRigidityError: feaError,
    handCalc: hand,
    input,
    options,
    profile,
    rowDimensions: Object.freeze({ ...rowDimensions }),
    dimensionEdits: Object.freeze({ ...dimensionEdits }),
    placeholderStatus: PLACEHOLDER_STATUS,
  });
}

/**
 * The external load checks beside the Appendix 2 hand calculation: the
 * rigidity index J with the external moment in it (the operating row of the
 * rigidity check), the NC-3658.3 moment and pressure limits, and the Kellogg
 * equivalent pressure. Each row: id, label, actual, allowed, ratio, unit and
 * state PASS, FAIL, NEEDS_INPUT (needs names the blank box: the flange yield
 * Sy or the B16.5 rating) or NOT_APPLICABLE (the flange is not a B16.5 joint, or its bolting is too weak
 * for NC-3658.3).
 */
function externalLoadChecks({ hand, input, profile, rigidity, Fa, Me, Mt, Sy, ratingPressure, ratingFactor, loadCategory, constants, externalProvenance }) {
  const b16 = profile.editedDimensions.length === 0;
  const Ab = hand.loads.Ab;
  // Without Sy there is no moment limit. The check still runs for its other parts (the moment
  // that governs, whether the bolting qualifies, the pressure), which do not use Sy; every
  // number that does is dropped below, so none can be shown.
  const ncRun = nc3658_3Check({
    C: input.geometry.C, Ab, Sy: Sy ?? constants.referenceYieldMpa, bendingNm: Me, torsionNm: Mt, loadCategory,
    boltAllowableAmbient: input.allowables.Sa, P: input.design.P, ratingPressure: ratingPressure ?? undefined,
  }, constants);
  const nc = Sy === null
    ? Object.freeze({ ...ncRun, yieldFactor: null, yieldFactorCapped: null, moment: Object.freeze({ ...ncRun.moment, allowed: null, ratio: null, pass: null }) })
    : ncRun;
  const kellogg = kelloggEquivalentPressure({
    P: input.design.P, axialForce: Fa, bendingNm: Me, G: hand.gasket.G, ratingPressure, ratingFactor,
  });
  const notApplicable = !b16 ? 'The dimensions are edited, so this is not a B16.5 flange.' : null;
  const ncNotApplicable = notApplicable ?? (nc.boltingQualifies === false
    ? `The bolting allowable at ambient Sa ${round(input.allowables.Sa)} MPa is below the ${round(nc.minBoltAllowable)} MPa (20 ksi) NC-3658.3 asks for.`
    : null);
  const state = (pass, na, needs = false) => (na ? 'NOT_APPLICABLE' : needs ? 'NEEDS_INPUT' : pass ? 'PASS' : 'FAIL');
  const r = rigidity.operating;
  const rows = [
    Object.freeze({
      id: 'J', label: `Rigidity index J, operating, with the external moment Moe in Mo${r.feaJ === null ? '' : ' (larger of hand and FEA)'}`,
      actual: r.J, allowed: 1, ratio: r.J, unit: '', state: r.state === 'FEA_NEEDED' ? 'FEA_NEEDED' : r.pass ? 'PASS' : 'FAIL',
      detail: `Moe ${round(hand.moments.Moe / 1000)} N m of the operating moment ${round(hand.moments.Mop / 1000)} N m; ring rotation ${fine(r.J * 0.3)} deg.`,
    }),
    Object.freeze({
      id: 'ncMoment', label: `NC-3658.3 ${nc.symbol}: larger of bending Me and torsion Mt, ${loadCategory === 'SUSTAINED' ? 'sustained' : 'occasional'}`,
      actual: nc.moment.actual, allowed: nc.moment.allowed, ratio: nc.moment.ratio, unit: 'N m',
      state: state(nc.moment.pass, ncNotApplicable, Sy === null), needs: 'flange yield Sy',
      detail: ncNotApplicable ?? (Sy === null ? 'Enter the flange yield Sy at the design temperature (ASME II-D Table Y-1).' : `${loadCategory === 'SUSTAINED' ? '3125' : '6250'} (Sy / 36,000) C Ab with Sy / 36,000 = ${fine(nc.yieldFactor)}${nc.yieldFactorCapped ? ' (capped at 1)' : ''}, C ${round(input.geometry.C)} mm, Ab ${round(Ab)} mm2.`),
    }),
    Object.freeze({
      id: 'ncPressure', label: 'NC-3658.3 design pressure within the B16.5 rating',
      actual: input.design.P, allowed: ratingPressure, ratio: nc.pressure?.ratio ?? null, unit: 'MPa',
      state: state(nc.pressure?.pass, ncNotApplicable, ratingPressure === null), needs: 'B16.5 rating',
      detail: ncNotApplicable ?? (ratingPressure === null ? 'Enter the B16.5 rating at the design temperature.' : ''),
    }),
    Object.freeze({
      id: 'kellogg', label: 'Kellogg: P + 16 M / (pi G^3) + 4 |F| / (pi G^2) within the rating',
      actual: kellogg.total, allowed: kellogg.allowed, ratio: kellogg.ratio, unit: 'MPa',
      state: state(kellogg.pass, notApplicable, kellogg.allowed === null), needs: 'B16.5 rating',
      detail: notApplicable ?? `Peq ${fine(kellogg.Peq)} MPa (moment ${fine(kellogg.momentTerm)}, force ${fine(kellogg.forceTerm)}) at G ${round(hand.gasket.G)} mm${kellogg.allowed === null ? '; enter the B16.5 rating at the design temperature' : ''}${ratingFactor !== 1 ? `; rating x ${ratingFactor}` : ''}.`,
    }),
  ];
  return Object.freeze({
    nc, kellogg, rows: Object.freeze(rows), syEntered: Sy !== null, ratingEntered: ratingPressure !== null, b16,
    ratingSource: externalProvenance.find((row) => row.quantity.startsWith('B16.5 rating'))?.source ?? null,
    provenance: Object.freeze([...externalProvenance]),
    constantsName: constants === NC_3658_3_WORKBOOK ? 'WORKBOOK' : 'PLAIN',
  });
}

function optionalNumber(value, label, field = null) {
  if (value === undefined || value === null || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(n)) throw fieldError(`${label} must be a number.`, field);
  return n;
}

/** An input error that names the form field it is about, so the panel can mark that box. */
function fieldError(message, field) {
  const error = new Error(message);
  if (field) error.field = field;
  return error;
}

function round(value) {
  return Math.round(value * 100) / 100;
}

/** A small value for a note, without the tail a division leaves (0.08743000000000001). */
function fine(value) {
  return Number(value.toFixed(5));
}
