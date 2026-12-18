/**
 * Sourced data for the bolted joint FEA, offered beside the placeholders.
 *
 * The joint model's own defaults (PLACEHOLDER_SPIRAL_WOUND_GASKET and
 * PLACEHOLDER_BOLT_BAR in core/flange-axisymmetric/flange-joint.js) are not
 * changed. The panel passes these values to the model only when the owner
 * picks the sourced joint data.
 *
 * Gasket. A published EN 13555 test of one product of the type the model
 * describes (spiral wound, graphite filler, inner and outer rings):
 * Flexitallic Ltd., Spiral Wound Gasket CGI style, graphite filler and
 * 321 / 1.4541 windings, DIN EN 13555 (2014-07) test results, Rev. 2,
 * 2016-09-27, test size 149.4 x 127 x 4.6 mm, gasketdata.org datasheet 344.
 * The datasheet tabulates, at each gasket stress Q, the gasket thickness eG
 * on loading and the secant unloading modulus EG. Used here at 23 C:
 *   loading         total compression = eG(0) - eG(Q), against Q;
 *   unloadingSlope  EG / eG(Q), in MPa per mm of compression, against Q.
 * Data ends at QSmax = 200 MPa; the model carries the last slope beyond it.
 *
 * Bolt. The effective length of each stud from the joint stack:
 *   grip   both flanges from the gasket contact plane to the ring back face
 *          (profile.ringBackLevel: tf for Class 150/300, where B16.5 puts the
 *          raised face inside tf; tf plus the raised face for Class 400 and
 *          above) plus the B16.20 compressed gasket thickness;
 *   nuts   half a nut height at each end (the bolt tension falls from the
 *          nut face to its free face), one heavy hex nut height in all,
 *          taken as d - 1/64 in (ASME B18.2.2 heavy hex nut thickness).
 * The stiffness area stays the bolt root area the hand calculation uses.
 */

const IN = 25.4;

/** Flexitallic CGI, EN 13555, 23 C: [Q MPa, eG mm, EG MPa]. */
export const FLEXITALLIC_CGI_EN13555_23C_ROWS = Object.freeze([
  [0, 4.670, 0], [1, 4.627, 0], [20, 4.433, 1202], [30, 4.365, 1641], [40, 4.302, 2275], [50, 4.239, 2899],
  [60, 4.168, 3395], [80, 4.030, 4232], [100, 3.886, 4994], [120, 3.786, 5737], [140, 3.691, 6457],
  [160, 3.606, 7273], [180, 3.525, 8252], [200, 3.445, 9176],
].map((row) => Object.freeze(row)));

export const SOURCED_GASKET_SOURCE = 'Flexitallic CGI spiral wound gasket (graphite filler, 321 windings), DIN EN 13555 test, Rev. 2 2016-09-27, gasketdata.org datasheet 344, 23 C values';

export const SOURCED_SPIRAL_WOUND_GASKET = Object.freeze({
  status: 'SUPPLIER_EN13555_ONE_PRODUCT_23C',
  note: `${SOURCED_GASKET_SOURCE}. One supplier's product at room temperature; your gasket's own data may differ.`,
  initialThickness: FLEXITALLIC_CGI_EN13555_23C_ROWS[0][1],
  guideRingThickness: 3.0,
  loading: Object.freeze(FLEXITALLIC_CGI_EN13555_23C_ROWS.map(([q, e]) => Object.freeze([Number((FLEXITALLIC_CGI_EN13555_23C_ROWS[0][1] - e).toFixed(3)), q]))),
  unloadingSlope: Object.freeze(FLEXITALLIC_CGI_EN13555_23C_ROWS.filter(([, , eg]) => eg > 0).map(([q, e, eg]) => Object.freeze([q, Number((eg / e).toFixed(1))]))),
});

/** Heavy hex nut thickness (ASME B18.2.2): d - 1/64 in, in mm. */
export function heavyHexNutHeightMm(nominalDiameterMm) {
  return nominalDiameterMm - IN / 64;
}

/**
 * Bolt effective length from the joint stack. profile: a flange profile;
 * nominal: the bolt nominal diameter in mm.
 */
export function sourcedBoltLength(profile, nominal) {
  const gasket = profile.gasket.thickness;
  const grip = 2 * profile.ringBackLevel + gasket;
  const nut = heavyHexNutHeightMm(nominal);
  return Object.freeze({ grip, nutHeight: nut, gasketThickness: gasket, effectiveLength: grip + nut });
}
