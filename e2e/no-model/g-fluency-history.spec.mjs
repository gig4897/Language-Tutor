/**
 * Flow G — fluency is measured, never assumed.
 *
 * The score moves only when the learner is scored. A learner with four weeks of study and then
 * six weeks away (built by `e2e/lib/seed-history.ts` from the engine's own `record.*` helpers,
 * and brought in through the app's Import) must see:
 *
 *   G1  after the six weeks, exactly the score they left with — drawn as a flat, dotted,
 *       unmeasured stretch, a point for every day, and weeks that read "not measured";
 *   G2  a session on return, played in the app itself by a learner who has forgotten the
 *       words: a dip, on that day, said to come from their answers;
 *   G3  a session on return with right answers: no dip.
 *
 * Nothing anywhere says that time away cost anything.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { closeBrowser, DESKTOP, expectClean, openApp, PHONE, shot, sleep, until } from '../lib/harness.mjs';
import { readEvents, streamState, waitForStream } from '../lib/flows.mjs';
import { createLearner, finishActivity, keepGoing } from '../lib/learner.mjs';

after(closeBrowser);

const LOSS_WORDS = /slipp|lost|declin|forgot|rusty/i;

/** Build the history with the engine and return what the engine itself says about it. */
function seed(variant) {
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'continuo-e2e-')), `history-${variant}.json`);
  const seeded = JSON.parse(execFileSync('pnpm', ['exec', 'tsx', 'e2e/lib/seed-history.ts', file, 'fr', variant], { encoding: 'utf8' }).trim().split('\n').at(-1));
  console.log(`  seeded (${variant}): ${JSON.stringify(seeded)}`);
  return { file, seeded };
}

async function importHistory(page, file, events) {
  await page.goto('/settings');
  await page.getByRole('region', { name: 'Your data' }).waitFor();
  await page.getByTestId('import-file').setInputFiles(file);
  await until(async () => (await readEvents(page)).length === events, 'the history to be imported', { timeout: 30_000 });
}

/** The fluency card on /progress, with the whole record in view. */
async function openProgress(page) {
  await page.goto('/progress');
  await page.getByRole('heading', { level: 1, name: 'Progress' }).waitFor();
  const fluency = page.locator('section[aria-labelledby="fluency-heading"]');
  await fluency.locator('svg[role="img"]').first().waitFor({ timeout: 20_000 });
  const everything = fluency.getByRole('radiogroup', { name: 'How far back to show' }).getByRole('radio', { name: 'Everything so far' });
  if ((await everything.count()) > 0) await everything.click();
  return fluency;
}

/** What the card says: the number, the sentence about measurement, the chart in words, each day, each week. */
async function readFluency(page, fluency) {
  const score = Number((await fluency.locator('.numeral').first().innerText()).trim());
  const banner = fluency.locator('[data-measure-note]');
  const note = (await banner.count()) > 0 ? (await banner.first().innerText()).replace(/\s+/g, ' ').trim() : '';
  const summary = (await fluency.locator('svg[role="img"]').first().getAttribute('aria-label')) ?? '';
  // A point for every day: step through the chart with the keyboard, as a screen-reader user would.
  const slider = fluency.getByRole('slider', { name: 'Explore the chart day by day' });
  const count = Number(await slider.getAttribute('aria-valuemax')) + 1;
  await slider.focus();
  await page.keyboard.press('Home');
  const days = [];
  for (let i = 0; i < count; i++) {
    const text = (await slider.getAttribute('aria-valuetext')) ?? '';
    days.push({ text, score: Number(text.match(/: (\d+),/)?.[1]), carried: /not measured: carried forward/.test(text), studied: /studied/.test(text) });
    await page.keyboard.press('ArrowRight');
  }
  await page.keyboard.press('Escape');
  const more = fluency.getByRole('button', { name: /^Show all \d+ weeks$/ });
  if ((await more.count()) > 0) await more.click();
  const weeks = (await page.getByRole('region', { name: 'Week by week' }).locator('tbody tr').allInnerTexts()).map((week) => week.replace(/\s+/g, ' ').trim());
  const drawing = await fluency.evaluate((card) => ({
    bands: Array.from(card.querySelectorAll('[data-testid="unmeasured-overlay"] rect')).map((node) => Number(node.getAttribute('data-unmeasured-band'))),
    // The carried-forward stroke: dotted, lighter, and — being carried — perfectly level.
    carried: Array.from(card.querySelectorAll('path[data-carried]')).map((node) => {
      const style = getComputedStyle(node);
      const box = node.getBBox();
      return { dashes: style.strokeDasharray, opacity: Number(style.opacity), height: box.height, width: box.width };
    }),
    solid: Array.from(card.querySelectorAll('path.fc-thread')).map((node) => getComputedStyle(node).strokeDasharray),
    endOpen: card.querySelector('[data-end-carried]') !== null,
    legend: Array.from(card.querySelectorAll('ul[aria-label="How to read the chart"] li')).map((node) => (node.textContent ?? '').trim()),
  }));
  return { score, note, summary, days, weeks, drawing, text: (await fluency.innerText()).replace(/\s+/g, ' ') };
}

function expectFlatGap(read, seeded, { stillAway }) {
  const left = Math.round(seeded.scoreWhenLeft);
  const gap = read.days.slice(28, 28 + 42);
  assert.equal(read.days.length, seeded.days, 'one point per calendar day, studied or not');
  assert.ok(gap.every((day) => day.carried && !day.studied), 'each of the 42 days away reads "not measured: carried forward"');
  assert.deepEqual([...new Set(gap.map((day) => day.score))], [left], `and each of them carries the score they left with (${left})`);
  assert.equal(read.days[27].score, left, 'which is the score on the last day of study');
  // Drawn as such: one shaded stretch of six weeks, the thread dotted and level through it.
  const expected = stillAway ? 43 : 42;
  assert.ok(read.drawing.bands.includes(expected), `the six weeks are one shaded stretch (${read.drawing.bands.join(', ')} days)`);
  assert.equal(read.drawing.carried.length, 1, 'the carried-forward days are their own stroke');
  const [stroke] = read.drawing.carried;
  assert.notEqual(stroke.dashes, 'none', 'which is dotted');
  assert.ok(stroke.opacity < 1, 'and lighter');
  assert.ok(read.drawing.solid.every((dashes) => dashes === 'none'), 'while the measured thread is solid');
  assert.ok(read.drawing.legend.includes('not measured: carried forward'), 'and the key says what the dots are');
  // In words, for people who cannot see the line.
  assert.match(read.summary, new RegExp(`not measured for ${expected} days`), 'the summary states the stretch');
  assert.match(read.summary, /stayed where your answers had left it/);
  // The week list: weeks without study are "not measured" — never "down".
  const idle = read.weeks.filter((week) => /no study/.test(week));
  assert.ok(idle.length >= 5, `the weeks away are listed (${idle.length})`);
  for (const week of idle) {
    assert.match(week, /not measured/, `a week without study reads "not measured": ${week}`);
    assert.doesNotMatch(week, /down|up \d/, `and neither up nor down: ${week}`);
  }
  assert.doesNotMatch(read.text, LOSS_WORDS, 'nothing says that time away cost anything');
}

test('G1 · after six weeks away the score is exactly what it was, drawn as a flat unmeasured stretch', async () => {
  const { file, seeded } = seed('away');
  // The engine itself: to the last digit, on every day away.
  assert.equal(seeded.scoreNow, seeded.scoreWhenLeft, 'the engine reports the same score six weeks later');
  assert.ok(seeded.gapFlat, 'and the same score, unmeasured, on each day in between');
  assert.equal(seeded.gapDays, 42);
  assert.ok(seeded.bandNow[1] - seeded.bandNow[0] > seeded.bandWhenLeft[1] - seeded.bandWhenLeft[0], 'only the range around it is wider');

  const { page, problems, context } = await openApp({ viewport: DESKTOP });
  try {
    await importHistory(page, file, seeded.events);
    const fluency = await openProgress(page);
    const read = await readFluency(page, fluency);
    console.log(`  score ${read.score} · ${read.note}`);
    console.log(`  chart: ${read.summary}`);
    console.log(`  e.g. ${read.days[27].text} · ${read.days[50].text} · ${read.days.at(-1).text}`);
    console.log(`  weeks: ${read.weeks.join(' | ')}`);

    assert.equal(read.score, Math.round(seeded.scoreWhenLeft), 'the score shown is the one they left with');
    expectFlatGap(read, seeded, { stillAway: true });
    assert.ok(read.days.at(-1).carried, 'today is not measured either');
    assert.ok(read.drawing.endOpen, 'so the thread ends on an open point');
    assert.match(read.note, /^Not measured for 6 weeks\. The score is where your answers left it; only the range around it has widened/, 'the card says it is not measured, and that only the range has widened');
    assert.ok(!read.weeks.some((week) => /down \d+/.test(week) && /no study/.test(week)), 'no week away is a "down" week');
    assert.match(read.text, /It moves when you are scored — up or down with your answers\. Never with time, spent or away\./);
    await shot(page, 'g-01-away-desktop');

    // How the score is worked out says the same.
    await fluency.getByRole('button', { name: 'How is this worked out?' }).click();
    const sheet = page.getByRole('dialog', { name: 'How the score is worked out' });
    await sheet.waitFor();
    const explained = (await sheet.innerText()).replace(/\s+/g, ' ');
    assert.match(explained, /the score never falls because the calendar moved on/);
    assert.match(explained, /There are no set exams/);
    assert.doesNotMatch(explained, /declines during|check-in|slips when/i);
    await sleep(600); // let the sheet finish arriving before it is photographed
    await shot(page, 'g-02-how-it-is-worked-out', { fullPage: false });
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'hidden' });

    await page.setViewportSize(PHONE);
    await shot(page, 'g-03-away-phone');
    expectClean(problems);
  } finally {
    await context.close();
  }
});

test('G2 · a session on return with wrong answers produces a measured dip, that day', async () => {
  const { file, seeded } = seed('away');
  const { page, problems, context } = await openApp({ viewport: PHONE });
  try {
    await importHistory(page, file, seeded.events);
    const before = await readFluency(page, await openProgress(page));
    assert.equal(before.score, Math.round(seeded.scoreWhenLeft));

    // Back at last — and the words have gone. This learner remembers nothing it has not just
    // seen, so what is overdue is not recalled: it asks for hints down to the answer, says
    // "Not yet" when it checks itself, and guesses at questions.
    await page.goto('/learn');
    const learner = createLearner({ seed: 11, accuracy: 0 });
    const played = [];
    // What this device has written since the import (the imported history carries its own device name).
    const sinceImport = async () => (await readEvents(page)).map((row) => row.event ?? row).filter((event) => event.device !== 'seeded-history');
    // Words they had: only failing those is a setback. (Spelling they never studied is new, not lost.)
    const wordsFailed = (events) => events.filter((event) => event.type === 'item.review' && event.rating === 1 && /^lex:/.test(event.itemId));
    for (let i = 0; i < 10; i++) {
      const state = await waitForStream(page, 60_000);
      if (state.blocked) break;
      if (!state.kind) await keepGoing(page);
      const done = await finishActivity(page, learner, { maxSteps: 400 });
      played.push(`${done.kind} (${done.steps.length} steps)`);
      if (wordsFailed(await sinceImport()).length >= 8) break;
    }
    const mine = await sinceImport();
    const reviews = mine.filter((event) => event.type === 'item.review' && /^lex:/.test(event.itemId));
    const failed = wordsFailed(mine);
    console.log(`  played: ${played.join(', ')}`);
    console.log(`  on return: ${reviews.length} words asked for, ${failed.length} not recalled; ${mine.filter((event) => event.type === 'ability.evidence').length} answers to questions`);
    assert.ok(failed.length >= 8, `the returning learner failed words they used to recall (${failed.length})`);
    assert.ok(!(await streamState(page)).blocked, 'the stream went on serving a returning learner without a model');

    const read = await readFluency(page, await openProgress(page));
    console.log(`  score ${before.score} → ${read.score} · ${read.note}`);
    console.log(`  chart: ${read.summary}`);
    console.log(`  today: ${read.days.at(-1).text}`);
    console.log(`  this week: ${read.weeks[0]}`);

    // The dip is there, and it is today's: every day away still reads what it read before.
    assert.ok(read.score < before.score, `scored worse than before, the score falls (${before.score} → ${read.score})`);
    expectFlatGap(read, seeded, { stillAway: false });
    const today = read.days.at(-1);
    assert.ok(!today.carried && today.studied, 'today is a measured day');
    assert.equal(today.score, read.score);
    assert.ok(!read.drawing.endOpen, 'and the thread ends on a solid point');
    // And it is said to come from the learner's answers — in the card, in the chart, in the week.
    const drop = before.score - read.score;
    assert.match(read.note, new RegExp(`^Back since .+, after 42 days not measured\\. Your answers since then have put the score ${drop} points? lower than where you left it\\. That comes from what you answered, not from the time away\\.$`));
    assert.match(read.summary, new RegExp(`Back on .+, your answers put it ${drop} lower\\.`));
    assert.match(read.weeks[0], /^This week/);
    assert.match(read.weeks[0], new RegExp(`down ${drop}\\s*from your answers`), 'this week is "down", from your answers');
    await shot(page, 'g-04-returned-lower-phone');
    await page.setViewportSize(DESKTOP);
    await shot(page, 'g-05-returned-lower-desktop');
    expectClean(problems);
  } finally {
    await context.close();
  }
});

test('G3 · a session on return with right answers produces no dip', async () => {
  const { file, seeded } = seed('right');
  assert.ok(seeded.todayMeasured, 'the session today is a measurement');
  assert.ok(seeded.gapFlat, 'the six weeks before it are still flat');
  assert.ok(seeded.scoreNow >= seeded.scoreWhenLeft, `the engine reports no fall (${seeded.scoreWhenLeft} → ${seeded.scoreNow})`);
  assert.ok(seeded.scoreNow - seeded.scoreWhenLeft < 10, 'and no leap either: these were answers the estimate expected');

  const { page, problems, context } = await openApp({ viewport: DESKTOP });
  try {
    await importHistory(page, file, seeded.events);
    const read = await readFluency(page, await openProgress(page));
    console.log(`  score ${Math.round(seeded.scoreWhenLeft)} → ${read.score} · ${read.note}`);
    console.log(`  chart: ${read.summary}`);
    console.log(`  this week: ${read.weeks[0]}`);

    const left = Math.round(seeded.scoreWhenLeft);
    assert.equal(read.score, Math.round(seeded.scoreNow));
    assert.ok(read.score >= left, `no dip (${left} → ${read.score})`);
    expectFlatGap(read, seeded, { stillAway: false });
    assert.ok(!read.days.at(-1).carried, 'today is a measured day');
    assert.match(read.note, /^Back since .+, after 42 days not measured\. Your answers since then have (kept the score right where you left it|put the score \d+ points? higher than where you left it)\.$/);
    assert.doesNotMatch(read.note, /lower/);
    assert.match(read.summary, /Back on .+, your answers (kept it where it was|put it \d+ higher)\./);
    assert.doesNotMatch(read.weeks[0], /down/, 'this week is not a "down" week');
    assert.ok(!read.weeks.some((week) => /down \d+/.test(week) && /no study/.test(week)));
    await shot(page, 'g-06-returned-right-desktop');
    expectClean(problems);
  } finally {
    await context.close();
  }
});
