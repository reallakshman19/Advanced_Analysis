/**
 * Integral weld neck flange hand calculation in the Appendix 2 style
 * (ASME VIII-1 Appendix 2 loads and moment arms, with the VIII-2 4.16
 * curve fits for F, V and f and the 4.16 external moment term Moe).
 *
 * METHOD SOURCE: transcribed from the formulas of the owner's 18 inch flange
 * leakage workbook (sheet FLANGECHK), not from a controlled ASME edition.
 * Every equation and curve-fit coefficient here must be confirmed against
 * the owner's controlled copy before a result is used for design.
 *
 * Units: mm, N, MPa; the external moment Me is in N m.
 *
 * Where the workbook makes a choice that a plain reading of the method does
 * not, the choice is an option with a plain default, so a comparison with
 * the workbook reports each difference instead of hiding it:
 *   areaPiOver4          pi/4 in H and HD        (workbook 0.785)
 *   gasketPi             pi in Hp                 (workbook 3.14)
 *   effectiveWidth       'SI_2_5': b = 2.5 sqrt(b0) for b0 > 6 mm
 *                        'INCH_FORM': b = 0.5 sqrt(b0 / 25.4) * 25.4 (workbook)
 *   operatingBoltAllowableMultiplier  on Sb in Am and the operating bolt check (workbook 2)
 *   rigidityFactor       multiplier on J           (workbook 1.013)
 * Two workbook choices are kept as they are, because they define the method
 * rather than a constant: XH is capped at 2, and the external loads enter the
 * required bolt area (Fa + 4 |Me| / G) and the operating moment (Moe) but not
 * the bolt load Wo or the operating bolt stress.
 * Me enters both by its size (owner decision, 2026-12-23). A bending moment
 * opens one side of the joint whichever way it turns, so its sign must not
 * lower the result; the workbook takes the sign as typed. Fa keeps its sign.
 */

import { boltNominalDiameterMm } from './flange-profile.js';

export const APPENDIX_2_HAND_CALC_STATUS = 'TRANSCRIBED_FROM_OWNER_WORKBOOK_NOT_VERIFIED_AGAINST_CONTROLLED_EDITION';

export const HAND_CALC_DEFAULT_OPTIONS = Object.freeze({
  areaPiOver4: Math.PI / 4,
  gasketPi: Math.PI,
  effectiveWidth: 'SI_2_5',
  narrowGasketLimit: 6,
  operatingBoltAllowableMultiplier: 1,
  rigidityFactor: 1,
  KR: 0.3,
});

/** The workbook's own choices, for reproducing its numbers. */
export const WORKBOOK_HAND_CALC_OPTIONS = Object.freeze({
  ...HAND_CALC_DEFAULT_OPTIONS,
  areaPiOver4: 0.785,
  gasketPi: 3.14,
  effectiveWidth: 'INCH_FORM',
  operatingBoltAllowableMultiplier: 2,
  rigidityFactor: 1.013,
});

const REQUIRED = {
  geometry: ['A', 'B', 'C', 't', 'g0', 'g1', 'h', 'boltCount', 'boltDia', 'boltRootArea', 'gasketId', 'gasketOd', 'faceId', 'faceOd'],
  gasket: ['m', 'y'],
  design: ['P', 'Fa', 'Me'],
  allowables: ['Sfo', 'Sfa', 'Sb', 'Sa'],
  modulus: ['Eop', 'Eamb'],
};

/**
 * input: { geometry, corrosion, gasket, design, allowables, modulus }
 *   geometry: A flange OD, B flange ID (bore), C bolt circle, t ring
 *     thickness, g0 hub thickness at the small end, g1 at the large end, h
 *     hub length, boltCount, boltDia (nominal), boltRootArea (per bolt),
 *     gasketId / gasketOd (sealing element), faceId / faceOd (raised face).
 * Returns every intermediate, the stresses and rigidity indices for the
 * operating and gasket seating conditions, and the allowable checks.
 */
export function appendix2HandCalc(input, options = {}) {
  const o = { ...HAND_CALC_DEFAULT_OPTIONS, ...options };
  for (const [group, keys] of Object.entries(REQUIRED)) {
    for (const key of keys) {
      if (!Number.isFinite(input[group]?.[key])) throw new Error(`Hand calculation input ${group}.${key} is missing.`);
    }
  }
  if (!['SI_2_5', 'INCH_FORM'].includes(o.effectiveWidth)) throw new Error(`Unknown effective width rule ${o.effectiveWidth}.`);
  const g = input.geometry;
  const c = input.corrosion ?? 0;
  const { m, y } = input.gasket;
  const { P, Fa, Me } = input.design;
  const { Sfo, Sfa, Sb, Sa } = input.allowables;
  const { Eop, Eamb } = input.modulus;
  const n = g.boltCount;
  const a = g.boltDia;
  const C = g.C;
  const A = g.A;
  const B = g.B;

  // Corroded dimensions.
  const Bcor = B + 2 * c;
  const g1c = g.g1 - c;
  const g0c = g.g0 - c;
  const tc = g.t - c;
  const R = (C - Bcor) / 2 - g1c;

  // Gasket.
  const contactOd = Math.min(g.gasketOd, g.faceOd);
  const contactId = Math.max(g.gasketId, g.faceId);
  const N = (contactOd - contactId) / 2;
  const b0 = N / 2;
  const narrow = b0 <= o.narrowGasketLimit;
  const b = narrow ? b0 : (o.effectiveWidth === 'SI_2_5' ? 2.5 * Math.sqrt(b0) : 0.5 * 25.4 * Math.sqrt(b0 / 25.4));
  const G = narrow ? (contactOd + contactId) / 2 : contactOd - 2 * b;

  // Loads.
  const H = o.areaPiOver4 * G * G * P;
  const Hp = 2 * b * o.gasketPi * G * m * P;
  const HD = o.areaPiOver4 * Bcor * Bcor * P;
  const HT = H - HD;
  const Wo = Math.max(H + Hp, 0);
  const Wg = Math.PI * y * G * b;
  const HG = Wo - H;
  const AmOperating = (Wo + Fa + (4 * 1000 * Math.abs(Me)) / G) / (o.operatingBoltAllowableMultiplier * Sb);
  const AmSeating = Wg / Sa;
  const Am = Math.max(AmOperating, AmSeating);
  const Ab = n * g.boltRootArea;
  const W = (Sa * (Am + Ab)) / 2;

  // Bolt spacing.
  const BsMax = 2 * a + (6 * tc) / (m + 0.5);
  const Bs = C * Math.sin(Math.PI / n);
  const Bsc = Math.max(Math.sqrt(Bs / (2 * a + tc)), 1);

  // Moment arms.
  const hG = (C - G) / 2;
  const hT = (R + g1c + hG) / 2;
  const hD = R + g1c / 2;

  // Flange factors (VIII-2 4.16 curve fits as transcribed from the workbook).
  const XG = g1c / g0c;
  const h0 = Math.sqrt(Bcor * g0c);
  const XHraw = g.h / h0;
  const XH = Math.min(2, XHraw);
  const { F, V1, V2, V, f } = integralHubFactors(XG, XH);
  const e = F / h0;
  const K = A / Bcor;
  const Yf = (1 / (K - 1)) * (0.66845 + 5.7169 * ((K * K * Math.log10(K)) / (K * K - 1)));
  const T = (K * K * (1 + 8.55246 * Math.log10(K)) - 1) / ((1.0472 + 1.9448 * K * K) * (K - 1));
  const U = (K * K * (1 + 8.55246 * Math.log10(K)) - 1) / (1.36136 * (K * K - 1) * (K - 1));
  const Z = (K * K + 1) / (K * K - 1);
  const d = (U * g0c * g0c * h0) / V;
  const L = (tc * e + 1) / T + tc ** 3 / d;

  // Flange inertia terms for Moe.
  const Gavg = 0.5 * (g.g0 + g.g1);
  const Ar = 0.5 * (A - B);
  const thick = g.t >= Gavg;
  const Aa = thick ? Ar - c : g.h + tc;
  const Bb = thick ? tc : Gavg;
  const Cc = thick ? g.h : Ar - Gavg - c;
  const Ddg = thick ? Gavg - c : tc;
  const Kab = Aa * Bb ** 3 * (1 / 3 - 0.21 * (Bb / Aa) * (1 - (1 / 12) * (Bb / Aa) ** 4));
  const Kcd = Cc * Ddg ** 3 * (1 / 3 - 0.105 * (Ddg / Cc) * (1 - (1 / 192) * (Ddg / Cc) ** 4));
  const Ip = Kab + Kcd;
  const I = (0.0874 * L * g0c * g0c * h0 * Bcor) / V;

  // Moments (N mm).
  const MD = HD * hD * Bsc;
  const MT = HT * hT * Bsc;
  const MG = HG * hG * Bsc;
  const Moe = 4 * Math.abs(Me) * 1000 * (I / (0.3846 * Ip + I)) * (hD / (C - 2 * hD)) + Fa * hD;
  const Mop = MD + MT + MG + Moe;
  const Matm = W * hG * Bsc;

  const stresses = (M) => {
    const SH = (f * M) / (L * g1c * g1c * Bcor);
    const SR = (((4 / 3) * tc * e + 1) * M) / (L * tc * tc * Bcor);
    const ST = (Yf * M) / (tc * tc * Bcor) - Z * SR;
    return { SH, SR, ST, SA: (SH + Math.max(SR, ST)) / 2 };
  };
  const rigidity = (M, E) => (o.rigidityFactor * 52.14 * V * M) / (Bsc * L * E * g0c * g0c * o.KR * h0);
  const operating = { M: Mop, ...stresses(Mop), boltStress: Wo / Ab, J: rigidity(Mop, Eop) };
  const seating = { M: Matm, ...stresses(Matm), boltStress: Wg / Ab, J: rigidity(Matm, Eamb) };
  const check = (actual, allowed) => ({ actual, allowed, ratio: actual / allowed, pass: actual <= allowed });
  const checks = (s, Sf, Sbolt) => ({
    SH: check(s.SH, 1.5 * Sf), SR: check(s.SR, Sf), ST: check(s.ST, Sf), SA: check(s.SA, Sf),
    boltStress: check(s.boltStress, Sbolt), J: check(s.J, 1),
  });
  return {
    status: APPENDIX_2_HAND_CALC_STATUS,
    options: o,
    design: { P, Fa, Me },
    corroded: { Bcor, g1c, g0c, tc, R },
    gasket: { N, b0, b, G, narrow },
    loads: { H, Hp, HD, HT, HG, Wo, Wg, AmOperating, AmSeating, Am, Ab, W, boltAreaAdequate: Ab >= Am },
    boltSpacing: { Bs, BsMax, Bsc, withinMax: Bs <= BsMax },
    arms: { hG, hT, hD },
    factors: { XG, h0, XHraw, XH, XHcapped: XHraw > 2, F, V1, V2, V, f, e, K, Y: Yf, T, U, Z, d, L },
    inertia: { Gavg, Ar, Aa, Bb, Cc, Ddg, Kab, Kcd, Ip, I },
    moments: { MD, MT, MG, Moe, Mop, Matm },
    operating,
    seating,
    checks: {
      operating: checks(operating, Sfo, o.operatingBoltAllowableMultiplier * Sb),
      seating: checks(seating, Sfa, Sa),
    },
  };
}

/**
 * Integral hub factors F, V and f from the VIII-2 4.16 curve fits of the
 * Appendix 2 figures (2-7.2, 2-7.3 and 2-7.6), for XG = g1 / g0 and
 * XH = h / h0 (the caller caps XH at 2). V uses the first fit for
 * XH <= 0.5 and the second above it; f is at least 1.
 */
export function integralHubFactors(XG, XH) {
  const lg = Math.log(XG); const lh = Math.log(XH);
  const F = 0.897697 - 0.297012 * lg + 9.5257e-3 * lh + 0.123586 * lg ** 2 + 0.035858 * lh ** 2 - 0.194422 * lg * lh
    - 0.0181259 * lg ** 3 + 0.012936 * lh ** 3 - 0.0377693 * lg * lh ** 2 + 0.0273791 * lg ** 2 * lh;
  const V1 = 0.500244 + 0.227914 / XG - 1.87071 * XH - 0.34441 / XG ** 2 + 2.49189 * XH ** 2 + 0.873446 * (XH / XG)
    + 0.189953 / XG ** 3 - 1.06082 * XH ** 3 - 1.4997 * (XH ** 2 / XG) + 0.719413 * (XH / XG ** 2);
  const V2 = 0.0144868 - 0.135977 / XG - 0.0461919 / XH + 0.560718 / XG ** 2 + 0.0529829 / XH ** 2 + 0.244313 / (XG * XH)
    + 0.113929 / XG ** 3 - 0.00928265 / XH ** 3 - 0.0266293 / (XG * XH ** 2) - 0.217008 / (XG ** 2 * XH);
  const V = XH <= 0.5 ? V1 : V2;
  const fFit = (0.0927779 - 0.0336633 * XG + 0.964176 * XG ** 2 + 0.0566286 * XH + 0.347074 * XH ** 2 - 4.18699 * XH ** 3)
    / (1 - 5.96093e-3 * XG + 1.62904 * XH + 3.49329 * XH ** 2 + 1.39052 * XH ** 3);
  return { F, V1, V2, V, fFit, f: Math.max(fFit, 1) };
}

/** App 2 rigidity index J is the predicted ring rotation over KR, in degrees. */
export function rigidityRotationDeg(J, { KR = HAND_CALC_DEFAULT_OPTIONS.KR, rigidityFactor = 1 } = {}) {
  return (J * KR) / rigidityFactor;
}

/**
 * Hand-calculation input for a pinned flange profile, following the
 * workbook's geometry conventions: t is the B16.5 tf (which includes the
 * 2 mm raised face for Class 150 and 300), g0 and g1 are the hub wall at the
 * weld end and at the ring from the profile bore, and h = Y - tf.
 * inputs is PLACEHOLDER_INPUTS or the same shape; design gives P (MPa) and
 * the optional external axial force Fa (N) and moment Me (N m).
 *
 * options.excludeRaisedFace (owner choice 2026-12-16, off by default): when
 * true and tf includes the raised face (Class 150 and 300), t = tf - RF
 * height. h stays Y - tf, so the hub keeps its length. For Class 400 and
 * above tf already leaves the raised face out, so t is tf either way.
 */
export function handCalcInputFromProfile(profile, inputs, { P, Fa = 0, Me = 0 }, { excludeRaisedFace = false } = {}) {
  const rootArea = inputs.boltRootArea[profile.boltSize];
  if (!Number.isFinite(rootArea)) throw new Error(`${profile.referenceId}: no bolt root area for bolt size ${profile.boltSize}.`);
  const E = inputs.material.elasticModulus;
  return {
    geometry: {
      A: profile.flangeOd,
      B: profile.bore,
      C: profile.boltCircleDia,
      t: ringThicknessForHandCalc(profile, { excludeRaisedFace }),
      g0: (profile.hubDiaAtWeld - profile.bore) / 2,
      g1: (profile.hubDiaAtRing - profile.bore) / 2,
      h: profile.lengthThroughHub - profile.flangeThickness,
      boltCount: profile.boltCount,
      boltDia: boltNominalDiameterMm(profile.boltSize),
      boltRootArea: rootArea,
      gasketId: profile.gasket.sealingElementId,
      gasketOd: profile.gasket.sealingElementOd,
      faceId: profile.bore,
      faceOd: profile.raisedFaceDia,
    },
    corrosion: 0,
    gasket: { m: inputs.gasket.m, y: inputs.gasket.y },
    design: { P, Fa, Me },
    allowables: { Sfo: inputs.flangeAllowable.Sfo, Sfa: inputs.flangeAllowable.Sfa, Sb: inputs.boltAllowable.Sb, Sa: inputs.boltAllowable.Sa },
    modulus: { Eop: E, Eamb: E },
  };
}

/**
 * Ring thickness t for the hand calculation: the B16.5 tf, less the raised
 * face height when excludeRaisedFace is set and tf includes the raised face.
 */
export function ringThicknessForHandCalc(profile, { excludeRaisedFace = false } = {}) {
  if (typeof excludeRaisedFace !== 'boolean') throw new Error('excludeRaisedFace must be true or false.');
  return excludeRaisedFace && profile.raisedFaceIncludedInTf
    ? profile.flangeThickness - profile.raisedFaceHeight
    : profile.flangeThickness;
}

/**
 * FEA loads matching a hand calculation without external loads: bolt load W
 * at bolt-up and Wo in operation, and the gasket reaction on a band of
 * width b centred on the reaction diameter G.
 */
export function feaLoadsFromHandCalc(hand) {
  const { G, b } = hand.gasket;
  if (hand.design.Fa !== 0 || hand.design.Me !== 0) throw new Error('The axisymmetric model cannot carry the external moment; run the hand calculation with Fa = Me = 0 for this comparison.');
  return {
    pressure: hand.design.P,
    boltLoadSeating: hand.loads.W,
    boltLoadOperating: hand.loads.Wo,
    gasketBand: { innerRadius: (G - b) / 2, outerRadius: (G + b) / 2, basis: 'APPENDIX_2_REACTION_DIAMETER_G_WIDTH_B' },
  };
}
