/** Flange design page entry: the flange panel with the bolted joint FEA, on its own page. */
import './flange-app.css';
import { mountFlangeApp } from './flange-app.js';

const root = document.getElementById('flange-app-root');
if (!root) throw new TypeError('Flange app root is required.');

const app = mountFlangeApp(root);

if (import.meta.hot) {
  import.meta.hot.dispose(() => app.destroy());
}
