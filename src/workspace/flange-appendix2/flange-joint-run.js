/**
 * Bolted joint FEA run for the flange panel.
 *
 * The panel turns its form into a plain run input (jointRunInputFromPanelModel),
 * and a runner solves it away from the page (a module Web Worker in the
 * browser, inline elsewhere) with runFlangeJointForPanel: the milestone 4
 * half joint (preloaded bolt bar, nonlinear gasket with face separation,
 * bolt-up then operating, external Fa + 4|Me|/G at the pipe end). Input and
 * result are plain data, so they pass through postMessage unchanged.
 *
 * Changes no solver default: the panel's governing J and pass/fail rows stay
 * as they were; the joint J is shown beside them.
 */

import {
  PLACEHOLDER_INPUTS,
  PLACEHOLDER_SPIRAL_WOUND_GASKET,
  PLACEHOLDER_BOLT_BAR,
  analyseFlangeJoint,
  boltNominalDiameterMm,
  flangeProfileFromPinnedRows,
  rigidityRotationDeg,
} from '../../core/flange-axisymmetric/index.js';
import { SOURCED_SPIRAL_WOUND_GASKET, sourcedBoltLength } from './flange-joint-data.js';

export const FLANGE_JOINT_RUN_SCHEMA = 'flange-panel-joint-run/v1';
export const FLANGE_JOINT_MESSAGE_SCHEMA = 'flange-panel-joint-message/v1';
export const JOINT_FEA_CHOICES = Object.freeze(['AUTO', 'OFF']);
/**
 * Gasket curve and bolt length for the joint FEA: the model's own
 * placeholders, or the sourced values in flange-joint-data.js.
 */
export const JOINT_DATA_CHOICES = Object.freeze(['PLACEHOLDER', 'SOURCED']);

/**
 * Run input for the joint model from a panel model, or null when the panel
 * model has an input error or the joint run is off.
 *   preload  the Appendix 2 design bolt load W (bolt-up),
 *   pressure the design pressure P,
 *   bolt     the bolt root area the hand calculation uses,
 *   E        the ambient modulus (as the FEA ring twist and the joint check),
 *   externalLoads Fa (N), Me (N m) and the hand-calculation G, when either is not zero.
 */
export function jointRunInputFromPanelModel(model) {
  if (!model?.ok || model.form.jointFea === 'OFF') return null;
  const { input, handCalc, options } = model;
  const Fa = input.design.Fa ?? 0;
  const Me = input.design.Me ?? 0;
  const bore = model.form.bore === '' || model.form.bore === null || model.form.bore === undefined ? null : Number(model.form.bore);
  return Object.freeze({
    schema: FLANGE_JOINT_RUN_SCHEMA,
    referenceId: model.referenceId,
    bore,
    dimensions: Object.freeze({ ...(model.dimensionEdits ?? {}) }),
    elasticModulus: input.modulus.Eamb,
    poissonRatio: PLACEHOLDER_INPUTS.material.poissonRatio,
    preload: handCalc.loads.W,
    pressure: input.design.P,
    boltRootArea: input.geometry.boltRootArea,
    externalLoads: Fa !== 0 || Me !== 0 ? Object.freeze({ axialForce: Fa, momentNm: Me, gasketReactionDiameter: handCalc.gasket.G }) : null,
    KR: options.KR,
    handOperatingJ: handCalc.operating.J,
    handSeatingJ: handCalc.seating.J,
    jointData: model.form.jointData ?? 'PLACEHOLDER',
  });
}

/** Solve one run input with the joint model and return plain, clonable results. */
export function runFlangeJointForPanel(runInput) {
  if (runInput?.schema !== FLANGE_JOINT_RUN_SCHEMA) throw new Error('Not a flange panel joint run input.');
  const started = Date.now();
  const profile = flangeProfileFromPinnedRows(runInput.referenceId, {
    ...(runInput.bore === null ? {} : { bore: runInput.bore }),
    dimensions: runInput.dimensions ?? {},
  });
  const jointData = runInput.jointData ?? 'PLACEHOLDER';
  if (!JOINT_DATA_CHOICES.includes(jointData)) throw new Error(`Unknown joint data choice ${jointData}.`);
  const sourced = jointData === 'SOURCED';
  const nominal = boltNominalDiameterMm(profile.boltSize);
  const stack = sourcedBoltLength(profile, nominal);
  // The model's bolt bar takes its length as grip 2 tf + gasket plus an allowance x d;
  // the sourced length is passed through that allowance, so the model is unchanged.
  const modelGrip = 2 * profile.flangeThickness + profile.gasket.thickness;
  const allowance = sourced ? (stack.effectiveLength - modelGrip) / nominal : PLACEHOLDER_BOLT_BAR.effectiveLengthAllowance;
  const gasketCurve = sourced ? SOURCED_SPIRAL_WOUND_GASKET : PLACEHOLDER_SPIRAL_WOUND_GASKET;
  const joint = analyseFlangeJoint(profile, {
    material: { ...PLACEHOLDER_INPUTS.material, elasticModulus: runInput.elasticModulus, poissonRatio: runInput.poissonRatio },
    preload: runInput.preload,
    pressure: runInput.pressure,
    bolt: { rootArea: runInput.boltRootArea, effectiveLengthAllowance: allowance },
    gasketCurve,
    externalLoads: runInput.externalLoads,
    includeFields: true,
  });
  const rotationPerJ = rigidityRotationDeg(1, { KR: runInput.KR });
  const step = (s) => ({
    boltForce: s.boltForce,
    boltStress: s.boltStress,
    gasketReaction: s.gasketReaction,
    gasketReactionDiameter: s.gasketReactionDiameter,
    minGasketStress: Math.min(...s.gasket.map((g) => g.stress)),
    maxGasketStress: Math.max(...s.gasket.map((g) => g.stress)),
    openFraction: s.openFraction,
    ringTwistDeg: s.results.ringTwistDeg,
    J: s.results.ringTwistDeg / rotationPerJ,
    maxVonMises: Math.max(...s.field.elementVonMises.map(([, vm]) => vm)),
    gasket: s.gasket.map((g) => ({ r: g.r, stress: g.stress, compression: g.compression, state: g.state })),
    field: s.field,
  });
  const nodes = joint.flexibility.mesh.nodes.map(({ nodeId, r, z }) => [nodeId, r, z]);
  return {
    schema: FLANGE_JOINT_RUN_SCHEMA,
    status: joint.status,
    referenceId: joint.referenceId,
    geometrySource: profile.geometrySource,
    editedDimensions: profile.editedDimensions.map((e) => ({ ...e })),
    gasketCurveStatus: joint.gasketCurveStatus,
    gasketCurveNote: gasketCurve.note,
    jointData,
    raisedFaceIncludedInTf: profile.raisedFaceIncludedInTf,
    preload: joint.preload,
    pressure: joint.pressure,
    equivalentAxialForce: joint.externalLoads?.equivalentAxialForce ?? 0,
    externalLoads: joint.externalLoads,
    bolt: {
      area: joint.bolt.area,
      effectiveLength: joint.bolt.effectiveLength ?? null,
      nominalDiameter: nominal,
      stackEffectiveLength: stack.effectiveLength,
      placeholderNote: PLACEHOLDER_BOLT_BAR.note,
    },
    mesh: {
      nodes,
      elements: joint.flexibility.mesh.elements.map(({ elementId, nodeIds, materialId }) => [elementId, nodeIds, materialId]),
      gasketNodeIds: joint.flexibility.gasketNodes.map((n) => n.nodeId),
      boltNodeIds: joint.flexibility.boltPattern.map((b) => b.nodeId),
    },
    increments: [{ step: 'START', fraction: 0, boltForce: 0 }, ...joint.increments.map(({ step: s, fraction, boltForce }) => ({ step: s, fraction, boltForce }))],
    handOperatingJ: runInput.handOperatingJ,
    handSeatingJ: runInput.handSeatingJ,
    BOLT_UP: step(joint.BOLT_UP),
    OPERATING: step(joint.OPERATING),
    elapsedMs: Date.now() - started,
  };
}

/** Worker message handler: { schema, id, input } -> { schema, id, ok, result | error }. */
export function handleFlangeJointMessage(message) {
  const id = message?.id ?? null;
  try {
    if (message?.schema !== FLANGE_JOINT_MESSAGE_SCHEMA) throw new Error('Not a flange joint message.');
    return { schema: FLANGE_JOINT_MESSAGE_SCHEMA, id, ok: true, result: runFlangeJointForPanel(message.input) };
  } catch (error) {
    return { schema: FLANGE_JOINT_MESSAGE_SCHEMA, id, ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * A runner that solves one run at a time, latest first: a new run replaces a
 * run still going (its worker is stopped), so only the newest inputs report.
 *   mode 'auto'   a module Web Worker when the page has one, else inline;
 *   mode 'worker' always a worker (createWorker() must return one);
 *   mode 'inline' on this thread after a macrotask (for checks and non-browser use).
 * run(input) resolves { ok, result | error, superseded }.
 */
export function createFlangeJointRunner({ mode = 'auto', createWorker = defaultWorkerFactory } = {}) {
  const useWorker = mode === 'worker' || (mode === 'auto' && typeof globalThis.Worker === 'function');
  let worker = null;
  let serial = 0;
  let pending = null;
  let destroyed = false;

  const settlePending = (value) => {
    if (!pending) return;
    const { resolve } = pending;
    pending = null;
    resolve(value);
  };
  const stopWorker = () => {
    if (worker) worker.terminate();
    worker = null;
  };

  function run(input) {
    if (destroyed) return Promise.resolve({ ok: false, error: 'Runner destroyed.', superseded: true });
    serial += 1;
    const id = serial;
    if (pending) {
      if (useWorker) stopWorker();
      settlePending({ ok: false, error: 'Replaced by newer inputs.', superseded: true });
    }
    return new Promise((resolve) => {
      pending = { id, resolve };
      if (useWorker) {
        if (!worker) {
          worker = createWorker();
          worker.onmessage = (event) => {
            if (pending && event.data?.id === pending.id) settlePending({ ...event.data, superseded: false });
          };
          worker.onerror = (event) => {
            stopWorker();
            settlePending({ ok: false, error: event?.message ?? 'The joint FEA worker failed.', superseded: false });
          };
        }
        worker.postMessage({ schema: FLANGE_JOINT_MESSAGE_SCHEMA, id, input });
      } else {
        setTimeout(() => {
          if (!pending || pending.id !== id) return;
          const reply = handleFlangeJointMessage({ schema: FLANGE_JOINT_MESSAGE_SCHEMA, id, input: structuredClone(input) });
          settlePending({ ...structuredClone(reply), superseded: false });
        }, 0);
      }
    });
  }

  return Object.freeze({
    mode: useWorker ? 'worker' : 'inline',
    run,
    destroy() {
      destroyed = true;
      stopWorker();
      settlePending({ ok: false, error: 'Runner destroyed.', superseded: true });
    },
  });
}

function defaultWorkerFactory() {
  return new Worker(new URL('./flange-joint-worker.js', import.meta.url), { type: 'module' });
}
