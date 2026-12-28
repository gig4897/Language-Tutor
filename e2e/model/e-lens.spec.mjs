/**
 * Flow E — the Lens, with a real vision model.
 *
 * "Read": a picture of printed French (rendered here with sharp) is read by the model; the
 * words the learner chooses are added and show up in their words. "Name it": a simple photo
 * from the course's own media is named, with an example sentence, and can be kept.
 * (Product rule 13: what the camera catches enters the learner model.)
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { bridgeStats, closeBrowser, expectClean, MODEL, modelCalls, openApp, PHONE, shot, until, visibleText } from '../lib/harness.mjs';
import { connectOpenRouter, onboard, readEvents } from '../lib/flows.mjs';

after(closeBrowser);

const require = createRequire(import.meta.url);
const flat = (rows) => rows.map((row) => row.event ?? row);

const SIGN = ['BOULANGERIE DU MARCHÉ', 'Pain frais tous les jours', 'Ouvert de 7 h à 19 h', 'Fermé le lundi'];

/** A shop sign as a JPEG: dark letters on a cream board, the way a phone would photograph one. */
async function renderSign(file) {
  const sharp = require('sharp');
  const lines = SIGN.map((line, i) => `<text x="450" y="${150 + i * 105}" text-anchor="middle" font-family="DejaVu Sans, Liberation Sans, sans-serif" font-weight="${i === 0 ? 700 : 400}" font-size="${i === 0 ? 58 : 50}" fill="#22201c">${line}</text>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><rect width="900" height="600" fill="#f4ecd8"/><rect x="24" y="24" width="852" height="552" fill="none" stroke="#7a5c2e" stroke-width="8"/>${lines}</svg>`;
  await sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toFile(file);
  return file;
}

test('E · Lens: read a printed sign, keep its words; name a thing in a photo', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'continuo-e2e-'));
  const sign = await renderSign(path.join(dir, 'sign.jpg'));
  const { page, problems, context } = await openApp({ viewport: PHONE, model: true });
  try {
    await onboard(page, { lang: 'fr', then: 'connect' });
    const verdict = await connectOpenRouter(page, { model: MODEL });
    assert.match(verdict, /Can read images, so the camera works with it/, 'the connected model can see');

    await page.getByRole('link', { name: 'Lens' }).first().click();
    await page.getByRole('button', { name: 'Choose a photo' }).first().waitFor({ timeout: 20_000 });
    // Before anything is sent, the screen says where a photo goes.
    assert.match(await page.locator('main').innerText(), /Your photo goes only to the model you connected/);
    await shot(page, 'e-01-lens-ready', { fullPage: false });

    /* ── Read ── */
    await page.locator('input[type="file"]').setInputFiles(sign);
    const sheet = page.getByRole('dialog').filter({ has: page.getByRole('region', { name: 'Text in the picture' }) });
    await sheet.waitFor({ timeout: 90_000 });
    const read = await visibleText(sheet.getByRole('region', { name: 'Text in the picture' }));
    console.log(`  read: ${read.slice(0, 220)}`);
    assert.match(read, /boulangerie/i, 'the model read the sign');
    assert.match(read, /pain frais/i);
    assert.match(read, /lundi/i);
    assert.match(await sheet.innerText(), /Read by your connected model .+ It can make mistakes\./s, 'it says who read it and that it can be wrong');

    const chips = sheet.locator('section[aria-labelledby="lens-keep-heading"] button');
    const offered = (await chips.allInnerTexts()).map((text) => text.replace(/\s+/g, ' ').trim());
    console.log(`  offered: ${offered.join(' | ')}`);
    assert.ok(offered.length >= 3, 'words from the sign are offered');
    await shot(page, 'e-02-read-result');
    const add = sheet.getByRole('button', { name: /^Add \d+ words?$/ });
    const count = Number((await add.innerText()).match(/\d+/)[0]);
    await add.click();
    await until(async () => flat(await readEvents(page)).some((event) => event.type === 'lens.captured'), 'the capture to be recorded', { timeout: 15_000 });

    const afterRead = flat(await readEvents(page));
    const kept = afterRead.filter((event) => event.type === 'item.introduced' && event.source === 'lens-text');
    assert.equal(kept.length, count, `each kept word is introduced from the lens (${count})`);
    assert.ok(kept.every((event) => /^(lex|chunk):fr:/.test(event.itemId)));
    console.log(`  kept: ${kept.map((event) => event.itemId).join(', ')}`);

    /* ── Name it ── */
    await page.getByRole('radio', { name: /Name it/ }).click();
    await page.locator('input[type="file"]').setInputFiles(path.resolve('public/media/fr/baguettes-paris.webp'));
    const thing = page.getByRole('dialog').filter({ has: page.getByRole('region', { name: 'The thing in the picture' }) });
    await thing.waitFor({ timeout: 90_000 });
    const named = await visibleText(thing.getByRole('region', { name: 'The thing in the picture' }));
    console.log(`  named: ${named.slice(0, 220)}`);
    assert.match(named, /baguette|pain/i, 'the model named what is in the photo');
    assert.match(named, /In a sentence/i, 'with an example sentence');
    await shot(page, 'e-03-name-result');
    const unsure = thing.getByRole('button', { name: 'Yes, that is it' });
    if ((await unsure.count()) > 0) await unsure.click();
    const keep = thing.getByRole('button', { name: 'Add to my words' });
    if ((await keep.count()) > 0 && (await keep.isEnabled())) {
      await keep.click();
      await until(async () => flat(await readEvents(page)).filter((event) => event.type === 'lens.captured').length >= 2, 'the second capture to be recorded', { timeout: 15_000 });
      const object = flat(await readEvents(page)).filter((event) => event.type === 'item.introduced' && event.source === 'lens-object');
      console.log(`  kept object: ${object.map((event) => event.itemId).join(', ') || '(already in your words)'}`);
    } else {
      console.log('  the named word was already in the learner’s words');
      await thing.getByRole('button', { name: /^(Done|Take another)$/ }).first().click();
    }

    /* ── They are the learner's words now ── */
    await page.getByRole('link', { name: 'Progress' }).first().click();
    const words = page.getByRole('region', { name: 'Your words' });
    await words.waitFor();
    // The panel lists the newest few and counts the rest.
    const lastKept = kept.at(-1).itemId.split(':')[2].split('|')[0];
    await until(async () => (await words.innerText()).toLowerCase().includes(lastKept.toLowerCase()), `“${lastKept}” under Your words`, { timeout: 15_000 });
    const mine = (await words.innerText()).replace(/\s+/g, ' ');
    assert.match(mine, /From your lens and lookups/);
    assert.match(mine, /from the camera/);
    const total = flat(await readEvents(page)).filter((event) => event.type === 'item.introduced' && /^lens-/.test(event.source)).length;
    const listed = await words.locator('li').count();
    const more = Number(mine.match(/And (\d+) more/)?.[1] ?? 0);
    assert.equal(listed + more, total, `all ${total} words from the camera are accounted for`);
    await shot(page, 'e-04-your-words');

    const calls = modelCalls().filter((call) => JSON.stringify(call.request ?? '').includes('image_url') || JSON.stringify(call.request ?? '').includes('"image"'));
    console.log(`  vision requests: ${calls.length}; spent so far: $${bridgeStats().spent?.toFixed(4)}`);
    expectClean(problems);
  } catch (error) {
    await shot(page, 'e-failure').catch(() => {});
    throw error;
  } finally {
    await context.close();
  }
});
