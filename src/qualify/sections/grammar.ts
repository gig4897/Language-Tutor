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
import { matchAnswer, normalizeLenient } from '../lenient';
import { answerCandidates, charSimilarity, clip, units } from '../text';
import { languageName, shortName } from '../tutor-seam';
import { bandOf } from '../types';
import type { ExamItem } from '../types';

const HINT = /\s*[(（][^)）]*[)）]\s*/gu;

/** Does the stretch [at, at+length) of `text` begin and end on word boundaries? */
function wholeWords(text: string, at: number, length: number): boolean {
  const before = at === 0 ? ' ' : (text[at - 1] as string);
  const after = at + length >= text.length ? ' ' : (text[at + length] as string);
  return before === ' ' && after === ' ';
}

/** Edit distance from `frame` to every prefix of `reply`: out[i] = distance(frame, reply[0..i)). */
function prefixCosts(frame: readonly string[], reply: readonly string[], same: (a: string, b: string) => boolean): number[] {
  let row = Array.from({ length: reply.length + 1 }, (_, i) => i);
  for (let k = 1; k <= frame.length; k++) {
    const next = [k];
    for (let i = 1; i <= reply.length; i++) {
      const cost = same(frame[k - 1] as string, reply[i - 1] as string) ? 0 : 1;
      next.push(Math.min((row[i] as number) + 1, (next[i - 1] as number) + 1, (row[i - 1] as number) + cost));
    }
    row = next;
  }
  return row;
}

/**
 * What a full-sentence reply put where the gap was. The reply is aligned against the drill
 * sentence — the words before the gap, the words after it — and the stretch left between the
 * two is the gap's content. Returns the cost of the cheapest alignment (how many frame words
 * the reply changed, dropped or added) and the content under every alignment that cheap.
 */
export function gapContents(head: readonly string[], tail: readonly string[], reply: readonly string[], same: (a: string, b: string) => boolean): { cost: number; contents: string[][] } {
  const fromStart = prefixCosts(head, reply, same);
  const fromEnd = prefixCosts([...tail].reverse(), [...reply].reverse(), same); // fromEnd[k] = distance(tail, last k of reply)
  let cost = Infinity;
  const spans: Array<[number, number]> = [];
  for (let i = 0; i <= reply.length; i++) {
    for (let j = i; j <= reply.length; j++) {
      const here = (fromStart[i] as number) + (fromEnd[reply.length - j] as number);
      if (here < cost) {
        cost = here;
        spans.length = 0;
      }
      if (here === cost) spans.push([i, j]);
    }
  }
  return { cost, contents: spans.map(([i, j]) => reply.slice(i, j)) };
}

/** A stand-in for the gap that survives normalisation and cannot be a word of any of the seven languages. */
const SENTINEL = 'zqxgapqxz';
/** A reply this like the expected sentence (character level) is the sentence, whatever small thing it changed. */
const NEARLY = 0.88;
/** Words a reply may add beside the right answer inside the gap ("à moins qu'il NE pleuve", "जहाँ भी"). */
const EXTRA_IN_GAP = 2;

/**
 * Score a cloze reply 0..1: 1 exact (or an accepted spelling variant), 0.75 when only an
 * accent or dot is off, 0 otherwise. The model is asked for the whole sentence with the gap
 * filled — small models do that far more reliably than isolating the missing word (a 4B model
 * that answered "con" for "Necesito ____ con el gerente" wrote "Necesito hablar con el
 * gerente." when asked for the sentence) — but the bare answer, or the word the gap is part
 * of, is accepted as well.
 *
 * A sentence reply is graded on what it has IN THE GAP: the reply is aligned against the drill
 * sentence and what landed between its two halves is compared with the answer. The answer word
 * turning up somewhere else in the sentence earns nothing.
 *
 * What counts as "the sentence" is unchanged: the frame exactly as given, or a reply within
 * 12 % (character level) of the expected sentence — a comma, a respelt name, a word added. Inside
 * that tolerance a word added beside the right answer ("à moins qu'il NE pleuve", "जहाँ भी") is
 * not held against it: whether the addition is right cannot be judged here, and the tolerance
 * keeps it small.
 */
export function scoreCloze(lang: LangCode, tools: LanguageTools, drill: Pick<Drill, 'text' | 'answer'>, reply: string): number {
  const [rawBefore = '', rawAfter = ''] = drill.text.split(GAP);
  const before = rawBefore.replace(HINT, ' ');
  const after = rawAfter.replace(HINT, ' ');
  const norm = (text: string) => normalizeLenient(lang, tools, text);
  // The gap may sit inside a word ("কলকাতা____", "কहाँ-____", "然____", "J'____"): accept the whole word too.
  const stemBefore = /[\p{L}\p{M}-]+$/u.exec(before)?.[0] ?? '';
  const stemAfter = /^[\p{L}\p{M}-]+/u.exec(after)?.[0] ?? '';
  const joinedBefore = /[\p{L}\p{M}'’-]+$/u.exec(before)?.[0] ?? '';
  const joinedAfter = /^[\p{L}\p{M}'’-]+/u.exec(after)?.[0] ?? '';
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
  } else {
    if (stemBefore || stemAfter) accepted.push(`${stemBefore}${drill.answer}${stemAfter}`);
    if (joinedBefore !== stemBefore || joinedAfter !== stemAfter) accepted.push(`${joinedBefore}${drill.answer}${joinedAfter}`);
  }

  const graded = (match: { correct: boolean; slip: boolean }): number => (match.correct ? (match.slip ? 0.75 : 1) : 0);
  /** A reply that is the answer and nothing else (or the word the gap is part of). */
  const gradeBare = (candidate: string): number => graded(matchAnswer(lang, tools, accepted, candidate));

  const head = norm(before);
  const tail = norm(after);
  const filled = norm(`${before}${drill.answer}${after}`);
  const filledUnits = units(lang, filled);
  // The sentence as units around the gap. A word the gap is part of ("J'____", "____aime")
  // belongs to the gap, not to the frame; for Chinese every character is a unit.
  let headCount: number;
  let tailCount: number;
  if (lang === 'zh') {
    headCount = units(lang, head).length;
    tailCount = units(lang, tail).length;
  } else {
    const framed = units(lang, norm(`${before}${SENTINEL}${after}`));
    const at = Math.max(0, framed.findIndex((unit) => unit.includes(SENTINEL)));
    headCount = at;
    tailCount = framed.length - at - 1;
  }
  const headUnits = filledUnits.slice(0, headCount);
  const tailUnits = filledUnits.slice(Math.max(headCount, filledUnits.length - tailCount));
  const joiner = lang === 'zh' ? '' : ' ';
  /** What the gap holds in the expected sentence, as it stands there (stems attached). */
  const inGap = filledUnits.slice(headCount, Math.max(headCount, filledUnits.length - tailCount)).join(joiner);
  const frame = headUnits.length + tailUnits.length;
  // Frame words are matched leniently too (a spelling variant of a frame word is the same word).
  const same = (a: string, b: string) => a === b || (lang !== 'zh' && a[0] === b[0] && Math.abs(a.length - b.length) <= 2 && tools.compare(lang, [a], b).correct);
  // Where the answer sits in the expected sentence (normalised), for replies that are a fragment.
  const gapEnd = norm(`${before}${drill.answer}`).length;
  const gapStart = Math.max(0, gapEnd - norm(drill.answer).length);

  /** Grade what a sentence reply holds in the gap: the answer — with `extras`, possibly with a word or two beside it. */
  const gradeInGap = (content: readonly string[], extras: boolean): number => {
    if (!content.length || !inGap) return 0; // the gap was left empty
    let best = graded(matchAnswer(lang, tools, [inGap], content.join(joiner)));
    if (!extras) return best;
    // Arabic writes "and", "so" and the lām of a conditional answer onto the next word: وكنت, فكنت,
    // لكنت hold the answer كنت with a particle beside it, as "ne pleuve" holds "pleuve".
    if (lang === 'ar' && best < 1 && /^[وفل]/u.test(content[0] ?? '') && Array.from(content[0] as string).length > 2) {
      best = Math.max(best, graded(matchAnswer(lang, tools, [inGap], [(content[0] as string).slice(1), ...content.slice(1)].join(joiner))));
    }
    for (let from = 0; from < content.length && best < 1; from++) {
      for (let to = from + 1; to <= content.length && best < 1; to++) {
        if (to - from === content.length || content.length - (to - from) > EXTRA_IN_GAP) continue;
        best = Math.max(best, graded(matchAnswer(lang, tools, [inGap], content.slice(from, to).join(joiner))));
      }
    }
    return best;
  };

  /** The grade of what a sentence reply has in the gap; null when the reply is not the sentence. */
  const asSentence = (full: string): number | null => {
    if (full === filled) return 1;
    // The frame came back untouched: what lies between its two halves is what was put in the gap.
    const untouched = (head || tail) !== '' && full.length > head.length + tail.length && full.startsWith(head) && full.endsWith(tail);
    if (untouched) {
      const middle = full.slice(head.length, full.length - tail.length).trim();
      const exact = middle ? gradeBare(middle) : 0;
      if (exact > 0) return exact;
    }
    const nearly = charSimilarity(full, filled) >= NEARLY;
    if (!untouched && !nearly) return null;
    if (!frame) return 0;
    // Align, and read what stands in the gap under the cheapest alignment(s).
    const aligned = gapContents(headUnits, tailUnits, units(lang, full), same);
    return Math.max(0, ...aligned.contents.map((content) => gradeInGap(content, nearly)));
  };

  let best = 0;
  const sentences: string[] = [];
  for (const candidate of answerCandidates(reply)) {
    const given = candidate.replace(HINT, ' ').trim();
    const full = given ? norm(given) : '';
    if (!full) continue;
    // A piece quoted from, or trailing, a line that was read as the sentence is not a second answer.
    if (sentences.some((sentence) => sentence !== full && sentence.includes(full))) continue;
    const sentence = asSentence(full);
    if (sentence !== null) {
      sentences.push(full);
      best = Math.max(best, sentence);
      if (best >= 1) break;
      continue;
    }
    // Not the sentence: the bare answer (or the word the gap is part of)…
    best = Math.max(best, gradeBare(given));
    // …or only part of the sentence ("Si tuviera", "Me preguntó si"): fine, as long as the part
    // is taken from the expected sentence and covers the whole gap.
    if (best < 1 && full.length >= 2) {
      const at = filled.indexOf(full);
      if (at >= 0 && at <= gapStart && at + full.length >= gapEnd && (lang === 'zh' || wholeWords(filled, at, full.length))) best = 1;
    }
    if (best >= 1) break;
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
    band: bandOf(drill.level),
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
