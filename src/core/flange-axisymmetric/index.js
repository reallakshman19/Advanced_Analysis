/**
 * Weld neck flange models on the axisymmetric local-continuum route
 * (milestone 2 of the 2D flange FEA plan). Evidence tooling: results are
 * linear-elastic FEA with placeholder Appendix 2 inputs, not a code check.
 */
import { calculateAxisymmetricContinuum } from '../local-continuum/axisymmetric-solver.js';
import { PLACEHOLDER_INPUTS, appendix2LoadEstimate, flangeProfileFromPinnedRows } from './flange-profile.js';
import { LOAD_CASE_IDS, buildFlangeMesh, buildFlangeModel } from './flange-model.js';
import { extractFlangeResults } from './flange-results.js';

export * from './flange-profile.js';
export * from './flange-model.js';
export * from './flange-results.js';

/**
 * Builds, solves and extracts one reference flange at one mesh density.
 * Throws when the solver does not accept the model.
 */
export function analyseReferenceFlange(referenceId, { wallDivisions = 4, holeTreatment = 'SMEARED_MODULUS_BAND', inputs = PLACEHOLDER_INPUTS } = {}) {
  const profile = flangeProfileFromPinnedRows(referenceId);
  const loads = appendix2LoadEstimate(profile, inputs);
  const mesh = buildFlangeMesh(profile, { wallDivisions, holeTreatment });
  const built = buildFlangeModel(mesh, loads, inputs.material);
  const result = calculateAxisymmetricContinuum(built.model);
  if (result.qualification.state !== 'ACCEPTED') {
    throw new Error(`${referenceId}: solver rejected the model: ${JSON.stringify(result.diagnostics)}`);
  }
  const byCase = Object.fromEntries(result.loadCaseResults.map((lc) => [lc.loadCaseId, extractFlangeResults(mesh, built.model, lc)]));
  return {
    referenceId, profile, loads, mesh, built, result,
    counts: { nodes: mesh.nodes.length, elements: mesh.elements.length },
    results: { [LOAD_CASE_IDS.BOLT_UP]: byCase.BOLT_UP, [LOAD_CASE_IDS.OPERATING]: byCase.OPERATING },
  };
}
