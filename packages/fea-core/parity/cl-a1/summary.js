/**
 * Condenses a CL-A1 or PU-A1 platen solver result into a comparable record.
 *
 * Every number, string and boolean in the result is collected by its path,
 * with `[]` standing for an array index, so `steps[].torque` is the stream
 * of torques over the steps. A stream of up to 32 numbers is kept as is;
 * a longer one (nodal displacements, stresses, tractions) is kept as its
 * length, sum, Euclidean norm, largest magnitude and a SHA-256 of its
 * float64 bytes, which shows bit-for-bit equality.
 */
import { createHash } from 'node:crypto';

const RAW = 32;

function collect(value, path, numbers, other) {
  if (typeof value === 'number') (numbers[path] ??= []).push(value);
  else if (typeof value === 'string' || typeof value === 'boolean' || value === null) (other[path] ??= []).push(value);
  else if (ArrayBuffer.isView(value) || Array.isArray(value)) for (const v of value) collect(v, `${path}[]`, numbers, other);
  else if (typeof value === 'object') for (const [k, v] of Object.entries(value)) if (v !== undefined && typeof v !== 'function') collect(v, path ? `${path}.${k}` : k, numbers, other);
}

export function summarize(result) {
  const numbers = {};
  const other = {};
  collect(result, '', numbers, other);
  const streams = {};
  for (const [path, xs] of Object.entries(numbers)) {
    if (xs.length <= RAW) { streams[path] = { values: xs }; continue; }
    const bytes = Buffer.from(Float64Array.from(xs).buffer);
    let sum = 0; let sq = 0; let max = 0;
    for (const x of xs) { sum += x; sq += x * x; max = Math.max(max, Math.abs(x)); }
    streams[path] = { length: xs.length, sum, norm: Math.sqrt(sq), maxAbs: max, sha256: createHash('sha256').update(bytes).digest('hex') };
  }
  const labels = {};
  for (const [path, xs] of Object.entries(other)) labels[path] = createHash('sha256').update(JSON.stringify(xs)).digest('hex').slice(0, 16) + `:${xs.length}`;
  return { streams, labels };
}
