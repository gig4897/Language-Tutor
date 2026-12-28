/**
 * Activities: the units of the continuous stream.
 *
 * There are no chapters, units or levels. The engine (src/engine) looks at the learner model
 * and emits ONE ActivityPlan at a time — whatever best serves strand balance, due reviews and
 * the learner's level right now. The tutor brain (src/tutor) turns a plan into content using
 * whatever model is connected (or deterministic fallbacks when none is), and the UI renders it.
 *
 *   engine.nextActivity(state) → ActivityPlan → tutor.realise(plan) → ActivityContent → UI
 *   UI → LearnEvents → event log → engine reducers → new state → next plan …
 */
import type { CultureNote, GrammarPoint, ImageAsset, LexEntry, ScriptUnit, SlangEntry, SoundContrast, TaskScenario, Text } from './content';
import type { LangCode } from './languages';
import type { ItemState, LearnerError, ProductionMeasures, PromptKind, Skill, Strand } from './learner';

export const ACTIVITY_KINDS = [
  'review', // language · spaced retrieval of due items, sentence-embedded, interleaved
  'script', // language · script & sound bootstrap (new symbols + recognition/trace)
  'perception', // language · high-variability phonetic training on one contrast
  'story', // input    · graded micro-text / dialogue with audio and comprehension questions
  'culture', // input    · a sourced culture/geography/slang snippet as reading+listening
  'task', // output   · role-play / information-gap with a real-world goal
  'feedback', // language · after a task: ≤3 of the learner's errors, prompt → note → retry
  'retell', // fluency  · timed retell or repeat-the-task-faster on known material
  'shadow', // fluency  · listen-and-repeat on fully known sentences
  'speedread', // fluency  · timed reading of 99–100 % known text
  'checkpoint', // retired: never planned (no set exams); kept so old logs and packs still parse
] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export const KIND_STRAND: Record<ActivityKind, Strand | null> = {
  review: 'language',
  script: 'language',
  perception: 'language',
  story: 'input',
  culture: 'input',
  task: 'output',
  feedback: 'language',
  retell: 'fluency',
  shadow: 'fluency',
  speedread: 'fluency',
  checkpoint: null,
};

/** What the engine decided the learner should do next, and with which material. */
export interface ActivityPlan {
  id: string;
  kind: ActivityKind;
  strand: Strand | null;
  lang: LangCode;
  /** Why this was chosen — shown subtly in the UI ("Balancing listening", "12 words due"). */
  reason: string;
  estMinutes: number;
  /** Learner's overall level on the ability scale when planned (A1 = 1 … C2 = 6). */
  level: number;
  /** Items to recycle (due or nearly due) — weave these into generated content. */
  reviewItemIds: string[];
  /** Items to introduce (frequency-first, plus the learner's own captures and lookups). */
  newItemIds: string[];
  /** Constraints the generated text must satisfy; verified by the coverage checker. */
  constraints: {
    /** Share of running tokens that must be known: [0.95, 0.98] for input, [0.99, 1] for fluency. */
    coverage: [number, number];
    /**
     * The most never-met words a text may PRESENT as new to learn (rule 3). Words beyond the cap
     * that the text cannot avoid are glossed on tap but not presented or scheduled as new.
     */
    maxNewItems: number;
    /** Upper bound on sentences, for micro-texts (below A1: two). Absent = no bound beyond length. */
    maxSentences?: number;
    /** Target length in tokens (words; characters for zh). */
    lengthTokens: number;
    /** Show romanisation by default (early beginners) or only on tap. */
    romanization: 'shown' | 'on-tap' | 'off';
    /** Arabic: fully vowelled / partially / unvowelled text. */
    vowelling?: 'full' | 'partial' | 'none';
    /** Language the tutor uses for explanations: English up to B1, then the target language. */
    metaLanguage: 'en' | 'target';
  };
  /** Content seeds chosen by the engine from the packs (ids). */
  seed: {
    taskId?: string;
    /** Which variation of the task to play (TaskScenario.variations[].id); absent = the base scenario. */
    variationId?: string;
    cultureId?: string;
    slangId?: string;
    grammarIds?: string[];
    scriptIds?: string[];
    soundId?: string;
    /** For retell / repeat / feedback: the activity this one builds on. */
    previousActivityId?: string;
    /** Errors to work on (feedback). */
    errorIds?: string[];
    /** Learner interests to steer topic choice. */
    interests?: string[];
  };
  /** False if the activity can run from packs alone (no model connected). */
  needsModel: boolean;
  /** Skills this activity will produce evidence for. */
  skills: Skill[];
}

/** Compact picture of the learner handed to the model so it can pitch its language. */
export interface LearnerContext {
  lang: LangCode;
  level: number;
  cefrLabel: string;
  /** The learner's stated reason for learning and interests. */
  reason: string;
  interests: string[];
  /**
   * How to describe the learner's vocabulary to the model without listing thousands of words:
   * "knows roughly the N most frequent words" plus explicit extras and gaps.
   */
  knownTopRank: number;
  /** Known words outside the top-rank band (captures, lookups, topical words). */
  knownExtra: string[];
  /** Words inside the band the learner does NOT yet know. */
  unknownInBand: string[];
  /** Grammar the learner has met (ids), so the model stays inside it. */
  grammarSeen: string[];
  recentErrors: LearnerError[];
}

/* ───────────────────────────── realised content ──────────────────────────── */

/** A token of target-language text, resolved against the lexicon. */
export interface TextToken {
  surface: string;
  /** False for punctuation and whitespace. */
  isWord: boolean;
  /** Matched lexical item id(s), best first; empty if unknown to the packs. */
  itemIds: string[];
  rom?: string;
  /** Gloss to show on tap. */
  gloss?: string;
  /** Known to the learner (per the learner model) when the text was prepared. */
  known: boolean;
  /** One of the plan's new items, pre-glossed. */
  isNew: boolean;
  /** Per-item romanisation fading (rule 10); falls back to the plan's setting when absent. */
  romanization?: 'shown' | 'on-tap' | 'off';
}

export interface Sentence {
  text: string;
  rom?: string;
  en: string;
  tokens: TextToken[];
  /** For dialogues. */
  speaker?: string;
  /** Variety label, e.g. 'msa' / 'egy' for Arabic, 'br' / 'pt' for Portuguese. */
  variety?: string;
}

export interface ComprehensionQuestion {
  /** Asked in the target language from A2; in English before that. */
  question: Text;
  /** 3–4 options; the learner picks one. Options are meanings, not word matches. */
  options: Text[];
  answerIndex: number;
  skill: 'listening' | 'reading';
  b: number;
}

export interface ReviewPrompt {
  itemId: string;
  prompt: PromptKind;
  skill: Skill;
  /** The sentence carrying the item; for cloze, `gap` marks the token to hide. */
  sentence: Sentence;
  gapTokenIndex?: number;
  /** Accepted answers (lemma + inflected form as used). */
  answers: string[];
  /** English cue for 'produce' prompts. */
  cue?: string;
  hint?: string;
  item: Pick<ItemState, 'itemId' | 'kind' | 'stage'>;
  /**
   * Present on a FIRST MEETING (rule 3: context first): show the word with its gloss and
   * image or emoji before asking for the easy recall that follows.
   */
  intro?: { text: Text; entry: LexEntry | null; emoji?: string; image?: ImageAsset };
}

export interface StoryContent {
  kind: 'story' | 'culture' | 'speedread';
  title: Text;
  sentences: Sentence[];
  questions: ComprehensionQuestion[];
  /** Achieved known-token coverage, as verified by the coverage checker. */
  coverage: number;
  /** New items introduced, with glosses and (if available) an image or emoji. */
  newItems: Array<{ itemId: string; entry: LexEntry | null; text: Text; emoji?: string; image?: ImageAsset }>;
  culture?: CultureNote;
  slang?: SlangEntry;
  image?: ImageAsset;
  /** Shown under culture/slang content: "As of 2026-11 · source". */
  provenance?: { asOf: string; sources: string[] };
  /** How the text was produced and checked (for honesty in the UI and for diagnostics). */
  verification?: {
    source: 'model' | 'pack';
    attempts: number;
    repaired: boolean;
    /** Coverage before unknown words were glossed. */
    rawCoverage: number;
    extraGlossed: string[];
    droppedLines: number;
    inBand: boolean;
  };
}

export interface ReviewContent {
  kind: 'review';
  prompts: ReviewPrompt[];
}

export interface ScriptContent {
  kind: 'script';
  units: ScriptUnit[];
  /** Recognition / reading / tracing prompts over those units plus earlier ones. */
  prompts: Array<{
    unitId: string;
    prompt: 'recognize' | 'listen' | 'read-aloud' | 'trace';
    /** What is shown or played. */
    stimulus: Text;
    options?: string[];
    answer: string;
  }>;
}

export interface PerceptionContent {
  kind: 'perception';
  contrast: SoundContrast;
  /** Each trial plays one word (in a varying voice) and asks which of the pair it was. */
  trials: Array<{ play: Text; options: [Text, Text]; answerIndex: 0 | 1; /** Voice index to speak it with. */ voice?: number }>;
}

export interface TaskContent {
  kind: 'task';
  /** The scenario as it is played this time: a variation's twist, facts and goal are merged in. */
  scenario: TaskScenario;
  /** The variation being played, if any — recorded so the engine does not serve it again soon. */
  variationId?: string;
  /** The twist in plain English, for the briefing ("This time: …"). */
  twist?: string;
  image?: ImageAsset;
  /** Tutor's opening line, in character. */
  opening: Sentence;
  /** System prompt for the live conversation (built by the tutor brain; opaque to the UI). */
  systemPrompt: string;
  /** Turn budget; the task ends when the goal is met or the budget runs out. */
  maxTurns: number;
}

export interface FeedbackContent {
  kind: 'feedback';
  items: Array<{
    error: LearnerError;
    /** 'prompt' = elicit self-repair first; 'model' = show the correct form, then retry. */
    move: 'prompt' | 'model';
    /** The elicitation or metalinguistic clue. */
    clue: string;
    grammar?: GrammarPoint;
    retry: ReviewPrompt;
  }>;
}

export interface FluencyContent {
  kind: 'retell' | 'shadow';
  /** What to retell or shadow — always material the learner has already worked through. */
  sentences: Sentence[];
  /** Time allowed, seconds (retell: shrinking 4/3/2-style rounds). */
  rounds: number[];
  prompt: Text;
}

export interface CheckpointContent {
  kind: 'checkpoint';
  /** Yes/no vocabulary test: real words sampled across frequency bands + pseudowords. */
  vocab: Array<{ text: string; rom?: string; real: boolean; rank?: number; itemId?: string }>;
  imitation: Array<{ text: string; rom?: string; en: string; b: number }>;
  speakingPrompt: Text;
}

export type ActivityContent =
  | StoryContent
  | ReviewContent
  | ScriptContent
  | PerceptionContent
  | TaskContent
  | FeedbackContent
  | FluencyContent
  | CheckpointContent;

/** One turn of a live task conversation, after the tutor brain has processed it. */
export interface TaskTurnResult {
  /** The tutor character's reply. */
  reply: Sentence;
  /** Whether the goal has now been met. */
  goalMet: boolean;
  /** Which success criteria are satisfied so far. */
  criteriaMet: boolean[];
  /**
   * At most one in-flow correction, only if meaning was blocked or a target item was missed.
   * Everything else is held for the post-task feedback activity.
   */
  inflow?: { recast: string; note?: string };
}

/** Result of analysing a finished task transcript. */
export interface TaskDebrief {
  goalMet: boolean;
  /** Up to 3 errors worth working on, most useful first. */
  errors: Array<Omit<LearnerError, 'id' | 'ts' | 'repaired'>>;
  /** Rubric level of the learner's production on the ability scale, and grader agreement. */
  level: number;
  confidence: number;
  /** One sentence of specific, honest praise (competence feedback, not cheerleading). */
  wentWell: string;
  /** Objective measures of the learner's side of the conversation, computed deterministically. */
  measures: ProductionMeasures;
  /** The debrief's final judgement of each success criterion (it overrides the live tracker). */
  criteriaMet?: boolean[];
}

/** Result of a camera capture. */
export interface LensResult {
  mode: 'text' | 'object';
  /** Text mode: lines read from the image with translations. */
  lines?: Sentence[];
  /** Object mode: what the thing is called. */
  object?: {
    label: Text;
    /** Article / gender / measure word as it should be learned. */
    withArticle?: string;
    example: Sentence;
    /** Model's confidence 0..1; below 0.6 the UI asks "Is this a …?" */
    confidence: number;
    alternatives: Text[];
  };
  /** Items worth adding to the learner model, each resolved against the dictionary. */
  candidates: Array<{ itemId: string; text: Text; entry: LexEntry | null; alreadyKnown: boolean }>;
  /** Which engine produced this — shown so the learner knows how far to trust it. */
  via: 'vision-model' | 'ocr-fallback';
}
