/**
 * Flow G — fluency has setbacks, and the history says so.
 *
 * A learner with four weeks of study, six weeks away and three days back (built by
 * `e2e/lib/seed-history.ts` from the engine's own `record.*` helpers, and brought in through
 * the app's Import) must see: the days away shaded on the chart, the dip, a point for every
 * day, and a week list with "down" weeks in it.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { closeBrowser, DESKTOP, expectClean, openApp, PHONE, shot, until } from '../lib/harness.mjs';
import { readEvents } from '../lib/flows.mjs';

after(closeBrowser);

test('G · six weeks away show up as days away, a dip, and "down" weeks', async () => {
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'continuo-e2e-')), 'history.json');
  const seeded = JSON.parse(execFileSync('pnpm', ['exec', 'tsx', 'e2e/lib/seed-history.ts', file, 'fr'], { encoding: 'utf8' }).trim().split('\n').at(-1));
  console.log(`  seeded: ${JSON.stringify(seeded)}`);
  assert.ok(seeded.lowestInGap < seeded.scoreBeforeGap, 'the engine itself reports a decline over the gap');

  const { page, problems, context } = await openApp({ viewport: DESKTOP });
  try {
    await page.goto('/settings');
    await page.getByRole('region', { name: 'Your data' }).waitFor();
    await page.getByTestId('import-file').setInputFiles(file);
    await until(async () => (await readEvents(page)).length === seeded.events, 'the history to be imported', { timeout: 30_000 });

    await page.goto('/progress');
    await page.getByRole('heading', { level: 1, name: 'Progress' }).waitFor();
    const fluency = page.locator('section[aria-labelledby="fluency-heading"]');
    await fluency.locator('svg[role="img"]').first().waitFor({ timeout: 20_000 });

    // The whole record, not just the last weeks.
    const everything = fluency.getByRole('radiogroup', { name: 'How far back to show' }).getByRole('radio', { name: 'Everything so far' });
    if ((await everything.count()) > 0) await everything.click();

    // Days away are shaded, and the stretch is the six weeks.
    const bands = await fluency.locator('[data-testid="away-overlay"] rect').evaluateAll((nodes) => nodes.map((node) => Number(node.getAttribute('data-away-band'))));
    console.log(`  away stretches (days): ${bands.join(', ')}`);
    assert.ok(bands.some((days) => days >= 42 && days <= 44), 'the six weeks away are shaded as one stretch');

    // The summary on the chart says it in words, for people who cannot see the line.
    const summary = await fluency.locator('svg[role="img"]').first().getAttribute('aria-label');
    console.log(`  chart summary: ${summary}`);
    assert.match(summary ?? '', /no study for 4\d days/i, 'the summary states the time away');

    // A point for every day, days away included: step through the chart with the keyboard.
    const slider = fluency.getByRole('slider', { name: 'Explore the chart day by day' });
    const days = Number(await slider.getAttribute('aria-valuemax')) + 1;
    console.log(`  the chart has ${days} daily points`);
    assert.equal(days, seeded.days, 'one point per calendar day, studied or not');
    await slider.focus();
    const read = async () => (await slider.getAttribute('aria-valuetext')) ?? '';
    const points = [];
    await page.keyboard.press('Home');
    for (let i = 0; i < days; i++) {
      points.push(await read());
      await page.keyboard.press('ArrowRight');
    }
    const away = points.filter((text) => /no study|away|0 min/i.test(text));
    console.log(`  e.g. ${points[30]} · ${points[60]}`);
    assert.ok(away.length >= 42, `the days away are read out as such (${away.length})`);
    const scoreOf = (text) => Number(text.match(/: (\d+)/)?.[1]);
    const gap = points.slice(29, 70).filter((text) => /no study|away|0 min/i.test(text));
    assert.ok(scoreOf(gap.at(-1)) < scoreOf(gap[0]), `the estimate is lower at the end of the time away than at its start (${scoreOf(gap[0])} → ${scoreOf(gap.at(-1))})`);
    await shot(page, 'g-01-progress-desktop');

    // The week list: weeks away are part of the record, and falling weeks say "down".
    const weekly = page.getByRole('region', { name: 'Week by week' });
    await weekly.waitFor();
    const more = fluency.getByRole('button', { name: /^Show all \d+ weeks$/ });
    if ((await more.count()) > 0) await more.click();
    const weeks = (await weekly.locator('tbody tr').allInnerTexts()).map((week) => week.replace(/\s+/g, ' '));
    console.log(`  weeks: ${weeks.join(' | ')}`);
    assert.ok(weeks.length >= 10, 'every week is listed');
    const down = weeks.filter((week) => /down \d+/.test(week));
    assert.ok(down.length >= 1, 'at least one week is marked "down"');
    assert.ok(weeks.filter((week) => /no study/.test(week)).length >= 5, 'the weeks away say "no study"');
    assert.ok(down.some((week) => /no study/.test(week)), 'and a week away is one of the "down" weeks');
    await page.setViewportSize(PHONE);
    await shot(page, 'g-02-progress-phone');
    expectClean(problems);
  } finally {
    await context.close();
  }
});
