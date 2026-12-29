/**
 * Flow A — first run with no model.
 *
 * Welcome → choose French → reason and interests → "brand new" → skip the model → activities.
 * A simulated learner then does 14 activities in a row. The stream must never stall, every
 * activity must leave events in the device's log, and the Progress screen must reflect them.
 */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { closeBrowser, DESKTOP, expectClean, openApp, PHONE, shot } from '../lib/harness.mjs';
import { countBy, onboard, readEvents, streamState, waitForStream } from '../lib/flows.mjs';
import { createLearner, finishActivity, keepGoing } from '../lib/learner.mjs';

after(closeBrowser);

const ACTIVITIES = Number(process.env.E2E_ACTIVITIES ?? 14);

test('A · first run without a model: the stream keeps going and progress shows it', async () => {
  const { page, problems, context } = await openApp({ viewport: PHONE });
  try {
    await page.goto('/');
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await shot(page, 'a-01-welcome', { fullPage: false });

    await onboard(page, { lang: 'fr' });
    // App-only hosting: no account anywhere, and no server to talk to.
    assert.equal(await page.getByRole('button', { name: /sign in/i }).count(), 0, 'app-only mode must not offer sign-in');

    const first = await waitForStream(page);
    assert.ok(first.kind, 'an activity opens straight away');
    await shot(page, 'a-02-first-activity', { fullPage: false });

    const learner = createLearner();
    const kinds = [];
    for (let i = 0; i < ACTIVITIES; i++) {
      const state = await streamState(page);
      const done = await finishActivity(page, learner);
      kinds.push(done.kind);
      assert.ok(done.steps.length > 0, `activity ${i + 1} (${state.kind}) had something to do`);
      if (i === 1) await shot(page, 'a-03-between', { fullPage: false });
      await keepGoing(page);
    }
    console.log(`  kinds: ${kinds.join(', ')}`);
    const seen = new Set(kinds);
    assert.ok(seen.has('Spelling'), 'script work came up');
    assert.ok(seen.has('Sounds'), 'a sound drill came up');
    assert.ok(seen.has('Review'), 'a review came up');

    // Events are written: one completion per activity, and the work inside each.
    const events = await readEvents(page);
    const counts = countBy(events);
    assert.equal(counts['activity.completed'], ACTIVITIES, 'one activity.completed per activity');
    assert.ok(counts['item.review'] >= ACTIVITIES, 'reviews were recorded');
    assert.ok(counts['item.introduced'] > 0, 'new items were introduced');
    assert.ok(events.every((event) => typeof event.id === 'string' && Number.isFinite(event.ts)), 'every event has its envelope');

    // Progress reflects it.
    await page.getByRole('link', { name: 'Progress' }).first().click();
    await page.getByRole('heading', { level: 1, name: 'Progress' }).waitFor();
    const text = await page.locator('main').innerText();
    assert.match(text, /Balance over the last 7 days/);
    assert.match(text, /This week/);
    assert.doesNotMatch(text, /could not be loaded/);
    const studiedToday = await page.getByRole('list', { name: 'Days studied this week' }).innerText();
    assert.ok(studiedToday.length > 0);
    await shot(page, 'a-04-progress-phone');
    await page.setViewportSize(DESKTOP);
    await shot(page, 'a-05-progress-desktop');

    // Coming back later (a reload) picks the thread up: today's activities are still listed.
    await page.setViewportSize(PHONE);
    await page.goto('/learn');
    await waitForStream(page);
    const thread = await page.locator('main').innerText();
    assert.match(thread, /Earlier today|Spelling|Review/);
    assert.equal(countBy(await readEvents(page))['activity.completed'], ACTIVITIES, 'a reload neither loses nor invents activities');

    expectClean(problems);
  } finally {
    await context.close();
  }
});
