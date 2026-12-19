/**
 * What each flange result rests on that is not a code value, test data or a
 * full model: placeholders, assumptions and model simplifications. The panel
 * numbers these, lists them above each results table and puts the number
 * next to every value that rests on one, so no limit sits only in a folded
 * note. Text only: no DOM here.
 */

export const CAVEAT_KINDS = Object.freeze({
  placeholder: Object.freeze({ label: 'Placeholder', meaning: 'A round value, not a code value or test data. The result is not for design.' }),
  assumed: Object.freeze({ label: 'Assumed', meaning: 'A sourced value or an engineering rule, chosen for you. Check it fits your joint.' }),
  simplified: Object.freeze({ label: 'Simplified', meaning: 'The model leaves something out. The text says which way it errs.' }),
});
const KIND_ORDER = Object.freeze(['placeholder', 'assumed', 'simplified']);

const listOf = (items, max = 4) => (items.length <= max ? items.join('; ') : `${items.slice(0, max).join('; ')} and ${items.length - max} more`);

/** Limits of the hand calculation for a panel model that built. */
export function handCaveats(model) {
  if (!model?.ok) return [];
  const out = [];
  const placeholders = model.provenance.filter((row) => row.source === 'PLACEHOLDER').map((row) => row.quantity);
  if (model.usesPlaceholders) {
    out.push({
      id: 'inputs', kind: 'placeholder', title: 'Placeholder inputs',
      why: `These checks use values that are not code values: ${listOf(placeholders)}.`,
      fix: 'Pick the workbook input set under Materials and input set, or enter the code values under Optional entries.',
    });
  } else if (model.usesWorkbookInputs) {
    out.push({
      id: 'inputs', kind: 'assumed', title: 'Workbook inputs',
      why: 'Allowables and gasket factors come from your workbook and entries; they are not checked against a controlled ASME copy.',
      fix: 'Check the values in Where each input came from against your controlled copy.',
    });
  } else if (model.usesTableInputs) {
    out.push({
      id: 'inputs', kind: 'assumed', title: 'Material table inputs',
      why: 'Allowables and moduli come from the flange material table: ASME II-D values taken from unofficial copies, not checked against the licensed ASME copy.',
      fix: 'Check the values in Where each input came from against your licensed copy.',
    });
  }
  return out;
}

/**
 * Limits of the joint FEA for a finished run (the run result from
 * flange-joint-run.js) and the panel model it came from.
 */
export function jointCaveats(result, model) {
  if (!result) return [];
  const out = [];
  const sourced = result.jointData === 'SOURCED';
  if (model?.ok && model.usesPlaceholders) {
    out.push({
      id: 'inputs', kind: 'placeholder', title: 'Placeholder inputs feed the FEA',
      why: 'The preload is the hand calculation bolt load W and the stiffness its modulus, both from placeholder inputs.',
      fix: 'Pick the workbook input set or enter the code values.',
    });
  }
  out.push(sourced
    ? {
      id: 'gasket', kind: 'assumed', title: 'Gasket curve from one supplier',
      why: 'Loading and unloading taken from a published EN 13555 test of one product (Flexitallic CGI spiral wound, graphite filled) at 23 C. Your gasket, and hot values, may differ.',
      fix: 'Give your supplier\'s EN 13555 data for the gasket you use.',
    }
    : {
      id: 'gasket', kind: 'placeholder', title: 'Placeholder gasket curve',
      why: 'Round numbers shaped like a spiral wound gasket curve, not test data. The published curve moves the bolt stress by about 3% or less on the flanges tried; the lowest gasket stress can move more.',
      fix: 'Pick Sourced under FEA gasket and bolt data, or give your supplier\'s EN 13555 data.',
    });
  const shortBy = result.raisedFaceIncludedInTf === false && Number.isFinite(result.bolt?.stackEffectiveLength)
    ? result.bolt.stackEffectiveLength - result.bolt.effectiveLength : 0;
  out.push(sourced
    ? {
      id: 'bolt', kind: 'assumed', title: 'Bolt length from the joint stack',
      why: `Effective length ${result.bolt.effectiveLength.toFixed(1)} mm: both flanges and the gasket, plus one heavy hex nut height (half at each end). Stiffness uses the root area, so the bolt is a little too soft.`,
      fix: 'Give the stud diameter and length if they differ from B16.5 and B18.2.2.',
    }
    : {
      id: 'bolt', kind: 'placeholder', title: 'Placeholder bolt length',
      why: `Effective length ${result.bolt.effectiveLength.toFixed(1)} mm from 2 tf + gasket + 1 x d, a round rule.${shortBy > 0.5 ? ` It leaves out both raised faces on this Class 400+ flange, so the bolt is ${shortBy.toFixed(1)} mm short and too stiff.` : ''}`,
      fix: 'Pick Sourced under FEA gasket and bolt data.',
    });
  out.push({
    id: 'ring', kind: 'simplified', title: 'Bolts as one ring',
    why: 'The bolt load is spread evenly round the bolt circle and the ring is softened for the holes. The model cannot show the gasket stress between bolts or the stress at a hole edge.',
    fix: 'Needs a 3D model of one bolt pitch (a 360/n degree sector with symmetry faces). This solver is axisymmetric only.',
  });
  out.push({
    id: 'thermal', kind: 'simplified', title: 'Operating at room temperature',
    why: 'Both steps use the ambient modulus and no temperature load, so thermal growth of the flanges and bolts is not in the operating result.',
    fix: 'Needs the design-temperature modulus and a thermal load step in the joint model.',
  });
  if (result.equivalentAxialForce && result.externalLoads && result.externalLoads.momentNm) {
    out.push({
      id: 'moment', kind: 'simplified', title: 'Me applied all round',
      why: 'An axisymmetric model cannot carry a bending moment, so it pulls Fa + 4|Me|/G evenly all round. This overstates the bolt load change and the gasket unloading (on the safe side) and shows no compression side.',
      fix: 'Needs the moment as a load that varies as cos(theta) round the flange: elements with a first Fourier harmonic, or a 3D model. Neither is in this solver.',
    });
  }
  return out;
}

/**
 * Which joint limits each value rests on. step: BOLT_UP or OPERATING.
 * quantity: boltForce, boltStress, gasket, twist, vonMises, handJ.
 * Bolt-up is force controlled, so its bolt load is the preload whatever the
 * gasket curve or bolt length; the bolt length acts only in operation.
 */
export function jointCaveatIds(quantity, step) {
  if (quantity === 'handJ') return ['inputs'];
  const boltOnly = quantity === 'boltForce' || quantity === 'boltStress';
  if (step === 'BOLT_UP') return boltOnly ? ['inputs'] : ['inputs', 'gasket', 'ring'];
  return boltOnly ? ['inputs', 'gasket', 'bolt', 'thermal', 'moment'] : ['inputs', 'gasket', 'bolt', 'ring', 'thermal', 'moment'];
}

/**
 * Limits of the external load checks (rigidity J with Moe, NC-3658.3,
 * Kellogg) for a panel model that built.
 */
export function externalCaveats(model) {
  if (!model?.ok || !model.external) return [];
  const out = [...handCaveats(model)];
  const x = model.external;
  const others = x.provenance.filter((row) => row.source === 'PLACEHOLDER' && !row.quantity.startsWith('Flange yield')).map((row) => row.quantity);
  if (others.length) {
    out.push({ id: 'externalInputs', kind: 'placeholder', title: 'Placeholder inputs', why: `Not code values: ${listOf(others)}.`, fix: 'Enter them under External load checks.' });
  }
  if (x.syPlaceholder) {
    out.push({
      id: 'sy', kind: 'placeholder', title: 'Placeholder flange yield Sy',
      why: 'NC-3658.3 uses 248.2 MPa (36 ksi, the room-temperature minimum yield of ASTM A105), so Sy / 36,000 sits at its cap of 1. A hot flange has a lower yield and a lower allowed moment.',
      fix: 'Enter Sy at the design temperature (ASME II-D Table Y-1) under External load checks.',
    });
  }
  if (x.ratingSource === 'RATING_TABLE') {
    out.push({
      id: 'rating', kind: 'assumed', title: 'B16.5 rating from the rating table',
      why: 'The rating comes from your reference notes: ASME B16.5 values copied from unofficial copies (B16.5-2025 mirror, Fike TB8106 for 2017), not checked against the licensed ASME copy. Between columns it is linear in deg F.',
      fix: 'Check the rating in Where these inputs came from against your licensed B16.5, or type the rating under External load checks.',
    });
  }
  out.push({
    id: 'equations', kind: 'assumed', title: 'Equations from the CAESAR II guide and your workbooks',
    why: 'NC-3658.3 and the Kellogg equivalent pressure are written as the CAESAR II User\'s Guide and your NC-3658.3 workbook give them, and checked against two published worked examples; they are not checked against a controlled copy of ASME III.',
    fix: 'Confirm NC-3658.3 (a)(1) and (a)(2) against your controlled ASME III copy.',
  });
  out.push({
    id: 'kellogg', kind: 'simplified', title: 'Kellogg is a screen',
    why: 'It turns the moment into the pressure that gives the same peak tension at the gasket and adds it all round, and it ignores the gasket, bolts and flange stiffness. It often fails joints that the Appendix 2 check with Moe, or UG-44(b), passes.',
    fix: 'Where Kellogg fails, use the Appendix 2 check with Fa and Me above and the joint FEA below.',
  });
  if (model.external.rows.find((r) => r.id === 'ncMoment')?.state !== 'NOT_APPLICABLE') {
    out.push({
      id: 'resultant', kind: 'assumed', title: 'Me is the resultant bending moment',
      why: 'NC-3658.3 takes the bending or the torsional moment, whichever is greater, so Me must be the resultant of the two bending moments and Mt the torsion; they are not added.',
      fix: 'Enter Me as the square root of the sum of the squares of the two bending moments.',
    });
  }
  return out;
}

/** Which external load limits each row rests on. */
export function externalCaveatIds(rowId) {
  switch (rowId) {
    case 'J': return ['inputs'];
    case 'ncMoment': return ['sy', 'equations', 'resultant'];
    case 'ncPressure': return ['rating', 'equations'];
    case 'kellogg': return ['rating', 'equations', 'kellogg'];
    default: return [];
  }
}

/** Number the limits in a fixed kind order (placeholders first). */
export function numberCaveats(caveats) {
  const sorted = [...caveats].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  return sorted.map((c, index) => Object.freeze({ ...c, number: index + 1 }));
}

/** One line for the verdict: what makes the results approximate, or null. */
export function approximateLine(hand, joint) {
  const parts = [];
  const handPlaceholder = hand.find((c) => c.kind === 'placeholder');
  if (handPlaceholder) parts.push('the hand check uses placeholder inputs');
  else if (hand.some((c) => c.title === 'Material table inputs')) parts.push('the hand check uses material table values not checked against the licensed ASME copy');
  else if (hand.length) parts.push('the hand check uses workbook inputs not checked against ASME');
  const jointPlaceholders = joint.filter((c) => c.kind === 'placeholder' && c.id !== 'inputs').map((c) => c.title.replace(/^Placeholder /, '').toLowerCase());
  if (jointPlaceholders.length) parts.push(`the joint FEA uses a placeholder ${jointPlaceholders.join(' and ')}`);
  if (joint.some((c) => c.id === 'gasket' && c.kind === 'assumed')) parts.push('the joint FEA gasket curve is one supplier\'s test at 23 C');
  const phrase = { ring: 'bolts as one ring', thermal: 'no temperature', moment: 'Me pulled evenly all round' };
  const simplified = joint.filter((c) => c.kind === 'simplified').map((c) => phrase[c.id] ?? c.title.toLowerCase());
  if (simplified.length) parts.push(`the FEA is simplified (${simplified.join(', ')})`);
  return parts.length ? `Approximate: ${parts.join('; ')}.` : null;
}
