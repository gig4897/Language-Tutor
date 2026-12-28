/**
 * Own-server mode — the app served by `server/selfhost.ts`, with accounts, sync and the model
 * pass-through ("This server's model").
 *
 * Create an account on one device, learn a little, sign in on a second device and find the
 * progress and preferences there; use the server's model for a story and a conversation (the
 * reply really streams through the pass-through); sign out; delete the account (password asked
 * every time). The test account is removed at the end whatever happens.
 *
 * Needs the server running (see e2e/README.md) at E2E_SERVER_URL, with ALLOW_SIGNUP=true and a
 * MODEL_UPSTREAM. The model name the upstream needs is E2E_MODEL.
 */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { closeBrowser, DESKTOP, expectClean, MODEL, openApp, PHONE, shot, sleep, until } from '../lib/harness.mjs';
import { onboard, readEvents, streamState, waitForStream } from '../lib/flows.mjs';
import { createLearner, finishActivity, keepGoing } from '../lib/learner.mjs';
import * as talk from '../lib/conversation.mjs';

after(closeBrowser);

const SERVER = process.env.E2E_SERVER_URL ?? 'http://127.0.0.1:8090';
const EMAIL = `e2e-${Date.now()}@example.test`;
const PASSWORD = 'correct horse battery 42';
const ROOT = '[data-stream-focus]';
const flat = (rows) => rows.map((row) => row.event ?? row);
const ids = (rows) => flat(rows).map((event) => event.id).sort();

async function account(page) {
  await page.goto('/settings');
  const section = page.getByRole('region', { name: 'Account' });
  await section.waitFor();
  return section;
}

async function waitSynced(page, section) {
  await until(async () => /Up to date|Synced|In step|Everything is saved/i.test(await section.innerText()) && !/not reached|waiting to/i.test(await section.innerText()), 'sync to finish', { timeout: 30_000 });
}

test('own server: account, sync between two devices, this server’s model, sign out, delete', async () => {
  const health = await (await fetch(`${SERVER}/api/health`)).json();
  assert.equal(health.ok, true, `the server at ${SERVER} is up`);
  assert.equal(health.sync, true);
  assert.equal(health.model, true, 'the server has a model to pass requests to (MODEL_UPSTREAM)');
  assert.equal(health.signup, true, 'sign-up is open for this run (ALLOW_SIGNUP=true)');

  const phone = await openApp({ viewport: PHONE, base: SERVER });
  const laptop = await openApp({ viewport: DESKTOP, base: SERVER });
  let deleted = false;

  // How many requests the app has running on the server's model at once, and what they are.
  const inFlight = new Map();
  const load = { peak: 0, refused: [] };
  const describe = (request) => {
    try {
      const body = JSON.parse(request.postData() ?? '{}');
      return body.response_format?.json_schema?.name ?? (body.stream ? 'stream' : `text:${String(body.messages?.at(-1)?.content ?? '').slice(0, 40).replace(/\s+/g, ' ')}`);
    } catch {
      return 'request';
    }
  };
  laptop.page.on('request', (request) => {
    if (!request.url().includes('/api/model/') || request.method() !== 'POST') return;
    inFlight.set(request, describe(request));
    load.peak = Math.max(load.peak, inFlight.size);
  });
  const settle = (request) => inFlight.delete(request);
  laptop.page.on('requestfinished', settle);
  laptop.page.on('requestfailed', settle);
  laptop.page.on('response', (response) => {
    if (response.status() === 429 && response.url().includes('/api/model/')) load.refused.push([...inFlight.values()]);
  });
  try {
    /* ── device one: learn a little as a guest, then make an account ── */
    await onboard(phone.page, { lang: 'fr' });
    await waitForStream(phone.page);
    const learner = createLearner();
    for (let i = 0; i < 2; i++) {
      await finishActivity(phone.page, learner);
      if (i < 1) await keepGoing(phone.page);
    }
    // A preference, to see it travel.
    await phone.page.goto('/settings');
    await phone.page.getByRole('region', { name: 'Accessibility' }).getByRole('radio', { name: '130 percent' }).click();
    await sleep(400);

    let section = await account(phone.page);
    assert.match(await section.innerText(), /You are using the app as a guest/);
    await shot(phone.page, 'o-01-guest', { fullPage: false });
    await section.getByRole('button', { name: 'Sign in or create an account' }).click();
    const sheet = phone.page.getByRole('dialog', { name: 'Create an account' });
    await sheet.waitFor();
    assert.match(await sheet.innerText(), /This server keeps your learning history and your email — never your model key/);
    await sheet.getByLabel('Email').fill(EMAIL);
    await sheet.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await shot(phone.page, 'o-02-create-account', { fullPage: false });
    await sheet.getByRole('button', { name: 'Create account' }).click();
    await until(async () => (await section.innerText()).includes(EMAIL), 'to be signed in', { timeout: 20_000 });
    await waitSynced(phone.page, section);
    const onPhone = ids(await readEvents(phone.page));
    console.log(`  phone: signed up as ${EMAIL}; ${onPhone.length} events synced`);
    await shot(phone.page, 'o-03-signed-in', { fullPage: false });

    /* ── device two: sign in, and everything is there ── */
    await laptop.page.goto('/');
    await laptop.page.getByRole('heading', { level: 1 }).first().waitFor();
    await shot(laptop.page, 'o-04-second-device-welcome', { fullPage: false });
    await laptop.page.getByRole('button', { name: 'Sign in' }).first().click();
    const signIn = laptop.page.getByRole('dialog', { name: /Sign in|Create an account/ });
    await signIn.waitFor();
    const existing = signIn.getByRole('radio', { name: 'I have an account' });
    if ((await existing.count()) > 0) await existing.click();
    await signIn.getByLabel('Email').fill(EMAIL);
    await signIn.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await signIn.getByRole('button', { name: 'Sign in' }).click();
    await until(async () => ids(await readEvents(laptop.page)).length >= onPhone.length, 'the phone’s events to arrive on the laptop', { timeout: 30_000 });
    assert.deepEqual(ids(await readEvents(laptop.page)), onPhone, 'the same events, by id');
    // Straight into learning French, with the text size chosen on the phone.
    await laptop.page.goto('/learn');
    await waitForStream(laptop.page, 30_000);
    assert.match(await laptop.page.locator('body').innerText(), /Français/);
    assert.equal(await laptop.page.evaluate(() => getComputedStyle(document.documentElement).fontSize), '20.8px', 'the 130 % text size came across');
    await laptop.page.goto('/progress');
    await laptop.page.getByRole('region', { name: 'Your words' }).waitFor();
    await shot(laptop.page, 'o-05-second-device-progress');
    console.log('  laptop: signed in; events, language and text size arrived');

    /* ── this server's model ── */
    await laptop.page.goto('/connect');
    await laptop.page.getByRole('radio', { name: /This server’s model/ }).click();
    assert.match(await laptop.page.locator('main').innerText(), /there is no key to paste/);
    await laptop.page.getByLabel('Model', { exact: true }).fill(MODEL);
    await laptop.page.getByRole('button', { name: 'Test the connection' }).click();
    await laptop.page.getByRole('button', { name: 'Save and use this model' }).waitFor({ timeout: 120_000 });
    await shot(laptop.page, 'o-06-server-model-tested');
    await laptop.page.getByRole('button', { name: 'Save and use this model' }).click();
    await laptop.page.getByText('Connected', { exact: true }).waitFor();
    const card = laptop.page.getByRole('article').first();
    assert.match(await card.innerText(), /on this server/);
    assert.match(await card.innerText(), /Your own server · no key needed/);
    await laptop.page.getByRole('link', { name: /Start learning|Back to learning/ }).click();

    const seen = {};
    const order = [];
    for (let i = 0; i < 12 && !(seen.story && seen.turn); i++) {
      const state = await waitForStream(laptop.page, 120_000);
      if (!state.kind && state.keepGoing) {
        await keepGoing(laptop.page);
        continue;
      }
      order.push(state.kind);
      if (state.kind === 'Story' && !seen.story) {
        await laptop.page.locator(`${ROOT} [aria-label="The text"]`).waitFor();
        const text = await laptop.page.locator(ROOT).innerText();
        // A reading got ready before the model was connected is from the word list; the ones
        // after it are written by the model.
        if (/Written for you by/.test(text)) {
          seen.story = text;
          await shot(laptop.page, 'o-07-story-from-server-model');
        } else {
          assert.match(text, /Example sentences from the word list/);
          seen.fromWordList = true;
        }
      }
      if (state.kind === 'Conversation' && !seen.turn) {
        await talk.startConversation(laptop.page);
        await talk.say(laptop.page, 'Bonjour !');
        seen.turn = await talk.say(laptop.page, "Je voudrais une baguette, s'il vous plaît.");
        await talk.endConversation(laptop.page);
        await talk.readDebrief(laptop.page);
        await laptop.page.locator(ROOT).getByRole('button', { name: 'Continue' }).click();
      } else {
        await finishActivity(laptop.page, learner, { stallMs: 45_000 });
      }
      const between = await streamState(laptop.page);
      if (between.keepGoing) await keepGoing(laptop.page).catch(() => {});
    }
    console.log(`  laptop, with this server’s model: ${order.join(' → ')}`);
    assert.ok(seen.story, 'a story written through the pass-through');
    assert.match(seen.story, /Written for you by .+ on this server/s);
    assert.ok(seen.turn, 'a conversation turn through the pass-through');
    console.log(`  reply “${seen.turn.reply}”: first text after ${seen.turn.firstTextMs} ms, grew ${seen.turn.growth.length}×, turn open after ${seen.turn.turnOpenMs} ms, settled after ${seen.turn.settledMs} ms`);

    /* ── both ways: what the laptop did reaches the phone ── */
    section = await account(laptop.page);
    await section.getByRole('button', { name: 'Sync now' }).click();
    await waitSynced(laptop.page, section);
    const onLaptop = ids(await readEvents(laptop.page));
    assert.ok(onLaptop.length > onPhone.length);
    section = await account(phone.page);
    await section.getByRole('button', { name: 'Sync now' }).click();
    await until(async () => ids(await readEvents(phone.page)).length === onLaptop.length, 'the laptop’s events to reach the phone', { timeout: 30_000 });
    assert.deepEqual(ids(await readEvents(phone.page)), onLaptop);
    console.log(`  phone: now has all ${onLaptop.length} events`);
    // The model connection did not travel: it is the device's, never the account's.
    await phone.page.goto('/connect');
    await phone.page.getByRole('radiogroup', { name: 'How to connect' }).waitFor();
    assert.equal(await phone.page.getByRole('article').count(), 0, 'connections and keys are not synced');

    /* ── sign out on the laptop ── */
    section = await account(laptop.page);
    await section.getByRole('button', { name: 'Sign out' }).click();
    const out = laptop.page.getByRole('dialog', { name: 'Sign out of this device?' });
    await out.waitFor();
    await shot(laptop.page, 'o-08-sign-out', { fullPage: false });
    await out.getByRole('button', { name: /remove it/i }).click();
    await until(async () => /welcome/.test(laptop.page.url()) || /guest/.test(await laptop.page.locator('body').innerText()), 'to be signed out', { timeout: 20_000 });
    assert.equal((await readEvents(laptop.page)).length, 0, 'and, as asked, nothing of the learner is left on the laptop');
    const session = await laptop.page.evaluate(() => fetch('/api/auth/get-session', { credentials: 'include' }).then((response) => response.json()).catch(() => null));
    assert.ok(!session?.user, 'the server no longer has a session for the laptop');

    /* ── delete the account from the phone: the password is asked every time ── */
    section = await account(phone.page);
    await section.getByRole('button', { name: 'Delete account…' }).click();
    const dialog = phone.page.getByRole('dialog', { name: 'Delete your account?' });
    await dialog.waitFor();
    assert.match(await dialog.innerText(), new RegExp(`permanently deletes the account for ${EMAIL.replace(/[.+]/g, '\\$&')}`));
    const password = dialog.getByLabel('Your password');
    await password.waitFor();
    await dialog.getByRole('button', { name: 'Delete everything' }).click();
    await dialog.getByText('Enter your password to confirm.').waitFor();
    await password.fill('not the password');
    await dialog.getByRole('button', { name: 'Delete everything' }).click();
    await dialog.getByText("That password isn't right.").waitFor({ timeout: 15_000 });
    await shot(phone.page, 'o-09-delete-wrong-password', { fullPage: false });
    await password.fill(PASSWORD);
    await dialog.getByRole('button', { name: 'Delete everything' }).click();
    await phone.page.getByText('Account deleted').first().waitFor({ timeout: 15_000 });
    deleted = true;
    await until(async () => /guest/.test(await phone.page.getByRole('region', { name: 'Account' }).innerText()), 'the phone to be a guest again', { timeout: 15_000 });
    // "For every device": the account's history is gone from this device too, as the dialog said.
    assert.equal((await readEvents(phone.page)).length, 0, 'the deleted account’s history is not left behind on the phone');
    const again = await fetch(`${SERVER}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', origin: SERVER }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
    assert.ok(again.status === 401 || again.status === 403 || again.status === 400, `the account is gone from the server (sign-in answers ${again.status})`);

    console.log(`  most model requests at once: ${load.peak}; refused by the server (429): ${load.refused.length}`);
    for (const running of load.refused) console.log(`    refused while running: ${running.join(', ')}`);
    // The one failed request is the deliberate wrong password on the delete dialog.
    expectClean(phone.problems, [/DELETE .*\/api\/account$/, /status of 400 .*\/api\/account/]);
    expectClean(laptop.problems);
  } catch (error) {
    await shot(phone.page, 'o-failure-phone').catch(() => {});
    await shot(laptop.page, 'o-failure-laptop').catch(() => {});
    throw error;
  } finally {
    if (!deleted) {
      // Leave no test account behind: sign in over HTTP and delete it.
      try {
        const signIn = await fetch(`${SERVER}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', origin: SERVER }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
        const cookie = signIn.headers.getSetCookie?.().map((value) => value.split(';')[0]).join('; ');
        if (signIn.ok && cookie) await fetch(`${SERVER}/api/account`, { method: 'DELETE', headers: { 'content-type': 'application/json', origin: SERVER, cookie }, body: JSON.stringify({ password: PASSWORD }) });
      } catch {
        console.log(`  could not remove ${EMAIL}; remove it by hand`);
      }
    }
    await phone.context.close();
    await laptop.context.close();
  }
});
