/**
 * Flow J — a task that comes round again is played differently.
 *
 * A learner who has already played every task at their level (history built by
 * `e2e/lib/seed-tasks.ts` from the engine's own `record.*` helpers and brought in through the
 * app's Import) gets the one task that still has unplayed variations — twice in this sitting,
 * each time with another twist:
 *   · the briefing says plainly what is different ("This time: …"), once;
 *   · the character plays the twist (a real model);
 *   · each conversation is recorded with its variation, which is why the second is another;
 *   · the task's can-do line shows once on Progress.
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
const LINES = ['Bonjour !', "Un café, s'il vous plaît.", 'Merci. Au revoir !'];

async function playTask(page, name) {
  const root = page.locator(ROOT);
  const twist = root.getByTestId('task-twist');
  await twist.waitFor();
  const shown = (await twist.innerText()).replace(/\s+/g, ' ').trim();
  const briefing = (await root.innerText()).replace(/\s+/g, ' ');
  const title = (await root.getByRole('heading', { level: 3 }).first().innerText()).trim();
  const goal = (await root.getByRole('region', { name: 'Your goal' }).innerText()).replace(/\s+/g, ' ');
  await shot(page, `j-${name}-briefing`);
  await talk.startConversation(page);
  // The twist stays in view during the conversation.
  assert.ok((await root.getByTestId('task-twist').innerText()).includes(shown.replace(/^This time:\s*/, '').slice(0, 30)));
  const replies = [];
  let ended = false;
  for (const line of LINES) {
    if (ended) break;
    const result = await talk.say(page, line);
    assert.equal(result.failed, false, `a reply arrived for “${line}”`);
    if (result.reply) replies.push(result.reply);
    ended = result.ended;
  }
  await shot(page, `j-${name}-conversation`, { fullPage: false });
  if (!ended) await talk.endConversation(page);
  const debrief = await talk.readDebrief(page);
  // The tracker and the debrief say the same thing about the goal.
  const tracker = (await root.getByRole('region', { name: 'Your goal' }).innerText()).replace(/\s+/g, ' ');
  const count = tracker.match(/(\d+) of (\d+)/);
  if (debrief.goalMet && count) assert.equal(count[1], count[2], `"You got it done" goes with a full tracker (${count[0]})`);
  if (!debrief.goalMet) assert.doesNotMatch(await root.innerText(), /You got it done/);
  await shot(page, `j-${name}-debrief`);
  await root.getByRole('button', { name: 'Continue' }).click();
  return { title, twist: shown, briefing, goal, opening: (await talk.transcript(page).catch(() => []))[0]?.text, replies, goalMet: debrief.goalMet };
}

test(`J · the same task twice, a different variation each time (${MODEL})`, async () => {
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'continuo-e2e-')), 'tasks.json');
  const seeded = JSON.parse(execFileSync('pnpm', ['exec', 'tsx', 'e2e/lib/seed-tasks.ts', file, LANG, 'variations'], { encoding: 'utf8' }).trim().split('\n').at(-1));
  console.log(`  seeded: ${seeded.events} events; ${seeded.played} ways played of ${seeded.pool} tasks; next by the engine: ${seeded.next.task}#${seeded.next.variationId}`);
  const [first, second] = seeded.expected.variations;
  assert.equal(seeded.next.task, seeded.expected.task);
  assert.equal(seeded.next.variationId, first.id);

  const { page, problems, context } = await openApp({ viewport: PHONE, model: true });
  const learner = createLearner();
  const order = [];
  const played = [];
  try {
    await page.goto('/settings');
    await page.getByRole('region', { name: 'Your data' }).waitFor();
    await page.getByTestId('import-file').setInputFiles(file);
    await until(async () => (await readEvents(page)).length === seeded.events, 'the history to be imported', { timeout: 30_000 });

    await page.goto('/connect');
    await connectOpenRouter(page, { model: MODEL });
    await page.goto('/learn');

    for (let i = 0; i < 14 && played.length < 2; i++) {
      const state = await waitForStream(page, 120_000);
      if (!state.kind && state.keepGoing) {
        await page.getByRole('button', { name: /^(Keep going|Start|Carry on)/ }).first().click();
        continue;
      }
      assert.ok(!state.blocked, 'the stream never ends up with nothing to offer');
      order.push(state.kind);
      console.log(`  ${order.length}. ${state.kind} — ${state.reason}`);
      if (state.kind === 'Conversation') {
        assert.match(state.reason, /^A new take on: /, 'the stream says it is a new take on a task played before');
        played.push(await playTask(page, played.length === 0 ? 'first' : 'second'));
      } else {
        await finishActivity(page, learner, { stallMs: 45_000 });
      }
      const between = await waitForStream(page, 120_000);
      if (!between.kind && between.keepGoing) await page.getByRole('button', { name: /^Keep going/ }).first().click();
    }
    console.log(`  order: ${order.join(' → ')}`);
    assert.equal(played.length, 2, `the task came round twice in the sitting (order: ${order.join(' → ')})`);
    const [a, b] = played;
    for (const entry of played) console.log(`  “${entry.title}” — ${entry.twist}\n    goal: ${entry.goal}\n    opening: ${entry.opening}\n    replies: ${entry.replies.join(' | ')}\n    goal ${entry.goalMet ? 'met' : 'not met'}`);

    // The same task, the next variation each time, said plainly and once.
    assert.equal(a.title, seeded.expected.title);
    assert.equal(b.title, seeded.expected.title);
    assert.equal(a.twist, `This time: ${first.twist}`);
    assert.equal(b.twist, `This time: ${second.twist}`);
    assert.notEqual(a.twist, b.twist);
    for (const [entry, variation] of [
      [a, first],
      [b, second],
    ]) {
      const occurrences = entry.briefing.split(variation.twist.slice(0, 40)).length - 1;
      assert.equal(occurrences, 1, 'the twist is said once in the briefing, not repeated in the scene');
    }

    // Recorded with its variation each time — that is what made the second one another.
    const events = (await readEvents(page)).map((row) => row.event ?? row);
    const mine = events.filter((event) => event.type === 'activity.completed' && event.kind === 'task' && event.device !== 'seeded-tasks' && !String(event.activityId).startsWith('seed-'));
    assert.deepEqual(
      mine.map((event) => `${event.taskId}#${event.variationId ?? ''}`),
      [`${seeded.expected.task}#${first.id}`, `${seeded.expected.task}#${second.id}`],
    );

    // Progress: what the task lets you do is listed once, however many ways it was played.
    if (played.some((entry) => entry.goalMet)) {
      await page.getByRole('link', { name: 'Progress' }).first().click();
      const canDo = page.getByRole('region', { name: 'What you can do' });
      await canDo.waitFor();
      await until(async () => (await canDo.getByRole('listitem').count()) > 0, 'the can-do list', { timeout: 15_000 });
      assert.equal(await canDo.getByRole('listitem').count(), 1, 'one line for the one task');
      await shot(page, 'j-progress-cando', { fullPage: false });
    }
    console.log(`  spent so far: $${bridgeStats().spent?.toFixed(4)}`);
    expectClean(problems);
  } catch (error) {
    await shot(page, 'j-failure').catch(() => {});
    console.log(`  order so far: ${order.join(' → ')}`);
    throw error;
  } finally {
    await context.close();
  }
});
