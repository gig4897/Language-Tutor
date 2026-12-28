/**
 * A simulated learner for the stream: looks at what is on screen and does the next sensible
 * thing, the way a person would — reads a new word and remembers it, fills a gap with a word it
 * has met, picks an option, checks itself honestly, presses Continue.
 *
 * It knows nothing about the app's internals: everything it uses is what a learner can see
 * (visible text, button names, form fields), so a control that is unreachable for a person is
 * unreachable for it too, and the spec fails with "the stream stalled".
 */
import { sleep } from './harness.mjs';
import { streamState } from './flows.mjs';

const ROOT = '[data-stream-focus]';

/** Buttons the learner presses when there is nothing to fill in or choose, most specific first. */
const PRESS = [
  /^Check$/,
  /^Done$/,
  /^Show the answer$/,
  /^Show how it is read$/,
  /^Hear it and compare$/,
  /^Compare it myself$/,
  /^I had it$/,
  /^Matched$/,
  /^Matches$/,
  /^Start listening$/,
  /^Start reading$/,
  /^I have read it$/,
  /^I have finished$/,
  /^Start — \d+ seconds$/,
  /^Again — \d+ seconds$/,
  /^I said it/,
  /^Try them$/,
  /^Start$/,
  /^Begin$/,
  /^Next/,
  /^Continue$/,
  /^Carry on/,
];

/** Never pressed as "the way forward": ways out, help, audio and display controls. */
const AVOID = [
  /^(Not now|Stop here|Stop|Type instead|Type it|Say it|Speak instead|Use the microphone|Try it again|Not yet|Too easy)$/,
  /hint|Show me the answer/i,
  /^(Play|Hear|Listen|Pause|Replay|Slower|Faster)\b/i,
  /^(Show|Hide) (meaning|translation|the translation)/i,
  /Peek at the text|Put the text away/,
  /^Use the browser|^Read instead$/,
];

export function createLearner({ seed = 7, accuracy = 0.8 } = {}) {
  let state = seed;
  const random = () => {
    // mulberry32: a small, repeatable generator so runs can be compared
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { words: new Map(), sentences: new Set(), random, accuracy, log: [] };
}

/** What is on screen inside the activity, as a learner sees it. */
async function look(page) {
  return page.evaluate((rootSelector) => {
    const root = document.querySelector(rootSelector);
    if (!root) return null;
    const visible = (node) => node instanceof HTMLElement && node.offsetParent !== null && getComputedStyle(node).visibility !== 'hidden';
    const name = (node) => (node.getAttribute('aria-label') || node.textContent || '').trim().replace(/\s+/g, ' ');
    const buttons = Array.from(root.querySelectorAll('button')).filter(visible);
    const fields = Array.from(root.querySelectorAll('input:not([type="file"]):not([type="hidden"]), textarea')).filter(visible);
    // Target-language text as it reads on screen (labels meant for screen readers left out).
    const read = (node) => {
      const copy = node.cloneNode(true);
      copy.querySelectorAll('.sr-only, [aria-hidden="true"]').forEach((hidden) => hidden.remove());
      return (copy.textContent || '').trim().replace(/\s+/g, ' ');
    };
    const target = Array.from(root.querySelectorAll('.tl'))
      .filter(visible)
      .map(read)
      .filter(Boolean);
    const english = Array.from(root.querySelectorAll('[lang="en"]'))
      .filter(visible)
      .map(read)
      .filter(Boolean);
    return {
      text: root.innerText,
      english,
      isNew: Array.from(root.querySelectorAll('.eyebrow')).some((node) => /\bnew\b/i.test(node.textContent || '')),
      target,
      buttons: buttons.map((node, index) => ({
        index,
        name: name(node),
        disabled: node.disabled || node.getAttribute('aria-disabled') === 'true',
        pressed: node.getAttribute('aria-pressed'),
        choice: node.hasAttribute('aria-pressed') && node.closest('[role="group"]') !== null && !node.closest('[role="group"]')?.getAttribute('aria-label')?.match(/Hints|Starters|Interests/),
        result: node.getAttribute('data-result'),
      })),
      fields: fields.map((node, index) => ({ index, label: node.getAttribute('aria-label') || node.labels?.[0]?.textContent?.trim() || node.getAttribute('placeholder') || '', value: node.value, tag: node.tagName.toLowerCase() })),
    };
  }, ROOT);
}

const buttonAt = (page, index) => page.locator(`${ROOT} button:visible`).nth(index);

const fold = (text) => text.toLocaleLowerCase().normalize('NFC');
const englishWords = (text) => new Set(fold(text).split(/[^\p{L}\p{N}']+/u).filter(Boolean));

/**
 * What a learner who met the words a moment ago would answer:
 *  - the same sentence again → the word that was in the gap;
 *  - "How do you say “X”?" → the word met with that meaning;
 *  - another sentence, with its English beside it → the met word whose meaning is in the
 *    English and which is not already in the sentence.
 */
function recall(learner, seen) {
  const template = seen.target.find((text) => text.includes('_____'));
  if (template) {
    const [before = '', after = ''] = template.split(/_{3,}/);
    for (const sentence of learner.sentences) {
      if (sentence.startsWith(before) && sentence.endsWith(after) && sentence.length > before.length + after.length) return sentence.slice(before.length, sentence.length - after.length).trim();
    }
  }
  const cue = seen.text.match(/How do you say\s*“([^”]+)”/)?.[1];
  if (cue) {
    for (const [word, meaning] of learner.words) if (meaning && fold(meaning).split(/\s*[,;]\s*/).includes(fold(cue))) return word;
  }
  if (template) {
    const inSentence = englishWords(template.replace(/_{3,}/, ' '));
    const meant = englishWords(seen.english.join(' '));
    for (const [word, meaning] of [...learner.words].reverse()) {
      if (!meaning || inSentence.has(fold(word))) continue;
      const glosses = fold(meaning).split(/\s*[,;]\s*/);
      if (glosses.some((gloss) => gloss.split(/\s+/).every((part) => meant.has(part.replace(/^to$/, 'to'))))) return word;
    }
  }
  return null;
}

/**
 * Do one thing. Returns a short description of it, or null when there is nothing the learner
 * can do right now (the caller decides whether that is "wait" or "stalled").
 */
export async function act(page, learner) {
  const seen = await look(page);
  if (!seen) return null;

  // Take in what is shown: a new word with its sentence, or any full sentence on screen.
  for (const text of seen.target) if (!text.includes('_____') && /\s/.test(text)) learner.sentences.add(text);
  if (seen.isNew && seen.target[0]) learner.words.set(seen.target[0], seen.english[0] ?? '');

  // 1. Something to type.
  const field = seen.fields.find((candidate) => candidate.value === '');
  if (field) {
    const locator = page.locator(`${ROOT} input:not([type="file"]):not([type="hidden"]):visible, ${ROOT} textarea:visible`).nth(field.index);
    const known = recall(learner, seen);
    if (known && learner.random() < learner.accuracy) {
      await locator.fill(known);
      await locator.press('Enter');
      return `typed “${known}” (remembered)`;
    }
    // Not remembered: ask for hints, down to the answer — as a learner who is stuck would.
    const hint = seen.buttons.find((button) => /^(A hint|Another hint|Show me the answer)$/.test(button.name) && !button.disabled);
    if (hint) {
      await buttonAt(page, hint.index).click();
      return `asked: ${hint.name}`;
    }
    const filler = field.tag === 'textarea' ? [...learner.sentences].slice(-2).join(' ') || '…' : [...learner.words.keys()].at(-1) || '…';
    await locator.fill(filler);
    await locator.press(field.tag === 'textarea' ? 'Tab' : 'Enter');
    return `typed “${filler.slice(0, 30)}” (a guess)`;
  }

  // 2. Something to choose (and not yet chosen).
  const choices = seen.buttons.filter((button) => button.choice && !button.disabled);
  if (choices.length >= 2 && !seen.buttons.some((button) => button.choice && (button.pressed === 'true' || button.result))) {
    const pick = choices[Math.floor(learner.random() * choices.length)];
    await buttonAt(page, pick.index).click();
    return `chose “${pick.name.slice(0, 30)}”`;
  }

  // 3. A button that moves things on.
  for (const pattern of PRESS) {
    const button = seen.buttons.find((candidate) => pattern.test(candidate.name) && !candidate.disabled);
    if (button) {
      // An honest self-check: sometimes "not yet".
      if (/^(I had it|Matched|Matches)$/.test(button.name) && learner.random() > learner.accuracy) {
        const no = seen.buttons.find((candidate) => /^Not yet$/.test(candidate.name));
        if (no) {
          await buttonAt(page, no.index).click();
          return 'said: Not yet';
        }
      }
      await buttonAt(page, button.index).click();
      return `pressed: ${button.name}`;
    }
  }
  // 4. Anything else that looks like the way forward: the last button that is not a way out,
  //    a hint, or an audio control. (Logged as such, so new button names get noticed.)
  const forward = seen.buttons.filter((button) => !button.disabled && !button.choice && !AVOID.some((pattern) => pattern.test(button.name)));
  const last = forward.at(-1);
  if (last) {
    await buttonAt(page, last.index).click();
    return `pressed (unlisted): ${last.name}`;
  }
  // 5. Only the microphone is on offer: this learner types (typing always has to be possible).
  const type = seen.buttons.find((button) => /^(Type instead|Type it)$/.test(button.name) && !button.disabled && button.pressed !== 'true');
  if (type) {
    await buttonAt(page, type.index).click();
    return `chose to type: ${type.name}`;
  }
  return null;
}

/**
 * Work through the activity in front of the learner until the stream reaches its next natural
 * stopping point. Throws if nothing can be done for `stallMs` — that is a stalled stream.
 */
export async function finishActivity(page, learner, { stallMs = 20_000, maxSteps = 200, onStep } = {}) {
  const started = await streamState(page);
  const steps = [];
  let idleSince = null;
  for (let i = 0; i < maxSteps; i++) {
    const state = await streamState(page);
    if (!state.kind && (state.keepGoing || state.blocked)) return { kind: started.kind, reason: started.reason, steps };
    const did = await act(page, learner);
    if (did) {
      idleSince = null;
      steps.push(did);
      onStep?.(did, state);
      await sleep(120);
      continue;
    }
    idleSince ??= Date.now();
    if (Date.now() - idleSince > stallMs) {
      const text = (await look(page))?.text ?? '';
      throw new Error(`The stream stalled in “${started.kind}” after ${steps.length} steps (last: ${steps.at(-1) ?? 'none'}).\nOn screen:\n${text.slice(0, 800)}\nButtons: ${state.buttons.join(' | ')}`);
    }
    await sleep(250);
  }
  throw new Error(`“${started.kind}” did not end within ${maxSteps} steps: ${steps.slice(-8).join(' → ')}`);
}

/** "Keep going" at a natural stopping point; resolves when the next activity is on screen. */
export async function keepGoing(page, { timeout = 60_000 } = {}) {
  const button = page.getByRole('button', { name: /^(Keep going|Carry on|Start)\b/ }).first();
  await button.click();
  const deadline = Date.now() + timeout;
  for (;;) {
    const state = await streamState(page);
    if (state.kind) return state;
    if (state.blocked) throw new Error('The stream is blocked: nothing could be prepared.');
    if (Date.now() > deadline) throw new Error('No activity appeared after “Keep going”.');
    await sleep(200);
  }
}
