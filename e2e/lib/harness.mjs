/**
 * Shared plumbing for the end-to-end specs: one headless Chromium, contexts that collect what
 * went wrong in the page (console errors, failed requests), screenshots, and — for the specs
 * that need a real model — a bridge that answers the browser's requests to OpenRouter from Node.
 *
 * Why a bridge: in the sandbox these specs were written in, the OpenRouter key is injected by
 * an outbound proxy that Node goes through (NODE_USE_ENV_PROXY=1) and the headless browser does
 * not. Outside such a sandbox set OPENROUTER_API_KEY and the bridge sends that instead; the app
 * itself is always given the placeholder key, so no real key is ever typed into a page, stored
 * in a browser profile or written to a log.
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);

export const BASE = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4173';
export const SHOTS = process.env.E2E_SHOTS ?? path.resolve('e2e/.shots');
export const PLACEHOLDER_KEY = 'proxy-injected';
export const MODEL = process.env.E2E_MODEL ?? 'google/gemini-3.5-flash-lite';
/** Stop sending model requests once this much (US$) has been spent in one run. */
export const SPEND_CAP = Number(process.env.E2E_SPEND_CAP ?? '0.60');

export const PHONE = { width: 390, height: 844 };
export const DESKTOP = { width: 1280, height: 800 };

let browserPromise = null;

export function playwright() {
  try {
    return require('playwright');
  } catch {
    throw new Error('Playwright is not installed. Install it (`pnpm add -D playwright && pnpm exec playwright install chromium`) and run again.');
  }
}

export async function browser() {
  browserPromise ??= playwright().chromium.launch({ headless: true });
  return browserPromise;
}

export async function closeBrowser() {
  const open = browserPromise;
  browserPromise = null;
  if (open) await (await open).close();
}

/* ───────────────────────────── the OpenRouter bridge ───────────────────────────── */

const bridge = { requests: 0, startUsage: null, lastUsage: null, blocked: false, log: [] };

const authHeader = () => `Bearer ${process.env.OPENROUTER_API_KEY || PLACEHOLDER_KEY}`;

/** Total usage (US$) of the key, as OpenRouter reports it. Never prints the key. */
export async function openRouterUsage() {
  const response = await fetch('https://openrouter.ai/api/v1/key', { headers: { authorization: authHeader() } });
  if (!response.ok) throw new Error(`OpenRouter /key answered ${response.status}`);
  const body = await response.json();
  return Number(body?.data?.usage ?? NaN);
}

export function bridgeStats() {
  return { requests: bridge.requests, spent: bridge.startUsage !== null && bridge.lastUsage !== null ? bridge.lastUsage - bridge.startUsage : null, blocked: bridge.blocked };
}

/** Requests the page made to the model, newest last: `{ url, model, status, ms, stream, body }`. */
export function modelCalls() {
  return bridge.log;
}

const FORWARD = new Set(['content-type', 'accept']);

async function fulfilFromNode(route) {
  const request = route.request();
  if (request.method() === 'OPTIONS') {
    await route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' } });
    return;
  }
  if (bridge.startUsage === null) {
    bridge.startUsage = await openRouterUsage();
    bridge.lastUsage = bridge.startUsage;
  }
  // Look at the bill every few requests, and stop for good once the cap is reached.
  if (bridge.requests > 0 && bridge.requests % 15 === 0) bridge.lastUsage = await openRouterUsage().catch(() => bridge.lastUsage);
  if (bridge.blocked || bridge.lastUsage - bridge.startUsage >= SPEND_CAP) {
    bridge.blocked = true;
    await route.fulfill({ status: 402, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ error: { message: 'e2e spend cap reached', code: 402 } }) });
    return;
  }
  bridge.requests += 1;
  const headers = { authorization: authHeader() };
  for (const [name, value] of Object.entries(request.headers())) if (FORWARD.has(name.toLowerCase())) headers[name] = value;
  const started = Date.now();
  const sent = request.postData();
  let parsed = null;
  try {
    parsed = sent ? JSON.parse(sent) : null;
  } catch {
    /* not JSON */
  }
  const entry = { url: request.url(), method: request.method(), model: parsed?.model ?? null, stream: parsed?.stream === true, status: 0, ms: 0, request: parsed, response: '' };
  bridge.log.push(entry);
  try {
    const response = await fetch(request.url(), { method: request.method(), headers, ...(sent ? { body: sent } : {}) });
    const body = Buffer.from(await response.arrayBuffer());
    entry.status = response.status;
    entry.ms = Date.now() - started;
    entry.response = body.toString('utf8').slice(0, 20_000);
    await route.fulfill({
      status: response.status,
      headers: { 'content-type': response.headers.get('content-type') ?? 'application/json', 'access-control-allow-origin': '*', 'access-control-expose-headers': '*' },
      body,
    });
  } catch (error) {
    entry.status = -1;
    entry.response = String(error?.message ?? error);
    await route.abort('failed').catch(() => {});
  }
}

const DROP_RESPONSE_HEADERS = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'keep-alive']);

/** Answer a request for the site under test from Node, keeping its status and headers. */
async function siteFromNode(route) {
  const request = route.request();
  try {
    const sent = request.postDataBuffer();
    const headers = {};
    for (const [name, value] of Object.entries(request.headers())) if (['accept', 'content-type', 'range'].includes(name.toLowerCase())) headers[name] = value;
    const response = await fetch(request.url(), { method: request.method(), headers, redirect: 'manual', ...(sent ? { body: sent } : {}) });
    const out = {};
    response.headers.forEach((value, name) => {
      if (!DROP_RESPONSE_HEADERS.has(name.toLowerCase())) out[name] = value;
    });
    await route.fulfill({ status: response.status, headers: out, body: Buffer.from(await response.arrayBuffer()) });
  } catch {
    await route.abort('failed').catch(() => {});
  }
}

/* ───────────────────────────── a device with voices ───────────────────────────── */

/**
 * Headless Chromium has no speech voices, so without help the app (rightly) plans no listening
 * work at all. This stands in for a phone or laptop that has local voices for the seven
 * languages: `speechSynthesis` with two on-device voices each, which "speak" silently — start,
 * a word boundary, end — in about the time the words would take at 20× speed. Everything said is
 * kept in `window.__spoken` so a spec can check what was played. Runs in the page.
 */
function deviceVoices() {
  const langs = ['fr-FR', 'es-ES', 'es-MX', 'pt-BR', 'pt-PT', 'ar-SA', 'ar-EG', 'zh-CN', 'hi-IN', 'bn-BD', 'bn-IN', 'en-GB'];
  const voices = langs.flatMap((lang) => [1, 2].map((n) => ({ name: `Test voice ${n} (${lang})`, lang, localService: true, default: n === 1 && lang === 'en-GB', voiceURI: `test-${lang}-${n}` })));
  const spoken = [];
  window.__spoken = spoken;
  let current = null;
  class Utterance extends EventTarget {
    constructor(text = '') {
      super();
      this.text = text;
      this.lang = '';
      this.rate = 1;
      this.pitch = 1;
      this.volume = 1;
      this.voice = null;
      for (const name of ['start', 'end', 'error', 'boundary', 'pause', 'resume', 'mark']) this[`on${name}`] = null;
    }
  }
  const fire = (utterance, type, extra = {}) => {
    const event = Object.assign(new Event(type), { utterance, charIndex: 0, elapsedTime: 0, name: 'word', ...extra });
    utterance[`on${type}`]?.(event);
    utterance.dispatchEvent(event);
  };
  const synth = Object.assign(new EventTarget(), {
    speaking: false,
    pending: false,
    paused: false,
    onvoiceschanged: null,
    getVoices: () => voices,
    speak(utterance) {
      spoken.push({ text: utterance.text, lang: utterance.lang || utterance.voice?.lang || '', voice: utterance.voice?.name ?? null, rate: utterance.rate });
      const timers = [];
      const me = { utterance, timers, done: false };
      current = me;
      synth.speaking = true;
      const length = Math.min(1500, 60 + utterance.text.length * 4);
      timers.push(setTimeout(() => fire(utterance, 'start'), 5));
      timers.push(setTimeout(() => fire(utterance, 'boundary', { charIndex: 0 }), 15));
      timers.push(
        setTimeout(() => {
          me.done = true;
          if (current === me) {
            current = null;
            synth.speaking = false;
          }
          fire(utterance, 'end');
        }, length),
      );
    },
    cancel() {
      const me = current;
      current = null;
      synth.speaking = false;
      if (!me || me.done) return;
      me.timers.forEach(clearTimeout);
      me.done = true;
      fire(me.utterance, 'error', { error: 'canceled' });
    },
    pause() {},
    resume() {},
  });
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: synth });
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, writable: true, value: Utterance });
}

const DESKTOP_CHROME = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

/**
 * Stands in for Chrome's built-in speech recognition (which works on Google's servers): the
 * constructor exists, and every attempt to start it is counted in `window.__recognitionStarts`
 * — so a spec can prove that nothing was sent to it before the learner agreed. Runs in the page.
 */
function browserRecogniser() {
  window.__recognitionStarts = 0;
  class Recognition extends EventTarget {
    constructor() {
      super();
      this.lang = '';
      this.continuous = false;
      this.interimResults = false;
      this.maxAlternatives = 1;
      for (const name of ['start', 'end', 'error', 'result', 'audiostart', 'speechend', 'nomatch']) this[`on${name}`] = null;
    }
    start() {
      window.__recognitionStarts += 1;
      setTimeout(() => {
        const event = new Event('end');
        this.onend?.(event);
        this.dispatchEvent(event);
      }, 50);
    }
    stop() {}
    abort() {}
  }
  Object.defineProperty(window, 'webkitSpeechRecognition', { configurable: true, writable: true, value: Recognition });
  Object.defineProperty(window, 'SpeechRecognition', { configurable: true, writable: true, value: Recognition });
}

/* ───────────────────────────── contexts and pages ───────────────────────────── */

/**
 * A fresh browser context (its own storage — a new learner) with one page.
 * `problems` fills up with console errors, page errors and failed requests; a spec asserts it
 * is empty at the end (`expectClean`).
 */
export async function openApp({ viewport = PHONE, model = false, voices = true, recogniser = false, base = BASE, locale = 'en-GB', storageState, serviceWorkers = 'block' } = {}) {
  const context = await (await browser()).newContext({
    viewport,
    locale,
    baseURL: base,
    serviceWorkers,
    ...(storageState ? { storageState } : {}),
    // Built-in speech recognition only counts where a real Chrome would have it: not in a headless build.
    ...(recogniser ? { userAgent: DESKTOP_CHROME } : {}),
  });
  if (model) await context.route('https://openrouter.ai/**', fulfilFromNode);
  // Where only Node can reach the network (a sandbox with an outbound proxy), a site on the
  // internet is fetched by Node and handed to the page, headers and all (its CSP included).
  if (process.env.E2E_VIA_NODE === '1' && /^https:/.test(base)) await context.route(`${new URL(base).origin}/**`, siteFromNode);
  if (voices) await context.addInitScript(deviceVoices);
  if (recogniser) await context.addInitScript(browserRecogniser);
  const page = await context.newPage();
  const problems = [];
  watch(page, problems);
  return { context, page, problems, base };
}

/** Things that are expected and say nothing about the app. */
const EXPECTED = [
  /\/api\/health/, // a static host has no API: the app asks once and carries on device-only
  /favicon/,
  // Netlify's free plan injects its own badge script into every page. The site's security policy
  // blocks it on purpose (scripts/netlify/headers.mjs), and the browser logs each refusal. That
  // message is the policy working, not a fault in the app.
  /\/\.netlify\/scripts\/hud/,
  // The published model results are a file a host may not have (yet): the app asks, and reads
  // "not there" as "no advice to give" (features/models/board.ts). The models spec serves its own.
  /\/models\/board\.json/,
];

export function watch(page, problems) {
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    const where = message.location()?.url ?? '';
    if (EXPECTED.some((pattern) => pattern.test(text) || pattern.test(where))) return;
    problems.push(`console: ${text}${where ? ` (${where})` : ''}`);
  });
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('requestfailed', (request) => {
    const failure = request.failure()?.errorText ?? '';
    // A request the page itself cancelled (a navigation, an AbortController) is not a failure.
    if (/ERR_ABORTED|NS_BINDING_ABORTED/.test(failure)) return;
    if (EXPECTED.some((pattern) => pattern.test(request.url()))) return;
    problems.push(`requestfailed: ${request.method()} ${request.url()} ${failure}`);
  });
  page.on('response', (response) => {
    if (response.status() < 400) return;
    if (EXPECTED.some((pattern) => pattern.test(response.url()))) return;
    problems.push(`http ${response.status()}: ${response.request().method()} ${response.url()}`);
  });
}

export function expectClean(problems, allow = []) {
  const left = problems.filter((problem) => !allow.some((pattern) => pattern.test(problem)));
  if (left.length > 0) throw new Error(`The page reported ${left.length} problem(s):\n  ${left.join('\n  ')}`);
}

export async function shot(page, name, { fullPage = true } = {}) {
  mkdirSync(SHOTS, { recursive: true });
  const file = path.join(SHOTS, `${name}.png`);
  await page.screenshot({ path: file, fullPage });
  return file;
}

/** The text of an element as it reads on screen: labels meant only for screen readers left out. */
export async function visibleText(locator) {
  return locator.first().evaluate((node) => {
    const copy = node.cloneNode(true);
    copy.querySelectorAll('.sr-only').forEach((hidden) => hidden.remove());
    return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
  });
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Poll until `probe()` returns something truthy; throws with `what` after `timeout` ms. */
export async function until(probe, what, { timeout = 15_000, every = 150 } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await sleep(every);
  }
}
