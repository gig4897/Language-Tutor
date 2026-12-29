/**
 * Flow B — connect a real model by pasting a key, test the connection, and run the
 * per-language model check to a verdict that is shown honestly.
 */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { bridgeStats, closeBrowser, expectClean, MODEL, modelCalls, openApp, PHONE, shot, until } from '../lib/harness.mjs';
import { connectOpenRouter, onboard } from '../lib/flows.mjs';

after(closeBrowser);

const VERDICT = /Good for French|Expect mistakes in French|Not recommended for French/;

test('B · paste a key, test the connection, check the model for French', async () => {
  const { page, problems, context } = await openApp({ viewport: PHONE, model: true });
  try {
    await onboard(page, { lang: 'fr', then: 'connect' });
    const main = page.locator('main');
    assert.match(await main.innerText(), /Without a model, reviews, script and sound practice, the dictionary and your progress all work/);
    assert.match(await main.innerText(), /Keys stay on this device/);

    const verdict = await connectOpenRouter(page, { model: MODEL });
    // The connection test says what it found, in plain words.
    assert.match(verdict, /It answered in [\d.]+ s/);
    assert.match(verdict, /Gives well-formed answers/);
    assert.match(verdict, /Can read images, so the camera works with it|Cannot read images|Could not check whether it can read images/);
    await shot(page, 'b-01-connected', { fullPage: false });

    // The key is never shown again, and is not readable from page storage.
    const card = page.getByRole('article').first();
    assert.match(await card.innerText(), /key stored on this device/);
    const leaked = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }).includes('proxy-injected'));
    assert.equal(leaked, false, 'the key must not sit in localStorage or sessionStorage');

    // The check for the language being learned starts by itself, shows progress, and ends in a verdict.
    await until(async () => /questions done|Starting…/.test(await card.innerText()) || VERDICT.test(await card.innerText()), 'the model check to start', { timeout: 30_000 });
    await until(async () => /(\d+) of (\d+) questions done/.test(await card.innerText()) || VERDICT.test(await card.innerText()), 'progress on the check', { timeout: 60_000 });
    await until(async () => VERDICT.test(await card.innerText()) || /The check could not finish/.test(await card.innerText()), 'a verdict', { timeout: 240_000, every: 500 });
    const text = await card.innerText();
    assert.doesNotMatch(text, /The check could not finish/);
    assert.match(text, /\d+ out of 100 on the short check/);
    // Honest: the sentence under the tag matches the tag.
    if (/Good for French/.test(text)) assert.match(text, /handled the French check well/);
    if (/Expect mistakes in French/.test(text)) assert.match(text, /it made mistakes in the check/);
    if (/Not recommended for French/.test(text)) assert.match(text, /not recommended as your tutor/);
    console.log(`  verdict: ${text.match(VERDICT)?.[0]} — ${text.match(/\d+ out of 100 on the short check/)?.[0]}`);

    // What it was made of can be opened.
    await card.getByText('What was checked').click();
    assert.match(await card.innerText(), /Grammar/);
    await shot(page, 'b-02-verdict');

    // The verdict is kept with the connection: still there after a reload, and in Settings.
    await page.reload();
    await until(async () => /out of 100 on the short check/.test(await page.locator('main').innerText()), 'the stored verdict after a reload', { timeout: 20_000 });
    await page.goto('/settings');
    await until(async () => VERDICT.test(await page.locator('main').innerText()), 'the verdict in Settings', { timeout: 20_000 });
    assert.equal(await page.evaluate(() => localStorage.getItem('continuo.model-fitness.v1')), null, 'no device-local copy of the verdict');

    const calls = modelCalls();
    assert.ok(calls.length > 5, 'the model was really asked');
    assert.ok(
      calls.every((call) => call.status === 200),
      `every model request succeeded (${calls.map((call) => call.status).join(',')})`,
    );
    console.log(`  model requests: ${calls.length}; spent so far: $${bridgeStats().spent?.toFixed(4)}`);
    expectClean(problems);
  } finally {
    await context.close();
  }
});
