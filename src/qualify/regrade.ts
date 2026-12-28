/**
 * Re-apply the current deterministic scoring to stored results, without calling any model.
 *
 * Result files keep each item's prompt gist, the model's reply and its metrics, so when a scorer
 * is made fairer or stricter, earlier runs can be brought up to date instead of repeated:
 *
 *   grammar     re-graded from the stored sentence, answer and reply. Never lowered, because
 *               the stored reply may be a shortened copy of what was originally graded.
 *   correction  re-scored from the stored sentence, the pack's correction and the reply (skipped
 *               when the stored reply was shortened).
 *   constraint  re-scored from the stored coverage, length and new-word metrics.
 *   conduct     every stored turn re-checked (repetition and stated numbers included).
 *   purity      script-purity observations re-taken from the stored texts.
 */
import type { LangCode } from '@/contracts/languages';
import type { LanguageTools } from '@/contracts/services';
import { SCENES, checkTurn, knownNumbersFor, scoreTurn } from './sections/conduct';
import { scoreConstraint } from './sections/constraint';
import { scoreFix, scoreKeep } from './sections/correction';
import { scoreCloze } from './sections/grammar';
import { mean, purityOf } from './text';
import type { ItemResult } from './types';

interface StoredTurn {
  learner?: unknown;
  reply?: unknown;
  maxWords?: unknown;
}

export function regrade(lang: LangCode, items: readonly ItemResult[], tools: LanguageTools): ItemResult[] {
  return items.map((item) => {
    if (item.error || item.skipped) return item;

    if (item.section === 'grammar') {
      const detail = item.detail as { sentence?: unknown; expected?: unknown; reply?: unknown } | undefined;
      if (typeof detail?.sentence !== 'string' || typeof detail.expected !== 'string' || typeof detail.reply !== 'string') return item;
      const score = scoreCloze(lang, tools, { text: detail.sentence, answer: detail.expected }, detail.reply);
      return score > item.score ? { ...item, score } : item;
    }

    if (item.section === 'correction') {
      const detail = item.detail as { wrong?: unknown; expected?: unknown; correct?: unknown; reply?: unknown } | undefined;
      if (typeof detail?.reply !== 'string' || detail.reply.endsWith('…')) return item;
      if (typeof detail.wrong === 'string' && typeof detail.expected === 'string') {
        const score = scoreFix(lang, tools, { wrong: detail.wrong, right: detail.expected }, detail.reply);
        return score === item.score ? item : { ...item, score, metrics: { fixedExactly: score >= 0.85 ? 1 : 0, noticed: score > 0 ? 1 : 0 } };
      }
      if (typeof detail.correct === 'string') {
        const score = scoreKeep(lang, tools, detail.correct, detail.reply);
        return score === item.score ? item : { ...item, score, metrics: { kept: score >= 1 ? 1 : 0 } };
      }
      return item;
    }

    if (item.id.startsWith('write:') || item.id.endsWith(':opening')) {
      const detail = item.detail as { reply?: unknown; text?: unknown } | undefined;
      const text = typeof detail?.reply === 'string' ? detail.reply : typeof detail?.text === 'string' ? detail.text : null;
      return text === null || !item.texts ? item : { ...item, texts: purityOf(lang, text) };
    }

    if (item.section === 'constraint') {
      const m = item.metrics;
      const text = (item.detail as { text?: unknown } | undefined)?.text;
      const texts = typeof text === 'string' && text && item.texts ? purityOf(lang, text) : item.texts;
      if (!m || typeof m.coverage !== 'number' || item.score === 0) return texts === item.texts ? item : { ...item, texts }; // 0 = not in the language: stays 0
      const score = scoreConstraint(m.coverage, true, typeof m.lengthRatio === 'number' ? m.lengthRatio : 1, typeof m.newUsed === 'number' ? m.newUsed : 1);
      return { ...item, score, texts };
    }

    if (item.section === 'conduct') {
      const detail = item.detail as { scene?: unknown; turns?: StoredTurn[] } | undefined;
      const scene = SCENES.find((s) => s.key === detail?.scene);
      if (!scene || !Array.isArray(detail?.turns)) return item;
      const said: string[] = [scene.opening[lang]];
      const learner: string[] = [];
      const turns = detail.turns.map((turn, index) => {
        const reply = typeof turn.reply === 'string' ? turn.reply : '';
        if (typeof turn.learner === 'string') learner.push(turn.learner);
        const checks = checkTurn(lang, reply, typeof turn.maxWords === 'number' ? turn.maxWords : 30, {
          giveaway: index === 1 ? scene.giveaway[lang] : undefined,
          previous: said,
          knownNumbers: knownNumbersFor(scene, learner),
        });
        if (reply) said.push(reply);
        return { ...turn, checks, score: scoreTurn(checks) };
      });
      const score = mean(turns.map((t) => t.score));
      const texts = item.texts ? turns.flatMap((t) => (typeof t.reply === 'string' ? purityOf(lang, t.reply) : [])) : item.texts;
      return { ...item, score, texts, detail: { ...detail, turns } };
    }
    return item;
  });
}
