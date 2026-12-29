/**
 * Flow I (with a model) — a conversation without a microphone or audio, and the one-time
 * question about the browser's own speech service.
 *
 * The browser here looks like desktop Chrome with its built-in speech recognition (which works
 * on Google's servers). So:
 *   1. with "Type instead of speaking" and "Read instead of listening" on, a conversation is
 *      typed and read: no microphone, no question about it, no audio controls;
 *   2. without them, the app asks — once, where the microphone is first wanted — before it
 *      uses the browser's service; "Type instead" is remembered, shown in Settings, and nothing
 *      is ever sent to the recogniser.
 */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { closeBrowser, expectClean, MODEL, openApp, PHONE, shot, sleep } from '../lib/harness.mjs';
import { connectOpenRouter, onboard, waitForStream } from '../lib/flows.mjs';
import { createLearner, finishActivity } from '../lib/learner.mjs';
import * as talk from '../lib/conversation.mjs';

after(closeBrowser);

const ROOT = '[data-stream-focus]';

/** Work through the stream until a conversation is in front of the learner. */
async function reachConversation(page, learner) {
  for (let i = 0; i < 8; i++) {
    const state = await waitForStream(page, 120_000);
    if (!state.kind && state.keepGoing) {
      await page.getByRole('button', { name: /^Keep going/ }).first().click();
      continue;
    }
    if (state.kind === 'Conversation') {
      await page.locator(ROOT).getByRole('button', { name: 'Start', exact: true }).waitFor();
      return state;
    }
    await finishActivity(page, learner, { stallMs: 45_000 });
  }
  throw new Error('No conversation came up in eight activities');
}

const controls = (page) =>
  page.evaluate((rootSelector) =>
    Array.from(document.querySelectorAll(`${rootSelector} button`))
      .filter((node) => node.offsetParent !== null)
      .map((node) => (node.getAttribute('aria-label') || node.textContent || '').trim().replace(/\s+/g, ' ')),
    ROOT,
  );

test('I · a conversation with "Type instead of speaking" and "Read instead of listening"', async () => {
  const { page, problems, context } = await openApp({ viewport: PHONE, model: true, recogniser: true });
  try {
    await onboard(page, { lang: 'fr', then: 'connect' });
    await connectOpenRouter(page, { model: MODEL });
    await page.goto('/settings');
    const section = page.getByRole('region', { name: 'Accessibility' });
    await section.getByRole('switch', { name: 'Type instead of speaking' }).click();
    await section.getByRole('switch', { name: 'Read instead of listening' }).click();
    assert.equal(await section.getByRole('switch', { name: 'Read instead of listening' }).getAttribute('aria-checked'), 'true');
    await sleep(400);
    await page.getByRole('link', { name: 'Learn' }).first().click();

    await reachConversation(page, createLearner());
    assert.match(await page.locator(ROOT).innerText(), /You will type your side of the conversation/);
    await talk.startConversation(page);
    await sleep(400);
    const names = await controls(page);
    assert.deepEqual(names.filter((name) => /Start speaking|Tap to speak|Speak instead|microphone/i.test(name)), [], 'no microphone control');
    assert.deepEqual(names.filter((name) => /^(Play|Hear)\b|Turn the voice/.test(name)), [], 'no audio control');
    assert.equal(await page.getByTestId('vendor-speech-listen').count(), 0, 'and no question about the browser’s recogniser: the microphone is not wanted');
    const reply = await talk.say(page, 'Bonjour !');
    assert.ok(reply.reply.length > 0, 'a typed turn gets its reply, as text');
    await shot(page, 'i-07-task-typed', { fullPage: false });
    assert.equal(await page.evaluate(() => window.__recognitionStarts), 0);
    assert.equal(await page.evaluate(() => (window.__spoken ?? []).length), 0, 'nothing was spoken aloud');
    expectClean(problems);
  } finally {
    await context.close();
  }
});

test('I · the browser’s speech recognition is asked about once, and not used without a yes', async () => {
  const { page, problems, context } = await openApp({ viewport: PHONE, model: true, recogniser: true });
  try {
    await onboard(page, { lang: 'fr', then: 'connect' });
    await connectOpenRouter(page, { model: MODEL });
    await page.getByRole('link', { name: /Start learning|Back to learning/ }).click();
    await page.waitForURL('**/learn');
    await reachConversation(page, createLearner());
    await talk.startConversation(page);

    // Where the microphone is first wanted, the question — in plain words — and typing already possible.
    const question = page.getByTestId('vendor-speech-listen');
    await question.waitFor({ timeout: 15_000 });
    assert.match(await question.innerText(), /Your browser can turn speech into text, but it does that on its maker’s servers \(Google for Chrome, Microsoft for Edge\)\. Use it\? You can type instead, or connect a provider that transcribes speech\./);
    await shot(page, 'i-08-vendor-question', { fullPage: false });
    assert.equal(await page.evaluate(() => window.__recognitionStarts), 0, 'nothing has gone to the recogniser');
    assert.ok((await page.locator(`${ROOT} form input, ${ROOT} form textarea`).count()) > 0, 'the text field is there without answering');

    await question.getByRole('button', { name: 'Type instead' }).click();
    await question.waitFor({ state: 'hidden' });
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('continuo.speech-consent.v1') ?? '{}')), { listen: 'denied' }, 'the answer is kept on this device');
    const reply = await talk.say(page, 'Bonjour !');
    assert.ok(reply.reply.length > 0);
    assert.equal(await page.getByTestId('vendor-speech-listen').count(), 0, 'it is not asked again');
    assert.equal(await page.evaluate(() => window.__recognitionStarts), 0);

    // The answer is shown under About and privacy, and can be changed there.
    await page.goto('/settings');
    const about = page.getByRole('region', { name: 'About and privacy' });
    const listen = about.getByRole('switch', { name: 'Use the browser’s speech recognition' });
    await listen.waitFor();
    assert.equal(await listen.getAttribute('aria-checked'), 'false');
    assert.match(await about.innerText(), /You said no\./);
    assert.match(await about.innerText(), /goes only to the model you connected, unless you choose your browser’s own speech service/);
    await shot(page, 'i-09-privacy-settings');
    await listen.click();
    assert.equal(await listen.getAttribute('aria-checked'), 'true');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('continuo.speech-consent.v1') ?? '{}').listen), 'granted');
    assert.match(await about.innerText(), /You said yes\./);

    expectClean(problems);
  } catch (error) {
    await shot(page, 'i-failure').catch(() => {});
    throw error;
  } finally {
    await context.close();
  }
});

test('I · after a yes in Settings, the microphone is offered and the question is not asked', async () => {
  const { page, problems, context } = await openApp({ viewport: PHONE, model: true, recogniser: true });
  try {
    await onboard(page, { lang: 'fr', then: 'connect' });
    await connectOpenRouter(page, { model: MODEL });
    await page.goto('/settings');
    const listen = page.getByRole('region', { name: 'About and privacy' }).getByRole('switch', { name: 'Use the browser’s speech recognition' });
    await listen.waitFor();
    assert.match(await page.getByRole('region', { name: 'About and privacy' }).innerText(), /Not asked yet/);
    await listen.click();
    await page.goto('/learn');
    await reachConversation(page, createLearner());
    assert.match(await page.locator(ROOT).innerText(), /Speak or type — whichever suits you now/);
    await talk.startConversation(page);
    await page.locator(ROOT).getByRole('button', { name: /Start speaking|Tap to speak/ }).first().waitFor({ timeout: 15_000 });
    assert.equal(await page.getByTestId('vendor-speech-listen').count(), 0);
    // Typing is still one tap away.
    assert.ok((await page.locator(ROOT).getByRole('button', { name: 'Type instead' }).count()) > 0);
    await shot(page, 'i-10-mic-offered', { fullPage: false });
    expectClean(problems);
  } catch (error) {
    await shot(page, 'i-failure-mic').catch(() => {});
    throw error;
  } finally {
    await context.close();
  }
});
