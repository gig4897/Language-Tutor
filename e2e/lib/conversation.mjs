/**
 * Driving a live task conversation the way a learner would: read the briefing, start, type
 * turns, ask for a hint, read the debrief. Everything is observed from the page.
 */
import { sleep, until } from './harness.mjs';

const ROOT = '[data-stream-focus]';

export async function readBriefing(page) {
  const root = page.locator(ROOT);
  const text = await root.innerText();
  const image = root.locator('figure').first();
  const hasImage = (await image.count()) > 0;
  return {
    text,
    image: hasImage ? { alt: await image.locator('img').first().getAttribute('alt').catch(() => null), caption: await image.innerText() } : null,
    goal: text.match(/YOUR GOAL[\s\S]*?\n\n([^\n]+)/i)?.[1] ?? null,
  };
}

/** Open the "Useful phrases" in the briefing and read them (this counts as help, as it should). */
export async function usefulPhrases(page) {
  const toggle = page.locator(ROOT).getByRole('button', { name: /Useful phrases/ });
  if ((await toggle.count()) === 0) return [];
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  return page.locator(`${ROOT} ul li .tl`).allInnerTexts();
}

export async function startConversation(page) {
  await page.locator(ROOT).getByRole('button', { name: 'Start', exact: true }).click();
  await page.getByRole('list', { name: 'Conversation' }).waitFor();
}

export const transcript = (page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll('[aria-label="Conversation"] > li[data-who]')).map((node) => {
      const copy = node.cloneNode(true);
      copy.querySelectorAll('.sr-only, button[aria-label], [role="status"], [data-testid="recast"]').forEach((hidden) => hidden.remove());
      const line = copy.querySelector('.tl');
      return { who: node.getAttribute('data-who'), status: node.getAttribute('data-status'), text: (line?.textContent ?? copy.textContent ?? '').trim().replace(/\s+/g, ' '), recast: node.querySelector('[data-testid="recast"]')?.textContent ?? null };
    }),
  );

export const goalProgress = (page) =>
  page.evaluate(() => {
    const region = document.querySelector('[aria-label="Your goal"]');
    const text = region?.textContent ?? '';
    const match = text.match(/(\d+) of (\d+)/);
    return match ? { done: Number(match[1]), of: Number(match[2]) } : null;
  });

/**
 * Send one typed turn and wait for the reply to be in the transcript. Returns how the reply
 * arrived: when its first text showed, how many times the text on screen grew before it was
 * whole (more than once means it really streamed), and when the turn was settled.
 */
export async function say(page, text, { timeout = 90_000 } = {}) {
  const before = (await transcript(page)).filter((line) => line.who === 'tutor').length;
  const field = page.locator(`${ROOT} input[type="text"], ${ROOT} input:not([type]), ${ROOT} textarea`).first();
  await field.fill(text);
  const started = Date.now();
  await field.press('Enter');
  const growth = [];
  let last = '';
  let composerOpenAt = null;
  const result = await until(
    async () => {
      const snapshot = await page.evaluate(() => {
        const arriving = document.querySelector('[data-testid="reply-arriving"] .tl');
        const send = document.querySelector('[data-stream-focus] form button[type="submit"]');
        return {
          streamed: arriving?.textContent ?? '',
          tutorLines: document.querySelectorAll('[aria-label="Conversation"] > li[data-who="tutor"]').length,
          failed: Boolean(document.querySelector('[data-status="failed"]')),
          ended: Boolean(document.querySelector('[aria-label="How it went"]')) || /could not be looked over/.test(document.body.innerText),
          sendLabel: send?.getAttribute('aria-label') ?? null,
        };
      });
      if (snapshot.streamed && snapshot.streamed !== last) {
        last = snapshot.streamed;
        growth.push({ at: Date.now() - started, chars: last.length });
      }
      // The learner's turn is open again when the send button stops saying "Wait for the reply".
      if (composerOpenAt === null && growth.length > 0 && snapshot.sendLabel === 'Send') composerOpenAt = Date.now() - started;
      if (snapshot.failed) return { failed: true };
      if (snapshot.tutorLines > before || snapshot.ended) return { failed: false, ended: snapshot.ended };
      return null;
    },
    `a reply to “${text}”`,
    { timeout, every: 40 },
  );
  // The conversation is over (goal reached, or the turns used up) when there is nowhere left to type.
  await sleep(300);
  const open = await page.locator(`${ROOT} form input, ${ROOT} form textarea`).count();
  if (!result.failed && open === 0) result.ended = true;
  const lines = await transcript(page);
  return {
    ...result,
    reply: lines.filter((line) => line.who === 'tutor').at(-1)?.text ?? '',
    firstTextMs: growth[0]?.at ?? null,
    growth,
    turnOpenMs: composerOpenAt,
    settledMs: Date.now() - started,
    progress: await goalProgress(page),
  };
}

/** Ask for a hint: the nudge first, then the whole phrase. Returns both. */
export async function askForHint(page) {
  await page.locator(ROOT).getByRole('button', { name: 'Hint', exact: true }).click();
  const hint = page.getByTestId('hint');
  await hint.waitFor();
  const lead = await hint.locator('[role="status"]').innerText();
  const starter = await hint.getByTestId('hint-text').innerText().catch(() => '');
  let whole = '';
  const more = hint.getByRole('button', { name: 'Whole phrase' });
  if ((await more.count()) > 0) {
    await more.click();
    whole = await hint.getByTestId('hint-text').innerText();
  }
  return { lead, starter, whole };
}

export async function endConversation(page) {
  const end = page.locator(ROOT).getByRole('button', { name: 'End conversation' });
  if ((await end.count()) > 0) await end.click();
}

/** Wait for the debrief and read it. */
export async function readDebrief(page, { timeout = 120_000 } = {}) {
  const section = page.locator('[aria-label="How it went"]');
  await section.waitFor({ timeout });
  await sleep(200);
  return {
    text: await section.innerText(),
    wentWell: await section.getByTestId('went-well').innerText().catch(() => ''),
    next: await section.getByTestId('corrections-next').innerText().catch(() => ''),
    goalMet: /You got it done/.test(await section.innerText()),
  };
}

const GAP_MARK = /[\uFF3F_]{2,}/;

/**
 * The feedback activity that follows a task: for each of the learner's own errors, try the
 * repair first (applying `fixes`, the learner's second thoughts, to what they said); if the
 * correct form is then shown, read it and do the retry it asks for. Returns what happened.
 */
export async function workThroughFeedback(page, fixes = [], { max = 3 } = {}) {
  const seen = [];
  const root = page.locator(ROOT);
  // The activity's code is loaded on first use: give the first item a moment to appear.
  await root.getByTestId('feedback-item').first().waitFor({ timeout: 20_000 });
  for (let step = 0; step < 40; step++) {
    const item = root.getByTestId('feedback-item');
    if ((await item.count()) === 0) break;
    const stage = await item.getAttribute('data-stage');
    const said = (await item.locator('.tl').first().innerText()).trim();
    let entry = seen.find((candidate) => candidate.said === said);
    if (!entry) {
      if (seen.length >= max + 1) throw new Error('More feedback items than the three the method allows');
      entry = { said, move: await item.getAttribute('data-move'), clue: null, modelAnswer: null, firstTry: null, verdicts: [] };
      seen.push(entry);
    }
    if (stage === 'try') {
      entry.clue = await item.getByTestId('clue').innerText();
      const repaired = fixes.reduce((text, [wrong, right]) => text.replace(wrong, right), said);
      entry.firstTry = repaired;
      const field = item.getByRole('textbox').first();
      await field.fill(repaired);
      await field.press('Enter');
    } else if (stage === 'shown') {
      entry.modelAnswer = (await item.getByTestId('model-answer').locator('.tl').first().innerText()).trim().replace(/\s+/g, ' ');
      await item.getByRole('button', { name: 'Now you try' }).click();
    } else if (stage === 'retry') {
      const gapField = item.getByRole('textbox', { name: 'The missing part' });
      if ((await gapField.count()) > 0) {
        const gapped = (await item.locator('.tl').nth(1).innerText()).trim().replace(/\s+/g, ' ');
        const [before = '', after = ''] = gapped.split(GAP_MARK);
        const whole = entry.modelAnswer ?? '';
        const missing = whole.startsWith(before.trim()) ? whole.slice(before.trim().length, whole.length - after.trim().length).trim() : whole;
        await gapField.fill(missing || whole);
        await gapField.press('Enter');
      } else {
        const field = item.getByRole('textbox').first();
        await field.fill(entry.modelAnswer ?? said);
        await field.press('Enter');
      }
    } else if (stage === 'done') {
      const verdict = await item.getByTestId('verdict').innerText().catch(() => '');
      entry.verdicts.push(verdict.replace(/\s+/g, ' ').trim());
      await item.getByRole('button', { name: /^(Next|Continue)$/ }).click();
    }
    await sleep(250);
  }
  return seen;
}
