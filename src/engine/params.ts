/**
 * Every tunable number in the learning engine, in one place.
 *
 * Each value is tagged:
 *   [brief]   — fixed by the research brief / product rules in docs/PLAN.md (rule number given)
 *   [library] — a default of the FSRS-6 model shipped with ts-fsrs
 *   [design]  — a design choice made here; change it only together with the tests
 *
 * Nothing in src/engine hard-codes a number that is not in this file.
 */
import type { Skill, Strand } from '@/contracts/learner';
import type { ActivityKind } from '@/contracts/activity';

export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;

/* ─────────────────────────────── memory (FSRS) ─────────────────────────────── */

/** [brief] Rule 5: desired retention for scheduling. */
export const DESIRED_RETENTION = 0.9;
/** [brief] Rule 5: relaxed retention when reviews take too much of the learner's time. */
export const RELAXED_RETENTION = 0.85;
/** [brief] Rule 5: share of active time spent on reviews above which retention is relaxed. */
export const REVIEW_LOAD_THRESHOLD = 0.25;
/** [design] Minimum active time in the trailing window before the review-load rule can trigger. */
export const REVIEW_LOAD_MIN_WINDOW_MS = 30 * MINUTE_MS;
/**
 * [design] Reviews closer together than this many days are "same sitting": FSRS-6's short-term
 * formula is used (elapsed = 0) instead of the long-term one. Longer gaps use fractional days.
 */
export const SAME_SITTING_DAYS = 0.5;
/** [library] FSRS default relearning step: a failed item comes back after 10 minutes. */
export const RELEARN_DELAY_MS = 10 * MINUTE_MS;
/** [design] Shortest interval after a successful review. */
export const MIN_INTERVAL_DAYS = 4 / 24;
/** [design] Longest interval. Language items should resurface at least once a year. */
export const MAX_INTERVAL_DAYS = 365;
/**
 * [design] Meeting an item in input without looking it up postpones its next review to at
 * least this fraction of its current interval after the meeting. It never changes stability:
 * an encounter is weak evidence, a review is the real test.
 */
export const ENCOUNTER_DEFER_FRACTION = 0.25;
/**
 * [design] Such a meeting also counts as a successful (recognition-level) retrieval for the
 * question "could they recall this now?": retrievability is counted from the meeting. Stability
 * only ever grows through a real review. This is what lets reading win back, after time away,
 * the words the learner turns out still to know.
 */
export const ENCOUNTER_REFRESHES_RETRIEVABILITY = true;

/* ─────────────────────────────────── stages ────────────────────────────────── */

/** [brief] Rule 3: "known" needs about ten spaced encounters … */
export const KNOWN_MIN_CREDITS = 10;
/** [design] Two meetings count as separate ("spaced") only if at least this far apart. */
export const SPACED_GAP_MS = 8 * HOUR_MS;
/**
 * [design] A successful, unassisted, spaced recall counts double towards the ten: retrieval
 * is the stronger learning event (testing effect), a passive meeting the weaker one.
 */
export const RECALL_CREDIT = 2;
/** [brief] Rule 3: … including successful recall. [design] We ask for two, not one. */
export const KNOWN_MIN_RECALLS = 2;
/** [design] … and a stable memory: FSRS stability of three weeks (Anki's "mature" convention). */
export const KNOWN_MIN_STABILITY_DAYS = 21;

/* ─────────────────────────────── pKnown / isKnown ──────────────────────────── */

/** [brief] Contract: isKnown ⇔ pKnown ≥ 0.85. This is what the coverage checker counts. */
export const KNOWN_THRESHOLD = 0.85;
/** [design] Ceiling on pKnown after negative evidence (failed review or lookup) until the next unassisted success. */
export const P_CAP_DOUBT = 0.5;
/** [design] Ceiling while an item has never been answered correctly without help. Below the threshold on purpose. */
export const P_CAP_UNVERIFIED = 0.8;
/** [design] Ceiling for never-reviewed items the learner looked up or captured: they told us they did not know it. */
export const P_CAP_LOOKED_UP = 0.3;

/* ────────────────────────────────── abilities ──────────────────────────────── */

/** [design] Logistic slope on the CEFR scale (1.7 ≈ normal-ogive scaling): one level above an item ⇒ P ≈ 0.85. */
export const ABILITY_SLOPE = 1.7;
/** [brief] θ starts at 0 (pre-A1) with a wide σ. [design] The width. */
export const SIGMA_INITIAL = 1.0;
/** [design] σ never shrinks below this, so the estimate stays responsive. */
export const SIGMA_MIN = 0.12;
/** [design] σ never widens beyond this. */
export const SIGMA_MAX = 1.0;
/**
 * [design] Variance added to σ² per day since a skill was last scored. Not having measured is
 * not a loss: θ never moves with the calendar. But it is a reason to be less sure, so the band
 * widens — and the first answers after a long gap move the estimate further than the same
 * answers would in the middle of steady study (six weeks: σ 0.25 → 0.35, about twice the gain).
 */
export const SIGMA_DRIFT_PER_DAY = 0.0015;
/** [design] Largest move of θ from a single observation. */
export const MAX_THETA_STEP = 0.4;
/**
 * [design] When the answers keep surprising us in the same direction, the estimate is wrong,
 * not unlucky — a learner who placed themselves too high, one who said nothing and knows a
 * lot, one who has come back rusty. Each skill keeps a running tally of surprise in each
 * direction (a CUSUM of the standardised residual, less STREAK_SLACK per answer so that
 * ordinary luck drains away). When a tally passes STREAK_LIMIT the skill's variance is widened
 * by STREAK_WIDEN, so the next answers move the estimate further. Measured in simulation
 * (measured.test.ts): a learner who claims B1 and answers like A1 is within half a level after
 * 26 scored answers instead of 60; one who claims nothing and answers like B1 after 67, where
 * without this they were still a level short after twelve days.
 */
export const STREAK_SLACK = 0.4;
export const STREAK_LIMIT = 4;
export const STREAK_WIDEN = 1.5;
/**
 * [design] A skill with little evidence of its own borrows from its sibling (listening ↔
 * reading, speaking ↔ writing), so a learner who never uses the microphone or audio still gets
 * a meaningful score. The borrowed value sits CROSS_SKILL_LAG below the sibling ("unverified
 * skills are assumed a little behind") with extra uncertainty CROSS_SKILL_SD. The borrowed
 * share is K / (n + K), scaled by how much more evidence the sibling has.
 */
export const CROSS_SKILL_K = 3;
export const CROSS_SKILL_LAG = 0.2;
export const CROSS_SKILL_SD = 0.4;
/** [brief] Scale: 0 … 6 (C2). */
export const THETA_MIN = 0;
export const THETA_MAX = 6;

/**
 * [design] A scheduled review is not an IRT observation. The scheduler holds review success near
 * 90 % whatever the learner's level, so reading each outcome against "ability minus difficulty"
 * was tried and measured in simulation: the score drifted to the difficulty of whatever words
 * were under review. Reviews are scored another way, as STATE rather than as a stream — which
 * words the learner can currently recall (see "scored recall" below). Evidence events with
 * origin 'review' in old logs are ignored.
 */
/** [design] Chance level of comprehension questions (3–4 options); modelled as a guessing floor. */
export const COMPREHENSION_GUESS = 0.3;

/**
 * [design] Evidence weights. Answers to questions about a text are the main evidence for
 * reading and listening now that there are no set exams (0.35 while checkpoints carried more).
 */
export const W_COMPREHENSION = 0.5;
/** [design] Reaching (or missing) a task's real-world goal, for the productive skill used. */
export const W_TASK_GOAL = 0.5;
/** [design] … and for the receptive skill needed to follow the other speaker. */
export const W_TASK_GOAL_RECEPTIVE = 0.25;
export const W_PLACEMENT_PROBE = 0.8;
/** [design] Share of the vocabulary-probe weight credited to each skill (it is a written test). */
export const PLACEMENT_PROBE_SKILL_SHARE: Record<Skill, number> = {
  reading: 1,
  listening: 0.5,
  writing: 0.3,
  speaking: 0.3,
};

/** [design] Self-report anchors: how many "half right at level b" observations, and their weight. */
export const PLACEMENT_ANCHOR_EVENTS = 8;
export const PLACEMENT_ANCHOR_WEIGHT = 1;
/** [design] Self-report cannot make us surer than this (people over- and under-rate themselves). */
export const PLACEMENT_SIGMA_FLOOR = 0.5;
/**
 * [design] What a self-report stands for: the level ACHIEVED ("I am A2" = 2.0), not the midpoint
 * of working towards it. The anchors stop about 7 % short of it, which is the discount.
 */
export const PLACEMENT_LEVEL: Record<string, number> = { A1: 1, A2: 2, B1: 3, B2: 4, C1: 5, C2: 6 };
/** [design] Productive skills usually trail receptive ones; a self-reported level is discounted by this for speaking/writing. */
export const PLACEMENT_PRODUCTIVE_LAG = 0.3;
/** [design] Vocabulary probe: number of words, and staircase steps as ratios of rank (natural-log units: 0.8 ≈ ×2.2, 0.2 ≈ ×1.2). */
export const PLACEMENT_PROBE_ITEMS = 12;
export const PLACEMENT_PROBE_FIRST_STEP = 0.8;
export const PLACEMENT_PROBE_MIN_STEP = 0.2;
/** [design] A probe answer may move the placement by up to a whole level (in-flow evidence: MAX_THETA_STEP). */
export const PLACEMENT_PROBE_MAX_STEP = 1;

/** [design] Rubric-scored production: SD of a single two-pass rubric grade with full agreement. */
export const PRODUCTION_NOISE_SD = 0.8;
/** [design] Tokens of learner production needed for a rubric grade to count in full. */
export const PRODUCTION_FULL_TOKENS = 40;
/** [design] Below this many tokens there is nothing to grade. */
export const PRODUCTION_MIN_TOKENS = 3;
/**
 * [design] Objective ceilings on a rubric level, so a lenient model cannot inflate the score:
 * you cannot demonstrate more than `1 + log2(tokens / 5)` levels in a short sample, nor a high
 * level at a high error rate. Pairs are [errors per 100 tokens at or above, ceiling].
 */
export const PRODUCTION_TOKEN_CEILING_BASE = 5;
export const PRODUCTION_ERROR_CEILINGS: Array<[errorsPer100: number, ceiling: number]> = [
  [30, 1.5],
  [20, 2.5],
  [12, 3.5],
  [6, 4.5],
];

/* ────────────────────────────────── fluency ────────────────────────────────── */

/** [brief] PLAN §4: headline weights favour oral skills. */
export const HEADLINE_WEIGHTS: Record<Skill, number> = {
  listening: 0.3,
  speaking: 0.3,
  reading: 0.2,
  writing: 0.2,
};
/* ───────────────── scored recall: what the learner can demonstrably recall ───────────────── */

/**
 * [brief] Owner decision: fluency is measured by scoring the learner while they learn, never by
 * the calendar and never by set exams. Reviews are the most frequent scoring there is, and they
 * are scored as state:
 *
 *   - a recall attempt is a RETENTION TEST when it comes at least RETENTION_TEST_GAP_MS after
 *     the learner last met the item. Sooner than that it is practice (short-term memory), and
 *     changes nothing;
 *   - an item is HELD when its latest retention test was passed without help, and not held once
 *     one is failed — until the next one is passed;
 *   - every held item counts once, as the level one more word is worth at the learner's
 *     vocabulary size (the vocabulary → level mapping in vocabulary.ts).
 *
 * So repeating cards that are already held changes nothing, a word's tenth success counts no
 * more than its first, a lapse lowers the estimate by exactly what holding the word had added,
 * and passing it again gives exactly that back. FSRS still decides WHEN an item is reviewed,
 * and `pKnown` still predicts memory to choose material; neither enters the score.
 */
export const RETENTION_TEST_GAP_MS = 8 * HOUR_MS;
/**
 * [design] What one held item is worth, in words, and which skills it counts towards. Words,
 * phrases, grammar points and slang count as one word for every skill. A script unit or a sound
 * contrast is half a word, for the skills it serves: knowing the letters is the first step of
 * reading and writing, telling two sounds apart of listening.
 */
export const RECALL_WORTH: Record<
  'lex' | 'gram' | 'script' | 'sound' | 'chunk' | 'slang',
  { words: number; skills: readonly Skill[] }
> = {
  lex: { words: 1, skills: ['listening', 'speaking', 'reading', 'writing'] },
  chunk: { words: 1, skills: ['listening', 'speaking', 'reading', 'writing'] },
  slang: { words: 1, skills: ['listening', 'speaking', 'reading', 'writing'] },
  gram: { words: 1, skills: ['listening', 'speaking', 'reading', 'writing'] },
  script: { words: 0.5, skills: ['reading', 'writing'] },
  sound: { words: 0.5, skills: ['listening'] },
};
/**
 * [design] A retention test also makes the skill it was taken in (typed, heard, said) a little
 * better measured: it adds this much information (1/σ²). Recall of single items cannot make us
 * surer of a skill than RECALL_SIGMA_FLOOR — only answers about connected language can — and
 * it does not count towards the skill's evidence `n`, which decides how much a skill borrows
 * from its sibling: a learner who types every recall has still never been heard speaking.
 */
export const RECALL_TEST_INFO = 0.05;
export const RECALL_SIGMA_FLOOR = 0.35;

/* ───────────────────── vocabulary the learner brought with them ───────────── */

/**
 * [design] Steepness of word knowledge against frequency: a learner whose vocabulary is N words
 * knows the word of rank r with probability 1 / (1 + (r / N)^γ). γ = 2.5 puts the top tenth of
 * their range above 99 %, the word at rank N/2 at 85 % and the word at rank N at 50 %.
 */
export const LEXICAL_GAMMA = 2.5;
/** [design] Caution: untracked words are judged at this many σ below the vocabulary estimate. */
export const LEXICAL_CAUTION_Z = 0.5;
/** [design] Bounds on how sharply one word-level observation discriminates (per level). */
export const LEXICAL_SLOPE_MIN = 1;
export const LEXICAL_SLOPE_MAX = 4;
/** [design] A lookup (or capture) of a word we had assumed known: weight of that correction. */
export const W_LOOKUP_WORD = 0.4;
/** [design] A hard word read without a lookup in a text whose questions were all answered correctly. */
export const W_READ_WORD = 0.2;
/** [design] How many of a text's hardest assumed-known words are recorded as read without a lookup. */
export const READ_EVIDENCE_WORDS = 5;
/** [design] Width of the confidence band in standard errors (1.28 ≈ an 80 % band). */
export const BAND_Z = 1.28;
/** [design] hours-to-next-level: minimum study hours and minimum progress rate (points / hour) before we say anything. */
export const RATE_MIN_HOURS = 5;
export const RATE_RECENT_HOURS = 10;
export const RATE_MIN_POINTS_PER_HOUR = 0.05;
/** [design] The range is widened by these factors around the fastest / slowest observed rate. */
export const RATE_RANGE_WIDEN: [lo: number, hi: number] = [0.8, 1.25];
export const RATE_MAX_HOURS = 5000;
/** [design] Vocabulary estimate (old logs only: a checkpoint's yes/no test): its relative error, and how fast its weight fades as study goes on. */
export const VOCAB_CHECKPOINT_REL_ERROR = 0.25;
export const VOCAB_CHECKPOINT_FADE_MS = 10 * HOUR_MS;
/** [design] Without a checkpoint, the model's vocabulary estimate is shown only once the receptive σ is below this. */
export const VOCAB_MODEL_MAX_SIGMA = 0.45;
/** [design] Activity time per event is clamped to this (guards against a timer left running). */
export const MAX_ACTIVITY_MS = 2 * HOUR_MS;

/* ─────────────────────────── strands, week, checkpoints ────────────────────── */

/** [brief] Rule 1: rolling 7 days. */
export const STRAND_WINDOW_MS = 7 * DAY_MS;
/** [brief] Rule 1: 25 % each. */
export const STRAND_TARGETS: Record<Strand, number> = {
  input: 0.25,
  output: 0.25,
  language: 0.25,
  fluency: 0.25,
};
/**
 * [design] Targets during the first ~10 hours. Script-bootstrap languages spend more on
 * language-focused work (script + sounds), inside rule 1's 40 % allowance; all stay within 25 ± 10.
 */
export const STRAND_TARGETS_BOOTSTRAP_SCRIPT: Record<Strand, number> = {
  input: 0.25,
  output: 0.21,
  language: 0.32,
  fluency: 0.22,
};
export const STRAND_TARGETS_BOOTSTRAP_LATIN: Record<Strand, number> = {
  input: 0.27,
  output: 0.23,
  language: 0.27,
  fluency: 0.23,
};
/** [brief] Rule 1: language-focused cap, and the cap during the first ~10 hours. */
export const LANGUAGE_CAP = 0.3;
export const LANGUAGE_CAP_BOOTSTRAP = 0.4;
/** [brief] Rules 1, 9: "the first ~10 hours". */
export const BOOTSTRAP_MS = 10 * HOUR_MS;
/**
 * [design] The bootstrap targets and cap fade into the standard ones over the last hours of the
 * bootstrap, so the 7-day window is already close to 25 % / 30 % when the allowance ends.
 */
export const BOOTSTRAP_TAPER_MS = 4 * HOUR_MS;
/** [design] Language-focused work is held back this far below the cap, to absorb drift as old days leave the window. */
export const LANGUAGE_CAP_MARGIN = 0.02;
/**
 * [design] With no model connected only two strands can run (language-focused and fluency), so
 * 25 % each is out of reach. They are then balanced against each other, and language-focused
 * work is capped at this share of the two.
 */
export const LANGUAGE_CAP_NO_MODEL = 0.6;
/** [design] Tie-break order when strands are equally needed (context first). */
export const STRAND_ORDER: Strand[] = ['input', 'output', 'language', 'fluency'];

/**
 * [brief] There are no set exams: the engine never plans a checkpoint. Logs from before that
 * decision still hold them, and are read as ordinary evidence.
 * [design] A yes/no vocabulary test in which more than this share of pseudowords was claimed
 * says nothing about vocabulary size.
 */
export const CHECKPOINT_MAX_FALSE_ALARMS = 0.5;

/**
 * [design] Forgiving weekly goal: default days (the same 5 that onboarding writes), bounds
 * (contract: 3..7), and what counts as a study day.
 */
export const DEFAULT_WEEKLY_GOAL_DAYS = 5;
export const WEEKLY_GOAL_MIN = 3;
export const WEEKLY_GOAL_MAX = 7;
export const STUDY_DAY_MIN_MS = MINUTE_MS;

/* ────────────────────────────────── selector ───────────────────────────────── */

/** [design] Pseudo-time (ms) pulling observed strand shares towards their targets while there is little data. */
export const SHARE_PRIOR_MS = 10 * MINUTE_MS;
/** [design] The cap is checked against the share the plan would produce once the window holds this much time. */
export const CAP_PROJECTION_MIN_MS = 30 * MINUTE_MS;
/** [design] Activities closer together than this belong to one sitting. */
export const SESSION_GAP_MS = 30 * MINUTE_MS;
/**
 * [design] Coming back after this long, the first thing in the sitting is a review of what is
 * overdue — before new script, sounds or texts. It is what a returning learner needs most, and
 * it is how the score finds out where they stand: by asking, never by assuming. (Choosing
 * material may look at the calendar; the score may not.)
 */
export const RETURN_AFTER_MS = 7 * DAY_MS;
/** [brief] Rule 6: a task every session. [design] Forced once the sitting has this many activities without one. */
export const TASK_FORCE_AFTER_ACTIVITIES = 2;
/** [design] … or when the learner has this little time left. */
export const TASK_FORCE_MINUTES_LEFT = 9;
/** [brief] Rule 9: perception drills in every sitting of the first ~10 hours. [design] Forced once the sitting has this many activities without one. */
export const PERCEPTION_FORCE_AFTER_ACTIVITIES = 4;
/** [design] Soft preference for not serving the strand / kind that was just served. */
export const REPEAT_STRAND_PENALTY = 0.04;
export const REPEAT_KIND_PENALTY = 1;
/** [design] Extra pull towards the language strand per due item (capped), so a backlog gets cleared. */
export const DUE_URGENCY_PER_ITEM = 0.002;
export const DUE_URGENCY_MAX = 0.03;

/** [design] Review batch size and seconds per review prompt. */
export const REVIEW_BATCH = 12;
export const REVIEW_SECONDS_PER_ITEM = 15;
/** [design] Without a model there are no stories, so new words are introduced inside reviews, this many at a time. */
export const NEW_PER_REVIEW = 4;
/** [design] New items per input text before throttling. */
export const NEW_ITEMS_BASE = 6;
/** [design] Share of a text's tokens that may be new, glossed items. */
export const NEW_ITEMS_PER_TOKEN = 0.08;
/** [design] Young items (not yet stable for a week) at which new-item intake reaches zero. */
export const BACKLOG_LIMIT = 80;
export const YOUNG_STABILITY_DAYS = 7;
/** [design] Due items above which no new items are introduced at all. */
export const DUE_HARD_LIMIT = 45;
/** [design] Items woven into a text for recycling. */
export const RECYCLE_MAX = 8;
/** [design] Items "nearly due" within this horizon are eligible for recycling in input. */
export const NEARLY_DUE_MS = 2 * DAY_MS;

/** [design] Script: new symbols per activity, and how many not-yet-recalled symbols may be outstanding. */
export const SCRIPT_NEW_PER_ACTIVITY = 5;
export const SCRIPT_BACKLOG_LIMIT = 12;
export const SCRIPT_REVIEW_MAX = 10;
/** [design] Chunks per text during / after the first ~10 hours; grammar points in flight. */
export const CHUNKS_PER_TEXT_BOOTSTRAP = 2;
export const CHUNKS_PER_TEXT = 1;
export const GRAMMAR_IN_FLIGHT = 3;
/** [design] Every n-th input activity is a culture note; every n-th of those may carry slang. */
export const CULTURE_EVERY = 3;
export const SLANG_EVERY = 3;
/** [brief] Slang "from A2". */
export const SLANG_MIN_LEVEL = 2;
/** [brief] Rule 14: offensiveness 3 is never taught; 2 only receptively. */
export const SLANG_MAX_OFFENSIVENESS = 2;
export const SLANG_PRODUCTIVE_MAX_OFFENSIVENESS = 1;
/** [design] A task may be repeated (fluency strand) once it is at least this old … and material older than this is not reused. */
export const FLUENCY_MATERIAL_MAX_AGE_MS = 14 * DAY_MS;
/** [design] With a model, fluency work needs this many items the learner knows (or recent material to reuse). */
export const FLUENCY_MIN_KNOWN = 8;
/**
 * [design] With no model, fluency work is built from the packs' example sentences, so it needs
 * this many different ones in which EVERY word is known. The tutor cannot build a speed read
 * from fewer than 2, nor ask a question about one with fewer than 3; 8 leaves a margin and
 * fills a beginner's 30-word text. Counting known words instead does not work: measured on the
 * real packs, the 8 commonest words give 0 to 5 such sentences. Eight take the 20 commonest
 * words in most of the languages, and between 20 and 40 in Hindi and Arabic.
 */
export const FLUENCY_MIN_SENTENCES = 8;
/** [design] How far above the learner a task is ideally pitched. */
export const TASK_STRETCH = 0.3;
/**
 * [brief] A task is never served more than about half a level above the learner. Measured from
 * the learner's level to the task's difficulty (`cefrToB`: the midpoint of working towards its
 * CEFR level). 0.6 rather than 0.5 so that someone starting from nothing can be given an A1 task.
 */
export const TASK_MAX_ABOVE = 0.6;
/** [brief] 'personal' conversations get a regular share from A2 (level ≥ 1): [design] every n-th task. */
export const PERSONAL_EVERY = 3;
export const PERSONAL_MIN_LEVEL = 1;

/** [brief] Rule 2: coverage bands. */
export const COVERAGE_INPUT: [number, number] = [0.95, 0.98];
export const COVERAGE_FLUENCY: [number, number] = [0.99, 1];
/** [design] Carrier sentences and tutor turns should be comprehensible but may be fully known. */
export const COVERAGE_OTHER: [number, number] = [0.95, 1];

/** [design] Text length (tokens) by level: [level, tokens], interpolated. zh counts characters (× this factor). */
export const LENGTH_BY_LEVEL: Array<[level: number, tokens: number]> = [
  [0, 30],
  [1, 60],
  [2, 100],
  [3, 160],
  [4, 240],
  [5, 350],
];
export const ZH_CHARS_PER_WORD = 1.5;
/** [design] Micro-texts during the first ~10 hours. */
export const BOOTSTRAP_MAX_LENGTH = 45;
/**
 * [brief] Below about A1 every real sentence is all-new to the learner, so a reading is a
 * micro-text: at most two short sentences and at most five new words (rule 3). Longer readings
 * are held until the learner knows enough for the coverage rule (rule 2) to mean something.
 */
export const MICRO_BELOW_LEVEL = 1;
export const MICRO_MAX_SENTENCES = 2;
export const MICRO_MAX_NEW = 5;
/** [design] Words in a micro-text: two sentences of up to seven words. */
export const MICRO_LENGTH = 14;
/** [design] New words a micro-text is built around; the rest of the five is room for the words that carry them. */
export const MICRO_NEW_PLANNED = 3;
/** [design] Two short sentences and a question take about this long: more of them fit in a sitting. */
export const MICRO_EST_MINUTES = 2;
/** [design] Just above A1 readings grow from this length to the table's, over half a level. */
export const AFTER_MICRO_LENGTH = 30;
export const AFTER_MICRO_RAMP = 0.5;
/** [design] Key terms a culture reading may present as new. */
export const CULTURE_MAX_NEW = 8;
/** [design] With no model: new words a glossed micro-reading from the packs introduces, and words it recycles. */
export const PACK_READING_NEW = 3;
export const PACK_READING_RECYCLE = 3;
/** [design] … and its length from A1 up: three short sentences. Below A1 it is a micro-text. */
export const PACK_READING_LENGTH = 24;
/**
 * [design] With no model, what is read comes from the packs (a few glossed example sentences, or
 * a culture note read in English with its key terms): short, so the input strand's share of
 * the three strands that can run is smaller than with a model.
 */
export const INPUT_TARGET_NO_MODEL = 0.2;
/** [design] Tutor turn length in a task, and carrier-sentence length in reviews, as a share of text length. */
export const TASK_TURN_LENGTH_SHARE = 0.25;
export const REVIEW_SENTENCE_LENGTH_SHARE = 0.15;

/**
 * [brief] Rule 10: romanisation fades. [design] Text-level default: shown below this level,
 * on tap below the next, then off. Mandarin keeps pinyin on tap for longer (characters are not phonetic).
 */
export const ROMANIZATION_SHOWN_BELOW = 1;
export const ROMANIZATION_ON_TAP_BELOW = 3;
export const ROMANIZATION_ON_TAP_BELOW_ZH = 4;
/** [brief] Rule 10: per item — on tap after ~5 exposures, gone at mastery. */
export const ROMANIZATION_ITEM_EXPOSURES = 5;
/** [design] Arabic vowelling: full below, partial below, then none. */
export const VOWELLING_FULL_BELOW = 1.5;
export const VOWELLING_PARTIAL_BELOW = 3;
/** [brief] Explanations in English up to B1, then in the target language. */
export const META_TARGET_FROM_LEVEL = 3;

/** [design] Default and minimum minutes per activity kind. */
export const EST_MINUTES: Record<ActivityKind, { est: number; min: number }> = {
  review: { est: 3, min: 1 },
  script: { est: 3, min: 2 },
  perception: { est: 3, min: 2 },
  story: { est: 5, min: 3 },
  culture: { est: 4, min: 3 },
  task: { est: 6, min: 4 },
  feedback: { est: 2, min: 1 },
  retell: { est: 4, min: 3 },
  shadow: { est: 3, min: 2 },
  speedread: { est: 3, min: 2 },
  checkpoint: { est: 3, min: 3 },
};

/** [design] Default difficulty (ability scale) of items that carry none. */
export const DEFAULT_B: Record<'lex' | 'gram' | 'script' | 'sound' | 'chunk' | 'slang', number> = {
  lex: 4.5, // not in the core lexicon and no rank ⇒ rarer than the top ~5,000
  gram: 2,
  script: 0.3,
  sound: 0.5,
  chunk: 1,
  slang: 3,
};

/** [design] learnerContext: list sizes and the share of a frequency band that must be known to say "knows the top N". */
export const CONTEXT_BAND_KNOWN_SHARE = 0.9;
export const CONTEXT_MAX_UNKNOWN_IN_BAND = 60;
export const CONTEXT_MAX_KNOWN_EXTRA = 80;
export const CONTEXT_RECENT_ERRORS = 5;

/** [design] How many recent activities the state keeps for the selector. */
export const RECENT_ACTIVITIES_KEPT = 40;
