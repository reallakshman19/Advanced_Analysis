/**
 * PU-A1 RG-FEA-1 input: the refusal checks and the conversion to SI.
 *
 * PU-A1 builds an RG-FEA-1 case in N, mm, MPa, kN and degrees. The checks in
 * `validateCase` are PU-A1 R10's validate() (3D_Converters PR460,
 * converters/engineering-calculations/supports/pu-a1-r10.html), kept in the
 * app's own units and words so a refused case reads the same in both places.
 * `toSI` then builds the one object the fea-core U-bolt model reads; nothing
 * after it sees mm or MPa.
 */
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const area = (d) => Math.PI * d * d / 4;

export const MM = 1e-3;
export const MPA = 1e6;

function normalizedShares(loads) {
  const raw = loads.weights;
  const tot = raw.reduce((s, v) => s + (finite(v) ? v : 0), 0);
  const valid = raw.every((v) => finite(v) && v >= 0) && tot > 0;
  return { valid, shares: valid ? raw.map((v) => v / tot) : [null, null, null] };
}

/** Leg preload targets in N (R10 preload()). Works in the app's units. */
export function preloadTargets(c) {
  const p = c.preload;
  const g = c.geometry;
  const sy = c.materials.Sy;
  const As = area(g.bolt_major_min - 0.938194 * g.pitch);
  const P = p.method === 'fraction' && finite(p.fraction) && finite(sy) ? p.fraction * sy * As
    : p.method === 'force' && finite(p.force_kN) ? 1000 * p.force_kN
      : p.method === 'torque' && finite(p.torque_Nm) && finite(p.K) && p.K > 0 ? 1000 * p.torque_Nm / (p.K * g.rod_d)
        : p.method === 'gross' && finite(p.gross_MPa) ? p.gross_MPa * area(g.rod_d) : NaN;
  return { P, As_mm2: As, targets: [p.left_N === null ? P : p.left_N, p.right_N === null ? P : p.right_N] };
}

/** R10 validate(): a list of reasons the case cannot be solved; empty means solvable. */
export function validateCase(c) {
  const w = [];
  if (!c || typeof c !== 'object' || !c.geometry || !c.analysis || !c.contact || !c.loads || !c.materials || !c.preload) return ['RG-FEA-1 case must have geometry, materials, preload, loads, contact and analysis.'];
  const g = c.geometry;
  const a = c.analysis;
  const p = c.contact;
  const l = c.loads;
  const requirePos = (name, v) => { if (!finite(v) || v <= 0) w.push(`${name} must be positive for the FE equations.`); };
  for (const k of ['carrier_od', 'rod_d', 'bolt_B', 'bolt_C', 'bolt_D', 'pitch', 'bolt_major_min']) requirePos(k, g[k]);
  if (g.guide_B_mm != null) requirePos('M1 hole centre spacing', g.guide_B_mm);
  requirePos('root diameter', g.bolt_major_min - 1.226869 * g.pitch);
  requirePos('E', c.materials.E);
  if (g.memberModel === 'Flexible beam') {
    requirePos('M1 E', c.materials.memberE);
    requirePos('M1 stress limit', c.materials.memberSm);
    requirePos('M1 end allowance', g.end);
    requirePos('M1 back allowance', g.back);
    if (!g.sectionData || ![1, 2, 3, 4].every((i) => finite(g.sectionData[i]) && g.sectionData[i] > 0)) w.push('Flexible M1 requires a positive catalogue mass, I, Z and shear area.');
  }
  requirePos('density', c.materials.density);
  requirePos('M1 / plate density', c.materials.memberDensity);
  for (const k of ['memberGravityFraction', 'plateGravityFraction']) if (!finite(l[k]) || l[k] < 0 || l[k] > 1) w.push(`${k} must be an explicit fraction 0–1.`);
  if (!finite(a.eventStep) || a.eventStep <= 0 || a.eventStep > 1) w.push('First-event bracket normalized step must be in (0,1].');
  if (!finite(p.guideClearance_mm) || p.guideClearance_mm < 0) w.push('Enter a nonnegative lateral guide radial clearance.');
  requirePos('elastic screening stress', c.materials.Sm);
  for (const k of ['kn', 'kt', 'lowerKn', 'lowerKt']) requirePos(k, p[k]);
  for (const k of ['segments', 'steps', 'iterations', 'forceTol', 'minStep', 'maxAngle_deg', 'rotationLimit_deg']) requirePos(k, a[k]);
  if (!finite(a.segments) || a.segments > 192 || a.segments < 4) w.push('Mesh range is 4–192 crown elements for this browser release.');
  if (!Number.isInteger(a.steps) || a.steps > 1000 || !Number.isInteger(a.iterations) || a.iterations > 200) w.push('Step/iteration range exceeded (1000 / 200).');
  if ([p.muUpper, p.muLower].some((v) => !finite(v) || v < 0)) w.push('Friction coefficients must be nonnegative.');
  if (preloadTargets(c).targets.some((v) => !finite(v) || v < 0)) w.push('Resolved leg targets must be finite and nonnegative.');
  if (!g.sectionData && l.gravity > 0) w.push('Select an explicit local M1 section (Auto does not define geometry).');
  if (!finite(g.plate_t_mm) || g.plate_t_mm < 0) w.push('Plate thickness undefined.');
  if (!finite(l.gravity) || l.gravity < 0) w.push('Gravity must be finite and nonnegative.');
  if (!finite(l.loadY) || (l.mode !== 'payload' && !finite(l.vertical_kN)) || (l.mode === 'torque' && !finite(l.torque_kNm))) w.push('Active load height, vertical force or torque is undefined.');
  if (l.mode === 'payload') {
    const { valid, shares } = normalizedShares(l);
    const moment = valid && finite(l.payload) && shares.every((f, i) => f === 0 || finite(l.positions[i]));
    if (!moment || l.payload < 0) w.push('Payload distribution undefined.');
  }
  return w;
}

const len = (v) => (v == null ? v : v * MM);
const pa = (v) => (v == null ? v : v * MPA);

/** Build the SI model input from a validated RG-FEA-1 case. */
export function toSI(c) {
  const g = c.geometry;
  const m = c.materials;
  const ct = c.contact;
  const l = c.loads;
  const a = c.analysis;
  const sd = g.sectionData;
  const pre = preloadTargets(c);
  const shares = normalizedShares(l);
  return Object.freeze({
    geometry: {
      carrierRadius: g.carrier_od * MM / 2,
      rodDiameter: len(g.rod_d),
      boltB: len(g.bolt_B),
      boltC: len(g.bolt_C),
      boltD: len(g.bolt_D),
      pitch: len(g.pitch),
      majorMin: len(g.bolt_major_min),
      fitMode: g.fit_mode,
      plateThickness: len(g.plate_t_mm),
      plateX: len(g.plate_x_mm),
      plateZ: len(g.plate_z_mm),
      guideSpacing: g.guide_B_mm == null ? null : len(g.guide_B_mm),
      memberModel: g.memberModel,
      end: len(g.end),
      back: len(g.back),
      nutAF: len(g.nut_af_mm),
      nutH: len(g.nut_h_mm),
      locknutAF: len(g.locknut_af_mm),
      locknutH: len(g.locknut_h_mm),
      nutsPerLeg: g.nuts_per_leg,
      washersPerLeg: g.washers_per_leg,
      washerOD: len(g.washer_od_mm),
      washerID: len(g.washer_id_mm),
      washerH: len(g.washer_h_mm),
      nutFace: len(g.nut_face_mm),
      holeExtra: len(g.hole_extra),
      rootAllow: len(g.root_allow),
      edge: len(g.edge),
      section: sd ? { name: sd[0], massPerLength: sd[1], I: sd[2] * 1e-12, Z: sd[3] * 1e-9, shearArea: sd[4] * 1e-6, b: len(sd[5]), tw: len(sd[6]), tf: len(sd[9]), r1: len(sd[11]) } : null,
      carrierModel: g.carrierModel,
      carrierWall: len(g.carrierWall),
      carrierWidth: len(g.carrierWidth),
      carrierHarmonics: g.carrierHarmonics,
      carrierPi: pa(g.carrierPi),
      carrierPo: pa(g.carrierPo),
    },
    materials: {
      E: pa(m.E), Sm: pa(m.Sm), memberE: pa(m.memberE), memberSm: pa(m.memberSm), carrierE: pa(m.carrierE), density: m.density, memberDensity: m.memberDensity,
      // Coupled seat option (R10 seatAxialCompliance): N*mm/rad -> N*m/rad, N/mm^3 -> N/m^3; tilts stay in degrees for R10's own range check.
      seatCoupling: m.seatCoupling,
      seatTiltDeg: [m.seatTiltLeft_deg, m.seatTiltRight_deg],
      transverseK: m.transverseK == null ? m.transverseK : m.transverseK * 1e-3,
      transverseSeatK: m.transverseSeatK == null ? m.transverseSeatK : m.transverseSeatK * 1e9,
    },
    contact: {
      kn: ct.kn * 1e6, kt: ct.kt * 1e6, lowerKn: ct.lowerKn * 1e3, lowerKt: ct.lowerKt * 1e3, muUpper: ct.muUpper, muLower: ct.muLower, guideClearance: len(ct.guideClearance_mm),
    },
    preload: { targets: pre.targets.slice(), schedule: c.preload.schedule, frictionlessInstall: c.preload.installFriction === 'frictionless' },
    loads: {
      mode: l.mode,
      shares: shares.shares,
      payload: finite(l.payload) ? 1000 * l.payload : null,
      positions: l.positions.map((v) => (finite(v) ? v * MM : v)),
      loadY: len(l.loadY),
      vertical: finite(l.vertical_kN) ? 1000 * l.vertical_kN : null,
      torque: finite(l.torque_kNm) ? 1000 * l.torque_kNm : null,
      gravity: l.gravity,
      memberGravityFraction: l.memberGravityFraction,
      plateGravityFraction: l.plateGravityFraction,
      direction: l.direction,
      reverse: l.reverse,
    },
    analysis: {
      segments: a.segments, steps: a.steps, iterations: a.iterations, forceTol: a.forceTol, minStep: a.minStep, eventStep: a.eventStep,
      maxAngle: a.maxAngle_deg * Math.PI / 180, rotationLimit_deg: a.rotationLimit_deg,
    },
  });
}
