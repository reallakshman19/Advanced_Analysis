/**
 * Adapter from pinned PipeComponentData rows to an axisymmetric (r, z) weld
 * neck flange profile, plus the clearly labelled placeholder inputs and the
 * Appendix 2 style load estimate used to load the model.
 *
 * Units: mm, N, MPa. Coordinates: z = 0 is the raised-face contact plane,
 * the flange body occupies z > 0 and the attached pipe runs towards +z.
 *
 * Nothing here is a code value. Every number that ASME VIII-1 Appendix 2
 * would take from the controlled code book (gasket m and y, bolt and flange
 * allowables, bolt root areas, design pressure) is a PLACEHOLDER and is
 * reported as one. The Appendix 2 equations are implemented as read by the
 * author and must be confirmed against the owner's controlled edition before
 * any result is used for design.
 */
import pinned from './pipecomponentdata-pinned-rows.json' with { type: 'json' };

export const FLANGE_PROFILE_SCHEMA = 'flange-axisymmetric-profile/v1';

/** B16.5 includes the 2 mm raised face in tf and Y for Class 150 and 300 only. */
const RF_INCLUDED_CLASSES = new Set(['150', '300']);

export function pinnedReferenceIds() {
  return pinned.references.map((row) => row.referenceId);
}

export function pinnedSource() {
  return { repository: pinned.sourceRepository, commit: pinned.sourceCommit, files: [...pinned.sourceFiles] };
}

/**
 * Builds the profile for one pinned reference flange. Throws when a value the
 * profile needs is missing or the geometry ordering the mesh relies on fails.
 */
export function flangeProfileFromPinnedRows(referenceId) {
  const ref = pinned.references.find((row) => row.referenceId === referenceId);
  if (!ref) throw new Error(`Unknown pinned reference ${referenceId}.`);
  const f = ref.flange;
  const raw = ref.flangeRawCsv.columns;
  const g = ref.gasket.dimensions;
  if (f.subtype !== 'WN' || f.facing !== 'RF') throw new Error(`${referenceId}: only weld neck raised face is supported.`);
  if (!RF_INCLUDED_CLASSES.has(f.classRating)) {
    throw new Error(`${referenceId}: Class ${f.classRating} raised-face convention (RF not in tf) is not handled yet.`);
  }
  const boreKey = Object.keys(raw).find((key) => /long neck id/.test(key));
  const holeKey = Object.keys(raw).find((key) => /hole size for calc/.test(key));
  const bore = number(raw[boreKey], `${referenceId} raw bore`);
  const holeDia = number(raw[holeKey], `${referenceId} raw hole size for calc`);
  const filletKey = Object.keys(raw).find((key) => /hub rad/.test(key));
  const filletRaw = Number(raw[filletKey]);

  const profile = {
    schema: FLANGE_PROFILE_SCHEMA,
    referenceId,
    sourceIds: { flange: f.id, gasket: ref.gasket.id },
    source: { ...pinnedSource(), flangeRawCsv: { source: ref.flangeRawCsv.source, line: ref.flangeRawCsv.line } },
    nps: f.nps,
    classRating: f.classRating,
    // Geometry (mm). Diameters as in B16.5 / B16.20, converted to radii by the mesh.
    flangeOd: number(f.flangeOdMm, 'flangeOdMm'),
    flangeThickness: number(f.flangeThicknessMm, 'flangeThicknessMm'),
    raisedFaceDia: number(f.rfDiaMm, 'rfDiaMm'),
    raisedFaceHeight: number(f.rfHeightMm, 'rfHeightMm'),
    hubDiaAtRing: number(f.hubXMm, 'hubXMm'),
    hubDiaAtWeld: number(f.weldDiaMm, 'weldDiaMm'),
    lengthThroughHub: number(f.wnLengthMm, 'wnLengthMm'),
    bore,
    boltCircleDia: number(f.pcdMm, 'pcdMm'),
    boltCount: number(f.boltCount, 'boltCount'),
    boltSize: f.boltSizeUnc,
    boltHoleDia: holeDia,
    hubFilletRadius: Number.isFinite(filletRaw) ? filletRaw : null,
    gasket: {
      type: 'SPIRAL_WOUND',
      sealingElementId: number(g.landingIdMm, 'gasket landingIdMm'),
      sealingElementOd: number(g.landingOdMm, 'gasket landingOdMm'),
      innerRingId: g.innerDiaMm ?? null,
      outerRingOd: g.outerDiaMm ?? null,
      thickness: g.thicknessMm ?? null,
    },
    conventions: [
      'B16.5 Class 150/300: the 2 mm raised face is included in tf and Y, so the ring proper is tf - RF height thick.',
      'Pipe outside diameter = hub diameter at weld (A); pipe bore = flange bore B from the raw CSV.',
      'Hub taper is straight from X at the ring back face to A at the weld end; the hub-to-ring fillet is not modelled.',
      'Only the spiral wound sealing element (landing ID to OD) carries gasket load; inner and outer rings carry none.',
    ],
  };
  checkOrdering(profile);
  return Object.freeze(profile);
}

function checkOrdering(p) {
  const r = radii(p);
  const order = [
    ['bore', r.bore], ['hub at ring', r.hubAtRing], ['raised face', r.raisedFace],
    ['bolt hole inner edge', r.holeInner], ['bolt hole outer edge', r.holeOuter], ['flange OD', r.outer],
  ];
  for (let i = 1; i < order.length; i += 1) {
    if (!(order[i][1] > order[i - 1][1])) throw new Error(`${p.referenceId}: ${order[i][0]} radius must exceed ${order[i - 1][0]} radius.`);
  }
  if (!(r.hubAtWeld > r.bore && r.hubAtWeld <= r.hubAtRing)) throw new Error(`${p.referenceId}: hub must taper outwards towards the ring.`);
  if (!(r.gasketInner > r.bore && r.gasketOuter > r.gasketInner && r.gasketOuter <= r.raisedFace)) {
    throw new Error(`${p.referenceId}: gasket sealing element must sit on the raised face, outside the bore.`);
  }
  if (!(p.lengthThroughHub > p.flangeThickness && p.flangeThickness > p.raisedFaceHeight)) {
    throw new Error(`${p.referenceId}: expected Y > tf > raised-face height.`);
  }
}

/** Radii and axial levels used by the mesh (mm). */
export function radii(p) {
  return {
    bore: p.bore / 2,
    hubAtRing: p.hubDiaAtRing / 2,
    hubAtWeld: p.hubDiaAtWeld / 2,
    raisedFace: p.raisedFaceDia / 2,
    holeInner: (p.boltCircleDia - p.boltHoleDia) / 2,
    boltCircle: p.boltCircleDia / 2,
    holeOuter: (p.boltCircleDia + p.boltHoleDia) / 2,
    outer: p.flangeOd / 2,
    gasketInner: p.gasket.sealingElementId / 2,
    gasketOuter: p.gasket.sealingElementOd / 2,
  };
}

/**
 * PLACEHOLDER inputs. None of these is a code value. The owner supplies the
 * real values from the controlled ASME copy (VIII-1 Appendix 2 Table 2-5.1,
 * Section II-D, the bolt thread table) and the design basis.
 */
export const PLACEHOLDER_STATUS = 'PLACEHOLDER_NOT_A_CODE_VALUE';

export const PLACEHOLDER_INPUTS = Object.freeze({
  material: Object.freeze({
    status: PLACEHOLDER_STATUS,
    note: 'Round elastic constants for carbon steel at ambient temperature; temperature effects not modelled.',
    elasticModulus: 200000,
    poissonRatio: 0.3,
  }),
  gasket: Object.freeze({
    status: PLACEHOLDER_STATUS,
    note: 'Spiral wound gasket factors, to be taken from Table 2-5.1 of the controlled copy.',
    m: 3.0,
    y: 69,
  }),
  boltAllowable: Object.freeze({
    status: PLACEHOLDER_STATUS,
    note: 'Bolt allowable at ambient (Sa) and design (Sb) temperature, to be taken from Section II-D.',
    Sa: 172,
    Sb: 172,
  }),
  flangeAllowable: Object.freeze({
    status: PLACEHOLDER_STATUS,
    note: 'Flange allowable (Sfa, Sfo) for the later Appendix 2 check; not used in milestone 2 numerics.',
    Sfa: 138,
    Sfo: 138,
  }),
  boltRootArea: Object.freeze({
    status: PLACEHOLDER_STATUS,
    note: 'Root area per bolt, to be taken from the thread table the owner uses.',
    '0+5/8': 130.3,
    '1+1/8': 469.7,
  }),
  designPressure: Object.freeze({
    status: PLACEHOLDER_STATUS,
    note: 'Internal design pressure; to be set from the design basis or the B16.5 rating.',
    'WN-RF-NPS4-CL150': 1.96,
    'WN-RF-NPS12-CL300': 5.11,
  }),
});

export const APPENDIX_2_EQUATION_STATUS = 'IMPLEMENTED_AS_READ_NOT_VERIFIED_AGAINST_CONTROLLED_EDITION';

/**
 * Appendix 2 style gasket and bolt loads, used only to size the loads applied
 * to the FEA model. Facing sketch 1a (both faces flat on a raised face),
 * spiral wound gasket, effective width per the SI form b = 2.5 sqrt(b0) when
 * b0 > 6 mm.
 */
export function appendix2LoadEstimate(profile, inputs = PLACEHOLDER_INPUTS) {
  const pressure = inputs.designPressure[profile.referenceId];
  const { m, y } = inputs.gasket;
  const { Sa, Sb } = inputs.boltAllowable;
  const rootArea = inputs.boltRootArea[profile.boltSize];
  if (![pressure, m, y, Sa, Sb, rootArea].every(Number.isFinite)) {
    throw new Error(`${profile.referenceId}: missing placeholder input for the load estimate.`);
  }
  const N = (profile.gasket.sealingElementOd - profile.gasket.sealingElementId) / 2;
  const b0 = N / 2;
  const b = b0 <= 6 ? b0 : 2.5 * Math.sqrt(b0);
  const G = b0 <= 6 ? (profile.gasket.sealingElementOd + profile.gasket.sealingElementId) / 2 : profile.gasket.sealingElementOd - 2 * b;
  const H = (Math.PI / 4) * G * G * pressure;
  const Hp = 2 * b * Math.PI * G * m * pressure;
  const Wm1 = H + Hp;
  const Wm2 = Math.PI * b * G * y;
  const Am = Math.max(Wm1 / Sb, Wm2 / Sa);
  const Ab = profile.boltCount * rootArea;
  const Wseat = ((Am + Ab) * Sa) / 2;
  return {
    status: APPENDIX_2_EQUATION_STATUS,
    inputsStatus: PLACEHOLDER_STATUS,
    pressure,
    N, b0, b, G,
    H, Hp, Wm1, Wm2,
    HD: (Math.PI / 4) * profile.bore * profile.bore * pressure,
    Am, Ab,
    boltAreaAdequate: Ab >= Am,
    boltLoadSeating: Wseat,
    boltLoadOperating: Wm1,
  };
}

function number(value, label) {
  const out = typeof value === 'string' ? Number(value) : value;
  if (typeof out !== 'number' || !Number.isFinite(out)) throw new Error(`Missing numeric value for ${label}.`);
  return out;
}
