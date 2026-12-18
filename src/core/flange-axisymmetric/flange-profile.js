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
import databaseFill from './flange-database-fill.json' with { type: 'json' };

export const FLANGE_PROFILE_SCHEMA = 'flange-axisymmetric-profile/v1';

/**
 * B16.5 includes the 2 mm raised face in tf and Y for Class 150 and 300.
 * For Class 400 and above the 7 mm raised face is not included, so the ring
 * back face sits at RF height + tf and the hub weld end at RF height + Y.
 */
const RF_INCLUDED_CLASSES = new Set(['150', '300']);
const RF_ADDED_CLASSES = new Set(['400', '600', '900', '1500', '2500']);

/** Normalized row field and the raw CSV column that must hold the same value. */
const RAW_CROSS_CHECK = Object.freeze([
  ['flangeOdMm', /^2:/], ['flangeThicknessMm', /^3:/], ['hubXMm', /^4:/], ['weldDiaMm', /^5:/], ['wnLengthMm', /^8:/],
  ['rfDiaMm', /^10:/], ['rfHeightMm', /^11:/], ['pcdMm', /^18:/], ['boltCount', /^19:/], ['boltSizeUnc', /^20:/],
]);

/** Bore sources, recorded on the profile. */
export const BORE_SOURCES = Object.freeze({
  SOURCE_LONG_NECK_ID: 'SOURCE_LONG_NECK_ID_COLUMN',
  OWNER_INPUT: 'OWNER_INPUT',
  PIPE_SCHEDULE_TEST_BORE: 'PIPE_SCHEDULE_TEST_BORE',
  /** Filled by the database: Schedule STD bore from the owner's PV Elite data. */
  DATABASE_FILL_PVELITE: 'PVELITE_ANSI_FLANGE_DIMENSIONS',
  /** Filled by the database: Schedule STD pipe ID from PipeComponentData (no PV Elite row). */
  DATABASE_FILL_PIPECOMPONENTDATA: 'PIPECOMPONENTDATA_PIPE_STD',
});

const FILLED_BORE_SOURCES = new Set([BORE_SOURCES.DATABASE_FILL_PVELITE, BORE_SOURCES.DATABASE_FILL_PIPECOMPONENTDATA]);

/**
 * The database fill record for one pinned flange (flange-database-fill.json):
 * the source bore's status, the filled bore with its source, file and line
 * where the source bore is not usable, and the PV Elite dimension check.
 */
export function flangeDatabaseFill(referenceId) {
  const row = databaseFill.rows.find((r) => r.referenceId === referenceId);
  if (!row) throw new Error(`No database fill record for ${referenceId}.`);
  return row;
}

/** Bolt root area (mm^2) per bolt size from the owner's PV Elite bolt table, TEMA or UNC series. */
export function databaseBoltRootAreaMm2(boltSize, threadSeries = 'TEMA') {
  const entry = databaseFill.boltRootAreaMm2[boltSize];
  return entry && Number.isFinite(entry[threadSeries]) ? entry[threadSeries] : null;
}

/** Where the fill came from: files with SHA-256, source order, and what was left unfilled. */
export function flangeDatabaseFillSource() {
  return {
    status: databaseFill.status, sourceOrder: [...databaseFill.sourceOrder],
    sources: databaseFill.sources.map((s) => ({ ...s })), notFilled: databaseFill.notFilled.map((n) => ({ ...n })),
    spiralWoundGasketFactors: databaseFill.spiralWoundGasketFactors.map((g) => ({ ...g })),
  };
}

/**
 * Dimensions the owner may change from the pinned row: mm, except the bolt
 * count. Keys are the profile's own field names (the two gasket keys set
 * profile.gasket.sealingElementId / sealingElementOd). The bolt size, and so
 * the bolt diameter and root area, stays the row's.
 */
export const EDITABLE_FLANGE_DIMENSIONS = Object.freeze({
  flangeOd: Object.freeze({ name: 'Flange outside diameter A', symbol: 'A', kind: 'length' }),
  boltCircleDia: Object.freeze({ name: 'Bolt circle diameter C', symbol: 'C', kind: 'length' }),
  flangeThickness: Object.freeze({ name: 'Flange thickness tf (B16.5)', symbol: 'tf', kind: 'length' }),
  lengthThroughHub: Object.freeze({ name: 'Length through hub Y (B16.5)', symbol: 'Y', kind: 'length' }),
  hubDiaAtRing: Object.freeze({ name: 'Hub diameter at the ring X', symbol: 'X', kind: 'length' }),
  hubDiaAtWeld: Object.freeze({ name: 'Hub diameter at the weld end', symbol: 'Aw', kind: 'length' }),
  raisedFaceDia: Object.freeze({ name: 'Raised face diameter R', symbol: 'R', kind: 'length' }),
  raisedFaceHeight: Object.freeze({ name: 'Raised face height', symbol: 'RFh', kind: 'length' }),
  boltHoleDia: Object.freeze({ name: 'Bolt hole diameter', symbol: 'dh', kind: 'length' }),
  boltCount: Object.freeze({ name: 'Number of bolts', symbol: 'n', kind: 'count' }),
  gasketSealingId: Object.freeze({ name: 'Gasket sealing element inside diameter', symbol: 'Gi', kind: 'length' }),
  gasketSealingOd: Object.freeze({ name: 'Gasket sealing element outside diameter', symbol: 'Go', kind: 'length' }),
});

/** Where the profile's geometry came from. */
export const GEOMETRY_SOURCES = Object.freeze({
  PINNED_STANDARD: 'PINNED_STANDARD',
  EDITED_FROM_PINNED_STANDARD: 'EDITED_FROM_PINNED_STANDARD',
});

/** The pinned row's value of every editable dimension (mm; bolt count a whole number). */
export function pinnedFlangeDimensions(referenceId) {
  const ref = pinned.rows.find((row) => row.referenceId === referenceId);
  if (!ref) throw new Error(`Unknown pinned flange ${referenceId}.`);
  return rowDimensions(ref);
}

function rowDimensions(ref) {
  const f = ref.flange;
  const raw = ref.flangeRawCsv.columns;
  const g = ref.gasket.dimensions;
  const holeKey = Object.keys(raw).find((key) => /hole size for calc/.test(key));
  return {
    flangeOd: number(f.flangeOdMm, 'flangeOdMm'),
    boltCircleDia: number(f.pcdMm, 'pcdMm'),
    flangeThickness: number(f.flangeThicknessMm, 'flangeThicknessMm'),
    lengthThroughHub: number(f.wnLengthMm, 'wnLengthMm'),
    hubDiaAtRing: number(f.hubXMm, 'hubXMm'),
    hubDiaAtWeld: number(f.weldDiaMm, 'weldDiaMm'),
    raisedFaceDia: number(f.rfDiaMm, 'rfDiaMm'),
    raisedFaceHeight: number(f.rfHeightMm, 'rfHeightMm'),
    boltHoleDia: number(raw[holeKey], `${ref.referenceId} raw hole size for calc`),
    boltCount: number(f.boltCount, 'boltCount'),
    gasketSealingId: number(g.landingIdMm, 'gasket landingIdMm'),
    gasketSealingOd: number(g.landingOdMm, 'gasket landingOdMm'),
  };
}

/**
 * The row's dimensions with the owner's changes applied. Throws on an unknown
 * key, a value that is not a positive number, or a bolt count that is not a
 * whole number of 2 or more. Returns { dimensions, edited } where edited
 * lists { key, pinned, value } for each value that differs from the row.
 */
function applyDimensionEdits(referenceId, rowDims, edits) {
  if (edits === undefined || edits === null) return { dimensions: { ...rowDims }, edited: [] };
  if (typeof edits !== 'object' || Array.isArray(edits)) throw new Error(`${referenceId}: dimensions must be an object.`);
  const unknown = Object.keys(edits).filter((key) => !Object.hasOwn(EDITABLE_FLANGE_DIMENSIONS, key));
  if (unknown.length) throw new Error(`${referenceId}: unknown flange dimensions: ${unknown.sort().join(', ')}.`);
  const dimensions = { ...rowDims };
  const edited = [];
  for (const key of Object.keys(EDITABLE_FLANGE_DIMENSIONS)) {
    if (edits[key] === undefined) continue;
    const def = EDITABLE_FLANGE_DIMENSIONS[key];
    const value = number(edits[key], `${referenceId} ${def.name}`);
    if (!(value > 0)) throw new Error(`${referenceId}: ${def.name} must be more than 0.`);
    if (def.kind === 'count' && !(Number.isInteger(value) && value >= 2)) throw new Error(`${referenceId}: ${def.name} must be a whole number of 2 or more.`);
    dimensions[key] = value;
    if (value !== rowDims[key]) edited.push(Object.freeze({ key, pinned: rowDims[key], value }));
  }
  return { dimensions, edited };
}

/** The two flanges analysed in full (convergence, CalculiX cross-check). */
export function pinnedReferenceIds() {
  return [...pinned.referenceIds];
}

/** Every pinned standard B16.5 weld neck RF flange with a spiral wound gasket. */
export function pinnedStandardIds() {
  return pinned.rows.map((row) => row.referenceId);
}

/** Pinned Schedule STD and 160 pipe rows (test bores for the robustness sweep only). */
export function pinnedPipeRows() {
  return pinned.pipes.map((row) => ({ ...row }));
}

/** Class and size pairs left out of the pinned set, with the reason. */
export function pinnedExclusions() {
  return pinned.excluded.map((row) => ({ ...row }));
}

export function pinnedSource() {
  return { repository: pinned.sourceRepository, commit: pinned.sourceCommit, files: [...pinned.sourceFiles] };
}

/**
 * Builds the profile for one pinned flange. Throws when a value the profile
 * needs is missing, the normalized row and the raw CSV disagree, or the
 * geometry ordering the mesh relies on fails.
 *
 * options.bore: the bore (mm) to use instead of the source's long neck ID
 * column. B16.5 leaves the weld neck bore to the purchaser (it matches the
 * pipe schedule), and the source has no bore at all for Class 1500 and 2500.
 * options.boreBasis: how that bore was chosen, recorded on the profile
 * (default OWNER_INPUT; the sweep uses PIPE_SCHEDULE_TEST_BORE).
 * With no options.bore, the source column is used where it fits the flange;
 * where it is missing or does not fit (equals the hub diameter at the weld,
 * or leaves under 1 mm of pipe wall), the Schedule STD bore filled by
 * flange-database-fill.json is used and recorded on the profile (boreSource,
 * boreFill with file and line). options.fillBore false turns the fill off,
 * so such a row throws as before (the sweep uses this for its SOURCE case).
 * options.dimensions: the owner's changes to the row's geometry, keyed as
 * EDITABLE_FLANGE_DIMENSIONS. With none (or none that differ from the row)
 * the profile is exactly the pinned flange. With any, the profile records
 * geometrySource EDITED_FROM_PINNED_STANDARD and lists each change in
 * editedDimensions; it is then no longer a B16.5 flange. The same ordering
 * checks apply either way.
 */
export function flangeProfileFromPinnedRows(referenceId, { bore: boreInput, boreBasis = BORE_SOURCES.OWNER_INPUT, dimensions: dimensionEdits, fillBore = true } = {}) {
  const ref = pinned.rows.find((row) => row.referenceId === referenceId);
  if (!ref) throw new Error(`Unknown pinned flange ${referenceId}.`);
  const f = ref.flange;
  const raw = ref.flangeRawCsv.columns;
  const g = ref.gasket.dimensions;
  if (f.subtype !== 'WN' || f.facing !== 'RF') throw new Error(`${referenceId}: only weld neck raised face is supported.`);
  const rfIncluded = RF_INCLUDED_CLASSES.has(f.classRating);
  if (!rfIncluded && !RF_ADDED_CLASSES.has(f.classRating)) throw new Error(`${referenceId}: Class ${f.classRating} is not a B16.5 class.`);
  for (const [field, column] of RAW_CROSS_CHECK) {
    const key = Object.keys(raw).find((k) => column.test(k));
    if (String(raw[key]).trim() !== String(f[field])) {
      throw new Error(`${referenceId}: normalized ${field} ${f[field]} differs from raw CSV ${key} ${raw[key]}.`);
    }
  }
  const boreKey = Object.keys(raw).find((key) => /long neck id/.test(key));
  let bore;
  let boreSource;
  let boreFill = null;
  if (boreInput !== undefined) {
    if (!Object.values(BORE_SOURCES).includes(boreBasis) || boreBasis === BORE_SOURCES.SOURCE_LONG_NECK_ID || FILLED_BORE_SOURCES.has(boreBasis)) {
      throw new Error(`${referenceId}: unknown bore basis ${boreBasis}.`);
    }
    bore = number(boreInput, `${referenceId} bore input`);
    boreSource = boreBasis;
  } else {
    const fill = flangeDatabaseFill(referenceId);
    if (fillBore && fill.filledBore) {
      // The source bore column is missing or does not fit this flange (see fill.sourceBore.status).
      bore = number(fill.filledBore.boreMm, `${referenceId} filled bore`);
      boreSource = fill.filledBore.source;
      boreFill = fill.filledBore;
    } else {
      if (!Number.isFinite(Number(raw[boreKey]))) {
        throw new Error(`${referenceId}: the source has no bore for this flange; supply one with { bore }.`);
      }
      bore = number(raw[boreKey], `${referenceId} raw bore`);
      boreSource = BORE_SOURCES.SOURCE_LONG_NECK_ID;
    }
  }
  const filletKey = Object.keys(raw).find((key) => /hub rad/.test(key));
  const { dimensions: d, edited } = applyDimensionEdits(referenceId, rowDimensions(ref), dimensionEdits);
  const holeDia = d.boltHoleDia;
  const rfHeight = d.raisedFaceHeight;
  const tf = d.flangeThickness;
  const Y = d.lengthThroughHub;

  const profile = {
    schema: FLANGE_PROFILE_SCHEMA,
    referenceId,
    sourceIds: { flange: f.id, gasket: ref.gasket.id },
    source: { ...pinnedSource(), flangeRawCsv: { source: ref.flangeRawCsv.source, line: ref.flangeRawCsv.line } },
    nps: f.nps,
    classRating: f.classRating,
    // Geometry (mm). Diameters as in B16.5 / B16.20, converted to radii by the mesh.
    flangeOd: d.flangeOd,
    flangeThickness: tf,
    raisedFaceDia: d.raisedFaceDia,
    raisedFaceHeight: rfHeight,
    raisedFaceIncludedInTf: rfIncluded,
    hubDiaAtRing: d.hubDiaAtRing,
    hubDiaAtWeld: d.hubDiaAtWeld,
    lengthThroughHub: Y,
    // Axial levels from the raised-face contact plane (z = 0).
    ringBackLevel: rfIncluded ? tf : rfHeight + tf,
    hubEndLevel: rfIncluded ? Y : rfHeight + Y,
    bore,
    boreSource,
    boreFill: boreFill ? Object.freeze({ ...boreFill }) : null,
    boltCircleDia: d.boltCircleDia,
    boltCount: d.boltCount,
    boltSize: f.boltSizeUnc,
    boltHoleDia: holeDia,
    geometrySource: edited.length ? GEOMETRY_SOURCES.EDITED_FROM_PINNED_STANDARD : GEOMETRY_SOURCES.PINNED_STANDARD,
    editedDimensions: Object.freeze(edited),
    // The source's hub radius column is not a usable hub-to-ring fillet radius
    // (Class 150 small values, Class 300/600 N/A, Class 400 values near the
    // pipe size, Class 900+ zero); kept as read, not used. See hubFilletRadiusFor.
    sourceHubRadColumn: filletKey === undefined ? null : raw[filletKey],
    gasket: {
      type: 'SPIRAL_WOUND',
      sealingElementId: d.gasketSealingId,
      sealingElementOd: d.gasketSealingOd,
      innerRingId: g.innerDiaMm ?? null,
      outerRingOd: g.outerDiaMm ?? null,
      thickness: g.thicknessMm ?? null,
    },
    conventions: [
      rfIncluded
        ? 'B16.5 Class 150/300: the 2 mm raised face is included in tf and Y, so the ring proper is tf - RF height thick.'
        : 'B16.5 Class 400 and above: the raised face is not included in tf and Y, so the ring proper is tf thick and sits on top of the raised face.',
      boreFill
        ? `Pipe outside diameter = hub diameter at weld (A); pipe bore = Schedule STD bore ${boreFill.boreMm} mm filled from ${boreFill.file} line ${boreFill.line} (${boreFill.sourceValue}), because the source bore column is ${flangeDatabaseFill(referenceId).sourceBore.status.toLowerCase().replaceAll('_', ' ')}. B16.5 leaves the weld neck bore to the purchaser; enter the bore for another schedule.`
        : boreSource !== BORE_SOURCES.SOURCE_LONG_NECK_ID
        ? `Pipe outside diameter = hub diameter at weld (A); pipe bore = the bore supplied with the input (${boreSource}).`
        : 'Pipe outside diameter = hub diameter at weld (A); pipe bore = the raw CSV long neck ID column (B16.5 leaves the weld neck bore to the purchaser).',
      'Hub taper is straight from X at the ring back face to A at the weld end; the hub-to-ring fillet radius comes from the inputs (hubFilletRadiusFor), not the source.',
      'Only the spiral wound sealing element (landing ID to OD) carries gasket load; inner and outer rings carry none.',
      ...(edited.length
        ? [`Geometry edited from the pinned row, so this is not a B16.5 flange: ${edited.map((e) => `${EDITABLE_FLANGE_DIMENSIONS[e.key].name} ${e.value} (row ${e.pinned})`).join('; ')}. The bolt size stays ${f.boltSizeUnc}.`]
        : []),
    ],
  };
  checkOrdering(profile);
  return Object.freeze(profile);
}

/** Below this pipe wall at the weld end the bore is taken to be wrong, not thin pipe. */
const MIN_PIPE_WALL_MM = 1;

function checkOrdering(p) {
  const r = radii(p);
  // The hub at the ring may be wider or narrower than the raised face; both
  // must clear the bolt holes.
  const chains = [
    [['bore', r.bore], ['hub at ring', r.hubAtRing], ['bolt hole inner edge', r.holeInner]],
    [['bore', r.bore], ['raised face', r.raisedFace], ['bolt hole inner edge', r.holeInner]],
    [['bolt hole inner edge', r.holeInner], ['bolt hole outer edge', r.holeOuter], ['flange OD', r.outer]],
  ];
  for (const order of chains) {
    for (let i = 1; i < order.length; i += 1) {
      if (!(order[i][1] > order[i - 1][1])) throw new Error(`${p.referenceId}: ${order[i][0]} radius must exceed ${order[i - 1][0]} radius.`);
    }
  }
  if (!(p.boltCount * p.boltHoleDia < Math.PI * p.boltCircleDia)) throw new Error(`${p.referenceId}: bolt holes overlap on the bolt circle.`);
  if (!(r.hubAtWeld > r.bore && r.hubAtWeld <= r.hubAtRing)) throw new Error(`${p.referenceId}: hub must taper outwards towards the ring.`);
  const pipeWall = r.hubAtWeld - r.bore;
  if (!(pipeWall >= MIN_PIPE_WALL_MM)) {
    throw new Error(`${p.referenceId}: bore ${p.bore} mm leaves a ${pipeWall.toFixed(2)} mm pipe wall at the weld end (minimum ${MIN_PIPE_WALL_MM} mm).`);
  }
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
  hubFillet: Object.freeze({
    status: PLACEHOLDER_STATUS,
    note: 'Hub-to-ring fillet radius as a fraction of the ring thickness (tf less the raised face where tf includes it), until the owner gives the radius per flange from the drawing or the purchase specification.',
    radiusOverRingThickness: 0.25,
  }),
  boltTorque: Object.freeze({
    status: PLACEHOLDER_STATUS,
    note: 'Applied torque per bolt (N m) by bolt size, nut factor K for the lubricant used, and the preload scatter either side of target; to be taken from the owner\'s bolting procedure.',
    torqueNm: Object.freeze({ '0+5/8': 130, '1+1/8': 750 }),
    nutFactor: 0.2,
    scatter: 0.3,
  }),
  designPressure: Object.freeze({
    status: PLACEHOLDER_STATUS,
    note: 'Internal design pressure; to be set from the design basis or the B16.5 rating.',
    'WN-RF-NPS4-CL150': 1.96,
    'WN-RF-NPS12-CL300': 5.11,
  }),
});

/** Hub-to-ring fillet radius (mm) from the placeholder rule, or the owner's value per flange. */
export function hubFilletRadiusFor(profile, inputs = PLACEHOLDER_INPUTS) {
  const perFlange = inputs.hubFillet.radiusMm?.[profile.referenceId];
  if (Number.isFinite(perFlange)) return perFlange;
  const ringThickness = profile.ringBackLevel - profile.raisedFaceHeight;
  return number(inputs.hubFillet.radiusOverRingThickness, 'hubFillet.radiusOverRingThickness') * ringThickness;
}

/** Nominal bolt diameter (mm) from the source's inch notation, e.g. '1+1/8' or '0+5/8'. */
export function boltNominalDiameterMm(boltSize) {
  const match = String(boltSize).match(/^(\d+)(?:\+(\d+)\/(\d+))?$/);
  if (!match) throw new Error(`Cannot read bolt size ${boltSize}.`);
  const inches = Number(match[1]) + (match[2] ? Number(match[2]) / Number(match[3]) : 0);
  return inches * 25.4;
}

/**
 * Bolt preload from applied torque, F = T / (K d) per bolt, with a low and a
 * high case at (1 -/+ scatter) of target. Every input is a placeholder.
 */
export function torquePreloadEstimate(profile, inputs = PLACEHOLDER_INPUTS) {
  const { torqueNm, nutFactor, scatter } = inputs.boltTorque;
  const torque = torqueNm[profile.boltSize];
  if (![torque, nutFactor, scatter].every(Number.isFinite)) {
    throw new Error(`${profile.referenceId}: missing placeholder torque input for bolt size ${profile.boltSize}.`);
  }
  if (!(scatter >= 0 && scatter < 1)) throw new Error(`${profile.referenceId}: preload scatter must be between 0 and 1.`);
  const nominalDiameter = boltNominalDiameterMm(profile.boltSize);
  const perBolt = (torque * 1000) / (nutFactor * nominalDiameter);
  const rootArea = inputs.boltRootArea[profile.boltSize];
  return {
    inputsStatus: PLACEHOLDER_STATUS,
    torqueNm: torque, nutFactor, scatter, nominalDiameter,
    perBoltTarget: perBolt,
    totalTarget: profile.boltCount * perBolt,
    totalLow: profile.boltCount * perBolt * (1 - scatter),
    totalHigh: profile.boltCount * perBolt * (1 + scatter),
    boltStressOnRootArea: Number.isFinite(rootArea)
      ? { target: perBolt / rootArea, low: (perBolt * (1 - scatter)) / rootArea, high: (perBolt * (1 + scatter)) / rootArea }
      : null,
  };
}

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
