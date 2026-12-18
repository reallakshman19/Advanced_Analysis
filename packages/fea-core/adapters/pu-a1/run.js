import { solveStagedPath, PATH_DRIVER } from '../../src/nonlinear/path-driver.js';
import { validateCase, toSI, preloadTargets } from './input.js';
import { buildUboltProblem } from './ubolt-model.js';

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
 * The installed-state replay receipt (portProvenance) is not supported; a
 * case that carries one gets the independent target-force path, as R10 does
 * when that replay is unavailable.
 *
 * @param {object} c  RG-FEA-1 case
 * @param {object} [options]
 * @param {(view:object)=>{sectionAudit?:object, carrierAudit?:object}} [options.screens]
 *        called with each recovered state in app units (mm, N, N*mm, MPa)
 * @param {string|null} [options.pauseAfter]  'Gravity', 'Rotation' or 'Unload'
 * @param {object|null} [options.resume]  checkpoint returned by an earlier paused run
 */
export const UBOLT_ADAPTER = Object.freeze({ id: 'fea-core-adapter-pu-a1-ubolt', version: '1.2.0', source: 'PU-A1 R10 RG-01 (3D_Converters PR460 pu-a1-r10.html; coupled and progressive seat from head beb1680; terminal biaxial screen event from head 4c66f4f)' });

const INSTALL = ['Installation', 'Tighten left', 'Tighten right'];
const SERVICE = ['Payload', 'Torque', 'Rotation', 'Unload', 'Reverse'];
const mm = (v) => v * 1e3;
const pt = (p) => [mm(p[0]), mm(p[1]), p[2]];

function appView(s, ctx) {
  const el = (e) => ({ ...e, N: e.N, V: e.V, M1: mm(e.M1), M2: mm(e.M2), stress: e.stress / 1e6, ...(e.diameter !== undefined ? { diameter: mm(e.diameter) } : {}) });
  return {
    nodes: s.nodes.map(pt),
    member: s.member.map(pt),
    tx: mm(s.tx),
    ty: mm(s.ty),
    theta: s.theta,
    draw: s.draw.map(mm),
    seatGap: s.seatGap.map(mm),
    guideOffset: s.guideOffset.map(mm),
    seatOpen: s.seatOpen.slice(),
    guideSide: s.guideSide.slice(),
    leg: s.leg.slice(),
    rawLeg: s.rawLeg.slice(),
    guideForce: s.guideForce.slice(),
    elements: s.elements.map(el),
    memberElements: s.memberElements.map(el),
    contacts: s.contacts.map(contactView),
    memberRest: ctx.memberRest.map(pt),
    ends: ctx.ends.slice(),
    mesh: meshView(ctx.mesh),
    seatProfiles: seatProfilesView(s.seatFeedback),
  };
}

/** Progressive seat profiles as R10 passes them to sectionChecks (mm units); null otherwise. */
function seatProfilesView(f) {
  if (!f?.active || !f.progressive) return null;
  return f.profiles.map((z) => ({ moment_Nmm: mm(z.moment), contactFraction: z.contactFraction }));
}

/** The rod mesh in PU-A1 units, as R10 mesh() returns it. */
function meshView(m) {
  return {
    R: mm(m.R), d: mm(m.d), r: mm(m.r), guide: mm(m.guide), leg: mm(m.leg), root: mm(m.root), thread: mm(m.thread),
    pts: m.pts.map(pt), arc: m.arc.slice(), weights: m.weights.map(mm),
    els: m.els.map((e) => ({ i: e.i, j: e.j, L: mm(e.L), phi: e.phi, d: mm(e.d), A: e.A * 1e6, I: e.I * 1e12, E: e.E / 1e6 })),
  };
}

function contactView(v) {
  return { i: v.i, gap: mm(v.gap), rigidGap: mm(v.rigidGap), carrierRadial_mm: mm(v.carrierRadial), normal: v.normal, tangent: v.tangent, slip: v.slip, open: v.open, x: mm(v.x), y: mm(v.y), ds: mm(v.ds), mu: v.mu };
}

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

/** R10 sectionAudit.seatFeedback in PU-A1 units (mm, N, N*mm); null without a coupled seat. */
function seatFeedbackView(f) {
  if (!f) return null;
  if (!f.active) return { active: false, reason: f.reason };
  const view = { active: true, progressive: f.progressive, compliance_mm_N: mm(f.compliance), displacement_mm: f.displacement.map(mm), force_N: f.force.slice(), energy_Nmm: mm(f.energy) };
  if (!f.progressive) return view;
  return {
    ...view,
    contactFraction: f.profiles.map((z) => z.contactFraction),
    moment_Nmm: f.profiles.map((z) => mm(z.moment)),
    compatibilityError_mm: f.compatibilityError.map(mm),
    forceError_N: f.forceError.slice(),
  };
}

function stepRecord(s, name) {
  const active = s.contacts.filter((x) => x.normal > 1e-8);
  const slip = active.filter((x) => x.slip);
  const sat = (group) => {
    const cap = group.reduce((z, x) => z + x.mu * x.normal, 0);
    return cap > 0 ? group.reduce((z, x) => z + Math.abs(x.tangent), 0) / cap : null;
  };
  return {
    stage: name,
    theta_deg: s.theta * 180 / Math.PI,
    tx: mm(s.tx),
    ty: mm(s.ty),
    payload_kN: s.payload / 1000,
    vertical_kN: s.vertical / 1000,
    appliedMoment_Nmm: mm(s.Mext),
    commandTorque_Nmm: mm(s.torque),
    actuator_Nmm: mm(s.fixtureM),
    upper_Nmm: mm(s.Mupper),
    lower_Nmm: mm(s.Mlower),
    contact_Nmm: mm(s.Mupper + s.Mlower),
    forceError_N: s.forceError,
    momentError_Nmm: mm(s.momentError),
    leg_N: s.leg.slice(),
    rawLeg_N: s.rawLeg.slice(),
    seatGap_mm: s.seatGap.map(mm),
    seatOpen: s.seatOpen.slice(),
    guideOffset_mm: s.guideOffset.map(mm),
    guideSide: s.guideSide.slice(),
    guideForce_N: s.guideForce.slice(),
    activeSetChanges: s.activeSetChanges,
    draw_mm: s.draw.map(mm),
    maxStress_MPa: s.maxStress / 1e6,
    memberStress_MPa: s.memberStress / 1e6,
    sectionAudit: s.screens?.sectionAudit ?? null,
    carrierAudit: s.screens?.carrierAudit ?? null,
    seatFeedback: seatFeedbackView(s.seatFeedback),
    active: active.length,
    slipping: slip.length,
    frictionSlipping: slip.filter((x) => x.mu > 0).length,
    open: s.contacts.length - active.length,
    peakPenetration_mm: mm(Math.max(0, ...s.contacts.map((v) => -v.gap))),
    dissipation_Nmm: mm(s.D),
    energy_Nmm: mm(s.elastic),
    work_Nmm: mm(s.work),
    workUnmatchedKeys: s.workUnmatchedKeys || [],
    residual_N: s.residualMax,
    iterations: s.iterations,
    upperSaturation: sat(active.filter((x) => x.i !== 'lower')),
    lowerSaturation: sat(active.filter((x) => x.i === 'lower')),
    upperSlip: slip.some((x) => x.i !== 'lower' && x.mu > 0),
    lowerSlip: slip.some((x) => x.i === 'lower' && x.mu > 0),
    contacts: s.contacts.map(contactView),
    externalLoads: s.ext.map((e) => ({ p: e.p.map(mm), F: e.F.slice(), key: e.key })),
  };
}

function identityOf(c) {
  return { adapter: UBOLT_ADAPTER, schemaVersion: c.schemaVersion, geometry: c.geometry, materials: c.materials, contact: c.contact, analysis: c.analysis, preload: c.preload, loads: c.loads };
}

export function runUBolt(c, options = {}) {
  const warnings = validateCase(c);
  if (warnings.length) return { status: 'Undefined FE input', warnings, steps: [] };
  const cfg = toSI(c);
  const appScreens = typeof options.screens === 'function' ? options.screens : null;
  let ctxRef = null;
  const built = buildUboltProblem(cfg, appScreens ? { screens: (s, ctx) => { ctxRef = ctx; return appScreens(appView(s, ctx)); } } : {});
  const { problem, mesh: m, mass, zero, flexible, seatCompliance } = built;
  problem.eventReasons = (s, name) => eventReasons(s, name, c, flexible, cfg);
  const a = cfg.analysis;
  const l = cfg.loads;
  const targets = cfg.preload.targets;
  if (seatCompliance) warnings.push(seatCompliance.active ? seatCompliance.scope : `Requested coupled seat unassessed: ${seatCompliance.reason} Existing axial reference retained.`);
  if (!mass.known) warnings.push('Unknown component mass omitted; gravity results conditional.');
  if (!appScreens) warnings.push('PU-A1 design screens (section, flange, hardware, carrier) not assessed in fea-core; pass them as options.screens. Path refinement used the mechanical events only.');
  if (c.portProvenance?.preloadTransfer?.installedState) warnings.push('Installed-state replay is not supported by the fea-core adapter; independent target-force scenario calculated instead.');

  const seed = structuredClone(zero);
  seed.ty = Math.max(1e-8, (targets[0] + targets[1]) / cfg.contact.lowerKn / 10);
  const dr = m.R + m.d / 2 - m.r - 1e-4 * (m.R + m.d / 2);
  for (const i of m.arc) {
    const p = seed.nodes[i];
    const r = Math.hypot(p[0], p[1]);
    p[0] += dr * p[0] / r;
    p[1] += dr * p[1] / r;
  }
  const installBase = { install: true, angle: 0, gravity: 0, payload: 0, torque: 0, vertical: 0 };
  const small = Math.max(4, Math.ceil(a.steps / 4));
  const stages = [];
  if (cfg.preload.schedule === 'left-right') {
    stages.push({ name: 'Tighten left', count: small, seed, make: (u) => ({ ...installBase, targets: [targets[0] * u, 0] }) });
    stages.push({ name: 'Tighten right', count: small, make: (u) => ({ ...installBase, targets: [targets[0], targets[1] * u], lockDraw: [true, false] }) });
  } else stages.push({ name: 'Installation', count: small, seed, make: (u) => ({ ...installBase, targets: targets.map((v) => u * v) }) });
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

  let steps = [];
  const run = solveStagedPath({
    problem,
    stages,
    initial: zero,
    settings: { maxIterations: a.iterations, forceTolerance: a.forceTol, minStep: a.minStep, eventStep: a.eventStep },
    identity: identityOf(c),
    pauseAfter: options.pauseAfter ?? null,
    resume: options.resume ?? null,
    resumableStages: ['Gravity', 'Rotation', 'Unload'],
    checkpointExtra: () => ({ steps, warnings }),
    onAccept: (s, stage) => { steps.push(stepRecord(s, stage.name)); },
  });
  if (options.resume) {
    if (run.resume?.ok) {
      const restored = run.resume.extra;
      steps = [...restored.steps, ...steps];
      warnings.splice(0, warnings.length, ...restored.warnings, 'Accepted-stage checkpoint resumed after fixed-boundary equilibrium verification.');
    } else warnings.push(`Saved checkpoint not reused: ${run.resume?.reason}; complete fresh path calculated.`);
  }
  if (!run.ok) warnings.push(run.termination);
  const prev = run.state;
  const service = steps.filter((s) => SERVICE.includes(s.stage));
  const installed = steps.filter((s) => INSTALL.includes(s.stage)).at(-1) ?? null;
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
  const memberPath = prev.memberPath ? {
    nodes: prev.memberPath.nodes.map(pt),
    referenceIndex: prev.memberPath.referenceIndex,
    loads: prev.memberPath.loads.map((x) => ({ node: x.node, key: x.key, force_N: x.force.slice(), moment_Nmm: mm(x.moment) })),
    elements: prev.memberPath.elements.map((e) => ({ i: e.i, j: e.j, N: e.N, V: e.V, M1: mm(e.M1), M2: mm(e.M2), stress: e.stress / 1e6 })),
    residuals: prev.memberPath.residuals.map((r) => [r[0], r[1], mm(r[2])]),
    maxFreeForce_N: prev.memberPath.maxFreeForce,
    maxFreeMoment_Nmm: mm(prev.memberPath.maxFreeMoment),
  } : null;
  void ctxRef;
  return {
    engine: { driver: PATH_DRIVER, adapter: UBOLT_ADAPTER, units: 'SI inside; results in PU-A1 units (N, mm, N*mm, MPa, kN)' },
    ...(run.checkpoint ? { checkpoint: run.checkpoint } : {}),
    ...(options.resume ? { checkpointReplay: { ok: run.resume.ok, reason: run.resume.reason, verification: run.resume.verification } } : {}),
    status,
    termination: run.termination,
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
    mass: { rod_kg: mass.rod, hardware_kg: mass.hardware, plate_kg: mass.plate, member_kg: mass.member, cut_mm: mm(mass.cut), front_mm: mm(mass.front), back_mm: mm(mass.back), known: mass.known },
    mesh: { rest: m.pts.map(pt), connectivity: m.els.map((e) => [e.i, e.j]), root_mm: mm(m.root), thread_mm: mm(m.thread), carrierR_mm: mm(m.R), guideB_mm: mm(2 * m.guide), freeCrownB_mm: mm(2 * m.r) },
    final: steps.length ? {
      nodes: prev.nodes.map(pt), member: prev.member.map(pt), ring_mm: prev.ring.map(mm), memberPath, memberStress_MPa: prev.memberStress / 1e6, theta: prev.theta, tx: mm(prev.tx), ty: mm(prev.ty), seatGap: prev.seatGap.map(mm), seatOpen: prev.seatOpen, seatFeedback: seatFeedbackView(prev.seatFeedback), guideOffset: prev.guideOffset.map(mm), guideSide: prev.guideSide, contacts: prev.contacts.map(contactView),
    } : null,
  };
}
export { validateCase, toSI, preloadTargets } from './input.js';
