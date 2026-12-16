/**
 * Loads the full-model parity cases: history-fixture.json with the dotted
 * field replacements listed in cases.json. Shared by the capture script and
 * the tests so both run exactly the same inputs.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

export function loadCases() {
  const spec = JSON.parse(readFileSync(join(here, 'cases.json'), 'utf8'));
  const base = JSON.parse(readFileSync(join(here, spec.base), 'utf8'));
  return spec.cases.map(({ id, group, patch }) => {
    const c = structuredClone(base);
    for (const [path, value] of Object.entries(patch)) {
      const keys = path.split('.');
      let o = c;
      for (const k of keys.slice(0, -1)) o = o[k];
      o[keys.at(-1)] = value;
    }
    return { id, group, case: c };
  });
}
