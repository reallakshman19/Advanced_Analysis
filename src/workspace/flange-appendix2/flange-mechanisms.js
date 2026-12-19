/**
 * What each flange check means, for the flange page: for every hand
 * calculation check and every joint FEA quantity, what it checks, how the
 * flange fails, the equation as the hand calculation writes it, the code
 * clause and what its ratio means, with a schematic figure; and what the
 * bolted joint FEA models and does not model.
 *
 * Text and drawings only: nothing here reads a model, a solver or a default.
 * The figures are schematic (not to scale), in the style of the owner's PU-A1
 * support page: grey hatched steel, gold bolting, red loads and the part
 * being checked, blue dimensions.
 */

export const FLANGE_MECHANISMS_SCHEMA = 'flange-mechanisms/v1';

const STEEL = '#dce8ef';
const EDGE = '#64748b';
const BOLT = '#c49a54';
const GASKET = '#e7cf98';
const RED = '#b42318';
const BLUE = '#216189';
const TEXT = '#30455a';

/** Schematic half-section of a weld neck flange (pipe on top, gasket at the bottom). */
const SECTION = '30,118 120,118 120,112 236,112 236,84 92,84 62,30 30,30';
const RING = '92,84 236,84 236,112 120,112 120,118 92,118';

function base(id, { bolt = true } = {}) {
  return [
    `<defs><pattern id="fa2-hatch-${id}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="#9fb3c3" stroke-width="0.8"/></pattern>`,
    `<marker id="fa2-arrow-${id}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L8 4 L0 8 Z" fill="${RED}"/></marker></defs>`,
    `<line x1="16" y1="4" x2="16" y2="146" stroke="${EDGE}" stroke-width="0.8" stroke-dasharray="10 3 2 3"/>`,
    `<rect x="30" y="4" width="32" height="26" fill="#f4f7fa" stroke="${EDGE}" stroke-width="1" stroke-dasharray="4 3"/>`,
    `<polygon points="${SECTION}" fill="${STEEL}" stroke="none"/>`,
    `<polygon points="${SECTION}" fill="url(#fa2-hatch-${id})" stroke="${EDGE}" stroke-width="1.5"/>`,
    `<rect x="44" y="118" width="68" height="6" fill="${GASKET}" stroke="${EDGE}" stroke-width="0.8"/>`,
    `<line x1="20" y1="124" x2="250" y2="124" stroke="${EDGE}" stroke-width="0.6" stroke-dasharray="2 3"/>`,
    ...(bolt ? [
      `<rect x="196" y="84" width="16" height="28" fill="#ffffff" stroke="${EDGE}" stroke-width="0.8" stroke-dasharray="3 2"/>`,
      `<rect x="200" y="68" width="8" height="70" fill="${BOLT}" stroke="#8a6a32" stroke-width="0.8"/>`,
      `<rect x="193" y="74" width="22" height="10" fill="${BOLT}" stroke="#8a6a32" stroke-width="0.8"/>`,
    ] : []),
  ];
}

const label = (x, y, text, { colour = TEXT, anchor = 'start', weight = 600 } = {}) =>
  `<text x="${x}" y="${y}" font-size="11" font-weight="${weight}" fill="${colour}" text-anchor="${anchor}">${text}</text>`;
const arrow = (id, x1, y1, x2, y2, both = false) =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${RED}" stroke-width="2.2" marker-end="url(#fa2-arrow-${id})"${both ? ` marker-start="url(#fa2-arrow-${id})"` : ''}/>`;

const tag = (x, y, text) => label(x, y, text, { colour: RED, weight: 700 });

/** Each figure: the red marks for its mechanism, a short tag on the drawing, and a caption. */
const OVERLAYS = Object.freeze({
  SH: (id) => ({
    caption: 'The hub bends as the ring turns; the stress is largest at the hub ends.',
    shapes: [
      `<line x1="92" y1="84" x2="74" y2="52" stroke="${RED}" stroke-width="4" stroke-linecap="round"/>`,
      `<path d="M 104 80 Q 116 64 100 46" fill="none" stroke="${RED}" stroke-width="2.2" marker-end="url(#fa2-arrow-${id})"/>`,
      tag(112, 62, 'SH'),
    ],
  }),
  SR: (id) => ({
    caption: 'The ring bends radially; the stress is largest at the hub corner (dot).',
    shapes: [`<circle cx="92" cy="84" r="4" fill="${RED}"/>`, arrow(id, 100, 76, 160, 76, true), tag(166, 72, 'SR')],
  }),
  ST: () => ({
    caption: 'Hoop bending round the ring, in and out of the page: tension on one face, compression on the other.',
    shapes: [
      `<circle cx="150" cy="91" r="6" fill="#fff" stroke="${RED}" stroke-width="1.8"/><circle cx="150" cy="91" r="1.8" fill="${RED}"/>`,
      `<circle cx="150" cy="105" r="6" fill="#fff" stroke="${RED}" stroke-width="1.8"/><path d="M146 101 L154 109 M154 101 L146 109" stroke="${RED}" stroke-width="1.6"/>`,
      tag(162, 102, 'ST'),
    ],
  }),
  SA: (id) => ({
    caption: 'Hub and ring stresses together at the hub-to-ring corner.',
    shapes: [
      `<line x1="92" y1="84" x2="74" y2="52" stroke="${RED}" stroke-width="4" stroke-linecap="round"/>`,
      arrow(id, 100, 76, 150, 76, true),
      `<circle cx="92" cy="84" r="5" fill="none" stroke="${RED}" stroke-width="2"/>`,
      tag(156, 72, 'SA'),
    ],
  }),
  boltStress: (id) => ({
    caption: 'The bolts carry the bolt load W; stress = W / Ab on the root area.',
    shapes: [arrow(id, 204, 66, 204, 44), arrow(id, 204, 138, 204, 147), tag(214, 54, 'W')],
  }),
  J: (id) => ({
    caption: 'The ring turns about the hub (dashed); J = 1 is 0.3 deg for an integral flange.',
    shapes: [
      `<g transform="rotate(5 92 98)"><polygon points="${RING}" fill="none" stroke="${RED}" stroke-width="1.6" stroke-dasharray="5 3"/></g>`,
      `<path d="M 236 98 A 144 144 0 0 1 234.7 110.6" fill="none" stroke="${RED}" stroke-width="2" marker-end="url(#fa2-arrow-${id})"/>`,
      tag(242, 100, 'θ'),
    ],
  }),
  feaBolt: (id) => ({
    caption: 'Bolt force from the joint FEA: at bolt-up, then with pressure P, Fa and Me.',
    shapes: [
      arrow(id, 204, 66, 204, 44), arrow(id, 204, 138, 204, 147),
      ...[48, 66, 84, 102].map((y) => arrow(id, 19, y, 29, y)),
      tag(214, 54, 'F'), tag(19, 42, 'P'),
    ],
  }),
  ncMoment: (id) => ({
    caption: 'A moment on the pipe pulls the bolts on one side; NC-3658.3 caps it from the bolt area, the bolt circle and the flange yield.',
    shapes: [
      `<path d="M 30 16 A 26 26 0 0 1 62 16" fill="none" stroke="${RED}" stroke-width="2.2" marker-end="url(#fa2-arrow-${id})"/>`,
      arrow(id, 204, 66, 204, 44),
      tag(66, 14, 'M'), tag(214, 54, 'bolts'),
    ],
  }),
  kellogg: (id) => ({
    caption: 'Kellogg adds the moment and force as an extra pressure all round, then compares P + Peq with the flange rating.',
    shapes: [
      ...[48, 66, 84, 102].map((y) => arrow(id, 19, y, 29, y)),
      `<path d="M 30 16 A 26 26 0 0 1 62 16" fill="none" stroke="${RED}" stroke-width="2.2" marker-end="url(#fa2-arrow-${id})"/>`,
      tag(66, 14, 'M, F'), tag(19, 42, 'P + Peq'),
    ],
  }),
  gasket: (id) => ({
    caption: 'Gasket stress across the face (arrows); the face can open at the inside edge (red).',
    shapes: [
      ...[[60, 6], [76, 9], [92, 13], [108, 17]].map(([x, h]) => arrow(id, x, 124 + h + 8, x, 125)),
      `<line x1="44" y1="117" x2="54" y2="117" stroke="${RED}" stroke-width="3"/>`,
      tag(118, 144, 'gasket'),
    ],
  }),
});

/** A mechanism's figure caption. */
export function mechanismCaption(id) {
  const overlay = OVERLAYS[id];
  if (!overlay) throw new Error(`No figure for mechanism ${id}.`);
  return `${overlay(id).caption} Schematic, not to scale.`;
}

/** A mechanism's schematic figure as an SVG string. */
export function mechanismFigure(id) {
  const overlay = OVERLAYS[id];
  if (!overlay) throw new Error(`No figure for mechanism ${id}.`);
  const parts = [...base(id), ...overlay(id).shapes];
  return `<svg viewBox="0 0 260 150" width="260" height="150" role="img" aria-label="${id} mechanism" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
}

/**
 * One entry per check row id (SH, SR, ST, SA, boltStress, J) and per joint
 * FEA check (feaBolt, gasket).
 */
export const FLANGE_MECHANISMS = Object.freeze([
  Object.freeze({
    id: 'SH',
    title: 'Longitudinal hub stress SH',
    checks: 'Bending stress along the hub, the tapered neck between the pipe and the ring. The flange moment bends the hub as the ring turns.',
    failure: 'The hub yields in bending, most often at the hub-to-ring corner or near the weld; the flange takes a permanent rotation and the joint can leak.',
    equation: 'SH = f · M / (L · g1² · B)   allowed 1.5 Sf',
    clause: 'ASME VIII-1 Appendix 2, 2-7 (stress) and 2-8 (allowed); factors f, L in their VIII-2 4.16 equation form.',
    ratio: 'SH / 1.5 Sf. Below 1 passes; 1 means the hub is at its allowed bending stress.',
  }),
  Object.freeze({
    id: 'SR',
    title: 'Radial ring stress SR',
    checks: 'Radial bending stress in the ring at its inner edge, where the hub joins it.',
    failure: 'The ring yields radially at the hub corner, so the face rotates for good and the gasket loses load.',
    equation: 'SR = (1.33 · t · e + 1) · M / (L · t² · B)   allowed Sf',
    clause: 'ASME VIII-1 Appendix 2, 2-7 and 2-8.',
    ratio: 'SR / Sf. Below 1 passes.',
  }),
  Object.freeze({
    id: 'ST',
    title: 'Tangential ring stress ST',
    checks: 'Hoop bending stress around the ring, largest at the bore: the ring is a circle, so as it turns one face stretches and the other is squeezed.',
    failure: 'The ring yields as it rolls; the face rotates and the gasket unloads at its inner edge.',
    equation: 'ST = Y · M / (t² · B) − Z · SR   allowed Sf',
    clause: 'ASME VIII-1 Appendix 2, 2-7 and 2-8.',
    ratio: 'ST / Sf. Below 1 passes.',
  }),
  Object.freeze({
    id: 'SA',
    title: 'Combined SA',
    checks: 'The average of the hub stress and the larger ring stress, a limit on the hub and ring yielding together at their corner.',
    failure: 'Hub and ring yield at the same time and the flange takes a permanent set.',
    equation: 'SA = (SH + max(SR, ST)) / 2   allowed Sf',
    clause: 'ASME VIII-1 Appendix 2, 2-8.',
    ratio: 'SA / Sf. Below 1 passes.',
  }),
  Object.freeze({
    id: 'boltStress',
    title: 'Bolt stress',
    checks: 'Average stress in the bolts from the Appendix 2 bolt load, on the bolt root area Ab (all bolts).',
    failure: 'The bolts yield or neck, the preload is lost and the joint leaks.',
    equation: 'Operating Wo / Ab ≤ Sb;  gasket seating Wg / Ab ≤ Sa',
    clause: 'ASME VIII-1 Appendix 2, 2-5 (bolt loads Wo, Wg and bolt area Am).',
    ratio: 'Bolt stress / allowable. Below 1 passes.',
  }),
  Object.freeze({
    id: 'J',
    title: 'Rigidity index J',
    checks: 'How far the ring turns under the flange moment. It is a stiffness check, not a stress check.',
    failure: 'Leakage: a ring that turns too much unloads the gasket even when every stress passes.',
    equation: 'J = 52.14 · V · M / (L · E · g0² · KR · h0)   allowed 1  (rotation = J × 0.3 deg)',
    clause: 'ASME VIII-1 Appendix 2, 2-14. For a thick hub (g1/t above 1/3) the hand J can read low, so the FEA ring twist runs beside it and the larger governs.',
    ratio: 'J itself. 1 means the ring turns 0.3 deg, the limit for an integral flange.',
  }),
  Object.freeze({
    id: 'feaBolt',
    title: 'Bolt stress from the joint FEA',
    checks: 'The bolt stress the joint FEA finds: at bolt-up (the preload, the Appendix 2 design bolt load W) and after pressure, Fa and Me are added.',
    failure: 'As for the hand bolt check: bolts yield and the preload is lost. In operation the bolt force moves as the pressure pulls the flanges apart and the gasket unloads.',
    equation: 'FEA bolt force / (n · root area)   allowed Sa at bolt-up, the same Sb the hand operating check uses',
    clause: 'Allowables as Appendix 2, 2-5; the bolt force comes from the joint model, not from a code equation.',
    ratio: 'FEA bolt stress / allowable. Below 1 passes. Shown beside the hand checks; it does not change them.',
  }),
  Object.freeze({
    id: 'ncMoment',
    title: 'NC-3658.3 flange moment limit',
    checks: 'The bending or torsional moment the piping puts on a B16.5 flanged joint, whichever is greater, against a limit set by the bolt area, the bolt circle and the flange yield. The design pressure must also be within the B16.5 rating.',
    failure: 'Leakage: the moment lifts the bolts and the gasket on the tension side. The limit comes from Rodabaugh and Moore\'s study of B16.5 joints (ORNL, 1976), which sized it so the bolts keep the gasket closed.',
    equation: 'Mfs ≤ 3125 · (Sy / 36,000) · C · Ab (sustained), Mfd ≤ 6250 · (Sy / 36,000) · C · Ab (occasional), in-lb, psi, in, in²; Sy / 36,000 not above 1. In SI: 21.55 MPa · min(Sy / 248.2 MPa, 1) · C · Ab',
    clause: 'ASME III Division 1 NC-3658.3 (a)(1) pressure within the B16.5 rating and (a)(2) the moment limits, for B16.5 flanges with bolting allowable of at least 20 ksi at 100 F; as written in the CAESAR II User\'s Guide.',
    ratio: 'Moment / allowed moment. Below 1 passes.',
  }),
  Object.freeze({
    id: 'kellogg',
    title: 'Kellogg equivalent pressure',
    checks: 'The external moment and axial force turned into an extra pressure on the gasket circle, added to the design pressure and compared with the B16.5 rating at temperature.',
    failure: 'Leakage: the tension side of the moment unloads the gasket as an extra pressure would.',
    equation: 'Peq = 16 M / (π G³) + 4 |F| / (π G²);  P + Peq ≤ rating × factor',
    clause: 'M. W. Kellogg Co., Design of Piping Systems; as the CAESAR II User\'s Guide applies it (equivalent pressure method). Not an ASME VIII check; a conservative screen.',
    ratio: '(P + Peq) / (rating × factor). Below 1 passes.',
  }),
  Object.freeze({
    id: 'gasket',
    title: 'Gasket stress and face opening (joint FEA)',
    checks: 'The gasket stress across the face, lowest and highest, and the share of the face that opens.',
    failure: 'Leakage: the gasket needs some stress to seal, and an open face lets the pressure in behind it.',
    equation: 'Gasket stress from the gasket loading and unloading curve; a point opens when its stress reaches 0.',
    clause: 'Not an Appendix 2 check: shown for judgement. The gasket curve is the placeholder or the sourced EN 13555 test, as picked; the limits list above the results says which.',
    ratio: 'No ratio. An open share of 0 means the face stays closed all across.',
  }),
]);

/** What the bolted joint FEA models, does not model, and checks. */
export const FLANGE_FEA_SCOPE = Object.freeze({
  covers: 'Yes, the whole flange, all the way round. The model is axisymmetric: one cross-section turned through 360 degrees, so every point round the flange is in it. Two identical flanges on one gasket mirror about the gasket mid-plane, so one flange is solved and the mid-plane is held.',
  models: Object.freeze([
    'Geometry: the pipe stub, the hub, the ring with its raised face, from the B16.5 row and any edits, meshed with eight-node elements (the count is in the notes below).',
    'Bolts: one bar with the stiffness of all n bolts (root area), pulling on the ring back face over the bolt-hole band. The holes are smeared: that band is made softer by the share of the bolt circle the holes take.',
    'Gasket: one nonlinear spring per face point, with a loading curve, an unloading curve and face opening; pressure gets in where the face opens.',
    'Loads: bolt-up raises the bolt force to the preload W; the bolt length then locks, and operating raises the pressure P on the bore and face, the end-cap pull, and Fa + 4|Me|/G at the pipe end.',
  ]),
  checks: Object.freeze([
    'Bolt stress at bolt-up and operating against Sa and Sb (the table below).',
    'Gasket stress across the face and the open share (for judgement).',
    'Ring twist, given as a joint J beside the hand J; it does not change the hand pass or fail.',
    'Highest von Mises stress in the flange, element average, for judgement.',
  ]),
  notModelled: Object.freeze([
    'Individual bolts and holes, and bolt bending: the bolts are one smeared ring.',
    'A moment that varies round the flange: Me is applied as the tension-side force all round, which is conservative for the gasket and overstates the bolt force change.',
    'Yielding: the flange stays elastic, so stresses above yield are not redistributed.',
    'Temperature: both steps use the ambient modulus and no thermal load.',
    'Your own gasket\'s curve: the FEA uses a placeholder curve, or a published EN 13555 test of one supplier\'s spiral wound gasket at 23 C when you pick Sourced.',
  ]),
});
