/**
 * LAFEA workbench accessory panel: flange Appendix 2 hand calculation, an
 * empirical method that sits beside the axisymmetric flange FEA.
 *
 * UI composition only, through the public accessory-panel descriptor
 * (lafea-workbench-accessory-panel/v1). It reads no workbench state, imports
 * no document, and changes no solver, template, registry or release state.
 * Every input shows where it came from, and placeholder inputs stay marked as
 * placeholders in the results.
 */

import { LAFEA_WORKBENCH_ACCESSORY_PANEL_SCHEMA } from '../lafea-workbench-accessory-panels.js';
import {
  EXCLUDE_RAISED_FACE_CHOICES,
  FEA_RIGIDITY_CHOICES,
  INPUT_SETS,
  INPUT_SOURCES,
  METHOD_CHOICES,
  OVERRIDE_KEYS,
  createFlangeAppendix2PanelModel,
  defaultFlangeAppendix2Form,
  flangeAppendix2FlangeChoices,
} from './flange-appendix2-panel-model.js';
import { WORKBOOK_BOLT_MATERIALS, WORKBOOK_FLANGE_MATERIALS, WORKBOOK_GASKET_FACTORS } from '../../core/flange-axisymmetric/index.js';

export const FLANGE_APPENDIX2_PANEL_ID = 'FLANGE_APPENDIX2_HAND_CALC';
export const FLANGE_APPENDIX2_PANEL_LABEL = 'Flange Appendix 2 hand calculation';
export const FLANGE_APPENDIX2_PANEL_ORDER = 40;

const SET_LABELS = Object.freeze({
  PLACEHOLDER: 'Placeholders (adapter defaults)',
  WORKBOOK_SOURCED: 'Bolt root area and gasket factors from owner workbook',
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

/**
 * Mount the panel into a host element. Returns a small controller; the
 * accessory descriptor below wraps it to the { destroy } contract.
 */
export function mountFlangeAppendix2Panel(hostElement, { initialForm = {} } = {}) {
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

  let form = { ...defaultFlangeAppendix2Form(), ...initialForm, overrides: { ...(initialForm.overrides ?? {}) } };
  let model = null;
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

  const fields = {};
  const select = (field, label, choices, labels = {}) => {
    const node = el('select', { dataset: { field } });
    node.append(...choices.map((choice) => el('option', { value: choice, text: labels[choice] ?? choice })));
    node.value = String(form[field]);
    fields[field] = node;
    listen(node, 'change', () => update({ [field]: node.value }));
    return el('label', {}, [el('span', { text: label }), node]);
  };
  const numberInput = (field, label) => {
    const node = el('input', { type: 'text', dataset: { field }, attrs: { inputmode: 'decimal' } });
    node.value = form[field] === undefined || form[field] === null ? '' : String(form[field]);
    fields[field] = node;
    listen(node, 'change', () => update({ [field]: node.value }));
    return el('label', {}, [el('span', { text: label }), node]);
  };
  const overrideInput = (key) => {
    const node = el('input', { type: 'text', dataset: { field: `override:${key}` }, attrs: { inputmode: 'decimal', placeholder: 'adapter value' } });
    node.value = form.overrides[key] === undefined ? '' : String(form.overrides[key]);
    fields[`override:${key}`] = node;
    listen(node, 'change', () => {
      const overrides = { ...form.overrides };
      if (node.value === '') delete overrides[key];
      else overrides[key] = node.value;
      update({ overrides });
    });
    return el('label', {}, [el('span', { text: OVERRIDE_LABELS[key] }), node]);
  };

  const formNode = el('div', { dataset: { role: 'flange-appendix2-form' } }, [
    select('referenceId', 'Flange (pinned B16.5 weld neck, raised face)', flangeAppendix2FlangeChoices()),
    numberInput('bore', 'Bore B (mm); blank uses the source column'),
    numberInput('P', 'Design pressure P (MPa); blank uses the placeholder where one exists'),
    numberInput('Fa', 'Axial force Fa (N)'),
    numberInput('Me', 'External moment Me (N m)'),
    select('inputSet', 'Input set', INPUT_SETS, SET_LABELS),
    select('threadSeries', 'Bolt thread series (root area)', ['TEMA', 'UNC'], THREAD_LABELS),
    select('gasketType', 'Workbook gasket type', Object.keys(WORKBOOK_GASKET_FACTORS),
      Object.fromEntries(Object.entries(WORKBOOK_GASKET_FACTORS).map(([key, value]) => [key, value.label]))),
    select('flangeMaterial', 'Workbook flange material (allowables and E)', WORKBOOK_FLANGE_MATERIALS),
    select('boltMaterial', 'Workbook bolting material (allowables)', WORKBOOK_BOLT_MATERIALS),
    numberInput('designTemp', 'Design temperature (deg C) for the workbook tables; blank keeps placeholders'),
    numberInput('ambientTemp', 'Ambient temperature (deg C) for the workbook tables'),
    select('methodChoices', 'Method choices', METHOD_CHOICES, METHOD_LABELS),
    select('feaRigidity', 'Rigidity check', FEA_RIGIDITY_CHOICES, FEA_RIGIDITY_LABELS),
    select('excludeRaisedFace', 'Leave the raised face out of ring thickness t', EXCLUDE_RAISED_FACE_CHOICES, RAISED_FACE_LABELS),
    el('fieldset', {}, [el('legend', { text: 'Optional entries (leave blank to use the input set)' }), ...OVERRIDE_KEYS.map(overrideInput)]),
  ]);

  const output = el('div', { dataset: { role: 'flange-appendix2-output' }, attrs: { 'aria-live': 'polite' } });
  section.append(heading, intro, formNode, output);
  hostElement.append(section);

  function table(role, headers, rows) {
    const head = el('tr', {}, headers.map((text) => el('th', { text })));
    const body = rows.map((cells, index) => el('tr', { dataset: { row: String(cells.rowId ?? index) } },
      cells.values.map((cell) => el('td', { text: cell.text, dataset: cell.dataset ?? {} }))));
    return el('table', { dataset: { role } }, [el('thead', {}, [head]), el('tbody', {}, body)]);
  }

  function render() {
    if (!model.ok) {
      output.replaceChildren(el('p', { dataset: { role: 'flange-appendix2-error' }, attrs: { role: 'alert' }, text: model.error }));
      return;
    }
    const badge = model.usesPlaceholders
      ? 'PLACEHOLDER inputs in use: results are not for design.'
      : model.usesWorkbookInputs
        ? 'Inputs from owner workbook and entries: not checked against controlled ASME.'
        : 'All non-geometry inputs entered here.';
    const notices = el('ul', { dataset: { role: 'flange-appendix2-notices' } }, model.notices.map((text) => el('li', { text })));
    const provenance = table('flange-appendix2-inputs', ['Input', 'Value', 'Unit', 'Source'], model.provenance.map((row) => ({
      rowId: row.quantity,
      values: [
        { text: row.quantity },
        { text: formatValue(row.value) },
        { text: row.unit },
        { text: row.source === INPUT_SOURCES.PLACEHOLDER ? `${row.sourceLabel} (PLACEHOLDER)` : row.sourceLabel, dataset: { source: row.source } },
      ],
    })));
    const summary = table('flange-appendix2-summary', ['Quantity', 'Value', 'Unit'], model.summary.map((row) => ({
      rowId: row.label,
      values: [{ text: row.label }, { text: formatValue(row.value) }, { text: row.unit }],
    })));
    const conditions = model.conditions.map((condition) => el('div', { dataset: { role: 'flange-appendix2-condition', condition: condition.id } }, [
      el('h4', { text: `${condition.name}: ${condition.pass ? 'all checks pass' : 'a check fails'}${model.usesPlaceholders ? ' (PLACEHOLDER inputs)' : ''}` }),
      table(`flange-appendix2-checks-${condition.id}`, ['Check', 'Value', 'Allowed', 'Ratio', 'Result'], condition.rows.map((row) => ({
        rowId: row.id,
        values: [
          { text: row.label },
          { text: formatValue(row.actual), dataset: { value: String(row.actual) } },
          { text: formatValue(row.allowed) },
          { text: formatValue(row.ratio) },
          {
            text: row.state === 'FEA_NEEDED' ? 'Pass by hand, FEA not run' : row.pass ? 'Pass' : 'Fail',
            dataset: row.state ? { pass: String(row.pass), state: row.state } : { pass: String(row.pass) },
          },
        ],
      }))),
      el('p', { dataset: { role: 'flange-appendix2-rotation', value: String(condition.rotationDeg) }, text: `Ring rotation J x KR: ${formatValue(condition.rotationDeg)} deg` }),
      ...(condition.feaRotationDeg === null ? [] : [el('p', {
        dataset: { role: 'flange-appendix2-fea-rotation', value: String(condition.feaRotationDeg) },
        text: `FEA ring twist: ${formatValue(condition.feaRotationDeg)} deg`,
      })]),
    ]));
    output.replaceChildren(
      el('p', { dataset: { role: 'flange-appendix2-badge', placeholders: String(model.usesPlaceholders) }, text: badge }),
      notices, ...conditions, summary, provenance,
    );
  }

  function update(patch) {
    form = { ...form, ...patch };
    model = createFlangeAppendix2PanelModel(form);
    render();
    return model;
  }

  update({});

  let destroyed = false;
  return Object.freeze({
    getModel: () => model,
    setForm: (patch) => {
      const next = update(patch);
      for (const [field, node] of Object.entries(fields)) {
        if (field.startsWith('override:')) {
          const key = field.slice('override:'.length);
          node.value = form.overrides[key] === undefined ? '' : String(form.overrides[key]);
        } else node.value = form[field] === undefined || form[field] === null ? '' : String(form[field]);
      }
      return next;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      for (const off of listeners) off();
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

function formatValue(value) {
  if (typeof value !== 'number') return String(value);
  if (value === 0) return '0';
  const abs = Math.abs(value);
  if (abs >= 1e5) return value.toExponential(4);
  if (abs >= 100) return value.toFixed(1);
  if (abs >= 1) return value.toFixed(2);
  return value.toFixed(4);
}
