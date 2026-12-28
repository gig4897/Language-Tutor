/**
 * Flow H (first run, no model) — the four languages that do not use the Latin alphabet.
 *
 * Arabic (right-to-left, vowelled, romanisation as a scaffold), Mandarin (characters with
 * pinyin, tone work), Hindi and Bengali (script units): welcome → first activities. Each must
 * open on its own script from the first screen (rule 10), mark target text with the right
 * language and direction, and keep the stream moving. Screenshots are taken for a person to
 * look at — whether a glyph is drawn properly is not something a test can judge.
 */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { closeBrowser, expectClean, openApp, PHONE, shot, sleep } from '../lib/harness.mjs';
import { countBy, onboard, readEvents, streamState, waitForStream } from '../lib/flows.mjs';
import { createLearner, finishActivity, keepGoing } from '../lib/learner.mjs';

after(closeBrowser);

const SCRIPTS = {
  ar: { name: 'Arabic', letters: /[\u0621-\u064A]/, dir: 'rtl', bcp: /^ar/, activities: 4 },
  zh: { name: 'Mandarin', letters: /[\u4E00-\u9FFF]/, dir: 'ltr', bcp: /^zh/, activities: 4 },
  hi: { name: 'Hindi', letters: /[\u0900-\u097F]/, dir: 'ltr', bcp: /^hi/, activities: 3 },
  bn: { name: 'Bengali', letters: /[\u0980-\u09FF]/, dir: 'ltr', bcp: /^bn/, activities: 3 },
};

/** Target-language elements in the activity: their text, language tag and direction. */
const targetText = (page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-stream-focus] .tl'))
      .filter((node) => node.offsetParent !== null)
      .map((node) => ({ text: (node.textContent ?? '').trim(), lang: node.getAttribute('lang') ?? node.closest('[lang]')?.getAttribute('lang') ?? '', dir: node.getAttribute('dir') ?? getComputedStyle(node).direction, font: getComputedStyle(node).fontFamily.split(',')[0] })),
  );

for (const [lang, script] of Object.entries(SCRIPTS)) {
  test(`H · first run in ${script.name}: its own script from the first screen`, async () => {
    const { page, problems, context } = await openApp({ viewport: PHONE });
    try {
      await onboard(page, { lang });
      const first = await waitForStream(page);
      assert.equal(first.kind, 'Script', `a script language starts with its script (got ${first.kind})`);
      await sleep(700);
      await shot(page, `h-${lang}-01-first`, { fullPage: false });

      const shown = await targetText(page);
      const native = shown.filter((entry) => script.letters.test(entry.text));
      assert.ok(native.length > 0, `${script.name} script is on the first screen`);
      for (const entry of native) {
        assert.match(entry.lang, script.bcp, `“${entry.text}” is tagged as ${script.name}`);
        assert.equal(entry.dir, script.dir, `and set ${script.dir}`);
      }
      // Romanisation is there as a scaffold at the start (rule 10).
      const text = await page.locator('[data-stream-focus]').innerText();
      assert.match(text, /[a-zA-Zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜḥṣḍṭẓʿʾšġṛṇśṃ]{1,}/, 'a romanisation or sound cue accompanies the symbol');
      console.log(`  ${lang}: ${first.reason} — e.g. ${native.slice(0, 4).map((entry) => entry.text).join(' ')} (font: ${native[0].font})`);

      const learner = createLearner();
      const kinds = [];
      for (let i = 0; i < script.activities; i++) {
        const state = await streamState(page);
        kinds.push(state.kind);
        let shots = 0;
        await finishActivity(page, learner, {
          onStep: async (did) => {
            // A few screens from inside each activity, for looking at.
            if (shots < 3 && /^(pressed: (Try them|Continue|Next)|chose)/.test(did) && Math.random() < 0.5) await shot(page, `h-${lang}-a${i + 1}-${state.kind.toLowerCase()}-${++shots}`, { fullPage: false });
          },
        });
        await keepGoing(page);
      }
      console.log(`  ${lang}: ${kinds.join(', ')}`);
      const counts = countBy(await readEvents(page));
      assert.equal(counts['activity.completed'], script.activities);
      assert.ok(counts['item.review'] > 0);
      await shot(page, `h-${lang}-02-after`, { fullPage: false });
      expectClean(problems);
    } finally {
      await context.close();
    }
  });
}
