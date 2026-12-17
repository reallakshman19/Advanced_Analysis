/**
 * The numbers the FEA Benchmark Workbench (3D_Converters PR465) shows for a
 * case, from a solver result. The four *-result.mjs files beside this one are
 * the workbench's own reducers, copied unchanged (COPIED_TEST_ONLY); the
 * platen values are what PR465's platen-worker.js posts. Used by the capture
 * script (on CL-A1's own solvers) and by the parity test (on fea-core's).
 */
import { splitResult, normalResult } from './installation-result.mjs';
import { slipResult } from './slip-result.mjs';
import { structureResult } from './structure-result.mjs';
import { pressureResult } from './ring-pressure-result.mjs';

export function workbenchValues(solver, result, input) {
  switch (solver) {
    case 'cl-pressure': return pressureResult(result, input).values;
    case 'pu-platen': return {
      inner: result.inner.spread_mm, outer: result.outer.spread_mm,
      innerLoaded: result.inner.loadedDiameterChange_mm, innerTransverse: result.inner.transverseDiameterChange_mm,
      outerLoaded: result.outer.loadedDiameterChange_mm, outerTransverse: result.outer.transverseDiameterChange_mm,
    };
    case 'cl-split': return splitResult(result).values;
    case 'cl-normal': return normalResult(result).values;
    case 'cl-rotation': case 'cl-combined': return slipResult(result, solver).values;
    case 'cl-local': case 'cl-joint': return structureResult(result, solver, input).values;
    default: throw new Error(`No workbench values for solver ${solver}.`);
  }
}
