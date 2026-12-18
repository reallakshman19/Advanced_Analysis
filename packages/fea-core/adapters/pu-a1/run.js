import { solveStagedPath, PATH_DRIVER } from '../../src/nonlinear/path-driver.js';
import { validateCase, preloadTargets } from './input.js';
import { createUBoltModel } from './app-model.js';
import { checkInstalledState } from './installed-state.js';
import { stateView, seatFeedbackView, mm, pt } from './views.js';

/**
 * Run the full PU-A1 U-bolt model on fea-core.
 *
 * Takes the RG-FEA-1 case PU-A1 already builds (N, mm, MPa, kN, degrees),
 * converts it to SI, solves the staged path with fea-core's path driver and
 * returns the step history in PU-A1's own field names and units, so the
 * result can sit beside R10's.
 *
 * Stages are R10 run(): Installation (or Tighten left, Tighten right),
 * Gravity, then Payload, Torque, or Rotation with optional Unload and
 * Reverse. Step sizes, cutbacks and first-event refinement follow R10.
 *
 * What stays in the app: PU-A1's design screens (section stress screens at
 * crown, thread and shank, M1 net section and flange strip, hardware, carrier
 * hoop and global screens). They take part in step refinement in R10, so the
 * app passes them in as `screens`; without it they are reported as not
 * assessed and the path is refined only on the mechanical events (seat
 * reserve, rod and M1 elastic stress, rotation limit, first slip).
 * A case that carries a PL installed-state receipt
 * (portProvenance.preloadTransfer.installedState) continues from that
 * installed state after a fixed-draw equilibrium check (installed-state.js),
 * as R10 did; if the check fails it gets the independent target-force path.
 *
 * Results that stay in the app: R10's path, coupling and friction-energy
 * audits, the strength step, the load allocation and most warnings, which
 * PU-A1 builds from these steps.
 *
 * @param {object} c  RG-FEA-1 case
 * @param {object} [options]
 * @param {(view:object)=>{sectionAudit?:object, carrierAudit?:object}} [options.screens]
 *        called with each recovered state in app units (see appView in app-model.js)
 * @param {(p:{stage:string, accepted:number, theta_deg:number, payload_kN:number, cutbacks:number})=>void} [options.progress]
 *        called after each accepted step, as R10 run() reported progress
 * @param {string|null} [options.pauseAfter]  'Gravity', 'Rotation' or 'Unload'
 * @param {object|null} [options.resume]  checkpoint returned by an earlier paused run
 */
export const UBOLT_ADAPTER = Object.freeze({ id: 'fea-core-adapter-pu-a1-ubolt', version: '1.3.0', source: 'PU-A1 R10 RG-01 (3D_Converters PR460 pu-a1-r10.html; coupled and progressive seat from head beb1680; terminal biaxial screen event from head 4c66f4f)' });

const INSTALL = ['Installation', 'Tighten left', 'Tighten right'];
const SERVICE = ['Payload', 'Torque', 'Rotation', 'Unload', 'Reverse'];

/** R10 reasons(): event names for one state. `screens` are the app's audits, if given. */
function eventReasons(s, stageName, c, flexible, cfg) {
  const inst = INSTALL.includes(stageName);
  const a = c.analysis;
  const sa = s.screens?.sectionAudit;
  const ca = s.screens?.carrierAudit;
  const slipping = s.contacts.filter((x) => x.slip && x.mu > 0).length;
  const theta = s.theta * 180 / Math.PI;
  return [
    !inst && (s.seatOpen?.some(Boolean) || s.leg.some((v) => v <= a.forceTol)) ? 'seating reserve lost' : null,
    s.maxStress > cfg.materials.Sm ? 'U-bolt elastic stress criterion exceeded' : null,
    flexible && s.memberStress > cfg.materials.memberSm ? 'M1 elastic stress criterion exceeded' : null,
    [sa?.crown, sa?.thread, sa?.shank].some((v) => v?.utilization > 1) ? 'U-bolt section stress screen exceeded' : null,
    sa?.terminalBending?.some((v) => v?.utilization > 1) ? 'Conditional terminal biaxial stress screen exceeded' : null,
    flexible && sa?.net?.utilization > 1 ? 'M1 drilled net section screen exceeded' : null,
    flexible && sa?.flange?.some((v) => v.utilization > 1) ? 'Local flange-strip screen exceeded' : null,
    flexible && sa?.hardware?.some((v) => v.rows.some((r) => r.utilization > 1)) ? 'Hardware nominal screen exceeded' : null,
    ca?.local?.screenUtilization > 1 ? 'Carrier local hoop screen exceeded' : null,
    ca?.global?.combined?.utilization > 1 ? 'Carrier global elastic stress screen exceeded' : null,
    !inst && Math.abs(theta) > a.rotationLimit_deg + 1e-9 ? 'rotation criterion exceeded' : null,
    slipping > 0 ? 'first local slip' : null,
  ].filter(Boolean);
}

/** R10 run() record(): one accepted step from a state in PU-A1 units (stateView). */
function stepRecordApp(s, name) {
  const active = s.contacts.filter((x) => x.normal > 1e-8);
  const slip = active.filter((x) => x.slip);
  const sat = (group) => {
    const cap = group.reduce((z, x) => z + x.mu * x.normal, 0);
    return cap > 0 ? group.reduce((z, x) => z + Math.abs(x.tangent), 0) / cap : null;
  };
  return {
    stage: name,
    theta_deg: s.theta * 180 / Math.PI,
    tx: s.tx,
    ty: s.ty,
    payload_kN: s.payload / 1000,
    vertical_kN: s.vertical / 1000,
    appliedMoment_Nmm: s.Mext,
    commandTorque_Nmm: s.torque,
    actuator_Nmm: s.fixtureM,
    upper_Nmm: s.Mupper,
    lower_Nmm: s.Mlower,
    contact_Nmm: s.Mupper + s.Mlower,
    forceError_N: s.forceError,
    momentError_Nmm: s.momentError,
    leg_N: s.leg.slice(),
    rawLeg_N: s.rawLeg.slice(),
    seatGap_mm: s.seatGap.slice(),
    seatOpen: s.seatOpen.slice(),
    guideOffset_mm: s.guideOffset.slice(),
    guideSide: s.guideSide.slice(),
    guideForce_N: s.guideForce.slice(),
    activeSetChanges: s.activeSetChanges,
    draw_mm: s.draw.slice(),
    maxStress_MPa: s.maxStress,
    memberStress_MPa: s.memberStress,
    sectionAudit: s.sectionAudit ?? null,
    carrierAudit: s.carrierAudit ?? null,
    active: active.length,
    slipping: slip.length,
    frictionSlipping: slip.filter((x) => x.mu > 0).length,
    open: s.contacts.length - active.length,
    peakPenetration_mm: Math.max(0, ...s.contacts.map((v) => -v.gap)),
    dissipation_Nmm: s.D,
    energy_Nmm: s.elastic,
    work_Nmm: s.work,
    workUnmatchedKeys: s.workUnmatchedKeys || [],
    residual_N: s.residualMax,
    iterations: s.iterations,
    upperSaturation: sat(active.filter((x) => x.i !== 'lower')),
    lowerSaturation: sat(active.filter((x) => x.i === 'lower')),
    upperSlip: slip.some((x) => x.i !== 'lower' && x.mu > 0),
    lowerSlip: slip.some((x) => x.i === 'lower' && x.mu > 0),
    contacts: s.contacts,
    externalLoads: s.ext,
  };
}

/** One accepted fea-core step (SI state) in R10's step fields, plus the short seat summary. */
function stepRecord(s, name) {
  return { ...stepRecordApp(stateView(s), name), seatFeedback: seatFeedbackView(s.seatFeedback) };
}

function identityOf(c) {
  return { adapter: UBOLT_ADAPTER, schemaVersion: c.schemaVersion, geometry: c.geometry, materials: c.materials, contact: c.contact, analysis: c.analysis, preload: c.preload, loads: c.loads, installedState: c.portProvenance?.preloadTransfer?.installedState ?? null };
}

/** R10 run(): warnings about a transferred installation history (receipt.history, PU-A1 step fields). */
function historyWarnings(c, history, step, warnings) {
  const prior = history.map((v) => v.maxStress_MPa).filter(Number.isFinite);
  if (prior.length) {
    step.priorInstallationMaxStress_MPa = Math.max(...prior);
    if (prior.some((v) => v > c.materials.Sm)) warnings.push('Transferred installation history exceeded elastic stress criterion; continuation conditional.');
  }
  if (history.some((v) => [v.sectionAudit?.crown, v.sectionAudit?.thread, v.sectionAudit?.shank].some((z) => z?.utilization > 1))) {
    step.priorInstallationSectionExceeded = true;
    warnings.push('Transferred installation history exceeded U-bolt section stress criterion.');
  }
  if (history.some((v) => v.sectionAudit?.terminalBending?.some((z) => z?.utilization > 1))) {
    step.priorInstallationTerminalExceeded = true;
    warnings.push('Transferred installation history exceeded conditional terminal biaxial stress screen.');
  }
  if (c.materials.seatCoupling === 'Progressive inclined seat' && history.some((v) => !v.sectionAudit?.terminalBending)) warnings.push('Transferred history lacks terminal biaxial stress recovery; past local screen unassessed.');
  if (history.some((v) => !v.sectionAudit)) warnings.push('Older installation receipt lacks historical section screens; peak section stress not fully assessed.');
  for (const w of new Set(history.flatMap((v) => v.carrierAudit?.warnings || []))) warnings.push(`Transferred carrier installation path: ${w}`);
  if (history.some((v) => v.seatOpen?.some(Boolean))) warnings.push('Transferred installation history includes seating opening.');
  warnings.push('Matched installed contact state replayed; no repeat tightening. Fixed-draw equilibrium rechecked.');
}

export function runUBolt(c, options = {}) {
  const warnings = validateCase(c);
  if (warnings.length) return { status: 'Undefined FE input', warnings, steps: [] };
  const appScreens = typeof options.screens === 'function' ? options.screens : null;
  const progress = typeof options.progress === 'function' ? options.progress : null;
  const M = createUBoltModel(c, { screens: appScreens });
  const { cfg, built } = M;
  const { problem, mesh: m, mass, zero, flexible, seatCompliance } = built;
  problem.eventReasons = (s, name) => eventReasons(s, name, c, flexible, cfg);
  const a = cfg.analysis;
  const l = cfg.loads;
  const targets = cfg.preload.targets;
  if (seatCompliance) warnings.push(seatCompliance.active ? seatCompliance.scope : `Requested coupled seat unassessed: ${seatCompliance.reason} Existing axial reference retained.`);
  if (!mass.known) warnings.push('Unknown component mass omitted; gravity results conditional.');
  if (!appScreens) warnings.push('PU-A1 design screens (section, flange, hardware, carrier) not assessed in fea-core; pass them as options.screens. Path refinement used the mechanical events only.');

  let steps = [];
  let initial = zero;
  let acceptedBefore = 0;
  let replay = null;
  let replayState = null;
  const replayWarnings = [];
  const receipt = c.portProvenance?.preloadTransfer?.installedState;
  if (receipt) {
    replay = checkInstalledState(c, M, receipt);
    if (replay.ok) {
      const exact = structuredClone(replay.state);
      exact.incrementD = 0;
      exact.stage = 'Installation';
      M.commit(exact, replay.state);
      steps.push(stepRecordApp(exact, 'Installation'));
      historyWarnings(c, receipt.history || [], steps[0], replayWarnings);
      initial = M.exactState(exact);
      replayState = exact;
      acceptedBefore = 1;
      if (progress) progress({ stage: 'Installation', accepted: 1, theta_deg: steps[0].theta_deg, payload_kN: steps[0].payload_kN, cutbacks: 0 });
    } else replayWarnings.push(`Installed-state replay unavailable: ${replay.reason}; independent target-force scenario calculated instead.`);
  }
  warnings.push(...replayWarnings);

  const installBase = { install: true, angle: 0, gravity: 0, payload: 0, torque: 0, vertical: 0 };
  const small = Math.max(4, Math.ceil(a.steps / 4));
  const stages = [];
  if (!replay?.ok) {
    const seed = structuredClone(zero);
    seed.ty = Math.max(1e-8, (targets[0] + targets[1]) / cfg.contact.lowerKn / 10);
    const dr = m.R + m.d / 2 - m.r - 1e-4 * (m.R + m.d / 2);
    for (const i of m.arc) {
      const p = seed.nodes[i];
      const r = Math.hypot(p[0], p[1]);
      p[0] += dr * p[0] / r;
      p[1] += dr * p[1] / r;
    }
    if (cfg.preload.schedule === 'left-right') {
      stages.push({ name: 'Tighten left', count: small, seed, make: (u) => ({ ...installBase, targets: [targets[0] * u, 0] }) });
      stages.push({ name: 'Tighten right', count: small, make: (u) => ({ ...installBase, targets: [targets[0], targets[1] * u], lockDraw: [true, false] }) });
    } else stages.push({ name: 'Installation', count: small, seed, make: (u) => ({ ...installBase, targets: targets.map((v) => u * v) }) });
  }
  const free = l.mode === 'payload' || l.mode === 'torque';
  const base = { install: false, angle: free ? null : 0, gravity: 1, payload: 0, torque: 0, vertical: 0 };
  stages.push({ name: 'Gravity', count: small, make: (u) => ({ ...base, gravity: u, vertical: l.mode === 'payload' ? 0 : l.vertical * u }) });
  if (l.mode === 'payload') stages.push({ name: 'Payload', count: a.steps, make: (u) => ({ ...base, payload: l.payload * u }) });
  else if (l.mode === 'torque') stages.push({ name: 'Torque', count: a.steps, make: (u) => ({ ...base, vertical: l.vertical, torque: l.torque * u }) });
  else {
    const angle = a.maxAngle * (l.direction === 'negative' ? -1 : 1);
    stages.push({ name: 'Rotation', count: a.steps, make: (u) => ({ ...base, vertical: l.vertical, angle: u * angle }) });
    if (l.reverse === 'yes') {
      stages.push({ name: 'Unload', count: a.steps, make: (u) => ({ ...base, vertical: l.vertical, angle: angle * (1 - u) }) });
      stages.push({ name: 'Reverse', count: a.steps, make: (u) => ({ ...base, vertical: l.vertical, angle: -angle * u }) });
    }
  }

  let replayOut = replay ? { ok: replay.ok, reason: replay.reason ?? null, verification: replay.verification ?? null, warnings: replayWarnings.slice() } : null;
  const before = steps.length;
  const run = solveStagedPath({
    problem,
    stages,
    initial,
    settings: { maxIterations: a.iterations, forceTolerance: a.forceTol, minStep: a.minStep, eventStep: a.eventStep },
    identity: identityOf(c),
    pauseAfter: options.pauseAfter ?? null,
    resume: options.resume ?? null,
    resumableStages: ['Gravity', 'Rotation', 'Unload'],
    acceptedBefore,
    checkpointExtra: () => ({ steps, warnings, replay: replayOut }),
    onAccept: (s, stage, counts) => {
      steps.push(stepRecord(s, stage.name));
      if (progress) progress({ stage: stage.name, accepted: counts.stepCount, theta_deg: steps.at(-1).theta_deg, payload_kN: steps.at(-1).payload_kN, cutbacks: counts.cutbacks });
    },
  });
  if (options.resume) {
    if (run.resume?.ok) {
      const restored = run.resume.extra;
      steps = [...restored.steps, ...steps.slice(before)];
      warnings.splice(0, warnings.length, ...restored.warnings, 'Accepted-stage checkpoint resumed after fixed-boundary equilibrium verification.');
      replayOut = restored.replay ?? null;
    } else warnings.push(`Saved checkpoint not reused: ${run.resume?.reason}; complete fresh path calculated.`);
  }
  if (!run.ok) warnings.push(run.termination);
  const prev = run.state;
  const service = steps.filter((s) => SERVICE.includes(s.stage));
  // R10: the installed state exists once installation completed (or was replayed), even if a later stage failed.
  const installOk = !!replayOut?.ok || run.completed.includes('Installation') || run.completed.includes('Tighten right');
  const installed = installOk ? steps.filter((s) => INSTALL.includes(s.stage)).at(-1) ?? null : null;
  const firstSlip = service.find((s) => s.frictionSlipping > 0) || null;
  const operational = service.find((s) => Math.abs(s.theta_deg) >= c.analysis.rotationLimit_deg) || null;
  const peak = service.reduce((best, s) => (!best || Math.abs(s.contact_Nmm) > Math.abs(best.contact_Nmm) ? s : best), null);
  const satLimit = c.analysis.saturationLimit ?? 0.98;
  const plateauTol = (c.analysis.plateauTol_pct ?? 2) / 100;
  const span = c.analysis.plateauSpan_deg ?? 0.25;
  let gross = null;
  let window = [];
  for (const s of service) {
    const valid = s.stage === 'Rotation' && s.upperSlip && s.lowerSlip && s.upperSaturation >= satLimit && s.lowerSaturation >= satLimit;
    if (!valid) { window = []; continue; }
    window.push(s);
    while (window.length > 1) {
      const ts = window.map((q) => Math.abs(q.contact_Nmm));
      const high = Math.max(...ts);
      const low = Math.min(...ts);
      if (high > 0 && (high - low) / high <= plateauTol) break;
      window.shift();
    }
    if (window.length >= 3 && Math.abs(s.theta_deg - window[0].theta_deg) >= span) {
      gross = { start: window[0].theta_deg, end: s.theta_deg, torque_Nmm: window.reduce((v, q) => v + Math.abs(q.contact_Nmm), 0) / window.length, criteria: { satLimit, plateauTol, span } };
      break;
    }
  }
  const gravityState = steps.filter((s) => s.stage === 'Gravity').at(-1);
  const lastStep = steps.at(-1);
  let energy = null;
  if (gravityState && service.length) {
    energy = { work: lastStep.work_Nmm - gravityState.work_Nmm, recoverable: lastStep.energy_Nmm - gravityState.energy_Nmm, dissipation: lastStep.dissipation_Nmm - gravityState.dissipation_Nmm, unmatchedLoadKeys: lastStep.workUnmatchedKeys || [] };
    energy.error = energy.work - energy.recoverable - energy.dissipation;
    energy.relative = Math.abs(energy.error) / Math.max(1, Math.abs(energy.work), Math.abs(energy.recoverable) + Math.abs(energy.dissipation));
    if (energy.relative > 0.01) warnings.push('Service work/energy diagnostic mismatch exceeds 1%; refine steps/contact discretization. No result suppressed.');
  }
  if (steps.some((s) => s.seatOpen.some(Boolean))) warnings.push('Nut seating opens in the unilateral model; the separated leg transmits no axial bearing force.');
  const status = run.paused ? 'Paused at accepted stage' : run.ok ? 'Completed selected path' : 'Warning — partial equilibrium path';
  const fin = !steps.length ? null : prev === initial && replayState ? replayState : stateView(prev, seatCompliance);
  return {
    engine: { driver: PATH_DRIVER, adapter: UBOLT_ADAPTER, units: 'SI inside; results in PU-A1 units (N, mm, N*mm, MPa, kN)' },
    ...(run.checkpoint ? { checkpoint: run.checkpoint } : {}),
    ...(options.resume ? { checkpointReplay: { ok: run.resume.ok, reason: run.resume.reason, verification: run.resume.verification } } : {}),
    ...(replayOut ? { installedReplay: replayOut } : {}),
    status,
    termination: run.termination,
    paused: run.paused,
    completed: run.completed,
    screensAssessed: !!appScreens,
    warnings,
    steps,
    installed,
    firstSlip,
    operational,
    peak,
    gross,
    energy,
    cutbacks: run.cutbacks,
    preload: preloadTargets(c),
    mass: { rod_kg: mass.rod, hardware_kg: mass.hardware, plate_kg: mass.plate, member_kg: mass.member, cut_mm: mm(mass.cut), front_mm: mm(mass.front), back_mm: mm(mass.back), memberX_mm: mm(mass.memberX), known: mass.known },
    mesh: { rest: m.pts.map(pt), connectivity: m.els.map((e) => [e.i, e.j]), root_mm: mm(m.root), thread_mm: mm(m.thread), carrierR_mm: mm(m.R), guideB_mm: mm(2 * m.guide), freeCrownB_mm: mm(2 * m.r) },
    final: fin ? {
      ring: fin.ring, ring_mm: fin.ring, member: fin.member, memberElements: fin.memberElements, memberPath: fin.memberPath ?? null, memberStress_MPa: fin.memberStress, sectionAudit: fin.sectionAudit ?? null, carrierAudit: fin.carrierAudit ?? null, memberRest: M.memberRest, nodes: fin.nodes, contacts: fin.contacts, elements: fin.elements, theta: fin.theta, tx: fin.tx, ty: fin.ty, seatGap: fin.seatGap, seatOpen: fin.seatOpen, seatFeedback: seatFeedbackView(prev.seatFeedback), guideOffset: fin.guideOffset, guideSide: fin.guideSide,
    } : null,
  };
}
export { validateCase, toSI, preloadTargets } from './input.js';
export { createUBoltModel, appView } from './app-model.js';
export { installedStateSignature, installedStateReceipt, checkInstalledState } from './installed-state.js';
export { stateView, stateToSI, seatComplianceView, seatProfileView } from './views.js';
// The app's own section and lever screens call the beam kernel directly.
export { corotationalBeam2D } from '../../src/kernels/corotational-beam.js';
