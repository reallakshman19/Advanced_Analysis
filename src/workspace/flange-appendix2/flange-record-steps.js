/**
 * The calculation steps the flange record prints: for each one its symbol, equation, value, unit and
 * the clause to confirm it against. Every value is read from the panel model; nothing is calculated here.
 *
 * An equation is one string in the symbols of the steps before it, for example 'HD * hD * Bsc'. The
 * record prints that string, and prints it again with the values in place of the symbols.
 * scripts/flange-page-ui-check.mjs evaluates both and compares them with the model's value, so a
 * printed equation cannot differ from the calculation.
 *
 * A symbol's underscore is a subscript (SH_o). o is the operating condition, g gasket seating.
 */

// The same clauses as the validation record (docs/validation/flange-appendix2/), each still to be
// confirmed in a controlled edition.
const VIII1 = 'ASME VIII-1 Mandatory Appendix 2';
const VIII2 = 'ASME VIII-2 4.16';
const WORKBOOK = 'your flange workbook';
const FEA = 'axisymmetric FEA ring twist, beside 2-14 (not a code equation)';
const NC = 'ASME III Division 1 NC-3658.3 (a)(2), as the CAESAR II User\'s Guide writes it';
const NC_P = 'ASME III Division 1 NC-3658.3 (a)(1), as the CAESAR II User\'s Guide writes it';
const KELLOGG = 'M. W. Kellogg Co., Design of Piping Systems, as the CAESAR II User\'s Guide applies it';

/** The printed equation gives each constant as the calculation uses it (0.785 with the workbook choices). */
const constant = (value) => (value === Math.PI ? 'pi' : value === Math.PI / 4 ? 'pi / 4' : String(value));

/**
 * Returns { inputs, groups }. inputs: the entered and filled values the equations start from, each
 * { symbol, name, value, unit }. groups: [{ title, note, steps }], each step { symbol, name,
 * equation, value, unit, basis, long }. long marks a curve fit, whose values are not written out.
 */
export function flangeRecordSteps(model) {
  const { handCalc: h, input, options: o, rigidity, feaRigidity: fea, external } = model;
  const g = input.geometry;
  const q = h.corroded;
  const s = (symbol, name, equation, value, unit, basis, extra = {}) => Object.freeze({ symbol, name, equation, value, unit, basis, long: false, ...extra });
  const k = constant(o.areaPiOver4);
  const kArea = k.includes('/') ? `(${k})` : k;

  const inputs = [
    ['P', 'design pressure', input.design.P, 'MPa'], ['Fa', 'axial force', input.design.Fa, 'N'], ['Me', 'external moment', input.design.Me, 'N m'],
    ['A', 'flange outside diameter', g.A, 'mm'], ['B', 'bore', q.Bcor, 'mm'], ['C', 'bolt circle', g.C, 'mm'],
    ['t', 'ring thickness', q.tc, 'mm'], ['g0', 'hub thickness at the weld end', q.g0c, 'mm'], ['g1', 'hub thickness at the ring', q.g1c, 'mm'],
    ['h', 'hub length', g.h, 'mm'], ['n', 'number of bolts', g.boltCount, ''], ['a', 'bolt diameter', g.boltDia, 'mm'], ['Ar_1', 'root area of one bolt', g.boltRootArea, 'mm2'],
    ['GOD', 'gasket sealing element OD', g.gasketOd, 'mm'], ['GID', 'gasket sealing element ID', g.gasketId, 'mm'],
    ['FOD', 'raised face OD', g.faceOd, 'mm'], ['FID', 'raised face ID (the bore)', g.faceId, 'mm'],
    ['m', 'gasket factor', input.gasket.m, ''], ['y', 'gasket seating stress', input.gasket.y, 'MPa'],
    ['Sb', 'bolt allowable at design', input.allowables.Sb, 'MPa'], ['Sa', 'bolt allowable at ambient', input.allowables.Sa, 'MPa'],
    ['Sfo', 'flange allowable at design', input.allowables.Sfo, 'MPa'], ['Sfa', 'flange allowable at ambient', input.allowables.Sfa, 'MPa'],
    ['E_o', 'modulus at design', input.modulus.Eop, 'MPa'], ['E_g', 'modulus at ambient', input.modulus.Eamb, 'MPa'],
    ...(fea ? [['o', 'operating'], ['g', 'seating']].flatMap(([c, key]) => [
      [`w_${c}`, `FEA ring twist, ${key}, pressure and bolt load only`, fea[key].referenceRingTwistDeg, 'deg'],
      [`wh_${c}`, `hand rotation J x ${o.KR} deg for the same loads, ${key}`, fea[key].referenceHandRotationDeg, 'deg'],
    ]) : []),
  ].map(([symbol, name, value, unit]) => Object.freeze({ symbol, name, value, unit }));

  const boltMultiplier = o.operatingBoltAllowableMultiplier === 1 ? 'Sb' : `(${o.operatingBoltAllowableMultiplier} * Sb)`;
  const f = h.factors;
  const i = h.inertia;
  const thick = g.t >= i.Gavg;
  const v1 = f.XH <= 0.5;
  const groups = [
    { title: 'Gasket', steps: [
      s('N', 'contact width', '(min(GOD, FOD) - max(GID, FID)) / 2', h.gasket.N, 'mm', `${VIII1}, Table 2-5.2 (width N)`),
      s('b0', 'basic seating width', 'N / 2', h.gasket.b0, 'mm', `${VIII1}, Table 2-5.2, facing sketch 1a`),
      s('b', h.gasket.narrow ? `effective width (b0 is not above ${o.narrowGasketLimit} mm)` : `effective width (b0 is above ${o.narrowGasketLimit} mm)`,
        h.gasket.narrow ? 'b0' : o.effectiveWidth === 'SI_2_5' ? '2.5 * sqrt(b0)' : '0.5 * 25.4 * sqrt(b0 / 25.4)', h.gasket.b, 'mm', `${VIII1}, 2-5(c)(1) and Table 2-5.2`),
      s('G', 'gasket reaction diameter', h.gasket.narrow ? '(min(GOD, FOD) + max(GID, FID)) / 2' : 'min(GOD, FOD) - 2 * b', h.gasket.G, 'mm', `${VIII1}, 2-3 (definition of G)`),
    ] },
    { title: 'Bolt loads', steps: [
      s('H', 'hydrostatic end force', `${kArea} * G^2 * P`, h.loads.H, 'N', `${VIII1}, 2-3 and 2-5(c)`),
      s('Hp', 'gasket contact load', `2 * b * ${constant(o.gasketPi)} * G * m * P`, h.loads.Hp, 'N', `${VIII1}, 2-3 and 2-5(c)`),
      s('HD', 'end force on the bore', `${kArea} * B^2 * P`, h.loads.HD, 'N', `${VIII1}, 2-3`),
      s('HT', 'end force between bore and gasket', 'H - HD', h.loads.HT, 'N', `${VIII1}, 2-3`),
      s('Wo', 'operating bolt load', 'max(H + Hp, 0)', h.loads.Wo, 'N', `${VIII1}, 2-5(c)(1)`),
      s('Wg', 'seating bolt load', 'pi * b * G * y', h.loads.Wg, 'N', `${VIII1}, 2-5(c)(2)`),
      s('HG', 'gasket load', 'Wo - H', h.loads.HG, 'N', `${VIII1}, 2-3`),
      s('Am_o', 'bolt area needed, operating', `(Wo + Fa + 4 * 1000 * abs(Me) / G) / ${boltMultiplier}`, h.loads.AmOperating, 'mm2', `${VIII1}, 2-5(d); external loads: ${VIII2}`),
      s('Am_g', 'bolt area needed, seating', 'Wg / Sa', h.loads.AmSeating, 'mm2', `${VIII1}, 2-5(d)`),
      s('Am', 'bolt area needed', 'max(Am_o, Am_g)', h.loads.Am, 'mm2', `${VIII1}, 2-5(d)`),
      s('Ab', 'bolt area provided', 'n * Ar_1', h.loads.Ab, 'mm2', `${VIII1}, 2-3`),
      s('W', 'design bolt load, seating', '(Am + Ab) * Sa / 2', h.loads.W, 'N', `${VIII1}, 2-5(e)`),
    ] },
    { title: 'Bolt spacing', steps: [
      s('Bs', 'bolt spacing', 'C * sin(pi / n)', h.boltSpacing.Bs, 'mm', `${VIII2} (bolt spacing)`),
      s('Bs_max', 'largest spacing', '2 * a + 6 * t / (m + 0.5)', h.boltSpacing.BsMax, 'mm', `${VIII2} (maximum bolt spacing)`),
      s('Bsc', 'spacing factor', 'max(sqrt(Bs / (2 * a + t)), 1)', h.boltSpacing.Bsc, '', `${VIII2} (bolt spacing correction factor); Appendix 2 has none`),
    ] },
    { title: 'Moment arms', steps: [
      s('R', 'bolt circle to hub', '(C - B) / 2 - g1', q.R, 'mm', `${VIII1}, 2-3`),
      s('hG', 'arm of the gasket load', '(C - G) / 2', h.arms.hG, 'mm', `${VIII1}, Table 2-6`),
      s('hT', 'arm of HT', '(R + g1 + hG) / 2', h.arms.hT, 'mm', `${VIII1}, Table 2-6 (integral flanges)`),
      s('hD', 'arm of HD', 'R + g1 / 2', h.arms.hD, 'mm', `${VIII1}, Table 2-6 (integral flanges)`),
    ] },
    { title: 'Shape factors', steps: [
      s('XG', 'hub thickness ratio', 'g1 / g0', f.XG, '', `${VIII2} (flange factors in equation form)`),
      s('h0', 'hub length factor', 'sqrt(B * g0)', f.h0, 'mm', `${VIII1}, 2-3`),
      s('XH', 'hub length ratio', 'min(h / h0, 2)', f.XH, '', `${VIII2} (flange factors in equation form); the cap at 2 is from ${WORKBOOK}`),
      s('F', 'hub factor F', '0.897697 - 0.297012 * ln(XG) + 9.5257e-3 * ln(XH) + 0.123586 * ln(XG)^2 + 0.035858 * ln(XH)^2 - 0.194422 * ln(XG) * ln(XH) - 0.0181259 * ln(XG)^3 + 0.012936 * ln(XH)^3 - 0.0377693 * ln(XG) * ln(XH)^2 + 0.0273791 * ln(XG)^2 * ln(XH)',
        f.F, '', `${VIII2}; ${VIII1}, Fig. 2-7.2`, { long: true }),
      s('V', v1 ? 'hub factor V (fit for XH up to 0.5)' : 'hub factor V (fit for XH above 0.5)', v1
        ? '0.500244 + 0.227914 / XG - 1.87071 * XH - 0.34441 / XG^2 + 2.49189 * XH^2 + 0.873446 * XH / XG + 0.189953 / XG^3 - 1.06082 * XH^3 - 1.4997 * XH^2 / XG + 0.719413 * XH / XG^2'
        : '0.0144868 - 0.135977 / XG - 0.0461919 / XH + 0.560718 / XG^2 + 0.0529829 / XH^2 + 0.244313 / (XG * XH) + 0.113929 / XG^3 - 0.00928265 / XH^3 - 0.0266293 / (XG * XH^2) - 0.217008 / (XG^2 * XH)',
      f.V, '', `${VIII2}; ${VIII1}, Fig. 2-7.3`, { long: true }),
      s('f', 'hub stress factor', 'max((0.0927779 - 0.0336633 * XG + 0.964176 * XG^2 + 0.0566286 * XH + 0.347074 * XH^2 - 4.18699 * XH^3) / (1 - 5.96093e-3 * XG + 1.62904 * XH + 3.49329 * XH^2 + 1.39052 * XH^3), 1)',
        f.f, '', `${VIII2}; ${VIII1}, Fig. 2-7.6`, { long: true }),
      s('e', 'factor e', 'F / h0', f.e, '1/mm', `${VIII1}, 2-3`),
      s('K', 'diameter ratio', 'A / B', f.K, '', `${VIII1}, Fig. 2-7.1`),
      s('Y', 'ring factor Y', '1 / (K - 1) * (0.66845 + 5.7169 * K^2 * log10(K) / (K^2 - 1))', f.Y, '', `${VIII1}, Fig. 2-7.1 (equation form)`),
      s('T', 'ring factor T', '(K^2 * (1 + 8.55246 * log10(K)) - 1) / ((1.0472 + 1.9448 * K^2) * (K - 1))', f.T, '', `${VIII1}, Fig. 2-7.1 (equation form)`),
      s('U', 'ring factor U', '(K^2 * (1 + 8.55246 * log10(K)) - 1) / (1.36136 * (K^2 - 1) * (K - 1))', f.U, '', `${VIII1}, Fig. 2-7.1 (equation form)`),
      s('Z', 'ring factor Z', '(K^2 + 1) / (K^2 - 1)', f.Z, '', `${VIII1}, Fig. 2-7.1 (equation form)`),
      s('d', 'factor d', 'U * g0^2 * h0 / V', f.d, 'mm3', `${VIII1}, 2-3`),
      s('L', 'factor L', '(t * e + 1) / T + t^3 / d', f.L, '', `${VIII1}, 2-3`),
    ] },
    { title: 'Section stiffness, for the external moment', steps: [
      s('G_avg', 'mean hub thickness', '0.5 * (g0 + g1)', i.Gavg, 'mm', `${VIII2} (flange moment of inertia)`),
      s('A_R', 'ring width', '0.5 * (A - B)', i.Ar, 'mm', `${VIII2} (flange moment of inertia)`),
      s('A_A', thick ? 'long side of the ring (t is not below Gavg)' : 'long side of the hub (t is below Gavg)', thick ? 'A_R' : 'h + t', i.Aa, 'mm', `${VIII2} (flange moment of inertia)`),
      s('B_B', 'its short side', thick ? 't' : 'G_avg', i.Bb, 'mm', `${VIII2} (flange moment of inertia)`),
      s('C_C', 'long side of the other rectangle', thick ? 'h' : 'A_R - G_avg', i.Cc, 'mm', `${VIII2} (flange moment of inertia)`),
      s('D_DG', 'its short side', thick ? 'G_avg' : 't', i.Ddg, 'mm', `${VIII2} (flange moment of inertia)`),
      s('K_AB', 'torsion constant of the first', 'A_A * B_B^3 * (1 / 3 - 0.21 * B_B / A_A * (1 - 1 / 12 * (B_B / A_A)^4))', i.Kab, 'mm4', `${VIII2} (flange moment of inertia)`),
      s('K_CD', 'torsion constant of the second', 'C_C * D_DG^3 * (1 / 3 - 0.105 * D_DG / C_C * (1 - 1 / 192 * (D_DG / C_C)^4))', i.Kcd, 'mm4', `${VIII2} (flange moment of inertia)`),
      s('Ip', 'polar moment', 'K_AB + K_CD', i.Ip, 'mm4', `${VIII2} (flange moment of inertia)`),
      s('I', 'bending moment of inertia', '0.0874 * L * g0^2 * h0 * B / V', i.I, 'mm4', `${VIII2} (flange moment of inertia)`),
    ] },
    { title: 'Flange moments', steps: [
      s('MD', 'moment of HD', 'HD * hD * Bsc', h.moments.MD, 'N mm', `${VIII1}, 2-6`),
      s('MT', 'moment of HT', 'HT * hT * Bsc', h.moments.MT, 'N mm', `${VIII1}, 2-6`),
      s('MG', 'moment of HG', 'HG * hG * Bsc', h.moments.MG, 'N mm', `${VIII1}, 2-6`),
      s('Moe', 'moment from Fa and Me', '4 * abs(Me) * 1000 * (I / (0.3846 * Ip + I)) * (hD / (C - 2 * hD)) + Fa * hD', h.moments.Moe, 'N mm', `${VIII2} (external moment term)`),
      s('M_o', 'operating moment', 'MD + MT + MG + Moe', h.moments.Mop, 'N mm', `${VIII1}, 2-6`),
      s('M_g', 'seating moment', 'W * hG * Bsc', h.moments.Matm, 'N mm', `${VIII1}, 2-6`),
    ] },
    ...[['o', 'operating', 'Operating stresses and rigidity', 'Wo'], ['g', 'seating', 'Gasket seating stresses and rigidity', 'Wg']].map(([c, key, title, load]) => {
      const r = h[key];
      const twist = fea?.[key];
      return { title, steps: [
        s(`SH_${c}`, 'longitudinal hub stress', `f * M_${c} / (L * g1^2 * B)`, r.SH, 'MPa', `${VIII1}, 2-7`),
        s(`SR_${c}`, 'radial ring stress', `(4 / 3 * t * e + 1) * M_${c} / (L * t^2 * B)`, r.SR, 'MPa', `${VIII1}, 2-7 (prints 1.33)`),
        s(`ST_${c}`, 'tangential ring stress', `Y * M_${c} / (t^2 * B) - Z * SR_${c}`, r.ST, 'MPa', `${VIII1}, 2-7`),
        s(`SA_${c}`, 'combined stress', `(SH_${c} + max(SR_${c}, ST_${c})) / 2`, r.SA, 'MPa', `${VIII1}, 2-8`),
        s(`sb_${c}`, 'bolt stress', `${load} / Ab`, r.boltStress, 'MPa', 'workbook check, compared with Sb and Sa'),
        s(`Jh_${c}`, 'rigidity index, by hand', `${o.rigidityFactor === 1 ? '' : `${o.rigidityFactor} * `}52.14 * V * M_${c} / (Bsc * L * E_${c} * g0^2 * ${o.KR} * h0)`, r.J, '', `${VIII1}, 2-14`),
        ...(twist ? [
          s(`q_${c}`, 'FEA ring twist over the hand rotation', `w_${c} / wh_${c}`, twist.flexibilityRatio, '', FEA),
          s(`Jf_${c}`, 'rigidity index from the FEA', `Jh_${c} * q_${c}`, twist.J, '', FEA),
          s(`J_${c}`, 'rigidity index used', `max(Jh_${c}, Jf_${c})`, rigidity[key].J, '', `${VIII1}, 2-14, with the FEA beside it`),
        ] : []),
      ] };
    }),
  ];

  // External load checks: only the steps whose inputs are there; the results table says what is missing.
  const { nc, kellogg } = external;
  const state = Object.fromEntries(external.rows.map((row) => [row.id, row.state]));
  const runs = (id) => state[id] !== 'NOT_APPLICABLE';
  const x = [];
  if (runs('ncMoment')) {
    x.push(s('M_nc', 'larger of bending and torsion', 'max(abs(Me), abs(Mt))', nc.moment.actual, 'N m', NC));
    if (nc.moment.allowed !== null) {
      const sustained = nc.loadCategory === 'SUSTAINED';
      x.push(
        s('Fy', 'yield factor', 'min(Sy / Sy_ref, 1)', nc.yieldFactor, '', NC),
        s('M_all', `${sustained ? 'sustained' : 'occasional'} moment allowed, ${nc.symbol}`, 'K_nc * Fy * C * Ab / 1000', nc.moment.allowed, 'N m', NC),
      );
    }
  }
  if (runs('ncPressure') && nc.pressure) x.push(s('u_P', 'pressure over rating', 'P / P_r', nc.pressure.ratio, '', NC_P));
  if (runs('kellogg')) {
    x.push(
      s('P_M', 'pressure from the moment', '16 * abs(Me) * 1000 / (pi * G^3)', kellogg.momentTerm, 'MPa', KELLOGG),
      s('P_F', 'pressure from the force', '4 * abs(Fa) / (pi * G^2)', kellogg.forceTerm, 'MPa', KELLOGG),
      s('P_tot', 'total pressure', 'P + P_M + P_F', kellogg.total, 'MPa', KELLOGG),
    );
    if (kellogg.allowed !== null) x.push(s('P_all', 'pressure allowed', 'P_r * k_r', kellogg.allowed, 'MPa', KELLOGG));
  }
  if (x.length) {
    const sustained = nc.loadCategory === 'SUSTAINED';
    const entered = (start) => external.provenance.find((row) => row.quantity.startsWith(start))?.value ?? null;
    const psi = sustained ? 3125 : 6250;
    const fromCode = external.constantsName === 'PLAIN';
    for (const [symbol, name, value, unit] of [
      ['Mt', 'torsional moment', entered('Torsional moment'), 'N m'],
      ['Sy', 'flange yield at design', entered('Flange yield'), 'MPa'],
      ['Sy_ref', fromCode ? 'reference yield, 36,000 psi' : `reference yield, from ${WORKBOOK}`, nc.constants.referenceYieldMpa, 'MPa'],
      ['K_nc', fromCode ? `NC-3658.3 constant, ${psi} psi` : `NC-3658.3 constant, from ${WORKBOOK}`, sustained ? nc.constants.sustainedConstantMpa : nc.constants.occasionalConstantMpa, 'MPa'],
      ['P_r', 'B16.5 rating at design', kellogg.ratingPressure, 'MPa'],
      ['k_r', 'rating factor', kellogg.ratingFactor, ''],
    ]) if (Number.isFinite(value)) inputs.push(Object.freeze({ symbol, name, value, unit }));
    groups.push({ title: 'External load checks', steps: x });
  }
  return Object.freeze({
    corrosion: input.corrosion ?? 0,
    inputs: Object.freeze(inputs),
    groups: Object.freeze(groups.map((group) => Object.freeze({ ...group, steps: Object.freeze(group.steps) }))),
  });
}

const FUNCTIONS = new Set(['min', 'max', 'sqrt', 'sin', 'ln', 'log10', 'abs']);
const NAMES = /(?<![\d.])[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)?/gu;

/** A number to six figures; whole numbers from a million up. */
export function recordNumber(value) {
  if (typeof value !== 'number') return String(value);
  if (!Number.isFinite(value)) return 'n/a';
  return Math.abs(value) >= 1e6 ? String(Math.round(value)) : String(Number(value.toPrecision(6)));
}

/** The equation with each symbol's value (symbols: Map or object of numbers) in its place. */
export function substituted(equation, symbols) {
  return equation.replace(NAMES, (name) => {
    if (FUNCTIONS.has(name) || name === 'pi') return name;
    const value = symbols[name];
    if (!Number.isFinite(value)) throw new Error(`Record equation uses ${name}, which has no value yet.`);
    const text = recordNumber(value);
    return text.startsWith('-') || text.includes('e') ? `(${text})` : text;
  });
}
