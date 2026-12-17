#!/usr/bin/env node
/**
 * CalculiX contact cross-check of the bolted joint half model
 * (src/core/flange-axisymmetric/flange-joint.js), NPS 18 Class 300 workbook
 * case.
 *
 * The same flange mesh (CAX8, same nodes and elements, same smeared hole
 * band) is written as a CalculiX deck with:
 *   gasket  surface-to-surface contact of the flange face on the gasket band
 *           against a fixed stiff block whose top is the gasket mid-plane;
 *           tabular pressure-overclosure p(h) = sigma(2 h), the placeholder
 *           loading curve (the joint's NONLINEAR_ELASTIC gasket: CalculiX
 *           pressure-overclosure has no unloading branch); frictionless.
 *   bolt    one CAX8 sleeve (Poisson ratio 0) of stiffness n Ab Eb / (L / 2),
 *           its near end tied by *EQUATION to the same weighted mean axial
 *           movement of the bolt-hole band that the joint uses.
 *   step 1  bolt-up: the sleeve's far end is pulled with the preload F0
 *           (force controlled).
 *   step 2  operating: the far end is held where step 1 left it
 *           (*BOUNDARY, FIXED), the pull is removed and the design pressure
 *           is applied on the bore, the face inside the gasket and the pipe
 *           end (end cap), as in the joint.
 * Both runs leave pressure penetration off, because CalculiX has none. Three
 * cases: the design pressure; the design pressure with the workbook's
 * external force and moment as the equivalent axial force Fa + 4Me/G at the
 * pipe end; and 20 MPa, far above the rating, used only because it opens
 * about a quarter of the band of this elastic gasket without penetration, so
 * that separation is compared too.
 *
 * Results come back as nodal displacements; ring twist and stresses are
 * taken from them with the same extractFlangeResults the joint uses, the bolt
 * force from the sleeve stress, the gasket force from the block reaction.
 *
 * Gates (per case): operating bolt force within 0.5%, bolt load change
 * within 5% of the change, gasket reaction within 0.5% of the preload, ring
 * twist (bolt-up and operating) within 2%, the CalculiX gasket force equal
 * to the bolt force less the end load (pressure and external) within 0.1% of the preload,
 * and the same number of open gasket nodes (+/- one; at least one open at
 * 20 MPa).
 *
 * If ccx is not on PATH the script prints NOT_RUN and exits 0.
 * Usage: node scripts/flange-joint-calculix-check.mjs [--keep]
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  PLACEHOLDER_INPUTS,
  PLACEHOLDER_SPIRAL_WOUND_GASKET as CURVE,
  analyseFlangeJoint,
  appendix2HandCalc,
  boundaryEdges,
  extractFlangeResults,
  flangeProfileFromPinnedRows,
  gasketLoadingStress,
  handCalcInputFromProfile,
  radii,
} from '../src/core/flange-axisymmetric/index.js';

const KEEP = process.argv.includes('--keep');
const ccx = spawnSync('ccx', ['-v'], { encoding: 'utf8' });
if (ccx.error) {
  console.log('NOT_RUN  CalculiX (ccx) is not installed; the cross-check did not run.');
  process.exit(0);
}
const ccxVersion = (ccx.stdout.match(/Version\s+(\S+)/) ?? [])[1] ?? 'unknown';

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
const nu = PLACEHOLDER_INPUTS.material.poissonRatio;
const material = { elasticModulus: E, poissonRatio: nu };
const rootArea = wbCase.input.geometry.boltRootArea;
const inputs = {
  ...PLACEHOLDER_INPUTS,
  material: { ...PLACEHOLDER_INPUTS.material, elasticModulus: E },
  gasket: { ...PLACEHOLDER_INPUTS.gasket, m: wbCase.input.gasket.m, y: wbCase.input.gasket.y },
  boltRootArea: { ...PLACEHOLDER_INPUTS.boltRootArea, [profile.boltSize]: rootArea },
  boltAllowable: { ...PLACEHOLDER_INPUTS.boltAllowable, Sa: wbCase.input.allowables.Sa, Sb: wbCase.input.allowables.Sb },
};
const designP = wbCase.input.design.P;
const hand = appendix2HandCalc(handCalcInputFromProfile(profile, inputs, { P: designP }));
const F0 = hand.loads.W;
const R = radii(profile);

const EPS = 1e-3; // mm, initial overclosure of the contact (see writeDeck)
const fmt = (x) => (Math.abs(x) < 1e-30 ? '0.' : x.toExponential(12));

/** Writes the CalculiX deck for the joint's mesh; returns the deck text and the id maps. */
function writeDeck(joint) {
  const flex = joint.flexibility;
  const { mesh, band, boltPattern, extWindows, baseModel } = flex;
  const P = joint.pressure;
  const ids = new Map(mesh.nodes.map((node, k) => [node.nodeId, k + 1]));
  const lines = ['** Flange joint half model, CalculiX cross-check (generated)', '*NODE'];
  for (const node of mesh.nodes) lines.push(`${ids.get(node.nodeId)},${fmt(node.r)},${fmt(node.z)},0.`);

  // Stiff block under the gasket band, top at z = 0 (the gasket mid-plane in the half model).
  // The block top sits EPS above the face so that the contact starts closed (CalculiX finds no contact stiffness at
  // exactly zero overclosure); the table is shifted by EPS so that the gasket compression is still -2 uz.
  const blockR0 = band.inner - 10; const blockR1 = band.outer + 10; const blockH = 20; const nb = 24;
  const blockNode = (i, j) => 100001 + j * (2 * nb + 1) + i; // i = 0..2nb, j = 0..2
  for (let j = 0; j <= 2; j += 1) {
    for (let i = 0; i <= 2 * nb; i += 1) {
      if (i % 2 === 1 && j === 1) continue;
      lines.push(`${blockNode(i, j)},${fmt(blockR0 + ((blockR1 - blockR0) * i) / (2 * nb))},${fmt(-blockH + ((blockH + EPS) * j) / 2)},0.`);
    }
  }
  // Bolt sleeve, well clear of the flange, z from 0 (far end) to H (near end).
  const sleeveR0 = R.outer + 100; const sleeveR1 = sleeveR0 + 10; const sleeveH = 50;
  const sleeveNodes = {
    1: [sleeveR0, 0], 2: [sleeveR1, 0], 3: [sleeveR1, sleeveH], 4: [sleeveR0, sleeveH],
    5: [(sleeveR0 + sleeveR1) / 2, 0], 6: [sleeveR1, sleeveH / 2], 7: [(sleeveR0 + sleeveR1) / 2, sleeveH], 8: [sleeveR0, sleeveH / 2],
  };
  for (const [k, [r, z]] of Object.entries(sleeveNodes)) lines.push(`${200000 + Number(k)},${fmt(r)},${fmt(z)},0.`);
  const sleeveArea = Math.PI * (sleeveR1 ** 2 - sleeveR0 ** 2);
  const sleeveModulus = (joint.bolt.halfModel * sleeveH) / sleeveArea;
  // Anchor: the same sleeve shape, 1e-7 of the bolt stiffness, from the pipe-end support node to ground. It only
  // removes the axial rigid-body mode while the gasket contact is still open (its force is printed and is round-off).
  for (const [k, [r, z]] of Object.entries(sleeveNodes)) lines.push(`${300000 + Number(k)},${fmt(r + 50)},${fmt(z)},0.`);
  const anchorModulus = sleeveModulus * 1e-7;
  const support = flex.baseModel.constraints[0].nodeId;

  const elId = new Map();
  const byMaterial = new Map();
  mesh.elements.forEach((element, k) => {
    elId.set(element.elementId, k + 1);
    if (!byMaterial.has(element.materialId)) byMaterial.set(element.materialId, []);
    byMaterial.get(element.materialId).push(element);
  });
  for (const [materialId, elements] of byMaterial) {
    lines.push(`*ELEMENT,TYPE=CAX8,ELSET=${materialId}`);
    for (const element of elements) lines.push(`${elId.get(element.elementId)},${element.nodeIds.map((id) => ids.get(id)).join(',')}`);
  }
  lines.push('*ELEMENT,TYPE=CAX8,ELSET=BLOCK');
  for (let i = 0; i < nb; i += 1) {
    const I = 2 * i;
    lines.push(`${50001 + i},${[blockNode(I, 0), blockNode(I + 2, 0), blockNode(I + 2, 2), blockNode(I, 2), blockNode(I + 1, 0), blockNode(I + 2, 1), blockNode(I + 1, 2), blockNode(I, 1)].join(',')}`);
  }
  lines.push('*ELEMENT,TYPE=CAX8,ELSET=SLEEVE', `60001,${[1, 2, 3, 4, 5, 6, 7, 8].map((k) => 200000 + k).join(',')}`);
  lines.push('*ELEMENT,TYPE=CAX8,ELSET=ANCHOR', `60002,${[1, 2, 3, 4, 5, 6, 7, 8].map((k) => 300000 + k).join(',')}`);
  lines.push('*ELSET,ELSET=FLANGE', [...byMaterial.keys()].join(','));

  for (const row of baseModel.materials) {
    lines.push(`*MATERIAL,NAME=${row.materialId}`, '*ELASTIC', `${fmt(row.elasticModulus)},${fmt(row.poissonRatio)}`);
    lines.push(`*SOLID SECTION,ELSET=${row.materialId},MATERIAL=${row.materialId}`);
  }
  lines.push('*MATERIAL,NAME=RIGID', '*ELASTIC', `${fmt(E * 1e3)},0.`, '*SOLID SECTION,ELSET=BLOCK,MATERIAL=RIGID');
  lines.push('*MATERIAL,NAME=BOLT', '*ELASTIC', `${fmt(sleeveModulus)},0.`, '*SOLID SECTION,ELSET=SLEEVE,MATERIAL=BOLT');
  lines.push('*MATERIAL,NAME=ANCHOR', '*ELASTIC', `${fmt(anchorModulus)},0.`, '*SOLID SECTION,ELSET=ANCHOR,MATERIAL=ANCHOR');

  // Node sets.
  const chunk = (list) => { const out = []; for (let k = 0; k < list.length; k += 12) out.push(list.slice(k, k + 12).join(',')); return out; };
  const blockAll = []; for (let j = 0; j <= 2; j += 1) for (let i = 0; i <= 2 * nb; i += 1) if (!(i % 2 === 1 && j === 1)) blockAll.push(blockNode(i, j));
  lines.push('*NSET,NSET=NFLANGE', ...chunk(mesh.nodes.map((node) => ids.get(node.nodeId))));
  lines.push('*NSET,NSET=NBLOCK', ...chunk(blockAll));
  lines.push('*NSET,NSET=NSLEEVE', ...chunk([1, 2, 3, 4, 5, 6, 7, 8].map((k) => 200000 + k)));
  lines.push('*NSET,NSET=NFAR', '200001,200002,200005');
  lines.push('*NSET,NSET=NANCHOR', ...chunk([1, 2, 3, 4, 5, 6, 7, 8].map((k) => 300000 + k)));
  lines.push('*NSET,NSET=NANCHORFAR', '300001,300002,300005');

  // Surfaces. Faces of a CAX8: S1 nodes 1-2 (bottom), S2 2-3, S3 3-4 (top), S4 4-1 (left).
  const SIDE_FACE = { bottom: 'S1', right: 'S2', top: 'S3', left: 'S4' };
  const inside = (edge, from, to) => {
    const [a, , c] = edge.nodes;
    const lo = Math.min(a.r, c.r); const hi = Math.max(a.r, c.r);
    return lo >= from - 1e-9 && hi <= to + 1e-9;
  };
  const faceEdges = boundaryEdges(mesh, 'FACE');
  const slave = faceEdges.filter((edge) => inside(edge, band.inner, band.outer));
  lines.push('*SURFACE,NAME=SGASKET,TYPE=ELEMENT', ...slave.map((edge) => `${elId.get(edge.element.elementId)},S1`));
  lines.push('*SURFACE,NAME=SBLOCK,TYPE=ELEMENT');
  for (let i = 0; i < nb; i += 1) lines.push(`${50001 + i},S3`);
  lines.push('*CONTACT PAIR,INTERACTION=GASKET,TYPE=NODE TO SURFACE', 'SGASKET,SBLOCK');
  lines.push('*SURFACE INTERACTION,NAME=GASKET', '*SURFACE BEHAVIOR,PRESSURE-OVERCLOSURE=TABULAR');
  // CalculiX tabular: pressure, overclosure pairs; overclosure h of one face onto the mid-plane, gasket compression 2 h.
  // Overclosure h = EPS - uz, compression 2 (h - EPS); below the first table point the pressure runs linearly from 0 at h = 0.
  lines.push('0.,0.');
  for (const [delta, stress] of CURVE.loading.slice(1)) lines.push(`${fmt(stress)},${fmt(EPS + delta / 2)}`);

  // Bolt: sleeve near end follows the weighted mean axial movement of the bolt band.
  lines.push('*EQUATION');
  for (const k of [3, 4, 7]) {
    lines.push(`${boltPattern.length + 1}`);
    const terms = [[200000 + k, 2, 1], ...boltPattern.map((row) => [ids.get(row.nodeId), 2, -row.weight])];
    for (let t = 0; t < terms.length; t += 4) lines.push(terms.slice(t, t + 4).map(([n, d, a]) => `${n},${d},${fmt(a)}`).join(','));
  }

  for (const k of [3, 4, 7]) lines.push('2', `${300000 + k},2,1.,${ids.get(support)},2,-1.`);

  lines.push('*BOUNDARY', 'NBLOCK,1,2', 'NSLEEVE,1,1', 'NANCHOR,1,1', 'NANCHORFAR,2,2');

  // Pressure windows as element-face pressures (positive into the element).
  const pressureFaces = (P) => {
    const out = [];
    for (const window of extWindows) {
      const edges = boundaryEdges(mesh, window.boundary);
      for (const edge of edges) {
        const [a, , c] = edge.nodes;
        const alongR = Math.abs(a.z - c.z) < 1e-12;
        const lo = alongR ? Math.min(a.r, c.r) : Math.min(a.z, c.z); const hi = alongR ? Math.max(a.r, c.r) : Math.max(a.z, c.z);
        if (!(hi > window.from + 1e-9 && lo < window.to - 1e-9)) continue;
        if (lo < window.from - 1e-9 || hi > window.to + 1e-9) throw new Error(`Pressure window ${window.boundary} does not end on a mesh line.`);
        // BORE: tr = P outward (+r) on the left face = pressure into the element. FACE: tz = P (+z) on the bottom face = pressure.
        // PIPE_END: tz (+z) on the top face = a pull, a negative pressure.
        const traction = window.boundary === 'BORE' ? window.tr : window.tz;
        const value = (window.boundary === 'PIPE_END' ? -traction : traction) * (P / joint.pressure);
        out.push(`${elId.get(edge.element.elementId)},P${SIDE_FACE[edge.side].slice(1)},${fmt(value)}`);
      }
    }
    return out;
  };

  const prints = ['*NODE PRINT,NSET=NFLANGE', 'U', '*NODE PRINT,NSET=NBLOCK,TOTALS=ONLY', 'RF', '*NODE PRINT,NSET=NFAR,TOTALS=ONLY', 'RF', '*NODE PRINT,NSET=NANCHORFAR,TOTALS=ONLY', 'RF', '*EL PRINT,ELSET=SLEEVE', 'S'];
  lines.push('*STEP,INC=1000', '*STATIC', '0.05,1.,1e-6,0.1', '*DLOAD', `60001,P1,${fmt(-F0 / sleeveArea)}`, ...prints, '*END STEP');
  lines.push('*STEP,INC=1000', '*STATIC', '0.1,1.,1e-6,0.2', '*BOUNDARY,FIXED', 'NFAR,2,2', '*DLOAD,OP=NEW', ...(P > 0 ? pressureFaces(P) : []), ...prints, '*END STEP');
  return { deck: `${lines.join('\n')}\n`, ids, sleeveArea, sleeveModulus };
}

/** Reads the last increment of each step from the .dat file. */
function readDat(text) {
  const steps = [];
  let current = null; let block = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (/^S T E P/.test(line)) { current = { u: new Map(), rf: {}, s: [] }; steps.push(current); continue; }
    if (/^INCREMENT/.test(line)) { current.u = new Map(); current.rf = {}; current.s = []; continue; }
    let m;
    if ((m = line.match(/^displacements \(vx,vy,vz\) for set (\S+)/))) { block = { kind: 'u' }; continue; }
    if ((m = line.match(/^total force \(fx,fy,fz\) for set (\S+)/))) { block = { kind: 'rf', set: m[1] }; continue; }
    if (/^stresses \(elem, integ.pnt.,sxx,syy,szz,sxy,sxz,syz\)/.test(line)) { block = { kind: 's' }; continue; }
    if (!line) continue;
    if (!block) continue;
    const parts = line.split(/\s+/).map(Number);
    if (parts.some(Number.isNaN)) { block = null; continue; }
    if (block.kind === 'u') current.u.set(parts[0], [parts[1], parts[2]]);
    if (block.kind === 'rf') { current.rf[block.set] = parts; block = null; }
    if (block?.kind === 's') current.s.push(parts);
  }
  return steps;
}

function runCalculix(joint) {
  const dir = mkdtempSync(join(tmpdir(), 'flange-ccx-'));
  const { deck, ids, sleeveArea } = writeDeck(joint);
  writeFileSync(join(dir, 'joint.inp'), deck);
  let log;
  try {
    log = execFileSync('ccx', ['joint'], { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 28 });
  } catch (error) {
    throw new Error(`ccx failed in ${dir}: ${(error.stdout ?? '').split('\n').slice(-20).join('\n')}`);
  }
  if (/\*ERROR/.test(log)) throw new Error(`ccx reported an error in ${dir}: ${log.split('\n').filter((l) => /ERROR/.test(l)).join(' | ')}`);
  const steps = readDat(readFileSync(join(dir, 'joint.dat'), 'utf8'));
  if (steps.length !== 2) throw new Error(`Expected 2 steps in ${dir}/joint.dat, found ${steps.length}.`);
  if (!KEEP) rmSync(dir, { recursive: true, force: true }); else console.log(`deck kept in ${dir}`);
  const flex = joint.flexibility;
  const back = new Map([...ids].map(([nodeId, k]) => [k, nodeId]));
  return steps.map((step) => {
    const nodalDisplacements = [...step.u].filter(([k]) => back.has(k)).map(([k, [ur, uz]]) => ({ nodeId: back.get(k), ur, uz }));
    const uz = new Map(nodalDisplacements.map((row) => [row.nodeId, row.uz]));
    // CalculiX prints axisymmetric reactions for a 2 degree segment.
    const segment = 180;
    const szz = step.s.map((row) => row[3]);
    const boltStress = szz.reduce((a, b) => a + b, 0) / szz.length;
    const gasket = flex.gasketNodes.map((node) => {
      const compression = -2 * uz.get(node.nodeId);
      return { r: node.r, compression, stress: gasketLoadingStress(CURVE, compression) };
    });
    return {
      boltForce: boltStress * sleeveArea,
      boltStressSpread: Math.max(...szz) - Math.min(...szz),
      gasketForce: step.rf.NBLOCK[1] * segment,
      farEndReaction: step.rf.NFAR ? step.rf.NFAR[1] * segment : null,
      anchorForce: step.rf.NANCHORFAR[1] * segment,
      gasket,
      results: extractFlangeResults(flex.mesh, { materials: flex.baseModel.materials }, { nodalDisplacements, elementResults: [] }),
    };
  });
}

console.log(`CalculiX ${ccxVersion}; ${ID}, bore ${profile.bore} mm, preload ${F0.toFixed(0)} N, NONLINEAR_ELASTIC gasket, no pressure penetration`);
// 20 MPa is far above the rating; it is there only to open part of the gasket (about a quarter of the band) without
// pressure penetration, so that the two codes' separation can be compared.
// The workbook's external force and moment go in as the equivalent axial force Fa + 4Me/G at the pipe end.
const EXTERNAL = { axialForce: wbCase.input.design.Fa, momentNm: wbCase.input.design.Me, gasketReactionDiameter: hand.gasket.G };
for (const [P, externalLoads] of [[designP, null], [designP, EXTERNAL], [20, null]]) {
  const joint = analyseFlangeJoint(profile, { material, preload: F0, pressure: P, bolt: { rootArea }, gasketModel: 'NONLINEAR_ELASTIC', pressurePenetration: false, externalLoads });
  const [cBoltUp, cOp] = runCalculix(joint);
  const j = { boltUp: joint.BOLT_UP, op: joint.OPERATING };
  const Feq = joint.externalLoads?.equivalentAxialForce ?? 0;
  const label = `P ${P.toFixed(1)} MPa${Feq ? `, external Fa + 4Me/G ${Feq.toFixed(0)} N` : ''}`;
  const jChange = j.op.boltForce - j.boltUp.boltForce; const cChange = cOp.boltForce - cBoltUp.boltForce;
  const endLoad = P * Math.PI * R.gasketInner ** 2 + Feq;
  console.log(`\n${label}             joint        CalculiX`);
  console.log(`  bolt-up bolt F      ${j.boltUp.boltForce.toFixed(0).padStart(10)}  ${cBoltUp.boltForce.toFixed(0).padStart(10)}`);
  console.log(`  operating bolt F    ${j.op.boltForce.toFixed(0).padStart(10)}  ${cOp.boltForce.toFixed(0).padStart(10)}`);
  console.log(`  bolt load change    ${jChange.toFixed(0).padStart(10)}  ${cChange.toFixed(0).padStart(10)}`);
  console.log(`  gasket force op     ${j.op.gasketReaction.toFixed(0).padStart(10)}  ${cOp.gasketForce.toFixed(0).padStart(10)}`);
  console.log(`  twist bolt-up deg   ${j.boltUp.results.ringTwistDeg.toFixed(4).padStart(10)}  ${cBoltUp.results.ringTwistDeg.toFixed(4).padStart(10)}`);
  console.log(`  twist op deg        ${j.op.results.ringTwistDeg.toFixed(4).padStart(10)}  ${cOp.results.ringTwistDeg.toFixed(4).padStart(10)}`);
  console.log(`  hub large-end op    ${j.op.results.hubLargeEnd.outerSurface.toFixed(1).padStart(10)}  ${cOp.results.hubLargeEnd.outerSurface.toFixed(1).padStart(10)}  MPa outer surface`);
  console.log(`  max compression op  ${j.op.maxCompression.toFixed(4).padStart(10)}  ${Math.max(...cOp.gasket.map((g) => g.compression)).toFixed(4).padStart(10)}  mm`);
  const jOpen = j.op.gasket.map((g) => g.state.startsWith('OPEN'));
  const cOpen = cOp.gasket.map((g) => g.compression <= 0);
  console.log(`  anchor force        ${''.padStart(10)}  ${cBoltUp.anchorForce.toExponential(1).padStart(10)}  ${cOp.anchorForce.toExponential(1)}  N (bolt-up, op)`);
  console.log(`  open gasket nodes   ${String(jOpen.filter(Boolean).length).padStart(10)}  ${String(cOpen.filter(Boolean).length).padStart(10)}  of ${jOpen.length}`);
  gate(`${label}: CalculiX bolt-up bolt force equals the preload`, rel(cBoltUp.boltForce, F0) < 1e-3, pct(rel(cBoltUp.boltForce, F0)));
  gate(`${label}: CalculiX equilibrium, gasket force = bolt force - end load`, Math.abs(cOp.gasketForce - (cOp.boltForce - endLoad)) < 1e-3 * F0
    && Math.abs(cBoltUp.gasketForce - cBoltUp.boltForce) < 1e-3 * F0,
  `operating ${(cOp.gasketForce - (cOp.boltForce - endLoad)).toFixed(0)} N, bolt-up ${(cBoltUp.gasketForce - cBoltUp.boltForce).toFixed(0)} N`);
  gate(`${label}: operating bolt force`, rel(cOp.boltForce, j.op.boltForce) < 5e-3, pct(rel(cOp.boltForce, j.op.boltForce)));
  gate(`${label}: bolt load change`, rel(cChange, jChange) < 0.05, pct(rel(cChange, jChange)));
  gate(`${label}: gasket force`, Math.abs(cOp.gasketForce - j.op.gasketReaction) < 5e-3 * F0, `${pct(Math.abs(cOp.gasketForce - j.op.gasketReaction) / F0)} of preload`);
  gate(`${label}: ring twist bolt-up and operating`, rel(cBoltUp.results.ringTwistDeg, j.boltUp.results.ringTwistDeg) < 0.02 && rel(cOp.results.ringTwistDeg, j.op.results.ringTwistDeg) < 0.02,
    `${pct(rel(cBoltUp.results.ringTwistDeg, j.boltUp.results.ringTwistDeg))}, ${pct(rel(cOp.results.ringTwistDeg, j.op.results.ringTwistDeg))}`);
  const openDiff = Math.abs(jOpen.filter(Boolean).length - cOpen.filter(Boolean).length);
  gate(`${label}: open gasket nodes (+/- 1)`, openDiff <= 1 && (P < 20 || jOpen.some(Boolean)), `${jOpen.filter(Boolean).length} vs ${cOpen.filter(Boolean).length}`);
}

console.log(`\n${failures ? `FAIL  ${failures} gate(s)` : 'PASS  all gates'}`);
process.exit(failures ? 1 : 0);
