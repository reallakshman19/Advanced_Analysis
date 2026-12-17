/**
 * Flange design page: the flange Appendix 2 panel with the bolted joint FEA
 * run in the background (a module Web Worker in the browser). Inputs, hand
 * calculation, mesh, solve, results and plots all live on this one page.
 *
 * The panel has its own page rather than the LAFEA product page, because the
 * LAFEA production composition checks keep that page's entry and controller
 * fixed.
 */

import { mountFlangeAppendix2Panel } from '../workspace/flange-appendix2/flange-appendix2-accessory-panel.js';

export const FLANGE_APP_SCHEMA = 'flange-app/v1';

/** Mount the page into root. options: { initialForm, jointRunner } go to the panel. */
export function mountFlangeApp(root, { initialForm = {}, jointRunner = null } = {}) {
  if (!root?.ownerDocument?.createElement) throw new TypeError('Flange app needs a root element with an owner document.');
  const doc = root.ownerDocument;
  const header = doc.createElement('header');
  header.dataset.role = 'flange-app-header';
  const title = doc.createElement('h1');
  title.textContent = 'Flange design: Appendix 2 hand calculation and bolted joint FEA';
  const note = doc.createElement('p');
  note.textContent = 'Change any input and the hand calculation updates at once; the bolted joint FEA reruns in the background and redraws its results and plots. Placeholder inputs stay marked. Not for design until the method is confirmed against the controlled ASME copy.';
  header.append(title, note);
  const host = doc.createElement('div');
  host.dataset.role = 'flange-app-panel-host';
  root.replaceChildren(header, host);
  const panel = mountFlangeAppendix2Panel(host, { initialForm, jointRunner });
  return Object.freeze({
    schema: FLANGE_APP_SCHEMA,
    panel,
    destroy() {
      panel.destroy();
      root.replaceChildren();
    },
  });
}
