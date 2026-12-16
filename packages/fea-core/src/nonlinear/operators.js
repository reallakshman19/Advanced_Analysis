import { fail } from '../errors.js';
import { isDof } from '../dofs.js';
import { frictionReturn, FRICTION_STATES } from '../kernels/friction-return.js';
import { corotationalBeam2D } from '../kernels/corotational-beam.js';

/**
 * Operators of the nonlinear driver.
 *
 * Every operator acts on a fixed list of global DOF addresses and has
 *   evaluate(u, committed) -> { force, tangent, trial, energy, dissipation, flag }
 * where u holds the current total displacements of its DOFs (same order),
 * `committed` is its last committed state (never modified), `force` is its
 * contribution to F_int, `tangent` the matrix d force / d u (rows and
 * columns in DOF order, may be nonsymmetric), `trial` the state that becomes
 * committed only if the load step is accepted, `energy` the recoverable
 * energy (J), `dissipation` the energy dissipated since the committed state
 * (J) and `flag` a short state name ('elastic', 'open', 'stick', 'slip').
 *
 * Operators are pure: a rejected step leaves nothing behind.
 */

const freezeDeep = (o) => {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o)) freezeDeep(v);
  }
  return o;
};

function linearForce(K, u) {
  return K.map((row) => row.reduce((s, v, j) => s + v * u[j], 0));
}

/** A phase 1 linear element (flat row-major stiffness in its own DOF layout). */
export function linearElementOperator(element) {
  if (element.load !== undefined && element.load !== null) {
    fail(`Element ${element.id} carries an equivalent load; give it as a stage load in a nonlinear model.`, 'NONLINEAR_ELEMENT_LOAD_UNSUPPORTED', { element: element.id });
  }
  const dofs = element.nodes.flatMap((node) => element.dofs.map((dof) => ({ node, dof })));
  const n = dofs.length;
  const K = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (__, j) => element.stiffness[i * n + j]));
  return freezeDeep({
    id: element.id,
    kind: 'linear-element',
    dofs,
    grounded: false,
    initialState: () => null,
    evaluate(u) {
      const force = linearForce(K, u);
      return { force, tangent: K, trial: null, energy: 0.5 * force.reduce((s, v, i) => s + v * u[i], 0), dissipation: 0, flag: 'elastic' };
    },
  });
}

/** A grounded linear spring. */
export function springOperator(spring, index) {
  const k = spring.k;
  return freezeDeep({
    id: spring.id ?? `spring-${index}`,
    kind: 'spring',
    dofs: [{ node: spring.node, dof: spring.dof }],
    grounded: true,
    initialState: () => null,
    evaluate(u) {
      return { force: [k * u[0]], tangent: [[k]], trial: null, energy: 0.5 * k * u[0] * u[0], dissipation: 0, flag: 'elastic' };
    },
  });
}

/**
 * Node-to-ground penalty contact with Coulomb friction.
 *
 * gap = initialGap + normalSign * u_normal; closed when gap < 0, normal
 * pressure p = -normalStiffness * gap. Tangential force from the one
 * friction algorithm (frictionReturn) with cap mu * p, elastic trial
 * e = q_committed / kt + (u_t - u_t,committed). The tangent includes the
 * normal coupling d q / d u_normal = capDerivative * mu * dp/du_normal, so
 * it is nonsymmetric while slipping. At exactly the yield boundary, and when
 * the contact is exactly touching (gap 0, no force yet), the stick tangent
 * is used so that Newton can start from an untouched state.
 */
export function pointContactOperator(contact) {
  const { id, node, normalDof, normalSign, initialGap, tangentDofs, normalStiffness: kn, tangentialStiffness: kt, mu } = contact;
  const dofs = [{ node, dof: normalDof }, ...tangentDofs.map((dof) => ({ node, dof }))];
  const nt = tangentDofs.length;
  return freezeDeep({
    id,
    kind: 'point-contact',
    dofs,
    grounded: true,
    initialState: () => freezeDeep({ tangentialForce: new Array(nt).fill(0), tangentialDisplacement: new Array(nt).fill(0) }),
    evaluate(u, committed) {
      const n = 1 + nt;
      const force = new Array(n).fill(0);
      const tangent = Array.from({ length: n }, () => new Array(n).fill(0));
      const gap = initialGap + normalSign * u[0];
      const closed = gap < 0;
      /* Exactly touching: force is zero, the tangent is taken on the closing side. */
      const touching = gap === 0;
      const p = closed ? -kn * gap : 0;
      if (closed) force[0] = -normalSign * p;
      if (closed || touching) tangent[0][0] = kn;
      const ut = u.slice(1);
      let energy = closed ? 0.5 * kn * gap * gap : 0;
      let dissipation = 0;
      let flag = closed ? 'stick' : 'open';
      let q = new Array(nt).fill(0);
      if (nt > 0) {
        const trial = committed.tangentialForce.map((v, i) => v / kt + (ut[i] - committed.tangentialDisplacement[i]));
        const r = frictionReturn({ trial, stiffness: kt, cap: mu * p });
        q = r.force;
        energy += r.recoverableEnergy;
        dissipation = r.dissipation;
        if (r.state === FRICTION_STATES.SLIP) flag = 'slip';
        for (let i = 0; i < nt; i += 1) {
          force[1 + i] = q[i];
          for (let j = 0; j < nt; j += 1) {
            const stick = i === j ? kt : 0;
            tangent[1 + i][1 + j] = touching || !r.tangent ? stick : r.tangent[i][j];
          }
          if (r.state === FRICTION_STATES.SLIP && closed) tangent[1 + i][0] = r.capDerivative[i] * mu * (-kn * normalSign);
        }
      }
      return {
        force,
        tangent,
        trial: { tangentialForce: q, tangentialDisplacement: ut },
        energy,
        dissipation,
        flag,
        normalForce: p,
      };
    },
  });
}

/**
 * Planar corotational beam (PU-A1 beam law) on nodes in the X-Y plane, DOFs
 * [UX, UY, RZ]. The tangent is the central difference of the kernel force,
 * as PU-A1 builds its tangent.
 */
export function corotationalBeamOperator(beam, nodesById) {
  const { id, nodes: [ni, nj], E, A, I, depth } = beam;
  const xi = nodesById.get(ni).xyz;
  const xj = nodesById.get(nj).xyz;
  const restLength = Math.hypot(xj[0] - xi[0], xj[1] - xi[1]);
  const restAngle = Math.atan2(xj[1] - xi[1], xj[0] - xi[0]);
  const dofs = [ni, nj].flatMap((node) => ['UX', 'UY', 'RZ'].map((dof) => ({ node, dof })));
  const at = (u) => corotationalBeam2D({
    start: [xi[0] + u[0], xi[1] + u[1], u[2]],
    end: [xj[0] + u[3], xj[1] + u[4], u[5]],
    restLength, restAngle, E, A, I, depth,
  });
  const steps = [1, 1, 0, 1, 1, 0].map((isTranslation) => (isTranslation ? 1e-7 * restLength : 1e-7));
  return freezeDeep({
    id,
    kind: 'corotational-beam-2d',
    dofs,
    grounded: false,
    initialState: () => null,
    evaluate(u) {
      const base = at(u);
      const tangent = Array.from({ length: 6 }, () => new Array(6).fill(0));
      for (let j = 0; j < 6; j += 1) {
        const h = steps[j];
        const up = u.slice(); up[j] += h;
        const um = u.slice(); um[j] -= h;
        const fp = at(up).force;
        const fm = at(um).force;
        for (let i = 0; i < 6; i += 1) tangent[i][j] = (fp[i] - fm[i]) / (2 * h);
      }
      return { force: base.force, tangent, trial: null, energy: base.energy, dissipation: 0, flag: 'elastic', axialForce: base.N, stress: base.stress };
    },
  });
}

/* ---------------- validation of nonlinear model records ---------------- */

const need = (cond, message, code, evidence) => { if (!cond) fail(message, code, evidence); };

export function requireContact(c, i, knownNodes) {
  need(typeof c?.id === 'string' && c.id.length > 0, `contacts[${i}] needs an id.`, 'MODEL_CONTACT_INVALID', { index: i });
  need(knownNodes.has(c.node), `Contact ${c.id} references unknown node ${c.node}.`, 'MODEL_CONTACT_INVALID', { contact: c.id });
  need(isDof(c.normalDof), `Contact ${c.id} needs a normalDof.`, 'MODEL_CONTACT_INVALID', { contact: c.id });
  need(c.normalSign === 1 || c.normalSign === -1, `Contact ${c.id} needs normalSign +1 or -1.`, 'MODEL_CONTACT_INVALID', { contact: c.id });
  need(Array.isArray(c.tangentDofs) && c.tangentDofs.length <= 2 && c.tangentDofs.every(isDof) && !c.tangentDofs.includes(c.normalDof), `Contact ${c.id} needs 0 to 2 tangentDofs other than its normal DOF.`, 'MODEL_CONTACT_INVALID', { contact: c.id });
  for (const key of ['initialGap', 'normalStiffness', 'tangentialStiffness', 'mu']) {
    need(Number.isFinite(c[key]), `Contact ${c.id} needs ${key}.`, 'MODEL_CONTACT_PROPERTY_MISSING', { contact: c.id, key });
  }
  need(c.normalStiffness > 0 && c.tangentialStiffness > 0 && c.mu >= 0, `Contact ${c.id} needs positive stiffnesses and mu >= 0.`, 'MODEL_CONTACT_INVALID', { contact: c.id });
}

export function requireUnilateral(s, i, knownNodes) {
  need(typeof s?.id === 'string' && s.id.length > 0, `unilateralSupports[${i}] needs an id.`, 'MODEL_UNILATERAL_INVALID', { index: i });
  need(knownNodes.has(s.node) && isDof(s.dof), `Unilateral support ${s.id} needs a known node and DOF.`, 'MODEL_UNILATERAL_INVALID', { support: s.id });
  need(s.direction === 1 || s.direction === -1, `Unilateral support ${s.id} needs direction +1 or -1.`, 'MODEL_UNILATERAL_INVALID', { support: s.id });
  need(Number.isFinite(s.position), `Unilateral support ${s.id} needs position.`, 'MODEL_UNILATERAL_PROPERTY_MISSING', { support: s.id });
  need(typeof s.initiallyClosed === 'boolean', `Unilateral support ${s.id} must say whether it starts closed.`, 'MODEL_UNILATERAL_PROPERTY_MISSING', { support: s.id });
}

export function requireBeam(b, i, knownNodes) {
  need(typeof b?.id === 'string' && b.id.length > 0, `nonlinearElements[${i}] needs an id.`, 'MODEL_NONLINEAR_ELEMENT_INVALID', { index: i });
  need(b.type === 'corotational-beam-2d', `Nonlinear element ${b.id} has unknown type ${b.type}.`, 'MODEL_NONLINEAR_ELEMENT_INVALID', { element: b.id });
  need(Array.isArray(b.nodes) && b.nodes.length === 2 && b.nodes.every((n) => knownNodes.has(n)) && b.nodes[0] !== b.nodes[1], `Nonlinear element ${b.id} needs two known nodes.`, 'MODEL_NONLINEAR_ELEMENT_INVALID', { element: b.id });
  for (const key of ['E', 'A', 'I', 'depth']) need(Number.isFinite(b[key]) && b[key] > 0, `Nonlinear element ${b.id} needs positive ${key}.`, 'MODEL_NONLINEAR_ELEMENT_PROPERTY_MISSING', { element: b.id, key });
}
