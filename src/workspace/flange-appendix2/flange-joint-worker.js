/**
 * Module Web Worker for the flange panel's bolted joint FEA, so a run of a
 * few seconds does not hold up the page. One message in, one reply out.
 */

import { handleFlangeJointMessage } from './flange-joint-run.js';

self.onmessage = (event) => {
  self.postMessage(handleFlangeJointMessage(event.data));
};
