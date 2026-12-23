/**
 * The flange record: one self-contained page to print or keep, with the inputs and where each came
 * from, the drawing, every calculation step with its equation and the clause to confirm it against,
 * the checks with utilisation bars, the joint FEA and its plots, and the numbered limits.
 *
 * It reads a finished panel model and joint FEA run and calculates nothing. It returns an HTML
 * string and needs no document, so the checks can read it. All text is escaped.
 */
import { CAVEAT_KINDS, externalCaveatIds, externalCaveats, handCaveats, jointCaveatIds, jointCaveats, numberCaveats } from './flange-caveats.js';
import { boltPlot, gasketPlot, meshPlot, stressPlot } from './flange-joint-plots.js';
import { FLANGE_FEA_SCOPE, FLANGE_MECHANISMS } from './flange-mechanisms.js';
import { flangeRecordSteps, recordNumber, substituted } from './flange-record-steps.js';
import { flangeSketchScene } from './flange-sketch.js';
import { renderScene } from '../sketch-kit/render-svg.js';

export const FLANGE_RECORD_SCHEMA = 'flange-record/v1';

const esc = (value) => String(value ?? '').replace(/[&<>"']/gu, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const unitHtml = (unit) => esc(unit).replace(/mm([234])$/u, 'mm<sup>$1</sup>').replace(/ /gu, '·');
const symbolHtml = (name) => { const [base, ...sub] = name.split('_'); return `<i>${esc(base)}</i>${sub.length ? `<sub>${esc(sub.join('_'))}</sub>` : ''}`; };
const quantity = (value, unit) => `${typeof value === 'number' ? recordNumber(value) : esc(value)}${unit ? ` ${unitHtml(unit)}` : ''}`;

/** An equation string as HTML: symbols in italics with subscripts, powers raised, dots for products. */
function equationHtml(text) {
  return esc(text)
    .replace(/\babs\((?:\(([^()]*)\)|([^()]*))\)/gu, (all, inner, plain) => `|${inner ?? plain}|`)
    .replace(/(?<![\d.])[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)?/gu, (name) => (name === 'pi' ? 'π' : /^(?:min|max|sqrt|sin|ln|log10|abs)$/u.test(name) ? name : symbolHtml(name)))
    .replace(/\bsqrt\(/gu, '√(')
    .replace(/\^(\d+)/gu, '<sup>$1</sup>')
    .replace(/ \* /gu, ' · ').replace(/ - /gu, ' − ');
}

const table = (className, headers, rows) => `<table class="${className}"><thead><tr>${headers.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
const row = (cells, attrs = '') => `<tr${attrs}>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
const list = (items) => `<ul>${items.map((text) => `<li>${esc(text)}</li>`).join('')}</ul>`;
const mark = (numbered, ids) => numbered.filter((c) => ids.includes(c.id)).map((c) => ` <sup class="mark">${c.number}</sup>`).join('');

function limitsHtml(numbered) {
  if (!numbered.length) return '<p>No placeholders or simplifications behind these results.</p>';
  return `<ol class="limits">${numbered.map((c) => `<li><b>${esc(CAVEAT_KINDS[c.kind].label)}: ${esc(c.title)}.</b> ${esc(c.why)} <span class="soft">To remove it: ${esc(c.fix)}</span></li>`).join('')}</ol>`;
}

/** Ratio with a bar: the bar is full at 1, the allowable. */
function ratioHtml(ratio) {
  if (!Number.isFinite(ratio)) return 'n/a';
  const level = ratio > 1 ? 'fail' : ratio >= 0.9 ? 'near' : 'pass';
  return `<span class="ratio">${ratio.toFixed(2)}</span><span class="bar"><span class="fill ${level}" style="width:${(Math.max(0, Math.min(ratio, 1)) * 100).toFixed(1)}%"></span></span>`;
}
const resultHtml = (text, state) => `<b class="${state}">${esc(text)}</b>`;

/** A stand-in for the document the plot functions draw into: its nodes print as SVG text. */
export function svgTextDocument() {
  const node = (tag) => {
    const attributes = []; const children = [];
    return {
      textContent: '',
      setAttribute(name, value) {
        const at = attributes.findIndex(([key]) => key === name);
        if (at < 0) attributes.push([name, String(value)]); else attributes[at][1] = String(value);
      },
      append(...nodes) { children.push(...nodes); },
      toString() { return `<${tag}${attributes.map(([k, v]) => ` ${k}="${esc(v)}"`).join('')}>${esc(this.textContent)}${children.join('')}</${tag}>`; },
    };
  };
  return { createElementNS: (ns, tag) => node(tag) };
}

/** The Optional entries box a provenance row belongs to, so the record can say what an entry replaced. */
const OVERRIDE_OF = Object.freeze({
  'Bolt root area per bolt': 'boltRootArea', 'Gasket factor m': 'm', 'Gasket seating stress y': 'y',
  'Bolt allowable at design Sb': 'Sb', 'Bolt allowable at ambient Sa': 'Sa', 'Flange allowable at design Sfo': 'Sfo', 'Flange allowable at ambient Sfa': 'Sfa',
  'Elastic modulus at design Eop': 'Eop', 'Elastic modulus at ambient Eamb': 'Eamb',
});
const ORIGIN = Object.freeze({
  OWNER_ENTRY: ['Entered', 'entered'], PLACEHOLDER: ['PLACEHOLDER', 'fail'], STARTING_VALUE: ['Starting value', 'near'], INPUT_REQUIRED: ['INPUT_REQUIRED', 'near'],
});

function inputRows(model) {
  return [...model.provenance, ...model.external.provenance].map((entry) => {
    const [text, state] = ORIGIN[entry.source] ?? ['Filled', 'pass'];
    const replaced = entry.source === 'OWNER_ENTRY' ? model.fieldNotes[`override:${OVERRIDE_OF[entry.quantity]}`] : null;
    const source = replaced?.text ? [replaced.text, replaced.detail] : [entry.sourceLabel, entry.note];
    const blank = entry.source === 'INPUT_REQUIRED' || entry.value === null || entry.value === '';
    // A blank box is required only while a check waits for it (NC-3658.3 does not apply to an edited flange).
    const needed = blank && model.required.some((r) => entry.quantity.toLowerCase().startsWith(r.label.toLowerCase()));
    return row([esc(entry.quantity), !blank ? quantity(entry.value, entry.unit) : needed ? '<b class="near">INPUT_REQUIRED</b>' : 'blank', blank ? 'Not entered' : resultHtml(text, state), blank && !needed ? 'Not entered, and no check waits for it' : source.filter(Boolean).map(esc).join('. ')], ` data-source="${esc(entry.source)}"`);
  });
}

const BASIS = Object.freeze(Object.fromEntries(FLANGE_MECHANISMS.map((m) => [m.id, m.clause])));
const checkRow = (cells, state) => row(cells, ` data-result="${state}"`);

function handChecks(model, numbered) {
  const marks = mark(numbered, numbered.map((c) => c.id));
  return model.conditions.map((condition) => `<h3>${esc(condition.name)}: ${resultHtml(condition.pass ? 'Pass' : 'Fail', condition.pass ? 'pass' : 'fail')}</h3>
    ${table('checks', ['Check', 'Value', 'Allowed', 'Ratio to allowed', 'Result', 'Basis (to confirm)'], condition.rows.map((r) => {
    const pending = r.id === 'J' && r.state === 'FEA_NEEDED';
    return checkRow([esc(r.label), quantity(r.actual, r.unit) + marks, quantity(r.allowed, r.unit), ratioHtml(r.ratio),
      pending ? resultHtml('Pass by hand, FEA not run', 'near') : resultHtml(r.pass ? 'Pass' : 'Fail', r.pass ? 'pass' : 'fail'), esc(BASIS[r.id])], pending ? 'pending' : r.pass ? 'pass' : 'fail');
  }))}`).join('');
}

function externalChecks(model, numbered, stateText) {
  return table('checks', ['Check', 'Value', 'Allowed', 'Ratio to allowed', 'Result', 'Basis (to confirm)'], model.external.rows.map((r) => {
    const state = r.state === 'PASS' ? 'pass' : r.state === 'FAIL' ? 'fail' : 'near';
    const allowed = r.allowed === null ? (r.state === 'NEEDS_INPUT' ? `needs the ${esc(r.needs)}` : 'not used') : quantity(r.allowed, r.unit);
    return checkRow([`${esc(r.label)}${r.detail ? `<br><span class="soft">${esc(r.detail)}</span>` : ''}`, quantity(r.actual, r.unit) + mark(numbered, externalCaveatIds(r.id)), allowed, ratioHtml(r.ratio ?? Number.NaN),
      resultHtml(stateText[r.state], state), esc(BASIS[r.id === 'ncPressure' ? 'ncMoment' : r.id])], state === 'near' ? 'pending' : state);
  }));
}

function jointHtml(model, joint, boltRows) {
  if (joint.status !== 'DONE') {
    return `<p data-joint="${esc(joint.status)}">${joint.status === 'OFF' ? 'Not run: the joint FEA is switched off.' : `Not available: ${esc(joint.error ?? 'the joint FEA has no result')}`}</p>`;
  }
  const r = joint.result;
  const numbered = numberCaveats(jointCaveats(r, model));
  const two = (name, read, unit, id) => row([esc(name), quantity(read(r.BOLT_UP), unit) + mark(numbered, jointCaveatIds(id, 'BOLT_UP')), quantity(read(r.OPERATING), unit) + mark(numbered, jointCaveatIds(id, 'OPERATING'))]);
  const doc = svgTextDocument();
  return `<p data-joint="DONE">Shown beside the hand checks; it does not change them.</p>
    ${table('checks', ['Bolt check from the FEA', 'Value', 'Allowed', 'Ratio to allowed', 'Result', 'Allowed value'], boltRows.map((b) => checkRow([esc(b.name), quantity(b.actual, 'MPa') + mark(numbered, jointCaveatIds('boltStress', b.id)),
    b.allowed === null ? 'not available' : quantity(b.allowed, 'MPa'), ratioHtml(b.ratio), resultHtml(b.pass ? 'Pass' : 'Fail', b.pass ? 'pass' : 'fail'), esc(b.basis)], b.pass ? 'pass' : 'fail')))}
    ${table('plain', ['Quantity', 'Bolt-up', 'Operating'], [
    two('Total bolt load', (s) => s.boltForce, 'N', 'boltForce'),
    two('Gasket reaction', (s) => s.gasketReaction, 'N', 'gasket'),
    two('Gasket stress, lowest across the face', (s) => s.minGasketStress, 'MPa', 'gasket'),
    two('Gasket stress, highest across the face', (s) => s.maxGasketStress, 'MPa', 'gasket'),
    two('Gasket face open, share of area', (s) => s.openFraction, '', 'gasket'),
    two('Ring twist', (s) => s.ringTwistDeg, 'deg', 'twist'),
    two('Highest von Mises stress, element average', (s) => s.maxVonMises, 'MPa', 'vonMises'),
  ])}
    <h3>Loads, gasket and bolts in the model</h3>${list([
    `Preload ${recordNumber(r.preload)} N, the design bolt load W above. Pressure ${recordNumber(r.pressure)} MPa. ${r.equivalentAxialForce ? `Fa + 4|Me|/G = ${recordNumber(r.equivalentAxialForce)} N pulled evenly all round at the pipe end.` : 'No external force or moment.'}`,
    `Gasket curve${r.jointData === 'SOURCED' ? '' : ' (PLACEHOLDER)'}: ${r.gasketCurveNote}`,
    `Bolt effective length ${recordNumber(r.bolt.effectiveLength)} mm${r.jointData === 'SOURCED' ? ', from the joint stack' : ' (PLACEHOLDER rule)'}.`,
    `Mesh ${r.mesh.elements.length} eight-node elements, ${r.mesh.nodes.length} nodes. One mesh was solved: this page makes no mesh convergence run.`,
  ])}
    <h3>Not in the model</h3>${list(FLANGE_FEA_SCOPE.notModelled)}
    <h3>Limits of the joint FEA</h3>${limitsHtml(numbered)}
    <div class="plots">${[meshPlot, stressPlot, gasketPlot, boltPlot].map((plot) => `<figure>${plot(doc, r)}</figure>`).join('')}</div>`;
}

function stepsHtml(model) {
  const { inputs, groups, corrosion } = flangeRecordSteps(model);
  const symbols = Object.fromEntries(inputs.map((i) => [i.symbol, i.value]));
  const rows = groups.map((group) => `<h3>${esc(group.title)}</h3>${table('steps', ['Symbol', 'Equation and values', 'Result', 'Basis (to confirm)'], group.steps.map((step) => {
    const values = step.long ? '<span class="soft">Curve fit in the ratios above.</span>' : `<span class="soft">= ${equationHtml(substituted(step.equation, symbols))}</span>`;
    symbols[step.symbol] = step.value;
    return row([`${symbolHtml(step.symbol)}<br><span class="soft">${esc(step.name)}</span>`, `= ${equationHtml(step.equation)}<br>${values}`, quantity(step.value, step.unit), esc(step.basis)], ` data-record-step="${esc(step.symbol)}"`);
  }))}`).join('');
  return `<p>Units are mm, N and MPa, with external moments in N·m. Subscript o is operating, g is gasket seating. Values are printed to six figures and calculated in full. The corrosion allowance is ${recordNumber(corrosion)} mm: this page has no box for one.</p>
    <h3>Values the equations start from</h3>
    <div class="symbols">${inputs.map((i) => `<span data-symbol="${esc(i.symbol)}">${symbolHtml(i.symbol)} = ${quantity(i.value, i.unit)} <span class="soft">${esc(i.name)}</span></span>`).join('')}</div>${rows}`;
}

const pad = (n) => String(n).padStart(2, '0');
function stamp(now) {
  const offset = -now.getTimezoneOffset();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())} (UTC${offset < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)})`;
}

const CSS = `
:root{color-scheme:light}body{font:13px/1.45 system-ui,-apple-system,'Segoe UI',sans-serif;color:#243448;background:#fff;max-width:190mm;margin:0 auto;padding:16px}
h1{font-size:20px;margin:0 0 2px;color:#20364c}h2{font-size:16px;margin:22px 0 6px;padding-bottom:3px;border-bottom:2px solid #467e9d;color:#203f59}h3{font-size:13.5px;margin:14px 0 4px;color:#203f59}
p{margin:4px 0}ul,ol{margin:4px 0;padding-left:20px}.soft{color:#57687b;font-size:.92em}
table{width:100%;border-collapse:collapse;margin:4px 0 8px;font-size:12px}th,td{padding:4px 6px;border-bottom:1px solid #dce3eb;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#f1f5f9}
.steps td:nth-child(1){width:23%}.steps td:nth-child(3){width:17%}.steps td:nth-child(4){width:22%}.checks td:nth-child(1){width:25%}.checks td:nth-child(4){width:16%}.checks td:nth-child(5){min-width:38px}.checks td:nth-child(6){width:21%}th{overflow-wrap:normal}
.inputs td:nth-child(1){width:27%}.inputs td:nth-child(2){width:17%}.inputs td:nth-child(3){width:14%}
.pass{color:#16714a}.fail{color:#a63333}.near{color:#8a5a12}.entered{color:#15528f}.mark{color:#93370d;font-weight:700}
.ratio{display:inline-block;min-width:34px}.bar{display:inline-block;width:56px;height:7px;background:#e6ecf2;border-radius:4px;overflow:hidden}.fill{display:block;height:100%;background:#16714a}.fill.near{background:#b7791f}.fill.fail{background:#a63333}
.verdict{border:1px solid #d1dbe5;border-left:6px solid #8a5a12;padding:8px 12px;margin:10px 0}.verdict.v-pass{border-left-color:#16714a}.verdict.v-fail{border-left-color:#a63333}.verdict strong{font-size:20px}
.symbols{display:grid;grid-template-columns:1fr 1fr;gap:2px 16px;font-size:12px}.limits li{margin:3px 0}
figure{margin:8px 0;break-inside:avoid}svg{max-width:100%;height:auto}.plots{display:grid;grid-template-columns:1fr 1fr;gap:8px}.plots figure:nth-child(2){grid-column:1/-1;grid-row:1}.plots figure:nth-child(1){grid-row:2/4}
@page{size:A4;margin:14mm}@media print{body{max-width:none;padding:0}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}tr{break-inside:avoid}h2,h3{break-after:avoid}thead{display:table-header-group}}`;

/**
 * The record as an HTML page.
 *   model      a panel model that built (ok);
 *   joint      the joint FEA state { status, result, error }, settled;
 *   boltRows   the panel's joint FEA bolt check rows (empty when the FEA did not run);
 *   verdict    what the page's verdict says: { pass, lines };
 *   options    the choices as the page labels them: [[label, text]];
 *   stateText  the result word for each external check state;
 *   now        the time to print.
 */
export function flangeRecordHtml({ model, joint, boltRows = [], verdict, options, stateText, now = new Date() }) {
  if (!model?.ok) throw new Error('The record needs a calculated flange.');
  if (!['DONE', 'OFF', 'ERROR'].includes(joint?.status)) throw new Error('The record needs the joint FEA to have finished.');
  const hand = numberCaveats(handCaveats(model));
  const external = numberCaveats(externalCaveats(model));
  const scene = flangeSketchScene({
    profile: model.profile,
    editedKeys: model.profile.editedDimensions.map((e) => e.key),
    boreEdited: !['', null, undefined].includes(model.form.bore),
  });
  const title = `Flange record: ${model.referenceId}`;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style></head>
<body data-schema="${FLANGE_RECORD_SCHEMA}">
<h1>${esc(title)}</h1>
<p>Appendix 2 hand calculation, external load checks and bolted joint FEA. Made ${esc(stamp(now))}.</p>
<p><b>Not for design until the method and the values are confirmed against your controlled ASME copies.</b></p>
<div class="verdict ${verdict.pass ? 'v-pass' : 'v-fail'}"><strong class="${verdict.pass ? 'pass' : 'fail'}">${verdict.pass ? 'Pass' : 'Fail'}</strong>${verdict.lines.filter(Boolean).map((line) => `<p>${esc(line)}</p>`).join('')}</div>
<h2>1. Inputs and where each came from</h2>
${table('inputs', ['Input', 'Value', 'Origin', 'Source'], inputRows(model))}
<h3>Choices</h3>
${table('plain', ['Choice', 'Setting'], options.map(([label, text]) => row([esc(label), esc(text)])))}
<h2>2. Drawing</h2>
<figure>${renderScene({ ...scene, label: `Half-section of the ${model.referenceId} weld neck flange with its gasket, drawn to scale.` }, { theme: 'print' })}</figure>
<h2>3. Checks</h2>
${handChecks(model, hand)}
<h3>External load checks</h3>
${externalChecks(model, external, stateText)}
<h3>Limits of the hand checks</h3>${limitsHtml(hand)}
<h3>Limits of the external load checks</h3>${limitsHtml(external)}
<h2>4. Bolted joint FEA</h2>
${jointHtml(model, joint, boltRows)}
<h2>5. Calculation steps</h2>
${stepsHtml(model)}
<h2>6. Notes</h2>
${list(model.notices)}
</body></html>`;
}

export const flangeRecordFileName = (referenceId) => `${String(referenceId).toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '')}-flange-record.html`;

/**
 * Prints or downloads a record page. Returns false when the browser blocks the print window; call it
 * inside the click, or it always will.
 */
export function openFlangeRecord(doc, { html, print, fileName }) {
  const view = doc.defaultView;
  if (print) {
    const win = view.open('', '_blank');
    if (!win) return false;
    win.document.open(); win.document.write(html); win.document.close(); win.focus();
    view.setTimeout(() => win.print(), 250);
    return true;
  }
  const url = view.URL.createObjectURL(new view.Blob([html], { type: 'text/html' }));
  const link = doc.createElement('a');
  link.href = url; link.download = fileName;
  doc.body.append(link); link.click(); link.remove();
  view.setTimeout(() => view.URL.revokeObjectURL(url), 1000);
  return true;
}
