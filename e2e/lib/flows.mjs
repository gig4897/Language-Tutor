/** Steps that several specs share: the welcome flow, reading the stream, reading the device's event log. */
import { until } from './harness.mjs';

export const LANGUAGE_NAME = { fr: 'French', es: 'Spanish', pt: 'Portuguese', ar: 'Arabic', zh: 'Mandarin', hi: 'Hindi', bn: 'Bengali' };

/**
 * Welcome → choose a language → reason and interests → "brand new" → skip the model (or go to
 * connect one). Ends on /learn (or /connect) with the app ready.
 */
export async function onboard(page, { lang = 'fr', reason = 'Travel', interests = ['Food and cooking', 'Travel'], start = 'new', then = 'learn' } = {}) {
  await page.goto('/');
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  const name = LANGUAGE_NAME[lang];
  await page.getByRole('radio', { name: new RegExp(name, 'i') }).first().click();
  await page.getByRole('button', { name: new RegExp(`^Begin with ${name}`) }).click();

  await page.getByRole('heading', { level: 1, name: new RegExp(`${name}`) }).waitFor();
  if (reason) await page.getByRole('group', { name: 'Starters' }).getByRole('button', { name: reason, exact: true }).click();
  for (const interest of interests) await page.getByRole('group', { name: 'Interests' }).getByRole('button', { name: interest, exact: true }).click();
  await page.getByRole('button', { name: 'Continue' }).click();

  await page.getByRole('heading', { level: 1, name: 'Where are you starting?' }).waitFor();
  const starting = page.getByRole('radiogroup', { name: 'Where you are starting' }).getByRole('radio');
  await starting.nth(start === 'new' ? 0 : 1).click();
  await page.getByRole('button', { name: start === 'new' ? 'Continue' : 'Place me' }).click();
  if (start !== 'new') {
    // "I know some": a short yes/no probe over the frequency list. Answer as a learner who
    // knows the first `knows` words asked and none after, then let it place them.
    const knows = typeof start === 'number' ? start : 6;
    for (let asked = 0; asked < 40; asked++) {
      const yes = page.getByRole('button', { name: 'I know it', exact: true });
      const atLastStep = page.getByRole('button', { name: /^(Connect a model|Start learning)$/ });
      await Promise.race([yes.waitFor(), atLastStep.first().waitFor()]).catch(() => {});
      if ((await atLastStep.count()) > 0) break;
      if (asked < knows) await yes.click();
      else if (asked < knows + 3) await page.getByRole('button', { name: 'Not yet', exact: true }).click();
      else await page.getByRole('button', { name: /place me$/ }).click();
      await page.waitForTimeout(120);
    }
  }

  if (then === 'connect') {
    await page.getByRole('button', { name: 'Connect a model' }).click();
    await page.waitForURL('**/connect');
    await page.getByRole('heading', { level: 1, name: 'Connect a model' }).waitFor();
    await page.getByRole('radiogroup', { name: 'How to connect' }).waitFor();
  } else {
    await page.getByRole('button', { name: 'Not now' }).click();
    await page.waitForURL('**/learn');
  }
}

/** What the stream is showing: the kind of the activity in front of the learner, or the state it is in. */
export async function streamState(page) {
  return page.evaluate(() => {
    const focus = document.querySelector('[data-stream-focus]');
    const label = focus?.getAttribute('aria-label') ?? '';
    const buttons = Array.from(document.querySelectorAll('main button, main a[href]'))
      .filter((node) => node.offsetParent !== null)
      .map((node) => (node.getAttribute('aria-label') || node.textContent || '').trim().replace(/\s+/g, ' '))
      .filter(Boolean);
    const [kind, ...reason] = label.split(': ');
    return {
      kind: kind || null,
      reason: reason.join(': '),
      buttons,
      keepGoing: buttons.some((text) => /^(Keep going|Start|Carry on)/.test(text)),
      preparing: Boolean(document.querySelector('[role="status"]') && /Getting this ready|writing this for you|Looking at where you left off/.test(document.body.innerText)),
      blocked: /Nothing could be prepared just now/.test(document.body.innerText),
      text: (focus?.innerText ?? '').slice(0, 1500),
    };
  });
}

/** Every event in this device's log, read straight from IndexedDB (the app's own store). */
export async function readEvents(page) {
  return page.evaluate(async () => {
    const names = (await indexedDB.databases()).map((db) => db.name).filter(Boolean);
    const out = [];
    for (const name of names) {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      for (const store of Array.from(db.objectStoreNames)) {
        if (!/event/i.test(store)) continue;
        const rows = await new Promise((resolve, reject) => {
          const request = db.transaction(store, 'readonly').objectStore(store).getAll();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        for (const row of rows) out.push(row);
      }
      db.close();
    }
    return out;
  });
}

export const countBy = (events, key = 'type') => events.reduce((counts, event) => ((counts[event[key]] = (counts[event[key]] ?? 0) + 1), counts), {});

export async function waitForStream(page, timeout = 30_000) {
  return until(
    async () => {
      const state = await streamState(page);
      return state.kind || state.keepGoing || state.blocked ? state : null;
    },
    'the stream to show an activity',
    { timeout },
  );
}

/**
 * On /connect: "Paste a key" → OpenRouter → the placeholder key → the given model → test → save.
 * Resolves once the connection is saved and in use. (The real key never enters the page: the
 * harness's bridge answers the page's OpenRouter requests from Node.)
 */
export async function connectOpenRouter(page, { model, key = 'proxy-injected', timeout = 120_000 } = {}) {
  await page.getByRole('radio', { name: /Paste a key/ }).click();
  await page.getByRole('radiogroup', { name: 'Provider' }).getByRole('radio', { name: /^OpenRouter/ }).click();
  await page.getByLabel(/OpenRouter.*key/i).fill(key);
  await page.getByLabel('Model', { exact: true }).fill(model);
  await page.getByRole('button', { name: 'Test the connection' }).click();
  await page.getByRole('button', { name: 'Save and use this model' }).waitFor({ timeout });
  const verdict = await page.locator('form').filter({ hasText: 'Test again' }).innerText();
  await page.getByRole('button', { name: 'Save and use this model' }).click();
  await page.getByText('Connected', { exact: true }).waitFor({ timeout: 20_000 });
  return verdict;
}
