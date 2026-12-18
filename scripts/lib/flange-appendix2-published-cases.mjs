/**
 * The published worked examples behind the flange Appendix 2 benchmark
 * (scripts/flange-appendix2-published-benchmark.mjs) and the validation record
 * (scripts/flange-validation-record.mjs), in one table so the two cannot
 * drift apart.
 *
 * Each value a source prints is kept in the source's own units with q(value,
 * unit); .si is the same value in the hand calculation's units (mm, N, MPa,
 * N mm). sourceInputs lists the inputs as the source prints them, so the
 * record can show them beside the values the hand calculation was given.
 * Only numbers are taken from the sources (secondary sources, not controlled
 * ASME editions); each case names its source and pages.
 */
import {
  HAND_CALC_DEFAULT_OPTIONS,
  flangeProfileFromPinnedRows,
  handCalcInputFromProfile,
  workbookSourcedInputs,
} from '../../src/core/flange-axisymmetric/index.js';

export const IN = 25.4;
export const PSI = 0.00689475729;
export const LBF = 4.4482216152605;
export const KGF = 9.80665;
export const APP2 = Object.freeze({ ...HAND_CALC_DEFAULT_OPTIONS, effectiveWidth: 'INCH_FORM' });

/** Unit name -> factor to the hand calculation's units. */
export const UNIT_TO_SI = Object.freeze({
  '': 1, mm: 1, MPa: 1, N: 1, 'N mm': 1, mm2: 1, 'mm3': 1, '1/mm': 1,
  in: IN, in2: IN * IN, in3: IN ** 3, '1/in': 1 / IN, psi: PSI, lb: LBF, 'in-lb': LBF * IN, 'ft-lb': 12 * LBF * IN,
  kgf: KGF, 'kgf-m': KGF * 1000,
});
/** A value as a source prints it. */
export function q(value, unit = '') {
  const factor = UNIT_TO_SI[unit];
  if (factor === undefined) throw new Error(`Unknown unit ${unit}`);
  return Object.freeze({ value, unit, si: value * factor });
}

// A flange profile for the FEA from a published case's dimensions. A 1.6 mm
// raised face is added under the gasket (a face height of 0 gives degenerate
// elements); it is not in Appendix 2's ring thickness.
export function customProfile(id, g) {
  return {
    schema: 'flange-axisymmetric-profile/v1', referenceId: id, nps: 'custom', classRating: 'custom',
    flangeOd: g.A, flangeThickness: g.t, raisedFaceDia: g.faceOd, raisedFaceHeight: 1.6, raisedFaceIncludedInTf: false,
    hubDiaAtRing: g.B + 2 * g.g1, hubDiaAtWeld: g.B + 2 * g.g0, lengthThroughHub: g.t + g.h,
    ringBackLevel: g.t, hubEndLevel: g.t + g.h, bore: g.B, boreSource: 'PUBLISHED_CASE',
    boltCircleDia: g.C, boltCount: g.boltCount, boltSize: 'custom', boltHoleDia: g.boltDia + 3,
    gasket: { type: 'PUBLISHED', sealingElementId: g.gasketId, sealingElementOd: g.gasketOd, innerRingId: g.gasketId, outerRingOd: g.gasketOd, thickness: 3 },
    conventions: [],
  };
}

/** The PV Elite 2008 (IJESAT) input set for a ring thickness t (mm). */
export function pvElite2008Input(t) {
  const c = 1.5;
  const g = { A: 1325, B: 1117.6 + 2 * c, C: 1230, t, g0: 18 - c, g1: 18 - c, h: 50,
    boltCount: 24, boltDia: 24, boltRootArea: 7506.0 / 24, gasketId: 1117.6, gasketOd: 1180, faceId: 1117.6, faceOd: 1180 };
  return { g, input: { geometry: g, corrosion: 0, gasket: { m: 1, y: 1 * PSI }, design: { P: 0.6895, Fa: 0, Me: 0 },
    allowables: { Sfo: 118, Sfa: 118, Sb: 172.37, Sa: 172.37 }, modulus: { Eop: 196094, Eamb: 196094 } } };
}

export function publishedCases() {
  const cases = [];

  // 1. Codeware COMPRESS sample report (lcec.com): 600# weld neck with a straight
  //    hub (g1 = g0), 24 in bore, 0.125 in corrosion, results at the MAWP.
  {
    const c = 0.125;
    const g = { A: 37 * IN, B: (24 + 2 * c) * IN, C: 33 * IN, t: 4 * IN, g0: (3.03 - c) * IN, g1: (3.03 - c) * IN, h: 6 * IN,
      boltCount: 24, boltDia: 1.5 * IN, boltRootArea: (33.72 / 24) * IN * IN, gasketId: 27 * IN, gasketOd: 29.5 * IN, faceId: 27 * IN, faceOd: 29.5 * IN };
    cases.push({
      key: 'compress-600-straight-hub',
      id: 'COMPRESS sample, 600# straight hub weld neck, 24 in bore',
      source: 'Codeware COMPRESS sample report, published on lcec.com',
      sourceDetail: 'COMPRESS 2016 Build 7600, ASME VIII-1 2015; Standard HB Flange 600#, p. 42/183; https://www.lcec.com/objects/catalog/product/extras/110420_5.pdf',
      confidence: 'High: every input and result is printed',
      tolerance: () => 1.5,
      notes: [
        'Results at the MAWP (1067.68 psi) as printed.',
        'Corrosion 0.125 in is applied in the inputs (B grown, g0 = g1 reduced) and the hand calculation is given corrosion 0.',
        'Bolt root area per bolt is the printed Ab (33.72 in2) over 24 bolts.',
      ],
      sourceInputs: {
        A: q(37, 'in'), B: q(24, 'in'), C: q(33, 'in'), t: q(4, 'in'), g0: q(3.03, 'in'), g1: q(3.03, 'in'), h: q(6, 'in'),
        corrosion: q(0.125, 'in'), boltCount: q(24), boltDia: q(1.5, 'in'), Ab: q(33.72, 'in2'), gasketId: q(27, 'in'), gasketOd: q(29.5, 'in'),
        m: q(2), y: q(2500, 'psi'), P: q(1067.68, 'psi'), Sfo: q(17800, 'psi'), Sfa: q(20000, 'psi'), Sb: q(25000, 'psi'), Sa: q(25000, 'psi'),
        Eop: q(25.85e6, 'psi'), Eamb: q(29.2e6, 'psi'),
      },
      input: { geometry: g, corrosion: 0, gasket: { m: 2, y: 2500 * PSI }, design: { P: 1067.68 * PSI, Fa: 0, Me: 0 },
        allowables: { Sfo: 17800 * PSI, Sfa: 20000 * PSI, Sb: 25000 * PSI, Sa: 25000 * PSI }, modulus: { Eop: 25.85e6 * PSI, Eamb: 29.2e6 * PSI } },
      profile: customProfile('COMPRESS-600-STRAIGHT-HUB', g),
      published: {
        'gasket.b': q(0.3953, 'in'), 'gasket.G': q(28.7094, 'in'), 'loads.Wo': q(843000.55, 'lb'), 'loads.Wg': q(89088.28, 'lb'),
        'loads.HD': q(492872.99, 'lb'), 'loads.HT': q(197938.84, 'lb'), 'loads.HG': q(152188.71, 'lb'),
        'arms.hD': q(2.9225, 'in'), 'arms.hT': q(3.2602, 'in'), 'arms.hG': q(2.1453, 'in'),
        'moments.Mop': q(2412222.1, 'in-lb'), 'moments.Matm': q(1808488.5, 'in-lb'),
        'factors.K': q(1.5258), 'factors.T': q(1.6995), 'factors.Z': q(2.506), 'factors.Y': q(4.7689), 'factors.U': q(5.2405),
        'factors.F': q(0.9089), 'factors.V': q(0.5501), 'factors.f': q(1), 'factors.L': q(0.9381),
        'operating.SH': q(12565, 'psi'), 'operating.SR': q(10445, 'psi'), 'operating.ST': q(3473, 'psi'),
        'seating.SH': q(9420, 'psi'), 'seating.SR': q(7831, 'psi'), 'seating.ST': q(2604, 'psi'),
        'operating.J': q(0.1343), 'seating.J': q(0.0891),
      },
    });
  }

  // 2. PV Elite 2008 output printed in an IJESAT paper on a circular weld neck
  //    forged flange: heat exchanger channel flange, 1117.6 mm bore, 1.5 mm
  //    corrosion. The paper lists t = 34 mm; PV Elite's stresses reproduce with
  //    t = 32.5 mm (34 less the corrosion allowance), which is used here. It
  //    prints y as 0.01 MPa; its seating load Wm2 implies y = 1 psi. The gasket
  //    OD is inferred from the printed G and b.
  {
    const { g, input } = pvElite2008Input(32.5);
    cases.push({
      key: 'pvelite-2008-ijesat-channel',
      id: 'PV Elite example, channel weld neck flange, 1117.6 mm bore',
      source: 'IJESAT paper on circular weld neck forged flange design, PV Elite 2008 output',
      sourceDetail: 'https://ijesat.com/ijesat/files/IEEEFlangeJournalPaper1Updated_1775889194.pdf',
      confidence: 'High: inputs and results printed; ring thickness and y as PV Elite used them (see note)',
      tolerance: () => 2, // seating stresses are printed to whole MPa
      notes: [
        'Ring thickness 32.5 mm: the listed 34 mm less the 1.5 mm corrosion allowance, as PV Elite used it. With 34 mm, operating SR is 9.2% low.',
        'Gasket seating stress y = 1 psi: the paper prints 0.01 MPa, but PV Elite\'s seating load Wm2 matches 1 psi. Wm2 does not govern.',
        'Gasket OD 1180 mm inferred from the printed G and b.',
        'Moments and stresses compared after dividing the hand values by Bsc (Appendix 2 prints them without it).',
      ],
      sourceInputs: {
        A: q(1325, 'mm'), B: q(1117.6, 'mm'), C: q(1230, 'mm'), t: q(34, 'mm'), g0: q(18, 'mm'), g1: q(18, 'mm'), h: q(50, 'mm'),
        corrosion: q(1.5, 'mm'), boltCount: q(24), boltDia: q(24, 'mm'), Ab: q(7506.0, 'mm2'), gasketId: q(1117.6, 'mm'),
        m: q(1), y: q(0.01, 'MPa'), P: q(0.6895, 'MPa'), Sfo: q(118, 'MPa'), Sfa: q(118, 'MPa'), Sb: q(172.37, 'MPa'), Sa: q(172.37, 'MPa'), Eop: q(196094, 'MPa'),
      },
      input, profile: customProfile('PVELITE-CHANNEL', g),
      published: {
        'gasket.b': q(9.953, 'mm'), 'gasket.G': q(1160.094, 'mm'), 'loads.H': q(74315.945, 'kgf'), 'loads.Hp': q(5100.677, 'kgf'), 'loads.Wo': q(79416.617, 'kgf'), 'loads.Wg': q(25.892, 'kgf'),
        'loads.Am': q(4518.2, 'mm2'), 'loads.Ab': q(7506.0, 'mm2'),
        'moments.MD': q(3221, 'kgf-m'), 'moments.MT': q(223, 'kgf-m'), 'moments.MG': q(178, 'kgf-m'), 'moments.Mop': q(3622, 'kgf-m'), 'moments.Matm': q(3694, 'kgf-m'),
        'operating.SH': q(166.54, 'MPa'), 'operating.SR': q(55.36, 'MPa'), 'operating.ST': q(16.80, 'MPa'), 'operating.SA': q(110.95, 'MPa'),
        'seating.SH': q(170, 'MPa'), 'seating.SR': q(56, 'MPa'), 'seating.ST': q(17, 'MPa'), 'seating.SA': q(113, 'MPa'),
        'operating.J': q(0.681),
      },
    });
  }

  // 3. VES software output in an AJER paper comparing PD 5500, EN 13445 and
  //    ASME flange design: body flange #1000 at t = 99 mm. The paper gives no
  //    gasket factors or bolt root area: m 5.5 and y 18,000 psi (Table 2-5.1,
  //    solid flat Monel) and the 1-1/8 in 8UN root area are assumed.
  {
    const g = { A: 1160, B: 980, C: 1100, t: 99, g0: 10, g1: 20, h: 30, boltCount: 48, boltDia: 1.125 * IN, boltRootArea: 0.728 * IN * IN,
      gasketId: 1018, gasketOd: 1050, faceId: 1018, faceOd: 1050 };
    cases.push({
      key: 'ves-ajer-body-flange-1000',
      id: 'VES example, body flange #1000, 980 mm bore',
      source: 'AJER 2020 paper comparing flange design codes, VES software output',
      sourceDetail: 'https://www.ajer.org/papers/Vol-9-issue-3/J09036876.pdf',
      confidence: 'Medium: gasket m, y and bolt root area assumed',
      tolerance: (key) => (key.startsWith('seating.') ? 6 : 2),
      notes: [
        'Not printed by the source and assumed: m 5.5 and y 18,000 psi (solid flat Monel), and the 1-1/8 in 8UN bolt root area 0.728 in2.',
        'The seating bolt load W = (Am + Ab) Sa / 2 depends directly on these, which accounts for the 5% seating difference.',
      ],
      sourceInputs: {
        A: q(1160, 'mm'), B: q(980, 'mm'), C: q(1100, 'mm'), t: q(99, 'mm'), g0: q(10, 'mm'), g1: q(20, 'mm'), h: q(30, 'mm'),
        boltCount: q(48), boltDia: q(1.125, 'in'), gasketId: q(1018, 'mm'), gasketOd: q(1050, 'mm'),
        P: q(2.0, 'MPa'), Sfo: q(138, 'MPa'), Sfa: q(138, 'MPa'), Eop: q(195000, 'MPa'), Eamb: q(202000, 'MPa'),
      },
      input: { geometry: g, corrosion: 0, gasket: { m: 5.5, y: 18000 * PSI }, design: { P: 2.0, Fa: 0, Me: 0 },
        allowables: { Sfo: 138, Sfa: 138, Sb: 25000 * PSI, Sa: 25000 * PSI }, modulus: { Eop: 195000, Eamb: 202000 } },
      profile: customProfile('VES-1000', g),
      published: {
        'operating.SH': q(159.979, 'MPa'), 'operating.SR': q(6.831, 'MPa'), 'operating.ST': q(81.386, 'MPa'),
        'seating.SH': q(180.968, 'MPa'), 'seating.SR': q(7.727, 'MPa'), 'seating.ST': q(92.063, 'MPa'),
      },
    });
  }

  // 4. PV Elite 2012 (January 2012), VIII-1 2010 edition 2011a addenda: channel
  //    weld neck flange (Flng: 3) in the heat exchanger calculation set that
  //    Pressure Vessel Engineering publishes (pveng.com, HeatExchanger_Calcs.pdf,
  //    pp. 11-15). This PV Elite version applies the bolt spacing factor Bsc to
  //    the moments and stresses it prints, so they are compared as printed. The
  //    flange also seats a pass-partition gasket (length 18.125 in, width
  //    0.1565 in, same m and y), which the hand calculation has no term for; m
  //    and y are scaled by k = 1 + lp bPart / (b pi G), which gives the printed
  //    Hp and Wm2 exactly with the same G and b. PV Elite does not corrode t
  //    ("use corrosion allowance in thickness calcs: No"), so t is entered as
  //    1.75 in plus the 0.0625 in allowance. Bolt root area: 3.232 in2 / 16.
  {
    const c = 0.0625, k = 1 + (18.125 * 0.1565) / (0.25 * Math.PI * 18.625);
    const g = { A: 23.5 * IN, B: 18.125 * IN, C: 21.75 * IN, t: (1.75 + c) * IN, g0: 0.1875 * IN, g1: 0.5625 * IN, h: 1.125 * IN,
      boltCount: 16, boltDia: 0.625 * IN, boltRootArea: (3.232 / 16) * IN * IN, gasketId: 18.125 * IN, gasketOd: 19.125 * IN, faceId: 18.125 * IN, faceOd: 19.75 * IN };
    cases.push({
      key: 'pvelite-2012-pveng-channel',
      id: 'PV Elite 2012 sample, channel weld neck flange, 18.125 in bore',
      source: 'Pressure Vessel Engineering, PV Elite 2012 heat exchanger calculation set (pveng.com), Ch. Flange Flng: 3',
      sourceDetail: 'PV Elite 2012 (January 2012), ASME VIII-1 2010 edition, 2011a addenda; pp. 11-15; https://www.pveng.com/wp-content/uploads/2016/06/HeatExchanger_Calcs.pdf',
      confidence: 'High: vendor-published output, every input and result printed; partition gasket folded into m and y',
      publishedIncludesBsc: true,
      tolerance: () => 1.5,
      notes: [
        `Pass-partition gasket (length 18.125 in, width bPart 0.1565 in, mPart 2.5, yPart 2900 psi): the hand calculation has no term for it, so m and y are multiplied by k = 1 + lp bPart / (b pi G) = ${k.toFixed(5)}, which reproduces the printed Hp and Wm2 exactly.`,
        'PV Elite does not take the 0.0625 in corrosion allowance off t, so t is entered as 1.8125 in (the hand calculation takes the allowance off t).',
        'Bolt root area per bolt is the printed Ab (3.232 in2) over 16 bolts (5/8 in UNC).',
        'This PV Elite version prints moments and stresses with the bolt spacing factor Bsc applied (1.1893), so they are compared as printed.',
      ],
      sourceInputs: {
        A: q(23.5, 'in'), B: q(18.125, 'in'), C: q(21.75, 'in'), t: q(1.75, 'in'), g0: q(0.1875, 'in'), g1: q(0.5625, 'in'), h: q(1.125, 'in'),
        corrosion: q(0.0625, 'in'), boltCount: q(16), boltDia: q(0.625, 'in'), Ab: q(3.232, 'in2'), gasketId: q(18.125, 'in'), gasketOd: q(19.125, 'in'),
        faceId: q(18.125, 'in'), faceOd: q(19.75, 'in'), m: q(2.5), y: q(2900, 'psi'), P: q(150, 'psi'),
        Sfo: q(17800, 'psi'), Sfa: q(20000, 'psi'), Sb: q(25000, 'psi'), Sa: q(25000, 'psi'), Eop: q(26.0e6, 'psi'), Eamb: q(29.4e6, 'psi'),
      },
      input: { geometry: g, corrosion: c * IN, gasket: { m: 2.5 * k, y: 2900 * k * PSI }, design: { P: 150 * PSI, Fa: 0, Me: 0 },
        allowables: { Sfo: 17800 * PSI, Sfa: 20000 * PSI, Sb: 25000 * PSI, Sa: 25000 * PSI }, modulus: { Eop: 26.0e6 * PSI, Eamb: 29.4e6 * PSI } },
      profile: customProfile('PVELITE-2012-CHANNEL', { ...g, t: 1.75 * IN, B: (18.125 + 2 * c) * IN, g0: (0.1875 - c) * IN, g1: (0.5625 - c) * IN }),
      published: {
        'gasket.b': q(0.25, 'in'), 'gasket.G': q(18.625, 'in'), 'loads.H': q(40867.09, 'lb'), 'loads.Hp': q(13098.453, 'lb'),
        'loads.HD': q(39238.004, 'lb'), 'loads.HT': q(1629.086, 'lb'), 'loads.Wo': q(53965.543, 'lb'), 'loads.Wg': q(50647.352, 'lb'),
        'loads.Am': q(2.159, 'in2'), 'loads.W': q(67382.77, 'lb'),
        'arms.hD': q(1.5, 'in'), 'arms.hT': q(1.6562, 'in'), 'arms.hG': q(1.5625, 'in'), 'boltSpacing.Bsc': q(1.1893),
        'moments.Mop': q(8129, 'ft-lb'), 'moments.Matm': q(10435, 'ft-lb'),
        'factors.K': q(1.288), 'factors.T': q(1.803), 'factors.U': q(8.595), 'factors.Y': q(7.822), 'factors.Z': q(4.039),
        'factors.F': q(0.736), 'factors.V': q(0.081), 'factors.f': q(2.93), 'factors.L': q(3.161),
        'operating.SH': q(19821.01, 'psi'), 'operating.SR': q(1180.33, 'psi'), 'operating.ST': q(8883.92, 'psi'), 'operating.SA': q(14352.46, 'psi'),
        'seating.SH': q(25442.91, 'psi'), 'seating.SR': q(1515.11, 'psi'), 'seating.ST': q(11403.7, 'psi'), 'seating.SA': q(18423.3, 'psi'),
        'operating.boltStress': q(16697.26, 'psi'), 'seating.boltStress': q(15670.59, 'psi'),
        'operating.J': q(0.593), 'seating.J': q(0.674),
      },
    });
  }

  // 5. ASME PTB-3-2013 Example E4.16.1, reworked to VIII-1 in PTB-4-2013:
  //    integral girth flange, values as quoted on Kezar Engineering's
  //    validation page (kezareng.com/validation; the PTB documents are not
  //    freely published). Only operating SH, J and L are quoted, and no bolting:
  //    the quoted results carry no bolt spacing factor, so 60 bolts of 1 in are
  //    entered to give Bsc = 1. The quoted Mo (206,634.6 in-lb) and L match only
  //    with t = 1.4375 in not reduced by the 0.125 in allowance, so t is entered
  //    as 1.5625 in. b0 = 0.2031 in (sketch 2), G = 29.5 in. y, the allowables
  //    and the seating modulus do not enter these results.
  {
    const c = 0.125, b0 = 0.2031;
    const g = { A: 32.875 * IN, B: 26.0 * IN, C: 31.25 * IN, t: (1.4375 + c) * IN, g0: 0.4375 * IN, g1: 0.8125 * IN, h: 2.125 * IN,
      boltCount: 60, boltDia: 1 * IN, boltRootArea: 0.551 * IN * IN, gasketId: (29.5 - 2 * b0) * IN, gasketOd: (29.5 + 2 * b0) * IN,
      faceId: (29.5 - 2 * b0) * IN, faceOd: (29.5 + 2 * b0) * IN };
    cases.push({
      key: 'ptb4-e4-16-1-integral',
      id: 'PTB-4 E4.16.1, integral girth flange, 26 in bore',
      source: 'ASME PTB-3-2013 / PTB-4-2013 Example E4.16.1, as quoted on kezareng.com/validation',
      sourceDetail: 'PTB-3-2013 pp. 219-227 and PTB-4-2013 p. 294 as quoted; https://kezareng.com/validation',
      confidence: 'Medium: secondary quotation of three results; bolting not quoted (Bsc = 1)',
      tolerance: () => 0.5,
      notes: [
        'Secondary source: the PTB documents are not freely published; values as quoted on Kezar Engineering\'s validation page.',
        'Bolting not quoted. The quoted results carry no bolt spacing factor, so 60 bolts of 1 in are entered to give Bsc = 1.',
        'The quoted Mo (206,634.6 in-lb) and L match only with t = 1.4375 in not reduced by the 0.125 in allowance, so t is entered as 1.5625 in. With t reduced, L is 6% low.',
        'Gasket: b0 = 0.2031 in (sketch 2), so b = b0 and G = 29.5 in; the gasket is entered as a 0.4062 in wide ring centred on G.',
        'y, the allowables and the seating modulus are placeholders: they do not enter the three quoted results.',
      ],
      sourceInputs: {
        A: q(32.875, 'in'), B: q(26.0, 'in'), C: q(31.25, 'in'), t: q(1.4375, 'in'), g0: q(0.4375, 'in'), g1: q(0.8125, 'in'), h: q(2.125, 'in'),
        corrosion: q(0.125, 'in'), b0: q(0.2031, 'in'), G: q(29.5, 'in'), m: q(3.75), P: q(135, 'psi'), Eop: q(26.0e6, 'psi'),
      },
      input: { geometry: g, corrosion: c * IN, gasket: { m: 3.75, y: 1 }, design: { P: 135 * PSI, Fa: 0, Me: 0 },
        allowables: { Sfo: 1, Sfa: 1, Sb: 1, Sa: 1 }, modulus: { Eop: 26.0e6 * PSI, Eamb: 26.0e6 * PSI } },
      profile: customProfile('PTB-E4.16.1', { ...g, t: 1.4375 * IN, B: (26 + 2 * c) * IN, g0: (0.4375 - c) * IN, g1: (0.8125 - c) * IN }),
      published: { 'operating.SH': q(17789.3, 'psi'), 'operating.J': q(0.8319), 'factors.L': q(0.9362) },
    });
  }

  // 6. ORNL/Sub/2913-3 (Rodabaugh and Moore, 1976, osti.gov), Table 14: the
  //    controlling VIII-1 flange stress of B16.5 Class 300 weld neck flanges at
  //    rated pressure (720 psi), m 2.75, y 3,700 psi, gasket from the pipe OD
  //    to the raised face, bolts at 25,000 psi. Read from OCR text; hub wall g0
  //    taken as standard wall; controlling stress taken as (SH + SR)/2. Today's
  //    B16.5 dimensions (the pinned rows) are used, not the 1976 ones.
  for (const [id, pipeOd, published] of [
    ['WN-RF-NPS16-CL300', 406.4, 17800], ['WN-RF-NPS24-CL300', 609.6, 25200],
    ['WN-RF-NPS8-CL300', 219.075, 12000], ['WN-RF-NPS4-CL300', 114.3, 10800],
  ]) {
    const profile = flangeProfileFromPinnedRows(id, { bore: pipeOd - 2 * 0.375 * IN });
    const input = handCalcInputFromProfile(profile, workbookSourcedInputs({ threadSeries: 'TEMA' }), { P: 720 * PSI });
    Object.assign(input.geometry, { gasketId: pipeOd, gasketOd: profile.raisedFaceDia, faceId: pipeOd, faceOd: profile.raisedFaceDia });
    input.gasket = { m: 2.75, y: 3700 * PSI };
    input.allowables = { Sfo: 34950 * PSI, Sfa: 34950 * PSI, Sb: 25000 * PSI, Sa: 25000 * PSI };
    input.modulus = { Eop: 30e6 * PSI, Eamb: 30e6 * PSI };
    cases.push({
      key: `ornl-1976-${id.toLowerCase()}`,
      id: `ORNL 1976 Table 14, ${id}`,
      source: 'ORNL/Sub/2913-3 (1976), Table 14, osti.gov',
      sourceDetail: 'Rodabaugh and Moore, ORNL/Sub/2913-3 (1976), Table 14, read from OCR text on osti.gov',
      confidence: 'Low: OCR text, hub wall and stress definition assumed, 1976 dimensions not used',
      tolerance: () => 10,
      notes: [
        'Flange dimensions from the pinned B16.5 row (today\'s edition), not the 1976 dimensions.',
        'Bore = pipe OD less two standard walls (0.375 in); gasket from the pipe OD to the raised face.',
        'Controlling stress taken as (SH + SR)/2, the larger of operating and seating, after dividing by Bsc.',
        'Allowables are placeholders (34,950 psi, bolts 25,000 psi); E = 30e6 psi.',
      ],
      sourceInputs: { gasketId: q(pipeOd, 'mm'), m: q(2.75), y: q(3700, 'psi'), P: q(720, 'psi'), Sb: q(25000, 'psi') },
      input, profile, published: { 'controlling.HR': q(published, 'psi') },
    });
  }
  return cases;
}

const pick = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);
export const pctDiff = (v, ref) => (100 * (v - ref)) / ref;

/**
 * The hand calculation's value for each published quantity of a case, in the
 * same terms as the source: moments and stresses divided by Bsc unless the
 * source printed them with it (publishedIncludesBsc); 'controlling.HR' is
 * ORNL's (SH + SR)/2, the larger of operating and seating.
 */
export function compareCase(kase, hand) {
  const Bsc = hand.boltSpacing.Bsc;
  return Object.entries(kase.published).map(([key, p]) => {
    let value;
    if (key === 'controlling.HR') {
      const hr = (s) => (s.SH + s.SR) / 2 / Bsc;
      value = Math.max(hr(hand.operating), hr(hand.seating));
    } else {
      value = pick(hand, key);
      if (!kase.publishedIncludesBsc && /^(moments|operating|seating)\./.test(key) && !key.endsWith('.J')) value /= Bsc;
    }
    const diffPercent = pctDiff(value, p.si);
    const tolerancePercent = kase.tolerance(key);
    return { quantity: key, published: p.si, publishedSource: p, hand: value, diffPercent, tolerancePercent,
      pass: Math.abs(diffPercent) <= tolerancePercent };
  });
}
