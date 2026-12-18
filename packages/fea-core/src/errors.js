/**
 * One error type for the whole package. `code` is a stable machine-readable
 * reason; `evidence` carries the node/DOF or numbers that explain it. Every
 * refusal in fea-core is one of these, so callers never parse messages.
 */
export class FeaCoreError extends Error {
  constructor(message, code = 'FEA_CORE_REJECTED', evidence = null) {
    super(message);
    this.name = 'FeaCoreError';
    this.code = code;
    this.evidence = evidence;
  }
}

export function fail(message, code, evidence = null) {
  throw new FeaCoreError(message, code, evidence);
}
