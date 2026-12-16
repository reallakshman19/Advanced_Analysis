/**
 * Loads full-model parity cases: the base fixture with the dotted field
 * replacements listed in a cases file (cases.json by default, seat-cases.json
 * for the coupled seat). Shared by the capture scripts and the tests so both
 * run exactly the same inputs. Extra fields on a case entry are passed through.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

export function loadCases(file = 'cases.json') {
  const spec = JSON.parse(readFileSync(join(here, file), 'utf8'));
  const base = JSON.parse(readFileSync(join(here, spec.base), 'utf8'));
  return spec.cases.map(({ id, group, patch, ...extra }) => {
    const c = structuredClone(base);
    for (const [path, value] of Object.entries(patch)) {
      const keys = path.split('.');
      let o = c;
      for (const k of keys.slice(0, -1)) o = o[k];
      o[keys.at(-1)] = value;
    }
    return { id, group, ...extra, case: c };
  });
}
