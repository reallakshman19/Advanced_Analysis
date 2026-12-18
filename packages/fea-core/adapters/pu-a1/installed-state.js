import { preloadTargets } from './input.js';

/**
 * PU-A1 installed-state transfer (schema PL-installed-state-1).
 *
 * PU-A1's PL tab tightens the U-bolt along its own coupled installation
 * path and hands the installed contact state to the RG tab, which continues
 * from it instead of tightening again. This is R10 PLReplay (3D_Converters
 * pu-a1-r10.html at 7673b3e, pl-coupled-source and rg-worker-source): the
 * same identity signature, the same receipt, and the same fixed-draw
 * equilibrium check with the same tolerances, solved by fea-core through
 * createUBoltModel(). Receipts written by R10 are read unchanged.
 */
const stable = (x) => (Array.isArray(x) ? x.map(stable) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, stable(x[k])])) : x);

/** The case data an installed state depends on. */
export function installedStateSignature(c) {
  return JSON.stringify(stable({
    geometry: Object.fromEntries(Object.entries(c.geometry).filter(([k, v]) => k !== 'guide_B_mm' || v != null)),
    materials: Object.fromEntries(Object.entries(c.materials).filter(([k, v]) => k !== 'transverseSeatK' || v != null)),
    contact: c.contact,
    segments: c.analysis.segments,
    installFriction: c.preload.installFriction,
    ...(c.geometry.memberModel === 'Flexible beam' ? { memberLoadNodes: c.loads.positions.filter((v, i) => c.loads.weights[i] > 0 && Number.isFinite(v)).filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b) } : {}),
  }));
}

/** Receipt for an installed state `s` (PU-A1 units) and its accepted installation history. */
export function installedStateReceipt(c, s, history = []) {
  return { schema: 'PL-installed-state-1', signature: installedStateSignature(c), installFriction: c.preload.installFriction, state: structuredClone(s), forces: s.leg.slice(), history: structuredClone(history) };
}

const finiteList = (x, n) => Array.isArray(x) && (n === undefined || x.length === n) && x.every(Number.isFinite);

/**
 * Check a receipt against the case and re-solve it at fixed draw.
 *
 * @param {object} c  RG-FEA-1 case
 * @param {object} M  createUBoltModel(c, ...) for the same case
 * @param {object} r  PL-installed-state-1 receipt
 * @returns {{ok:false, reason:string}|{ok:true, state:object, verification:object}}
 *   state is the saved state with this model's design screens, member stress
 *   and work points.
 */
export function checkInstalledState(c, M, r) {
  if (!r) return { ok: false, reason: 'No installed-state receipt' };
  if (r.schema !== 'PL-installed-state-1' || r.signature !== installedStateSignature(c)) return { ok: false, reason: 'Geometry/material/contact/mesh or installation friction changed' };
  const s = r.state;
  const tol = c.analysis.forceTol;
  const targets = preloadTargets(c).targets;
  if (M.seatCompliance?.active && !finiteList(s?.seatFlex, 2)) return { ok: false, reason: 'Missing coupled seat axial coordinates' };
  if (M.ringActive && !finiteList(s?.ring, M.zero.ring.length)) return { ok: false, reason: 'Missing coupled carrier ring installed coordinates' };
  if (c.geometry.memberModel === 'Flexible beam' && (!Array.isArray(s?.member) || s.member.length !== M.memberRest?.length || !s.member.every((p) => p.length === 3 && p.every(Number.isFinite)))) return { ok: false, reason: 'Missing flexible M1 installed coordinates' };
  if (!s || !Array.isArray(s.nodes) || s.nodes.length !== M.m.pts.length || !Array.isArray(s.t) || s.t.length !== s.nodes.length + 1 || !s.nodes.every((p) => p.length === 3 && p.every(Number.isFinite)) || !s.t.every(Number.isFinite) || !['tx', 'ty', 'theta', 'D', 'work', 'energy'].every((k) => Number.isFinite(s[k])) || !['draw', 'leg', 'seatGap', 'guideOffset'].every((k) => finiteList(s[k], 2)) || !Array.isArray(s.contacts) || !s.contacts.every((v) => Number.isFinite(v.normal) && Number.isFinite(v.tangent))) return { ok: false, reason: 'Incomplete or invalid installed state' };
  if (!targets.every((v, i) => Math.abs(v - s.leg[i]) <= 1e-7) || c.preload.schedule !== 'simultaneous' || s.gravity !== 0 || s.payload !== 0 || s.torque !== 0 || s.vertical !== 0 || s.theta !== 0 || s.tx !== 0) return { ok: false, reason: 'Preload targets or installation boundary changed' };
  const verify = M.solve({ install: true, angle: 0, gravity: 0, payload: 0, torque: 0, vertical: 0, targets: [0, 0], lockDraw: [true, true], prescribedDraw: s.draw, name: 'Installation' }, s);
  if (verify.failed) return { ok: false, reason: 'Fixed-draw equilibrium verification unresolved' };
  const max = (a, b) => Math.max(0, ...a.map((v, i) => Math.abs(v - b[i])));
  const node = Math.max(max(s.nodes.flat(), verify.nodes.flat()), c.geometry.memberModel === 'Flexible beam' ? max(s.member.flat(), verify.member.flat()) : 0, M.ringActive ? max(s.ring, verify.ring) : 0, M.seatCompliance?.active ? max(s.seatFlex, verify.seatFlex) : 0);
  const friction = max(s.t, verify.t);
  const force = max(s.leg, verify.leg);
  const stress = Math.abs(s.maxStress - verify.maxStress);
  const contact = max(s.contacts.flatMap((v) => [v.normal, v.tangent, v.gap]), verify.contacts.flatMap((v) => [v.normal, v.tangent, v.gap]));
  const limit = Math.max(tol, 1e-7);
  if (![node, friction, force, stress, contact].every(Number.isFinite) || node > 1e-7 || friction > limit || force > limit || stress > limit || contact > limit || JSON.stringify(s.seatOpen) !== JSON.stringify(verify.seatOpen) || JSON.stringify(s.guideSide) !== JSON.stringify(verify.guideSide)) return { ok: false, reason: 'State changed during equilibrium verification', node, friction, force, stress, contact };
  return {
    ok: true,
    state: { ...structuredClone(s), sectionAudit: verify.sectionAudit, carrierAudit: verify.carrierAudit, memberStress: verify.memberStress, workPoints: verify.workPoints },
    verification: { node_mm: node, friction_N: friction, force_N: force, stress_MPa: stress, contactDelta: contact, residual_N: verify.residualMax },
  };
}
