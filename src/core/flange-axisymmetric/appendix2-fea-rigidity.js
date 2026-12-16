/**
 * Flange rigidity check with the FEA ring twist beside the Appendix 2 J.
 *
 * The Appendix 2 rigidity index comes from the Waters (Taylor Forge) theory,
 * which puts a rigid ring on a thin-shell hub. For a hub that is thick
 * relative to the ring that hub restrains the ring more than a real one
 * does, so J reads low: on NPS 18 Class 300 the FEA ring twist is about 1.3
 * times J x KR, and on a uniform hub as thick as that flange's hub at the
 * ring about 1.75 times (docs/Flange_Axisymmetric_M2_Reference_Flanges.md,
 * "Ring rotation"). For thin hubs J matches the FEA or is slightly higher.
 *
 * Owner's decision (16 Dec 2026): for thick-hub flanges, show the FEA ring
 * twist beside J and use the larger of the two.
 *
 * How the FEA J is formed. The axisymmetric model takes the hand
 * calculation's loads without the external force and moment, at one elastic
 * modulus. So the FEA runs a reference case: the same input with Fa = Me = 0
 * and Eop = Eamb = Eamb. Its ring twist over the reference J x KR is a
 * flexibility ratio for each condition, and the FEA J is the actual hand J
 * times that ratio. This is exact without external loads and with one
 * modulus; with them it assumes the external moment turns the ring with the
 * same ratio as the flange moments, and that rotation scales with 1/E.
 *
 * Mesh: smeared bolt-hole band, sharp hub corner (no placeholder fillet,
 * which would lower the twist slightly), 4 elements across the hub at the
 * ring; the twist moves by about 1% from 4 to 8 elements.
 */
import { calculateAxisymmetricContinuum } from '../local-continuum/axisymmetric-solver.js';
import { appendix2HandCalc, feaLoadsFromHandCalc, rigidityRotationDeg } from './appendix2-hand-calc.js';
import { buildFlangeMesh, buildFlangeModel } from './flange-model.js';
import { PLACEHOLDER_INPUTS } from './flange-profile.js';
import { extractFlangeResults } from './flange-results.js';

export const FEA_RIGIDITY_STATUS = 'FEA_RING_TWIST_BESIDE_APPENDIX_2_J_OWNER_DECISION_2026_12_16';
/** Hub thickness at the ring over ring thickness above which J can read low. */
export const THICK_HUB_G1_OVER_T = 1 / 3;
export const FEA_RIGIDITY_MESH = Object.freeze({ wallDivisions: 4, holeTreatment: 'SMEARED_MODULUS_BAND', hubFilletRadius: 0 });

const CONDITIONS = Object.freeze([['operating', 'OPERATING'], ['seating', 'BOLT_UP']]);

/** g1 / t of a hand calculation (corroded values). */
export function hubThicknessRatio(hand) {
  return hand.corroded.g1c / hand.corroded.tc;
}

/** True when the hub at the ring is thick enough relative to the ring that J can read low. */
export function isThickHub(hand) {
  return hubThicknessRatio(hand) > THICK_HUB_G1_OVER_T;
}

/**
 * Runs the FEA reference case for a flange profile and its hand-calculation
 * input and returns the FEA J for each condition. Throws when the model
 * cannot be built or solved.
 */
export function feaRingTwistRigidity(profile, handInput, handOptions, { poissonRatio = PLACEHOLDER_INPUTS.material.poissonRatio } = {}) {
  const hand = appendix2HandCalc(handInput, handOptions);
  const E = handInput.modulus.Eamb;
  const referenceInput = {
    ...handInput,
    design: { ...handInput.design, Fa: 0, Me: 0 },
    modulus: { Eop: E, Eamb: E },
  };
  const reference = appendix2HandCalc(referenceInput, handOptions);
  const loads = feaLoadsFromHandCalc(reference);
  const mesh = buildFlangeMesh(profile, FEA_RIGIDITY_MESH);
  const built = buildFlangeModel(mesh, loads, { ...PLACEHOLDER_INPUTS.material, elasticModulus: E, poissonRatio });
  const result = calculateAxisymmetricContinuum(built.model);
  if (result.qualification.state !== 'ACCEPTED') {
    throw new Error(`${profile.referenceId}: the solver did not accept the FEA rigidity model.`);
  }
  const conditions = {};
  for (const [key, loadCaseId] of CONDITIONS) {
    const loadCase = result.loadCaseResults.find((row) => row.loadCaseId === loadCaseId);
    const extracted = extractFlangeResults(mesh, built.model, loadCase);
    const referenceRotationDeg = rigidityRotationDeg(reference[key].J, handOptions);
    const flexibilityRatio = extracted.ringTwistDeg / referenceRotationDeg;
    if (!Number.isFinite(flexibilityRatio)) throw new Error(`${profile.referenceId}: no ${key} flange moment to compare the FEA ring twist with.`);
    conditions[key] = Object.freeze({
      referenceRingTwistDeg: extracted.ringTwistDeg,
      referenceRingRotationDeg: extracted.ringRotationDeg,
      referenceHandRotationDeg: referenceRotationDeg,
      flexibilityRatio,
      J: hand[key].J * flexibilityRatio,
      rotationDeg: rigidityRotationDeg(hand[key].J * flexibilityRatio, handOptions),
    });
  }
  return Object.freeze({
    status: FEA_RIGIDITY_STATUS,
    referenceId: profile.referenceId,
    mesh: Object.freeze({ ...FEA_RIGIDITY_MESH, nodes: mesh.nodes.length, elements: mesh.elements.length }),
    scaledForExternalLoads: handInput.design.Fa !== 0 || handInput.design.Me !== 0,
    scaledForModulus: handInput.modulus.Eop !== handInput.modulus.Eamb,
    operating: conditions.operating,
    seating: conditions.seating,
  });
}

/**
 * The rigidity check for each condition: the hand J, the FEA J when given,
 * and the larger of the two. state is PASS, FAIL, or FEA_NEEDED for a thick
 * hub whose hand J passes but has no FEA value beside it.
 * fea is feaRingTwistRigidity's result, or null.
 */
export function governingRigidity(hand, fea = null) {
  const ratio = hubThicknessRatio(hand);
  const thickHub = ratio > THICK_HUB_G1_OVER_T;
  const condition = (key) => {
    const handJ = hand[key].J;
    const feaJ = fea ? fea[key].J : null;
    const J = feaJ === null ? handJ : Math.max(handJ, feaJ);
    const governs = feaJ !== null && feaJ > handJ ? 'FEA' : 'HAND';
    let state = J <= 1 ? 'PASS' : 'FAIL';
    if (state === 'PASS' && thickHub && feaJ === null) state = 'FEA_NEEDED';
    return Object.freeze({ handJ, feaJ, J, governs, allowed: 1, ratio: J, pass: J <= 1, state });
  };
  return Object.freeze({
    status: FEA_RIGIDITY_STATUS,
    hubThicknessRatio: ratio,
    thickHub,
    feaRun: fea !== null,
    operating: condition('operating'),
    seating: condition('seating'),
  });
}
