#!/usr/bin/env node
/**
 * Why the axisymmetric FEA turns the flange ring more than the Appendix 2
 * rigidity index predicts (J x KR). A study, printed and not gated.
 *
 * Case: NPS 18 Class 300 on the pinned metric geometry with the owner's
 * 18 inch workbook inputs (bore, pressure, gasket factors, bolt area,
 * allowables, E), no external loads, gasket seating moment only. The FEA
 * takes the hand calculation's bolt load W and puts the gasket reaction on
 * a band of width b at G.
 *
 * 1. Rotation measures in the FEA, all in degrees:
 *      two point   back face axial displacement, hub outer radius to OD
 *                  (what flange-results.js reports);
 *      ring twist  least-squares slope d(ur)/dz over the ring section,
 *                  the rotation that strains the ring in hoop, which is
 *                  the ring rotation of the Appendix 2 (Waters) theory;
 *      rigid fit   least-squares rigid-body rotation of the ring section.
 *    With the smeared bolt-hole band and with a solid ring.
 * 2. The same flange with the hub replaced by a uniform cylinder of
 *    thickness g (solid ring, sharp corner), for g from the pipe wall to the
 *    hub thickness at the ring, to show how the gap depends on hub
 *    thickness relative to the ring thickness t.
 *
 * Usage: node scripts/flange-appendix2-rotation-study.mjs [--wall 4]
 */
import { readFileSync } from 'node:fs';
import { calculateAxisymmetricContinuum } from '../src/core/local-continuum/axisymmetric-solver.js';
import {
  PLACEHOLDER_INPUTS,
  appendix2HandCalc,
  buildFlangeMesh,
  buildFlangeModel,
  feaLoadsFromHandCalc,
  flangeProfileFromPinnedRows,
  handCalcInputFromProfile,
  radii,
  rigidityRotationDeg,
} from '../src/core/flange-axisymmetric/index.js';

const args = process.argv.slice(2);
const k = args.indexOf('--wall');
const WALL = k >= 0 ? Number(args[k + 1]) : 4;
const deg = (x) => (x * 180) / Math.PI;

const wbCase = JSON.parse(readFileSync(new URL('../src/core/flange-axisymmetric/appendix2-workbook-18in-cl300-case.json', import.meta.url), 'utf8'));
const ID = 'WN-RF-NPS18-CL300';
const base = flangeProfileFromPinnedRows(ID, { bore: wbCase.input.geometry.B });
const inputs = {
  ...PLACEHOLDER_INPUTS,
  material: { ...PLACEHOLDER_INPUTS.material, elasticModulus: wbCase.input.modulus.Eamb },
  gasket: { ...PLACEHOLDER_INPUTS.gasket, m: wbCase.input.gasket.m, y: wbCase.input.gasket.y },
  boltRootArea: { ...PLACEHOLDER_INPUTS.boltRootArea, [base.boltSize]: wbCase.input.geometry.boltRootArea },
  boltAllowable: { ...PLACEHOLDER_INPUTS.boltAllowable, Sa: wbCase.input.allowables.Sa, Sb: wbCase.input.allowables.Sb },
};

function rotations(profile, lc) {
  const R = radii(profile);
  const zb = profile.ringBackLevel;
  const nodes = lc.nodalDisplacements;
  const back = nodes.filter((n) => Math.abs(n.z - zb) < 1e-6 && n.r >= R.hubAtRing - 1e-6).sort((a, b) => a.r - b.r);
  const uzAt = (r) => {
    for (let i = 1; i < back.length; i += 1) {
      if (back[i].r >= r - 1e-9) { const a = back[i - 1]; const b = back[i]; return a.uz + ((r - a.r) / (b.r - a.r)) * (b.uz - a.uz); }
    }
    return back.at(-1).uz;
  };
  const twoPoint = -(uzAt(R.outer) - uzAt(R.hubAtRing)) / (R.outer - R.hubAtRing);
  // Ring section: r >= hub outer radius at the ring, face to ring back; weights r (axisymmetric volume).
  const ring = nodes.filter((n) => n.r >= R.hubAtRing - 1e-6 && n.z <= zb + 1e-6);
  const W = ring.reduce((s, n) => s + n.r, 0);
  const mean = (f) => ring.reduce((s, n) => s + n.r * f(n), 0) / W;
  const rc = mean((n) => n.r); const zc = mean((n) => n.z);
  const ur0 = mean((n) => n.ur); const uz0 = mean((n) => n.uz);
  const twist = mean((n) => (n.ur - ur0) * (n.z - zc)) / mean((n) => (n.z - zc) ** 2);
  const rigid = mean((n) => (n.ur - ur0) * (n.z - zc) - (n.uz - uz0) * (n.r - rc)) / mean((n) => (n.z - zc) ** 2 + (n.r - rc) ** 2);
  return { twoPoint: deg(twoPoint), twist: deg(twist), rigid: deg(rigid) };
}

function study(profile, holeTreatment) {
  const hand = appendix2HandCalc(handCalcInputFromProfile(profile, inputs, { P: wbCase.input.design.P }));
  const loads = feaLoadsFromHandCalc(hand);
  const mesh = buildFlangeMesh(profile, { wallDivisions: WALL, holeTreatment, hubFilletRadius: 0 });
  const built = buildFlangeModel(mesh, loads, inputs.material);
  const result = calculateAxisymmetricContinuum(built.model);
  if (result.qualification.state !== 'ACCEPTED') throw new Error(`solver rejected ${profile.referenceId}`);
  const lc = result.loadCaseResults.find((c) => c.loadCaseId === 'BOLT_UP');
  return { hand: rigidityRotationDeg(hand.seating.J), fea: rotations(profile, lc) };
}

const f = (x, n = 4) => x.toFixed(n).padStart(8);
const row = (label, s) => console.log(`  ${label.padEnd(30)}${f(s.hand)}${f(s.fea.twoPoint)}${f(s.fea.twist)}${f(s.fea.rigid)}   ${f(s.fea.twoPoint / s.hand, 2)}${f(s.fea.twist / s.hand, 2)}`);
const header = () => console.log(`  ${''.padEnd(30)}${'App 2'.padStart(8)}${'2 point'.padStart(8)}${'twist'.padStart(8)}${'rigid'.padStart(8)}   ${'2pt/App2'.padStart(8)}${'tw/App2'.padStart(8)}`);

console.log(`${ID}, workbook inputs, gasket seating, ${WALL} elements across the hub, sharp corner. Rotations in degrees.\n`);
console.log('1. Rotation measures');
header();
row('smeared bolt-hole band', study(base, 'SMEARED_MODULUS_BAND'));
row('solid ring', study(base, 'SOLID_RING'));

const t = base.flangeThickness;
const g0 = (base.hubDiaAtWeld - base.bore) / 2;
const g1 = (base.hubDiaAtRing - base.bore) / 2;
console.log(`\n2. Hub replaced by a uniform cylinder of thickness g (solid ring); t = ${t} mm, actual hub g0 = ${g0.toFixed(1)}, g1 = ${g1.toFixed(1)} mm`);
header();
for (const g of [g0, 20, 30, 40, g1]) {
  const D = base.bore + 2 * g;
  row(`g = ${g.toFixed(1)} mm, g/t = ${(g / t).toFixed(2)}`, study({ ...base, hubDiaAtRing: D, hubDiaAtWeld: D }, 'SOLID_RING'));
}
