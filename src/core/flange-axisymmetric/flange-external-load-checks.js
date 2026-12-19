/**
 * External load checks on a B16.5 flanged joint, beside the Appendix 2 hand
 * calculation: the ASME III NC-3658.3 flange moment limits, the Kellogg
 * equivalent pressure, and the rigidity index J written from chart factors
 * (ASME VIII-2 old Appendix M, equation M-400(1), the same equation as
 * VIII-1 Appendix 2, 2-14).
 *
 * METHOD SOURCE: equations as written in the CAESAR II User's Guide
 * (Hexagon, version 13: "NC-3658.3 flange check" and "Equivalent pressure
 * method"), and in the owner's workbooks (CRF-4-1: "Ithaca NC-3658.3 Flange
 * Allowables-D15C.xlsx" and "Integral-type Flange Rigidity Calc - ASME VIII
 * Div 2 App M - UNCHECKED.xls"). Not checked against a controlled copy of
 * ASME III or VIII; confirm before a result is used for design.
 *
 * Units: mm, N, MPa; moments in N m.
 */

export const EXTERNAL_LOAD_CHECKS_STATUS = 'EQUATIONS_FROM_CAESAR_II_GUIDE_AND_OWNER_WORKBOOKS_NOT_VERIFIED_AGAINST_CONTROLLED_EDITION';

/** 1 psi in MPa (1 lbf/in2 = 4.4482216152605 N / 645.16 mm2). */
export const PSI_TO_MPA = 4.4482216152605 / 645.16;

/**
 * NC-3658.3(a)(2): Mfs <= 3125 (Sy / 36,000) C Ab and Mfd <= 6250 (Sy / 36,000) C Ab,
 * with C in inches, Ab in square inches, Sy in psi and the moment in in-lb;
 * Sy / 36,000 is not taken above 1. In SI the constant 3125 psi and the
 * reference yield 36,000 psi become the stresses below, so the moment comes
 * out in N mm from C in mm and Ab in mm2.
 */
export const NC_3658_3_PLAIN = Object.freeze({
  sustainedConstantMpa: 3125 * PSI_TO_MPA,
  occasionalConstantMpa: 6250 * PSI_TO_MPA,
  referenceYieldMpa: 36000 * PSI_TO_MPA,
});

/** The Ithaca workbook's SI rounding: Mfs <= 21.7 (Sy / 250) C Ab (Sy / 250 not above 1). */
export const NC_3658_3_WORKBOOK = Object.freeze({
  sustainedConstantMpa: 21.7,
  occasionalConstantMpa: 43.4,
  referenceYieldMpa: 250,
});

/** NC-3658.3 applies only where the bolting allowable at 100 F (38 C) is at least 20,000 psi. */
export const NC_3658_3_MIN_BOLT_ALLOWABLE_MPA = 20000 * PSI_TO_MPA;

export const LOAD_CATEGORIES = Object.freeze(['SUSTAINED', 'OCCASIONAL']);

function finite(value, name) {
  if (!Number.isFinite(value)) throw new Error(`${name} must be a number.`);
  return value;
}
function positive(value, name) {
  if (!(Number.isFinite(value) && value > 0)) throw new Error(`${name} must be a number above 0.`);
  return value;
}

/**
 * NC-3658.3 flange moment check.
 * input: { C bolt circle (mm), Ab total bolt root area (mm2), Sy flange yield
 *   at design temperature (MPa), bendingNm, torsionNm (N m), loadCategory
 *   SUSTAINED (Mfs) or OCCASIONAL (Mfd, which includes the dynamic loads),
 *   boltAllowableAmbient (MPa, optional, for the applicability test),
 *   P design pressure and ratingPressure (MPa, optional, for (a)(1)) }
 * The moment checked is the bending or the torsional moment, whichever is
 * greater (they are not combined).
 */
export function nc3658_3Check(input, constants = NC_3658_3_PLAIN) {
  const C = positive(input.C, 'Bolt circle C');
  const Ab = positive(input.Ab, 'Total bolt area Ab');
  const Sy = positive(input.Sy, 'Flange yield Sy');
  const bending = Math.abs(finite(input.bendingNm ?? 0, 'Bending moment'));
  const torsion = Math.abs(finite(input.torsionNm ?? 0, 'Torsional moment'));
  const category = input.loadCategory ?? 'SUSTAINED';
  if (!LOAD_CATEGORIES.includes(category)) throw new Error(`Unknown load category ${category}.`);
  const yieldFactor = Math.min(Sy / constants.referenceYieldMpa, 1);
  const constant = category === 'SUSTAINED' ? constants.sustainedConstantMpa : constants.occasionalConstantMpa;
  const allowedNm = (constant * yieldFactor * C * Ab) / 1000;
  const momentNm = Math.max(bending, torsion);
  const moment = {
    id: 'ncMoment',
    actual: momentNm,
    allowed: allowedNm,
    ratio: momentNm / allowedNm,
    pass: momentNm <= allowedNm,
    governedBy: torsion > bending ? 'TORSION' : 'BENDING',
  };
  const boltAllowable = input.boltAllowableAmbient;
  const boltingQualifies = Number.isFinite(boltAllowable) ? boltAllowable >= NC_3658_3_MIN_BOLT_ALLOWABLE_MPA : null;
  let pressure = null;
  if (Number.isFinite(input.ratingPressure) && Number.isFinite(input.P)) {
    const ratio = input.P / input.ratingPressure;
    pressure = { id: 'ncPressure', actual: input.P, allowed: input.ratingPressure, ratio, pass: input.P <= input.ratingPressure };
  }
  return Object.freeze({
    status: EXTERNAL_LOAD_CHECKS_STATUS,
    constants,
    loadCategory: category,
    symbol: category === 'SUSTAINED' ? 'Mfs' : 'Mfd',
    yieldFactor,
    yieldFactorCapped: Sy / constants.referenceYieldMpa > 1,
    boltingQualifies,
    minBoltAllowable: NC_3658_3_MIN_BOLT_ALLOWABLE_MPA,
    moment: Object.freeze(moment),
    pressure: pressure && Object.freeze(pressure),
  });
}

/**
 * Kellogg equivalent pressure: Peq = 16 M / (pi G^3) + 4 F / (pi G^2), added
 * to the design pressure and compared with the flange rating at temperature
 * (times a factor, 1 unless the owner enters one for occasional loads).
 * F is taken as its absolute value, as CAESAR II does. G is the gasket
 * reaction diameter (mm), M the bending moment (N m), F the axial force (N).
 */
export function kelloggEquivalentPressure({ P, axialForce = 0, bendingNm = 0, G, ratingPressure = null, ratingFactor = 1 }) {
  finite(P, 'Design pressure P');
  positive(G, 'Gasket reaction diameter G');
  positive(ratingFactor, 'Rating factor');
  const M = Math.abs(finite(bendingNm, 'Bending moment')) * 1000;
  const F = Math.abs(finite(axialForce, 'Axial force'));
  const momentTerm = (16 * M) / (Math.PI * G ** 3);
  const forceTerm = (4 * F) / (Math.PI * G * G);
  const Peq = momentTerm + forceTerm;
  const total = P + Peq;
  const allowed = Number.isFinite(ratingPressure) ? ratingPressure * ratingFactor : null;
  return Object.freeze({
    status: EXTERNAL_LOAD_CHECKS_STATUS,
    G,
    momentTerm,
    forceTerm,
    Peq,
    total,
    // The same load as a force on the gasket circle, the form the joint FEA applies.
    equivalentForce: Peq * Math.PI * G * G / 4,
    ratingPressure: Number.isFinite(ratingPressure) ? ratingPressure : null,
    ratingFactor,
    allowed,
    ratio: allowed === null ? null : total / allowed,
    pass: allowed === null ? null : total <= allowed,
  });
}

/**
 * Rigidity index J from chart factors, as old ASME VIII-2 Appendix M
 * equation M-400(1) and VIII-1 Appendix 2, 2-14 write it for an integral
 * flange: J = 52.14 V Mo / (L E g0^2 KI h0), with h0 = sqrt(B g0),
 * e = F / h0, d = U h0 g0^2 / V and L = (t e + 1) / T + t^3 / d.
 * Mo in N mm. Used to reproduce the owner's App M workbook, whose factors
 * T, U, V and F are read off the charts.
 */
export function rigidityIndexFromFactors({ Mo, E, g0, B, t, KI = 0.3, T, U, V, F }) {
  for (const [name, value] of Object.entries({ Mo, E, g0, B, t, KI, T, U, V, F })) finite(value, name);
  const h0 = Math.sqrt(B * g0);
  const e = F / h0;
  const d = (U * h0 * g0 * g0) / V;
  const L = (t * e + 1) / T + t ** 3 / d;
  const J = (52.14 * V * Mo) / (L * E * g0 * g0 * KI * h0);
  return Object.freeze({ h0, e, d, L, J, pass: J <= 1 });
}

/** The K factors T and U from the VIII-2 4.16 curve fits the hand calculation uses. */
export function shapeFactorsForK(K) {
  positive(K - 1, 'K - 1');
  const lg = Math.log10(K);
  const T = (K * K * (1 + 8.55246 * lg) - 1) / ((1.0472 + 1.9448 * K * K) * (K - 1));
  const U = (K * K * (1 + 8.55246 * lg) - 1) / (1.36136 * (K * K - 1) * (K - 1));
  return { T, U };
}
