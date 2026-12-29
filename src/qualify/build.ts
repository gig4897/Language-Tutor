/**
 * Assemble an exam for one language. Item selection is seeded: the same version, language,
 * size and seed always give the same paper, so every model answers the same questions.
 */
import { LANGUAGES } from '@/contracts/languages';
import type { LangCode } from '@/contracts/languages';
import { loadBank } from './bank';
import type { Bank } from './bank';
import { conversationExamItems } from './conversation/play';
import type { ConversationFile } from './conversation/script';
import { createRng } from './rng';
import { conductItems, taskItems } from './sections/conduct';
import { CONSTRAINT_SPECS, constraintItems } from './sections/constraint';
import { correctionItems } from './sections/correction';
import { debriefItems, planDebrief } from './sections/debrief';
import { grammarItems } from './sections/grammar';
import { pinyinItems, transcribeItems, varietyItems, writeItems } from './sections/script';
import { structureItems } from './sections/structure';
import { visionItems } from './sections/vision';
import { vocabularyItems } from './sections/vocabulary';
import type { Exam, ExamDeps, ExamItem, ExamSize, SectionId } from './types';
import { EXAM_VERSION, PAPER_SEED } from './version';

/** How many items of each kind a size has. */
export interface Blueprint {
  grammar: number;
  correctionBroken: number;
  correctionClean: number;
  vocabulary: number;
  write: number;
  transcribe: number;
  pinyin: number;
  variety: number;
  constraint: Array<'A1' | 'A2' | 'B1'>;
  /** Role-plays on the exam's own basic scenes. */
  conduct: number;
  /** Role-plays on the pack's B1–B2 tasks (personal, discussion, a variation). */
  conductTasks: number;
  debriefPlanted: number;
  debriefClean: number;
  vision: number;
}

export const BLUEPRINTS: Record<ExamSize, Blueprint> = {
  quick: { grammar: 5, correctionBroken: 2, correctionClean: 2, vocabulary: 4, write: 1, transcribe: 1, pinyin: 1, variety: 2, constraint: ['A1'], conduct: 1, conductTasks: 0, debriefPlanted: 1, debriefClean: 1, vision: 1 },
  // Half of every levelled part is intermediate (B1–B2): 16 of 32 drills, 10 of 20 fixes, 6 of 12
  // "leave alone" sentences, 2 of 4 texts, 3 of 6 role-plays, 2 of 4 planted debriefs, 1 of 2 clean ones.
  full: { grammar: 32, correctionBroken: 20, correctionClean: 12, vocabulary: 32, write: 2, transcribe: 6, pinyin: 3, variety: 6, constraint: ['A1', 'A2', 'B1', 'B1'], conduct: 3, conductTasks: 3, debriefPlanted: 4, debriefClean: 2, vision: 3 },
};

export interface BuildOptions {
  size?: ExamSize;
  seed?: string;
  sections?: readonly SectionId[];
  /** The scripted learner's conversations for this language: the full exam then includes the conversation test. */
  conversations?: ConversationFile;
}

export function assembleExam(bank: Bank, options: BuildOptions = {}): Exam {
  const lang = bank.lang;
  const size = options.size ?? 'quick';
  const seed = options.seed ?? PAPER_SEED;
  const plan = BLUEPRINTS[size];
  const rng = (section: string) => createRng(`${seed}|${lang}|${size}|${section}`);
  const latin = LANGUAGES[lang].script === 'latin';

  const items: ExamItem[] = [];
  // Structured calls first: they also warm a local model up before anything is timed.
  items.push(...structureItems(bank, size, rng('structure')));
  items.push(...writeItems(lang, plan.write, rng('write'), bank.latinWords));
  // Latin-script languages have no script section; they get one more grammar drill instead (quick).
  items.push(...grammarItems(bank, plan.grammar + (latin && size === 'quick' ? 1 : 0), rng('grammar')));
  items.push(...vocabularyItems(bank, plan.vocabulary, rng('vocabulary')));

  const debrief = planDebrief(bank, plan.debriefPlanted, plan.debriefClean, rng('debrief'));
  items.push(...correctionItems(bank, plan.correctionBroken, plan.correctionClean, rng('correction'), debrief.usedWrong));

  if (lang === 'zh') items.push(...pinyinItems(bank, plan.pinyin, rng('pinyin')));
  if (lang === 'hi' || lang === 'bn') items.push(...transcribeItems(bank, plan.transcribe, rng('transcribe')));
  if (lang === 'ar') {
    items.push(...varietyItems(lang, plan.variety, rng('variety')));
    if (size === 'full') items.push(...transcribeItems(bank, Math.ceil(plan.transcribe / 2), rng('transcribe')));
  }

  if (bank.lexicon.length >= 400) items.push(...constraintItems(bank, plan.constraint.map((level) => CONSTRAINT_SPECS[level]), rng('constraint')));
  items.push(...conductItems(lang, plan.conduct, rng('conduct'), bank.latinWords));
  if (plan.conductTasks) items.push(...taskItems(bank, plan.conductTasks, rng('tasks')));
  items.push(...debriefItems(bank, debrief));
  items.push(...visionItems(bank, plan.vision, rng('vision')));
  // Last, and only in the full exam: whole conversations through the real tutor.
  if (size === 'full' && options.conversations) items.push(...conversationExamItems(bank, options.conversations));

  const wanted = options.sections ? new Set(options.sections) : null;
  return { version: EXAM_VERSION, lang, size, seed, items: wanted ? items.filter((item) => wanted.has(item.section)) : items };
}

export async function buildExam(lang: LangCode, deps: Pick<ExamDeps, 'content' | 'tools' | 'conversation'>, options: BuildOptions = {}): Promise<Exam> {
  const bank = await loadBank(lang, deps.content, deps.tools);
  const conversations = options.conversations ?? deps.conversation?.scripts(lang);
  return assembleExam(bank, { ...options, ...(conversations ? { conversations } : {}) });
}

/** Rough size of an exam: items and model calls (a failed coverage check adds a repair call). */
export function estimate(exam: Exam): { items: number; calls: number } {
  return { items: exam.items.length, calls: exam.items.reduce((n, item) => n + item.calls, 0) };
}
