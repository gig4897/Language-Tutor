/**
 * Flow I — accessibility (the parts that need no model).
 *
 *  1. One whole activity with the keyboard alone: every control is reached with Tab and worked
 *     with Enter, and focus is always visible.
 *  2. Text at 150 % on a phone: nothing runs off the side, and the activity can still be done.
 *  3. "Read instead of listening": no by-ear drill is planned, nothing asks to be listened to,
 *     and script work shows what would otherwise be played.
 */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { closeBrowser, expectClean, openApp, PHONE, shot, sleep } from '../lib/harness.mjs';
import { countBy, onboard, readEvents, streamState, waitForStream } from '../lib/flows.mjs';
import { createLearner, finishActivity, keepGoing } from '../lib/learner.mjs';

after(closeBrowser);

const ROOT = '[data-stream-focus]';

/** The accessible name of whatever has focus, and whether the focus can be seen. */
const focused = (page) =>
  page.evaluate((rootSelector) => {
    const node = document.activeElement;
    if (!node || node === document.body) return null;
    const style = getComputedStyle(node);
    const ring = (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== 'none';
    return {
      name: (node.getAttribute('aria-label') || node.textContent || '').trim().replace(/\s+/g, ' '),
      tag: node.tagName.toLowerCase(),
      inActivity: Boolean(node.closest(rootSelector)),
      pressed: node.getAttribute('aria-pressed'),
      disabled: node.disabled === true || node.getAttribute('aria-disabled') === 'true',
      keyboardFocus: node.matches(':focus-visible'),
      ring,
    };
  }, ROOT);

/** Tab until a control of the activity whose name matches has focus. Returns it, or null after a full lap. */
async function tabTo(page, pattern, { max = 120 } = {}) {
  for (let i = 0; i < max; i++) {
    const now = await focused(page);
    if (now && now.inActivity && !now.disabled && pattern.test(now.name) && (now.tag === 'button' || now.tag === 'a' || now.tag === 'input' || now.tag === 'textarea')) return now;
    await page.keyboard.press('Tab');
  }
  return null;
}

const FORWARD = /^(Next|Try them|Continue|On to the questions|Show how it is read|Hear it and compare|Compare it myself|Matched|Matches|I had it|Start listening|Check)$/;

/** Tab to "Keep going" and press it. */
async function keepGoingByKeyboard(page) {
  for (let i = 0; i < 60; i++) {
    const now = await focused(page);
    if (now && /^Keep going/.test(now.name)) break;
    await page.keyboard.press('Tab');
  }
  assert.match((await focused(page))?.name ?? '', /^Keep going/, '"Keep going" can be reached with Tab');
  await page.keyboard.press('Enter');
}

test('I · one whole activity with the keyboard alone', async () => {
  const { page, problems, context } = await openApp({ viewport: PHONE });
  try {
    await onboard(page, { lang: 'fr' });
    const first = await waitForStream(page);
    await page.locator(`${ROOT} button`).first().waitFor();
    const steps = [];
    const rings = [];
    const kinds = [first.kind];
    // The first activity may be a two-sentence reading, which is over in three presses: carry
    // on, still by keyboard alone, until there have been enough controls to judge by.
    for (let i = 0; i < 260; i++) {
      const state = await streamState(page);
      if (!state.kind && state.keepGoing) {
        if (steps.length >= 10) break;
        await keepGoingByKeyboard(page);
        kinds.push((await waitForStream(page)).kind);
        await page.locator(`${ROOT} button`).first().waitFor();
        continue;
      }
      // An unanswered question: Tab to an option. Otherwise: Tab to the way forward.
      const open = await page.evaluate((rootSelector) => {
        const options = Array.from(document.querySelectorAll(`${rootSelector} [role="group"] button[aria-pressed]`)).filter((node) => node.offsetParent !== null);
        return options.length >= 2 && !options.some((node) => node.getAttribute('aria-pressed') === 'true' || node.hasAttribute('data-result'));
      }, ROOT);
      const target = open ? await tabTo(page, /./, { max: 60 }).then(async (any) => (any && any.pressed !== null ? any : tabToOption(page))) : await tabTo(page, FORWARD);
      assert.ok(target, `step ${i + 1}: a control can be reached with Tab (on screen: ${state.buttons.join(' | ')})`);
      rings.push(target.keyboardFocus && target.ring);
      if (steps.length === 3) await shot(page, 'i-01-keyboard-focus', { fullPage: false });
      await page.keyboard.press('Enter');
      steps.push(target.name.slice(0, 24));
      await sleep(150);
    }
    console.log(`  ${kinds.join(' + ')} done in ${steps.length} keyboard steps: ${steps.slice(0, 14).join(' → ')} …`);
    const after = await streamState(page);
    assert.ok(after.keepGoing, 'the activities were finished without a pointer');
    assert.ok(steps.length >= 10);
    assert.ok(rings.every(Boolean), `focus was visible on every control (${rings.filter(Boolean).length}/${rings.length})`);
    assert.equal(countBy(await readEvents(page))['activity.completed'], kinds.length, 'one completion for each activity done');

    // "Keep going" is reachable the same way.
    await keepGoingByKeyboard(page);
    assert.ok((await waitForStream(page)).kind, 'and opens the next activity');
    expectClean(problems);
  } finally {
    await context.close();
  }
});

async function tabToOption(page) {
  for (let i = 0; i < 80; i++) {
    const now = await focused(page);
    if (now && now.inActivity && now.pressed !== null && !now.disabled) return now;
    await page.keyboard.press('Tab');
  }
  return null;
}

async function setAccessibility(page, change) {
  await page.goto('/settings');
  const section = page.getByRole('region', { name: 'Accessibility' });
  await section.waitFor();
  await change(section);
  await sleep(200);
}

test('I · text at 150 % on a phone: nothing runs off the side, and the work can be done', async () => {
  const { page, problems, context } = await openApp({ viewport: PHONE });
  try {
    await onboard(page, { lang: 'hi' });
    await waitForStream(page);
    await setAccessibility(page, (section) => section.getByRole('radio', { name: '150 percent' }).click());
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), '24px', 'all text scales with the setting');
    await shot(page, 'i-02-settings-150');

    const overflow = () => page.evaluate(() => ({ page: document.documentElement.scrollWidth - document.documentElement.clientWidth, clipped: Array.from(document.querySelectorAll('main button, main a')).filter((node) => node.offsetParent !== null && (node.getBoundingClientRect().right > window.innerWidth + 1 || node.getBoundingClientRect().left < -1)).map((node) => (node.textContent ?? '').trim().slice(0, 30)) }));
    assert.deepEqual(await overflow(), { page: 0, clipped: [] }, 'Settings fits the screen');

    await page.goto('/learn');
    await waitForStream(page);
    await sleep(500);
    await shot(page, 'i-03-learn-150', { fullPage: false });
    assert.deepEqual(await overflow(), { page: 0, clipped: [] }, 'the activity fits the screen');

    const learner = createLearner();
    let checked = 0;
    await finishActivity(page, learner, {
      onStep: async () => {
        if (checked++ % 6 !== 0) return;
        const now = await overflow();
        assert.equal(now.page, 0, 'no sideways scrolling at any step');
        assert.deepEqual(now.clipped, [], 'no control is cut off');
      },
    });
    await shot(page, 'i-04-between-150', { fullPage: false });
    await keepGoing(page);
    await page.goto('/progress');
    await page.getByRole('heading', { level: 1, name: 'Progress' }).waitFor();
    await sleep(400);
    assert.deepEqual(await overflow(), { page: 0, clipped: [] }, 'Progress fits the screen');
    await shot(page, 'i-05-progress-150');
    expectClean(problems);
  } finally {
    await context.close();
  }
});

test('I · "Read instead of listening": nothing has to be heard', async () => {
  const { page, problems, context } = await openApp({ viewport: PHONE });
  try {
    await onboard(page, { lang: 'fr' });
    await waitForStream(page);
    // Without the preference, this device would be asked to listen (the second activity is a sound drill).
    await setAccessibility(page, async (section) => {
      await section.getByRole('switch', { name: 'Read instead of listening' }).click();
      await section.getByRole('switch', { name: 'Type instead of speaking' }).click();
    });
    assert.equal(await page.getByRole('switch', { name: 'Read instead of listening' }).getAttribute('aria-checked'), 'true');

    await page.goto('/learn');
    const learner = createLearner();
    const kinds = [];
    const audioControls = [];
    const micControls = [];
    for (let i = 0; i < 5; i++) {
      const state = await waitForStream(page);
      if (!state.kind && state.keepGoing) {
        await keepGoing(page);
        continue;
      }
      kinds.push(state.kind);
      await finishActivity(page, learner, {
        onStep: async () => {
          const names = (await streamState(page)).buttons;
          audioControls.push(...names.filter((name) => /^(Play|Hear|Listen)\b/.test(name)));
          micControls.push(...names.filter((name) => /Start speaking|Tap to speak|Use the microphone|Speak instead/.test(name)));
        },
      });
      if (i === 0) await shot(page, 'i-06-read-instead', { fullPage: false });
      await keepGoing(page);
    }
    console.log(`  with audio off: ${kinds.join(', ')}`);
    assert.ok(!kinds.includes('Sounds'), 'no by-ear drill is planned');
    assert.deepEqual([...new Set(audioControls)], [], 'no control asks to be listened to');
    assert.deepEqual([...new Set(micControls)], [], 'and none asks for the microphone');
    assert.equal(await page.evaluate(() => (window.__spoken ?? []).length), 0, 'nothing was spoken aloud');

    // Turning it back on brings listening back.
    await setAccessibility(page, (section) => section.getByRole('switch', { name: 'Read instead of listening' }).click());
    await page.goto('/learn');
    let heard = false;
    for (let i = 0; i < 4 && !heard; i++) {
      const state = await waitForStream(page);
      if (state.kind) {
        heard ||= state.buttons.some((name) => /^(Play|Hear|Listen)\b/.test(name)) || state.kind === 'Sounds';
        await finishActivity(page, learner, {
          onStep: async () => {
            heard ||= (await streamState(page)).buttons.some((name) => /^(Play|Hear|Listen)\b/.test(name));
          },
        });
      }
      await keepGoing(page);
    }
    assert.ok(heard, 'with the preference off again, audio is offered');
    expectClean(problems);
  } finally {
    await context.close();
  }
});
