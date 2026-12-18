/**
 * PU-A1 views: fea-core's SI U-bolt states in PU-A1's own units and field
 * names (mm, N, N*mm, MPa, rad), as PU-A1 R10 wrote them.
 *
 * The app keeps its design screens, audits and result tables; these views are
 * what they read. Each converter names the R10 object it reproduces
 * (3D_Converters converters/engineering-calculations/supports/pu-a1-r10.html
 * at 7673b3e). stateToSI() is the inverse for a state the app saved, such as
 * a PL installed-state receipt.
 */

export const mm = (v) => v * 1e3;
const m = (v) => v * 1e-3;
export const pt = (p) => [mm(p[0]), mm(p[1]), p[2]];
const ptSI = (p) => [m(p[0]), m(p[1]), p[2]];
const copy = (x) => (Array.isArray(x) ? x.slice() : x);

/** The rod mesh in PU-A1 units, as R10 mesh() returns it. */
export function meshView(g) {
  return {
    R: mm(g.R), d: mm(g.d), r: mm(g.r), guide: mm(g.guide), leg: mm(g.leg), root: mm(g.root), thread: mm(g.thread),
    pts: g.pts.map(pt), arc: g.arc.slice(), weights: g.weights.map(mm),
    els: g.els.map((e) => ({ i: e.i, j: e.j, L: mm(e.L), phi: e.phi, d: mm(e.d), A: e.A * 1e6, I: e.I * 1e12, E: e.E / 1e6 })),
  };
}

export function contactView(v) {
  return { i: v.i, gap: mm(v.gap), rigidGap: mm(v.rigidGap), carrierRadial_mm: mm(v.carrierRadial), normal: v.normal, tangent: v.tangent, slip: v.slip, open: v.open, x: mm(v.x), y: mm(v.y), ds: mm(v.ds), mu: v.mu };
}

export function elementView(e) {
  return { i: e.i, j: e.j, N: e.N, V: e.V, M1: mm(e.M1), M2: mm(e.M2), stress: e.stress / 1e6, ...(e.diameter !== undefined ? { diameter: mm(e.diameter) } : {}) };
}

const loadView = (e) => ({ p: e.p.map(mm), F: e.F.slice(), key: e.key });
const loadSI = (e) => ({ p: e.p.map(m), F: e.F.slice(), key: e.key });

/** R10 memberEquilibriumAudit() result (schema member-local-equilibrium-1). */
export function memberPathView(p) {
  if (!p) return null;
  return {
    schema: 'member-local-equilibrium-1',
    nodes: p.nodes.map(pt),
    referenceIndex: p.referenceIndex,
    loads: p.loads.map((x) => ({ node: x.node, key: x.key, force_N: x.force.slice(), moment_Nmm: mm(x.moment) })),
    elements: p.elements.map(elementView),
    residuals: p.residuals.map((r) => [r[0], r[1], mm(r[2])]),
    maxFreeForce_N: p.maxFreeForce,
    maxFreeMoment_Nmm: mm(p.maxFreeMoment),
    referenceAction_N_Nmm: p.referenceAction ? [p.referenceAction[0], p.referenceAction[1], mm(p.referenceAction[2])] : null,
    scope: 'Local M1 free-node force/moment residual; centre action is the generalized kinematic reference reaction, not a separate physical support. Nut and guide transfer remains planar force-only.',
  };
}

/** R10 seatAxialCompliance() result. */
export function seatComplianceView(sc) {
  if (!sc) return null;
  if (!sc.active) return { active: false, reason: sc.reason };
  const s = sc.seat;
  return {
    active: true,
    ...(sc.progressive ? { progressive: true, initialTilt_rad: sc.initialTilt.slice() } : {}),
    compliance_mm_N: mm(sc.compliance),
    unitEnergy_Nmm: mm(sc.unitEnergy),
    unitMoment_Nmm: mm(sc.unitMoment),
    unitApproach_mm: mm(sc.unitApproach),
    unitStripDeflection_mm: mm(sc.unitStripDeflection),
    unitContactFraction: sc.unitContactFraction,
    EI_Nmm2: s.EI * 1e6,
    lever_mm: mm(s.lever),
    ri_mm: mm(s.innerRadius),
    ro_mm: mm(s.outerRadius),
    rodRotationalK_Nmm_rad: mm(s.rodRotationalStiffness),
    seatK_N_mm3: s.foundationModulus * 1e-9,
    scope: sc.scope,
  };
}

/** R10 progressiveSeatProfile() result. */
export function seatProfileView(z) {
  return {
    force_N: z.force,
    moment_Nmm: mm(z.moment),
    relativeTilt_rad: z.relativeTilt,
    flangeSlope_rad: z.flangeSlope,
    rodSlope_rad: z.rodSlope,
    contactFraction: z.contactFraction,
    contactArea_mm2: z.contactArea * 1e6,
    fullContact: z.fullContact,
    minPressure_MPa: z.minPressure / 1e6,
    maxPressure_MPa: z.maxPressure / 1e6,
    displacement_mm: mm(z.displacement),
    energy_Nmm: mm(z.energy),
    tangent_mm_N: z.tangent === null ? null : mm(z.tangent),
    forceResidual_N: z.forceResidual,
    angleResidual_rad: z.angleResidual,
    flangeK_Nmm_rad: mm(z.flangeStiffness),
    enteredK_Nmm_rad: mm(z.rodRotationalStiffness),
    seatK_N_mm3: z.foundationModulus * 1e-9,
  };
}

/**
 * R10 sectionAudit.seatFeedback: the seat law (seatComplianceView) with this
 * state's seat displacement, force and energy, and for the progressive seat
 * the per-leg profiles and compatibility errors. null without a coupled seat.
 */
export function seatFeedbackR10(f, sc) {
  if (!f) return null;
  const law = seatComplianceView(sc);
  if (!f.active) return law;
  const out = { ...law, displacement_mm: f.displacement.map(mm), force_N: f.force.slice(), energy_Nmm: mm(f.energy) };
  if (!f.progressive) return out;
  return {
    ...out,
    profiles: f.profiles.map(seatProfileView),
    force_N: f.force.slice(),
    energy_Nmm: mm(f.energy),
    compatibilityError_mm: f.compatibilityError.map(mm),
    forceError_N: f.forceError.slice(),
  };
}

/** The short seat summary fea-core steps carry (PU-A1 shadow parity reads it). */
export function seatFeedbackView(f) {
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

/** R10 carrierAudit.feedback for the reduced ring; null when no ring is selected. */
export function ringFeedbackView(rf, harmonics, contacts) {
  if (!rf) return null;
  if (!rf.active) return { active: false, reason: rf.reason };
  return {
    active: true,
    modeAmplitudes_mm: rf.modeAmplitudes.map(mm),
    harmonics,
    maxModalResidual_N: rf.maxModalResidual,
    strainEnergy_Nmm: mm(rf.strainEnergy),
    peakContactRadial_mm: Math.max(0, ...contacts.map((v) => Math.abs(mm(v.carrierRadial)))),
  };
}

const STATE_SCALARS_MM = ['tx', 'ty', 'D', 'work', 'energy', 'elastic', 'incrementD', 'fixtureM', 'Mupper', 'Mlower', 'Mext', 'momentError', 'torque'];
const STATE_ARRAYS_MM = ['ring', 'draw', 'seatGap', 'guideOffset', 'seatFlex'];
const STATE_KEEP = ['theta', 'seatOpen', 'guideSide', 't', 'gravity', 'payload', 'vertical', 'leg', 'rawLeg', 'guideForce', 'fixtureF', 'Fext', 'contactF', 'forceError', 'workUnmatchedKeys', 'residualMax', 'iterations', 'activeSetChanges', 'stage'];

/**
 * A fea-core U-bolt state as R10 model.solve()/commit() returned it (mm, N,
 * N*mm, MPa). Fields a state does not carry are left out.
 */
export function stateView(s, sc = null) {
  const v = {};
  if (s.nodes) v.nodes = s.nodes.map(pt);
  if (s.member) v.member = s.member.map(pt);
  for (const k of STATE_SCALARS_MM) if (typeof s[k] === 'number') v[k] = mm(s[k]);
  for (const k of STATE_ARRAYS_MM) if (Array.isArray(s[k])) v[k] = s[k].map(mm);
  for (const k of STATE_KEEP) if (s[k] !== undefined) v[k] = copy(s[k]);
  if (s.contacts) v.contacts = s.contacts.map(contactView);
  if (s.elements) v.elements = s.elements.map(elementView);
  if (s.memberElements) v.memberElements = s.memberElements.map(elementView);
  if (typeof s.memberStress === 'number') v.memberStress = s.memberStress / 1e6;
  if (typeof s.maxStress === 'number') v.maxStress = s.maxStress / 1e6;
  if (s.memberPath !== undefined) v.memberPath = memberPathView(s.memberPath);
  if (s.ext) v.ext = s.ext.map(loadView);
  if (s.workPoints) v.workPoints = s.workPoints.map(loadView);
  if (s.seatFeedback !== undefined) v.seatFeedback = seatFeedbackR10(s.seatFeedback, sc);
  if (s.screens) {
    if (s.screens.sectionAudit !== undefined) v.sectionAudit = s.screens.sectionAudit;
    if (s.screens.carrierAudit !== undefined) v.carrierAudit = s.screens.carrierAudit;
  }
  return v;
}

/**
 * The SI state fea-core continues from, read from a state in PU-A1 units
 * (for example the state in a PL installed-state receipt, or a seed the app
 * edited). Only the fields the U-bolt model reads from a previous state or a
 * seed are converted.
 */
export function stateToSI(v) {
  const s = {};
  if (v.nodes) s.nodes = v.nodes.map(ptSI);
  if (v.member) s.member = v.member.map(ptSI);
  for (const k of STATE_SCALARS_MM) if (typeof v[k] === 'number') s[k] = m(v[k]);
  for (const k of STATE_ARRAYS_MM) if (Array.isArray(v[k])) s[k] = v[k].map(m);
  for (const k of STATE_KEEP) if (v[k] !== undefined) s[k] = copy(v[k]);
  if (v.ext) s.ext = v.ext.map(loadSI);
  if (v.workPoints) s.workPoints = v.workPoints.map(loadSI);
  return s;
}

/** An R10 path stage (N, N*mm, mm, rad) in fea-core SI. */
export function stageToSI(stage) {
  const s = { ...stage };
  if (typeof stage.torque === 'number') s.torque = m(stage.torque);
  if (Array.isArray(stage.prescribedDraw)) s.prescribedDraw = stage.prescribedDraw.map((v) => (v == null ? v : m(v)));
  if (Array.isArray(stage.targets)) s.targets = stage.targets.slice();
  if (Array.isArray(stage.lockDraw)) s.lockDraw = stage.lockDraw.slice();
  return s;
}
