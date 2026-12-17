#!/usr/bin/env node
/**
 * Bolted joint half model (preloaded bolt bar, nonlinear gasket, face
 * separation, bolt-up then operating): gated checks and the NPS 18 Class 300
 * comparison with the linear load-controlled model.
 *
 * Gates
 *   1 gasket law: loading table points, unloading line continuity, opening
 *     point, reloading back onto the loading curve;
 *   2 rigid flanges (flange modulus x 1e4): bolt-up gasket stress uniform at
 *     F0 / A, and the bolt load change under pressure equal to the joint
 *     diagram value kb / (kb + kg) x P pi (gasket ID / 2)^2, for the linear
 *     and the nonlinear (unloading slope) gasket;
 *   3 every solved state: the final linear solve reproduces the interface
 *     displacements (<= 1e-9 mm) and its support reaction is round-off
 *     (<= 1e-6 x preload): the condensed solve and the full model agree;
 *   4 path: zero pressure leaves the bolt-up state unchanged;
 *   5 separation: at a pressure high enough to open the gasket inner edge,
 *     the open nodes are contiguous from the inner edge and carry the
 *     pressure, and the result moves by <= 0.2% from 5 to 20 pressure
 *     increments;
 *   6 mesh: bolt load change and ring twist move by <= 3% of the operating
 *     values from 8 to 16 gasket cells and from 4 to 8 elements across the
 *     hub (printed, gated loosely);
 *   7 the default flange mesh is unchanged (node and element counts);
 *   8 external loads alone (rigid flanges, no pressure): the bolt load change
 *     equals the joint diagram value kb / (kb + kg) x (Fa + 4 Me / G);
 *   9 superposition (linear gasket, no opening): pressure with external
 *     loads equals pressure alone plus external loads alone.
 * Printed, not gated: the NPS 18 Class 300 workbook case at 120 deg C with
 * the linear load-controlled model (Appendix 2 loads), the same model at the
 * joint's bolt loads, the joint with a linear gasket, the joint with the
 * nonlinear gasket, the joint with the workbook's external force and moment,
 * and the Appendix 2 operating J with and without the moment term Moe.
 *
 * Usage: node scripts/flange-joint-check.mjs [--quick]  (--quick skips gate 6)
 */
import { readFileSync } from 'node:fs';
import { calculateAxisymmetricContinuum } from '../src/core/local-continuum/axisymmetric-solver.js';
import {
  PLACEHOLDER_INPUTS,
  PLACEHOLDER_SPIRAL_WOUND_GASKET as CURVE,
  analyseFlangeJoint,
  appendix2HandCalc,
  buildFlangeMesh,
  buildFlangeModel,
  extractFlangeResults,
  feaLoadsFromHandCalc,
  flangeProfileFromPinnedRows,
  gasketCompressionAt,
  gasketResponse,
  gasketUnloadingSlope,
  equivalentAxialForce,
  handCalcInputFromProfile,
  radii,
  rigidityRotationDeg,
} from '../src/core/flange-axisymmetric/index.js';

const QUICK = process.argv.includes('--quick');
let failures = 0;
const gate = (name, pass, detail) => {
  if (!pass) failures += 1;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
};
const rel = (a, b) => Math.abs(a - b) / Math.abs(b);
const pct = (x) => `${(100 * x).toFixed(2)}%`;

const wbCase = JSON.parse(readFileSync(new URL('../src/core/flange-axisymmetric/appendix2-workbook-18in-cl300-case.json', import.meta.url), 'utf8'));
const ID = 'WN-RF-NPS18-CL300';
const profile = flangeProfileFromPinnedRows(ID, { bore: wbCase.input.geometry.B });
const E = wbCase.input.modulus.Eamb;
const material = { elasticModulus: E, poissonRatio: PLACEHOLDER_INPUTS.material.poissonRatio };
const P = wbCase.input.design.P;
const rootArea = wbCase.input.geometry.boltRootArea;
const inputs = {
  ...PLACEHOLDER_INPUTS,
  material: { ...PLACEHOLDER_INPUTS.material, elasticModulus: E },
  gasket: { ...PLACEHOLDER_INPUTS.gasket, m: wbCase.input.gasket.m, y: wbCase.input.gasket.y },
  boltRootArea: { ...PLACEHOLDER_INPUTS.boltRootArea, [profile.boltSize]: rootArea },
  boltAllowable: { ...PLACEHOLDER_INPUTS.boltAllowable, Sa: wbCase.input.allowables.Sa, Sb: wbCase.input.allowables.Sb },
};
const hand = appendix2HandCalc(handCalcInputFromProfile(profile, inputs, { P }));
const F0 = hand.loads.W;
const R = radii(profile);
const bandArea = Math.PI * (R.gasketOuter ** 2 - R.gasketInner ** 2);
const secant = (stress) => stress / gasketCompressionAt(CURVE, stress);
const LINEAR_MODULUS = secant(F0 / bandArea);
const base = { material, preload: F0, pressure: P, bolt: { rootArea } };
const EXTERNAL = { axialForce: wbCase.input.design.Fa, momentNm: wbCase.input.design.Me, gasketReactionDiameter: hand.gasket.G };
const FEQ = equivalentAxialForce(EXTERNAL);

const checkStates = (label, joint) => {
  for (const step of ['BOLT_UP', 'OPERATING']) {
    const s = joint[step];
    const reaction = Math.abs(s.supportReaction[0].reaction);
    gate(`${label} ${step}: full model reproduces the interface solve`, s.interfaceConsistencyMm <= 1e-9 && reaction <= 1e-6 * joint.preload,
      `consistency ${s.interfaceConsistencyMm.toExponential(1)} mm, support reaction ${reaction.toExponential(1)} N`);
  }
};

// 1. Gasket law.
{
  const table = CURVE.loading;
  const tableOk = table.every(([d, s]) => Math.abs(gasketResponse('NONLINEAR', CURVE, d, { deltaMax: 0, stressMax: 0 }).stress - s) < 1e-12);
  const h = { deltaMax: 1.0, stressMax: 55 };
  const ku = gasketUnloadingSlope(CURVE, 55);
  const atMax = gasketResponse('NONLINEAR', CURVE, 1.0 - 1e-12, h).stress;
  const opens = 1.0 - 55 / ku;
  const justClosed = gasketResponse('NONLINEAR', CURVE, opens + 1e-6, h);
  const justOpen = gasketResponse('NONLINEAR', CURVE, opens - 1e-6, h);
  const reload = gasketResponse('NONLINEAR', CURVE, 1.05, h);
  const ok = tableOk && Math.abs(atMax - 55) < 1e-6 && justClosed.state === 'UNLOADING' && justOpen.state === 'OPEN' && justOpen.stress === 0
    && reload.state === 'LOADING' && Math.abs(reload.stress - 63.5) < 1e-9;
  gate('1 gasket law: loading points, unloading continuity, opening, reloading', ok,
    `unloading slope at 55 MPa ${ku.toFixed(0)} MPa/mm, opens at ${opens.toFixed(4)} mm`);
}

// 2. Rigid flanges against the joint diagram.
{
  const stiff = { ...material, elasticModulus: E * 1e4 };
  const Fext = P * Math.PI * R.gasketInner ** 2;
  for (const model of ['LINEAR', 'NONLINEAR']) {
    const joint = analyseFlangeJoint(profile, { ...base, material: stiff, gasketModel: model, linearModulus: LINEAR_MODULUS, bolt: { rootArea, modulus: E } });
    const stresses = joint.BOLT_UP.gasket.map((g) => g.stress);
    const uniform = Math.max(...stresses.map((s) => rel(s, F0 / bandArea)));
    const kb = joint.bolt.fullJoint;
    const ku = model === 'LINEAR' ? LINEAR_MODULUS : gasketUnloadingSlope(CURVE, F0 / bandArea);
    const kg = bandArea * ku;
    const expected = (kb / (kb + kg)) * Fext;
    const change = joint.OPERATING.boltForce - joint.BOLT_UP.boltForce;
    gate(`2 rigid flanges, ${model} gasket: uniform bolt-up stress and joint diagram bolt load change`, uniform < 1e-3 && rel(change, expected) < 5e-3,
      `stress spread ${pct(uniform)}, change ${change.toFixed(0)} N vs ${expected.toFixed(0)} N (${pct(rel(change, expected))})`);
  }
}

// 3, 4. Consistency and the zero-pressure path.
const study = {};
for (const model of ['NONLINEAR', 'LINEAR']) {
  study[model] = analyseFlangeJoint(profile, { ...base, gasketModel: model, linearModulus: LINEAR_MODULUS });
  checkStates(`3 ${model}`, study[model]);
}
{
  const joint = analyseFlangeJoint(profile, { ...base, pressure: 0 });
  gate('4 zero pressure keeps the bolt-up state', rel(joint.OPERATING.boltForce, joint.BOLT_UP.boltForce) < 1e-12
    && joint.OPERATING.gasket.every((g, i) => Math.abs(g.stress - joint.BOLT_UP.gasket[i].stress) < 1e-9));
}

// 5. Separation with pressure penetration.
{
  // 6.5 MPa opens about half the band on this flange with the placeholder curve (it opens fully near 7 MPa).
  const high = 6.5;
  const a = analyseFlangeJoint(profile, { ...base, pressure: high, pressureSteps: 5 });
  const b = analyseFlangeJoint(profile, { ...base, pressure: high, pressureSteps: 20 });
  checkStates('5 separation', a);
  const states = a.OPERATING.gasket.map((g) => g.state);
  const firstClosed = states.findIndex((s) => !s.startsWith('OPEN'));
  const contiguous = firstClosed > 0 && states.slice(0, firstClosed).every((s) => s === 'OPEN_PRESSURISED') && states.slice(firstClosed).every((s) => !s.startsWith('OPEN'));
  const pressurised = a.OPERATING.gasket.filter((g) => g.state === 'OPEN_PRESSURISED').every((g) => Math.abs(g.stress - high) < 1e-9);
  gate(`5 separation at ${high.toFixed(1)} MPa: open nodes contiguous from the inner edge and pressurised`, contiguous && pressurised,
    `open over ${pct(a.OPERATING.openFraction)} of the band, contact from r = ${a.OPERATING.contactInnerRadius?.toFixed(2)} mm`);
  gate('5 separation: 5 vs 20 pressure increments', rel(a.OPERATING.boltForce, b.OPERATING.boltForce) < 2e-3 && rel(a.OPERATING.results.ringTwistDeg, b.OPERATING.results.ringTwistDeg) < 2e-3,
    `bolt ${pct(rel(a.OPERATING.boltForce, b.OPERATING.boltForce))}, twist ${pct(rel(a.OPERATING.results.ringTwistDeg, b.OPERATING.results.ringTwistDeg))}`);
}

// 6. Mesh.
if (!QUICK) {
  const measures = (j) => ({ change: j.OPERATING.boltForce - j.BOLT_UP.boltForce, twist: j.OPERATING.results.ringTwistDeg, bolt: j.OPERATING.boltForce });
  const coarse = measures(study.NONLINEAR);
  const fineGasket = measures(analyseFlangeJoint(profile, { ...base, gasketDivisions: 16 }));
  const fineWall = measures(analyseFlangeJoint(profile, { ...base, wallDivisions: 8 }));
  for (const [label, fine] of [['16 gasket cells', fineGasket], ['8 elements across the hub', fineWall]]) {
    const dChange = Math.abs(fine.change - coarse.change) / coarse.bolt;
    const dTwist = rel(coarse.twist, fine.twist);
    gate(`6 mesh: ${label}`, dChange <= 0.03 && dTwist <= 0.03, `bolt load change ${coarse.change.toFixed(0)} -> ${fine.change.toFixed(0)} N (${pct(dChange)} of bolt load), twist ${pct(dTwist)}`);
  }
} else {
  console.log('NOT_RUN  6 mesh (--quick)');
}

// 7. Default mesh unchanged.
{
  const mesh = buildFlangeMesh(profile, { wallDivisions: 4 });
  gate('7 default flange mesh unchanged', mesh.nodes.length === 568 && mesh.elements.length === 161, `${mesh.nodes.length} nodes, ${mesh.elements.length} elements`);
}

// 8. External loads alone against the joint diagram (rigid flanges).
{
  const stiff = { ...material, elasticModulus: E * 1e4 };
  for (const model of ['LINEAR', 'NONLINEAR']) {
    const joint = analyseFlangeJoint(profile, { ...base, pressure: 0, externalLoads: EXTERNAL, material: stiff, gasketModel: model, linearModulus: LINEAR_MODULUS, bolt: { rootArea, modulus: E } });
    const kb = joint.bolt.fullJoint;
    const ku = model === 'LINEAR' ? LINEAR_MODULUS : gasketUnloadingSlope(CURVE, F0 / bandArea);
    const expected = (kb / (kb + bandArea * ku)) * FEQ;
    const change = joint.OPERATING.boltForce - joint.BOLT_UP.boltForce;
    checkStates(`8 ${model} external loads`, joint);
    gate(`8 rigid flanges, ${model} gasket, external loads only: joint diagram bolt load change`, rel(change, expected) < 5e-3,
      `Fa + 4Me/G ${FEQ.toFixed(0)} N, change ${change.toFixed(0)} N vs ${expected.toFixed(0)} N (${pct(rel(change, expected))})`);
  }
}

// 9. Superposition with a linear gasket.
{
  const lin = { ...base, gasketModel: 'LINEAR', linearModulus: LINEAR_MODULUS };
  const both = analyseFlangeJoint(profile, { ...lin, externalLoads: EXTERNAL });
  const pOnly = analyseFlangeJoint(profile, lin);
  const eOnly = analyseFlangeJoint(profile, { ...lin, pressure: 0, externalLoads: EXTERNAL });
  const d = (j) => j.OPERATING.boltForce - j.BOLT_UP.boltForce;
  const twist = (j) => j.OPERATING.results.ringTwistDeg - j.BOLT_UP.results.ringTwistDeg;
  const open = both.OPERATING.gasket.some((g) => g.state.startsWith('OPEN'));
  const errF = Math.abs(d(both) - d(pOnly) - d(eOnly)) / F0;
  const errT = Math.abs(twist(both) - twist(pOnly) - twist(eOnly)) / Math.abs(twist(both));
  gate('9 superposition, linear gasket: pressure + external = pressure alone + external alone', !open && errF < 1e-9 && errT < 1e-6,
    `bolt load change ${d(both).toFixed(0)} = ${d(pOnly).toFixed(0)} + ${d(eOnly).toFixed(0)} N, twist error ${errT.toExponential(1)}`);
}

// NPS 18 Class 300 comparison (printed).
{
  const KR = 0.3;
  const jOf = (deg) => deg / rigidityRotationDeg(1, { KR });
  const loadControlled = (loads) => {
    const mesh = buildFlangeMesh(profile, { wallDivisions: 4 });
    const built = buildFlangeModel(mesh, loads, material);
    const result = calculateAxisymmetricContinuum(built.model);
    const get = (id) => extractFlangeResults(mesh, built.model, result.loadCaseResults.find((lc) => lc.loadCaseId === id));
    return { boltUp: get('BOLT_UP'), operating: get('OPERATING') };
  };
  const code = loadControlled(feaLoadsFromHandCalc(hand));
  const nl = study.NONLINEAR; const lin = study.LINEAR;
  const sameBolts = loadControlled({ pressure: P, boltLoadSeating: F0, boltLoadOperating: nl.OPERATING.boltForce });
  const ext = analyseFlangeJoint(profile, { ...base, externalLoads: EXTERNAL });
  checkStates('NPS 18 external loads', ext);
  const rows = [
    ['Linear, Appendix 2 loads (W, Wo), gasket on G +/- b/2', F0, hand.loads.Wo, code.boltUp, code.operating],
    ['Linear, joint bolt loads, uniform gasket', F0, nl.OPERATING.boltForce, sameBolts.boltUp, sameBolts.operating],
    [`Joint, linear gasket ${LINEAR_MODULUS.toFixed(1)} MPa/mm`, lin.BOLT_UP.boltForce, lin.OPERATING.boltForce, lin.BOLT_UP.results, lin.OPERATING.results],
    ['Joint, nonlinear gasket', nl.BOLT_UP.boltForce, nl.OPERATING.boltForce, nl.BOLT_UP.results, nl.OPERATING.results],
    [`Joint, nonlinear gasket, external Fa + 4Me/G ${FEQ.toFixed(0)} N`, ext.BOLT_UP.boltForce, ext.OPERATING.boltForce, ext.BOLT_UP.results, ext.OPERATING.results],
  ];
  console.log(`\n${ID}, bore ${profile.bore} mm, P ${P} MPa, E ${E.toFixed(0)} MPa, preload W ${F0.toFixed(0)} N (Appendix 2 bolt-up), Wo ${hand.loads.Wo.toFixed(0)} N`);
  console.log(`Bolt bar: L ${nl.bolt.effectiveLength.toFixed(1)} mm, n Ab ${nl.bolt.area.toFixed(0)} mm2, kb ${(nl.bolt.fullJoint / 1e6).toFixed(2)} kN/um... per joint ${nl.bolt.fullJoint.toExponential(3)} N/mm`);
  console.log('model | bolt-up F | operating F | change | twist bolt-up deg | twist op deg | J bolt-up | J op | SH large op | SR op | ST op');
  for (const [label, Fb, Fo, b, o] of rows) {
    console.log(`${label} | ${Fb.toFixed(0)} | ${Fo.toFixed(0)} | ${pct((Fo - Fb) / Fb)} | ${b.ringTwistDeg.toFixed(4)} | ${o.ringTwistDeg.toFixed(4)} | ${jOf(b.ringTwistDeg).toFixed(3)} | ${jOf(o.ringTwistDeg).toFixed(3)} | ${o.hubLargeEnd.outerSurface.toFixed(1)} | ${o.ringRadialAtHub.backSurface.toFixed(1)} | ${o.boreHoop.atFace.toFixed(1)}`);
  }
  for (const [label, j] of [['linear gasket', lin], ['nonlinear gasket', nl], ['nonlinear gasket, external loads', ext]]) {
    for (const step of ['BOLT_UP', 'OPERATING']) {
      const s = j[step];
      const stresses = s.gasket.map((g) => g.stress);
      console.log(`  ${label} ${step}: gasket ${Math.min(...stresses).toFixed(1)}..${Math.max(...stresses).toFixed(1)} MPa, reaction ${s.gasketReaction.toFixed(0)} N at dia ${s.gasketReactionDiameter.toFixed(1)} mm (G ${hand.gasket.G.toFixed(1)}), open ${pct(s.openFraction)}, max compression ${s.maxCompression.toFixed(3)} mm, stop ${s.compressionStopReached ? 'REACHED' : 'not reached'}`);
    }
  }
}

{
  const withMoe = appendix2HandCalc(handCalcInputFromProfile(profile, inputs, { P, Fa: wbCase.input.design.Fa, Me: wbCase.input.design.Me }));
  console.log(`\nAppendix 2 operating moment and J (repo profile), with the workbook's Fa ${wbCase.input.design.Fa} N and Me ${wbCase.input.design.Me} N m:`);
  console.log(`  without external loads: Mop ${hand.moments.Mop.toFixed(0)} N mm, J op ${hand.operating.J.toFixed(3)}`);
  console.log(`  with Moe ${withMoe.moments.Moe.toFixed(0)} N mm: Mop ${withMoe.moments.Mop.toFixed(0)} N mm, J op ${withMoe.operating.J.toFixed(3)} (${pct((withMoe.operating.J - hand.operating.J) / hand.operating.J)})`);
  console.log(`  required bolt area with Fa + 4Me/G: Am ${withMoe.loads.Am.toFixed(0)} mm2 vs ${hand.loads.Am.toFixed(0)} without; Ab ${hand.loads.Ab.toFixed(0)} mm2`);
}

console.log(failures ? `\nFAIL  ${failures} gate(s) failed` : '\nPASS  all gates');
process.exit(failures ? 1 : 0);
