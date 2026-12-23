/**
 * LAFEA workbench accessory panel: flange Appendix 2 hand calculation, an
 * empirical method that sits beside the axisymmetric flange FEA.
 *
 * UI composition only, through the public accessory-panel descriptor
 * (lafea-workbench-accessory-panel/v1). It reads no workbench state, imports
 * no document, and changes no solver, template, registry or release state.
 * Every input shows where it came from, a required box left blank says
 * INPUT_REQUIRED and is never filled in, and placeholder inputs stay marked as
 * placeholders in the results.
 */

import { LAFEA_WORKBENCH_ACCESSORY_PANEL_SCHEMA } from '../lafea-workbench-accessory-panels.js';
import {
  DIMENSION_KEYS,
  EXCLUDE_RAISED_FACE_CHOICES,
  FEA_RIGIDITY_CHOICES,
  INPUT_SETS,
  INPUT_SOURCES,
  JOINT_DATA_FORM_CHOICES,
  JOINT_FEA_FORM_CHOICES,
  LOAD_CATEGORY_CHOICES,
  METHOD_CHOICES,
  OVERRIDE_KEYS,
  createFlangeAppendix2PanelModel,
  defaultFlangeAppendix2Form,
  flangeAppendix2FlangeChoices,
} from './flange-appendix2-panel-model.js';
import { WORKBOOK_BOLT_MATERIALS, WORKBOOK_FLANGE_MATERIALS, WORKBOOK_GASKET_FACTORS } from '../../core/flange-axisymmetric/index.js';
import { createFlangeJointRunner, jointRunInputFromPanelModel } from './flange-joint-run.js';
import { boltPlot, gasketPlot, meshPlot, stressPlot } from './flange-joint-plots.js';
import { FLANGE_SKETCH_FIELDS, FLANGE_SKETCH_TONES, FLANGE_SKETCH_VIEW, createFlangeSketchAdapter, flangeSketchScene } from './flange-sketch.js';
import { FLANGE_FEA_SCOPE, FLANGE_MECHANISMS, mechanismCaption, mechanismFigure } from './flange-mechanisms.js';
import { CAVEAT_KINDS, approximateLine, externalCaveatIds, externalCaveats, handCaveats, jointCaveatIds, jointCaveats, numberCaveats } from './flange-caveats.js';
import { GASKET_TABLE_ROWS } from './flange-gasket-table.js';
import { flangeMaterialTableChoices, validateFlangeMaterialTable } from './flange-material-table.js';
import { DEFAULT_FLANGE_MATERIAL_TABLE } from './flange-material-table-data.js';
import { flangeRecordFileName, flangeRecordHtml, openFlangeRecord } from './flange-record.js';
import { renderScene } from '../sketch-kit/render-svg.js';
import { bindUndoKeys, mountSketch } from '../sketch-kit/interact.js';
import { createHistory } from '../sketch-kit/history.js';

export const FLANGE_APPENDIX2_PANEL_ID = 'FLANGE_APPENDIX2_HAND_CALC';
export const FLANGE_APPENDIX2_PANEL_LABEL = 'Flange Appendix 2 hand calculation';
/** The validation record (docs/validation/flange-appendix2/, written by scripts/flange-validation-record.mjs) on the repository's main branch. */
export const FLANGE_APPENDIX2_VALIDATION_RECORD_URL = 'https://github.com/reallakshman19/Advanced_Analysis/blob/main/docs/validation/flange-appendix2/index.md';
export const FLANGE_APPENDIX2_PANEL_ORDER = 40;

const SET_LABELS = Object.freeze({
  PLACEHOLDER: 'Database root area and Table 2-5.1 gasket; placeholder allowables and E',
  WORKBOOK_SOURCED: 'Owner workbook: root area, gasket factors and material tables',
});
const METHOD_LABELS = Object.freeze({
  PLAIN: 'Plain method (pi, SI form of b, no multipliers)',
  WORKBOOK: 'Workbook choices (0.785, 3.14, inch b, bolt x2, J x1.013)',
});
const THREAD_LABELS = Object.freeze({
  TEMA: '8UN above 1 in, as B16.5 specifies (workbook TEMA table)',
  UNC: 'UNC coarse at every size (the workbook formula)',
});
const FEA_RIGIDITY_LABELS = Object.freeze({
  AUTO: 'FEA ring twist beside J for thick hubs (g1/t above 1/3), larger governs',
  ALWAYS: 'FEA ring twist beside J for every flange, larger governs',
  OFF: 'Hand J only',
});
const JOINT_FEA_LABELS = Object.freeze({
  AUTO: 'Run after each change (bolts, nonlinear gasket, Fa and Me in the model; a few seconds, in the background)',
  OFF: 'Off',
});
const JOINT_DATA_LABELS = Object.freeze({
  PLACEHOLDER: 'Placeholder: round gasket curve and round bolt-length rule (earlier default)',
  SOURCED: 'Sourced: EN 13555 gasket test and bolt length from the joint stack (default)',
});
const LOAD_CATEGORY_LABELS = Object.freeze({
  SUSTAINED: 'Sustained: weight, thermal, anchor movement (Mfs, 3125)',
  OCCASIONAL: 'Occasional: sustained plus dynamic loads (Mfd, 6250)',
});
/** Where the limits are on the page; the record has its own place for them. */
const LIMITS_ON_PAGE = ' The numbered limits sit above each results table.';
/** What each external load check result word says. */
const EXTERNAL_STATE_TEXT = Object.freeze({
  PASS: 'Pass', FAIL: 'Fail', NEEDS_INPUT: 'INPUT_REQUIRED', NOT_APPLICABLE: 'Does not apply', FEA_NEEDED: 'Pass by hand, FEA not run',
});
const RAISED_FACE_LABELS = Object.freeze({
  OFF: 'Off: t is the B16.5 tf (includes the 2 mm raised face for Class 150/300)',
  ON: 'On: leave the raised face out of t (t = tf - raised face height)',
});
const OVERRIDE_LABELS = Object.freeze({
  boltRootArea: 'Bolt root area per bolt (mm2)',
  m: 'Gasket factor m',
  y: 'Gasket seating stress y (MPa)',
  Sa: 'Bolt allowable ambient Sa (MPa)',
  Sb: 'Bolt allowable design Sb (MPa)',
  Sfa: 'Flange allowable ambient Sfa (MPa)',
  Sfo: 'Flange allowable design Sfo (MPa)',
  Eamb: 'Modulus ambient Eamb (MPa)',
  Eop: 'Modulus design Eop (MPa)',
});

/** Short labels and the help each box's "?" shows. */
const FIELD_TEXT = Object.freeze({
  referenceId: ['Flange', 'ASME B16.5 weld neck flange, raised face: size (NPS) and pressure class. Its dimensions come from the pinned B16.5 / B16.20 rows.'],
  bore: ['Bore B, mm', 'Blank uses the source bore column, or the database Schedule STD bore where the source has none.'],
  P: ['Design pressure P, MPa', 'Internal design pressure. Required: no pressure is assumed, and nothing is calculated until you enter it.'],
  Fa: ['Axial force Fa, N', 'External axial force on the pipe end. It adds Fa x hD to the operating moment and goes into the bolt area and the joint FEA.'],
  Me: ['External moment Me, N m', 'External bending moment on the pipe. Its size is used and its sign ignored. It enters the bolt area needed as 4|Me|/G, the flange moment as Moe, and the joint FEA as Fa + 4|Me|/G all round.'],
  Mt: ['Torsional moment Mt, N m', 'Torsion on the pipe at the flange. Only NC-3658.3 uses it: it checks the bending or the torsional moment, whichever is greater.'],
  Sy: ['Flange yield Sy at design temperature, MPa', 'For NC-3658.3. Required for the NC-3658.3 moment check, which waits for it: no yield is assumed. Enter the yield at the design temperature from ASME II-D Table Y-1.'],
  ratingPressure: ['B16.5 rating at design temperature, MPa', 'The flange pressure rating for its material group, class and design temperature (ASME B16.5 Table 2). NC-3658.3 needs the design pressure within it, and Kellogg compares P + Peq with it. Blank takes it from the B16.5 rating table (your reference notes: Groups 1.1 and 2.2) for the flange material picked from the material table; a typed value wins. Where the table has no value, both pressure checks wait for one.'],
  ratingFactor: ['Rating factor (Kellogg)', 'Multiplies the rating in the Kellogg check, for example an occasional load allowance your piping code permits. 1 compares with the rating itself.'],
  loadCategory: ['Load category (NC-3658.3)', 'Sustained loads are checked against Mfs = 3125 (Sy / 36,000) C Ab; occasional loads, which include the dynamic ones, against Mfd = 6250 (Sy / 36,000) C Ab.'],
  jointFea: ['Bolted joint FEA', 'Runs the axisymmetric bolted joint model in the background after each change: preloaded bolts, nonlinear gasket, P, Fa and Me.'],
  jointData: ['FEA gasket and bolt data', 'Placeholder: round gasket curve and a round bolt-length rule. Sourced: a published EN 13555 spiral wound gasket test (one supplier, 23 C) and the bolt length from both flanges, the gasket and the nuts.'],
  gasketRow: ['Gasket type', 'Gives the gasket factors m and y from ASME VIII-1 Table 2-5.1, as copied in your PV Elite GasketsApp2.txt. With the workbook input set, the workbook gasket type under Materials applies instead.'],
  inputSet: ['Input set', 'Placeholders: the bolt root area comes from the flange database (your PV Elite BoltData.txt) and m and y from the gasket type; allowables and moduli are placeholders. The workbook set takes the root area, gasket factors and material tables from your workbook.'],
  threadSeries: ['Bolt threads', 'Thread series for the bolt root area, for both input sets: 8UN above 1 in as B16.5 specifies, or UNC coarse at every size.'],
  gasketType: ['Gasket type', 'Workbook gasket type: gives the gasket factors m and y for the workbook input set.'],
  flangeMaterial: ['Flange material', 'Workbook flange material: allowables Sfo, Sfa and modulus E at the temperatures below.'],
  boltMaterial: ['Bolt material', 'Workbook bolting material: allowables Sb and Sa at the temperatures below.'],
  designTemp: ['Design temperature, deg C', 'For the workbook material tables and a loaded material table (Sfo, Sb, Eop). Blank keeps the input set values.'],
  ambientTemp: ['Ambient temperature, deg C', 'For the workbook material tables and a loaded material table (Sfa, Sa, Eamb: gasket seating condition).'],
  materialTable: ['Material table file', 'The page starts with the built-in flange material table (ASME II-D values from unofficial copies, not checked against the licensed ASME copy). You can load another flange-material-table/v1 JSON file from your computer; it stays in this browser tab and is not uploaded.'],
  tableFlangeMaterial: ['Flange material from the table', 'Sfo, Sfa, Eop and Eamb from the loaded table at the temperatures above, ahead of the input set. A value typed under Optional entries still wins.'],
  tableBoltMaterial: ['Bolting material from the table', 'Sb and Sa from the loaded table at the temperatures above, ahead of the input set. A value typed under Optional entries still wins.'],
  methodChoices: ['Method choices', 'Plain method, or the workbook choices: 0.785 for pi/4, 3.14, inch form of b, operating bolt allowable x2, J x1.013.'],
  feaRigidity: ['Rigidity check', 'When to run the FEA ring twist beside the hand J; the larger governs.'],
  excludeRaisedFace: ['Raised face in t', 'Whether the ring thickness t includes the raised face (B16.5 tf includes the 2 mm face for Class 150 and 300).'],
});

/**
 * Mount the panel into a host element. Returns a small controller; the
 * accessory descriptor below wraps it to the { destroy } contract.
 */
export function mountFlangeAppendix2Panel(hostElement, { initialForm = {}, jointRunner = null } = {}) {
  if (!hostElement || typeof hostElement !== 'object' || !hostElement.ownerDocument?.createElement) {
    throw new TypeError('Flange Appendix 2 panel needs a host element with an owner document.');
  }
  const doc = hostElement.ownerDocument;
  const el = (tag, props = {}, children = []) => {
    const node = doc.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key === 'text') node.textContent = value;
      else if (key === 'attrs') for (const [name, attr] of Object.entries(value)) node.setAttribute(name, attr);
      else node[key] = value;
    }
    if (children.length) node.append(...children);
    return node;
  };

  let form = {
    ...defaultFlangeAppendix2Form(), ...initialForm,
    overrides: { ...(initialForm.overrides ?? {}) }, dimensions: { ...(initialForm.dimensions ?? {}) },
  };
  let model = null;
  let requiredShown = []; // the required boxes already pointed out
  let lastGood = null; // the last model that built, so the drawing stays while an entry is wrong
  const history = createHistory(JSON.stringify(form));
  const listeners = [];
  const listen = (node, type, handler) => {
    node.addEventListener(type, handler);
    listeners.push(() => node.removeEventListener?.(type, handler));
  };

  const section = el('section', { dataset: { role: 'flange-appendix2-panel' }, attrs: { 'aria-label': FLANGE_APPENDIX2_PANEL_LABEL } });
  const heading = el('h3', { text: FLANGE_APPENDIX2_PANEL_LABEL });
  const intro = el('p', {
    text: 'Empirical integral flange check (Appendix 2 loads and moment arms, VIII-2 4.16 factors). Results are for comparison with the axisymmetric FEA; confirm the method against the controlled ASME copy before design use.',
  });

  const validationRecord = el('p', { dataset: { role: 'flange-appendix2-validation-record' } }, [
    el('span', { text: 'The hand calculation is checked against published worked examples, side by side with equations and basis: ' }),
    el('a', { text: 'validation record', attrs: { href: FLANGE_APPENDIX2_VALIDATION_RECORD_URL, target: '_blank', rel: 'noopener noreferrer' } }),
    el('span', { text: '.' }),
  ]);

  const fields = {};
  // Each box sits in a wrapper with its label, a "?" that says what it is,
  // and a message line that shows the input error that box is about.
  const wraps = {};
  const help = (text) => el('span', { className: 'fa2-help', text: '?', title: text, attrs: { tabindex: '0', role: 'note', 'aria-label': text } });
  const wrapField = (field, label, helpText, node) => {
    const message = el('small', { className: 'fa2-field__error', hidden: true, attrs: { 'aria-live': 'polite' } });
    // Where the box's value comes from: filled (with its source), entered, a starting value, or required.
    const source = el('small', { className: 'fa2-field__source', hidden: true, dataset: { role: 'flange-field-source' } });
    const wrap = el('label', { className: 'fa2-field' }, [
      el('span', { className: 'fa2-field__label' }, [el('span', { text: label }), ...(helpText ? [help(helpText)] : [])]),
      node, source, message,
    ]);
    wraps[field] = { wrap, node, message, source };
    return wrap;
  };
  const textOf = (field, fallback) => FIELD_TEXT[field] ?? [fallback, ''];
  const select = (field, label, choices, labels = {}) => {
    const node = el('select', { dataset: { field } });
    node.append(...choices.map((choice) => el('option', { value: choice, text: labels[choice] ?? choice })));
    node.value = String(form[field]);
    fields[field] = node;
    listen(node, 'change', () => update({ [field]: node.value }));
    const [short, helpText] = textOf(field, label);
    return wrapField(field, short, helpText, node);
  };
  const numberInput = (field, label) => {
    const node = el('input', { type: 'text', dataset: { field }, attrs: { inputmode: 'decimal' } });
    node.value = form[field] === undefined || form[field] === null ? '' : String(form[field]);
    fields[field] = node;
    listen(node, 'change', () => update({ [field]: node.value }));
    const [short, helpText] = textOf(field, label);
    return wrapField(field, short, helpText, node);
  };
  const overrideInput = (key) => {
    const node = el('input', { type: 'text', dataset: { field: `override:${key}` }, attrs: { inputmode: 'decimal', placeholder: 'input set value' } });
    node.value = form.overrides[key] === undefined ? '' : String(form.overrides[key]);
    fields[`override:${key}`] = node;
    listen(node, 'change', () => {
      const overrides = { ...form.overrides };
      if (node.value === '') delete overrides[key];
      else overrides[key] = node.value;
      update({ overrides });
    });
    return wrapField(`override:${key}`, OVERRIDE_LABELS[key], '', node);
  };
  const dimensionInput = (key) => {
    const def = FLANGE_SKETCH_FIELDS[key];
    const node = el('input', { type: 'text', dataset: { field: `dimension:${key}` }, attrs: { inputmode: 'decimal', placeholder: 'B16.5 row' } });
    node.value = form.dimensions[key] === undefined ? '' : String(form.dimensions[key]);
    fields[`dimension:${key}`] = node;
    listen(node, 'change', () => update({ dimensions: withDimension(form.dimensions, key, node.value) }));
    return wrapField(`dimension:${key}`, `${def.name} (${def.symbol}${def.kind === 'count' ? '' : ', mm'})`, '', node);
  };
  const fold = (title, children) => el('details', { className: 'fa2-fold' }, [el('summary', { text: title }), ...children]);
  const button = (role, text, onClick) => {
    const node = el('button', { type: 'button', dataset: { role }, text });
    listen(node, 'click', onClick);
    return node;
  };

  const dimensionsMessage = el('small', { className: 'fa2-field__error', hidden: true, attrs: { 'aria-live': 'polite' } });
  const dimensionsSet = el('fieldset', { dataset: { role: 'flange-dimensions' } }, [
    el('legend', { text: 'Blank keeps the B16.5 row value; you can also edit them on the drawing.' }),
    dimensionsMessage,
    ...DIMENSION_KEYS.map(dimensionInput),
  ]);
  // Material table: read from a file the owner picks, kept only in this tab's form state.
  const tableFile = el('input', { type: 'file', dataset: { role: 'material-table-file' }, attrs: { accept: '.json,application/json' } });
  const tableStatus = el('small', { dataset: { role: 'material-table-status' } });
  const tableRemove = button('material-table-remove', 'Use the input set instead', () => update({ materialTable: null, tableFlangeMaterial: '', tableBoltMaterial: '' }));
  const tableFileWrap = el('div', { dataset: { role: 'material-table' } }, [
    wrapField('materialTable', ...textOf('materialTable', 'Material table file'), tableFile), tableStatus, tableRemove,
  ]);
  listen(tableFile, 'change', async () => {
    const file = tableFile.files?.[0];
    if (!file) return;
    let table;
    try {
      table = validateFlangeMaterialTable(JSON.parse(await file.text()));
    } catch (error) {
      const { wrap, message } = wraps.materialTable;
      wrap.dataset.invalid = 'true';
      message.hidden = false;
      message.textContent = `${file.name} was not loaded: ${error instanceof SyntaxError ? 'it is not JSON' : error.message}`;
      tableFile.value = '';
      return;
    }
    const choices = flangeMaterialTableChoices(table);
    tableFile.value = '';
    commitForm({
      materialTable: table,
      tableFlangeMaterial: choices.flange.includes(form.tableFlangeMaterial) ? form.tableFlangeMaterial : '',
      tableBoltMaterial: choices.bolting.includes(form.tableBoltMaterial) ? form.tableBoltMaterial : '',
    });
  });
  const tableSelect = (field, kind) => {
    const node = el('select', { dataset: { field } });
    fields[field] = node;
    listen(node, 'change', () => update({ [field]: node.value }));
    const [short, helpText] = textOf(field, field);
    return { kind, node, wrap: wrapField(field, short, helpText, node) };
  };
  const tableSelects = [tableSelect('tableFlangeMaterial', 'flange'), tableSelect('tableBoltMaterial', 'bolting')];
  /** The table's materials in the two selects, and what is loaded. */
  function renderMaterialTable() {
    const table = form.materialTable ?? null;
    const choices = flangeMaterialTableChoices(table);
    for (const { kind, node, wrap } of tableSelects) {
      node.replaceChildren(
        el('option', { value: '', text: table ? 'Not used (input set value)' : 'Load a table first' }),
        ...choices[kind].map((name) => el('option', { value: name, text: name })),
      );
      node.value = form[node.dataset.field] ?? '';
      node.disabled = !table;
      wrap.hidden = !table;
    }
    tableRemove.hidden = !table;
    tableStatus.textContent = table
      ? `${table.sourceFile?.sha256 && table.sourceFile.sha256 === DEFAULT_FLANGE_MATERIAL_TABLE.sourceFile?.sha256 ? 'Built-in table' : 'Loaded'}${table.sourceFile?.name ? ` from ${table.sourceFile.name}` : ''}: ${table.flange.length} flange, ${table.bolting.length} bolting and ${table.modulus.length} modulus rows.`
      : 'No table: allowables and E come from the input set. Reload the page for the built-in table.';
  }

  const folds = {
    materials: fold('Materials and input set', [el('div', { className: 'fa2-fields' }, [
      select('inputSet', 'Input set', INPUT_SETS, SET_LABELS),
      select('gasketType', 'Workbook gasket type', Object.keys(WORKBOOK_GASKET_FACTORS),
        Object.fromEntries(Object.entries(WORKBOOK_GASKET_FACTORS).map(([key, value]) => [key, value.label]))),
      select('flangeMaterial', 'Workbook flange material (allowables and E)', WORKBOOK_FLANGE_MATERIALS),
      select('boltMaterial', 'Workbook bolting material (allowables)', WORKBOOK_BOLT_MATERIALS),
      numberInput('designTemp', 'Design temperature (deg C)'),
      numberInput('ambientTemp', 'Ambient temperature (deg C)'),
      select('threadSeries', 'Bolt thread series (root area)', ['TEMA', 'UNC'], THREAD_LABELS),
      tableFileWrap,
      ...tableSelects.map((entry) => entry.wrap),
    ])]),
    method: fold('Method options', [el('div', { className: 'fa2-fields' }, [
      select('methodChoices', 'Method choices', METHOD_CHOICES, METHOD_LABELS),
      select('feaRigidity', 'Rigidity check', FEA_RIGIDITY_CHOICES, FEA_RIGIDITY_LABELS),
      select('excludeRaisedFace', 'Leave the raised face out of ring thickness t', EXCLUDE_RAISED_FACE_CHOICES, RAISED_FACE_LABELS),
    ])]),
    dimensions: fold('Flange dimensions', [dimensionsSet]),
    external: fold('External load checks (NC-3658.3, Kellogg)', [el('div', { className: 'fa2-fields' }, [
      numberInput('Sy', 'Flange yield Sy (MPa)'),
      numberInput('ratingPressure', 'B16.5 rating (MPa)'),
      numberInput('ratingFactor', 'Rating factor'),
      select('loadCategory', 'Load category', LOAD_CATEGORY_CHOICES, LOAD_CATEGORY_LABELS),
    ])]),
    overrides: fold('Optional entries (blank uses the input set)', [el('fieldset', {}, [...OVERRIDE_KEYS.map(overrideInput)])]),
  };
  wraps.dimensions = { wrap: dimensionsSet, node: null, message: dimensionsMessage };
  const foldOf = (field) => {
    if (field === 'dimensions' || field.startsWith('dimension:')) return folds.dimensions;
    if (field.startsWith('override:')) return folds.overrides;
    if (['inputSet', 'gasketType', 'flangeMaterial', 'boltMaterial', 'designTemp', 'ambientTemp', 'threadSeries', 'materialTable', 'tableFlangeMaterial', 'tableBoltMaterial'].includes(field)) return folds.materials;
    if (['methodChoices', 'feaRigidity', 'excludeRaisedFace'].includes(field)) return folds.method;
    if (['Sy', 'ratingPressure', 'ratingFactor', 'loadCategory'].includes(field)) return folds.external;
    return null;
  };
  const formNode = el('div', { dataset: { role: 'flange-appendix2-form' } }, [
    el('div', { className: 'fa2-fields' }, [
      select('referenceId', 'Flange (pinned B16.5 weld neck, raised face)', flangeAppendix2FlangeChoices()),
      numberInput('P', 'Design pressure P (MPa)'),
      numberInput('bore', 'Bore B (mm)'),
      select('jointFea', 'Bolted joint FEA', JOINT_FEA_FORM_CHOICES, JOINT_FEA_LABELS),
      select('jointData', 'FEA gasket and bolt data', JOINT_DATA_FORM_CHOICES, JOINT_DATA_LABELS),
      select('gasketRow', 'Gasket type (ASME Table 2-5.1)', GASKET_TABLE_ROWS.map((r) => r.id),
        Object.fromEntries(GASKET_TABLE_ROWS.map((r) => [r.id, `${r.label.replace(/\s+/g, ' ')} (m ${r.m.toFixed(2)}, y ${r.yMpa} MPa)`]))),
      numberInput('Fa', 'Axial force Fa (N)'),
      numberInput('Me', 'External moment Me (N m)'),
      numberInput('Mt', 'Torsional moment Mt (N m)'),
    ]),
    folds.materials, folds.external, folds.method, folds.dimensions, folds.overrides,
  ]);

  // Input drawing: the flange half-section with every dimension editable on it.
  const undoButton = button('flange-undo', 'Undo', () => undoStep());
  const redoButton = button('flange-redo', 'Redo', () => redoStep());
  const resetButton = button('flange-dimensions-reset', 'Back to the B16.5 row', () => {
    if (Object.keys(form.dimensions).length) commitForm({ dimensions: {} });
  });
  const sketchSlot = el('div', { dataset: { role: 'flange-sketch-slot' }, className: 'vsketch__views' });
  const sketchFrame = el('div', { dataset: { role: 'flange-sketch-frame' }, className: 'vsketch__frame' }, [sketchSlot]);
  const sketchNote = el('p', { dataset: { role: 'flange-sketch-note' }, className: 'vsketch__caption' });
  const swatch = (tone, text) => el('span', { className: 'fa2-legend__item', title: FLANGE_SKETCH_TONES[tone] }, [
    el('span', { className: 'fa2-legend__swatch', dataset: { tone } }), el('span', { text }),
  ]);
  const sketchLegend = el('p', { dataset: { role: 'flange-sketch-legend' }, className: 'fa2-legend' }, [
    swatch('entered', 'Blue: entered by you'),
    swatch('row', 'Grey: B16.5 row value'),
    swatch('missing', 'Red: missing or not usable'),
    el('span', { className: 'fa2-legend__item', text: 'Hatched: flange section. Hover a value to see where it comes from.' }),
  ]);
  const sketchNode = el('figure', { dataset: { role: 'flange-sketch' }, className: 'vsketch' }, [
    el('div', { dataset: { role: 'flange-sketch-tools' }, className: 'vsketch__tools' }, [undoButton, redoButton, resetButton]),
    sketchFrame,
    sketchLegend,
    sketchNote,
  ]);
  const adapter = createFlangeSketchAdapter({ onCommit: (field, text) => commitFromSketch(field, text) });
  const sketchUi = mountSketch(sketchSlot, adapter, () => sketchModel(), { frame: sketchFrame, history, unitOf: (field) => (FLANGE_SKETCH_FIELDS[field]?.kind === 'count' ? '' : 'mm') });
  const unbindUndoKeys = typeof doc.addEventListener === 'function'
    ? bindUndoKeys(doc, section, { undo: () => undoStep(), redo: () => redoStep() })
    : () => {};

  const output = el('div', { dataset: { role: 'flange-appendix2-output' }, attrs: { 'aria-live': 'polite' } });
  const jointOutput = el('div', { dataset: { role: 'flange-joint-output' }, attrs: { 'aria-live': 'polite' } });
  const externalOutput = el('div', { dataset: { role: 'flange-external-output' }, attrs: { 'aria-live': 'polite' } });

  // Verdict beside the drawing: the hand calculation's pass or fail, the
  // governing check and its ratio, and where the joint FEA is.
  const verdictWord = el('strong', { className: 'fa2-verdict__word' });
  const verdictCaption = el('span', { className: 'fa2-verdict__caption' });
  const verdictGoverning = el('p', { className: 'fa2-verdict__line' });
  const verdictFea = el('p', { className: 'fa2-verdict__line', dataset: { part: 'fea' } });
  const verdictExternal = el('p', { className: 'fa2-verdict__line', dataset: { part: 'external', role: 'flange-verdict-external' } });
  const verdictBadge = el('p', { className: 'fa2-verdict__badge' });
  const verdictLimits = el('p', { className: 'fa2-verdict__limits', dataset: { role: 'flange-verdict-limits' } });
  const verdict = el('div', { dataset: { role: 'flange-verdict' }, className: 'fa2-verdict', attrs: { 'aria-live': 'polite' } }, [
    el('div', { className: 'fa2-verdict__head' }, [verdictWord, verdictCaption]),
    el('div', {}, [verdictGoverning, verdictFea, verdictExternal, verdictBadge, verdictLimits]),
  ]);

  // The record to print or keep. It waits for the inputs and the joint FEA, so it never holds a part result.
  const recordButtons = [
    button('flange-record-print', 'Print record', () => makeRecord(true)),
    button('flange-record-download', 'Download record', () => makeRecord(false)),
  ];
  const recordNote = el('span', { dataset: { role: 'flange-record-status' }, attrs: { role: 'status' } });
  const recordBar = el('div', { className: 'fa2-record', dataset: { role: 'flange-record' } }, [...recordButtons, recordNote]);

  const card = (title, children, props = {}) => el('section', { className: 'fa2-card', ...props }, [el('h4', { className: 'fa2-card__title', text: title }), ...children]);
  const scope = FLANGE_FEA_SCOPE;
  const list = (items) => el('ul', {}, items.map((text) => el('li', { text })));
  const scopeNode = el('details', { dataset: { role: 'flange-joint-scope' }, className: 'fa2-scope', open: true }, [
    el('summary', { text: 'What the joint FEA models, and what it checks' }),
    el('p', { className: 'fa2-scope__answer', text: `Does it check the full flange? ${scope.covers}` }),
    el('div', { className: 'fa2-scope__grid' }, [
      el('div', {}, [el('h5', { text: 'Modelled' }), list(scope.models)]),
      el('div', {}, [el('h5', { text: 'Checked' }), list(scope.checks)]),
      el('div', {}, [el('h5', { text: 'Not modelled' }), list(scope.notModelled)]),
    ]),
  ]);
  const mechanismNodes = FLANGE_MECHANISMS.map((m) => {
    const figure = el('div', { className: 'fa2-mech__svg' });
    figure.innerHTML = mechanismFigure(m.id);
    const row = (term, text, className = '') => [el('dt', { text: term }), el('dd', { text, className })];
    return el('article', { className: 'fa2-mech', dataset: { mechanism: m.id }, attrs: { id: `fa2-mech-${m.id}` } }, [
      el('h5', { text: m.title }),
      el('div', { className: 'fa2-mech__split' }, [
        el('figure', { className: 'fa2-mech__figure' }, [figure, el('figcaption', { text: mechanismCaption(m.id) })]),
        el('dl', {}, [
          ...row('What it checks', m.checks),
          ...row('How it fails', m.failure),
          ...row('Equation', m.equation, 'fa2-equation'),
          ...row('Code', m.clause),
          ...row('Ratio', m.ratio),
        ]),
      ]),
    ]);
  });
  const mechanisms = el('div', { dataset: { role: 'flange-mechanisms' }, className: 'fa2-mechs' }, mechanismNodes);

  section.append(
    el('div', { className: 'fa2-intro' }, [heading, intro, validationRecord]),
    el('div', { className: 'fa2-layout' }, [
      card('Inputs', [formNode], { dataset: { part: 'inputs' } }),
      el('div', { className: 'fa2-side' }, [verdict, recordBar, card('Flange drawing', [sketchNode])]),
    ]),
    card('Appendix 2 hand calculation', [output]),
    card('External load checks: rigidity, NC-3658.3 and Kellogg', [externalOutput], { dataset: { part: 'external' } }),
    card('Bolted joint FEA', [scopeNode, jointOutput]),
    card('What each check means', [mechanisms]),
  );
  hostElement.append(section);

  /** A results table. A cell may carry children (a ratio bar, a link) and a className. */
  function table(role, headers, rows) {
    const head = el('tr', {}, headers.map((text) => el('th', { text })));
    const body = rows.map((cells, index) => el('tr', { dataset: { row: String(cells.rowId ?? index), ...(cells.result ? { result: cells.result } : {}) } },
      cells.values.map((cell) => el('td', { text: cell.text, dataset: cell.dataset ?? {}, ...(cell.className ? { className: cell.className } : {}) }, cell.children ?? []))));
    return el('table', { dataset: { role }, className: 'fa2-table' }, [el('thead', {}, [head]), el('tbody', {}, body)]);
  }

  /** A ratio as a number and a bar: green below 0.9, amber to 1, red above. */
  function ratioCell(ratio) {
    const width = Number.isFinite(ratio) ? Math.max(0, Math.min(ratio, 1)) * 100 : 0;
    const level = !Number.isFinite(ratio) ? 'none' : ratio > 1 ? 'fail' : ratio >= 0.9 ? 'near' : 'pass';
    return {
      text: Number.isFinite(ratio) ? ratio.toFixed(2) : 'n/a',
      className: 'fa2-ratio',
      children: [el('span', { className: 'fa2-bar', dataset: { level } }, [el('span', { className: 'fa2-bar__fill', attrs: { style: `width: ${width.toFixed(1)}%` } })])],
    };
  }
  const mechanismLink = (id) => el('a', { className: 'fa2-how', text: 'how', attrs: { href: `#fa2-mech-${id}`, title: 'What this check means' } });

  /**
   * Numbered marks next to a value: one per limit it rests on, coloured by
   * kind, with the reason on hover and a link to the limit in the list above.
   */
  function marks(scope, numbered, ids) {
    return numbered.filter((c) => ids.includes(c.id)).map((c) => el('a', {
      className: 'fa2-mark', text: String(c.number), dataset: { kind: c.kind },
      title: `${CAVEAT_KINDS[c.kind].label}: ${c.title}. ${c.why}`,
      attrs: { href: `#fa2-limit-${scope}-${c.id}`, 'aria-label': `Limit ${c.number}, ${CAVEAT_KINDS[c.kind].label.toLowerCase()}: ${c.title}` },
    }));
  }

  /** The numbered list of limits above a results table, never folded. */
  function limitsBlock(role, scope, numbered, intro) {
    if (!numbered.length) {
      return el('p', { dataset: { role }, className: 'fa2-limits fa2-limits--none', text: 'No placeholders or simplifications behind these results.' });
    }
    const items = numbered.map((c) => el('li', { className: 'fa2-limit', dataset: { kind: c.kind }, attrs: { id: `fa2-limit-${scope}-${c.id}` } }, [
      el('span', { className: 'fa2-mark fa2-mark--static', text: String(c.number), dataset: { kind: c.kind } }),
      el('span', { className: 'fa2-limit__kind', dataset: { kind: c.kind }, text: CAVEAT_KINDS[c.kind].label }),
      el('strong', { text: ` ${c.title}. ` }),
      el('span', { text: c.why }),
      el('span', { className: 'fa2-limit__fix', text: ` To remove it: ${c.fix}` }),
    ]));
    return el('div', { dataset: { role }, className: 'fa2-limits' }, [
      el('h5', { className: 'fa2-limits__title', text: 'Limits of these results' }),
      el('p', { className: 'fa2-limits__intro', text: intro }),
      el('ol', { className: 'fa2-limits__list' }, items),
    ]);
  }

  function resultNodes(m) {
    const handLimits = numberCaveats(handCaveats(m));
    const handIds = handLimits.map((c) => c.id);
    const badge = m.usesPlaceholders
      ? 'PLACEHOLDER inputs in use: results are not for design.'
      : m.usesWorkbookInputs
        ? 'Inputs from owner workbook and entries: not checked against controlled ASME.'
        : m.usesTableInputs
          ? 'Allowables and E from the flange material table: not checked against the licensed ASME copy.'
          : 'All non-geometry inputs entered here.';
    const notices = el('ul', { dataset: { role: 'flange-appendix2-notices' }, className: 'fa2-notices' }, m.notices.map((text) => el('li', { text })));
    const provenance = table('flange-appendix2-inputs', ['Input', 'Value', 'Unit', 'Source'], m.provenance.map((row) => ({
      rowId: row.quantity,
      values: [
        { text: row.quantity },
        { text: formatValue(row.value) },
        { text: row.unit },
        { text: `${row.source === INPUT_SOURCES.PLACEHOLDER ? `${row.sourceLabel} (PLACEHOLDER)` : row.sourceLabel}${row.note ? `. ${row.note}` : ''}`, dataset: { source: row.source } },
      ],
    })));
    const summary = table('flange-appendix2-summary', ['Quantity', 'Value', 'Unit'], m.summary.map((row) => ({
      rowId: row.label,
      values: [{ text: row.label }, { text: formatValue(row.value) }, { text: row.unit }],
    })));
    const conditions = m.conditions.map((condition) => el('div', {
      dataset: { role: 'flange-appendix2-condition', condition: condition.id, result: condition.pass ? 'pass' : 'fail' }, className: 'fa2-condition',
    }, [
      el('h4', { text: `${condition.name}: ${condition.pass ? 'all checks pass' : 'a check fails'}${m.usesPlaceholders ? ' (PLACEHOLDER inputs)' : ''}` }),
      table(`flange-appendix2-checks-${condition.id}`, ['Check', 'Value', 'Allowed', 'Ratio', 'Result'], condition.rows.map((row) => ({
        rowId: row.id,
        result: row.state === 'FEA_NEEDED' ? 'pending' : row.pass ? 'pass' : 'fail',
        values: [
          { text: `${row.label} `, children: [mechanismLink(row.id)] },
          { text: formatValue(row.actual), dataset: { value: String(row.actual) }, children: marks('hand', handLimits, handIds) },
          { text: formatValue(row.allowed) },
          ratioCell(row.ratio),
          {
            text: row.state === 'FEA_NEEDED' ? 'Pass by hand, FEA not run' : row.pass ? 'Pass' : 'Fail',
            dataset: row.state ? { pass: String(row.pass), state: row.state } : { pass: String(row.pass) },
            className: 'fa2-result',
          },
        ],
      }))),
      el('p', { dataset: { role: 'flange-appendix2-rotation', value: String(condition.rotationDeg) }, text: `Ring rotation J x KR: ${formatValue(condition.rotationDeg)} deg` }),
      ...(condition.feaRotationDeg === null ? [] : [el('p', {
        dataset: { role: 'flange-appendix2-fea-rotation', value: String(condition.feaRotationDeg) },
        text: `FEA ring twist: ${formatValue(condition.feaRotationDeg)} deg`,
      })]),
    ]));
    return [
      el('p', { dataset: { role: 'flange-appendix2-badge', placeholders: String(m.usesPlaceholders) }, className: 'fa2-badge', text: badge }),
      limitsBlock('flange-appendix2-limits', 'hand', handLimits, 'A number next to a value means it rests on that limit. Hover the number for the reason.'),
      el('div', { className: 'fa2-conditions' }, conditions),
      el('details', { className: 'fa2-fold' }, [el('summary', { text: 'Method notes' }), notices]),
      el('details', { className: 'fa2-fold' }, [el('summary', { text: 'Bolt loads and gasket' }), summary]),
      el('details', { className: 'fa2-fold' }, [el('summary', { text: 'Where each input came from' }), provenance]),
    ];
  }

  /** The governing hand check: the row with the largest ratio. */
  function governing(m) {
    let best = null;
    for (const condition of m.conditions) {
      for (const row of condition.rows) {
        if (Number.isFinite(row.ratio) && (!best || row.ratio > best.row.ratio)) best = { row, condition };
      }
    }
    return best;
  }

  function renderVerdict() {
    if (!model.ok) {
      verdict.dataset.state = model.inputRequired ? 'REQUIRED' : 'ERROR';
      verdictWord.textContent = model.inputRequired ? 'Input required' : 'Check input';
      verdictCaption.textContent = lastGood ? `Results shown are for ${lastGood.referenceId} and out of date` : 'No results yet';
      verdictGoverning.textContent = model.error;
      verdictBadge.textContent = '';
    } else {
      const pass = model.conditions.every((c) => c.pass);
      const g = governing(model);
      verdict.dataset.state = pass ? 'PASS' : 'FAIL';
      verdictWord.textContent = pass ? 'Pass' : 'Fail';
      verdictCaption.textContent = `Appendix 2 hand calculation, ${model.referenceId}`;
      verdictGoverning.textContent = g ? `Governing: ${g.row.label.replace(/ \(larger of.*$/, '')}, ${g.condition.name.toLowerCase()}, ratio ${g.row.ratio.toFixed(2)}` : '';
      verdictBadge.textContent = model.usesPlaceholders ? 'PLACEHOLDER inputs: not for design' : model.usesWorkbookInputs ? 'Workbook inputs: not checked against controlled ASME' : model.usesTableInputs ? 'Material table inputs: not checked against the licensed ASME copy' : '';
    }
    verdictExternal.textContent = externalVerdictText();
    verdictFea.dataset.state = joint.status;
    verdictFea.textContent = jointVerdictText();
    const shown = model.ok ? model : null;
    const line = shown ? approximateLine(handCaveats(shown), joint.status === 'DONE' ? jointCaveats(joint.result, shown) : []) : null;
    verdictLimits.textContent = line ? `${line}${LIMITS_ON_PAGE}` : '';
    verdictLimits.hidden = !line;
    verdict.dataset.approximate = String(Boolean(line));
    renderRecordBar();
  }

  const recordReady = () => model.ok && ['DONE', 'OFF', 'ERROR'].includes(joint.status);

  function renderRecordBar() {
    const ready = recordReady();
    for (const node of recordButtons) node.disabled = !ready;
    const blank = model.ok ? model.required.map((entry) => entry.label) : [];
    recordNote.textContent = !model.ok
      ? model.inputRequired ? 'The record waits for the inputs marked INPUT_REQUIRED.' : 'The record waits for a usable input.'
      : !ready ? 'The record waits for the joint FEA.'
        : blank.length ? `The record will mark the ${blank.join(' and ')} INPUT_REQUIRED.` : '';
  }

  /** The record of what the page shows now. Its verdict, bolt check and labels are the page's own. */
  function recordHtml() {
    if (!recordReady()) throw new Error('The record waits for the inputs and the joint FEA.');
    const chosen = (field, labels) => [textOf(field, field)[0], labels[form[field]] ?? String(form[field])];
    return flangeRecordHtml({
      model,
      joint,
      boltRows: joint.status === 'DONE' ? jointBoltRows() : [],
      verdict: {
        pass: model.conditions.every((c) => c.pass),
        lines: [verdictCaption, verdictGoverning, verdictFea, verdictExternal, verdictBadge].map((node) => node.textContent)
          .concat(verdictLimits.textContent.replace(LIMITS_ON_PAGE, '')),
      },
      options: [
        chosen('inputSet', SET_LABELS), chosen('threadSeries', THREAD_LABELS), chosen('methodChoices', METHOD_LABELS), chosen('feaRigidity', FEA_RIGIDITY_LABELS),
        chosen('excludeRaisedFace', RAISED_FACE_LABELS), chosen('loadCategory', LOAD_CATEGORY_LABELS), chosen('jointFea', JOINT_FEA_LABELS), chosen('jointData', JOINT_DATA_LABELS),
      ],
      stateText: EXTERNAL_STATE_TEXT,
    });
  }

  function makeRecord(print) {
    const opened = openFlangeRecord(doc, { html: recordHtml(), print, fileName: flangeRecordFileName(model.referenceId) });
    if (!opened) recordNote.textContent = 'The browser blocked the print window. Allow pop-ups for this page, or download the record.';
  }

  function jointVerdictText() {
    switch (joint.status) {
      case 'OFF': return 'Joint FEA: off.';
      case 'NO_INPUT': return model?.inputRequired ? 'Joint FEA: waits for the inputs marked INPUT_REQUIRED.' : 'Joint FEA: waits for a usable input.';
      case 'RUNNING': return 'Joint FEA: running in the background...';
      case 'ERROR': return 'Joint FEA: could not run (see below).';
      case 'DONE': {
        const bolt = jointBoltRows();
        const worst = bolt.reduce((a, b) => (b.ratio > a.ratio ? b : a), bolt[0]);
        const o = joint.result.OPERATING;
        return `Joint FEA: bolt stress ${worst.pass ? 'passes' : 'fails'} (ratio ${Number.isFinite(worst.ratio) ? worst.ratio.toFixed(2) : 'n/a'}, ${worst.name.toLowerCase()}); gasket open ${(o.openFraction * 100).toFixed(0)}% in operation.`;
      }
      default: return 'Joint FEA: not run yet.';
    }
  }

  /**
   * Mark the box the input error is about and the required boxes left blank,
   * and say under each box where its value comes from.
   */
  function markFields() {
    const bad = model.ok || model.inputRequired ? null : model.errorField;
    for (const [field, { wrap, node, message, source }] of Object.entries(wraps)) {
      const on = field === bad;
      const needed = model.required?.find((entry) => entry.field === field) ?? null;
      const note = needed ? { state: 'REQUIRED', text: `INPUT_REQUIRED: ${needed.reason ?? `${needed.blocks} ${needed.blocks.includes(' and ') ? 'wait' : 'waits'} for this`}`, detail: '' } : model.fieldNotes?.[field] ?? null;
      if (source) {
        wrap.dataset.source = note?.state ?? 'NONE';
        source.hidden = !note || on;
        source.textContent = note?.text ?? '';
        source.title = note?.detail ?? '';
        if (node) node.setAttribute('aria-required', String(Boolean(needed)));
      }
      wrap.dataset.invalid = String(on);
      if (node) node.setAttribute('aria-invalid', String(on));
      message.hidden = !on;
      message.textContent = on ? model.error : '';
    }
    // Open the section of a wrong entry, and of a box that has just become required, so it is seen.
    const now = (model.required ?? []).map((entry) => entry.field);
    for (const field of [...(bad ? [bad] : []), ...now.filter((entry) => !requiredShown.includes(entry))]) {
      const fold = foldOf(field);
      if (fold) fold.open = true;
    }
    if (model.ok || model.inputRequired) requiredShown = now;
  }

  function render() {
    renderMaterialTable();
    markFields();
    if (!model.ok) {
      const error = el('p', {
        dataset: { role: 'flange-appendix2-error', kind: model.inputRequired ? 'INPUT_REQUIRED' : 'ERROR' },
        attrs: { role: model.inputRequired ? 'status' : 'alert' },
        className: model.inputRequired ? 'fa2-alert fa2-alert--required' : 'fa2-alert',
        text: model.inputRequired ? `INPUT_REQUIRED. ${model.error}` : model.error,
      });
      if (!lastGood) {
        output.replaceChildren(error);
      } else {
        output.replaceChildren(error, el('div', { className: 'fa2-stale', dataset: { stale: 'true' } }, [
          el('p', { className: 'fa2-stale__note', text: `Out of date: the results below are for ${lastGood.referenceId}, the last input that worked.` }),
          ...resultNodes(lastGood),
        ]));
      }
      renderExternal();
      renderVerdict();
      return;
    }
    output.replaceChildren(...resultNodes(model));
    renderExternal();
    renderVerdict();
  }

  // Bolted joint FEA: one run at a time in the background, newest inputs win.
  const runner = jointRunner ?? createFlangeJointRunner();
  const ownsRunner = jointRunner === null;
  let joint = { status: 'IDLE', input: null, result: null, error: null, serial: 0 };
  let settleWaiters = [];
  const settle = () => {
    const waiters = settleWaiters;
    settleWaiters = [];
    for (const resolve of waiters) resolve(joint);
  };

  function startJoint() {
    const input = model.ok ? jointRunInputFromPanelModel(model) : null;
    const serial = joint.serial + 1;
    if (!input) {
      joint = { status: model.ok ? 'OFF' : 'NO_INPUT', input: null, result: null, error: null, serial };
      renderJoint();
      settle();
      return;
    }
    joint = { status: 'RUNNING', input, result: joint.result, error: null, serial };
    renderJoint();
    runner.run(input).then((reply) => {
      if (destroyed || reply.superseded || joint.serial !== serial) return;
      joint = reply.ok
        ? { status: 'DONE', input, result: reply.result, error: null, serial }
        : { status: 'ERROR', input, result: null, error: reply.error, serial };
      renderJoint();
      settle();
    });
  }

  /**
   * The joint FEA bolt stress at bolt-up and in operation against the bolt
   * allowables the hand bolt check uses (Sa for gasket seating, the operating
   * Sb with any workbook multiplier). Display only: it changes no hand result.
   */
  function jointBoltRows() {
    const r = joint.result;
    const allowed = (id) => model?.ok ? model.conditions.find((c) => c.id === id)?.rows.find((row) => row.id === 'boltStress')?.allowed ?? null : null;
    return [
      ['BOLT_UP', 'Bolt-up', r.BOLT_UP.boltStress, allowed('seating'), 'Sa, as the gasket seating bolt check'],
      ['OPERATING', 'Operating', r.OPERATING.boltStress, allowed('operating'), 'Sb, as the operating bolt check'],
    ].map(([id, name, actual, limit, basis]) => {
      const ratio = Number.isFinite(limit) && limit > 0 ? actual / limit : Number.NaN;
      return { id, name, actual, allowed: limit, basis, ratio, pass: Number.isFinite(ratio) && ratio <= 1 };
    });
  }

  function renderJoint() {
    renderJointNodes();
    renderExternal();
    renderVerdict();
  }

  function renderJointNodes() {
    const heading2 = el('h4', { text: 'Bolted joint FEA: preloaded bolts, nonlinear gasket with face separation, external loads in the model' });
    if (joint.status === 'OFF') {
      jointOutput.replaceChildren(heading2, el('p', { dataset: { role: 'flange-joint-status', status: 'OFF' }, text: 'The bolted joint FEA is off.' }));
      return;
    }
    if (joint.status === 'NO_INPUT') {
      jointOutput.replaceChildren(heading2, el('p', { dataset: { role: 'flange-joint-status', status: 'NO_INPUT' }, text: `${model.inputRequired ? 'Enter the inputs marked INPUT_REQUIRED' : 'Fix the input above'} to run the bolted joint FEA.` }));
      return;
    }
    if (joint.status === 'ERROR') {
      jointOutput.replaceChildren(heading2, el('p', { dataset: { role: 'flange-joint-status', status: 'ERROR' }, attrs: { role: 'alert' }, text: `The bolted joint FEA could not run: ${joint.error}` }));
      return;
    }
    if (joint.status === 'RUNNING') {
      const running = el('p', { dataset: { role: 'flange-joint-status', status: 'RUNNING' }, text: `Running the bolted joint FEA for ${joint.input.referenceId} at P ${joint.input.pressure} MPa${joint.input.externalLoads ? ' with Fa and Me' : ''}...` });
      jointOutput.replaceChildren(heading2, running);
      return;
    }
    if (joint.status !== 'DONE') {
      jointOutput.replaceChildren(heading2);
      return;
    }
    const r = joint.result;
    const b = r.BOLT_UP; const o = r.OPERATING;
    const change = (o.boltForce - b.boltForce) / b.boltForce;
    const jointLimits = numberCaveats(jointCaveats(r, model));
    const jointMarks = (quantity, step) => marks('joint', jointLimits, jointCaveatIds(quantity, step));
    const rows = [
      ['Total bolt load', b.boltForce, o.boltForce, 'N', 'boltForce'],
      ['Bolt stress (root area)', b.boltStress, o.boltStress, 'MPa', 'boltStress'],
      ['Gasket reaction', b.gasketReaction, o.gasketReaction, 'N', 'gasket'],
      ['Gasket stress, lowest across the face', b.minGasketStress, o.minGasketStress, 'MPa', 'gasket'],
      ['Gasket stress, highest across the face', b.maxGasketStress, o.maxGasketStress, 'MPa', 'gasket'],
      ['Gasket face open (share of area)', b.openFraction, o.openFraction, '', 'gasket'],
      ['Ring twist', b.ringTwistDeg, o.ringTwistDeg, 'deg', 'twist'],
      ['J from the joint FEA (twist / 0.3 deg x KR)', b.J, o.J, '', 'twist'],
      ['J from the hand calculation, for comparison', r.handSeatingJ, r.handOperatingJ, '', 'handJ'],
      ['Highest von Mises stress (element average)', b.maxVonMises, o.maxVonMises, 'MPa', 'vonMises'],
    ];
    const boltRows = jointBoltRows();
    const boltCheck = table('flange-joint-bolt-check', ['Step', 'FEA bolt stress, MPa', 'Allowed, MPa', 'Ratio', 'Result'], boltRows.map((row) => ({
      rowId: row.id,
      result: row.pass ? 'pass' : 'fail',
      values: [
        { text: `${row.name} (${row.basis}) `, children: [mechanismLink('feaBolt')] },
        { text: formatValue(row.actual), dataset: { value: String(row.actual) }, children: jointMarks('boltStress', row.id) },
        { text: row.allowed === null ? 'not available' : formatValue(row.allowed) },
        ratioCell(row.ratio),
        { text: row.pass ? 'Pass' : 'Fail', dataset: { pass: String(row.pass) }, className: 'fa2-result' },
      ],
    })));
    const summary = table('flange-joint-summary', ['Quantity', 'Bolt-up', 'Operating', 'Unit'], rows.map(([label, bv, ov, unit, quantity]) => ({
      rowId: label,
      values: [
        { text: label },
        { text: formatValue(bv), dataset: { value: String(bv) }, children: jointMarks(quantity, 'BOLT_UP') },
        { text: formatValue(ov), dataset: { value: String(ov) }, children: jointMarks(quantity, 'OPERATING') },
        { text: unit },
      ],
    })));
    const notes = el('ul', { dataset: { role: 'flange-joint-notices' } }, [
      `Bolt load at bolt-up is the Appendix 2 design bolt load W (${formatValue(r.preload)} N); operating changes it by ${(change * 100).toFixed(2)}%.`,
      r.equivalentAxialForce
        ? `External loads in the FEA: Fa + 4|Me|/G = ${formatValue(r.equivalentAxialForce)} N at the pipe end, ramped with pressure. The axisymmetric model applies the tension-side value all round, which is conservative for the gasket.`
        : 'No external force or moment entered.',
      r.jointData === 'SOURCED'
        ? `Gasket curve: ${r.gasketCurveNote} Bolt effective length ${formatValue(r.bolt.effectiveLength)} mm from the joint stack.`
        : `Gasket curve and bolt length are PLACEHOLDERS (${r.gasketCurveNote}); bolt effective length ${formatValue(r.bolt.effectiveLength)} mm, against ${formatValue(r.bolt.stackEffectiveLength)} mm from the joint stack.`,
      'Bolt-up raises the bolt load to the preload, so the bolt-up bolt load and stress do not depend on the gasket curve or the bolt length.',
      'The joint J is shown beside the checks above; it does not change their pass or fail.',
      `Mesh ${r.mesh.elements.length} Q8 elements; solved in ${(r.elapsedMs / 1000).toFixed(1)} s.`,
    ].map((text) => el('li', { text })));
    const plots = el('div', { dataset: { role: 'flange-joint-plots' } }, [meshPlot(doc, r), stressPlot(doc, r), gasketPlot(doc, r), boltPlot(doc, r)]);
    jointOutput.replaceChildren(
      heading2,
      el('p', { dataset: { role: 'flange-joint-status', status: 'DONE' }, text: `${r.referenceId}, P ${r.pressure} MPa${r.equivalentAxialForce ? `, Fa ${formatValue(r.externalLoads.axialForce)} N, Me ${formatValue(r.externalLoads.momentNm)} N m` : ''}; ${r.jointData === 'SOURCED' ? 'sourced' : 'placeholder'} gasket curve and bolt length.` }),
      limitsBlock('flange-joint-limits', 'joint', jointLimits, 'A number next to a value means it rests on that limit; bolt-up bolt values rest on fewer. Hover the number for the reason.'),
      el('h5', { className: 'fa2-subhead', text: 'Bolt check from the joint FEA (new; the hand checks above are unchanged)' }),
      boltCheck,
      el('h5', { className: 'fa2-subhead', text: 'Joint FEA results' }),
      summary,
      el('details', { className: 'fa2-fold' }, [el('summary', { text: 'Joint FEA notes' }), notes]),
      plots,
    );
  }

  /**
   * The external load checks: rigidity J with the external moment, NC-3658.3
   * and Kellogg, each with the FEA result beside it that bears on it (the FEA
   * ring twist J, the joint FEA bolt stress, the joint FEA gasket at the same
   * equivalent load). Display only: the FEA column changes no hand result.
   */
  function renderExternal() {
    const heading3 = el('h4', { text: 'Hand checks for external force and moment, with the FEA beside each' });
    const m = model?.ok ? model : null;
    if (!m) {
      externalOutput.replaceChildren(heading3, el('p', { dataset: { role: 'flange-external-status', status: 'NO_INPUT' }, text: `${model?.inputRequired ? 'Enter the inputs marked INPUT_REQUIRED' : 'Fix the input above'} to run the external load checks.` }));
      return;
    }
    const x = m.external;
    const limits = numberCaveats(externalCaveats(m));
    const done = joint.status === 'DONE' ? joint.result : null;
    const jointText = (rowId) => {
      if (rowId === 'ncPressure') return 'No FEA counterpart: a rating check.';
      if (rowId === 'J' && m.rigidity.operating.feaJ !== null && !done) return `FEA ring twist J ${m.rigidity.operating.feaJ.toFixed(3)} (in the governing J).`;
      if (!done) {
        return joint.status === 'RUNNING' ? 'Joint FEA running...' : joint.status === 'OFF' ? 'Joint FEA is off.' : joint.status === 'ERROR' ? 'Joint FEA could not run.' : 'Joint FEA not run yet.';
      }
      const o = done.OPERATING;
      if (rowId === 'J') {
        return `Joint FEA J ${formatValue(o.J)} with ${done.equivalentAxialForce ? 'Fa + 4|Me|/G' : 'P only'}${m.rigidity.operating.feaJ !== null ? `; FEA ring twist J ${m.rigidity.operating.feaJ.toFixed(3)} is in the governing J` : ''}.`;
      }
      if (rowId === 'ncMoment') {
        const bolt = jointBoltRows().find((row) => row.id === 'OPERATING');
        return `Joint FEA operating bolt stress ${formatValue(bolt.actual)} MPa, ratio ${Number.isFinite(bolt.ratio) ? bolt.ratio.toFixed(2) : 'n/a'} to Sb (NC-3658.3 limits the moment so the bolts hold).`;
      }
      const load = done.equivalentAxialForce
        ? `Fa + 4|Me|/G = ${formatValue(done.equivalentAxialForce)} N${m.input.design.Fa < 0 ? ' (the FEA keeps the sign of Fa; Kellogg takes |F|)' : ''}`
        : 'P only';
      return `Joint FEA at ${load}: gasket face open ${(o.openFraction * 100).toFixed(0)}%, lowest gasket stress ${formatValue(o.minGasketStress)} MPa.`;
    };
    const rows = table('flange-external-checks', ['Check', 'Value', 'Allowed', 'Ratio', 'Result', 'FEA beside'], x.rows.map((row) => ({
      rowId: row.id,
      result: row.state === 'PASS' ? 'pass' : row.state === 'FAIL' ? 'fail' : 'pending',
      values: [
        { text: `${row.label} `, children: [mechanismLink(row.id === 'ncPressure' ? 'ncMoment' : row.id)] },
        { text: `${formatValue(row.actual)}${row.unit ? ` ${row.unit}` : ''}`, dataset: { value: String(row.actual) }, children: marks('external', limits, externalCaveatIds(row.id)) },
        { text: row.allowed === null ? (row.state === 'NEEDS_INPUT' ? `needs the ${row.needs}` : 'not used') : `${formatValue(row.allowed)}${row.unit ? ` ${row.unit}` : ''}` },
        ratioCell(row.ratio ?? Number.NaN),
        { text: EXTERNAL_STATE_TEXT[row.state], dataset: { state: row.state, pass: String(row.state === 'PASS') }, className: 'fa2-result' },
        { text: jointText(row.id), dataset: { role: 'flange-external-fea' } },
      ],
    })));
    const details = el('ul', { dataset: { role: 'flange-external-notes' } }, x.rows.filter((row) => row.detail).map((row) => el('li', { text: `${row.label}: ${row.detail}` })));
    externalOutput.replaceChildren(
      heading3,
      el('p', { text: 'NC-3658.3 limits the bending (or torsional) moment on a B16.5 joint from the bolt area and the flange yield; the Kellogg method adds the moment and force as an equivalent pressure and compares it with the B16.5 rating. J repeats the operating rigidity row above, where Moe carries the external moment.' }),
      limitsBlock('flange-external-limits', 'external', limits, 'A number next to a value means it rests on that limit. Hover the number for the reason.'),
      rows,
      el('details', { className: 'fa2-fold' }, [el('summary', { text: 'How each value was formed' }), details]),
      el('details', { className: 'fa2-fold' }, [el('summary', { text: 'Where these inputs came from' }), table('flange-external-inputs', ['Input', 'Value', 'Unit', 'Source'], x.provenance.map((row) => ({
        rowId: row.quantity,
        values: [
          { text: row.quantity },
          { text: formatValue(row.value) },
          { text: row.unit },
          { text: `${row.source === INPUT_SOURCES.PLACEHOLDER ? `${row.sourceLabel} (PLACEHOLDER)` : row.sourceLabel}${row.note ? `. ${row.note}` : ''}`, dataset: { source: row.source } },
        ],
      })))]),
    );
  }

  /** One line for the verdict on the external load checks. */
  function externalVerdictText() {
    if (!model?.ok) return '';
    const parts = model.external.rows.filter((row) => row.id !== 'J').map((row) => {
      const name = row.id === 'ncMoment' ? 'NC-3658.3 moment' : row.id === 'ncPressure' ? 'NC-3658.3 pressure' : 'Kellogg';
      if (row.state === 'PASS' || row.state === 'FAIL') return `${name} ${row.state === 'PASS' ? 'passes' : 'fails'} (${row.ratio.toFixed(2)})`;
      return `${name} ${row.state === 'NEEDS_INPUT' ? `needs the ${row.needs}` : 'does not apply'}`;
    });
    return `External loads: ${parts.join('; ')}.`;
  }

  function sketchModel() {
    // While an entry is wrong, draw the flange as chosen when it could be built
    // (for example a new flange still waiting for its pressure), else the last one that worked.
    const good = model?.ok ? model : model?.profile ? model : lastGood;
    if (!good) return { profile: null, form };
    return {
      profile: good.profile,
      editedKeys: good.profile.editedDimensions.map((e) => e.key),
      boreEdited: !(good.form.bore === '' || good.form.bore === null || good.form.bore === undefined),
      // Red on the drawing only when it shows the flange the error is about.
      invalidField: model && !model.ok && !model.inputRequired && model.profile ? model.errorField : null,
      form,
    };
  }

  function renderSketch() {
    const sm = sketchModel();
    const scene = flangeSketchScene(sm);
    sketchUi.draw(scene ? renderScene(scene, { interactive: true }) : '');
    const showing = sm.profile ? sm.profile.referenceId : null;
    const drawingNow = !model.ok && model.profile
      ? `The drawing shows ${showing} as chosen. `
      : showing ? 'The drawing shows the last flange that worked. ' : '';
    sketchNote.textContent = !model.ok && !model.inputRequired
      ? `This entry could not be used: ${model.error} ${drawingNow}Undo (Ctrl+Z) goes back a step.`
      : 'Double-click a dimension, or select it and press Enter, to change it. Tab moves to the next one, Esc cancels. Ctrl+Z undoes, Ctrl+Y redoes.';
    sketchNote.dataset.state = model.ok || model.inputRequired ? 'OK' : 'ERROR';
    undoButton.disabled = !history.canUndo;
    redoButton.disabled = !history.canRedo;
    resetButton.disabled = !Object.keys(form.dimensions ?? {}).length;
  }

  function update(patch, { record = true } = {}) {
    // Dimension edits are changes to one row: picking another flange starts from its row.
    const nextPatch = patch.referenceId !== undefined && patch.referenceId !== form.referenceId && patch.dimensions === undefined
      ? { ...patch, dimensions: {} }
      : patch;
    form = { ...form, ...nextPatch };
    model = createFlangeAppendix2PanelModel(form);
    if (model.ok) lastGood = model;
    if (record) history.record(JSON.stringify(form));
    render();
    renderSketch();
    startJoint();
    return model;
  }

  /** A change made away from the form boxes (the drawing, undo, the reset button): the boxes follow it. */
  function commitForm(patch, options) {
    const next = update(patch, options);
    syncFields();
    return next;
  }

  function commitFromSketch(field, text) {
    const before = JSON.stringify(form);
    const patch = field === 'bore' ? { bore: text } : { dimensions: withDimension(form.dimensions, field, text, model?.rowDimensions ?? lastGood?.rowDimensions) };
    if (JSON.stringify({ ...form, ...patch }) === before) return false;
    commitForm(patch);
    return true;
  }

  function restore(snapshot) {
    if (snapshot === null) return;
    const restored = JSON.parse(snapshot);
    form = { ...restored, overrides: { ...(restored.overrides ?? {}) }, dimensions: { ...(restored.dimensions ?? {}) } };
    commitForm({}, { record: false });
  }
  function undoStep() { sketchUi.close(); restore(history.undo()); }
  function redoStep() { sketchUi.close(); restore(history.redo()); }

  function syncFields() {
    for (const [field, node] of Object.entries(fields)) {
      if (field.startsWith('override:')) {
        const key = field.slice('override:'.length);
        node.value = form.overrides[key] === undefined ? '' : String(form.overrides[key]);
      } else if (field.startsWith('dimension:')) {
        const key = field.slice('dimension:'.length);
        node.value = form.dimensions[key] === undefined ? '' : String(form.dimensions[key]);
      } else node.value = form[field] === undefined || form[field] === null ? '' : String(form[field]);
    }
  }

  let destroyed = false;
  update({});

  return Object.freeze({
    getModel: () => model,
    getJointState: () => joint,
    whenJointSettled: () => (joint.status === 'RUNNING' ? new Promise((resolve) => { settleWaiters.push(resolve); }) : Promise.resolve(joint)),
    setForm: (patch) => commitForm(patch),
    getForm: () => form,
    recordHtml: () => recordHtml(),
    undo: () => undoStep(),
    redo: () => redoStep(),
    canUndo: () => history.canUndo,
    canRedo: () => history.canRedo,
    sketchScene: () => flangeSketchScene(sketchModel()),
    sketchAdapter: adapter,
    sketchView: FLANGE_SKETCH_VIEW,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      for (const off of listeners) off();
      unbindUndoKeys();
      sketchUi.destroy();
      if (ownsRunner) runner.destroy();
      settle();
      section.remove?.();
    },
  });
}

/** Accessory panel descriptor for mountLafeaWorkbench({ accessoryPanels }). */
export function createFlangeAppendix2AccessoryPanelDescriptor(options = {}) {
  const panelOptions = Object.freeze({ ...options });
  return Object.freeze({
    schema: LAFEA_WORKBENCH_ACCESSORY_PANEL_SCHEMA,
    panelId: FLANGE_APPENDIX2_PANEL_ID,
    label: FLANGE_APPENDIX2_PANEL_LABEL,
    order: FLANGE_APPENDIX2_PANEL_ORDER,
    mount({ hostElement }) {
      const panel = mountFlangeAppendix2Panel(hostElement, panelOptions);
      return Object.freeze({ destroy: () => panel.destroy() });
    },
  });
}

export const FLANGE_APPENDIX2_ACCESSORY_PANEL_DESCRIPTOR = createFlangeAppendix2AccessoryPanelDescriptor();

/**
 * form.dimensions with one entry changed: blank, or the row's own value,
 * removes the entry so the dimension follows the row again.
 */
function withDimension(dimensions, key, text, rowDimensions = null) {
  const next = { ...(dimensions ?? {}) };
  const value = String(text ?? '').trim();
  if (value === '' || (rowDimensions && Number(value) === rowDimensions[key])) delete next[key];
  else next[key] = value;
  return next;
}

function formatValue(value) {
  if (typeof value !== 'number') return String(value);
  if (value === 0) return '0';
  const abs = Math.abs(value);
  if (abs >= 1e5) return value.toExponential(4);
  if (abs >= 100) return value.toFixed(1);
  if (abs >= 1) return value.toFixed(2);
  return value.toFixed(4);
}
