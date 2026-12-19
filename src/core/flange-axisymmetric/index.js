/**
 * Weld neck flange models on the axisymmetric local-continuum route
 * (milestone 2 of the 2D flange FEA plan). Evidence tooling: results are
 * linear-elastic FEA with placeholder Appendix 2 inputs, not a code check.
 */
import { calculateAxisymmetricContinuum } from '../local-continuum/axisymmetric-solver.js';
import {
  PLACEHOLDER_INPUTS, appendix2LoadEstimate, flangeProfileFromPinnedRows, hubFilletRadiusFor, torquePreloadEstimate,
} from './flange-profile.js';
import { buildFlangeMesh, buildFlangeModel } from './flange-model.js';
import { extractFlangeResults } from './flange-results.js';

export * from './flange-profile.js';
export * from './flange-model.js';
export * from './flange-results.js';
export * from './appendix2-hand-calc.js';
export * from './workbook-sourced-inputs.js';
export * from './workbook-material-properties.js';
export * from './appendix2-fea-rigidity.js';
export * from './flange-joint.js';

/**
 * Builds, solves and extracts one reference flange at one mesh density.
 * Throws when the solver does not accept the model.
 */
export function analyseReferenceFlange(referenceId, options = {}) {
  return analyseFlange(referenceId, options);
}

/**
 * Same as analyseReferenceFlange for any pinned flange. Optional bore and
 * boreBasis go to the profile adapter; optional loads
 * ({ pressure, boltLoadSeating, boltLoadOperating, torquePreload? }) replace
 * the Appendix 2 placeholder estimate and the torque preload cases, which
 * exist only for the two reference flanges. hubFilletRadius (mm) defaults to
 * the placeholder rule; pass 0 for a sharp corner.
 */
export function analyseFlange(referenceId, {
  wallDivisions = 4, holeTreatment = 'SMEARED_MODULUS_BAND', inputs = PLACEHOLDER_INPUTS, bore, boreBasis, loads: loadsInput,
  hubFilletRadius,
} = {}) {
  const profile = flangeProfileFromPinnedRows(referenceId, bore === undefined ? {} : { bore, boreBasis });
  const loads = loadsInput ?? { ...appendix2LoadEstimate(profile, inputs), torquePreload: torquePreloadEstimate(profile, inputs) };
  const filletRadius = hubFilletRadius ?? hubFilletRadiusFor(profile, inputs);
  const mesh = buildFlangeMesh(profile, { wallDivisions, holeTreatment, hubFilletRadius: filletRadius });
  const built = buildFlangeModel(mesh, loads, inputs.material);
  const result = calculateAxisymmetricContinuum(built.model);
  if (result.qualification.state !== 'ACCEPTED') {
    throw new Error(`${referenceId}: solver rejected the model: ${JSON.stringify(result.diagnostics)}`);
  }
  const byCase = Object.fromEntries(result.loadCaseResults.map((lc) => [lc.loadCaseId, extractFlangeResults(mesh, built.model, lc)]));
  return {
    referenceId, profile, loads, mesh, built, result,
    counts: { nodes: mesh.nodes.length, elements: mesh.elements.length },
    results: byCase,
  };
}
export * from './flange-external-load-checks.js';
