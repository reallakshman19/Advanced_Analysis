/**
 * Flange input sketch: a to-scale half-section of the weld neck flange, its
 * gasket and a stub of pipe, with every dimension the owner can change drawn
 * on it. Built on the shared sketch kit (../sketch-kit/, copied from the WRC
 * module), so a double-click, Enter or F2 on a dimension opens a number box,
 * Tab moves to the next one, and each value kept is one undo step.
 *
 * Pure apart from commit(): the scene is a function of the profile the panel
 * model built, and the only way an edit reaches the flange is the onCommit
 * callback the panel gives (the same path as the form boxes). Nothing here
 * changes a solver, a default, or a result.
 *
 * Drawing: the pipe axis is the dash-dot line on the left, radius runs to the
 * right, the raised-face contact plane is at the bottom with the gasket under
 * it, and the hub and pipe run upwards. Diameters are dimensioned from the
 * axis (half of each diameter is drawn, its full value is written). Lengths
 * are in mm.
 *
 * Colour cues (the page's CSS colours each tone; hovering a value says what
 * its colour means): blue, a value you entered; grey, the B16.5 row value (or
 * the source or database bore); red, the entry the current input error is
 * about. The flange section is hatched, as a cut section is drawn.
 */

import { EDITABLE_FLANGE_DIMENSIONS } from '../../core/flange-axisymmetric/index.js';

export const FLANGE_SKETCH_ADAPTER_ID = 'flange-weld-neck-section';
export const FLANGE_SKETCH_VIEW = 'section';

/** Every field the sketch can edit: the bore and the editable dimensions. */
export const FLANGE_SKETCH_FIELDS = Object.freeze({
  bore: Object.freeze({ name: 'Bore B', symbol: 'B', kind: 'length', min: 0, optional: true }),
  ...Object.fromEntries(Object.entries(EDITABLE_FLANGE_DIMENSIONS).map(([key, def]) => [key, Object.freeze({
    name: def.name, symbol: def.symbol, kind: def.kind, min: def.kind === 'count' ? 2 : 0, optional: true,
  })])),
});

/** The value of one field in the profile the panel built (mm; bolt count a whole number). */
export function profileFieldValue(profile, field) {
  switch (field) {
    case 'gasketSealingId': return profile.gasket.sealingElementId;
    case 'gasketSealingOd': return profile.gasket.sealingElementOd;
    default: return profile[field];
  }
}

const DRAW_WIDTH = 680;
const AXIS_X = 34;
const ROW = 20; // px between stacked dimension rows
const COLUMN = 30; // px between stacked vertical dimension columns
const MAX_BODY_HEIGHT = 330;

/** The source's bolt size ('0+5/8', '1+1/4', '2') as inches are written: 5/8, 1-1/4, 2. */
export function boltSizeText(size) {
  const match = String(size).match(/^(\d+)(?:\+(\d+\/\d+))?$/);
  if (!match) return String(size);
  if (!match[2]) return match[1];
  return match[1] === '0' ? match[2] : `${match[1]}-${match[2]}`;
}

const fmt = (value) => {
  if (!Number.isFinite(value)) return '';
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
};

/** What each tone means, shown on hover and in the page's legend. */
export const FLANGE_SKETCH_TONES = Object.freeze({
  entered: 'Entered by you; it replaces the B16.5 row value.',
  row: 'B16.5 row value.',
  bore: 'Bore from the source column, or the database Schedule STD bore.',
  missing: 'Missing or not usable: see the message at the inputs.',
});

/**
 * 45 degree hatch lines (pixel coordinates) inside a closed polygon, spaced
 * `gap` pixels apart across the lines.
 */
export function hatchSegments(points, gap = 7) {
  const segments = [];
  const sums = points.map(([x, y]) => x + y);
  const lo = Math.min(...sums);
  const hi = Math.max(...sums);
  const step = gap * Math.SQRT2;
  for (let c = lo + step / 2; c < hi; c += step) {
    const xs = [];
    for (let i = 0; i < points.length; i += 1) {
      const [x1, y1] = points[i];
      const [x2, y2] = points[(i + 1) % points.length];
      const a = x1 + y1 - c;
      const b = x2 + y2 - c;
      if ((a < 0 && b >= 0) || (a >= 0 && b < 0)) {
        const t = a / (a - b);
        xs.push(x1 + t * (x2 - x1));
      }
    }
    xs.sort((m, n) => m - n);
    for (let i = 0; i + 1 < xs.length; i += 2) segments.push([xs[i], c - xs[i], xs[i + 1], c - xs[i + 1]]);
  }
  return segments;
}

/**
 * The scene for one profile. model: { profile, editedKeys?, boreEdited?, invalidField? }.
 * invalidField is the form field of the current input error (bore,
 * dimension:<key>, or dimensions for an edit the flange cannot be built
 * with); it draws that value red. Returns null when there is no profile yet.
 */
export function flangeSketchScene(model) {
  const p = model?.profile;
  if (!p) return null;
  const edited = new Set(model.editedKeys ?? []);
  if (model.boreEdited) edited.add('bore');

  const rOuter = p.flangeOd / 2;
  const pipeStub = Math.max(0.25 * (p.hubEndLevel - p.ringBackLevel), 0.12 * p.hubEndLevel);
  const zTop = p.hubEndLevel + pipeStub;
  const verticalColumns = 3;
  const right = 24 + verticalColumns * COLUMN;
  const sx = (DRAW_WIDTH - AXIS_X - right) / rOuter;
  const sy = MAX_BODY_HEIGHT / zTop;
  const s = Math.min(sx, sy);

  const rowsAbove = 2; // hub diameters at weld and at ring
  const rowsBelow = 6; // bore, gasket ID and OD, raised face, bolt circle, flange OD
  const gasketPx = Math.max(3, (p.gasket.thickness ?? 4.5) * s);
  const top = 26 + rowsAbove * ROW;
  const faceY = top + zTop * s; // y of z = 0
  const height = faceY + gasketPx + 14 + rowsBelow * ROW + 22;

  const X = (r) => AXIS_X + r * s;
  const Y = (z) => faceY - z * s;
  const label = (field, value) => `${FLANGE_SKETCH_FIELDS[field].symbol} ${fmt(value)}${edited.has(field) ? '*' : ''}`;
  const name = (field) => FLANGE_SKETCH_FIELDS[field].name;
  const invalid = model.invalidField ?? null;
  const toneOf = (field) => {
    if (invalid === field || invalid === `dimension:${field}` || (invalid === 'dimensions' && edited.has(field) && field !== 'bore')) return 'missing';
    if (edited.has(field)) return 'entered';
    return field === 'bore' ? 'bore' : 'row';
  };
  const cue = (field) => ({ tone: toneOf(field), hint: `${name(field)}: ${FLANGE_SKETCH_TONES[toneOf(field)]}` });

  const r = {
    bore: p.bore / 2, hubRing: p.hubDiaAtRing / 2, hubWeld: p.hubDiaAtWeld / 2, rf: p.raisedFaceDia / 2,
    circle: p.boltCircleDia / 2, holeIn: (p.boltCircleDia - p.boltHoleDia) / 2, holeOut: (p.boltCircleDia + p.boltHoleDia) / 2,
    outer: rOuter, gIn: p.gasket.sealingElementId / 2, gOut: p.gasket.sealingElementOd / 2,
  };
  const z = { rf: p.raisedFaceHeight, back: p.ringBackLevel, hub: p.hubEndLevel, top: zTop };

  const corners = [
    [r.bore, 0], [r.rf, 0], [r.rf, z.rf], [r.outer, z.rf], [r.outer, z.back], [r.hubRing, z.back], [r.hubWeld, z.hub], [r.bore, z.hub],
  ].map(([rr, zz]) => [X(rr), Y(zz)]);
  const outline = corners.map(([x, y], i) => `${i ? 'L' : 'M'} ${round(x)} ${round(y)}`).join(' ');
  const hatch = hatchSegments(corners).map(([x1, y1, x2, y2]) => `M ${round(x1)} ${round(y1)} L ${round(x2)} ${round(y2)}`).join(' ');

  const items = [
    { id: 'axis', kind: 'line', layer: 'base', x1: X(0), y1: Y(z.top) - 10, x2: X(0), y2: faceY + gasketPx + 10, style: { stroke: 'hidden', dash: '10 3 2 3' } },
    { id: 'pipe', kind: 'rect', layer: 'base', x: X(r.bore), y: Y(z.top), w: (r.hubWeld - r.bore) * s, h: (z.top - z.hub) * s, style: { fill: 'none', stroke: 'hidden', dash: '4 3' } },
    { id: 'body', kind: 'path', layer: 'base', d: `${outline} Z`, style: { fill: 'fill', stroke: 'none' } },
    ...(hatch ? [{ id: 'hatch', kind: 'path', layer: 'base', d: hatch, style: { fill: 'none', stroke: 'hidden', width: 0.6 } }] : []),
    { id: 'body-edge', kind: 'path', layer: 'base', d: `${outline} Z`, style: { fill: 'none', stroke: 'line', width: 1.5 } },
    { id: 'hole', kind: 'rect', layer: 'base', x: X(r.holeIn), y: Y(z.back), w: p.boltHoleDia * s, h: (z.back - z.rf) * s, style: { fill: 'badge', stroke: 'hidden', dash: '3 2' } },
    { id: 'bolt-axis', kind: 'line', layer: 'base', x1: X(r.circle), y1: Y(z.back) - 8, x2: X(r.circle), y2: Y(z.rf) + 8, style: { stroke: 'hidden', dash: '6 2 2 2' } },
    { id: 'gasket', kind: 'rect', layer: 'base', x: X(r.gIn), y: faceY, w: (r.gOut - r.gIn) * s, h: gasketPx, style: { fill: 'pad', stroke: 'line', width: 0.8 } },
    { id: 'label-pipe', kind: 'text', layer: 'others', x: X((r.bore + r.hubWeld) / 2), y: Y((z.top + z.hub) / 2) + 4, size: 10, text: 'pipe', style: { fill: 'hidden' } },
    { id: 'label-hub', kind: 'text', layer: 'others', x: X(r.hubWeld) + 8, y: Y((z.hub + z.back) / 2) + 4, size: 10, anchor: 'start', text: 'hub', style: { fill: 'hidden' } },
    { id: 'label-ring', kind: 'text', layer: 'others', x: X((r.hubRing + r.holeIn) / 2), y: Y((z.back + z.rf) / 2) + 4, size: 10, text: 'ring', style: { fill: 'text' } },
  ];

  // Diameters above the drawing: hub at the weld end and at the ring.
  const above = (row) => top - 8 - row * ROW;
  items.push(
    { id: 'dim-hubDiaAtWeld', kind: 'dimension', layer: 'dims', field: 'hubDiaAtWeld', label: name('hubDiaAtWeld'), ...cue('hubDiaAtWeld'),
      x1: X(0), y1: above(1), x2: X(r.hubWeld), y2: above(1), from: Y(z.hub), text: label('hubDiaAtWeld', p.hubDiaAtWeld) },
    { id: 'dim-hubDiaAtRing', kind: 'dimension', layer: 'dims', field: 'hubDiaAtRing', label: name('hubDiaAtRing'), ...cue('hubDiaAtRing'),
      x1: X(0), y1: above(0), x2: X(r.hubRing), y2: above(0), from: Y(z.back), text: label('hubDiaAtRing', p.hubDiaAtRing) },
  );

  // Bolt hole width just above the ring, and the bolt count beside it.
  const holeDimY = Y(z.back) - 12;
  items.push(
    { id: 'dim-boltHoleDia', kind: 'dimension', layer: 'dims', field: 'boltHoleDia', label: name('boltHoleDia'), ...cue('boltHoleDia'),
      x1: X(r.holeIn), y1: holeDimY, x2: X(r.holeOut), y2: holeDimY, from: Y(z.back), text: label('boltHoleDia', p.boltHoleDia) },
    { id: 'txt-boltCount', kind: 'text', layer: 'dims', field: 'boltCount', label: name('boltCount'), ...cue('boltCount'),
      x: X(r.circle), y: holeDimY - 16, text: `${p.boltCount} bolts ${boltSizeText(p.boltSize)} in${edited.has('boltCount') ? '*' : ''}`, style: { fill: 'dim' } },
  );

  // Diameters below the gasket, from the axis, smallest first.
  const below = (row) => faceY + gasketPx + 14 + row * ROW;
  const belowDims = [
    ['bore', r.bore, p.bore, 0],
    ['gasketSealingId', r.gIn, p.gasket.sealingElementId, 0],
    ['gasketSealingOd', r.gOut, p.gasket.sealingElementOd, 0],
    ['raisedFaceDia', r.rf, p.raisedFaceDia, 0],
    ['boltCircleDia', r.circle, p.boltCircleDia, z.rf],
    ['flangeOd', r.outer, p.flangeOd, z.rf],
  ];
  belowDims.forEach(([field, radius, value, fromZ], row) => {
    const from = field.startsWith('gasket') ? faceY + gasketPx : Y(fromZ);
    items.push({
      id: `dim-${field}`, kind: 'dimension', layer: 'dims', field, label: name(field), ...cue(field),
      x1: X(0), y1: below(row), x2: X(radius), y2: below(row), from: faceY + gasketPx, fromEnd: from, text: label(field, value),
    });
  });

  // Vertical dimensions to the right of the flange: raised face height, tf, Y.
  const col = (i) => X(r.outer) + 18 + i * COLUMN;
  const tfBase = p.raisedFaceIncludedInTf ? 0 : z.rf;
  items.push(
    { id: 'dim-raisedFaceHeight', kind: 'dimension', layer: 'dims', field: 'raisedFaceHeight', label: name('raisedFaceHeight'), ...cue('raisedFaceHeight'),
      x1: col(0), y1: Y(z.rf), x2: col(0), y2: Y(0), fromX: X(r.rf), text: label('raisedFaceHeight', p.raisedFaceHeight) },
    { id: 'dim-flangeThickness', kind: 'dimension', layer: 'dims', field: 'flangeThickness', label: name('flangeThickness'), ...cue('flangeThickness'),
      x1: col(1), y1: Y(z.back), x2: col(1), y2: Y(tfBase), fromX: X(r.outer), text: label('flangeThickness', p.flangeThickness) },
    { id: 'dim-lengthThroughHub', kind: 'dimension', layer: 'dims', field: 'lengthThroughHub', label: name('lengthThroughHub'), ...cue('lengthThroughHub'),
      x1: col(2), y1: Y(z.hub), x2: col(2), y2: Y(tfBase), fromX: X(r.hubWeld), text: label('lengthThroughHub', p.lengthThroughHub) },
  );

  const editedNote = edited.size ? ' * changed from the B16.5 row.' : '';
  items.push({
    id: 'note', kind: 'text', layer: 'others', x: DRAW_WIDTH - 6, y: 14, anchor: 'end', size: 11,
    text: `${p.referenceId}, half-section, mm, to scale.${editedNote}`, style: { fill: 'text' },
  });

  return {
    view: FLANGE_SKETCH_VIEW,
    width: DRAW_WIDTH,
    height: round(height),
    title: `Weld neck flange half-section (${p.referenceId})`,
    label: `Half-section of the ${p.referenceId} weld neck flange with its gasket, drawn to scale; each dimension can be edited.`,
    items,
  };
}

const round = (v) => Math.round(v * 100) / 100;

/**
 * The adapter for the shared sketch kit. onCommit(field, text) is the panel's
 * one writer; it returns true when the value changed the form.
 */
export function createFlangeSketchAdapter({ onCommit } = {}) {
  if (typeof onCommit !== 'function') throw new TypeError('The flange sketch adapter needs onCommit(field, text).');
  return Object.freeze({
    id: FLANGE_SKETCH_ADAPTER_ID,
    views: Object.freeze([FLANGE_SKETCH_VIEW]),
    readOnly: false,
    fields: FLANGE_SKETCH_FIELDS,
    scene: (model, view) => (view === FLANGE_SKETCH_VIEW ? flangeSketchScene(model) : null),
    value: (model, field) => {
      const v = model?.profile ? profileFieldValue(model.profile, field) : undefined;
      return Number.isFinite(v) ? String(v) : '';
    },
    commit: (field, text) => {
      if (!Object.hasOwn(FLANGE_SKETCH_FIELDS, field)) return false;
      return Boolean(onCommit(field, String(text).trim()));
    },
    selected: (model) => model,
    snapshot: (model) => JSON.stringify(model?.form ?? null),
  });
}
