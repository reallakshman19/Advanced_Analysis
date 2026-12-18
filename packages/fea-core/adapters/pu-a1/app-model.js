import { solveActiveSet } from '../../src/nonlinear/path-driver.js';
import { progressiveSeatProfile } from '../../src/kernels/seat-compliance.js';
import { toSI } from './input.js';
import { buildUboltProblem } from './ubolt-model.js';
import { meshView, pt, stateView, stateToSI, stageToSI, seatComplianceView, seatProfileView, ringFeedbackView, contactView, elementView, seatFeedbackR10, mm } from './views.js';

/**
 * The PU-A1 U-bolt model in PU-A1's own units, for app code that drives its
 * own load path (the PL coupled installation, PL inverse correction and the
 * installed-state replay).
 *
 * Replaces R10 RGSolver.model(c) (3D_Converters pu-a1-r10.html at 7673b3e)
 * with the same calls: solve(stage, prev, seed) solves one load level with
 * fea-core's active-set Newton and returns the recovered state in mm, N,
 * N*mm and MPa, or { failed, error }; commit(state, prev) adds the
 * accumulated work, dissipation and energy. Stages are R10's: install,
 * angle (rad), gravity (fraction), payload (N), torque (N*mm), vertical (N),
 * targets (N), lockDraw, and prescribedDraw (mm) for a locked draw held at a
 * prescribed value.
 *
 * States returned here keep their exact SI state alongside (not as a
 * property, so structuredClone and JSON drop it). A state the app built or
 * edited itself, such as a seed or a saved receipt state, is read back from
 * its PU-A1 fields.
 *
 * @param {object} c  RG-FEA-1 case
 * @param {object} [options]
 * @param {(view:object)=>{sectionAudit?:object, carrierAudit?:object}} [options.screens]
 *        the app's design screens, called with each recovered state (see appView)
 */
export function createUBoltModel(c, options = {}) {
  const cfg = toSI(c);
  const appScreens = typeof options.screens === 'function' ? options.screens : null;
  const built = buildUboltProblem(cfg, appScreens ? { screens: (s, ctx) => appScreens(appView(s, ctx, c, built)) } : {});
  const { problem, mesh, zero, memberRest, seatCompliance, ring } = built;
  const settings = { maxIterations: cfg.analysis.iterations, forceTolerance: cfg.analysis.forceTol, minStep: cfg.analysis.minStep, eventStep: cfg.analysis.eventStep };
  const exact = new WeakMap();
  const view = (s) => {
    const v = stateView(s, seatCompliance);
    exact.set(v, s);
    return v;
  };
  const si = (v) => (v ? exact.get(v) ?? stateToSI(v) : v);
  const appZero = view(zero);

  return {
    cfg,
    built,
    m: meshView(mesh),
    zero: appZero,
    memberRest: memberRest.map(pt),
    ringActive: ring.ok,
    seatCompliance: seatComplianceView(seatCompliance),
    /** R10 progressiveSeatProfile(P, seatCompliance, j) for leg j at axial force P (N). */
    seatProfile(P, j) {
      if (!seatCompliance?.active || !seatCompliance.progressive) return null;
      return seatProfileView(progressiveSeatProfile(P, seatCompliance.seat, seatCompliance.initialTilt[j]));
    },
    solve(stage, prev, seed = null) {
      const r = solveActiveSet(problem, stageToSI(stage), si(prev), seed ? si(seed) : null, settings);
      if (r.failed) return { failed: true, error: r.error, iterations: r.iterations, reason: r.reason, stage: r.stage };
      return view(r);
    },
    commit(s, prev) {
      const state = si(s);
      problem.commit(state, si(prev));
      const v = stateView(state, seatCompliance);
      for (const k of ['D', 'work', 'energy', 'workUnmatchedKeys']) s[k] = v[k];
      exact.set(s, state);
      return s;
    },
    /** The SI state behind a state returned here (or read from its PU-A1 fields). */
    exactState: si,
  };
}

/**
 * The state PU-A1's design screens read (R10 sectionChecks and carrierAudit
 * inputs), in PU-A1 units. Besides the state's own fields it carries the
 * rod mesh, member rest positions, the seat law, its progressive profiles and
 * the R10-format seat and ring feedback, so the app can complete
 * sectionAudit and carrierAudit as R10 model.solve() did.
 */
export function appView(s, ctx, c, built) {
  const sc = built?.seatCompliance ?? null;
  const seatFeedback = s.seatFeedback ? seatFeedbackR10(s.seatFeedback, sc) : null;
  return {
    nodes: s.nodes.map(pt),
    member: s.member.map(pt),
    tx: mm(s.tx),
    ty: mm(s.ty),
    theta: s.theta,
    draw: s.draw.map(mm),
    seatGap: s.seatGap.map(mm),
    guideOffset: s.guideOffset.map(mm),
    seatFlex: (s.seatFlex || [0, 0]).map(mm),
    ring: (s.ring || []).map(mm),
    seatOpen: s.seatOpen.slice(),
    guideSide: s.guideSide.slice(),
    leg: s.leg.slice(),
    rawLeg: s.rawLeg.slice(),
    guideForce: s.guideForce.slice(),
    elements: s.elements.map(elementView),
    memberElements: s.memberElements.map(elementView),
    contacts: s.contacts.map(contactView),
    memberRest: ctx.memberRest.map(pt),
    ends: ctx.ends.slice(),
    mesh: meshView(ctx.mesh),
    seatCompliance: seatComplianceView(sc),
    seatFeedback,
    seatProfiles: seatFeedback?.profiles ?? null,
    ringFeedback: ringFeedbackView(s.ringFeedback, c?.geometry?.carrierHarmonics, s.contacts),
  };
}
