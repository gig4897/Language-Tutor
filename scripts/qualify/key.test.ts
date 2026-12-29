// @vitest-environment node
/**
 * The scorers against the REAL answer key — the live content files and, when it is there, the
 * frozen snapshot the published results sat. One invariant, for all seven languages: whatever
 * the key itself says is right must earn full marks. (Reads files from disk; no network.)
 *
 * Also: the page states which content the results are measured against, and what a change of
 * scoring did.
 */
import { describe, expect, it } from 'vitest';
import { LANG_CODES } from '../../src/contracts/languages';
import { createLanguageTools } from '../../src/lang';
import { EXAM_VERSION, THRESHOLDS, UNDER_REVIEW, isScorableError, loadBank, vettedPairs } from '../../src/qualify';
import { checkTurn } from '../../src/qualify/sections/conduct';
import { countWords, englishLeak, purityOf } from '../../src/qualify/text';
import type { BandSummary } from '../../src/qualify';
import { scoreFix, scoreKeep } from '../../src/qualify/sections/correction';
import { scoreCloze } from '../../src/qualify/sections/grammar';
import { createDiskContentRepo, describeContent, hasSnapshot } from './lib';
import type { SnapshotInfo } from './lib';
import { renderReadme } from './report';
import type { LangResult, ModelResultFile, PreviousLadder, RescoreRecord } from './report';

const sources: Array<[string, boolean]> = [['live content', false]];
if (hasSnapshot()) sources.push(['frozen snapshot', true]);

describe.each(sources)("the answer key's own answers earn full marks (%s)", (_label, useSnapshot) => {
  const content = createDiskContentRepo(useSnapshot);
  const tools = createLanguageTools(content);

  it.each(LANG_CODES)('%s', async (lang) => {
    const bank = await loadBank(lang, content, tools);
    expect(bank.drills.length).toBeGreaterThan(100);
    expect(bank.errors.length).toBeGreaterThan(20);
    expect(bank.clean.length).toBeGreaterThan(100);

    // Every error pair: the pack's correction is the right answer to its own question.
    const fixes = bank.errors.filter((pair) => scoreFix(lang, tools, pair, pair.right) !== 1).map((pair) => `${pair.wrong} → ${pair.right}`);
    expect(fixes, 'pairs whose own correction is not given full marks').toEqual([]);
    // …and the wrong sentence returned unchanged earns nothing.
    const missed = bank.errors.filter((pair) => scoreFix(lang, tools, pair, pair.wrong) !== 0).map((pair) => pair.wrong);
    expect(missed, 'pairs whose wrong sentence, returned unchanged, earns marks').toEqual([]);

    // Every drill: the answer alone, and the sentence with the answer in the gap.
    const drills = bank.drills
      .filter((drill) => scoreCloze(lang, tools, drill, drill.answer) !== 1 || scoreCloze(lang, tools, drill, drill.text.replace('____', drill.answer)) !== 1)
      .map((drill) => `${drill.text} [${drill.answer}]`);
    expect(drills, 'drills whose own answer is not given full marks').toEqual([]);
    // …and the drill echoed back with the gap still open earns nothing.
    const echoed = bank.drills.filter((drill) => scoreCloze(lang, tools, drill, drill.text) !== 0).map((drill) => drill.text);
    expect(echoed, 'drills that give marks for an unfilled gap').toEqual([]);

    // Every correct sentence, returned as it is.
    const kept = bank.clean.filter((sentence) => scoreKeep(lang, tools, sentence.text, sentence.text) !== 1).map((sentence) => sentence.text);
    expect(kept, 'correct sentences that are not recognised when returned unchanged').toEqual([]);

    // No correct sentence of the pack is taken for English, for another language, or for the wrong
    // script: every correct sentence, every drill with its answer in it, every correction, every
    // useful phrase of every task — and the dictionary's example sentences.
    const aside = (text: string) => text.replace(/[(（][^)）]*[)）]/gu, ' ').trim(); // an English hint in brackets is not the sentence
    const authored = [
      ...bank.clean.map((sentence) => sentence.text),
      ...bank.drills.map((drill) => drill.text.replace('____', drill.answer)),
      ...bank.errors.map((pair) => pair.right),
      ...bank.tasks.flatMap((task) => [...task.usefulChunks, ...(task.variations ?? []).flatMap((v) => v.usefulChunks ?? [])].map((chunk) => chunk.text)),
    ].map(aside);
    expect(authored.length).toBeGreaterThan(700);
    // (A sentence that quotes English on purpose — "¿Cómo se dice 'thank you' en español?" — does contain English.)
    const quoted = (text: string) => (text.match(/['‘"“«][^'’"”»]+['’"”»]/gu) ?? []).join(' ').toLocaleLowerCase();
    expect(authored.filter((text) => englishLeak(lang, text, bank.latinWords).some((word) => !quoted(text).includes(word))), 'authored sentences taken for English').toEqual([]);
    expect(authored.filter((text) => countWords(lang, text) >= 3 && !quoted(text) && !checkTurn(lang, text, 1000, { allowedLatin: bank.latinWords }).inLanguage), 'authored sentences judged not to be in the language').toEqual([]);
    expect(authored.filter((text) => purityOf(lang, text, bank.latinWords).some((t) => !t.clean)), 'authored sentences judged to mix scripts').toEqual([]);
    const examples = bank.lexicon.flatMap((entry) => (entry.examples ?? []).map((example) => aside(example.text)));
    expect(examples.length).toBeGreaterThan(3000);
    const flagged = examples.map((text) => ({ text, leak: englishLeak(lang, text, bank.latinWords) })).filter((x) => x.leak.length > 0);
    // What is found there is English that really stands in the sentence as a word of its own
    // ('thank you', "fish and chips", a song title) — never a piece of an accented word …
    for (const { text, leak } of flagged) for (const word of leak) expect(text.toLocaleLowerCase().split(/[^\p{L}\p{M}'’]+/u), `${word} in: ${text}`).toContain(word.toLocaleLowerCase());
    // … and it is rare: under one sentence in five hundred.
    expect(flagged.length, flagged.slice(0, 5).map((x) => x.text).join(' | ')).toBeLessThan(examples.length / 500);

    // The mistakes that may be planted in a learner script: as a learner would write them (no
    // romanisation after a dash, no Latin letters in another script), really different from their
    // correction, and none of the pairs held back for review.
    const plantable = vettedPairs(lang, bank.grammar, tools);
    expect(plantable.length).toBeGreaterThan(100);
    for (const pair of plantable) {
      if (!['es', 'fr', 'pt'].includes(lang)) expect(`${pair.wrong} ${pair.right}`, pair.wrong).not.toMatch(/\p{Script=Latin}/u);
      expect(tools.normalize(lang, pair.wrong), pair.wrong).not.toBe(tools.normalize(lang, pair.right));
    }
    const held = new Set((UNDER_REVIEW[lang] ?? []).filter((entry) => entry.kind === 'pair').map((entry) => entry.text));
    expect(plantable.filter((pair) => held.has(pair.wrong))).toEqual([]);
    expect(bank.errors.filter((pair) => held.has(pair.wrong))).toEqual([]);
    if (lang === 'ar') {
      // The Arabic pack writes pairs as "Arabic — romanisation"; some differ only in the romanisation or in vowel signs.
      expect(plantable.some((pair) => pair.wrong === 'عايز أن أروح' && pair.right === 'عايز أروح')).toBe(true);
      expect(plantable.some((pair) => pair.wrong.includes('محطة المترو'))).toBe(false);
      expect(bank.errors.some((pair) => pair.wrong.includes('محطة المترو'))).toBe(false);
    }

    // No "error" that the reviewers marked as merely unnatural is an exam item.
    for (const point of bank.grammar) {
      for (const pair of point.commonErrors ?? []) {
        if (!isScorableError(pair)) expect(bank.errors.some((e) => e.pointId === point.id && pair.wrong.startsWith(e.wrong))).toBe(false);
      }
    }
    // Outside Arabic, no sentence of a recognition-only variety is one the model must leave alone.
    if (lang !== 'ar') {
      const varieties = new Set(bank.grammar.flatMap((point) => (point.examples ?? []).filter((example) => example.variety).map((example) => example.text.trim())));
      expect(bank.clean.filter((sentence) => varieties.has(sentence.text))).toEqual([]);
    }
  });
});

describe('the published page', () => {
  const sizes = (points: number, fingerprint: string) => ({ fingerprint, points, levels: { A1: points - 30, B1: 20, B2: 10 }, drills: 400, errorPairs: 200, examples: 10, tasks: 76, tasksIntermediate: 48 });
  const snapshot: SnapshotInfo = { frozenAt: '2026-12-28T15:36:38.954Z', commit: 'fbdc877', languages: { fr: sizes(80, 'aaa'), es: sizes(75, 'bbb') } };
  const live: SnapshotInfo = { frozenAt: null, commit: 'ffffff0', languages: { fr: sizes(82, 'ccc'), es: sizes(75, 'bbb') } };
  const band = (score: number): BandSummary => ({ score, n: 40, parts: { grammar: { score, n: 16 }, fix: { score, n: 10 }, keep: { score, n: 6 } } });
  /** A result whose quality sections all score `total`, with the given sub-scores. */
  const result = (total: number, basic?: number, intermediate?: number, extra: Partial<LangResult> = {}): LangResult => ({
    size: 'full', date: '2026-12-28T16:00:00.000Z', examVersion: EXAM_VERSION, promptsVersion: 'p1', seed: 's', contentFingerprint: 'aaa', contentCommit: 'fbdc877',
    sections: Object.fromEntries(['structure', 'grammar', 'correction', 'vocabulary', 'constraint', 'conduct', 'debrief'].map((id) => [id, { score: total, n: 8, metrics: {} }])),
    ...(basic !== undefined && intermediate !== undefined ? { bands: { basic: band(basic), intermediate: band(intermediate) } } : {}),
    speed: null, durationMs: 1000, usage: { requests: 1, promptTokens: 1, completionTokens: 1, reasoningTokens: 0 }, items: [], samples: [], ...extra,
  });
  const model = (id: string, languages: ModelResultFile['languages'], endpoint = 'openrouter'): ModelResultFile => ({
    slug: `${endpoint}-${id.replace(/[^a-z0-9.]+/g, '-')}`, model: id, endpoint, label: id, languages, updatedAt: '2026-12-28T16:00:00.000Z',
  });
  const files = [
    model('google/gemma-3-27b-it', { fr: result(0.93, 0.95, 0.91), es: result(0.92, 0.99, 0.84) }),
    model('google/gemma-3-12b-it', { fr: result(0.87, 0.9, 0.84), es: result(0.8, 0.85, 0.7) }),
    model('anthropic/claude-haiku-5.5', { fr: result(0.96, 0.97, 0.95), es: result(0.97, 0.98, 0.96) }),
  ];
  const previous: PreviousLadder = {
    examVersion: '2026-12-28.1',
    thresholds: { ...THRESHOLDS, good: { ...THRESHOLDS.good, overall: 0.86 }, marginal: { ...THRESHOLDS.marginal, overall: 0.74 } },
    files: [
      model('google/gemma-3-27b-it', { fr: result(0.9), es: result(0.9) }),
      model('google/gemma-3-12b-it', { fr: result(0.9), es: result(0.9) }),
      model('gemma3:4b', { es: { ...result(0.91), size: 'quick' }, fr: result(0.5) }, 'local'),
    ],
  };
  const page = renderReadme(files, {}, '## Analysis', { snapshot, live, previous });

  it('says which snapshot the results are against and that later changes have not been sat', () => {
    expect(page).toContain('## What these results are measured against');
    expect(page).toContain('content snapshot of 2026-12-28');
    expect(page).toContain('`fbdc877`');
    expect(page).toContain('155 grammar points (60 of them B1–B2)');
    expect(page).toMatch(/The content has changed since the snapshot\*\* \(in: fr\)/); // es is byte-identical, so it is not listed
    expect(page).toMatch(/has not been sat by any model/);
    expect(page).toContain(`Exam version **${EXAM_VERSION}**`);
    expect(page).toMatch(/51 items of the key .* held back for human review/);
  });

  it('applies the cut-offs — fit 90, usable 85 — and marks a fit model that is weak on intermediate material as fit for beginners only', () => {
    expect(page).toMatch(/🟢 \*\*fit\*\* — overall 90 or more, and 85 or more on intermediate/);
    expect(page).toMatch(/🟡 \*\*usable\*\* — 85 to 89/);
    // Gemma 3 27B: fit in French; fit for beginners only in Spanish (92 overall, 84 on intermediate).
    // (The fit cell is also provisional — ☆ — since nothing has sat the conversation test.)
    expect(page).toMatch(/\*\*Gemma 3 27B\*\*.*\| 27B \| · \| · \| 🔰 92<br><sub>99 · 84<\/sub> \| · \| 🟢 93 ☆<br><sub>95 · 91<\/sub> \|/);
    // Gemma 3 12B: usable in French at 87, not recommended in Spanish at 80.
    expect(page).toMatch(/\*\*Gemma 3 12B\*\*.*🔴 80.*🟡 87/);
    // The intermediate table answers "who can teach B1–B2 in language X" with its 🟢 cells.
    expect(page).toContain('## Which models are fit to teach intermediate material?');
    expect(page).toMatch(/\| Gemma 3 27B \| 27B \| · \| · \| 🔰 84 \| · \| 🟢 91 \|/);
    expect(page).toMatch(/\| Gemma 3 12B \| 12B \| · \| · \| ▫️ 70 \| · \| ▫️ 84 \|/);
    expect(page).toMatch(/- \*\*Spanish\*\* — open: _none_; closed: Claude Haiku 5\.5\./);
    expect(page).toMatch(/- \*\*French\*\* — open: Gemma 3 27B \(27B\); closed: Claude Haiku 5\.5\./);
    // A score never shows as a cut-off it did not reach.
    const nearly = renderReadme([model('google/gemma-3-27b-it', { fr: result(0.8994, 0.9, 0.849) })], {}, '', {});
    expect(nearly).toMatch(/🟡 89<br><sub>90 · 84<\/sub>/);
  });

  it('opens with the recommendation: none before the conversation test, the provisional ones named', () => {
    const top = page.slice(page.indexOf('## Recommended models'), page.indexOf('## What changed in this edition'));
    expect(page.indexOf('## Recommended models')).toBeLessThan(page.indexOf('## What changed in this edition'));
    expect(top).toMatch(/\*\*No model is recommended yet\.\*\* A recommendation needs the conversation test, and no model has sat it/);
    expect(top).toMatch(/We recommend a model for a language only if it is fit at every level of training: 85 or more on beginner \(A1–A2\) material, 85 or more on intermediate \(B1–B2\) material, and 85 or more in conversation at each of A1, A2, B1, B2\./);
    // French: Gemma 3 27B and Haiku meet everything measured so far. Spanish: Gemma 3 27B is fit for beginners only, so it is not listed.
    expect(top).toMatch(/\| French \| Gemma 3 27B \(27B\) \| Claude Haiku 5\.5 \|/);
    expect(top).toMatch(/\| Spanish \| — \| Claude Haiku 5\.5 \|/);
    expect(top).not.toContain('⭐ in the tables');
    expect(page).toMatch(/⭐ \*\*recommended\*\* — fit at every level of training.*☆ \*\*provisional\*\*/);
    expect(page).toMatch(/## The conversation test[\s\S]*\*\*No model has sat it yet\.\*\*/);
    expect(page).toMatch(/## Test a model yourself[\s\S]*--base-url http:\/\/localhost:11434\/v1 --model gemma3:12b --full[\s\S]*--base-url http:\/\/localhost:1234\/v1[\s\S]*--key-env MY_KEY/);
  });

  it('recommends a model once its conversations have been sat and read, at every level', () => {
    const talk = (score: number, read: boolean, levels = { A1: score, A2: score, B1: score, B2: score }): LangResult['conversation'] => ({
      version: 'c1', score, byLevel: levels, read, n: 8, complete: true, lines: 50, readLines: read ? 50 : 0, readers: read ? ['ana'] : [], disagreements: 0, parts: { conduct: score, goals: score, debrief: score }, auto: { score, byLevel: levels },
    });
    const sat = [
      model('google/gemma-3-27b-it', { fr: result(0.93, 0.95, 0.91, { conversation: talk(0.93, true) }), es: result(0.94, 0.95, 0.93, { conversation: talk(0.93, false) }) }),
      model('google/gemma-3-12b-it', { fr: result(0.93, 0.95, 0.91, { conversation: talk(0.88, true) }), es: result(0.93, 0.95, 0.91, { conversation: talk(0.92, true, { A1: 0.99, A2: 0.99, B1: 0.9, B2: 0.8 }) }) }),
      files[2] as ModelResultFile,
    ];
    const read = renderReadme(sat, {}, '', {});
    const top = read.slice(read.indexOf('## Recommended models'), read.indexOf('## What changed in this edition'));
    expect(top).toMatch(/\*\*Recommended\*\* \(⭐ in the tables\)/);
    expect(top).toMatch(/\| French \| Gemma 3 27B \(27B\) \| — \|/);
    // sat but not read (Spanish), and not sat at all (Haiku): provisional
    expect(top).toMatch(/\*\*Provisional\*\*[\s\S]*\| Spanish \| Gemma 3 27B \(27B\) \| Claude Haiku 5\.5 \|/);
    const verdicts = read.slice(read.indexOf('## Verdicts'), read.indexOf('## Which models are fit'));
    expect(verdicts).toMatch(/\*\*Gemma 3 27B\*\*.*🟢 94 ☆<br>.*🟢 93 ⭐<br>/);
    // 88 in conversation: the paper says fit, the verdict is usable; B2 at 80: fit, but no box
    expect(verdicts).toMatch(/\*\*Gemma 3 12B\*\*.*\| 🟢 93<br>.*\| 🟡 93<br>/);
    expect(read).toMatch(/## The conversation test[\s\S]*\| \*\*Gemma 3 27B\*\* \| 27B \| · \| · \| _93 unread_<br><sub>93 · 93 · 93 · 93<\/sub> \| · \| 93<br><sub>93 · 93 · 93 · 93<\/sub> \|/);
  });

  it('says what changed against the previous table, and names the minimums', () => {
    expect(page).toContain('## What changed in this edition');
    expect(page).toMatch(/Fit is now \*\*90\*\* and usable \*\*85\*\* \(they were 86 and 74\)/);
    // Four pairs are on both tables; all four were fit at 90 under the old cut-off of 86.
    expect(page).toMatch(/Of the 4 model × language pairs on both tables, \*\*2 changed verdict\*\* \(fit → usable: 1; fit → not recommended: 1\)/);
    expect(page).toMatch(/Before \(exam 2026-12-28\.1\): 4 fit, 0 usable, 0 not recommended\. Now: 2 fit \(1 of them for beginners only\), 1 usable, 1 not recommended\./);
    expect(page).toMatch(/\| Spanish \| \*\*Gemma 3 27B\*\* \(27B\) \| _none tested_ \| \*\*Gemma 3 27B\*\* \(27B\) \|/);
    expect(page).toMatch(/\| French \| \*\*Gemma 3 27B\*\* \(27B\) \| \*\*Gemma 3 27B\*\* \(27B\) \| \*\*Gemma 3 12B\*\* \(12B\) \|/);
  });

  it('carries models that could not be run again in a table of their own, never in the main one', () => {
    expect(page).toContain('## Not re-tested on this paper');
    expect(page).toMatch(/\| Gemma 3 4B \(local, 4-bit\) \| 4\.3B \| · \| · \| 🟢 91ᵠ \| · \| 🔴 50 \|/);
    expect(page.slice(page.indexOf('## Verdicts'), page.indexOf('## Which models are fit'))).not.toContain('Gemma 3 4B');
    expect(renderReadme(files, {}, '', { snapshot, live })).not.toContain('## Not re-tested');
  });

  it('lists what a re-score moved, verdict by verdict', () => {
    const rescore: RescoreRecord = {
      examVersion: EXAM_VERSION, from: '2026-12-27.1', date: '2026-12-28T06:00:00.000Z', contentCommit: '05b5e0c',
      items: { raised: 5, lowered: 2, dropped: 1 }, bySection: { grammar: { raised: 1, lowered: 2, dropped: 0 }, correction: { raised: 4, lowered: 0, dropped: 1 } },
      verdicts: [{ slug: files[0]?.slug as string, model: 'google/gemma-3-27b-it', endpoint: 'openrouter', lang: 'fr', size: 'full', before: 'marginal', after: 'good', scoreBefore: 0.85, scoreAfter: 0.87 }],
    };
    const rescored = renderReadme(files, {}, '', { snapshot, live, rescore });
    expect(rescored).toContain('## Re-scoring');
    expect(rescored).toContain('raised: **5** · lowered: **2** · items taken out of the scores: **1**');
    expect(rescored).toMatch(/Gemma 3 27B \| French \| full \| 🟡 marginal 85\.0 \| 🟢 good 87\.0/);
    // a model that stays "good" but loses or gains the "beginners only" mark has changed standing too
    const marked = renderReadme(files, {}, '', { snapshot, live, rescore: { ...rescore, verdicts: [{ ...rescore.verdicts[0]!, before: 'good', after: 'good', scoreBefore: 0.905, scoreAfter: 0.911, beginnersBefore: true, beginnersAfter: false, intermediateBefore: 0.847, intermediateAfter: 0.85 }] } });
    expect(marked).toMatch(/Standings that changed \(1\)/);
    expect(marked).toMatch(/🔰 good, beginners only 90\.5 \(intermediate 84\.7\) \| 🟢 good 91\.1 \(intermediate 85\.0\)/);
    expect(page).not.toContain('## Re-scoring');
  });

  it('describes the live content files, tasks included', () => {
    const info = describeContent(false);
    for (const lang of LANG_CODES) {
      expect(info.languages[lang]?.points).toBeGreaterThan(50);
      expect(info.languages[lang]?.tasksIntermediate).toBeGreaterThan(20);
      expect(info.languages[lang]?.fingerprint).toMatch(/^[0-9a-f]{12}$/);
    }
  });
});
