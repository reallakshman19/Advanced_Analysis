/**
 * SVG plots of a bolted joint FEA run (runFlangeJointForPanel result) for the
 * flange panel: the mesh, von Mises stress on the deformed shape, gasket
 * stress across the face, and bolt load through the load steps. Built with
 * the host document's createElementNS; no library, no network.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Q8 node order around the element outline: corner, midside, corner, ... */
const Q8_OUTLINE = Object.freeze([0, 4, 1, 5, 2, 6, 3, 7]);
/** Blue to red colour scale stops (perceptually ordered, readable in light and dark pages). */
const SCALE = Object.freeze([[48, 18, 59], [65, 105, 225], [34, 167, 178], [122, 209, 81], [250, 198, 45], [237, 110, 37], [165, 22, 22]]);

export const FLANGE_JOINT_PLOT_IDS = Object.freeze(['mesh', 'stress', 'gasket', 'bolt']);

export function stressColour(fraction) {
  const f = Math.min(1, Math.max(0, Number.isFinite(fraction) ? fraction : 0)) * (SCALE.length - 1);
  const k = Math.min(SCALE.length - 2, Math.floor(f));
  const t = f - k;
  const [a, b] = [SCALE[k], SCALE[k + 1]];
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')})`;
}

function svgFactory(doc) {
  return (tag, attrs = {}, children = []) => {
    const node = doc.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (key === 'text') node.textContent = String(value);
      else node.setAttribute(key, String(value));
    }
    if (children.length) node.append(...children);
    return node;
  };
}

const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '');
const niceStep = (span, count = 5) => {
  const raw = span / count;
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? raw;
};

/** Axes frame mapping data (x, y) into a plot box; returns { g, X, Y }. */
function frame(svg, { x0, y0, w, h, xMin, xMax, yMin, yMax, xLabel, yLabel, equal = false }) {
  let [xa, xb, ya, yb] = [xMin, xMax, yMin, yMax];
  if (equal) {
    const scale = Math.min(w / (xb - xa), h / (yb - ya));
    const cx = (xa + xb) / 2; const cy = (ya + yb) / 2;
    xa = cx - w / scale / 2; xb = cx + w / scale / 2; ya = cy - h / scale / 2; yb = cy + h / scale / 2;
  }
  const X = (x) => x0 + ((x - xa) / (xb - xa)) * w;
  const Y = (y) => y0 + h - ((y - ya) / (yb - ya)) * h;
  const g = svg('g', { 'data-role': 'axes' });
  g.append(svg('rect', { x: x0, y: y0, width: w, height: h, fill: 'none', stroke: 'currentColor', 'stroke-opacity': 0.4 }));
  const tick = (value, horizontal) => {
    if (horizontal) {
      g.append(svg('line', { x1: X(value), y1: y0 + h, x2: X(value), y2: y0 + h + 4, stroke: 'currentColor', 'stroke-opacity': 0.6 }));
      g.append(svg('text', { x: X(value), y: y0 + h + 16, 'text-anchor': 'middle', 'font-size': 11, fill: 'currentColor', text: fmt(value, Math.abs(value) < 10 && value % 1 ? 1 : 0) }));
    } else {
      g.append(svg('line', { x1: x0 - 4, y1: Y(value), x2: x0, y2: Y(value), stroke: 'currentColor', 'stroke-opacity': 0.6 }));
      g.append(svg('text', { x: x0 - 7, y: Y(value) + 4, 'text-anchor': 'end', 'font-size': 11, fill: 'currentColor', text: fmt(value, Math.abs(value) < 10 && value % 1 ? 1 : 0) }));
    }
  };
  const sx = niceStep(xb - xa); for (let v = Math.ceil(xa / sx) * sx; v <= xb + 1e-9; v += sx) tick(v, true);
  const sy = niceStep(yb - ya); for (let v = Math.ceil(ya / sy) * sy; v <= yb + 1e-9; v += sy) tick(v, false);
  g.append(svg('text', { x: x0 + w / 2, y: y0 + h + 32, 'text-anchor': 'middle', 'font-size': 12, fill: 'currentColor', text: xLabel }));
  g.append(svg('text', { x: x0 - 40, y: y0 + h / 2, 'text-anchor': 'middle', 'font-size': 12, fill: 'currentColor', transform: `rotate(-90 ${x0 - 40} ${y0 + h / 2})`, text: yLabel }));
  return { g, X, Y };
}

function outline(nodeIds, coord) {
  return Q8_OUTLINE.map((k) => coord(nodeIds[k]));
}

function bounds(points) {
  const xs = points.map((p) => p[0]); const ys = points.map((p) => p[1]);
  return { xMin: Math.min(...xs), xMax: Math.max(...xs), yMin: Math.min(...ys), yMax: Math.max(...ys) };
}

function plotRoot(svg, id, title, width, height) {
  return svg('svg', { xmlns: SVG_NS, viewBox: `0 0 ${width} ${height}`, width, height, role: 'img', 'aria-label': title, 'data-plot': id, style: 'max-width:100%;height:auto;color:inherit' }, [
    svg('title', { text: title }),
    svg('text', { x: width / 2, y: 16, 'text-anchor': 'middle', 'font-size': 13, 'font-weight': 600, fill: 'currentColor', text: title }),
  ]);
}

/** The mesh with the gasket contact nodes and bolt load nodes marked. */
export function meshPlot(doc, result) {
  const svg = svgFactory(doc);
  const nodes = new Map(result.mesh.nodes.map(([id, r, z]) => [id, [r, z]]));
  const b = bounds([...nodes.values()]);
  const root = plotRoot(svg, 'mesh', `Mesh: ${result.mesh.elements.length} Q8 elements, ${result.mesh.nodes.length} nodes (half joint, axisymmetric)`, 420, 520);
  const pad = 6;
  const { g, X, Y } = frame(svg, { x0: 60, y0: 30, w: 340, h: 440, xMin: b.xMin - pad, xMax: b.xMax + pad, yMin: b.yMin - pad, yMax: b.yMax + pad, xLabel: 'Radius r (mm)', yLabel: 'Axial z (mm)', equal: true });
  root.append(g);
  const mesh = svg('g', { 'data-role': 'mesh-elements' });
  for (const [elementId, nodeIds, materialId] of result.mesh.elements) {
    const pts = outline(nodeIds, (id) => nodes.get(id)).map(([r, z]) => `${X(r).toFixed(2)},${Y(z).toFixed(2)}`).join(' ');
    mesh.append(svg('polygon', { points: pts, 'data-element': elementId, fill: materialId === 'STEEL_HOLE_BAND' ? 'rgb(240,214,160)' : 'rgb(214,224,240)', stroke: 'rgb(70,85,120)', 'stroke-width': 0.5 }));
  }
  root.append(mesh);
  const marks = svg('g', { 'data-role': 'mesh-marks' });
  for (const id of result.mesh.gasketNodeIds) { const [r, z] = nodes.get(id); marks.append(svg('circle', { cx: X(r), cy: Y(z), r: 2.6, fill: 'rgb(200,40,40)', 'data-gasket-node': id })); }
  for (const id of result.mesh.boltNodeIds) { const [r, z] = nodes.get(id); marks.append(svg('rect', { x: X(r) - 2.5, y: Y(z) - 2.5, width: 5, height: 5, fill: 'rgb(30,90,200)', 'data-bolt-node': id })); }
  root.append(marks);
  root.append(svg('text', { x: 230, y: 60, 'font-size': 11, fill: 'rgb(200,40,40)', text: '● gasket contact nodes' }));
  root.append(svg('text', { x: 230, y: 76, 'font-size': 11, fill: 'rgb(30,90,200)', text: '■ bolt load nodes' }));
  root.append(svg('text', { x: 230, y: 92, 'font-size': 11, fill: 'rgb(170,130,60)', text: '▮ bolt-hole band' }));
  return root;
}

/**
 * Von Mises stress on the deformed shape for bolt-up and operating, one
 * colour scale. Deformation is relative to the mean gasket face movement
 * and magnified so the largest relative movement is about 6% of the model height.
 */
export function stressPlot(doc, result) {
  const svg = svgFactory(doc);
  const nodes = new Map(result.mesh.nodes.map(([id, r, z]) => [id, [r, z]]));
  const b = bounds([...nodes.values()]);
  const height = b.yMax - b.yMin;
  const steps = [['BOLT_UP', 'Bolt-up'], ['OPERATING', 'Operating']];
  const disp = Object.fromEntries(steps.map(([key]) => {
    const u = new Map(result[key].field.displacements.map(([id, ur, uz]) => [id, [ur, uz]]));
    const face = result.mesh.gasketNodeIds.reduce((a, id) => a + u.get(id)[1], 0) / result.mesh.gasketNodeIds.length;
    return [key, { u, face }];
  }));
  const maxRel = Math.max(...steps.flatMap(([key]) => [...disp[key].u.values()].map(([ur, uz]) => Math.hypot(ur, uz - disp[key].face))));
  const magnify = maxRel > 0 ? Math.max(1, Math.round((0.06 * height) / maxRel)) : 1;
  const vmMax = Math.max(...steps.flatMap(([key]) => result[key].field.elementVonMises.map(([, vm]) => vm)));
  const root = plotRoot(svg, 'stress', `Von Mises stress on the deformed shape, deformation x${magnify}`, 760, 560);
  steps.forEach(([key, label], index) => {
    const { u, face } = disp[key];
    const moved = (id) => { const [r, z] = nodes.get(id); const [ur, uz] = u.get(id); return [r + magnify * ur, z + magnify * (uz - face)]; };
    const pts = [...nodes.keys()].map(moved);
    const bb = bounds([...pts, ...nodes.values()]);
    const pad = 6;
    const x0 = 70 + index * 330;
    const { g, X, Y } = frame(svg, { x0, y0: 50, w: 260, h: 440, xMin: bb.xMin - pad, xMax: bb.xMax + pad, yMin: bb.yMin - pad, yMax: bb.yMax + pad, xLabel: 'Radius r (mm)', yLabel: index === 0 ? 'Axial z (mm)' : '', equal: true });
    root.append(g);
    const s = result[key];
    root.append(svg('text', { x: x0 + 130, y: 36, 'text-anchor': 'middle', 'font-size': 11, fill: 'currentColor', text: `${label}: bolt ${(s.boltForce / 1000).toFixed(0)} kN, twist ${s.ringTwistDeg.toFixed(3)} deg, max ${s.maxVonMises.toFixed(0)} MPa` }));
    const vm = new Map(s.field.elementVonMises);
    const group = svg('g', { 'data-role': 'stress-elements', 'data-step': key });
    for (const [, nodeIds] of result.mesh.elements) {
      const ghost = outline(nodeIds, (id) => nodes.get(id)).map(([r, z]) => `${X(r).toFixed(2)},${Y(z).toFixed(2)}`).join(' ');
      group.append(svg('polygon', { points: ghost, fill: 'none', stroke: 'currentColor', 'stroke-opacity': 0.15, 'stroke-width': 0.4 }));
    }
    for (const [elementId, nodeIds] of result.mesh.elements) {
      const pts2 = outline(nodeIds, moved).map(([r, z]) => `${X(r).toFixed(2)},${Y(z).toFixed(2)}`).join(' ');
      const value = vm.get(elementId);
      group.append(svg('polygon', { points: pts2, fill: stressColour(value / vmMax), stroke: 'rgb(30,30,30)', 'stroke-opacity': 0.35, 'stroke-width': 0.3, 'data-element': elementId, 'data-von-mises': value.toFixed(3) }));
    }
    root.append(group);
  });
  // Colour bar.
  const bar = svg('g', { 'data-role': 'colour-bar' });
  const bx = 715; const by = 60; const bh = 400;
  for (let k = 0; k < 40; k += 1) bar.append(svg('rect', { x: bx, y: by + bh - ((k + 1) * bh) / 40, width: 14, height: bh / 40 + 0.5, fill: stressColour((k + 0.5) / 40) }));
  bar.append(svg('rect', { x: bx, y: by, width: 14, height: bh, fill: 'none', stroke: 'currentColor', 'stroke-opacity': 0.5 }));
  for (const f of [0, 0.25, 0.5, 0.75, 1]) bar.append(svg('text', { x: bx - 4, y: by + bh - f * bh + 4, 'text-anchor': 'end', 'font-size': 10, fill: 'currentColor', text: (f * vmMax).toFixed(0) }));
  bar.append(svg('text', { x: bx + 7, y: by + bh + 18, 'text-anchor': 'middle', 'font-size': 10, fill: 'currentColor', text: 'MPa' }));
  root.append(bar);
  root.setAttribute('data-magnify', String(magnify));
  return root;
}

/** Gasket stress across the sealing face for bolt-up and operating. */
export function gasketPlot(doc, result) {
  const svg = svgFactory(doc);
  const series = [['BOLT_UP', 'Bolt-up', 'rgb(31,119,180)'], ['OPERATING', result.equivalentAxialForce ? 'Operating with Fa + 4Me/G' : 'Operating', 'rgb(214,98,24)']];
  const all = series.flatMap(([key]) => result[key].gasket.map((g) => [g.r, g.stress]));
  const b = bounds(all);
  const root = plotRoot(svg, 'gasket', 'Gasket stress across the face (inner edge left)', 560, 330);
  const { g, X, Y } = frame(svg, { x0: 70, y0: 34, w: 460, h: 230, xMin: b.xMin, xMax: b.xMax, yMin: 0, yMax: b.yMax * 1.1, xLabel: 'Radius across the sealing element (mm)', yLabel: 'Gasket stress (MPa)' });
  root.append(g);
  series.forEach(([key, label, colour], index) => {
    const pts = result[key].gasket.map((p) => `${X(p.r).toFixed(2)},${Y(p.stress).toFixed(2)}`).join(' ');
    root.append(svg('polyline', { points: pts, fill: 'none', stroke: colour, 'stroke-width': 2, 'data-series': key, 'data-points': result[key].gasket.length }));
    for (const p of result[key].gasket) root.append(svg('circle', { cx: X(p.r), cy: Y(p.stress), r: 2.5, fill: colour }));
    root.append(svg('text', { x: 84, y: 52 + index * 15, 'font-size': 11, fill: colour, text: `${label}: reaction ${(result[key].gasketReaction / 1000).toFixed(0)} kN, min ${result[key].minGasketStress.toFixed(1)} MPa` }));
  });
  return root;
}

/** Total bolt load at each increment of bolt-up and operating. */
export function boltPlot(doc, result) {
  const svg = svgFactory(doc);
  const inc = result.increments;
  const maxF = Math.max(...inc.map((i) => i.boltForce)) / 1000;
  const root = plotRoot(svg, 'bolt', 'Bolt load through bolt-up and operating', 560, 330);
  const { g, X, Y } = frame(svg, { x0: 70, y0: 34, w: 460, h: 230, xMin: 0, xMax: inc.length - 1, yMin: 0, yMax: maxF * 1.15, xLabel: 'Load increment', yLabel: 'Total bolt load (kN)' });
  root.append(g);
  const split = inc.findIndex((i) => i.step === 'OPERATING') - 1;
  if (split > 0) {
    root.append(svg('line', { x1: X(split), y1: 34, x2: X(split), y2: 264, stroke: 'currentColor', 'stroke-opacity': 0.35, 'stroke-dasharray': '4 3' }));
    root.append(svg('text', { x: X(split / 2), y: 50, 'text-anchor': 'middle', 'font-size': 11, fill: 'currentColor', text: 'bolt-up (force controlled)' }));
    root.append(svg('text', { x: X((split + inc.length - 1) / 2), y: 50, 'text-anchor': 'middle', 'font-size': 11, fill: 'currentColor', text: 'operating (bolt locked)' }));
  }
  root.append(svg('polyline', { points: inc.map((p, k) => `${X(k).toFixed(2)},${Y(p.boltForce / 1000).toFixed(2)}`).join(' '), fill: 'none', stroke: 'rgb(31,119,180)', 'stroke-width': 2, 'data-series': 'bolt', 'data-points': inc.length }));
  for (const [k, p] of inc.entries()) root.append(svg('circle', { cx: X(k), cy: Y(p.boltForce / 1000), r: 3, fill: 'rgb(31,119,180)' }));
  const last = inc.at(-1).boltForce / 1000;
  root.append(svg('text', { x: X(inc.length - 1) - 4, y: Y(last) + 18, 'text-anchor': 'end', 'font-size': 11, fill: 'currentColor', text: `${last.toFixed(0)} kN at operating` }));
  return root;
}
