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
import { EXAM_VERSION, isScorableError, loadBank } from '../../src/qualify';
import { scoreFix, scoreKeep } from '../../src/qualify/sections/correction';
import { scoreCloze } from '../../src/qualify/sections/grammar';
import { createDiskContentRepo, describeContent, hasSnapshot } from './lib';
import type { SnapshotInfo } from './lib';
import { renderReadme } from './report';
import type { ModelResultFile, RescoreRecord } from './report';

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
  const sizes = (points: number, drills: number, errorPairs: number, fingerprint: string) => ({ fingerprint, points, levels: { A1: points - 2, B1: 2 }, drills, errorPairs, examples: 10 });
  const snapshot: SnapshotInfo = { frozenAt: '2026-12-28T00:17:45.964Z', commit: '05b5e0c', languages: { fr: sizes(60, 322, 184, 'aaa'), es: sizes(61, 339, 197, 'bbb') } };
  const live: SnapshotInfo = { frozenAt: null, commit: 'ffffff0', languages: { fr: { ...sizes(80, 442, 267, 'ccc'), levels: { A1: 58, B1: 12, B2: 10 } }, es: sizes(61, 339, 197, 'bbb') } };
  const file: ModelResultFile = {
    slug: 'openrouter-google-gemma-3-27b-it',
    model: 'google/gemma-3-27b-it',
    endpoint: 'openrouter',
    label: 'gemma',
    languages: {
      fr: {
        size: 'full', date: '2026-12-27T23:00:00.000Z', examVersion: EXAM_VERSION, promptsVersion: 'p1', seed: 's', contentFingerprint: 'aaa', contentCommit: '05b5e0c',
        sections: { grammar: { score: 0.9, n: 32, metrics: {} }, structure: { score: 1, n: 3, metrics: {} } }, speed: null, durationMs: 1000,
        usage: { requests: 1, promptTokens: 1, completionTokens: 1, reasoningTokens: 0 }, items: [], samples: [], rescored: { from: '2026-12-27.1', date: '2026-12-28T06:00:00.000Z' },
      },
    },
    updatedAt: '2026-12-28T06:00:00.000Z',
  };
  const rescore: RescoreRecord = {
    examVersion: EXAM_VERSION, from: '2026-12-27.1', date: '2026-12-28T06:00:00.000Z', contentCommit: '05b5e0c',
    items: { raised: 5, lowered: 2, dropped: 1 }, bySection: { grammar: { raised: 1, lowered: 2, dropped: 0 }, correction: { raised: 4, lowered: 0, dropped: 1 } },
    verdicts: [{ slug: file.slug, model: file.model, endpoint: 'openrouter', lang: 'fr', size: 'full', before: 'marginal', after: 'good', scoreBefore: 0.85, scoreAfter: 0.87 }],
  };

  it('says which snapshot the results are against and that later material has not been sat', () => {
    const page = renderReadme([file], {}, '', { snapshot, live, rescore });
    expect(page).toContain('## What these results are measured against');
    expect(page).toContain('content snapshot of 2026-12-28');
    expect(page).toContain('`05b5e0c`');
    expect(page).toMatch(/None of the added or corrected material has been sat by any model/);
    expect(page).toContain('+20: B1 +10, B2 +10'); // where the live content grew
    expect(page).toContain('changed in: fr'); // es is byte-identical, so it is not listed
    expect(page).toContain(`Exam version **${EXAM_VERSION}**`);
  });

  it('lists what a re-score moved, verdict by verdict', () => {
    const page = renderReadme([file], {}, '', { snapshot, live, rescore });
    expect(page).toContain('## Re-scoring');
    expect(page).toContain('raised: **5** · lowered: **2** · items taken out of the scores: **1**');
    expect(page).toMatch(/Gemma 3 27B \| French \| full \| 🟡 marginal 85\.0 \| 🟢 good 87\.0/);
    expect(renderReadme([file], {}, '', { snapshot, live })).not.toContain('## Re-scoring');
  });

  it('describes the live content files', () => {
    const info = describeContent(false);
    for (const lang of LANG_CODES) {
      expect(info.languages[lang]?.points).toBeGreaterThan(50);
      expect(info.languages[lang]?.fingerprint).toMatch(/^[0-9a-f]{12}$/);
    }
  });
});
