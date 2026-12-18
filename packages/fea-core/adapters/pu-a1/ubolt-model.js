import { corotationalBeam2D } from '../../src/kernels/corotational-beam.js';
import { penaltyCoulomb1D } from '../../src/kernels/friction-return.js';
import { ringModeStiffness } from '../../src/kernels/ring-modes.js';
import { progressiveSeatDisplacement, progressiveSeatProfile } from '../../src/kernels/seat-compliance.js';
import { uboltSeatCompliance } from './seat.js';

/**
 * PU-A1 U-bolt support model written as a fea-core path problem (SI).
 *
 * Mechanics ported from PU-A1 R10 RG-01 (3D_Converters PR460,
 * converters/engineering-calculations/supports/pu-a1-r10.html: mesh(),
 * massData(), ringFeedback(), model() layout/pack/unpack/evaluate/tangentPlan,
 * solve() active-set rules and commit()). What changed:
 *  - SI units throughout (m, N, Pa, J); generalized rotations are still
 *    scaled by the carrier radius so every residual entry is a force (N);
 *  - the rod and M1 beams use fea-core's corotationalBeam2D, the contacts
 *    use penaltyCoulomb1D (fea-core's friction return) and the ring uses
 *    ringModeStiffness;
 *  - Newton, the tangent, the active-set loop and the staged path are
 *    fea-core's path driver; this file only describes the model.
 *  - Finite difference step and the small-number thresholds are the R10
 *    values rescaled from mm to m (step 1e-9*max(1,|q|/0.1) m, tangent
 *    entries below 1e-8 N/m dropped, seat gap tolerance 1e-11 m).
 *
 * Model in one paragraph: the rod is a chain of planar corotational beams
 * wrapped on the carrier (two legs split at the thread runout and a crown
 * arc). Each rod node has a penalty Coulomb contact with the carrier
 * (stiffness per unit length times the node's tributary length), optionally
 * coupled to a reduced ring. The bracket (M1) is a rigid body (tx, ty, theta)
 * with one penalty Coulomb contact on the carrier underside, or a flexible
 * beam chain whose centre node is the bracket reference. The rod end nodes
 * sit on the bracket through unilateral nut seats and lateral hole guides;
 * during installation each leg has a draw unknown driven to its preload.
 * With a coupled seat selected (R10 PR460 head beb1680), each closed seat
 * adds one axial unknown `seatFlex`: the rod end moves by it along the
 * bracket normal and the seat law (condensed compliance, or the progressive
 * inclined seat) balances the leg force.
 */

const PI = Math.PI;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const rot = (p, t) => [Math.cos(t) * p[0] - Math.sin(t) * p[1], Math.sin(t) * p[0] + Math.cos(t) * p[1]];
const area = (d) => PI * d * d / 4;
const inertia = (d) => PI * d ** 4 / 64;
const finite = (v) => typeof v === 'number' && Number.isFinite(v);

export const UBOLT_THRESHOLDS = Object.freeze({
  fdStep: (q) => 1e-9 * Math.max(1, Math.abs(q) / 0.1),
  tangentDrop: 1e-8,
  seatGap: 1e-11,
  thread: 1e-11,
  activeNormal: 1e-8,
});

/** Rod mesh (R10 mesh()), SI. */
export function uboltMesh(cfg) {
  const g = cfg.geometry;
  const R = g.carrierRadius;
  const d = g.rodDiameter;
  const r = g.fitMode === 'Nominal' ? g.boltB / 2 : R + d / 2;
  const leg = R + (g.plateThickness || 0);
  const n = Math.max(4, Math.round(cfg.analysis.segments));
  const nl = Math.max(2, Math.round(n * leg / (PI * r)));
  const pts = [];
  const arc = [];
  const root = g.majorMin - 1.226869 * g.pitch;
  const thread = Math.max(0, Math.min(leg, g.boltC - (g.boltD - g.boltB / 2 - R) + (g.plateThickness || 0)));
  const els = [];
  const yy = [];
  const tol = UBOLT_THRESHOLDS.thread;
  if (thread > tol && thread < leg - tol) {
    const n1 = Math.max(1, Math.min(nl - 1, Math.round(nl * thread / leg)));
    const n2 = nl - n1;
    for (let i = 0; i < n1; i += 1) yy.push(-leg + thread * i / n1);
    for (let i = 0; i < n2; i += 1) yy.push(-leg + thread + (leg - thread) * i / n2);
  } else for (let i = 0; i < nl; i += 1) yy.push(-leg + leg * i / nl);
  for (const y of yy) pts.push([-r, y, 0]);
  for (let i = 0; i <= n; i += 1) {
    const t = PI - i * PI / n;
    arc.push(pts.length);
    pts.push([r * Math.cos(t), r * Math.sin(t), 0]);
  }
  for (const y of yy.slice().reverse()) pts.push([r, y, 0]);
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p = pts[i];
    const q = pts[i + 1];
    const dx = q[0] - p[0];
    const dy = q[1] - p[1];
    const mid = (p[1] + q[1]) / 2;
    const dd = mid < -leg + thread ? root : d;
    els.push({ i, j: i + 1, L: Math.hypot(dx, dy), phi: Math.atan2(dy, dx), d: dd, A: area(dd), I: inertia(dd), E: cfg.materials.E });
  }
  const weights = pts.map((_, i) => ((els[i - 1]?.L || 0) + (els[i]?.L || 0)) / 2);
  return { R, d, r, guide: g.guideSpacing == null ? r : g.guideSpacing / 2, leg, pts, els, arc, weights, root, thread };
}

/** Component masses (R10 massData()), kg and m. */
export function uboltMass(cfg, m) {
  const g = cfg.geometry;
  const l = cfg.loads;
  const rho = cfg.materials.density;
  const sec = g.section;
  const A = Math.max(0, ...l.positions.filter((x, i) => finite(x) && l.shares[i] > 0));
  const front = finite(g.end) ? (g.guideSpacing == null ? A : Math.max(A, m.guide)) + g.end : NaN;
  const back = finite(g.back) ? Math.max(m.r, g.boltB / 2, m.guide) + m.d / 2 + g.back : NaN;
  const cut = front + back;
  const rod = m.els.reduce((s, e) => s + e.A * e.L, 0) * rho;
  const nutV = (Math.sqrt(3) / 2 * g.nutAF ** 2 - area(m.d)) * g.nutH + (g.nutsPerLeg - 1) * (Math.sqrt(3) / 2 * g.locknutAF ** 2 - area(m.d)) * g.locknutH;
  const washerV = g.washersPerLeg * (area(g.washerOD) - area(g.washerID)) * g.washerH;
  const hardware = [g.nutAF, g.nutH, g.locknutAF, g.locknutH, g.nutsPerLeg, g.washersPerLeg, g.washerOD, g.washerID, g.washerH].every(finite) && nutV >= 0 && washerV >= 0 ? 2 * (nutV + washerV) * rho : null;
  const plate = g.plateThickness === 0 ? 0 : finite(g.plateX) && finite(g.plateZ) ? g.plateThickness * g.plateX * g.plateZ * cfg.materials.memberDensity : null;
  const member = sec && finite(cut) ? sec.massPerLength * cut : null;
  return { rod, hardware, plate, member, front, back, cut, memberX: (front - back) / 2, known: [rod, hardware, plate, member].every(finite) };
}

/** Reduced carrier ring (R10 ringFeedback()). */
export function uboltRing(cfg) {
  const g = cfg.geometry;
  const selected = g.carrierModel === 'Coupled ring reference';
  const R = g.carrierRadius;
  const t = g.carrierWall;
  const B = g.carrierWidth;
  const E = cfg.materials.carrierE;
  const nmax = g.carrierHarmonics;
  const p = g.carrierPi;
  const o = g.carrierPo;
  const ok = selected && [R, t, B, E].every((v) => finite(v) && v > 0) && t < R && Number.isInteger(nmax) && nmax >= 4 && nmax <= 128 && [p, o].every((v) => finite(v) && v >= 0) && p >= o;
  const modes = ok ? ringModeStiffness({ outerRadius: R, wall: t, width: B, youngModulus: E, harmonics: nmax, internalPressure: p, externalPressure: o }) : [];
  const shape = (a) => modes.map((v) => {
    const co = Math.cos(v.n * a);
    const si = Math.sin(v.n * a);
    return v.sin ? [si, co / v.n] : [co, -si / v.n];
  });
  const dotMode = (a, b, j) => a.reduce((z, v, i) => z + v * (b[i]?.[j] || 0), 0);
  return { selected, ok, modes, shape, dotMode };
}

/** externalIncrementWork() from R10: trapezoid work of matched load points (J). */
export function externalIncrementWork(previous, current) {
  const valid = (v) => v && Array.isArray(v.F) && Array.isArray(v.p) && v.F.length === 2 && v.p.length === 2 && [...v.F, ...v.p].every(Number.isFinite);
  const p = new Map();
  const q = new Map();
  const unknown = [];
  let work = 0;
  for (const [items, map] of [[previous, p], [current, q]]) {
    for (const v of items) {
      if (!valid(v) || typeof v.key !== 'string' || map.has(v.key)) { unknown.push(v?.key ?? 'invalid'); continue; }
      map.set(v.key, v);
    }
  }
  for (const [key, b] of q) {
    const a = p.get(key);
    if (!a) { if (b.F.some((x) => x !== 0)) unknown.push(key); continue; }
    work += (a.F[0] + b.F[0]) / 2 * (b.p[0] - a.p[0]) + (a.F[1] + b.F[1]) / 2 * (b.p[1] - a.p[1]);
  }
  for (const [key, a] of p) if (!q.has(key) && a.F.some((x) => x !== 0)) unknown.push(key);
  return { work, unmatchedKeys: [...new Set(unknown)] };
}

/**
 * Build the U-bolt problem.
 * @param {object} cfg   SI input from toSI()
 * @param {object} [hooks]
 * @param {(state:object)=>object|null} [hooks.screens]  app-side design screens, called on each recovered state
 */
export function buildUboltProblem(cfg, hooks = {}) {
  const m = uboltMesh(cfg);
  const mass = uboltMass(cfg, m);
  const R = m.R;
  const N = m.pts.length;
  const last = N - 1;
  const ct = cfg.contact;
  const g = cfg.geometry;
  const ring = uboltRing(cfg);
  const flexible = g.memberModel === 'Flexible beam';
  const sec = g.section;
  const L0 = cfg.loads;
  const positions = L0.positions.filter((v, i) => L0.shares[i] > 0 && finite(v));
  const xs = flexible ? [...new Set([Math.min(-mass.back, ...positions.map((v) => v - g.end)), -m.guide, 0, m.guide, Math.max(mass.back, ...positions.map((v) => v + g.end)), ...positions])].sort((a, b) => a - b) : [];
  if (flexible) {
    mass.cut = xs.at(-1) - xs[0];
    mass.member = sec.massPerLength * mass.cut * cfg.materials.memberDensity / 7850;
    mass.memberX = (xs[0] + xs.at(-1)) / 2;
    mass.front = xs.at(-1);
    mass.back = -xs[0];
  }
  const mid = xs.indexOf(0);
  const ends = [xs.indexOf(-m.guide), xs.indexOf(m.guide)];
  const rest = xs.map((x) => [x, -R, 0]);
  const memberEls = xs.slice(1).map((x, i) => ({ i, j: i + 1, L: x - xs[i], phi: 0, E: cfg.materials.memberE, A: flexible ? sec.massPerLength / 7850 : 0, I: flexible ? sec.I : 0, d: 1e-3 }));
  const memberWeight = xs.map((_, i) => ((memberEls[i - 1]?.L || 0) + (memberEls[i]?.L || 0)) / 2);
  const zero = {
    ring: ring.modes.map(() => 0), member: rest.map((p) => p.slice()), nodes: m.pts.map((p) => p.slice()), tx: 0, ty: 0, theta: 0, draw: [0, 0], seatGap: [0, 0], guideOffset: [0, 0], seatOpen: [false, false], guideSide: [0, 0], t: Array(N + 1).fill(0), gravity: 0, payload: 0, torque: 0, vertical: 0, D: 0, work: 0, energy: 0,
  };
  const clearance = ct.guideClearance;
  const seatCompliance = uboltSeatCompliance(cfg);
  const seatActive = seatCompliance?.active === true;
  const seatCache = [null, null];
  /* Progressive seat at displacement d (last value cached per leg, as R10 does). */
  function seatFromDisplacement(d, j) {
    if (seatCache[j]?.d === d) return seatCache[j].profile;
    const profile = progressiveSeatDisplacement(d, seatCompliance.seat, seatCompliance.initialTilt[j], seatCompliance.compliance);
    seatCache[j] = { d, profile };
    return profile;
  }
  const forcedDraw = (stage, j) => stage.install && stage.targets[j] > 0 && !stage.lockDraw?.[j];

  function layout(stage, active) {
    const ids = [];
    let count = 0;
    for (let i = 0; i < N; i += 1) {
      if (i === 0 || i === last) {
        const j = i === 0 ? 0 : 1;
        ids.push([clearance > 0 && active.guide[j] === 0 ? count++ : -1, active.seat[j] ? count++ : -1, count++]);
      } else ids.push([count++, count++, count++]);
    }
    const tx = stage.install ? -1 : count++;
    const ty = count++;
    const theta = stage.angle === null ? count++ : -1;
    const draw = [0, 1].map((j) => (forcedDraw(stage, j) ? count++ : -1));
    const memberIds = xs.map((_, i) => (i === mid ? [-1, -1, -1] : [count++, count++, count++]));
    const ringIds = ring.modes.map(() => count++);
    const seatFlex = [0, 1].map((j) => (seatActive && !active.seat[j] ? count++ : -1));
    return { ids, tx, ty, theta, draw, memberIds, ringIds, seatFlex, count, active };
  }

  function pack(s, L) {
    const q = Array(L.count).fill(0);
    for (let i = 0; i < N; i += 1) {
      for (let j = 0; j < 3; j += 1) {
        if (L.ids[i][j] < 0) continue;
        const end = i === 0 || i === last;
        const k = i === 0 ? 0 : 1;
        q[L.ids[i][j]] = end && j === 0 ? (s.guideOffset?.[k] || 0) : end && j === 1 ? (s.seatGap?.[k] || 0) : s.nodes[i][j] * (j === 2 ? R : 1);
      }
    }
    for (let i = 0; i < xs.length; i += 1) for (let j = 0; j < 3; j += 1) if (L.memberIds[i][j] >= 0) q[L.memberIds[i][j]] = (s.member?.[i] ?? rest[i])[j] * (j === 2 ? R : 1);
    if (L.tx >= 0) q[L.tx] = s.tx;
    q[L.ty] = s.ty;
    if (L.theta >= 0) q[L.theta] = s.theta * R;
    for (let j = 0; j < 2; j += 1) if (L.draw[j] >= 0) q[L.draw[j]] = s.draw[j];
    for (let j = 0; j < L.ringIds.length; j += 1) q[L.ringIds[j]] = s.ring?.[j] || 0;
    for (let j = 0; j < 2; j += 1) if (L.seatFlex[j] >= 0) q[L.seatFlex[j]] = s.seatFlex?.[j] || 0;
    return q;
  }

  function unpack(q, L, stage, prev) {
    const tx = L.tx < 0 ? 0 : q[L.tx];
    const ty = q[L.ty];
    const theta = L.theta < 0 ? stage.angle : q[L.theta] / R;
    // A locked draw holds the previous one unless the stage prescribes it (PU-A1 PL coupled draw control).
    const draw = L.draw.map((v, i) => (v < 0 ? (stage.prescribedDraw?.[i] ?? prev.draw[i]) : q[v]));
    const nodes = L.ids.map((ids, i) => (i === 0 || i === last ? [0, 0, q[ids[2]] / R] : [q[ids[0]], q[ids[1]], q[ids[2]] / R]));
    const seatGap = [];
    const guideOffset = [];
    const seatFlex = L.seatFlex.map((k) => (k >= 0 ? q[k] : 0));
    const member = L.memberIds.map((ids, i) => ids.map((k, j) => (k < 0 ? rest[i][j] : q[k] / (j === 2 ? R : 1))));
    for (let j = 0; j < 2; j += 1) {
      const i = j ? last : 0;
      const ids = L.ids[i];
      seatGap[j] = ids[1] >= 0 ? q[ids[1]] : 0;
      guideOffset[j] = ids[0] >= 0 ? q[ids[0]] : L.active.guide[j] * clearance;
      const mp = flexible ? member[ends[j]] : [(j ? 1 : -1) * m.guide, -R, 0];
      const p = rot([mp[0] + guideOffset[j], mp[1] - (m.leg - R) - draw[j] - seatGap[j] + seatFlex[j]], theta);
      nodes[i].splice(0, 2, tx + p[0], ty + p[1]);
    }
    return { ring: L.ringIds.map((k) => q[k]), member, nodes, tx, ty, theta, draw, seatGap, guideOffset, ...(seatActive ? { seatFlex } : {}), seatOpen: L.active.seat.slice(), guideSide: L.active.guide.slice() };
  }

  function evaluate(q, L, stage, prev, full = false) {
    const s = unpack(q, L, stage, prev);
    const f = Array.from({ length: N }, () => [0, 0, 0]);
    const nr = Array(N).fill(0);
    const tc = [];
    const elements = [];
    const ext = [];
    const br = [0, 0, 0];
    const leg = [0, 0];
    const n = [-Math.sin(s.theta), Math.cos(s.theta)];
    const t = [Math.cos(s.theta), Math.sin(s.theta)];
    const tr = [s.tx, s.ty];
    let elastic = 0;
    let D = 0;
    let Mupper = 0;
    let Mlower = 0;
    const contactF = [0, 0];
    let maxStress = 0;
    let memberStress = 0;
    const mf = xs.map(() => [0, 0, 0]);
    const memberElements = [];
    const ringResidual = ring.modes.map((v, i) => v.k * s.ring[i]);
    const muUpper = stage.install && cfg.preload.frictionlessInstall ? 0 : ct.muUpper;
    const muLower = stage.install && cfg.preload.frictionlessInstall ? 0 : ct.muLower;
    function interfaceAt(a, oldA, gap, ds) {
      const shape = ring.shape(a);
      const midShape = ring.shape(oldA + wrap(a - oldA) / 2);
      const radial = ring.dotMode(s.ring, shape, 0);
      const change = s.ring.map((v, i) => v - (prev.ring?.[i] || 0));
      const relative = ring.dotMode(change, midShape, 1);
      return { gap: gap - radial, ds: ds - relative, radial, shape };
    }
    function ringReaction(shape, p, tt) {
      for (let i = 0; i < shape.length; i += 1) ringResidual[i] += p * shape[i][0] + tt * shape[i][1];
    }
    elastic += 0.5 * ring.modes.reduce((z, v, i) => z + v.k * s.ring[i] ** 2, 0);
    for (const e of m.els) {
      const z = corotationalBeam2D({ start: s.nodes[e.i], end: s.nodes[e.j], restLength: e.L, restAngle: e.phi, E: e.E, A: e.A, I: e.I, depth: e.d });
      for (let j = 0; j < 3; j += 1) { f[e.i][j] += z.force[j]; f[e.j][j] += z.force[j + 3]; }
      elastic += z.energy;
      maxStress = Math.max(maxStress, z.stress);
      if (full) elements.push({ i: e.i, j: e.j, N: z.N, V: z.V, M1: z.m1, M2: z.m2, stress: z.stress, diameter: e.d });
    }
    const inactiveWorkPoints = [];
    const memberLoads = [];
    function addExternalNode(i, force) {
      if (full && force.every((v) => v === 0)) { inactiveWorkPoints.push({ p: s.nodes[i].slice(0, 2), F: force, key: `rod${i}` }); return; }
      f[i][0] -= force[0];
      f[i][1] -= force[1];
      ext.push({ p: s.nodes[i].slice(0, 2), F: force, key: `rod${i}` });
    }
    function addExternalBracket(local, force, key, node = -1) {
      if (full && force.every((v) => v === 0)) {
        if (node >= 0) {
          const p = s.member[node];
          const arm = rot([local[0] - xs[node], local[1] + R], p[2]);
          local = [p[0] + arm[0], p[1] + arm[1]];
        }
        const a = rot(local, s.theta);
        inactiveWorkPoints.push({ p: [s.tx + a[0], s.ty + a[1]], F: force, key });
        return;
      }
      if (node >= 0) {
        const p = s.member[node];
        const fLocal = rot(force, -s.theta);
        const arm = rot([local[0] - xs[node], local[1] + R], p[2]);
        local = [p[0] + arm[0], p[1] + arm[1]];
        mf[node][0] -= fLocal[0];
        mf[node][1] -= fLocal[1];
        mf[node][2] -= cross(arm, fLocal);
        if (full) memberLoads.push({ node, key, force: fLocal.slice(), moment: cross(arm, fLocal) });
      }
      const a = rot(local, s.theta);
      const p = [s.tx + a[0], s.ty + a[1]];
      br[0] -= force[0];
      br[1] -= force[1];
      br[2] -= cross(a, force);
      ext.push({ p, F: force, key });
    }
    for (const e of memberEls) {
      const z = corotationalBeam2D({ start: s.member[e.i], end: s.member[e.j], restLength: e.L, restAngle: e.phi, E: e.E, A: e.A, I: e.I, depth: e.d });
      for (let j = 0; j < 3; j += 1) { mf[e.i][j] += z.force[j]; mf[e.j][j] += z.force[j + 3]; }
      elastic += z.energy;
      const stress = Math.hypot(Math.abs(z.N) / e.A + Math.max(Math.abs(z.m1), Math.abs(z.m2)) / sec.Z, Math.sqrt(3) * Math.abs(z.V) / sec.shearArea);
      memberStress = Math.max(memberStress, stress);
      if (full) memberElements.push({ i: e.i, j: e.j, N: z.N, V: z.V, M1: z.m1, M2: z.m2, stress });
    }
    for (let i = 0; i < N; i += 1) {
      const p = s.nodes[i];
      const old = prev.nodes[i];
      const r = Math.hypot(p[0], p[1]);
      const nn = [p[0] / r, p[1] / r];
      const tt = [-nn[1], nn[0]];
      const rigidGap = r - R - m.d / 2;
      const rigidDs = 0.5 * (r + Math.hypot(old[0], old[1])) * wrap(Math.atan2(p[1], p[0]) - Math.atan2(old[1], old[0])) - m.d / 2 * wrap(p[2] - old[2]);
      const w = m.weights[i];
      const rf = interfaceAt(Math.atan2(p[1], p[0]), Math.atan2(old[1], old[0]), rigidGap, rigidDs);
      const z = penaltyCoulomb1D({ gap: rf.gap, slipIncrement: rf.ds, previousTraction: prev.t[i], normalStiffness: ct.kn * w, tangentialStiffness: ct.kt * w, mu: muUpper });
      const F = [z.p * nn[0] + z.t * tt[0], z.p * nn[1] + z.t * tt[1]];
      const surface = [p[0] - m.d / 2 * nn[0], p[1] - m.d / 2 * nn[1]];
      ringReaction(rf.shape, z.p, z.t);
      f[i][0] -= F[0];
      f[i][1] -= F[1];
      f[i][2] += m.d / 2 * z.t;
      contactF[0] += F[0];
      contactF[1] += F[1];
      Mupper += cross(surface, F);
      elastic += z.U;
      D += z.D;
      nr[i] = z.t;
      if (full) tc.push({ i, gap: rf.gap, rigidGap, carrierRadial: rf.radial, normal: z.p, tangent: z.t, slip: z.slip, open: z.open, x: surface[0], y: surface[1], ds: rf.ds, mu: muUpper });
      if (stage.gravity || full) {
        let volume = 0;
        if (i > 0) volume += m.els[i - 1].A * m.els[i - 1].L / 2;
        if (i < last) volume += m.els[i].A * m.els[i].L / 2;
        addExternalNode(i, [0, -volume * cfg.materials.density * cfg.loads.gravity * stage.gravity]);
      }
    }
    {
      const dist = R - dot(tr, n);
      const rigidGap = dist - R;
      const rigidDs = R * wrap(s.theta - prev.theta) + dot([s.tx - prev.tx, s.ty - prev.ty], [Math.cos((s.theta + prev.theta) / 2), Math.sin((s.theta + prev.theta) / 2)]);
      const rf = interfaceAt(s.theta - PI / 2, prev.theta - PI / 2, rigidGap, rigidDs);
      const z = penaltyCoulomb1D({ gap: rf.gap, slipIncrement: rf.ds, previousTraction: prev.t[N], normalStiffness: ct.lowerKn, tangentialStiffness: ct.lowerKt, mu: muLower });
      const F = [-z.p * n[0] + z.t * t[0], -z.p * n[1] + z.t * t[1]];
      const surface = [-dist * n[0], -dist * n[1]];
      const arm = [surface[0] - s.tx, surface[1] - s.ty];
      ringReaction(rf.shape, z.p, z.t);
      br[0] -= F[0];
      br[1] -= F[1];
      br[2] -= cross(arm, F);
      contactF[0] += F[0];
      contactF[1] += F[1];
      Mlower = cross(surface, F);
      elastic += z.U;
      D += z.D;
      nr[N] = z.t;
      if (full) tc.push({ i: 'lower', gap: rf.gap, rigidGap, carrierRadial: rf.radial, normal: z.p, tangent: z.t, slip: z.slip, open: z.open, x: surface[0], y: surface[1], ds: rf.ds, mu: muLower });
    }
    if (stage.gravity || full) {
      const G = cfg.loads.gravity * stage.gravity;
      if (flexible) {
        for (let i = 0; i < xs.length; i += 1) addExternalBracket([xs[i], -R], [0, -sec.massPerLength * memberWeight[i] * cfg.materials.memberDensity / 7850 * G * cfg.loads.memberGravityFraction], `member${i}`, i);
      } else if (finite(mass.member)) addExternalBracket([mass.memberX, -R], [0, -mass.member * G * cfg.loads.memberGravityFraction], 'member');
      if (finite(mass.hardware)) {
        addExternalBracket([-m.guide, -m.leg], [0, -mass.hardware * G / 2], 'hardwareL', ends[0]);
        addExternalBracket([m.guide, -m.leg], [0, -mass.hardware * G / 2], 'hardwareR', ends[1]);
      }
      if (finite(mass.plate)) addExternalBracket([0, -R], [0, -mass.plate * G * cfg.loads.plateGravityFraction], 'plate');
    }
    if (stage.vertical || full) addExternalBracket([0, cfg.loads.loadY], [0, -stage.vertical], 'vertical', mid);
    if (stage.payload || full) {
      for (let i = 0; i < 3; i += 1) {
        if (cfg.loads.shares[i] > 0 && (stage.payload || finite(cfg.loads.positions[i]))) addExternalBracket([cfg.loads.positions[i], cfg.loads.loadY], [0, -stage.payload * cfg.loads.shares[i]], `payload${i}`, xs.indexOf(cfg.loads.positions[i]));
      }
    }
    br[2] -= stage.torque;
    const residual = Array(L.count).fill(0);
    const rawLeg = [];
    const guideForce = [];
    for (let i = 0; i < N; i += 1) for (let j = 0; j < 3; j += 1) { const k = L.ids[i][j]; if (k >= 0) residual[k] = f[i][j] / (j === 2 ? R : 1); }
    for (let j = 0; j < 2; j += 1) {
      const i = j ? last : 0;
      const p = s.nodes[i];
      const v = f[i];
      const a = [p[0] - s.tx, p[1] - s.ty];
      const axial = -dot(v, n);
      const lateral = dot(v, t);
      rawLeg[j] = axial;
      guideForce[j] = lateral;
      const ids = L.ids[i];
      if (L.seatFlex[j] >= 0) {
        const d = s.seatFlex[j];
        if (seatCompliance.progressive) {
          const z = seatFromDisplacement(d, j);
          residual[L.seatFlex[j]] = z.force - axial;
          elastic += z.energy;
        } else {
          residual[L.seatFlex[j]] = d / seatCompliance.compliance - axial;
          elastic += 0.5 * d * d / seatCompliance.compliance;
        }
      }
      if (ids[0] >= 0) residual[ids[0]] = lateral;
      if (ids[1] >= 0) residual[ids[1]] = axial;
      const transmitted = [(ids[0] >= 0 ? 0 : lateral) * t[0] - (ids[1] >= 0 ? 0 : axial) * n[0], (ids[0] >= 0 ? 0 : lateral) * t[1] - (ids[1] >= 0 ? 0 : axial) * n[1]];
      br[0] += transmitted[0];
      br[1] += transmitted[1];
      br[2] += cross(a, transmitted);
      if (flexible) {
        const fLocal = rot(transmitted, -s.theta);
        mf[ends[j]][0] += fLocal[0];
        mf[ends[j]][1] += fLocal[1];
        if (full) memberLoads.push({ node: ends[j], key: j ? 'seat-guide-right' : 'seat-guide-left', force: fLocal.map((x) => -x), moment: 0 });
      }
      leg[j] = ids[1] >= 0 ? 0 : axial;
      if (L.draw[j] >= 0) residual[L.draw[j]] = axial - stage.targets[j];
    }
    for (let i = 0; i < xs.length; i += 1) for (let j = 0; j < 3; j += 1) { const k = L.memberIds[i][j]; if (k >= 0) residual[k] = mf[i][j] / (j === 2 ? R : 1); }
    if (L.tx >= 0) residual[L.tx] = br[0];
    residual[L.ty] = br[1];
    if (L.theta >= 0) residual[L.theta] = br[2] / R;
    for (let i = 0; i < L.ringIds.length; i += 1) residual[L.ringIds[i]] = ringResidual[i];
    if (!full) return residual;
    const Fext = [0, 0];
    let Mext = stage.torque;
    for (const e of ext) { Fext[0] += e.F[0]; Fext[1] += e.F[1]; Mext += cross(e.p, e.F); }
    const fixtureF = [L.tx < 0 ? br[0] : 0, 0];
    const fixtureM = L.theta < 0 ? br[2] + cross(tr, fixtureF) : 0;
    const forceError = Math.hypot(Fext[0] + contactF[0] + fixtureF[0], Fext[1] + contactF[1] + fixtureF[1]);
    const momentError = Mext + Mupper + Mlower + fixtureM;
    let memberPath = null;
    if (flexible) {
      const free = mf.filter((_, i) => i !== mid);
      memberPath = {
        nodes: s.member.map((p) => p.slice()),
        referenceIndex: mid,
        loads: memberLoads,
        elements: memberElements,
        residuals: mf.map((r) => r.slice()),
        maxFreeForce: Math.max(0, ...free.flatMap((r) => [Math.abs(r[0]), Math.abs(r[1])])),
        maxFreeMoment: Math.max(0, ...free.map((r) => Math.abs(r[2]))),
        referenceAction: mf[mid]?.slice() ?? null,
      };
    }
    const ringFeedback = ring.ok ? { active: true, modeAmplitudes: s.ring.slice(), maxModalResidual: Math.max(0, ...ringResidual.map(Math.abs)), strainEnergy: 0.5 * ring.modes.reduce((z, v, i) => z + v.k * s.ring[i] ** 2, 0) } : ring.selected ? { active: false, reason: 'Missing/invalid explicit ring inputs or net external pressure' } : null;
    const seatFeedback = seatCompliance ? seatFeedbackOf(s, leg) : null;
    return { ...s, t: nr, residual, contacts: tc, elements, memberElements, memberStress, memberPath, ringFeedback, seatFeedback, leg, rawLeg, guideForce, elastic, incrementD: D, fixtureF, fixtureM, Mupper, Mlower, Mext, Fext, contactF, forceError, momentError, maxStress, ext, workPoints: [...ext, ...inactiveWorkPoints], gravity: stage.gravity, payload: stage.payload, torque: stage.torque, vertical: stage.vertical };
  }

  /* R10 sectionAudit.seatFeedback, in SI: seat displacement, force and energy per leg. */
  function seatFeedbackOf(s, leg) {
    if (!seatActive) return { active: false, reason: seatCompliance.reason };
    const C = seatCompliance.compliance;
    const out = { active: true, progressive: !!seatCompliance.progressive, compliance: C, displacement: s.seatFlex.slice(), force: s.seatFlex.map((d) => d / C), energy: s.seatFlex.reduce((v, d) => v + 0.5 * d * d / C, 0) };
    if (!seatCompliance.progressive) return out;
    const profiles = leg.map((P, j) => (s.seatOpen[j] ? progressiveSeatProfile(0, seatCompliance.seat, seatCompliance.initialTilt[j]) : seatFromDisplacement(s.seatFlex[j], j)));
    return {
      ...out,
      profiles,
      force: profiles.map((z) => z.force),
      energy: profiles.reduce((v, z) => v + z.energy, 0),
      compatibilityError: leg.map((P, j) => s.seatFlex[j] - progressiveSeatProfile(Math.max(0, P), seatCompliance.seat, seatCompliance.initialTilt[j]).displacement),
      forceError: profiles.map((z, j) => z.force - leg[j]),
    };
  }

  let planCache = null;
  function tangentGroups(L) {
    const signature = JSON.stringify([L.count, L.ids, L.tx, L.ty, L.theta, L.draw, L.memberIds, L.ringIds, L.seatFlex]);
    if (planCache?.signature === signature) return planCache.groups;
    const n = L.count;
    const global = [L.tx, L.ty, L.theta, ...L.draw, ...L.memberIds.flat(), ...L.ringIds, ...L.seatFlex].filter((k) => k >= 0);
    const groups = [];
    for (let i = 0; i < N; i += 1) {
      for (let j = 0; j < 3; j += 1) {
        const k = L.ids[i][j];
        if (k < 0) continue;
        const rows = new Set();
        for (let a = Math.max(0, i - 1); a <= Math.min(last, i + 1); a += 1) for (const r of L.ids[a]) if (r >= 0) rows.add(r);
        if (i <= 1 || i >= last - 1) for (const r of global) rows.add(r);
        for (const r of L.ringIds) rows.add(r);
        let gr = groups.find((x) => [...rows].every((r) => !x.used.has(r)));
        if (!gr) { gr = { used: new Set(), cols: [] }; groups.push(gr); }
        for (const r of rows) gr.used.add(r);
        gr.cols.push({ k, rows: [...rows] });
      }
    }
    for (const k of global) groups.push({ cols: [{ k, rows: Array.from({ length: n }, (_, i) => i) }] });
    planCache = { signature, groups };
    return groups;
  }

  function initialActive(stage, prev) {
    const active = { seat: (prev.seatOpen || [false, false]).slice(), guide: (prev.guideSide || [0, 0]).slice() };
    for (let j = 0; j < 2; j += 1) if (forcedDraw(stage, j)) active.seat[j] = false;
    return active;
  }

  function nextActive(stage, active, r, tol) {
    const gt = UBOLT_THRESHOLDS.seatGap;
    const next = { seat: active.seat.slice(), guide: active.guide.slice() };
    for (let j = 0; j < 2; j += 1) {
      if (!forcedDraw(stage, j) && !active.seat[j] && r.rawLeg[j] < -tol) next.seat[j] = true;
      if (active.seat[j] && r.seatGap[j] < -gt) next.seat[j] = false;
      if (clearance > 0) {
        const side = active.guide[j];
        if (side === 0 && Math.abs(r.guideOffset[j]) > clearance + gt) next.guide[j] = Math.sign(r.guideOffset[j]);
        else if (side !== 0 && side * r.guideForce[j] > tol) next.guide[j] = 0;
      }
    }
    return next;
  }

  function recover(q, L, stage, prev) {
    const s = evaluate(q, L, stage, prev, true);
    s.screens = hooks.screens ? hooks.screens(s, { mesh: m, ends, memberRest: rest }) : null;
    return s;
  }

  function commit(s, prev) {
    const increment = externalIncrementWork(prev.workPoints || prev.ext || [], s.workPoints || s.ext || []);
    let work = increment.work;
    s.workUnmatchedKeys = [...new Set([...(prev.workUnmatchedKeys || []), ...increment.unmatchedKeys])];
    work += (s.torque + (prev.torque || 0) + s.fixtureM + (prev.fixtureM || 0)) / 2 * wrap(s.theta - prev.theta);
    if (s.stage === 'Installation' || s.stage.startsWith('Tighten')) for (let i = 0; i < 2; i += 1) work += 0.5 * ((prev.leg?.[i] || 0) + s.leg[i]) * (s.draw[i] - prev.draw[i]);
    s.D = (prev.D || 0) + s.incrementD;
    s.work = (prev.work || 0) + work;
    s.energy = s.elastic;
    return s;
  }

  function compare(saved, replayed) {
    const flat = (x) => (Array.isArray(x) ? x.flat(Infinity) : []);
    const diff = (x, y) => {
      x = flat(x);
      y = flat(y);
      return x.length === y.length && x.every(Number.isFinite) && y.every(Number.isFinite) ? Math.max(0, ...x.map((v, i) => Math.abs(v - y[i]))) : Infinity;
    };
    const scaled = (nodes) => (nodes || []).map((p) => [p[0], p[1], p[2] * R]);
    const coordinates = Math.max(diff(scaled(saved.nodes), scaled(replayed.nodes)), diff(scaled(saved.member), scaled(replayed.member)), diff(saved.ring, replayed.ring), diff(saved.draw, replayed.draw), diff([saved.tx, saved.ty, saved.theta * R], [replayed.tx, replayed.ty, replayed.theta * R]), diff(saved.seatGap, replayed.seatGap), diff(saved.guideOffset, replayed.guideOffset), seatActive ? diff(saved.seatFlex, replayed.seatFlex) : 0);
    const force = Math.max(diff(saved.t, replayed.t), diff(saved.leg, replayed.leg));
    const sameActive = JSON.stringify(saved.seatOpen) === JSON.stringify(replayed.seatOpen) && JSON.stringify(saved.guideSide) === JSON.stringify(replayed.guideSide);
    return { coordinates, force, sameActive };
  }

  const problem = {
    layout, pack, residual: (q, L, stage, prev) => evaluate(q, L, stage, prev, false), recover, tangentGroups, fdStep: UBOLT_THRESHOLDS.fdStep, tangentDrop: UBOLT_THRESHOLDS.tangentDrop, initialActive, nextActive, commit, compare,
    eventReasons: () => [],
  };
  return { problem, mesh: m, mass, ring, zero, xs, ends, mid, memberRest: rest, flexible, seatCompliance };
}
