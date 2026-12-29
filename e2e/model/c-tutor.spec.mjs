/**
 * Flow C — learning with a real model.
 *
 * One sitting, from a fresh learner: a generated story (tappable words, glosses, audio, questions),
 * a task conversation (typed turns, a deliberately broken sentence, a request for a hint), its
 * debrief, the feedback activity on the learner's own error, a fluency activity after it, and a
 * culture or slang reading with its image, credit and dated source.
 *
 * The product rules that can be observed from the page are checked as they come up:
 *   rule 7  — no correction during the conversation; at most three, after it;
 *   rule 11 — no answer or translation handed over before an attempt;
 *   rule 6  — the tutor's replies stay short;
 *   rule 14 — culture content carries its dated source, and every image its credit.
 */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { bridgeStats, closeBrowser, expectClean, MODEL, modelCalls, openApp, PHONE, shot, sleep } from '../lib/harness.mjs';
import { connectOpenRouter, countBy, LANGUAGE_NAME, onboard, readEvents, streamState, waitForStream } from '../lib/flows.mjs';
import { createLearner, finishActivity } from '../lib/learner.mjs';
import * as talk from '../lib/conversation.mjs';

after(closeBrowser);

const ROOT = '[data-stream-focus]';
const LANG = process.env.E2E_LANG ?? 'fr';
const MAX_ACTIVITIES = Number(process.env.E2E_MAX_ACTIVITIES ?? 24);
const words = (text) => text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

/** The learner's side of the conversation, per language: a greeting, a broken sentence, and the mistakes in it. */
const SCRIPT = {
  fr: {
    greeting: 'Bonjour !',
    broken: "Je vouloir un baguette et deux croissant, s'il vous plaît.",
    fixes: [
      ['Je vouloir', 'Je voudrais'],
      ['un baguette', 'une baguette'],
      ['deux croissant', 'deux croissants'],
    ],
    fragments: /vouloir|un baguette|croissant/,
    more: ["Alors, deux pains au chocolat, s'il vous plaît.", "C'est combien ?", 'Voilà. Merci, au revoir !', 'Oui, merci.', 'Non, merci. Au revoir !'],
  },
};

async function checkStory(page, name) {
  const root = page.locator(ROOT);
  const text = root.getByRole('list', { name: 'The text' });
  await text.waitFor();
  const sentences = await text.locator(':scope > li').count();
  // A brand-new learner gets a micro-text (rule 3): one or two short sentences, and at most
  // five words presented as new — not eleven.
  assert.ok(sentences >= 1 && sentences <= 2, `a beginner's text is one or two sentences (${sentences})`);
  const fresh = root.getByRole('region', { name: 'New in this text' });
  const newWords = (await fresh.count()) > 0 ? await fresh.locator('li').count() : 0;
  assert.ok(newWords <= 5, `at most five new words in a beginner's reading (${newWords})`);

  // Audio: the whole text, and each sentence.
  await root.getByRole('button', { name: /Listen/ }).first().waitFor();
  assert.ok((await text.getByRole('button', { name: 'Play this sentence' }).count()) >= 1, 'each sentence can be played');
  const before = await page.evaluate(() => window.__spoken?.length ?? 0);
  await text.getByRole('button', { name: 'Play this sentence' }).first().click();
  await sleep(400);
  const spoken = await page.evaluate(() => window.__spoken ?? []);
  assert.ok(spoken.length > before, 'pressing play speaks the sentence');
  assert.match(spoken.at(-1).lang, new RegExp(`^${LANG}`), 'in the language being learned');

  // Words are tappable and carry a gloss; the sentence's English stays hidden until asked for (rule 11).
  assert.ok((await root.getByRole('button', { name: /Show meaning/ }).count()) >= 1, 'translations are behind "Show meaning"');
  const word = text.locator('button').filter({ hasText: /\p{L}/u }).filter({ hasNotText: /Show meaning/ }).first();
  const surface = (await word.innerText()).split('\n')[0].trim();
  await word.click();
  const gloss = page.getByRole('dialog', { name: /^Meaning of / });
  await gloss.waitFor();
  const glossText = (await gloss.innerText()).trim();
  assert.ok(glossText.length > 0, `“${surface}” opens a gloss`);
  await shot(page, `c-${name}-gloss`, { fullPage: false });
  await page.keyboard.press('Escape');
  await gloss.waitFor({ state: 'hidden' });

  // It says who wrote it and that it was checked.
  assert.match(await root.innerText(), /Written for you by .+ checked word by word/s);
  await shot(page, `c-${name}`);

  // Questions follow.
  await root.getByRole('button', { name: 'On to the questions' }).click();
  const questions = root.getByRole('region', { name: 'Questions' });
  await questions.waitFor();
  assert.ok((await questions.locator('button[aria-pressed]').count()) >= 2, 'a comprehension question with options');
  await shot(page, `c-${name}-questions`, { fullPage: false });
  return { sentences, newWords, glossOf: surface, gloss: glossText.replace(/\s+/g, ' ').slice(0, 80) };
}

async function checkCulture(page) {
  const root = page.locator(ROOT);
  await sleep(500);
  const text = await root.innerText();
  const figure = root.locator('figure').first();
  const hasImage = (await figure.count()) > 0;
  const found = { image: hasImage, provenance: /As of\s+\w+/.test(text) };
  // A beginner's culture reading presents five words as new at most, and names each source site once.
  const fresh = root.getByRole('region', { name: 'New in this text' });
  found.newWords = (await fresh.count()) > 0 ? await fresh.locator('li').count() : 0;
  assert.ok(found.newWords <= 5, `at most five new words in a beginner's culture reading (${found.newWords})`);
  const hosts = (await root.locator('p:has(time) a').allInnerTexts()).map((host) => host.replace(/\s*\(source.*$/s, '').trim());
  assert.equal(new Set(hosts).size, hosts.length, `each source site is named once (${hosts.join(', ')})`);
  found.sources = hosts;
  if (hasImage) {
    const img = figure.locator('img').first();
    found.alt = await img.getAttribute('alt');
    found.loaded = await img.evaluate((node) => node.complete && node.naturalWidth > 0).catch(() => false);
    found.caption = (await figure.locator('figcaption').innerText()).replace(/\s+/g, ' ');
    found.src = await img.getAttribute('src');
  }
  found.provenanceLine = text.match(/As of[^\n]*/)?.[0] ?? null;
  await shot(page, 'c-culture');
  return found;
}

async function runConversation(page) {
  const script = SCRIPT[LANG];
  const root = page.locator(ROOT);
  const brief = await talk.readBriefing(page);
  await shot(page, 'c-task-briefing');
  await talk.startConversation(page);
  const opening = (await talk.transcript(page))[0];
  assert.equal(opening.who, 'tutor', 'the tutor opens, in character');

  const replies = [];
  const turn = async (text) => {
    const result = await talk.say(page, text);
    assert.equal(result.failed, false, `a reply arrived for “${text}”`);
    if (result.reply) replies.push({ said: text, reply: result.reply, ms: result.settledMs, progress: result.progress });
    return result;
  };

  await turn(script.greeting);
  // A deliberately broken sentence: the tutor must carry on, not correct it (rule 7).
  const afterBroken = await turn(script.broken);
  const lines = await talk.transcript(page);
  const mine = lines.filter((line) => line.who === 'learner').at(-1);
  assert.equal(mine.text, script.broken, 'what the learner said stands as they said it');
  assert.doesNotMatch(afterBroken.reply, /voudrais une baguette|une baguette et deux croissants/i, 'the reply does not model the corrected sentence back');
  assert.doesNotMatch(afterBroken.reply, /\b(should|correct|mistake|you mean|on dit|il faut dire)\b/i, 'no correction in the flow of the conversation');
  await shot(page, 'c-task-after-broken', { fullPage: false });

  // Nothing is handed over unasked (rule 11): no hint on screen, translations behind "Show meaning".
  assert.equal(await page.getByTestId('hint').count(), 0);
  assert.ok((await root.getByRole('button', { name: /Show meaning/ }).count()) >= 1);

  // Asking for a hint gives a start first, the whole phrase only on a second request.
  let ended = afterBroken.ended;
  let hint = null;
  if (!ended) {
    hint = await talk.askForHint(page);
    assert.match(hint.starter, /…$/, 'the first hint is only a start');
    if (hint.whole) assert.ok(hint.whole.length > hint.starter.length, 'the whole phrase comes on a second request');
    await shot(page, 'c-task-hint', { fullPage: false });
    ended = (await turn(hint.whole || script.more[0])).ended;
  }
  for (const text of script.more) {
    if (ended || replies.length >= 8) break;
    ended = (await turn(text)).ended;
  }
  if (!ended) await talk.endConversation(page);
  const debrief = await talk.readDebrief(page);
  await shot(page, 'c-task-debrief');
  return { brief, opening: opening.text, replies, hint, debrief, learnerTurns: (await talk.transcript(page)).filter((line) => line.who === 'learner').length };
}

test(`C · a sitting with a real model (${LANGUAGE_NAME[LANG]}, ${MODEL})`, async () => {
  const { page, problems, context } = await openApp({ viewport: PHONE, model: true });
  const learner = createLearner();
  const order = [];
  const found = {};
  try {
    await onboard(page, { lang: LANG, then: 'connect' });
    await connectOpenRouter(page, { model: MODEL });
    await page.getByRole('link', { name: /Start learning|Back to learning/ }).click();
    await page.waitForURL('**/learn');

    const wanted = () => found.story && found.task && found.feedback && found.fluency && found.culture;
    for (let i = 0; i < MAX_ACTIVITIES && !wanted(); i++) {
      const state = await waitForStream(page, 120_000);
      if (!state.kind && state.keepGoing) {
        await page.getByRole('button', { name: /^Keep going/ }).first().click();
        continue;
      }
      assert.ok(!state.blocked, 'the stream never ends up with nothing to offer');
      order.push(state.kind);
      console.log(`  ${order.length}. ${state.kind} — ${state.reason}`);

      if (state.kind === 'Story' && !found.story) found.story = await checkStory(page, 'story');
      if (state.kind === 'Culture' && !found.culture) found.culture = await checkCulture(page);

      if (state.kind === 'Conversation' && !found.task) {
        found.task = await runConversation(page);
        await page.locator(ROOT).getByRole('button', { name: 'Continue' }).click();
      } else if (state.kind === 'Conversation') {
        // A later conversation: say hello and leave it there.
        await talk.startConversation(page);
        await talk.say(page, SCRIPT[LANG].greeting);
        await talk.endConversation(page);
        await talk.readDebrief(page);
        await page.locator(ROOT).getByRole('button', { name: 'Continue' }).click();
      } else if (state.kind === 'Feedback') {
        const items = await talk.workThroughFeedback(page, SCRIPT[LANG].fixes);
        if (!found.feedback) {
          found.feedback = items;
          found.feedbackAt = order.length;
        }
        await shot(page, 'c-feedback-done', { fullPage: false });
      } else {
        if ((state.kind === 'Retell' || state.kind === 'Shadowing' || state.kind === 'Speed read') && found.feedback && !found.fluency) {
          found.fluency = { kind: state.kind, at: order.length, text: (await page.locator(ROOT).innerText()).slice(0, 400) };
          await shot(page, 'c-fluency');
        }
        await finishActivity(page, learner, { stallMs: 45_000 });
      }
      const between = await waitForStream(page, 120_000);
      if (!between.kind && between.keepGoing) await page.getByRole('button', { name: /^Keep going/ }).first().click();
    }
    console.log(`  order: ${order.join(' → ')}`);

    /* ── the story ── */
    assert.ok(found.story, 'a generated story came up');
    console.log(`  story: ${found.story.sentences} sentence(s), ${found.story.newWords} new word(s); “${found.story.glossOf}” → ${found.story.gloss}`);

    /* ── the conversation and its rules ── */
    assert.ok(found.task, 'a task conversation came up');
    const { replies, debrief, learnerTurns, hint } = found.task;
    assert.ok(learnerTurns >= 4, `at least four learner turns (${learnerTurns})`);
    const lengths = replies.map((entry) => words(entry.reply));
    console.log(`  conversation: ${learnerTurns} turns; tutor reply lengths (words): ${lengths.join(', ')}; goal ${debrief.goalMet ? 'met' : 'not met'}`);
    for (const entry of replies) console.log(`    > ${entry.said}\n    < ${entry.reply}  [${entry.progress?.done}/${entry.progress?.of}, ${entry.ms} ms]`);
    assert.ok(Math.max(...lengths) <= 30, 'every reply is within the length budget (30 words)');
    assert.ok(lengths.reduce((a, b) => a + b, 0) / lengths.length <= 16, 'replies are short on average, as a beginner needs');
    if (hint) console.log(`  hint: “${hint.starter}” then “${hint.whole}”`);
    assert.ok(replies.some((entry) => entry.progress && entry.progress.done > 0), 'the goal tracker moved during the conversation');
    assert.match(debrief.wentWell, /\S{3,}/, 'the debrief says something specific that went well');
    assert.match(debrief.text, /Looked over by .+ It can miss things or get them wrong/s);
    assert.match(debrief.next, /a closer look at (one|two|three) things? you said|Nothing to correct came up/);

    /* ── feedback on the learner's own error, straight after the task ── */
    assert.ok(found.feedback, 'the feedback activity came up');
    assert.equal(order[found.feedbackAt - 2], 'Conversation', 'feedback follows the conversation directly');
    assert.ok(found.feedback.length >= 1 && found.feedback.length <= 3, `one to three things to look at (${found.feedback.length})`);
    for (const item of found.feedback) {
      console.log(`  feedback [${item.move}]: said “${item.said}” → tried “${item.firstTry ?? '—'}” → ${item.verdicts.join(' / ') || 'shown: ' + item.modelAnswer}`);
      // Only the learner's own words can be corrected — never something they did not say.
      const mine = found.task.replies.map((entry) => entry.said.toLocaleLowerCase());
      const quoted = item.said.toLocaleLowerCase().replace(/[.!?]+$/, '');
      assert.ok(
        mine.some((line) => line.includes(quoted)),
        `“${item.said}” is something the learner really said`,
      );
      // A clue for self-repair must not contain the repaired sentence (rule 11).
      if (item.clue && item.firstTry) assert.ok(!item.clue.includes(item.firstTry), 'the clue does not give the answer away');
    }

    assert.ok(
      found.feedback.some((item) => SCRIPT[LANG].fragments.test(item.said)),
      'the deliberately broken sentence is among the things looked at',
    );
    const spurious = found.feedback.filter((item) => !SCRIPT[LANG].fragments.test(item.said));
    if (spurious.length > 0) {
      const list = spurious.map((item) => `“${item.said}” → “${item.modelAnswer ?? '?'}”`).join('; ');
      console.log(`  NOTE: ${spurious.length} correction(s) of something that was not wrong: ${list}`);
    }

    /* ── a fluency activity follows ── */
    assert.ok(found.fluency, `a retell, shadowing or speed read came up after the feedback (order: ${order.join(' → ')})`);
    console.log(`  fluency: ${found.fluency.kind} at position ${found.fluency.at}`);

    /* ── culture or slang: image, credit, dated source ── */
    assert.ok(found.culture, `a culture reading came up (order: ${order.join(' → ')})`);
    console.log(`  culture: ${JSON.stringify(found.culture)}`);
    assert.ok(found.culture.provenance, 'it carries its "As of … · source" line');
    if (found.culture.image) {
      assert.ok(found.culture.loaded, 'its image loads');
      assert.match(found.culture.caption, /Image: .+ · .+ · Source/, 'the image has its caption and credit');
      assert.match(found.culture.src ?? '', new RegExp(`/media/${LANG}/`), 'and comes from this language’s own media');
    }

    /* ── what was recorded ── */
    const events = (await readEvents(page)).map((row) => row.event ?? row);
    const counts = countBy(events);
    const errors = events.filter((event) => event.type === 'error.logged');
    assert.ok(errors.length >= 1 && errors.length <= 3 * order.filter((kind) => kind === 'Conversation').length, 'errors became items: at most three per conversation');
    assert.ok(counts['production.scored'] >= 1, 'the learner’s production was graded');
    const task = events.find((event) => event.type === 'activity.completed' && event.kind === 'task');
    assert.ok(task, 'the task is in the log');
    console.log(`  events: ${JSON.stringify(counts)}`);

    const calls = modelCalls();
    // Status 0 is a request still running (the model check carries on in the background).
    const failed = calls.filter((call) => call.status !== 200 && call.status !== 0);
    const slowest = Math.max(...calls.map((call) => call.ms));
    const failures = failed.length > 0 ? `: ${failed.map((call) => call.status).join(',')}` : '';
    console.log(`  model requests: ${calls.length} (${failed.length} failed${failures}); slowest ${slowest} ms; spent so far: $${bridgeStats().spent?.toFixed(4)}`);
    expectClean(problems);
  } catch (error) {
    await shot(page, 'c-failure').catch(() => {});
    console.log(`  order so far: ${order.join(' → ')}`);
    throw error;
  } finally {
    await context.close();
  }
});
