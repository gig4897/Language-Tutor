/**
 * Flow D — the dictionary (needs no model).
 *
 * Look a word up, add it, find it in "Your words", search in English for a word outside the
 * course's core list, and then see the stream recycle the added word (product rule 13: what
 * the learner looks up enters the learner model and comes back in later practice).
 */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { closeBrowser, DESKTOP, expectClean, openApp, PHONE, shot, until } from '../lib/harness.mjs';
import { onboard, readEvents, streamState, waitForStream } from '../lib/flows.mjs';
import { createLearner, finishActivity, keepGoing } from '../lib/learner.mjs';

after(closeBrowser);

const flat = (rows) => rows.map((row) => row.event ?? row);

async function search(page, text) {
  const field = page.getByRole('searchbox').or(page.getByRole('textbox', { name: /Search French or English/ })).first();
  await field.fill(text);
  await until(async () => (await page.getByRole('region', { name: 'Results' }).locator('li').count()) > 0 || /Nothing found for that/.test(await page.locator('main').innerText()), `results for “${text}”`, { timeout: 20_000 });
  return page.getByRole('region', { name: 'Results' }).locator('li').allInnerTexts();
}

test('D · look up, add, find again, and meet the word in later practice', async () => {
  const { page, problems, context } = await openApp({ viewport: PHONE });
  try {
    await onboard(page, { lang: 'fr' });
    await waitForStream(page);
    const learner = createLearner();
    await finishActivity(page, learner);

    // Look a word up in French.
    await page.getByRole('link', { name: 'Dictionary' }).first().click();
    await page.getByRole('heading', { name: 'Look up any word' }).first().waitFor();
    const hits = await search(page, 'fromage');
    assert.ok(hits.length > 0, 'the dictionary finds “fromage”');
    assert.match(hits[0], /fromage/i);
    assert.match(hits.join(' '), /cheese/i, 'with its meaning');
    await page.getByRole('region', { name: 'Results' }).locator('li').first().getByRole('link').or(page.getByRole('region', { name: 'Results' }).locator('li').first().getByRole('button')).first().click();
    const add = page.getByRole('button', { name: 'Add to my words' });
    await add.waitFor();
    await shot(page, 'd-01-word', { fullPage: false });
    await add.click();
    await page.getByText('Added to your words.').waitFor();
    await shot(page, 'd-02-added', { fullPage: false });

    const added = flat(await readEvents(page)).filter((event) => event.type === 'item.introduced' && event.source === 'lookup');
    assert.equal(added.length, 1, 'adding writes one item.introduced (source: lookup)');
    const itemId = added[0].itemId;
    assert.match(itemId, /fromage/);
    console.log(`  added ${itemId}`);

    // English search for a word outside the course's 5,000-word core list.
    await page.goto('/dictionary');
    const english = await search(page, 'bakery');
    console.log(`  “bakery” → ${english.slice(0, 3).map((hit) => hit.replace(/\s+/g, ' ').slice(0, 50)).join(' | ')}`);
    assert.ok(english.length > 0, 'English search finds a word for “bakery”');
    assert.match(english.join(' '), /boulangerie/i);
    await shot(page, 'd-03-english-search', { fullPage: false });

    // It is in "Your words".
    await page.getByRole('link', { name: 'Progress' }).first().click();
    const words = page.getByRole('region', { name: 'Your words' });
    await words.waitFor();
    await until(async () => /fromage/.test(await words.innerText()), '“fromage” under Your words', { timeout: 15_000 });
    assert.match(await words.innerText(), /From your lens and lookups/);
    await page.setViewportSize(DESKTOP);
    await shot(page, 'd-04-your-words-desktop');
    await page.setViewportSize(PHONE);

    // And the stream brings it back: within the next few activities it is practised.
    await page.getByRole('link', { name: 'Learn' }).first().click();
    let practised = null;
    const kinds = [];
    for (let i = 0; i < 6 && !practised; i++) {
      const state = await waitForStream(page, 60_000);
      if (!state.kind && state.keepGoing) {
        await keepGoing(page);
        continue;
      }
      kinds.push(state.kind);
      let onScreen = false;
      await finishActivity(page, learner, {
        onStep: async () => {
          onScreen ||= /fromage/i.test(await page.locator('[data-stream-focus]').innerText().catch(() => ''));
        },
      });
      const events = flat(await readEvents(page));
      const mine = events.filter((event) => event.itemId === itemId && (event.type === 'item.review' || event.type === 'item.encounter'));
      if (mine.length > 0) practised = { at: kinds.length, kind: state.kind, events: mine.map((event) => event.type), onScreen };
      const next = await streamState(page);
      if (next.keepGoing) await keepGoing(page);
    }
    console.log(`  activities after adding: ${kinds.join(', ')}`);
    assert.ok(practised, `the added word came back within ${kinds.length} activities`);
    console.log(`  “fromage” came back in activity ${practised.at} (${practised.kind}): ${practised.events.join(', ')}`);
    expectClean(problems);
  } finally {
    await context.close();
  }
});
