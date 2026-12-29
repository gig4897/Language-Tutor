/**
 * Flow J (no model) — the public page of model results.
 *
 * The owner's rule: recommend only what is acceptable at every level, show every result all the
 * same, and mark a recommendation by drawing a box round it. A visitor who has chosen nothing —
 * no language, no model, no server — opens the page from the welcome screen and sees:
 *
 *   J1  on a phone, as the board stands today (no model has sat the conversation test yet):
 *       one plain sentence saying the recommendations are provisional, dashed boxes and no
 *       solid ones, one language at a time with a card per model, nothing running off the side;
 *   J2  on a desktop, with a board that has every state: a solid box round each recommended
 *       cell, a dashed one round each provisional cell, a box round the whole row of a model
 *       recommended in every language, and every other result there, unboxed and readable;
 *       filters, order, sub-scores on demand, by keyboard too;
 *   J3  where a model is picked or connected, one line of what the board says — and a model it
 *       does not recommend can still be connected;
 *   J4  a host with no results: the page says so, and nothing else breaks.
 *
 * The board is served to the page by the spec (the unit tests' own fixtures), so what is drawn
 * can be held to the data exactly. If the site has a published board of its own, J5 opens it.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, test } from 'node:test';
import { BASE, closeBrowser, DESKTOP, expectClean, openApp, PHONE, shot, sleep, until } from '../lib/harness.mjs';
import { onboard } from '../lib/flows.mjs';

after(closeBrowser);

const LANGS = ['zh', 'hi', 'es', 'ar', 'fr', 'bn', 'pt'];
const { full, pending } = JSON.parse(execFileSync('pnpm', ['exec', 'tsx', 'e2e/lib/board-fixture.ts'], { encoding: 'utf8' }).trim().split('\n').at(-1));

/** Serve a board (or "not there") in place of the published file. */
async function publish(page, board) {
  await page.route('**/models/board.json', (route) =>
    board ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(board) }) : route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not found' }),
  );
}

/** What the board itself says should be boxed, for one model and language. */
const boxOf = (cell) => (!cell ? null : cell.stale ? 'none' : cell.recommended ? 'solid' : cell.provisional ? 'dashed' : 'none');
const count = (board, box) => board.models.reduce((sum, model) => sum + LANGS.filter((lang) => boxOf(model.results[lang]) === box).length, 0);

async function openFromWelcome(page, welcomeShot) {
  await page.goto('/');
  await page.waitForURL('**/welcome');
  const link = page.getByRole('link', { name: 'Model results' });
  await link.waitFor();
  assert.ok(await link.isVisible(), 'the welcome screen links to the results');
  // … without costing the first screen any room: all seven languages still show.
  const languages = page.getByRole('radiogroup', { name: 'Language' }).getByRole('radio');
  assert.equal(await languages.count(), 7);
  if (welcomeShot) await shot(page, welcomeShot, { fullPage: false });
  await link.click();
  await page.waitForURL('**/models');
  await page.getByRole('heading', { level: 1, name: 'Model results' }).waitFor();
  await page.getByRole('region', { name: 'All results' }).waitFor();
}

/** How an element's box is actually drawn. */
const drawn = (locator) =>
  locator.evaluate((node) => {
    const style = getComputedStyle(node);
    return { style: style.borderTopStyle, width: Number.parseFloat(style.borderTopWidth), colour: style.borderTopColor, opacity: Number(style.opacity) };
  });
const visibleColour = (colour) => !/rgba?\(\s*0,\s*0,\s*0,\s*0\s*\)|transparent/.test(colour.replace(/\s+/g, ' '));
/** Text as it reads on screen: one line, without the words kept for screen readers ("out of 100"). */
const seen = (text) => text.replace(/\s+/g, ' ').replace(/ out of 100/g, '').trim();
const noSidewaysScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

test('J1 · phone, today’s board: provisional in one sentence, dashed boxes, one language at a time', async () => {
  const { page, problems, context } = await openApp({ viewport: PHONE });
  try {
    await publish(page, pending);
    await openFromWelcome(page, 'j-00-welcome-phone');
    await shot(page, 'j-01-phone-top', { fullPage: false });

    // What we recommend, first — and said to be provisional, once, plainly.
    const headings = await page.getByRole('heading', { level: 2 }).allInnerTexts();
    assert.deepEqual(headings, ['What we recommend, for now', 'All results', 'How to read it']);
    const note = (await page.getByTestId('recommendation-note').innerText()).replace(/\s+/g, ' ');
    console.log(`  note: ${note}`);
    assert.equal(note, 'These are provisional: the models below pass every automatic check, and their conversations have still to be read.');
    const everywhere = page.getByTestId('recommended-everywhere').getByRole('listitem');
    assert.deepEqual(await everywhere.evaluateAll((items) => items.map((item) => item.getAttribute('data-box'))), ['dashed', 'dashed']);
    assert.match((await everywhere.first().innerText()).replace(/\s+/g, ' '), /Gemma 4 31B Open Provisional in all seven languages\./);

    // No solid box anywhere; the dashed ones are drawn dashed.
    assert.equal(await page.locator('[data-box="solid"], [data-row-box="solid"]').count(), 0, 'nothing is solidly recommended yet');
    const key = (await page.getByRole('list', { name: 'What the boxes mean' }).innerText()).replace(/\s+/g, ' ');
    assert.match(key, /Solid box: recommended \(none yet\)/);
    assert.match(key, /Dashed box: provisional — its conversations have still to be read/);
    assert.doesNotMatch(key, /boxed row/, 'there are no rows on a phone');

    // Language by language, folded on a phone: the first is open, each says how many it holds.
    const folded = page.getByTestId('recommended-by-language').locator(':scope > li');
    assert.deepEqual(await folded.evaluateAll((items) => items.map((item) => item.querySelector('details').open)), [true, false, false, false, false, false, false]);
    assert.deepEqual((await folded.locator('summary').allInnerTexts()).map((text) => text.replace(/\s+/g, ' ').trim()), ['Mandarin 3 models', 'Hindi 4 models', 'Spanish 5 models', 'Arabic 3 models', 'French 5 models', 'Bengali 2 models', 'Portuguese 4 models']);
    const spanish = page.getByTestId('recommended-by-language').locator('[data-lang="es"]');
    await spanish.locator('summary').click();
    const picks = await spanish.locator('li').evaluateAll((items) => items.map((item) => [item.getAttribute('data-model'), item.getAttribute('data-box')]));
    console.log(`  Spanish, recommended for now: ${picks.map(([id]) => id).join(', ')}`);
    assert.deepEqual(picks, [
      ['google/gemma-3-12b-it', 'dashed'],
      ['mistralai/mistral-small-3.2-24b-instruct', 'dashed'],
      ['google/gemma-4-31b-it', 'dashed'],
      ['anthropic/claude-sonnet-5.6', 'dashed'],
      ['google/gemini-3.5-flash-lite', 'dashed'],
    ]);
    assert.match(await spanish.innerText(), /12B · 8 GB GPU or 16 GB Mac/, 'what it takes to run the smallest one is said');
    await spanish.scrollIntoViewIfNeeded();
    await shot(page, 'j-01b-phone-by-language', { fullPage: false });

    // All results, on a phone: one language, a card per model, the same boxes.
    const results = page.getByRole('region', { name: 'All results' });
    assert.equal(await results.getByRole('table').count(), 0, 'no seven-column table on a phone');
    const language = results.getByLabel('Language', { exact: true });
    assert.equal(await language.inputValue(), 'es');
    assert.deepEqual(await language.locator('option').evaluateAll((options) => options.map((option) => option.value)), LANGS);
    const cards = () => results.getByRole('list', { name: /^Results for / }).locator(':scope > li');
    const boxes = async () => Object.fromEntries(await cards().evaluateAll((items) => items.map((item) => [item.getAttribute('data-model'), item.getAttribute('data-box') ?? 'none'])));
    const expected = (lang) => Object.fromEntries(pending.models.map((model) => [model.id, boxOf(model.results[lang]) ?? 'none']));
    assert.equal(await cards().count(), pending.models.length, 'every model is listed');
    assert.deepEqual(await boxes(), expected('es'));
    await results.scrollIntoViewIfNeeded();
    await shot(page, 'j-02-phone-results-spanish', { fullPage: false });

    await language.selectOption('bn');
    await results.getByRole('list', { name: 'Results for Bengali' }).waitFor();
    assert.deepEqual(await boxes(), expected('bn'));
    const dashedCard = cards().filter({ has: page.locator('text=Gemma 4 31B') }).first();
    const unboxedCard = cards().filter({ has: page.locator('text=Mistral Small 3.2 24B') }).first();
    const dashed = await drawn(dashedCard);
    const unboxed = await drawn(unboxedCard);
    console.log(`  a provisional card: ${JSON.stringify(dashed)}; an unboxed one: ${JSON.stringify(unboxed)}`);
    assert.equal(dashed.style, 'dashed');
    assert.ok(dashed.width >= 2 && visibleColour(dashed.colour), 'the dashed box is drawn');
    assert.ok(!visibleColour(unboxed.colour), 'an unboxed card has no visible border');
    assert.equal(unboxed.opacity, 1, 'and is not dimmed');
    assert.match(seen(await unboxedCard.innerText()), /71 Not recommended/, 'its result is there, in words');
    assert.match((await cards().filter({ has: page.locator('text=Gemma 3 12B') }).first().innerText()).replace(/\s+/g, ' '), /Not tested for Bengali\./);
    assert.match((await dashedCard.innerText()).replace(/\s+/g, ' '), /Provisional in all seven languages\./, 'the boxed row is said on the card');

    // Sub-scores on demand.
    await dashedCard.getByText('Show sub-scores').click();
    const details = (await dashedCard.getByTestId('sub-scores').innerText()).replace(/\s+/g, ' ');
    assert.match(details, /Beginner 93 Intermediate 90 No conversation result\./);

    // "Recommended only" keeps the provisional ones (and says so).
    await results.getByRole('switch', { name: 'Recommended only' }).click();
    assert.deepEqual(Object.keys(await boxes()).sort(), ['anthropic/claude-sonnet-5.6', 'google/gemma-4-31b-it']);
    assert.match(await results.innerText(), /Only the boxed models, provisional ones included\./);
    await results.getByRole('switch', { name: 'Recommended only' }).click();

    assert.ok(await noSidewaysScroll(page), 'nothing runs off the side of the phone');
    await shot(page, 'j-03-phone-results-bengali', { fullPage: false });
    await shot(page, 'j-04-phone-whole-page');

    // How to read it.
    const how = page.getByRole('region', { name: 'How to read it' });
    assert.deepEqual(await how.getByTestId('rules').getByRole('listitem').allInnerTexts(), pending.rules, 'the rules are the board’s own, word for word');
    assert.match((await how.getByTestId('thresholds').innerText()).replace(/\s+/g, ' '), /90 or more out of 100: fit to teach\. 85 to 89: usable, expect mistakes\. Below 85: not recommended\./);
    assert.match(await how.getByTestId('exam-version').innerText(), /Exam version 2026\.12-b · results published 28 December 2026\./);
    assert.match(await how.getByTestId('not-a-lock').innerText(), /Any model can still be connected\. A recommendation is advice, not a lock\./);

    // And back to where they came from.
    await page.getByRole('button', { name: 'Back' }).click();
    await page.waitForURL('**/welcome');
    expectClean(problems);
  } finally {
    await context.close();
  }
});

test('J2 · desktop, a full board: a solid box on each recommended cell, dashed on provisional, a box round the row', async () => {
  const { page, problems, context } = await openApp({ viewport: DESKTOP });
  try {
    await publish(page, full);
    await openFromWelcome(page);
    const table = page.getByRole('region', { name: 'All results' }).getByRole('table');
    await table.waitFor();
    assert.deepEqual(await table.getByRole('columnheader').allInnerTexts(), ['Model', 'Mandarin', 'Hindi', 'Spanish', 'Arabic', 'French', 'Bengali', 'Portuguese']);

    // Every model, every language: the box drawn is the box the board asks for.
    const rows = await table.locator('tbody tr').evaluateAll((trs) =>
      trs.map((tr) => ({
        id: tr.getAttribute('data-model'),
        row: tr.getAttribute('data-row-box'),
        cells: Array.from(tr.querySelectorAll('td')).map((td) => td.querySelector('[data-box]')?.getAttribute('data-box') ?? (td.querySelector('[data-standing]') ? 'none' : null)),
      })),
    );
    assert.equal(rows.length, full.models.length, 'no model is left out');
    for (const model of full.models) {
      const row = rows.find((entry) => entry.id === model.id);
      assert.deepEqual(row.cells, LANGS.map((lang) => boxOf(model.results[lang])), `${model.name}: boxes as the board says`);
      assert.equal(row.row, model.recommendedAll ? 'solid' : null, `${model.name}: ${model.recommendedAll ? 'a boxed row' : 'no row box'}`);
    }
    const solid = await table.locator('td [data-box="solid"]').count();
    const dashedCount = await table.locator('td [data-box="dashed"]').count();
    console.log(`  boxes: ${solid} solid, ${dashedCount} dashed, ${rows.filter((row) => row.row).length} boxed rows, of ${full.models.length} models`);
    assert.equal(solid, count(full, 'solid'));
    assert.equal(dashedCount, count(full, 'dashed'));
    assert.ok(solid > 0 && dashedCount > 0);

    // Drawn for real: 2 px, solid or dashed, in a colour; the rest borderless and not dimmed.
    const mistral = table.locator('tr[data-model="mistralai/mistral-small-3.2-24b-instruct"]');
    const a = await drawn(mistral.locator('[data-box="solid"]').first());
    const b = await drawn(mistral.locator('[data-box="dashed"]').first());
    const c = await drawn(mistral.locator('[data-standing="poor"]').first());
    console.log(`  recommended cell: ${JSON.stringify(a)}; provisional: ${JSON.stringify(b)}; not recommended: ${JSON.stringify(c)}`);
    assert.equal(a.style, 'solid');
    assert.equal(b.style, 'dashed');
    assert.ok(a.width >= 2 && b.width >= 2 && visibleColour(a.colour) && visibleColour(b.colour));
    assert.ok(!visibleColour(c.colour) && c.opacity === 1, 'an unrecommended result is unboxed, not hidden or greyed out');
    const cellsOf = async (id) => (await table.locator(`tr[data-model="${id}"] td`).allInnerTexts()).map(seen);
    assert.deepEqual(await cellsOf('mistralai/mistral-small-3.2-24b-instruct'), ['86 Usable', '91 Provisional', '93 Recommended', '90 Beginners only', '94 Recommended', '71 Not recommended', '93 Recommended']);
    assert.deepEqual(await cellsOf('google/gemma-3-12b-it'), ['90 Beginners only', '91 Fit on the exam Older result', '92 Provisional', '74 Not recommended', '91 Provisional', 'Not tested for Bengali', '88 Usable']);

    // The box round a whole row: every cell of the row carries it, its ends closed.
    const row = table.locator('tr[data-model="google/gemma-4-31b-it"]');
    const edges = await row.locator(':scope > *').evaluateAll((cells) =>
      cells.map((cell) => {
        const style = getComputedStyle(cell);
        return { top: `${style.borderTopWidth} ${style.borderTopStyle}`, bottom: `${style.borderBottomWidth} ${style.borderBottomStyle}`, start: style.borderLeftWidth, end: style.borderRightWidth, colour: style.borderTopColor };
      }),
    );
    assert.equal(edges.length, 8);
    for (const edge of edges) {
      assert.equal(edge.top, '2px solid');
      assert.equal(edge.bottom, '2px solid');
      assert.ok(visibleColour(edge.colour));
    }
    assert.equal(edges[0].start, '2px', 'closed at the start');
    assert.equal(edges.at(-1).end, '2px', 'closed at the end');
    const plain = await table.locator('tr[data-model="qwen/qwen3.5-9b"] > *').evaluateAll((cells) => cells.map((cell) => getComputedStyle(cell).borderTopColor));
    assert.ok(plain.every((colour) => !visibleColour(colour)), 'an ordinary row has no box');
    assert.match(await row.innerText(), /Recommended in all seven/);

    // The recommendations above say the same, with one sentence about the dashes.
    assert.equal((await page.getByTestId('recommendation-note').innerText()).replace(/\s+/g, ' '), 'A dashed box is provisional: that model passes every automatic check, and its conversations have still to be read.');
    assert.deepEqual(await page.getByTestId('recommended-everywhere').getByRole('listitem').evaluateAll((items) => items.map((item) => item.getAttribute('data-box'))), ['solid', 'solid']);
    await shot(page, 'j-05-desktop-recommended', { fullPage: false });
    await table.scrollIntoViewIfNeeded();
    await shot(page, 'j-06-desktop-table', { fullPage: false });
    await shot(page, 'j-07-desktop-whole-page');

    // Sub-scores on demand — by keyboard.
    const toggle = mistral.getByRole('button', { name: 'Show sub-scores for Mistral Small 3.2 24B' });
    await toggle.focus();
    await page.keyboard.press('Enter');
    await mistral.getByRole('button', { name: 'Hide sub-scores for Mistral Small 3.2 24B' }).waitFor();
    const spanish = (await mistral.locator('td').nth(2).getByTestId('sub-scores').innerText()).replace(/\s+/g, ' ');
    console.log(`  Mistral Small, Spanish: ${spanish}`);
    assert.match(spanish, /Beginner 95 Intermediate 91 Conversation 92 Conversation at A1 96 Conversation at A2 94 Conversation at B1 91 Conversation at B2 88 Its conversations were read line by line, by an AI reader\./);
    assert.match((await mistral.locator('td').nth(3).innerText()).replace(/\s+/g, ' '), /Fit for beginners only/);
    await mistral.scrollIntoViewIfNeeded();
    await shot(page, 'j-08-desktop-sub-scores', { fullPage: false });

    // Filters and order, by keyboard: the "Kind" group is one tab stop with arrow keys.
    const region = page.getByRole('region', { name: 'All results' });
    const names = async () => (await table.locator('tbody tr').evaluateAll((trs) => trs.map((tr) => tr.getAttribute('data-model'))));
    assert.deepEqual(await names(), ['meta-llama/llama-3.1-8b-instruct', 'qwen/qwen3.5-9b', 'google/gemma-3-12b-it', 'mistralai/mistral-small-3.2-24b-instruct', 'google/gemma-4-31b-it', 'anthropic/claude-sonnet-5.6', 'google/gemini-3.5-flash-lite'], 'by size: the smallest open model first, cloud models after');
    await region.getByRole('radio', { name: 'All', exact: true }).focus();
    await page.keyboard.press('ArrowRight');
    assert.equal((await names()).length, 5, 'open models only');
    await page.keyboard.press('ArrowRight');
    assert.deepEqual(await names(), ['anthropic/claude-sonnet-5.6', 'google/gemini-3.5-flash-lite'], 'cloud models only');
    await page.keyboard.press('Home');
    await region.getByRole('radio', { name: 'By name' }).click();
    assert.equal((await names())[0], 'anthropic/claude-sonnet-5.6');
    await region.getByRole('radio', { name: /^By size/ }).click();
    await region.getByLabel('Language', { exact: true }).selectOption('bn');
    assert.deepEqual(await table.getByRole('columnheader').allInnerTexts(), ['Model', 'Bengali']);
    assert.equal((await names()).length, 7, 'choosing a language hides no model');
    await region.getByRole('switch', { name: 'Recommended only' }).press('Space');
    assert.deepEqual(await names(), ['google/gemma-4-31b-it', 'anthropic/claude-sonnet-5.6']);
    assert.match(await region.getByRole('status').innerText(), /2 of 7 models\. Bengali only\./);
    await shot(page, 'j-09-desktop-bengali-recommended-only', { fullPage: false });
    assert.ok(await noSidewaysScroll(page));

    // Opened cold — a link someone was sent — it is the same page, with the way into the app.
    await page.goto('/models?lang=hi');
    await page.getByRole('region', { name: 'All results' }).getByRole('table').waitFor();
    assert.deepEqual(await page.getByRole('region', { name: 'All results' }).getByRole('columnheader').allInnerTexts(), ['Model', 'Hindi']);
    assert.equal(await page.getByTestId('recommended-by-language').locator(':scope > li').first().getAttribute('data-lang'), 'hi');
    assert.equal(await page.getByRole('link', { name: 'Open the app' }).getAttribute('href'), '/');
    expectClean(problems);
  } finally {
    await context.close();
  }
});

test('J3 · where a model is picked or connected, one line of what the board says — and it never blocks', async () => {
  const { page, problems, context } = await openApp({ viewport: PHONE });
  try {
    await publish(page, full);
    await onboard(page, { lang: 'fr', then: 'connect' });
    const link = page.getByRole('link', { name: 'See the models we recommend for French' });
    assert.equal(await link.getAttribute('href'), '/models?lang=fr');

    await page.getByRole('radio', { name: /My own model server/ }).click();
    const field = page.getByLabel('Model', { exact: true });
    await field.waitFor();
    const line = page.getByTestId('board-line');
    const says = async (id) => {
      await field.fill(id);
      await sleep(150);
      return (await line.count()) > 0 ? { standing: await line.first().getAttribute('data-board'), text: (await line.first().innerText()).replace(/\s+/g, ' ') } : null;
    };
    await field.fill('');
    assert.equal(await line.count(), 0, 'nothing typed, nothing said');
    const cases = [
      ['gemma4:31b', 'recommended', /^Recommended for French in our results\./],
      ['google/gemma-4-31b-it', 'recommended', /^Recommended for French/],
      ['gemma3:12b', 'provisional', /^Provisionally recommended for French: it passed every automatic check, and its conversations have still to be read\./],
      ['qwen3.5:9b-q4_K_M', 'poor', /^Not recommended for French in our results\. You can still use it\./],
      ['gemma4:12b', 'not-tested', /^Not tested: this model is not in our results/],
      ['my-own-finetune', 'not-tested', /^Not tested:/],
    ];
    for (const [id, standing, text] of cases) {
      const said = await says(id);
      console.log(`  ${id} → ${said?.text}`);
      assert.equal(said?.standing, standing, id);
      assert.match(said.text, text, id);
      assert.match(said.text, /All results$/);
    }
    // Whatever the line says, the form goes on as before: the model can be tested (and saved).
    await says('qwen3.5:9b-q4_K_M');
    assert.ok(await page.getByRole('button', { name: 'Test the connection' }).isEnabled(), 'a model the board does not recommend can still be connected');
    await line.scrollIntoViewIfNeeded();
    await shot(page, 'j-10-connect-board-line', { fullPage: false });

    // The line leads to the results for that language.
    await line.getByRole('link', { name: 'All results' }).click();
    await page.waitForURL('**/models?lang=fr');
    const results = page.getByRole('region', { name: 'All results' });
    await results.getByRole('list', { name: 'Results for French' }).waitFor();
    assert.equal(await results.getByLabel('Language', { exact: true }).inputValue(), 'fr');
    const mine = page.getByTestId('recommended-by-language').locator(':scope > li').first();
    assert.match(await mine.innerText(), /French\s+your language/);
    assert.equal(await mine.locator('details').evaluate((node) => node.open), true, 'the learner’s own language is the one that is open');

    // Settings has the way there too.
    await page.goto('/settings');
    assert.equal(await page.getByRole('region', { name: 'Model' }).getByRole('link', { name: 'See the models we recommend' }).getAttribute('href'), '/models?lang=fr');
    assert.equal(await page.getByRole('region', { name: 'About and privacy' }).getByRole('link', { name: 'Model results' }).getAttribute('href'), '/models');

    // The app's text-size setting holds on the results page: at 150 % nothing runs off the side
    // of a phone, and a desktop wide enough for the table gets the one-language list instead.
    await page.getByRole('region', { name: 'Accessibility' }).getByRole('radio', { name: '150 percent' }).click();
    await sleep(300);
    await page.getByRole('region', { name: 'About and privacy' }).getByRole('link', { name: 'Model results' }).click();
    await page.waitForURL('**/models');
    await page.getByRole('region', { name: 'All results' }).getByRole('list', { name: 'Results for French' }).waitFor();
    assert.ok(await noSidewaysScroll(page), 'at 150 % text nothing runs off the side of the phone');
    const size = await page.getByRole('heading', { level: 1 }).evaluate((node) => Number.parseFloat(getComputedStyle(node).fontSize));
    assert.ok(size > 36, `the page's text is larger (title ${size}px)`);
    await page.getByRole('region', { name: 'All results' }).scrollIntoViewIfNeeded();
    await shot(page, 'j-10b-phone-150-percent', { fullPage: false });
    await page.setViewportSize(DESKTOP);
    await sleep(300);
    assert.equal(await page.getByRole('region', { name: 'All results' }).getByRole('table').count(), 0, 'large text on a desktop: the list, not a cramped table');
    assert.ok(await noSidewaysScroll(page));
    await page.setViewportSize(PHONE);
    expectClean(problems);
  } finally {
    await context.close();
  }
});

test('J4 · a host with no results: the page says so, the connect screen just leaves its line out', async () => {
  const { page, problems, context } = await openApp({ viewport: PHONE });
  try {
    await publish(page, null);
    await page.goto('/models');
    await page.getByText('The results could not be loaded').waitFor();
    assert.match(await page.locator('main').innerText(), /Nothing else in the app depends on it, and any model can still be connected\./);
    assert.equal(await page.getByRole('table').count(), 0);
    await shot(page, 'j-11-no-results', { fullPage: false });

    // They arrive: "Try again" shows them.
    await page.unroute('**/models/board.json');
    await publish(page, pending);
    await page.getByRole('button', { name: 'Try again' }).click();
    await page.getByRole('region', { name: 'All results' }).waitFor();

    // And with none again, connecting a model is exactly as it was.
    await page.unroute('**/models/board.json');
    await publish(page, null);
    await onboard(page, { lang: 'fr', then: 'connect' });
    await page.getByRole('radio', { name: /My own model server/ }).click();
    await page.getByLabel('Model', { exact: true }).fill('gemma4:31b');
    await sleep(400);
    assert.equal(await page.getByTestId('board-line').count(), 0, 'no line, and no complaint');
    assert.ok(await page.getByRole('button', { name: 'Test the connection' }).isEnabled());
    expectClean(problems);
  } finally {
    await context.close();
  }
});

test('J5 · the board this site publishes, if it has one, opens and reads', async (t) => {
  const response = await fetch(`${BASE}/models/board.json`).catch(() => null);
  const type = response?.headers.get('content-type') ?? '';
  if (!response?.ok || !/json/.test(type)) return t.skip('this build has no /models/board.json yet');
  const board = await response.json();
  const { page, problems, context } = await openApp({ viewport: DESKTOP });
  try {
    await page.goto('/models');
    const table = page.getByRole('region', { name: 'All results' }).getByRole('table');
    await table.waitFor({ timeout: 20_000 });
    const rows = await table.locator('tbody tr').count();
    const solid = await table.locator('td [data-box="solid"]').count();
    const dashedCount = await table.locator('td [data-box="dashed"]').count();
    console.log(`  published board: exam ${board.examVersion}, ${board.models.length} models; drawn: ${rows} rows, ${solid} solid, ${dashedCount} dashed boxes${board.conversationPending ? ' (conversation test pending)' : ''}`);
    assert.equal(rows, board.models.length, 'every published model is listed');
    assert.equal(solid, count(board, 'solid'));
    assert.equal(dashedCount, count(board, 'dashed'));
    if (solid === 0 && dashedCount > 0) assert.match(await page.getByTestId('recommendation-note').innerText(), /^These are provisional:/);
    await until(async () => (await page.getByTestId('exam-version').innerText()).includes(board.examVersion), 'the exam version to be shown');
    await shot(page, 'j-12-published-board');
    await page.setViewportSize(PHONE);
    await page.reload();
    await page.getByRole('region', { name: 'All results' }).getByRole('list', { name: /^Results for / }).waitFor({ timeout: 20_000 });
    assert.ok(await noSidewaysScroll(page));
    await shot(page, 'j-13-published-board-phone');
    expectClean(problems);
  } finally {
    await context.close();
  }
});
