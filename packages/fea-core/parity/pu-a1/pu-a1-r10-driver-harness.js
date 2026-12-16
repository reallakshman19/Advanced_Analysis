/**
 * Test-only harness. NOT part of fea-core.
 *
 * PU-A1 R10's nonlinear solution logic, run on a small collinear plane frame
 * on frictional penalty contacts and one-way seats, in PU-A1's units (N, mm).
 * fea-core's tests solve the same model with the fea-core driver in SI and
 * compare every accepted step.
 *
 * Source: GitHub reallakshman19/3D_Converters PR460 head
 * c1db8c89df0f717bbe82d65a8cd04dc8d03f0511,
 * converters/engineering-calculations/supports/pu-a1-r10.html
 * (git blob c9504b926ee08fdafeea517538d1477097079e30).
 *
 *  - `coulomb` is copied verbatim from line 1332 (only `export` added).
 *  - `beamK` and `linear` come from the phase 1 oracle (copied verbatim there).
 *  - `tangent`, `solveActive`, `solve` and `path` follow lines 1766-1790
 *    and the path() function of run(): forward-difference tangent with
 *    h = 1e-6 * max(1, |q| / 100), max-abs residual, Newton with the
 *    14-fraction backtracking rule, active-set loop with JSON-key cycle
 *    detection and a budget of 20, load stepping with halving on failure,
 *    growth 1.5 capped at 1/count, and event refinement on new 'reasons'.
 *    Adapted: the U-bolt layout/pack/unpack/evaluate are replaced by this
 *    frame model; tangent columns are perturbed one at a time instead of by
 *    tangentPlan colouring; the 'reasons' are contact slip, contact opening
 *    and seat opening; the guide and installation branches are left out.
 */
import { beamK, linear } from './pu-a1-r10-oracle.js';

/* COMMON-FEA:coulomb:BEGIN */
export function coulomb(g,ds,prev,kn,kt,mu){const p=Math.max(0,-kn*g),trial=prev-kt*ds,t=Math.max(-mu*p,Math.min(mu*p,trial)),plastic=kt>0?ds+(t-prev)/kt:ds;return {p,t,trial,plastic,slip:p>0&&Math.abs(trial)>mu*p+1e-8,open:p===0,D:p>0?Math.max(0,-t*plastic):0,U:.5*p*p/kn+(kt>0?.5*t*t/kt:0)};}
/* COMMON-FEA:coulomb:END */

const finite = Number.isFinite;

/**
 * model: { x: [node x positions, mm], elements: [[i, j]], E, A, I,
 *          contacts: [{ node, kn, kt, mu }] (normal +y, tangent x),
 *          seats: [{ node, closed }] (one-way support against -y at y = 0),
 *          seedFirst: { node: uy } optional first-solve guess (mm),
 *          stages: [{ name, count, loads: { 'node:dof': endValue } }] }
 * analysis: { iterations, forceTol, minStep, eventStep }
 */
export function runHarness(model, analysis) {
  const N = model.x.length;
  const dof = (i, k) => 3 * i + k; // k: 0 ux, 1 uy, 2 rz
  const n = 3 * N;
  const Kg = Array.from({ length: n }, () => new Array(n).fill(0));
  for (const [i, j] of model.elements) {
    const k = beamK(model.E, model.A, model.I, model.x[j] - model.x[i]);
    const map = [dof(i, 0), dof(i, 1), dof(i, 2), dof(j, 0), dof(j, 1), dof(j, 2)];
    for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) Kg[map[a]][map[b]] += k[a][b];
  }
  const steps = [];
  let prev = { u: new Array(n).fill(0), t: model.contacts.map(() => 0), seatOpen: model.seats.map((s) => !s.closed), D: 0 };
  let loads = new Array(n).fill(0);

  function layout(active) {
    const fixed = new Set();
    model.seats.forEach((s, j) => { if (!active.seat[j]) fixed.add(dof(s.node, 1)); });
    const ids = [];
    for (let i = 0; i < n; i++) if (!fixed.has(i)) ids.push(i);
    return { ids, count: ids.length, active };
  }
  function full(q, L) { const u = new Array(n).fill(0); L.ids.forEach((g, a) => { u[g] = q[a]; }); return u; }
  function forces(u, stage) {
    const f = Kg.map((row) => row.reduce((s, v, j) => s + v * u[j], 0));
    const contacts = model.contacts.map((c, m) => {
      const r = coulomb(u[dof(c.node, 1)], u[dof(c.node, 0)] - prev.u[dof(c.node, 0)], prev.t[m], c.kn, c.kt, c.mu);
      f[dof(c.node, 1)] -= r.p;
      f[dof(c.node, 0)] -= r.t;
      return r;
    });
    const fext = loads.map((a, i) => a + stage.lambda * (stage.end[i] - a));
    return { r: f.map((v, i) => v - fext[i]), contacts };
  }
  function evaluate(q, L, stage) { const u = full(q, L), e = forces(u, stage); return L.ids.map((g) => e.r[g]); }
  function tangent(q, L, stage, r0) {
    const A = Array.from({ length: L.count }, () => new Map());
    for (let k = 0; k < L.count; k++) {
      const p = q.slice(), h = 1e-6 * Math.max(1, Math.abs(q[k]) / 100); p[k] += h;
      const rr = evaluate(p, L, stage);
      for (let i = 0; i < L.count; i++) { const d = (rr[i] - r0[i]) / h; if (Math.abs(d) > 1e-11) A[i].set(k, d); }
    }
    return A;
  }
  function solveActive(stage, seed, active) {
    const L = layout(active); let q = L.ids.map((g) => seed.u[g]), tol = analysis.forceTol, err = Infinity, iter = 0; const norm = (r) => Math.max(...r.map(Math.abs));
    for (; iter < analysis.iterations; iter++) {
      const r = evaluate(q, L, stage); err = norm(r); if (!finite(err)) break;
      if (err <= tol) { const u = full(q, L), e = forces(u, stage); return { u, r: e.r, contacts: e.contacts, iterations: iter, residualMax: err }; }
      const dq = linear(tangent(q, L, stage, r), r.map((v) => -v)); if (!dq) break;
      let accepted = false;
      for (let j = 0; j < 14; j++) { const k = 2 ** -j, p = q.map((v, i) => v + k * dq[i]), e = norm(evaluate(p, L, stage)); if (finite(e) && (e < err * (1 - 1e-5 * k) || e <= tol)) { q = p; accepted = true; break; } }
      if (!accepted) break;
    }
    return { failed: true, error: err, iterations: iter };
  }
  function solve(stage, seed = null) {
    let active = { seat: prev.seatOpen.slice() }, guess = seed || prev, seen = new Set(); const tol = analysis.forceTol, gt = 1e-8;
    for (let change = 0; change < 20; change++) {
      const key = JSON.stringify(active); if (seen.has(key)) return { failed: true, reason: 'Contact active-set cycle' }; seen.add(key);
      const r = solveActive(stage, guess, active); if (r.failed) return r; const next = { seat: active.seat.slice() };
      model.seats.forEach((s, j) => {
        const g = dof(s.node, 1);
        if (!active.seat[j] && r.r[g] < -tol) next.seat[j] = true;
        if (active.seat[j] && r.u[g] < -gt) next.seat[j] = false;
      });
      if (JSON.stringify(next) === key) { r.activeSetChanges = change; r.seatOpen = active.seat.slice(); return r; }
      guess = r; active = next;
    }
    return { failed: true, reason: 'Contact active-set budget' };
  }
  const reasons = (r) => [...r.contacts.flatMap((c, m) => [c.slip ? `c${m}:slip` : null, c.open ? `c${m}:open` : null]), ...r.seatOpen.map((o, j) => (o ? `s${j}:open` : null))].filter(Boolean);
  function record(r, stageName, lambda) {
    const D = prev.D + r.contacts.reduce((s, c) => s + c.D, 0);
    prev = { u: r.u, t: r.contacts.map((c) => c.t), seatOpen: r.seatOpen, D };
    steps.push({ stage: stageName, lambda, iterations: r.iterations, activeSetChanges: r.activeSetChanges, residualMax: r.residualMax, u: r.u.slice(), contacts: r.contacts.map((c) => ({ p: c.p, t: c.t, slip: c.slip, open: c.open })), seatOpen: r.seatOpen.slice(), D });
  }
  /* PU-A1 seeds the first solve of the run (seedFirst) because a forward
   * difference at an exactly touching penalty contact sees no stiffness. */
  function seedState() { const u = prev.u.slice(); for (const [node, uy] of Object.entries(model.seedFirst)) u[dof(Number(node), 1)] = uy; return { ...prev, u }; }
  let cutbacks = 0;
  for (const st of model.stages) {
    const end = loads.slice();
    for (const [k, v] of Object.entries(st.loads)) { const [node, d] = k.split(':'); end[dof(Number(node), { UX: 0, UY: 1, RZ: 2 }[d])] = v; }
    let t = 0, h = 1 / st.count, seen = new Set();
    while (t < 1 - 1e-10) {
      const u = Math.min(1, t + h), stage = { lambda: u, end };
      const result = solve(stage, steps.length === 0 && t === 0 && model.seedFirst ? seedState() : null);
      if (result.failed) { cutbacks++; h /= 2; if (h < analysis.minStep) return { status: 'unresolved', stage: st.name, steps, cutbacks }; continue; }
      const rr = reasons(result), fresh = rr.filter((k) => !seen.has(k));
      if (analysis.eventStep !== null && fresh.length && steps.length && h > Math.max(analysis.eventStep, analysis.minStep)) { h /= 2; continue; }
      for (const k of rr) seen.add(k);
      record(result, st.name, u); t = u; h = Math.min(1 / st.count, h * 1.5);
    }
    loads = end;
  }
  return { status: 'completed', steps, cutbacks };
}
