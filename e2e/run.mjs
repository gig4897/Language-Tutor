#!/usr/bin/env node
/**
 * Runs the end-to-end specs with Node's own test runner.
 *
 *   node e2e/run.mjs no-model            # needs only the built app being served
 *   node e2e/run.mjs model               # needs a real model (OpenRouter) as well
 *   node e2e/run.mjs own-server          # needs the self-hosted server and Postgres
 *   node e2e/run.mjs no-model/a-first    # any spec whose path contains the text
 *
 * See e2e/README.md.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const wanted = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
const groups = ['no-model', 'model', 'own-server'];
const specs = groups.flatMap((group) =>
  readdirSync(path.join(here, group))
    .filter((file) => file.endsWith('.spec.mjs'))
    .sort()
    .map((file) => path.join(group, file)),
);
// A group name selects that group only ("model" must not also match "no-model/…"); anything
// else selects the specs whose path contains it.
const matches = (spec, want) => (groups.includes(want) ? spec.startsWith(`${want}${path.sep}`) : spec.includes(want));
const chosen = wanted.length === 0 ? specs.filter((spec) => spec.startsWith('no-model')) : specs.filter((spec) => wanted.some((want) => matches(spec, want)));
if (chosen.length === 0) {
  console.error(`No spec matches ${wanted.join(', ')}. Available:\n  ${specs.join('\n  ')}`);
  process.exit(2);
}
// One spec file at a time: they share one model budget and, in own-server mode, one database.
const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', '--test-timeout=1500000', '--test-reporter=spec', ...chosen.map((spec) => path.join(here, spec))], {
  stdio: 'inherit',
  // The model specs answer the browser's OpenRouter requests from Node; in a sandbox whose
  // outbound proxy holds the key, Node has to go through that proxy.
  env: { ...process.env, NODE_USE_ENV_PROXY: process.env.NODE_USE_ENV_PROXY ?? '1' },
});
process.exit(result.status ?? 1);
