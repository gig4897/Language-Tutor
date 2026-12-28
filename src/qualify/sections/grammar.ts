/**
 * Grammar: cloze drills from the vetted grammar pack, stratified A1 → B2, each shown under the
 * title of its grammar point (as the learner sees it), so the intended form is clear. Each drill
 * has one gap and one answer; the reply is checked with the language tools' answer comparison, so a
 * spelling variant the app would accept from a learner is accepted from the model too.
 */
import type { LangCode } from '@/contracts/languages';
import type { LanguageTools } from '@/contracts/services';
import { askText, sys, usr } from '../ask';
import { EXAM_LEVELS, GAP } from '../bank';
import type { Bank, Drill } from '../bank';
import { stratified } from '../rng';
import type { Rng } from '../rng';
import { answerCandidates, charSimilarity, clip } from '../text';
import { languageName, shortName } from '../tutor-seam';
import type { ExamItem } from '../types';

const HINT = /\s*[(（][^)）]*[)）]\s*/gu;

/** Does the stretch [at, at+length) of `text` begin and end on word boundaries? */
function wholeWords(text: string, at: number, length: number): boolean {
  const before = at === 0 ? ' ' : (text[at - 1] as string);
  const after = at + length >= text.length ? ' ' : (text[at + length] as string);
  return before === ' ' && after === ' ';
}

/**
 * Score a cloze reply 0..1: 1 exact (or an accepted spelling variant), 0.75 when only an
 * accent or nukta is off, 0 otherwise. The model is asked for the whole sentence with the gap
 * filled — small models do that far more reliably than isolating the missing word (a 4B model
 * that answered "con" for "Necesito ____ con el gerente" wrote "Necesito hablar con el
 * gerente." when asked for the sentence) — but the bare answer, or the word the gap is part
 * of, is accepted as well.
 */
export function scoreCloze(lang: LangCode, tools: LanguageTools, drill: Pick<Drill, 'text' | 'answer'>, reply: string): number {
  const [rawBefore = '', rawAfter = ''] = drill.text.split(GAP);
  const before = rawBefore.replace(HINT, ' ');
  const after = rawAfter.replace(HINT, ' ');
  // The gap may sit inside a word ("কলকাতা____", "কहाँ-____", "然____"): accept the whole word too.
  const stemBefore = /[\p{L}\p{M}-]+$/u.exec(before)?.[0] ?? '';
  const stemAfter = /^[\p{L}\p{M}-]+/u.exec(after)?.[0] ?? '';
  const accepted = [drill.answer];
  if (lang === 'zh') {
    // No spaces to mark the word: accept the answer with up to two neighbouring characters.
    const left = Array.from(stemBefore);
    const right = Array.from(stemAfter);
    for (let i = 0; i <= Math.min(2, left.length); i++) {
      for (let j = 0; j <= Math.min(2, right.length); j++) {
        if (i + j > 0) accepted.push(`${left.slice(left.length - i).join('')}${drill.answer}${right.slice(0, j).join('')}`);
      }
    }
  } else if (stemBefore || stemAfter) accepted.push(`${stemBefore}${drill.answer}${stemAfter}`);

  const grade = (candidate: string): number => {
    const result = tools.compare(lang, accepted, candidate);
    if (result.correct) return result.accentOnly ? 0.75 : 1;
    return 0;
  };

  const head = tools.normalize(lang, before);
  const tail = tools.normalize(lang, after);
  const filled = tools.normalize(lang, `${before}${drill.answer}${after}`);
  // What must be present in a full-sentence reply: the answer as a word (with the stems it
  // attaches to), or — for Chinese — the answer with one character of context on each side.
  const marker =
    lang === 'zh'
      ? tools.normalize(lang, `${Array.from(stemBefore).slice(-1).join('')}${drill.answer}${Array.from(stemAfter).slice(0, 1).join('')}`)
      : tools.normalize(lang, `${stemBefore}${drill.answer}${stemAfter}`);
  // Where the answer sits in the expected sentence (normalised), for replies that are a fragment.
  const gapEnd = tools.normalize(lang, `${before}${drill.answer}`).length;
  const gapStart = Math.max(0, gapEnd - tools.normalize(lang, drill.answer).length);
  let best = 0;
  for (const candidate of answerCandidates(reply)) {
    const given = candidate.replace(HINT, ' ').trim();
    if (!given) continue;
    best = Math.max(best, grade(given));
    if (best >= 1) break;
    // The whole sentence came back: cut the frame away and grade what was put in the gap.
    const full = tools.normalize(lang, given);
    if (full === filled) return 1;
    if (full.length > head.length + tail.length && full.startsWith(head) && full.endsWith(tail) && (head || tail)) {
      const middle = full.slice(head.length, full.length - tail.length).trim();
      if (middle) best = Math.max(best, grade(middle));
    }
    // Only part of the sentence came back ("Si tuviera", "Me preguntó si"): fine, as long as
    // the part is taken from the expected sentence and covers the whole gap.
    if (best < 1 && full.length >= 2) {
      const at = filled.indexOf(full);
      if (at >= 0 && at <= gapStart && at + full.length >= gapEnd && (lang === 'zh' || wholeWords(filled, at, full.length))) best = 1;
    }
    // The sentence came back slightly reworded around the gap (a comma, a dropped pronoun):
    // accept it if it is still nearly the expected sentence and has the answer in it.
    if (best < 1 && marker && charSimilarity(full, filled) >= 0.88) {
      const present = lang === 'zh' ? full.includes(marker) : ` ${full} `.includes(` ${marker} `);
      if (present) best = 1;
    }
  }
  return best;
}

export function grammarItems(bank: Bank, count: number, rng: Rng): ExamItem[] {
  // Spread over levels, and over grammar points within a level.
  const seenPoints = new Set<string>();
  const ordered = stratified(bank.drills, (d) => d.level, EXAM_LEVELS, bank.drills.length, rng);
  const chosen: Drill[] = [];
  const perLevel = new Map<string, number>();
  const quota = Math.ceil(count / EXAM_LEVELS.length);
  for (const pass of [0, 1]) {
    for (const drill of ordered) {
      if (chosen.length >= count) break;
      if (chosen.includes(drill)) continue;
      if (pass === 0 && (seenPoints.has(drill.pointId) || (perLevel.get(drill.level) ?? 0) >= quota)) continue;
      seenPoints.add(drill.pointId);
      perLevel.set(drill.level, (perLevel.get(drill.level) ?? 0) + 1);
      chosen.push(drill);
    }
  }
  chosen.sort((a, b) => EXAM_LEVELS.indexOf(a.level) - EXAM_LEVELS.indexOf(b.level));

  return chosen.map((drill, i) => ({
    id: `grammar:${bank.lang}:${i + 1}:${drill.pointId.split(':').pop()}`,
    section: 'grammar' as const,
    level: drill.level,
    calls: 1,
    async run(ctx) {
      const name = shortName(bank.lang);
      const reply = await askText(ctx, {
        messages: [
          sys(`You are an expert in ${languageName(bank.lang, drill.variety)}. You answer exactly as asked, with no explanation.`),
          usr(
            `This drill practises: ${drill.title}\n\n` +
              `Fill in the gap (${GAP}) in this ${name} sentence so that it means: "${drill.en}"\n\n` +
              `${drill.text}\n\n` +
              `The gap stands for whatever is missing there: usually one word, sometimes two or three, sometimes only part of a word. Change nothing else.\n` +
              `Write the complete sentence with the gap filled in. Reply with the sentence only.`,
          ),
        ],
        temperature: 0,
        maxTokens: 240,
      });
      const score = scoreCloze(bank.lang, ctx.deps.tools, drill, reply);
      return { score, detail: { sentence: drill.text, expected: drill.answer, reply: clip(reply, 400), point: drill.pointId } };
    },
  }));
}
