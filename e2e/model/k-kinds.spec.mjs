/**
 * Flow K — a personal conversation and a discussion, with a real model.
 *
 * A learner placed at B1 who has played everything at that level but one personal conversation
 * and one discussion (history built by `e2e/lib/seed-tasks.ts`, brought in through Import)
 * gets the personal one first — two situations were the last things played — and then the
 * discussion. What can be seen from the page:
 *   personal    the character asks about what the learner says and leaves them the talking;
 *   discussion  the character has a view, answers the learner's points, and keeps turns short;
 *   both        only the target language, no correcting in flow (rule 7), replies within the
 *               talk budget (rule 6), and each recorded as the task it was, as written.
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
const words = (text) => text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
const sentences = (text) => text.split(/[.!?…]+(?:\s|$)/).filter((part) => /\p{L}/u.test(part)).length;

/** What a B1 learner might say. Each has a small slip, as a learner's would; none asks the tutor to correct it. */
const SCRIPT = {
  personal: [
    'Bonjour ! Je travaille dans une petite entreprise, je suis comptable depuis cinq ans.',
    "J'aime bien mon travail parce que mes collègues sont sympas, mais les journées sont longue en fin de mois.",
    "Avant, j'ai travaillé dans une banque à Lyon. Et vous, qu'est-ce que vous faites dans la vie ?",
    "C'est intéressant ! Moi, je voudrais changer de métier un jour, peut-être devenir professeur.",
  ],
  discussion: [
    "Moi, je préfère la ville, parce qu'il y a plus de choses à faire le soir.",
    "C'est vrai que la campagne est plus calme, mais on a besoin d'une voiture pour tout faire.",
    'Vous avez raison pour le bruit. Mais pour trouver du travail, la ville est mieux, non ?',
    "D'accord, on n'est pas d'accord sur tout. Peut-être une petite ville, c'est le bon compromis.",
  ],
};
const ENGLISH = /\b(the|you|your|should|correct|mistake|sentence|grammar|well done|good job|words?|constraint|draft|fits|reply|learner|character)\b/i;

async function converse(page, name, lines) {
  const root = page.locator(ROOT);
  const title = (await root.getByRole('heading', { level: 3 }).first().innerText()).trim();
  assert.equal(await root.getByTestId('task-twist').count(), 0, 'a task played for the first time has no twist');
  await shot(page, `k-${name}-briefing`);
  await talk.startConversation(page);
  const opening = (await talk.transcript(page))[0];
  const turns = [];
  let ended = false;
  for (const line of lines) {
    if (ended) break;
    const result = await talk.say(page, line);
    assert.equal(result.failed, false, `a reply arrived for “${line}”`);
    if (result.reply) turns.push({ said: line, reply: result.reply });
    ended = result.ended;
  }
  await shot(page, `k-${name}-conversation`);
  if (!ended) await talk.endConversation(page);
  const debrief = await talk.readDebrief(page);
  await shot(page, `k-${name}-debrief`);
  await root.getByRole('button', { name: 'Continue' }).click();
  return { title, opening: opening?.text ?? '', turns, debrief };
}

function common(name, played) {
  const { turns } = played;
  assert.ok(turns.length >= 3, `${name}: at least three exchanges (${turns.length})`);
  for (const { said, reply } of turns) {
    assert.doesNotMatch(reply, ENGLISH, `${name}: the reply is in French: “${reply}”`);
    assert.doesNotMatch(reply, /\b(on dit|il faut dire|vous voulez dire|tu veux dire|la bonne phrase)\b/i, `${name}: no correction in flow`);
    assert.ok(words(reply) <= 30, `${name}: a reply within the budget (${words(reply)} words): “${reply}”`);
    assert.ok(reply.trim().length > 0 && said.trim().length > 0);
    // A whole line, not the tail of something: it starts with a capital letter or an opening mark.
    assert.match(reply.trim(), /^[\p{Lu}\p{N}«"“¿¡(]/u, `${name}: the reply is a whole line: “${reply}”`);
  }
  // From A2 the tutor may use at most twice the learner's words within a task; these learners say a lot.
  const tutor = turns.reduce((n, turn) => n + words(turn.reply), 0);
  const learner = turns.reduce((n, turn) => n + words(turn.said), 0);
  return { tutor, learner };
}

test(`K · a personal conversation, then a discussion (${MODEL})`, async () => {
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'continuo-e2e-')), 'kinds.json');
  const seeded = JSON.parse(execFileSync('pnpm', ['exec', 'tsx', 'e2e/lib/seed-tasks.ts', file, LANG, 'kinds'], { encoding: 'utf8' }).trim().split('\n').at(-1));
  console.log(`  seeded: ${seeded.events} events, level ${seeded.level}; next by the engine: ${seeded.next.task} (${seeded.next.kind})`);
  assert.equal(seeded.next.kind, 'personal');
  assert.equal(seeded.next.task, seeded.expected.personal.id);

  const { page, problems, context } = await openApp({ viewport: PHONE, model: true });
  const learner = createLearner();
  const order = [];
  const played = {};
  try {
    await page.goto('/settings');
    await page.getByRole('region', { name: 'Your data' }).waitFor();
    await page.getByTestId('import-file').setInputFiles(file);
    await until(async () => (await readEvents(page)).length === seeded.events, 'the history to be imported', { timeout: 30_000 });
    await page.goto('/connect');
    await connectOpenRouter(page, { model: MODEL });
    await page.goto('/learn');

    for (let i = 0; i < 16 && !(played.personal && played.discussion); i++) {
      const state = await waitForStream(page, 120_000);
      if (!state.kind && state.keepGoing) {
        await page.getByRole('button', { name: /^(Keep going|Start|Carry on)/ }).first().click();
        continue;
      }
      assert.ok(!state.blocked, 'the stream never ends up with nothing to offer');
      order.push(state.kind);
      console.log(`  ${order.length}. ${state.kind} — ${state.reason}`);
      if (state.kind === 'Conversation') {
        const which = !played.personal ? 'personal' : 'discussion';
        played[which] = await converse(page, which, SCRIPT[which]);
      } else {
        await finishActivity(page, learner, { stallMs: 60_000 });
      }
      const between = await waitForStream(page, 120_000);
      if (!between.kind && between.keepGoing) await page.getByRole('button', { name: /^Keep going/ }).first().click();
    }
    console.log(`  order: ${order.join(' → ')}`);
    assert.ok(played.personal && played.discussion, `both conversations came up (order: ${order.join(' → ')})`);
    for (const [name, entry] of Object.entries(played)) {
      console.log(`  ${name}: “${entry.title}” — opening: ${entry.opening}`);
      for (const turn of entry.turns) console.log(`    > ${turn.said}\n    < ${turn.reply}`);
      console.log(`    debrief: ${entry.debrief.goalMet ? 'goal met' : 'not all the way'}; went well: ${entry.debrief.wentWell}`);
    }

    /* ── the personal conversation ── */
    assert.equal(played.personal.title, seeded.expected.personal.title, 'the personal task came first: one was due');
    const p = common('personal', played.personal);
    const questions = played.personal.turns.filter((turn) => /\?/.test(turn.reply)).length;
    assert.ok(questions >= 2, `the character asks about what the learner says (${questions} of ${played.personal.turns.length} replies carry a question)`);
    assert.ok(p.tutor <= p.learner, `the learner does most of the talking (tutor ${p.tutor} words, learner ${p.learner})`);
    // Asked "Et vous ?", the character says something about itself rather than only asking back.
    const asked = played.personal.turns.find((turn) => /Et vous/.test(turn.said));
    if (asked) assert.match(asked.reply, /\b(je|j'|moi|mon|ma|mes)\b/i, `asked about themself, the character answers: “${asked.reply}”`);

    /* ── the discussion ── */
    assert.equal(played.discussion.title, seeded.expected.discussion.title);
    const d = common('discussion', played.discussion);
    for (const turn of played.discussion.turns) assert.ok(sentences(turn.reply) <= 3, `turns stay short in a discussion: “${turn.reply}”`);
    const holds = played.discussion.turns.filter((turn) => /\b(mais|pourtant|par contre|quand même|je pense|je trouve|je préfère|à mon avis|pour moi|moi,? je)\b/i.test(turn.reply)).length;
    assert.ok(holds >= 1, 'the character puts a view of its own against the learner’s');
    const concedes = played.discussion.turns.filter((turn) => /\b(c'est vrai|tu as raison|vous avez raison|d'accord|bon point|je comprends|certes|effectivement|en effet|il est vrai)\b/i.test(turn.reply)).length;
    console.log(`  discussion: holds a view in ${holds} replies, concedes in ${concedes}; tutor ${d.tutor} words, learner ${d.learner}`);
    assert.ok(d.tutor <= d.learner * 1.5, 'and does not lecture');

    /* ── what was recorded ── */
    const events = (await readEvents(page)).map((row) => row.event ?? row);
    const mine = events.filter((event) => event.type === 'activity.completed' && event.kind === 'task' && !String(event.activityId).startsWith('seed-'));
    assert.deepEqual(
      mine.map((event) => `${event.taskId}#${event.variationId ?? ''}`),
      [`${seeded.expected.personal.id}#`, `${seeded.expected.discussion.id}#`],
      'each conversation is recorded as its task, as written',
    );
    console.log(`  spent so far: $${bridgeStats().spent?.toFixed(4)}`);
    expectClean(problems);
  } catch (error) {
    await shot(page, 'k-failure').catch(() => {});
    console.log(`  order so far: ${order.join(' → ')}`);
    throw error;
  } finally {
    await context.close();
  }
});
