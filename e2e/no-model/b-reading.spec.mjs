/**
 * Flow B (no model) — there is something to read without a model.
 *
 * A brand-new learner with no model connected gets, among the spelling and the reviews:
 *   · a glossed micro-reading: one or two example sentences from the word list, built around
 *     words they are starting on, every unknown word tappable for its meaning, with audio, at
 *     most five words presented as new, and one question about what a sentence means (rule 3);
 *   · a culture note read as written, with a handful of key words, its image and credit where
 *     it has one, and its dated source — each source site named once.
 * Nothing asks for a model along the way, and what was read is in the log.
 */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { closeBrowser, expectClean, openApp, PHONE, shot, sleep } from '../lib/harness.mjs';
import { onboard, readEvents, streamState, waitForStream } from '../lib/flows.mjs';
import { createLearner, finishActivity, keepGoing } from '../lib/learner.mjs';

after(closeBrowser);

const ROOT = '[data-stream-focus]';
const MAX = Number(process.env.E2E_ACTIVITIES ?? 24);

async function checkReading(page) {
  const root = page.locator(ROOT);
  const text = root.getByRole('list', { name: 'The text' });
  await text.waitFor();
  const sentences = await text.locator(':scope > li').count();
  assert.ok(sentences >= 1 && sentences <= 2, `a micro-text: one or two sentences (${sentences})`);
  // The sentences as written (notes for screen readers, such as "new word", taken out).
  const lines = await text.evaluate((list) =>
    Array.from(list.querySelectorAll(':scope > li .tl')).map((node) => {
      const copy = node.cloneNode(true);
      copy.querySelectorAll('.sr-only').forEach((hidden) => hidden.remove());
      return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
    }),
  );
  for (const line of lines) assert.ok(line.split(/\s+/).length <= 9, `a short sentence: “${line}”`);

  // What is presented as new: five words at most, each with its meaning.
  const fresh = root.getByRole('region', { name: 'New in this text' });
  const newWords = (await fresh.count()) > 0 ? await fresh.locator('li').count() : 0;
  assert.ok(newWords >= 1, 'the reading introduces something');
  assert.ok(newWords <= 5, `at most five new words (${newWords})`);

  // Audio for each sentence, in the language being learned.
  const play = text.getByRole('button', { name: 'Play this sentence' });
  assert.equal(await play.count(), sentences, 'every sentence can be played');
  const before = await page.evaluate(() => window.__spoken?.length ?? 0);
  await play.first().click();
  await sleep(400);
  const spoken = await page.evaluate(() => window.__spoken ?? []);
  assert.ok(spoken.length > before, 'pressing play speaks the sentence');
  assert.match(spoken.at(-1).lang, /^fr/);

  // The English is not handed over (rule 11), and every word that is not known has a gloss.
  assert.ok((await root.getByRole('button', { name: /Show meaning/ }).count()) >= 1, 'translations are behind "Show meaning"');
  const word = text.locator('button').filter({ hasText: /\p{L}/u }).filter({ hasNotText: /Show meaning/ }).first();
  const surface = (await word.innerText()).split('\n')[0].trim();
  await word.click();
  const gloss = page.getByRole('dialog', { name: /^Meaning of / });
  await gloss.waitFor();
  const glossText = (await gloss.innerText()).replace(/\s+/g, ' ').trim();
  assert.ok(glossText.length > surface.length, `“${surface}” opens its meaning`);
  await page.keyboard.press('Escape');
  await gloss.waitFor({ state: 'hidden' });

  // It says where the sentences come from, and makes no claim about a model.
  assert.match(await root.innerText(), /Example sentences from the word list/);
  assert.doesNotMatch(await root.innerText(), /Written for you by/);
  await shot(page, 'b-reading');
  return { sentences, lines, newWords, tapped: surface, gloss: glossText.slice(0, 60) };
}

async function checkCulture(page) {
  const root = page.locator(ROOT);
  await sleep(300);
  const text = await root.innerText();
  const terms = root.getByRole('list', { name: 'Key words' });
  const found = { termsOnly: (await terms.count()) > 0 };
  if (found.termsOnly) {
    found.terms = await terms.locator(':scope > li').count();
    assert.ok(found.terms >= 1 && found.terms <= 5, `a beginner gets five key words at most (${found.terms})`);
  }
  const fresh = root.getByRole('region', { name: 'New in this text' });
  found.newWords = (await fresh.count()) > 0 ? await fresh.locator('li').count() : 0;
  assert.ok(found.newWords <= 5, `at most five new words (${found.newWords})`);
  const line = text.match(/As of[^\n]*/)?.[0] ?? '';
  assert.match(line, /As of \w+ \d{4}/, 'the note carries its date');
  const hosts = await root.locator('p:has(time) a').allInnerTexts();
  const names = hosts.map((host) => host.replace(/\s*\(source.*$/s, '').trim());
  assert.equal(new Set(names).size, names.length, `each source site is named once (${names.join(', ')})`);
  found.sources = names;
  const figure = root.locator('figure').first();
  if ((await figure.count()) > 0) {
    found.caption = (await figure.locator('figcaption').innerText()).replace(/\s+/g, ' ');
    assert.match(found.caption, /Image: .+ · .+ · Source/, 'the image has its credit');
    assert.match((await figure.locator('img').first().getAttribute('src')) ?? '', /\/media\/fr\//);
  }
  await shot(page, 'b-culture');
  return found;
}

test('B · no model: glossed micro-readings and culture notes come from the packs', async () => {
  const { page, problems, context } = await openApp({ viewport: PHONE });
  const learner = createLearner();
  const order = [];
  const found = {};
  try {
    await onboard(page, { lang: 'fr' });
    // At least a dozen activities, so that the mix can be looked at; more if a reading is slow to come.
    for (let i = 0; i < MAX && (i < 12 || !(found.reading && found.culture)); i++) {
      const state = await waitForStream(page);
      assert.ok(!state.blocked, 'the stream never ends up with nothing to offer');
      order.push(state.kind);
      assert.doesNotMatch(state.text, /Connect a model|needs a model/i, `${state.kind} does not ask for a model`);
      if (state.kind === 'Story' && !found.reading) {
        found.reading = await checkReading(page);
        found.readingReason = state.reason;
      }
      if (state.kind === 'Culture' && !found.culture) found.culture = await checkCulture(page);
      const done = await finishActivity(page, learner);
      assert.ok(done.steps.length > 0, `activity ${i + 1} (${state.kind}) had something to do`);
      await keepGoing(page);
    }
    console.log(`  order: ${order.join(' → ')}`);
    assert.ok(found.reading, `a reading came up without a model (order: ${order.join(' → ')})`);
    console.log(`  reading (${found.readingReason}): ${JSON.stringify(found.reading)}`);
    assert.ok(order.indexOf('Story') < 8, 'and it came early, not after everything else');
    assert.ok(found.culture, `a culture note came up without a model (order: ${order.join(' → ')})`);
    console.log(`  culture: ${JSON.stringify(found.culture)}`);
    // Conversations and model-written texts are not offered at all.
    for (const kind of order) assert.ok(!['Conversation', 'Retell', 'Feedback'].includes(kind), `${kind} needs a model and was not served`);

    const events = (await readEvents(page)).map((row) => row.event ?? row);
    const readings = events.filter((event) => event.type === 'activity.completed' && event.kind === 'story');
    assert.ok(readings.length >= 1 && readings.every((event) => event.strand === 'input'), 'the reading is in the log, as input');
    const culture = events.filter((event) => event.type === 'activity.completed' && event.kind === 'culture');
    assert.ok(culture.length >= 1 && culture.every((event) => typeof event.cultureId === 'string'), 'so is the culture note, by its id');
    const met = events.filter((event) => event.type === 'item.introduced' && event.source === 'story');
    assert.ok(met.length >= 1, 'words met in the reading are now being learned');
    assert.ok(met.length <= 3 * readings.length, 'three planned words per reading at most');
    // The engine balances time, not counts: a two-sentence reading is over quickly, so there
    // are many of them, but reading stays a modest share of the time spent.
    const done = events.filter((event) => event.type === 'activity.completed');
    const total = done.reduce((ms, event) => ms + event.ms, 0);
    const input = done.filter((event) => event.strand === 'input').reduce((ms, event) => ms + event.ms, 0);
    const byCount = order.filter((kind) => kind === 'Story' || kind === 'Culture').length / order.length;
    console.log(`  readings: ${readings.length}, culture notes: ${culture.length}, words met in readings: ${met.length}; input is ${((input / total) * 100).toFixed(0)} % of the time, ${(byCount * 100).toFixed(0)} % of the activities`);
    assert.ok(order.length >= 12, 'a dozen activities were done');
    assert.ok(input / total <= 0.4, `reading does not crowd out everything else (${((input / total) * 100).toFixed(0)} % of the time)`);
    for (const kind of ['Spelling', 'Review']) assert.ok(order.includes(kind), `${kind} still comes up`);
    // Never the same kind three times running.
    for (let i = 2; i < order.length; i++) assert.ok(!(order[i] === order[i - 1] && order[i] === order[i - 2]), `${order[i]} three times running at ${i + 1}`);
    expectClean(problems);
  } catch (error) {
    await shot(page, 'b-failure').catch(() => {});
    console.log(`  order so far: ${order.join(' → ')}`);
    throw error;
  } finally {
    await context.close();
  }
});
