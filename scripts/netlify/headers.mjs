/**
 * Runs after `vite build` ON NETLIFY ONLY (see netlify.toml).
 *
 * Netlify's free plan injects its own "Powered by Netlify" badge script
 * (`/.netlify/scripts/hud`) into every HTML page it serves. This project promises that no
 * script other than its own runs in the app, where the learner's model key lives — so on
 * Netlify the Content-Security-Policy is narrowed from "scripts from this site" to "scripts
 * from this site's own build output", which leaves the injected script blocked by the browser.
 *
 * A policy cannot name a path without naming the host, so the host has to be known: Netlify
 * provides it as URL (the site's main address), DEPLOY_PRIME_URL (branch or preview address)
 * and DEPLOY_URL (this deploy's own address).
 *
 * Other hosts and the self-hosted server keep the plain `script-src 'self'`.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dist = join(process.cwd(), 'dist');
const file = join(dist, '_headers');

const origins = [...new Set([process.env.URL, process.env.DEPLOY_PRIME_URL, process.env.DEPLOY_URL].filter(Boolean))]
  .map((value) => {
    try {
      const url = new URL(value);
      // Netlify gives the main address as http://…; the site is only ever served over https.
      return `https://${url.host}`;
    } catch {
      return null;
    }
  })
  .filter(Boolean);

if (origins.length === 0) {
  console.log('[netlify-headers] no site address in the environment; leaving the policy as built');
  process.exit(0);
}

// Scripts the app itself loads: everything under /assets/ (the page), and at the root the
// service worker and its runtime (loaded from inside the worker).
const rootScripts = readdirSync(dist).filter((name) => /^(sw|workbox-[\w-]+|registerSW)\.js$/.test(name));
const sources = [...new Set(origins)].flatMap((origin) => [`${origin}/assets/`, ...rootScripts.map((name) => `${origin}/${name}`)]);

const before = readFileSync(file, 'utf8');
if (!/script-src 'self'/.test(before)) {
  console.error("[netlify-headers] expected `script-src 'self'` in dist/_headers and did not find it — refusing to guess");
  process.exit(1);
}
const after = before.replace(/script-src 'self'/g, `script-src ${sources.join(' ')}`);
writeFileSync(file, after);
console.log(`[netlify-headers] script-src narrowed to: ${sources.join(' ')}`);
