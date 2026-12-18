import { fail } from '../errors.js';

/**
 * Stable JSON (object keys sorted) and a 32-bit FNV-1a checksum, used for
 * checkpoints and model identity. JSON text round-trips every finite double
 * exactly, so a checkpoint restores committed state bit for bit (negative
 * zero is written as 0).
 */
export function stableStringify(value) {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value).sort()) {
      if (value[k] !== undefined) out[k] = sortKeys(value[k]);
    }
    return out;
  }
  if (typeof value === 'number' && !Number.isFinite(value)) fail('Cannot write a non-finite number to a checkpoint.', 'CHECKPOINT_NOT_FINITE', { value: String(value) });
  return value;
}

export function fnv1a(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
