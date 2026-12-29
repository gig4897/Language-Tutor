/**
 * Flow L — a conversation is a measurement.
 *
 * There are no set exams: the score is fed by the activities themselves. A learner whose next
 * activity is a conversation (history built by `e2e/lib/seed-tasks.ts` and brought in through
 * the app's Import) has one, with a real model, and afterwards:
 *   · what they wrote was graded (`production.scored`) — the day is a measured day;
 *   · the estimate has moved, and Progress draws today as scored, not carried forward.
 * One conversation, a few cents at most.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { bridgeStats, closeBrowser, expectClean, MODEL, openApp, PHONE, shot, until } from '../lib/harness.mjs';
import { connectOpenRouter, readEvents, waitForStream } from '../lib/flows.mjs';
import { createLearner, finishActivity } from '../lib/learner.mjs';
import * as talk from '../lib/conversation.mjs';

after(closeBrowser);

const ROOT = '[data-stream-focus]';
const LANG = 'fr';
/** What a beginner can say in a café, whatever the twist. */
const LINES = ['Bonjour !', "Je voudrais un café et un croissant, s'il vous plaît.", "C'est combien ? Voilà. Merci, au revoir !"];

/** The fluency card on /progress: the number, each skill, and how today's point reads. */
async function readProgress(page) {
  await page.goto('/progress');
  await page.getByRole('heading', { level: 1, name: 'Progress' }).waitFor();
  const fluency = page.locator('section[aria-labelledby="fluency-heading"]');
  await fluency.locator('svg[role="img"]').first().waitFor({ timeout: 20_000 });
  const slider = fluency.getByRole('slider', { name: 'Explore the chart day by day' });
  const today = (await slider.getAttribute('aria-valuetext')) ?? '';
  const skills = Object.fromEntries(
    (await page.getByRole('region', { name: 'By skill' }).getByRole('listitem').allInnerTexts()).map((row) => {
      const text = row.replace(/\s+/g, ' ');
      return [text.match(/^(Listening|Speaking|Reading|Writing)/)?.[1] ?? text, Number(text.match(/(\d+) ± \d+/)?.[1])];
    }),
  );
  return { score: Number((await fluency.locator('.numeral').first().innerText()).trim()), today, skills, note: (await fluency.locator('[data-measure-note]').allInnerTexts()).join(' ').replace(/\s+/g, ' ') };
}

test(`L · one conversation moves the score: it is how the learner is measured (${MODEL})`, async () => {
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'continuo-e2e-')), 'tasks.json');
  const seeded = JSON.parse(execFileSync('pnpm', ['exec', 'tsx', 'e2e/lib/seed-tasks.ts', file, LANG, 'variations'], { encoding: 'utf8' }).trim().split('\n').at(-1));
  console.log(`  seeded: ${seeded.events} events; next by the engine: ${seeded.next.task}#${seeded.next.variationId}`);

  const { page, problems, context } = await openApp({ viewport: PHONE, model: true });
  const learner = createLearner();
  try {
    await page.goto('/settings');
    await page.getByRole('region', { name: 'Your data' }).waitFor();
    await page.getByTestId('import-file').setInputFiles(file);
    await until(async () => (await readEvents(page)).length === seeded.events, 'the history to be imported', { timeout: 30_000 });

    const before = await readProgress(page);
    console.log(`  before: score ${before.score}; ${JSON.stringify(before.skills)}; today: ${before.today}`);
    assert.match(before.today, /not measured: carried forward/, 'nothing has scored the learner today yet');

    await page.goto('/connect');
    await connectOpenRouter(page, { model: MODEL });
    await page.goto('/learn');

    // The first conversation that comes up (the seed makes it the most needed thing).
    let goalMet = null;
    const order = [];
    for (let i = 0; i < 6 && goalMet === null; i++) {
      const state = await waitForStream(page, 120_000);
      if (!state.kind && state.keepGoing) {
        await page.getByRole('button', { name: /^(Keep going|Start|Carry on)/ }).first().click();
        continue;
      }
      assert.ok(!state.blocked, 'the stream has something to offer');
      order.push(state.kind);
      if (state.kind !== 'Conversation') {
        await finishActivity(page, learner, { stallMs: 45_000 });
        continue;
      }
      await talk.startConversation(page);
      let ended = false;
      for (const line of LINES) {
        if (ended) break;
        const result = await talk.say(page, line);
        assert.equal(result.failed, false, `a reply arrived for “${line}”`);
        ended = result.ended;
      }
      if (!ended) await talk.endConversation(page);
      const debrief = await talk.readDebrief(page);
      goalMet = debrief.goalMet;
      await shot(page, 'l-01-debrief');
      await page.locator(ROOT).getByRole('button', { name: 'Continue' }).click();
    }
    console.log(`  order: ${order.join(' → ')}; goal ${goalMet ? 'met' : 'not met'}`);
    assert.notEqual(goalMet, null, 'a conversation came up and was finished');

    // What the conversation left in the log: graded production, and the goal as evidence.
    const mine = (await readEvents(page)).map((row) => row.event ?? row).filter((event) => event.device !== 'seeded-tasks' && !String(event.activityId ?? '').startsWith('seed-'));
    const graded = mine.filter((event) => event.type === 'production.scored');
    const answers = mine.filter((event) => event.type === 'ability.evidence');
    console.log(`  recorded: ${graded.map((event) => `${event.skill} graded at ${event.level} (confidence ${event.confidence}, ${event.measures.tokens} tokens)`).join('; ')}; ${answers.map((event) => `${event.skill} ${event.origin} ${event.score}`).join(', ')}`);
    assert.equal(graded.length, 1, 'what the learner wrote was graded once');
    assert.equal(graded[0].skill, 'writing', 'typed turns count towards writing');
    assert.ok(graded[0].confidence > 0, 'by a model that answered');
    assert.ok(!mine.some((event) => event.type === 'checkpoint.completed' || event.kind === 'checkpoint'), 'and nothing like an exam was set');

    const after = await readProgress(page);
    console.log(`  after: score ${after.score}; ${JSON.stringify(after.skills)}; today: ${after.today}; ${after.note}`);
    assert.doesNotMatch(after.today, /carried forward/, 'today is now a measured day');
    assert.match(after.today, /studied/);
    assert.notEqual(after.skills.Writing, before.skills.Writing, `the writing estimate moved (${before.skills.Writing} → ${after.skills.Writing})`);
    assert.notEqual(after.score, before.score, `and so did the score (${before.score} → ${after.score})`);
    await shot(page, 'l-02-progress-after');
    const stats = bridgeStats();
    console.log(`  model requests: ${stats.requests}; spent: US$${stats.spent === null ? '?' : stats.spent.toFixed(4)}`);
    expectClean(problems);
  } finally {
    await context.close();
  }
});
