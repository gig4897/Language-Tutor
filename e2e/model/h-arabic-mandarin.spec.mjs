/**
 * Flow H (with a model) — Arabic and Mandarin.
 *
 * Arabic: right-to-left text, fully vowelled for a beginner, romanisation as a scaffold, and
 * every piece labelled with its variety (Modern Standard for reading, Egyptian for talking).
 * Mandarin: characters with pinyin that carries its tone marks.
 * One generated story and the start of one conversation in each.
 */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { bridgeStats, closeBrowser, expectClean, MODEL, openApp, PHONE, shot, sleep, visibleText } from '../lib/harness.mjs';
import { connectOpenRouter, onboard, streamState, waitForStream } from '../lib/flows.mjs';
import { createLearner, finishActivity } from '../lib/learner.mjs';
import * as talk from '../lib/conversation.mjs';

after(closeBrowser);

const ROOT = '[data-stream-focus]';
const CASES = {
  ar: { name: 'Arabic', letters: /[\u0621-\u064A]/, greeting: 'مرحبا', dir: 'rtl' },
  zh: { name: 'Mandarin', letters: /[\u4E00-\u9FFF]/, greeting: '你好！', dir: 'ltr' },
};
const HARAKAT = /[\u064B-\u0652]/;
const TONE_MARKS = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/;

const sentencesOf = (page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-stream-focus] [aria-label="The text"] li, [data-stream-focus] [aria-label="Conversation"] li[data-who="tutor"]')).map((node) => {
      const line = node.querySelector('.tl');
      const copy = line?.cloneNode(true);
      copy?.querySelectorAll('.sr-only').forEach((hidden) => hidden.remove());
      return { text: (copy?.textContent ?? '').replace(/\s+/g, ' ').trim(), dir: line ? getComputedStyle(line).direction : '', lang: line?.getAttribute('lang') ?? line?.closest('[lang]')?.getAttribute('lang') ?? '', all: (node.textContent ?? '').replace(/\s+/g, ' ') };
    }),
  );

for (const [lang, the] of Object.entries(CASES)) {
  test(`H · ${the.name} with a model: a story and the start of a conversation`, async () => {
    const { page, problems, context } = await openApp({ viewport: PHONE, model: true });
    const learner = createLearner();
    const seen = {};
    const order = [];
    try {
      await onboard(page, { lang, then: 'connect' });
      await connectOpenRouter(page, { model: MODEL });
      await page.getByRole('link', { name: /Start learning|Back to learning/ }).click();
      await page.waitForURL('**/learn');

      for (let i = 0; i < 8 && !(seen.story && seen.task); i++) {
        const state = await waitForStream(page, 120_000);
        if (!state.kind && state.keepGoing) {
          await page.getByRole('button', { name: /^Keep going/ }).first().click();
          continue;
        }
        order.push(state.kind);
        if (state.kind === 'Story' && !seen.story) {
          await page.locator(`${ROOT} [aria-label="The text"]`).waitFor();
          await sleep(400);
          const lines = await sentencesOf(page);
          const whole = await visibleText(page.locator(ROOT));
          seen.story = { lines, whole };
          await shot(page, `h-${lang}-story`);
        }
        if (state.kind === 'Conversation' && !seen.task) {
          const brief = await visibleText(page.locator(ROOT));
          await shot(page, `h-${lang}-task-briefing`);
          await talk.startConversation(page);
          const reply = await talk.say(page, the.greeting);
          await sleep(300);
          const lines = await sentencesOf(page);
          const whole = await visibleText(page.locator(ROOT));
          await shot(page, `h-${lang}-task`, { fullPage: false });
          seen.task = { brief, lines, whole, reply };
          await talk.endConversation(page);
          await talk.readDebrief(page);
          await page.locator(ROOT).getByRole('button', { name: 'Continue' }).click();
        } else {
          await finishActivity(page, learner, { stallMs: 45_000 });
        }
        const between = await waitForStream(page, 120_000);
        if (!between.kind && between.keepGoing) await page.getByRole('button', { name: /^Keep going/ }).first().click();
      }
      console.log(`  ${lang}: ${order.join(' → ')}`);

      assert.ok(seen.story, 'a generated story came up');
      const story = seen.story.lines.filter((line) => line.text);
      console.log(`  ${lang} story: ${story.map((line) => line.text).join(' / ')}`);
      assert.ok(story.length >= 2);
      for (const line of story) {
        assert.match(line.text, the.letters, `“${line.text}” is in ${the.name} script`);
        assert.equal(line.dir, the.dir, `and runs ${the.dir}`);
      }
      assert.ok(seen.task, 'a conversation came up');
      const spoken = seen.task.lines.filter((line) => line.text);
      console.log(`  ${lang} conversation: ${spoken.map((line) => line.text).join(' / ')}  →  reply to “${the.greeting}”: ${seen.task.reply.reply}`);
      assert.match(seen.task.reply.reply, the.letters, 'the tutor answers in the language, in its script');

      if (lang === 'ar') {
        // A beginner's reading text is fully vowelled.
        assert.ok(story.every((line) => HARAKAT.test(line.text)), 'every sentence of the story carries its vowel marks');
        // Romanisation is shown at the start (rule 10) …
        assert.match(seen.story.whole, /[a-zA-Zāīūḥṣḍṭẓʿʾšġ]{2,}/, 'romanisation accompanies the text');
        // … and each piece says which Arabic it is.
        assert.match(seen.story.whole, /Modern Standard|MSA|Standard Arabic/i, 'the story is labelled as Modern Standard Arabic');
        assert.match(`${seen.task.brief} ${seen.task.whole}`, /Egyptian/i, 'the conversation is labelled as Egyptian Arabic');
      } else {
        assert.match(seen.story.whole, TONE_MARKS, 'pinyin with tone marks accompanies the characters');
        assert.match(seen.task.whole, TONE_MARKS, 'in the conversation too');
      }
      console.log(`  spent so far: $${bridgeStats().spent?.toFixed(4)}`);
      expectClean(problems);
    } catch (error) {
      await shot(page, `h-${lang}-failure`).catch(() => {});
      console.log(`  ${lang} so far: ${order.join(' → ')}`);
      throw error;
    } finally {
      await context.close();
    }
  });
}
