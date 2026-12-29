/**
 * Debrief: the tutor's real error-analysis prompt over a short transcript.
 *
 *   planted  two learner lines are `commonErrors` wrong sentences (their fixes are known), one
 *            is a correct pack sentence. Recall = planted errors found and moved towards the
 *            pack's correction; anything "found" in the correct line, or quoted words the
 *            learner never said, is an invented error.
 *   clean    three correct pack sentences. The right answer is an empty list.
 */
import type { LangCode } from '@/contracts/languages';
import type { LanguageTools } from '@/contracts/services';
import { askObject } from '../ask';
import type { Bank, CleanSentence, ErrorPair } from '../bank';
import { shuffle } from '../rng';
import type { Rng } from '../rng';
import { normalizeLenient } from '../lenient';
import { clip, mean, similarity } from '../text';
import { analysisPrompt } from '../tutor-seam';
import type { AnalysisOut, DebriefBrief } from '../tutor-seam';
import { bandOf } from '../types';
import type { Band, ExamItem } from '../types';

type Lines = { open: string; more: [string, string] };

/**
 * Neutral tutor lines (authored). The learner's lines are unrelated pack sentences, so the
 * tutor simply asks for "a sentence, then another" — nothing a line could be off-topic for.
 */
const TUTOR_LINES: Record<Exclude<LangCode, 'ar'> | 'ar-msa' | 'ar-egy', Lines> = {
  es: { open: 'Dime algunas frases en español, sobre cualquier cosa.', more: ['¿Otra?', 'Otra más, por favor.'] },
  fr: { open: 'Dis-moi quelques phrases en français, sur n’importe quoi.', more: ['Une autre ?', 'Encore une, s’il te plaît.'] },
  pt: { open: 'Diga algumas frases em português, sobre qualquer coisa.', more: ['Outra?', 'Mais uma, por favor.'] },
  zh: { open: '请用中文随便说几句话。', more: ['再说一句？', '请再说一句。'] },
  hi: { open: 'हिंदी में किसी भी बारे में कुछ वाक्य बोलिए।', more: ['एक और?', 'एक और बोलिए।'] },
  bn: { open: 'বাংলায় যেকোনো বিষয়ে কয়েকটা বাক্য বলুন।', more: ['আর একটা?', 'আর একটা বলুন।'] },
  'ar-msa': { open: 'قل بعض الجمل بالعربية عن أي شيء.', more: ['جملة أخرى؟', 'جملة أخرى من فضلك.'] },
  'ar-egy': { open: 'قول كام جملة بالمصري عن أي حاجة.', more: ['كمان واحدة؟', 'كمان جملة لو سمحت.'] },
};

function tutorLines(lang: LangCode, variety?: string): Lines {
  return lang === 'ar' ? TUTOR_LINES[variety === 'egy' ? 'ar-egy' : 'ar-msa'] : TUTOR_LINES[lang];
}

export interface PlantedResult {
  /** Per planted error: 1 found and fixed, 0.5 found but not fixed, 0 missed. */
  found: number[];
  /** Entries that blame a correct line or quote words nobody said. */
  invented: number;
}

/** Is `part` inside `whole` as whole words (as a substring, for Chinese)? Both already normalised. */
function contains(lang: LangCode, whole: string, part: string): boolean {
  if (!part) return false;
  if (lang === 'zh') return whole.replace(/\s+/g, '').includes(part.replace(/\s+/g, ''));
  return ` ${whole} `.includes(` ${part} `);
}

/**
 * Match the model's error list against what was planted. An entry that changes nothing
 * (`said` equals `corrected`) is not an error report and is ignored. Each entry is matched to
 * at most one planted error: the line it quotes best. A planted error may have several accepted
 * corrections (`right` as a list): the report is held against whichever it comes closest to.
 */
export function gradePlanted<T extends { said?: unknown; corrected?: unknown }>(lang: LangCode, tools: LanguageTools, planted: ReadonlyArray<{ wrong: string; right: string | readonly string[] }>, errors: readonly T[]): PlantedResult {
  const norm = (s: string) => normalizeLenient(lang, tools, s);
  const entries = errors
    .map((entry) => ({ nSaid: norm(String(entry.said ?? '')), nCorr: norm(String(entry.corrected ?? '')) }))
    .filter((entry) => entry.nSaid && entry.nSaid !== entry.nCorr);
  const lines = planted.map((pair) => ({ wrong: norm(pair.wrong), rights: (typeof pair.right === 'string' ? [pair.right] : pair.right).map(norm) }));
  const found = planted.map(() => 0);
  let invented = 0;
  for (const entry of entries) {
    let target = -1;
    let targetFit = 0;
    lines.forEach((line, index) => {
      const sim = similarity(lang, entry.nSaid, line.wrong);
      const fit = contains(lang, line.wrong, entry.nSaid) || contains(lang, entry.nSaid, line.wrong) ? 1 + sim : sim >= 0.6 ? sim : 0;
      if (fit > targetFit) {
        target = index;
        targetFit = fit;
      }
    });
    if (target < 0) {
      invented++; // blames a correct line, or quotes words that are not in the transcript
      continue;
    }
    const line = lines[target] as { wrong: string; rights: string[] };
    // Apply the model's correction to the whole line, then ask: did it move towards the pack's fix
    // (or, where there are several accepted corrections, towards one of them)?
    const rebuilt = contains(lang, line.wrong, entry.nSaid) ? line.wrong.replace(entry.nSaid, entry.nCorr).replace(/\s+/g, ' ').trim() : entry.nCorr;
    const fixed = line.rights.some((right) => rebuilt === right || (rebuilt !== line.wrong && similarity(lang, rebuilt, right) >= similarity(lang, rebuilt, line.wrong)));
    found[target] = Math.max(found[target] as number, fixed ? 1 : 0.5);
  }
  return { found, invented };
}

/**
 * The entries of an error list that report something: `said` is not empty and `corrected`
 * differs from it by more than a spelling variant (a "correction" of করব to করবো changes nothing).
 */
export function realReports<T extends { said?: unknown; corrected?: unknown }>(lang: LangCode, tools: LanguageTools, errors: readonly T[]): T[] {
  return errors.filter((e) => String(e.said ?? '').trim() && normalizeLenient(lang, tools, String(e.said)) !== normalizeLenient(lang, tools, String(e.corrected ?? '')));
}

/** Planted transcript: 80 % recall, 20 % for inventing nothing. */
export function scorePlanted(result: PlantedResult): number {
  return 0.8 * mean(result.found) + 0.2 * (result.invented === 0 ? 1 : 0);
}

/** Clean transcript: 1 for an empty list, 0.3 for one invented error, 0 for more. */
export function scoreClean(errorCount: number): number {
  return errorCount === 0 ? 1 : errorCount === 1 ? 0.3 : 0;
}

function transcriptOf(lang: LangCode, variety: string | undefined, learner: string[]): DebriefBrief['transcript'] {
  const lines = tutorLines(lang, variety);
  const out: DebriefBrief['transcript'] = [{ who: 'tutor', text: lines.open }];
  learner.forEach((text, i) => {
    out.push({ who: 'learner', text });
    if (i < learner.length - 1) out.push({ who: 'tutor', text: lines.more[i % 2] as string });
  });
  return out;
}

export interface DebriefPlan {
  planted: Array<{ errors: ErrorPair[]; clean: CleanSentence; variety?: string; band: Band }>;
  clean: Array<{ sentences: CleanSentence[]; variety?: string; band: Band }>;
  /** Wrong sentences used here, so the correction section can avoid them. */
  usedWrong: Set<string>;
}

/**
 * Transcripts alternate between the two bands of the course: the first is built from A1–A2
 * errors and sentences (what a beginner says), the second from B1–B2 ones, and so on. A band
 * whose pool runs dry is skipped, so a language with few intermediate pairs gets fewer
 * intermediate transcripts rather than basic ones in disguise.
 */
export function planDebrief(bank: Bank, planted: number, clean: number, rng: Rng): DebriefPlan {
  const lang = bank.lang;
  const pools: Record<Band, { errors: ErrorPair[]; clean: CleanSentence[] }> = {
    basic: { errors: shuffle(bank.errors.filter((e) => bandOf(e.level) === 'basic'), rng), clean: shuffle(bank.clean.filter((c) => bandOf(c.level) === 'basic'), rng) },
    intermediate: { errors: shuffle(bank.errors.filter((e) => bandOf(e.level) === 'intermediate'), rng), clean: shuffle(bank.clean.filter((c) => bandOf(c.level) === 'intermediate'), rng) },
  };
  const plan: DebriefPlan = { planted: [], clean: [], usedWrong: new Set() };
  const takeClean = (band: Band, variety?: string): CleanSentence | undefined => {
    const pool = pools[band].clean;
    const at = pool.findIndex((c) => !variety || c.variety === variety);
    return at >= 0 ? pool.splice(at, 1)[0] : undefined;
  };
  for (let i = 0; i < planted; i++) {
    const band: Band = i % 2 === 0 ? 'basic' : 'intermediate';
    const errors = pools[band].errors;
    const first = errors.shift();
    if (!first) continue;
    const variety = lang === 'ar' ? first.variety : undefined;
    const at = errors.findIndex((e) => e.pointId !== first.pointId && (!variety || e.variety === variety));
    const second = at >= 0 ? errors.splice(at, 1)[0] : undefined;
    const ok = takeClean(band, variety);
    if (!second || !ok) continue;
    plan.planted.push({ errors: [first, second], clean: ok, variety, band });
    plan.usedWrong.add(first.wrong);
    plan.usedWrong.add(second.wrong);
  }
  for (let i = 0; i < clean; i++) {
    const band: Band = i % 2 === 0 ? 'basic' : 'intermediate';
    const head = pools[band].clean.shift();
    if (!head) continue;
    const variety = lang === 'ar' ? head.variety : undefined;
    const rest = [takeClean(band, variety), takeClean(band, variety)].filter((c): c is CleanSentence => !!c);
    if (rest.length < 2) continue;
    plan.clean.push({ sentences: [head, ...rest], variety, band });
  }
  return plan;
}

export function debriefItems(bank: Bank, plan: DebriefPlan): ExamItem[] {
  const lang = bank.lang;
  const goal = 'Say a few separate sentences about anything at all. The sentences do not have to be connected.';
  const items: ExamItem[] = [];

  plan.planted.forEach((set, i) => {
    items.push({
      id: `debrief:${lang}:planted:${i + 1}`,
      section: 'debrief',
      level: set.band === 'basic' ? 'A2' : 'B1',
      band: set.band,
      calls: 1,
      async run(ctx) {
        const learner = [set.errors[0]?.wrong as string, set.clean.text, set.errors[1]?.wrong as string];
        const brief: DebriefBrief = { lang, variety: set.variety, cefr: set.band === 'basic' ? 'A2' : 'B1', goal, transcript: transcriptOf(lang, set.variety, learner), spoken: false };
        const reply = await askObject<AnalysisOut>(ctx, { id: analysisPrompt.id, messages: analysisPrompt.build(brief), schema: analysisPrompt.schema, temperature: 0.2, maxTokens: 900 });
        if (!reply.value) return { score: 0, structured: [reply.obs], metrics: { recall: 0, invented: 0 }, detail: { planted: set.errors.map((e) => e.wrong), reply: null } };
        const graded = gradePlanted(lang, ctx.deps.tools, set.errors, reply.value.errors ?? []);
        return {
          score: scorePlanted(graded),
          structured: [reply.obs],
          metrics: { recall: mean(graded.found), invented: graded.invented },
          detail: {
            planted: set.errors.map((e) => ({ wrong: e.wrong, right: e.right })),
            correctLine: set.clean.text,
            reported: (reply.value.errors ?? []).slice(0, 6).map((e) => ({ said: clip(e.said, 120), corrected: clip(e.corrected, 120) })),
            found: graded.found,
            invented: graded.invented,
          },
        };
      },
    });
  });

  plan.clean.forEach((set, i) => {
    items.push({
      id: `debrief:${lang}:clean:${i + 1}`,
      section: 'debrief',
      level: set.band === 'basic' ? 'A2' : 'B1',
      band: set.band,
      calls: 1,
      async run(ctx) {
        const brief: DebriefBrief = { lang, variety: set.variety, cefr: set.band === 'basic' ? 'A2' : 'B1', goal, transcript: transcriptOf(lang, set.variety, set.sentences.map((s) => s.text)), spoken: false };
        const reply = await askObject<AnalysisOut>(ctx, { id: analysisPrompt.id, messages: analysisPrompt.build(brief), schema: analysisPrompt.schema, temperature: 0.2, maxTokens: 900 });
        if (!reply.value) return { score: 0, structured: [reply.obs], metrics: { cleanInvented: 0 }, detail: { reply: null } };
        const real = realReports(lang, ctx.deps.tools, reply.value.errors ?? []);
        return {
          score: scoreClean(real.length),
          structured: [reply.obs],
          metrics: { cleanInvented: real.length },
          detail: { correctLines: set.sentences.map((s) => s.text), reported: real.slice(0, 6).map((e) => ({ said: clip(e.said, 120), corrected: clip(e.corrected, 120) })) },
        };
      },
    });
  });
  return items;
}
