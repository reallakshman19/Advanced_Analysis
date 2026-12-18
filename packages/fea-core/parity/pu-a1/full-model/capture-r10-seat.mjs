#!/usr/bin/env node
/**
 * Captures PU-A1 R10's coupled seat results for the fea-core seat parity tests.
 *
 *   node parity/pu-a1/full-model/capture-r10-seat.mjs <3D_Converters checkout> [--check]
 *
 * Reads converters/engineering-calculations/supports/pu-a1-r10.html from the
 * given checkout and refuses it unless its git blob id is the pinned one
 * (PR460 head beb1680b44bea500a52c25afdb248950a31b101b, which added the
 * coupled and progressive seat). Writes r10-seat-oracle.json with:
 *  - kernels: R10's seat compliance and progressive seat profile, read through
 *    RGSolver.model(case).seatCompliance / .seatProfile for the substructures
 *    PR460's own seat-axial and progressive-seat verification scripts use;
 *  - cases: RGSolver.run on every case in seat-cases.json, step by step for
 *    'steps' and 'unassessed' cases and the end state for 'final' cases.
 * With --check it compares instead of writing and exits 1 on any difference.
 *
 * R10 is run exactly as PR460's common-fea scripts run it: the
 * rg-worker-source script evaluated with new Function. Nothing from fea-core
 * is used. 3D_Converters is not part of this repository, so CI does not run
 * this script; the stored oracle is what the tests read.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCases } from './cases.js';

const here = dirname(fileURLToPath(import.meta.url));
const SOURCE = Object.freeze({
  repository: 'reallakshman19/3D_Converters',
  pullRequest: 460,
  commit: 'beb1680b44bea500a52c25afdb248950a31b101b',
  path: 'converters/engineering-calculations/supports/pu-a1-r10.html',
  gitBlob: '639d46461193c3e5ef082e3e472d85bca2c43e72',
});
const OUT = join(here, 'r10-seat-oracle.json');

const args = process.argv.slice(2);
const check = args.includes('--check');
const root = args.find((a) => !a.startsWith('--'));
if (!root) {
  console.error('usage: capture-r10-seat.mjs <3D_Converters checkout> [--check]');
  process.exit(2);
}
const bytes = readFileSync(resolve(root, SOURCE.path));
const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
if (blob !== SOURCE.gitBlob) {
  console.error(`pu-a1-r10.html is blob ${blob}; the seat oracle is pinned to ${SOURCE.gitBlob}.`);
  process.exit(1);
}
const worker = bytes.toString('utf8').match(/<script id="rg-worker-source"[^>]*>([\s\S]*?)<\/script>/)[1];
const { RGSolver } = new Function('self', 'structuredClone', `${worker}\nreturn {RGSolver};`)({}, structuredClone);

const STEP_FIELDS = ['stage', 'payload_kN', 'vertical_kN', 'commandTorque_Nmm', 'theta_deg', 'tx', 'ty', 'leg_N', 'rawLeg_N', 'guideForce_N', 'seatOpen', 'guideSide', 'seatGap_mm', 'guideOffset_mm', 'draw_mm', 'active', 'slipping', 'frictionSlipping', 'maxStress_MPa', 'memberStress_MPa', 'upper_Nmm', 'lower_Nmm', 'actuator_Nmm', 'work_Nmm', 'energy_Nmm', 'dissipation_Nmm', 'forceError_N', 'momentError_Nmm'];

/* R10 sectionAudit.seatFeedback, reduced to the values fea-core reports. */
function seatOf(f) {
  if (!f) return null;
  if (!f.active) return { active: false, reason: f.reason };
  const out = { active: true, displacement_mm: f.displacement_mm, force_N: f.force_N, energy_Nmm: f.energy_Nmm };
  if (!f.progressive) return out;
  return { ...out, contactFraction: f.profiles.map((p) => p.contactFraction), moment_Nmm: f.profiles.map((p) => p.moment_Nmm), compatibilityError_mm: f.compatibilityError_mm, forceError_N: f.forceError_N };
}
const pick = (s) => ({ ...Object.fromEntries(STEP_FIELDS.map((k) => [k, s[k]])), seat: seatOf(s.sectionAudit?.seatFeedback) });

/* Substructures from PR460 common-fea/seat-axial-verification.cjs and progressive-seat-verification.cjs. */
const base = JSON.parse(readFileSync(join(here, 'history-fixture.json'), 'utf8'));
function seatInput(coupling, k, Kr, tilt = null) {
  const c = structuredClone(base);
  c.analysis.segments = 8;
  c.materials.seatCoupling = coupling;
  c.materials.transverseSeatK = k;
  c.materials.transverseK = Kr;
  if (tilt !== null) { c.materials.seatTiltLeft_deg = tilt; c.materials.seatTiltRight_deg = tilt; }
  return c;
}
const condensed = [[50, 0], [100, 1e5], [200, 2e6], [1e4, 1e9], [1e5, 1e9], [500, 1e7]].map(([k, Kr]) => {
  const s = RGSolver.model(seatInput('Coupled axial compliance', k, Kr)).seatCompliance;
  return { k, Kr, compliance_mm_N: s.compliance_mm_N, unitEnergy_Nmm: s.unitEnergy_Nmm, unitMoment_Nmm: s.unitMoment_Nmm, unitApproach_mm: s.unitApproach_mm, unitStripDeflection_mm: s.unitStripDeflection_mm, unitContactFraction: s.unitContactFraction, lever_mm: s.lever_mm, EI_Nmm2: s.EI_Nmm2, ri_mm: s.ri_mm, ro_mm: s.ro_mm };
});
const profiles = [];
for (const [tilt, k, Kr] of [[0, 100, 1e5], [0.2, 100, 1e5], [-0.2, 100, 1e5], [0.5, 1e4, 1e9], [-0.5, 1e4, 1e9], [0.5, 100, 0]]) {
  const m = RGSolver.model(seatInput('Progressive inclined seat', k, Kr, tilt));
  for (const P of [50, 500, 2000, 5000]) {
    const v = m.seatProfile(P, 0);
    profiles.push({ tilt_deg: tilt, k, Kr, P_N: P, displacement_mm: v.displacement_mm, moment_Nmm: v.moment_Nmm, relativeTilt_rad: v.relativeTilt_rad, contactFraction: v.contactFraction, maxPressure_MPa: v.maxPressure_MPa, minPressure_MPa: v.minPressure_MPa, energy_Nmm: v.energy_Nmm, tangent_mm_N: v.tangent_mm_N });
  }
}

const cases = loadCases('seat-cases.json').map(({ id, group, compare, case: c }) => {
  const r = RGSolver.run(c);
  const out = { id, group, compare, status: r.status, warning: r.warnings[0], cutbacks: r.cutbacks, stepCount: r.steps.length, energy: r.energy ? { work: r.energy.work, recoverable: r.energy.recoverable, dissipation: r.energy.dissipation } : null };
  if (compare === 'final') return { ...out, final: pick(r.steps.at(-1)) };
  return { ...out, steps: r.steps.map(pick) };
});

const oracle = { schema: 'fea-core-pu-a1-seat-oracle-1', source: SOURCE, runner: 'RGSolver.model(case) and RGSolver.run(case) from the rg-worker-source script, as PR460 common-fea scripts run them', stepFields: STEP_FIELDS, kernels: { condensed, profiles }, cases };
const text = `${JSON.stringify(oracle)}\n`;
if (check) {
  const stored = readFileSync(OUT, 'utf8');
  if (stored !== text) {
    console.error('r10-seat-oracle.json differs from a fresh R10 capture.');
    process.exit(1);
  }
  console.log(`PU-A1 R10 seat oracle PASS (${cases.length} cases)`);
} else {
  writeFileSync(OUT, text);
  console.log(`wrote ${OUT} (${cases.length} cases, ${condensed.length + profiles.length} kernel rows)`);
}
