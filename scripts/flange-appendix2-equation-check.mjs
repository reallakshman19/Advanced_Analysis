#!/usr/bin/env node
/**
 * Independent check of the Appendix 2 hand calculation's equations.
 *
 * This is NOT a check against the owner's controlled ASME edition. It checks
 * what can be checked without it:
 *   1. The numeric constants in the ring factors (Y, T, U), the rigidity
 *      index J, the flange inertia I and the Moe stiffness ratio all follow
 *      from Waters (Taylor Forge) theory with Poisson's ratio 0.3, so a
 *      mistyped constant shows up here.
 *   2. Y, T and U computed by the hand calculation obey the Waters identities
 *      Y = (1 - nu^2) U and T = (1 - nu^2)(K^2 - 1) U / ((1 - nu) + (1 + nu) K^2)
 *      for K from 1.2 to 4.
 *   3. The straight-hub (g1 = g0) values that Appendix 2 quotes, F = 0.908920
 *      and V = 0.550103, are the exact thin-shell values
 *      F = [3(1 - nu^2)]^(1/4) / sqrt(2) and V = 1 / (2F), and the VIII-2
 *      curve fits come close to them once the hub is long.
 *   4. The two V curve fits meet at XH = 0.5 (a mistyped coefficient would
 *      open a gap there).
 *   5. The workbook's bolt root areas are pi/4 (D - 1.299038 / n)^2 (root
 *      diameter of the thread) for the UNC pitches and, in the TEMA table,
 *      for 8 threads per inch above 1 inch. ASME B16.5 calls for 8-thread
 *      series bolting from 1-1/8 inch up, which is the TEMA table.
 *
 * Usage: node scripts/flange-appendix2-equation-check.mjs
 */
import {
  HAND_CALC_DEFAULT_OPTIONS,
  WORKBOOK_BOLT_ROOT_AREA_MM2,
  appendix2HandCalc,
  integralHubFactors,
} from '../src/core/flange-axisymmetric/index.js';

const nu = 0.3;
let failures = 0;
const gate = (label, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`);
  if (!ok) failures += 1;
};
const rel = (a, b) => Math.abs(a - b) / Math.abs(b);
const fmt = (v, d = 5) => v.toFixed(d);

// 1. Constants.
console.log('1. Constants against Waters theory with nu = 0.3 (piOver3 = pi/3)');
const piOver3 = Math.PI / 3;
for (const [name, used, exact, tol] of [
  ['8.55246 in T and U = 2 (1+nu)/(1-nu) ln 10', 8.55246, (2 * (1 + nu) / (1 - nu)) * Math.LN10, 1e-6],
  ['1.36136 in U = (pi/3)(1+nu)', 1.36136, piOver3 * (1 + nu), 1e-5],
  ['1.0472 in T = pi/3', 1.0472, piOver3, 1e-4],
  ['1.9448 in T = (pi/3)(1+nu)/(1-nu)', 1.9448, (piOver3 * (1 + nu)) / (1 - nu), 1e-4],
  ['0.66845 in Y = (1-nu^2) / 1.36136', 0.66845, (1 - nu * nu) / (piOver3 * (1 + nu)), 1e-5],
  ['5.71690 in Y = (1-nu^2) 8.55246 / 1.36136', 5.7169, ((1 - nu * nu) * 2 * (1 + nu) * Math.LN10) / ((1 - nu) * piOver3 * (1 + nu)), 1e-5],
  ['52.14 in J = (180/pi)(1-nu^2), J in degrees / KR', 52.14, (180 / Math.PI) * (1 - nu * nu), 1e-4],
  ['0.0874 in I = 1 / (4 pi (1-nu^2)), ring rotation stiffness', 0.0874, 1 / (4 * Math.PI * (1 - nu * nu)), 1e-3],
  ['0.3846 in Moe = G / E = 1 / (2 (1+nu))', 0.3846, 1 / (2 * (1 + nu)), 1e-4],
]) {
  gate(name, rel(used, exact) < tol, `used ${used}, exact ${fmt(exact, 6)}, difference ${(rel(used, exact) * 100).toFixed(4)}%`);
}

// 2. Identities on the hand calculation's own Y, T and U.
console.log('\n2. Ring factor identities on the hand calculation output');
const base = {
  geometry: { A: 0, B: 400, C: 0, t: 50, g0: 10, g1: 30, h: 80, boltCount: 16, boltDia: 30, boltRootArea: 500, gasketId: 420, gasketOd: 450, faceId: 400, faceOd: 470 },
  corrosion: 0, gasket: { m: 3, y: 69 }, design: { P: 2, Fa: 0, Me: 0 },
  allowables: { Sfo: 140, Sfa: 140, Sb: 170, Sa: 170 }, modulus: { Eop: 2e5, Eamb: 2e5 },
};
let worstIdentity = 0;
for (const K of [1.2, 1.5, 2, 3, 4]) {
  const A = K * base.geometry.B;
  const hand = appendix2HandCalc({ ...base, geometry: { ...base.geometry, A, C: (A + 470) / 2 } }, HAND_CALC_DEFAULT_OPTIONS);
  const { Y, T, U, Z } = hand.factors;
  const k2 = K * K;
  worstIdentity = Math.max(worstIdentity,
    rel(Y, (1 - nu * nu) * U),
    rel(T, ((1 - nu * nu) * (k2 - 1) * U) / ((1 - nu) + (1 + nu) * k2)),
    rel(Z, (k2 + 1) / (k2 - 1)));
}
gate('Y = (1-nu^2) U, T from U, Z = (K^2+1)/(K^2-1) for K 1.2 to 4', worstIdentity < 2e-5, `worst ${worstIdentity.toExponential(2)}`);

// 3. Straight hub.
console.log('\n3. Straight hub (g1 = g0)');
const Fexact = (3 * (1 - nu * nu)) ** 0.25 / Math.SQRT2;
const Vexact = 1 / (2 * Fexact);
gate('Appendix 2 straight-hub F = 0.908920 is the thin-shell value', rel(0.90892, Fexact) < 2e-6, fmt(Fexact, 6));
gate('Appendix 2 straight-hub V = 0.550103 is 1 / (2F)', rel(0.550103, Vexact) < 2e-6, fmt(Vexact, 6));
let worstF = 0; let worstV = 0;
for (const XH of [1, 1.5, 2]) {
  const r = integralHubFactors(1, XH);
  worstF = Math.max(worstF, rel(r.F, Fexact));
  worstV = Math.max(worstV, rel(r.V, Vexact));
  console.log(`  XG 1, XH ${XH}: F ${fmt(r.F, 4)}, V ${fmt(r.V, 4)}, f ${fmt(r.f, 2)}`);
}
gate('curve fits at XG = 1, XH 1 to 2: F within 2.5%, V within 1% of the exact values', worstF < 0.025 && worstV < 0.01,
  `F ${(worstF * 100).toFixed(2)}%, V ${(worstV * 100).toFixed(2)}%`);
gate('f = 1 for a straight hub', [0.25, 0.5, 1, 2].every((XH) => integralHubFactors(1, XH).f === 1));

// 4. V fits meet at XH = 0.5.
console.log('\n4. V curve fits at XH = 0.5');
let worstGap = 0;
for (const XG of [1, 1.5, 2, 3, 4, 5]) {
  const r = integralHubFactors(XG, 0.5);
  worstGap = Math.max(worstGap, rel(r.V1, r.V2));
  console.log(`  XG ${XG}: V1 ${fmt(r.V1, 4)}, V2 ${fmt(r.V2, 4)}`);
}
gate('the two V fits agree within 1% at XH = 0.5 for XG 1 to 5', worstGap < 0.01, `worst ${(worstGap * 100).toFixed(2)}%`);

// 5. Bolt root areas.
console.log('\n5. Bolt root areas against pi/4 (D - 1.299038 / n)^2');
const UNC_TPI = { '0+1/2': 13, '0+5/8': 11, '0+3/4': 10, '0+7/8': 9, 1: 8, '1+1/8': 7, '1+1/4': 7, '1+3/8': 6, '1+1/2': 6, '1+3/4': 5, 2: 4.5, '2+1/4': 4.5, '2+1/2': 4, '2+3/4': 4, 3: 4, '3+1/4': 4, '3+1/2': 4, '3+3/4': 4, 4: 4 };
const inches = (size) => String(size).split('+').reduce((sum, part) => sum + (part.includes('/') ? Number(part.split('/')[0]) / Number(part.split('/')[1]) : Number(part)), 0);
const rootArea = (D, n) => (Math.PI / 4) * (D - 1.299038 / n) ** 2 * 645.16;
for (const series of ['UNC', 'TEMA']) {
  let worst = 0; const unmatched = [];
  for (const [size, area] of Object.entries(WORKBOOK_BOLT_ROOT_AREA_MM2[series])) {
    const D = inches(size);
    const n = series === 'TEMA' && D > 1 ? 8 : UNC_TPI[size];
    if (!n) { unmatched.push(size); continue; }
    worst = Math.max(worst, rel(area, rootArea(D, n)));
  }
  gate(`${series} table matches the thread root diameter${series === 'TEMA' ? ' (8 threads per inch above 1 inch)' : ''}`, worst < 0.003,
    `worst ${(worst * 100).toFixed(2)}%${unmatched.length ? `; ${unmatched.join(', ')} have no coarse-series pitch and are left unchecked` : ''}`);
}

console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'}  Appendix 2 equation check, independent of the controlled edition (${failures} failure${failures === 1 ? '' : 's'})`);
process.exit(failures === 0 ? 0 : 1);
