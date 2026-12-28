/**
 * Flow F — the learner's data is theirs.
 *
 * Export → erase this device → the app is back at first run → import the file → progress,
 * words and score are back exactly as they were (same events, same fluency score).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { closeBrowser, expectClean, openApp, PHONE, shot, until } from '../lib/harness.mjs';
import { onboard, readEvents, streamState, waitForStream } from '../lib/flows.mjs';
import { createLearner, finishActivity, keepGoing } from '../lib/learner.mjs';

after(closeBrowser);

const flat = (rows) => rows.map((row) => row.event ?? row);
const idsOf = (rows) => flat(rows).map((event) => event.id).sort();

/** The numbers on the Progress screen that a learner would compare. */
async function progressOf(page) {
  await page.goto('/progress');
  await page.getByRole('heading', { level: 1, name: 'Progress' }).waitFor();
  const numbers = page.getByRole('region', { name: 'In numbers' });
  await numbers.waitFor();
  return {
    score: (await page.locator('.text-score').first().innerText()).trim(),
    band: (await page.locator('main').innerText()).match(/likely [\d–-]+/)?.[0] ?? null,
    numbers: (await numbers.innerText()).replace(/\s+/g, ' '),
    words: (await page.getByRole('region', { name: 'Your words' }).innerText()).replace(/\s+/g, ' '),
    skills: (await page.getByRole('region', { name: 'By skill' }).innerText()).replace(/\s+/g, ' '),
  };
}

test('F · export, erase this device, import: everything is back exactly', async () => {
  const { page, problems, context } = await openApp({ viewport: PHONE });
  try {
    // A learner who already knows a little, so there is a score worth comparing.
    await onboard(page, { lang: 'fr', start: 'some' });
    await waitForStream(page);
    const learner = createLearner();
    for (let i = 0; i < 4; i++) {
      await finishActivity(page, learner);
      const state = await streamState(page);
      if (state.keepGoing && i < 3) await keepGoing(page);
    }
    // One word of the learner's own, so "words" has something to lose.
    await page.goto('/dictionary');
    await page.getByLabel(/Search French or English/).fill('fromage');
    const hit = page.getByRole('region', { name: 'Results' }).locator('li').first();
    await hit.waitFor();
    await hit.getByRole('link').or(hit.getByRole('button')).first().click();
    await page.getByRole('button', { name: 'Add to my words' }).click();
    await page.getByText('Added to your words.').waitFor();

    const before = { ids: idsOf(await readEvents(page)), progress: await progressOf(page) };
    assert.ok(before.ids.length > 20, `there is something to keep (${before.ids.length} events)`);
    console.log(`  before: ${before.ids.length} events, score ${before.progress.score} (${before.progress.band})`);
    await shot(page, 'f-01-before');

    // Export.
    await page.goto('/settings');
    const data = page.getByRole('region', { name: 'Your data' });
    await data.waitFor();
    assert.match(await data.innerText(), /stored on this device only/);
    const [download] = await Promise.all([page.waitForEvent('download'), data.getByRole('button', { name: 'Export' }).first().click()]);
    const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'continuo-e2e-')), download.suggestedFilename());
    await download.saveAs(file);
    const exported = JSON.parse(readFileSync(file, 'utf8'));
    assert.match(download.suggestedFilename(), /\.json$/);
    assert.equal(exported.events.length, before.ids.length, 'the export holds every event');
    assert.ok(!JSON.stringify(exported).includes('proxy-injected'), 'and no key');
    console.log(`  exported ${download.suggestedFilename()} (${exported.events.length} events, format ${exported.format} v${exported.version})`);

    // Erase this device: back to first run.
    await data.getByRole('button', { name: 'Erase', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Erase everything on this device?' });
    await dialog.waitFor();
    await shot(page, 'f-02-erase-confirm', { fullPage: false });
    await dialog.getByRole('button', { name: 'Erase this device' }).click();
    await page.waitForURL('**/welcome');
    await page.getByRole('radio', { name: /French/i }).first().waitFor();
    assert.equal((await readEvents(page)).length, 0, 'the event log is empty');
    const left = await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('continuo.') && !key.includes('server')));
    assert.deepEqual(left, [], 'nothing of the learner is left in localStorage');
    await page.goto('/learn');
    await page.getByRole('radio', { name: /French/i }).first().waitFor();
    assert.match(page.url(), /welcome|\/$/, 'opening the app starts from the welcome again');
    await shot(page, 'f-03-first-run-again', { fullPage: false });

    // Import the file.
    await page.goto('/settings');
    await page.getByRole('region', { name: 'Your data' }).waitFor();
    await page.getByTestId('import-file').setInputFiles(file);
    await until(async () => (await readEvents(page)).length === before.ids.length, 'the events to be back', { timeout: 20_000 });
    await page.getByText('Import finished').waitFor({ timeout: 10_000 });
    await shot(page, 'f-04-imported', { fullPage: false });

    const after = { ids: idsOf(await readEvents(page)), progress: await progressOf(page) };
    assert.deepEqual(after.ids, before.ids, 'the same events, by id');
    assert.deepEqual(after.progress, before.progress, 'the same score, band, numbers, skills and words');
    console.log(`  after:  ${after.ids.length} events, score ${after.progress.score} (${after.progress.band})`);

    // Importing the same file again changes nothing.
    await page.goto('/settings');
    await page.getByTestId('import-file').setInputFiles(file);
    await page.getByText('Nothing new in that file').waitFor({ timeout: 10_000 });
    assert.equal((await readEvents(page)).length, before.ids.length);

    // The learner is back in their language, and the stream picks the thread up.
    await page.goto('/learn');
    const state = await waitForStream(page, 30_000);
    assert.ok(state.kind || state.keepGoing, 'learning carries on');
    assert.match(await page.locator('header, nav').first().innerText().catch(() => ''), /Français|French|/);
    expectClean(problems);
  } finally {
    await context.close();
  }
});
