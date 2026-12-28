/**
 * Builds docs/models/README.md from the result files in docs/models/results (the current
 * ladder only — earlier ladders live in results/archive/<exam version>/ and are used for the
 * "what changed" comparison and for models that could not be re-run), the reading grades in
 * docs/models/judged.json and the hand-written analysis in docs/models/analysis.md.
 *
 * Verdicts are recomputed here from the stored section scores with the CURRENT thresholds, so
 * changing `src/qualify/verdict.ts` updates the table without re-running any model.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LANG_CODES, LANGUAGES } from '../../src/contracts/languages';
import type { LangCode } from '../../src/contracts/languages';
import type { ModelCapabilities } from '../../src/contracts/model';
import { EXAM_VERSION, SECTIONS, THRESHOLDS, UNDER_REVIEW, judge } from '../../src/qualify';
import type { Band, BandSummary, ItemResult, Sample, SectionId, SectionSummary, SpeedSummary, Thresholds } from '../../src/qualify';
import { ARCHIVE_DIR, JUDGED_PATH, README_PATH, RESCORE_PATH, RESULTS_DIR, SNAPSHOT_INFO_PATH, describeContent, hasSnapshot } from './lib';
import type { SnapshotInfo } from './lib';
import { metaOf } from './models';

export interface LangResult {
  size: 'quick' | 'full';
  date: string;
  examVersion: string;
  promptsVersion: string;
  seed: string;
  contentFingerprint: string;
  /** Repository commit the content was frozen at. */
  contentCommit?: string;
  sections: Partial<Record<SectionId, SectionSummary>>;
  /** Sub-scores on basic (A1–A2) and intermediate (B1–B2) material. */
  bands?: Partial<Record<Band, BandSummary>>;
  speed: SpeedSummary | null;
  durationMs: number;
  usage: { requests: number; promptTokens: number; completionTokens: number; reasoningTokens: number };
  /** What the provider reported the requests cost (OpenRouter only). */
  costUsd?: number;
  items: ItemResult[];
  samples: Sample[];
  /** Set when the run stopped early (e.g. the server went away); partial scores are not reported. */
  error?: string;
  /** Sections that were sat again later (against newer content) and merged into this result. */
  resat?: { sections: SectionId[]; date: string; contentFingerprint: string; contentCommit?: string };
  /** Set when the stored replies were re-scored under a later exam version (no model was re-run). */
  rescored?: { from: string; date: string };
}

/** What a change of scoring did to the stored results (docs/models/rescore.json). */
export interface RescoreRecord {
  examVersion: string;
  from: string;
  date: string;
  contentCommit: string | null;
  items: { raised: number; lowered: number; dropped: number };
  bySection: Record<string, { raised: number; lowered: number; dropped: number }>;
  verdicts: Array<{
    slug: string;
    model: string;
    variant?: string;
    endpoint: string;
    lang: LangCode;
    size: 'quick' | 'full';
    before: 'good' | 'marginal' | 'poor';
    after: 'good' | 'marginal' | 'poor';
    scoreBefore: number;
    scoreAfter: number;
  }>;
}

/** The ladder before this one: its results, and the cut-offs its table was published with. */
export interface PreviousLadder {
  examVersion: string;
  files: ModelResultFile[];
  thresholds: Thresholds;
}

/** What the page needs to know beyond the results themselves. */
export interface PageContext {
  /** The frozen content the models sat. */
  snapshot?: SnapshotInfo | null;
  /** The content files as they are now. */
  live?: SnapshotInfo | null;
  rescore?: RescoreRecord | null;
  previous?: PreviousLadder | null;
}

export interface ModelResultFile {
  slug: string;
  model: string;
  endpoint: string;
  label: string;
  /** Set when the same model was run a second way (e.g. "reasoning off"). */
  variant?: string;
  capabilities?: ModelCapabilities;
  /** US$ per million tokens, as listed when the model was run. */
  pricing?: { prompt: number; completion: number };
  /** Anything unusual about how this model was run (reduced set, thinking switched off…). */
  runNotes?: string[];
  languages: Partial<Record<LangCode, LangResult>>;
  updatedAt: string;
}

export interface JudgedEntry {
  /** 1 (unusable) … 5 (native-like, correct). */
  grade: number;
  reason: string;
}
export type Judged = Record<string, Partial<Record<LangCode, JudgedEntry>>>;

function readResults(dir: string): ModelResultFile[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json') && statSync(join(dir, f)).isFile())
    .map((f) => {
      try {
        return JSON.parse(readFileSync(join(dir, f), 'utf8')) as ModelResultFile;
      } catch {
        return null; // a file being written by a run in progress
      }
    })
    .filter((file): file is ModelResultFile => !!file && typeof file.slug === 'string' && !!file.languages);
}

/** The current ladder: the result files directly in docs/models/results. */
export function loadResults(): ModelResultFile[] {
  return readResults(RESULTS_DIR);
}

/** The cut-offs each earlier table was published with (the weights and gates have not changed). */
const PUBLISHED_WITH: Record<string, { good: number; marginal: number }> = {
  '2026-12-28.1': { good: 0.86, marginal: 0.74 },
};

/** The most recent archived ladder, if any. */
export function loadPrevious(): PreviousLadder | null {
  if (!existsSync(ARCHIVE_DIR)) return null;
  const versions = readdirSync(ARCHIVE_DIR).filter((name) => statSync(join(ARCHIVE_DIR, name)).isDirectory()).sort();
  const examVersion = versions[versions.length - 1];
  if (!examVersion) return null;
  const cut = PUBLISHED_WITH[examVersion];
  const thresholds: Thresholds = cut
    ? { ...THRESHOLDS, good: { ...THRESHOLDS.good, overall: cut.good }, marginal: { ...THRESHOLDS.marginal, overall: cut.marginal } }
    : THRESHOLDS;
  return { examVersion, files: readResults(join(ARCHIVE_DIR, examVersion)), thresholds };
}

export function loadJudged(): Judged {
  return existsSync(JUDGED_PATH) ? (JSON.parse(readFileSync(JUDGED_PATH, 'utf8')) as Judged) : {};
}

/* ───────────────────────────── helpers ───────────────────────────── */

/** How a model stands in a language: the verdict, narrowed to "beginners only" where that applies. */
type Standing = 'good' | 'beginners' | 'marginal' | 'poor';
const MARK: Record<Standing, string> = { good: '🟢', beginners: '🔰', marginal: '🟡', poor: '🔴' };
/** Whole points, rounded DOWN: a score never shows as a cut-off it did not reach (89.6 is 89, not 90). */
const pct = (x: number | undefined) => (x === undefined ? '–' : `${Math.floor(x * 100 + 1e-6)}`);
const usd = (x: number | undefined) => (x === undefined ? '–' : x < 0.01 ? `$${x.toFixed(4)}` : `$${x.toFixed(2)}`);
const langName = (lang: LangCode) => LANGUAGES[lang].name.replace('Mandarin Chinese', 'Mandarin');
const cut = (x: number) => Math.round(x * 100);

type Group = 'local' | 'open' | 'cloud';

function groupOf(file: ModelResultFile): Group {
  if (file.endpoint === 'local') return 'local';
  return metaOf(file.model)?.open ? 'open' : 'cloud';
}

function displayName(file: ModelResultFile): string {
  const meta = metaOf(file.model);
  return `${meta ? meta.name : file.model}${file.variant ? ` (${file.variant})` : ''}`;
}

function sizeLabel(file: ModelResultFile): string {
  const meta = metaOf(file.model);
  if (!meta?.paramsB) return meta?.tier ?? '';
  return `${meta.paramsB >= 10 ? Math.round(meta.paramsB) : meta.paramsB}B`;
}

function sortKey(file: ModelResultFile): [number, number, string] {
  const group = { local: 0, open: 1, cloud: 2 }[groupOf(file)];
  const meta = metaOf(file.model);
  const size = meta?.paramsB ?? (meta?.tier === 'small' ? 1000 : 2000);
  return [group, size, file.model];
}

function sorted(files: ModelResultFile[]): ModelResultFile[] {
  return files.slice().sort((a, b) => {
    const ka = sortKey(a);
    const kb = sortKey(b);
    return ka[0] - kb[0] || ka[1] - kb[1] || ka[2].localeCompare(kb[2]);
  });
}

function verdictOf(lang: LangCode, result: LangResult | undefined, thresholds: Thresholds = THRESHOLDS) {
  if (!result || result.error || !Object.keys(result.sections).length) return null;
  const judgement = judge(lang, result.sections, result.speed, thresholds, result.bands);
  const standing: Standing = judgement.beginnersOnly ? 'beginners' : judgement.verdict;
  return { ...judgement, standing };
}

function table(header: string[], rows: string[][]): string {
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
  return [line(header), line(header.map(() => '---')), ...rows.map(line)].join('\n');
}

const GROUP_TITLE: Record<Group, string> = {
  local: 'Local (Ollama, 4-bit quantised)',
  open: 'Open-weight models (served through OpenRouter)',
  cloud: 'Closed cloud models (through OpenRouter)',
};

const size = (file: ModelResultFile) => metaOf(file.model)?.paramsB as number;
const bySize = (a: ModelResultFile, b: ModelResultFile) => size(a) - size(b);
const sizedOpen = (files: ModelResultFile[]) => files.filter((f) => f.endpoint !== 'local' && metaOf(f.model)?.open && metaOf(f.model)?.paramsB).sort(bySize);
const named = (file: ModelResultFile | undefined) => (file ? `**${displayName(file)}** (${sizeLabel(file)})` : '_none tested_');

/* ───────────────────────────── sections of the page ───────────────────────────── */

const LEGEND = [
  `🟢 **fit** — overall ${cut(THRESHOLDS.good.overall)} or more, and ${cut(THRESHOLDS.intermediate.min)} or more on intermediate (B1–B2) material · 🔰 **fit for beginners only** — overall ${cut(THRESHOLDS.good.overall)} or more, but under ${cut(THRESHOLDS.intermediate.min)} on intermediate material ·`,
  `🟡 **usable** — ${cut(THRESHOLDS.marginal.overall)} to ${cut(THRESHOLDS.good.overall) - 1}: expect mistakes · 🔴 **not recommended** — under ${cut(THRESHOLDS.marginal.overall)}, or a floor missed (see "Verdict rules").`,
].join('\n');

function verdictTable(files: ModelResultFile[], groups: Group[] = ['open', 'cloud']): string {
  const out: string[] = [];
  for (const group of groups) {
    const members = sorted(files.filter((f) => groupOf(f) === group));
    if (!members.length) continue;
    const rows = members.map((file) => {
      const cells = LANG_CODES.map((lang) => {
        const result = file.languages[lang];
        if (!result) return '·';
        // A language that could not be completed is not a result: the reason is in the run notes.
        const v = verdictOf(lang, result);
        if (!v) return '·';
        const sub = v.basic !== undefined || v.intermediate !== undefined ? `<br><sub>${pct(v.basic)} · ${pct(v.intermediate)}</sub>` : '';
        return `${MARK[v.standing]} ${pct(v.score)}${result.size === 'quick' ? 'ᵠ' : ''}${sub}`;
      });
      return [`**${displayName(file)}**<br><sub>\`${file.model}\`</sub>`, sizeLabel(file), ...cells];
    });
    out.push(`#### ${GROUP_TITLE[group]}\n\n${table(['Model', 'Size', ...LANG_CODES.map(langName)], rows)}`);
  }
  return out.join('\n\n');
}

/** "Which models are fit to teach intermediate material in language X?" — the 🟢 cells of column X. */
function intermediateTable(files: ModelResultFile[]): string {
  const rows = sorted(files.filter((f) => groupOf(f) !== 'local'))
    .filter((file) => LANG_CODES.some((lang) => verdictOf(lang, file.languages[lang])?.intermediate !== undefined))
    .map((file) => {
      const cells = LANG_CODES.map((lang) => {
        const v = verdictOf(lang, file.languages[lang]);
        if (!v || v.intermediate === undefined) return '·';
        const mark = v.standing === 'good' ? '🟢' : v.standing === 'beginners' ? '🔰' : '▫️';
        return `${mark} ${pct(v.intermediate)}`;
      });
      return [displayName(file), sizeLabel(file), ...cells];
    });
  const lists = LANG_CODES.map((lang) => {
    const fit = sorted(files.filter((f) => groupOf(f) !== 'local' && verdictOf(lang, f.languages[lang])?.standing === 'good'));
    const open = fit.filter((f) => groupOf(f) === 'open').map((f) => `${displayName(f)} (${sizeLabel(f)})`);
    const cloud = fit.filter((f) => groupOf(f) === 'cloud').map((f) => displayName(f));
    return `- **${LANGUAGES[lang].name}** — open: ${open.length ? open.join(', ') : '_none_'}; closed: ${cloud.length ? cloud.join(', ') : '_none_'}.`;
  });
  return [
    `The number is the sub-score on the B1–B2 half of the paper (16 grammar gaps, 10 corrections, 6 "leave it alone" sentences, 2 texts inside a 600-word list, 3 role-plays on the pack's own B1–B2 tasks, 3 debriefs). 🟢 fit to teach intermediate material (fit overall and ${cut(THRESHOLDS.intermediate.min)} or more here) · 🔰 fit overall, but not here · ▫️ not fit overall.`,
    '',
    table(['Model', 'Size', ...LANG_CODES.map(langName)], rows),
    '',
    'Fit to teach intermediate material, by language (open models smallest first):',
    '',
    ...lists,
  ].join('\n');
}

interface Minimum {
  lang: LangCode;
  fit?: ModelResultFile;
  fitIntermediate?: ModelResultFile;
  usable?: ModelResultFile;
}

function minimumOf(files: ModelResultFile[], lang: LangCode): Minimum {
  const ranked = sizedOpen(files).map((file) => ({ file, v: verdictOf(lang, file.languages[lang]), quick: file.languages[lang]?.size === 'quick' })).filter((x) => x.v && !x.quick);
  return {
    lang,
    fit: ranked.find((x) => x.v?.verdict === 'good')?.file,
    fitIntermediate: ranked.find((x) => x.v?.standing === 'good')?.file,
    usable: ranked.find((x) => x.v?.verdict !== 'poor')?.file,
  };
}

function minimumsTable(files: ModelResultFile[]): string {
  const rows = LANG_CODES.map((lang) => {
    const m = minimumOf(files, lang);
    return [LANGUAGES[lang].name, named(m.fit), named(m.fitIntermediate), named(m.usable)];
  });
  return table(['Language', 'Smallest open model fit (at least for beginners)', 'Smallest fit for intermediate material too', 'Smallest at least usable'], rows);
}

function allSeven(files: ModelResultFile[]): string[] {
  const everywhere = (file: ModelResultFile, test: (standing: Standing | undefined) => boolean) => LANG_CODES.every((lang) => test(verdictOf(lang, file.languages[lang])?.standing));
  const fit = (s: Standing | undefined) => s === 'good' || s === 'beginners';
  const open = sizedOpen(files);
  const cloud = sorted(files.filter((f) => groupOf(f) === 'cloud'));
  const list = (members: ModelResultFile[], withSize: boolean) => (members.length ? members.map((f) => (withSize ? named(f) : `**${displayName(f)}**`)).join(', ') : '_none_');
  const full = (file: ModelResultFile) => LANG_CODES.every((lang) => file.languages[lang]?.size === 'full');
  return [
    `- **Open models fit in all seven languages** (smallest first): ${list(open.filter((f) => everywhere(f, fit)), true)}. Fit for intermediate material in all seven: ${list(open.filter((f) => everywhere(f, (s) => s === 'good')), true)}.`,
    `- **Closed cloud models fit in all seven**: ${list(cloud.filter((f) => full(f) && everywhere(f, fit)), false)}. Fit for intermediate material in all seven: ${list(cloud.filter((f) => full(f) && everywhere(f, (s) => s === 'good')), false)}.`,
  ];
}

/** Size classes a self-hoster thinks in: what fits on which machine. */
const SIZE_BANDS: Array<{ label: string; hardware: string; min: number; max: number }> = [
  { label: '3–4B', hardware: '8 GB RAM, no GPU needed', min: 2.5, max: 6 },
  { label: '8–9B', hardware: '16 GB RAM or 8 GB GPU', min: 6, max: 10.5 },
  { label: '12–14B', hardware: '12 GB GPU or 24 GB RAM', min: 10.5, max: 16 },
  { label: '20–35B', hardware: '24 GB GPU or 32–48 GB Mac', min: 16, max: 50 },
  { label: '70B and up', hardware: '48 GB+ GPU or 64 GB+ Mac', min: 50, max: Infinity },
];

/** For each size class and language: the best standing any open model of that size earned. */
function sizeBands(files: ModelResultFile[]): string {
  const open = sizedOpen(files);
  const rank: Record<Standing, number> = { good: 3, beginners: 2, marginal: 1, poor: 0 };
  const rows = SIZE_BANDS.map((band) => {
    const members = open.filter((f) => size(f) >= band.min && size(f) < band.max);
    const cells = LANG_CODES.map((lang) => {
      const standings = members.map((file) => ({ file, v: verdictOf(lang, file.languages[lang]) })).filter((x) => x.v);
      if (!standings.length) return '·';
      standings.sort((a, b) => rank[b.v?.standing ?? 'poor'] - rank[a.v?.standing ?? 'poor'] || (b.v?.score ?? 0) - (a.v?.score ?? 0));
      const best = standings[0] as (typeof standings)[number];
      const fit = standings.filter((x) => x.v?.verdict === 'good').length;
      return `${MARK[best.v?.standing ?? 'poor']} ${displayName(best.file).replace(/ \(.*\)$/, '')}<br><sub>${fit}/${standings.length} fit</sub>`;
    });
    return [`**${band.label}**<br><sub>${band.hardware}</sub>`, `${members.length}`, ...cells];
  });
  return table(['Model size', 'Tested', ...LANG_CODES.map(langName)], rows);
}

const BREAKDOWN: SectionId[] = ['structure', 'grammar', 'correction', 'vocabulary', 'script', 'constraint', 'conduct', 'debrief', 'vision'];
const PARTS: Array<[string, string]> = [['grammar', 'gaps'], ['fix', 'fix'], ['keep', 'keep'], ['constraint', 'text'], ['conduct', 'tasks'], ['debrief', 'debrief']];

function breakdown(files: ModelResultFile[]): string {
  const out: string[] = [];
  for (const lang of LANG_CODES) {
    const rows = sorted(files)
      .filter((f) => verdictOf(lang, f.languages[lang]))
      .map((file) => {
        const result = file.languages[lang] as LangResult;
        const v = verdictOf(lang, result);
        const parts = (band: Band) => {
          const summary = result.bands?.[band];
          return summary ? PARTS.map(([key, label]) => (summary.parts[key] ? `${label} ${pct(summary.parts[key]?.score)}` : '')).filter(Boolean).join(' · ') : '–';
        };
        return [
          displayName(file),
          `${MARK[v?.standing ?? 'poor']} ${pct(v?.score)}`,
          pct(v?.basic),
          pct(v?.intermediate),
          ...BREAKDOWN.map((id) => (result.sections[id]?.n ? pct(result.sections[id]?.score) : '–')),
          parts('basic'),
          parts('intermediate'),
          v?.failedGates.length ? v.failedGates.join('; ') : '',
        ];
      });
    if (!rows.length) continue;
    out.push(`#### ${LANGUAGES[lang].name}\n\n${table(['Model', 'Verdict', 'basic', 'intermediate', ...BREAKDOWN, 'basic (A1–A2) in parts', 'intermediate (B1–B2) in parts', 'floor that held it back'], rows)}`);
  }
  return out.join('\n\n');
}

function speedAndCost(files: ModelResultFile[]): string {
  const rows = sorted(files).map((file) => {
    const results = LANG_CODES.map((l) => file.languages[l]).filter((r): r is LangResult => !!r && !r.error);
    if (!results.length) return null;
    const speeds = results.map((r) => r.speed).filter((s): s is SpeedSummary => !!s);
    const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined);
    const ttft = avg(speeds.map((s) => s.ttftMs));
    const wps = avg(speeds.map((s) => s.wordsPerSec));
    const cps = avg(speeds.map((s) => s.chunksPerSec).filter((x) => x > 0));
    const cost = results.every((r) => r.costUsd !== undefined) ? results.reduce((n, r) => n + (r.costUsd ?? 0), 0) : undefined;
    const tokensIn = results.reduce((n, r) => n + r.usage.promptTokens, 0);
    const tokensOut = results.reduce((n, r) => n + r.usage.completionTokens, 0);
    const sizes = [...new Set(results.map((r) => r.size))].join('+');
    const minutes = results.reduce((n, r) => n + r.durationMs, 0) / 60000;
    return [
      displayName(file),
      ttft === undefined ? '–' : `${(ttft / 1000).toFixed(1)} s`,
      wps === undefined ? '–' : wps.toFixed(1),
      cps === undefined ? '–' : cps.toFixed(1),
      `${sizes} × ${results.length}`,
      `${(minutes / results.length).toFixed(1)} min`,
      tokensIn ? `${Math.round(tokensIn / results.length / 100) / 10}k / ${Math.round(tokensOut / results.length / 100) / 10}k` : '–',
      cost === undefined ? '–' : usd(cost / results.length),
      cost === undefined ? '–' : usd(cost),
      file.pricing ? `$${file.pricing.prompt.toFixed(2)} / $${file.pricing.completion.toFixed(2)}` : '–',
    ];
  });
  return table(
    ['Model', 'Time to first text', 'Words / s', '≈ Tokens / s', 'Exam run', 'Time per language', 'Tokens per language (in / out)', 'Cost per language', 'Cost of this run', 'Listed price per M (in / out)'],
    rows.filter((r): r is string[] => !!r),
  );
}

/**
 * The reading grades were given to the texts of the first ladder and have not been redone: a
 * model's writing in a language does not change from one run to the next, so they still say
 * how the new cut-offs sit against a reader's judgement.
 */
function judgedSection(files: ModelResultFile[], judged: Judged): string {
  const rows: string[][] = [];
  const tally = { agree: 0, generous: 0, strict: 0, total: 0 };
  const rank = { poor: 0, marginal: 1, good: 2 } as const;
  const generous: string[] = [];
  for (const file of sorted(files)) {
    const grades = judged[file.slug];
    if (!grades) continue;
    const cells = LANG_CODES.map((lang) => {
      const entry = grades[lang];
      const v = verdictOf(lang, file.languages[lang]);
      if (!entry) return '·';
      if (v) {
        tally.total++;
        // 4–5 reads as good, 3 as marginal, 1–2 as poor.
        const read = entry.grade >= 4 ? 'good' : entry.grade >= 3 ? 'marginal' : 'poor';
        if (read === v.verdict) tally.agree++;
        else if (rank[v.verdict] > rank[read]) {
          tally.generous++;
          generous.push(`${displayName(file)} · ${LANGUAGES[lang].name}: exam says ${v.verdict} (${pct(v.score)}), reading said ${read} (${entry.grade}/5 — ${entry.reason})`);
        } else tally.strict++;
      }
      return `${entry.grade} ${v ? MARK[v.standing] : ''}`;
    });
    rows.push([displayName(file), ...cells]);
  }
  if (!rows.length) return '_No reading grades recorded for the models on this page._';
  const parts = [
    table(['Model', ...LANG_CODES.map(langName)], rows),
    '',
    `Grade (1–5) from reading each model's own texts on the first ladder — a constrained story, free writing and a role-play — next to this page's verdict. **The texts of this ladder were not read again**: a model writes a language as well in one run as in the next, so the earlier grades are kept as the check on the cut-offs. Reading a grade of 4–5 as good, 3 as marginal and 1–2 as poor, the exam and the reading agree on **${tally.agree} of ${tally.total}** pairs; the exam is the stricter on ${tally.strict} and the more generous on ${tally.generous}.`,
  ];
  if (generous.length) parts.push('', 'Where the exam is the more generous:', '', ...generous.map((d) => `- ${d}`));
  return parts.join('\n');
}

function thresholdsBlock(): string {
  const gates = (g: Array<{ section: SectionId; metric?: string; min: number }>) => g.map((gate) => `${gate.section}${gate.metric ? ` ${gate.metric}` : ''} ≥ ${gate.min}`).join(', ');
  const weights = Object.entries(THRESHOLDS.weights)
    .filter(([, w]) => w > 0)
    .map(([id, w]) => `${id} ${Math.round(w * 100)}%`)
    .join(', ');
  return [
    `- **Overall score** = weighted mean of section scores: ${weights}. Speed and vision are reported but do not move the verdict.`,
    `- **Basic and intermediate sub-scores** = the same weights over the A1–A2 items alone and over the B1–B2 items alone (grammar gaps, corrections and "leave it alone" sentences, texts, role-plays, debriefs; vocabulary, script and structure belong to neither).`,
    `- **fit** (good) needs overall ≥ ${THRESHOLDS.good.overall} and every floor: ${gates(THRESHOLDS.good.gates)}. A fit model whose intermediate sub-score is under ${THRESHOLDS.intermediate.min} is **fit for beginners only**.`,
    `- **usable** (marginal) needs overall ≥ ${THRESHOLDS.marginal.overall} and: ${gates(THRESHOLDS.marginal.gates)}.`,
    '- anything else is **not recommended** (poor).',
    `- The in-app quick check uses the same cut-offs and floors. It has too few intermediate items (under ${THRESHOLDS.intermediate.minItems}) to say "beginners only"; this page is where that is decided.`,
  ].join('\n');
}

const sum = (info: SnapshotInfo | null | undefined, key: 'points' | 'drills' | 'errorPairs' | 'tasks') => LANG_CODES.reduce((n, lang) => n + (info?.languages[lang]?.[key] ?? 0), 0);
const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** Which content the scores are against. */
function measuredAgainst(files: ModelResultFile[], context: PageContext): string {
  const { snapshot, live, rescore } = context;
  const commits = [...new Set(files.flatMap((f) => Object.values(f.languages).map((r) => r?.contentCommit).filter(Boolean)))];
  const commit = snapshot?.commit ?? commits[0] ?? null;
  const day = snapshot?.frozenAt?.slice(0, 10);
  const lines: string[] = [];
  const intermediate = LANG_CODES.reduce((n, lang) => n + (snapshot?.languages[lang]?.levels?.B1 ?? 0) + (snapshot?.languages[lang]?.levels?.B2 ?? 0), 0);
  lines.push(
    `- **The answer key is the content snapshot${day ? ` of ${day}` : ''}**${commit ? ` (repository commit \`${commit}\`)` : ''}${snapshot && sum(snapshot, 'points') ? `: ${thousands(sum(snapshot, 'points'))} grammar points (${intermediate} of them B1–B2), ${thousands(sum(snapshot, 'drills'))} drills, ${thousands(sum(snapshot, 'errorPairs'))} error pairs and ${thousands(sum(snapshot, 'tasks'))} tasks across the seven languages` : ''}. Every model on this page sat a paper drawn from it.` +
      (commits.length > 1 ? ` (Results record more than one content commit: ${commits.join(', ')}.)` : ''),
  );
  const held = Object.values(UNDER_REVIEW).reduce((n, list) => n + (list?.length ?? 0), 0);
  lines.push(`- **Half of every levelled part of the paper is intermediate (B1–B2)**, and the role-plays of that half are played on the pack's own B1–B2 tasks — a conversation about the learner's own life, a discussion, and a situation in one of its variations. ${held} items of the key that most good models answered differently on the first ladder are held back for human review and were not sat (listed in the analysis below).`);
  const changed = LANG_CODES.filter((lang) => snapshot?.languages[lang] && live?.languages[lang] && snapshot.languages[lang]?.fingerprint !== live.languages[lang]?.fingerprint);
  if (snapshot && live && changed.length) lines.push(`- **The content has changed since the snapshot** (in: ${changed.join(', ')}). What was added or corrected after it has not been sat by any model.`);
  if (rescore) lines.push(`- Stored replies were re-scored on ${rescore.date.slice(0, 10)} under exam version ${rescore.examVersion} (from ${rescore.from}); see "Re-scoring".`);
  if (snapshot) {
    const cell = (c: SnapshotInfo['languages'][LangCode]) => (c ? `${c.points} / ${c.drills} / ${c.errorPairs} / ${c.tasks ?? '–'}` : '–');
    lines.push('', table(['Grammar points / drills / error pairs / tasks', ...LANG_CODES.map(langName)], [['Snapshot the models sat', ...LANG_CODES.map((l) => cell(snapshot.languages[l]))]]));
  }
  return lines.join('\n');
}

/** Thresholds, paper and verdicts against the previous table; the minimums; the "all seven" models. */
function whatChanged(files: ModelResultFile[], context: PageContext): string {
  const previous = context.previous;
  const lines: string[] = [];
  const was = previous?.thresholds;
  lines.push(
    `- **Cut-offs.** Fit is now **${cut(THRESHOLDS.good.overall)}** and usable **${cut(THRESHOLDS.marginal.overall)}**${was ? ` (they were ${cut(was.good.overall)} and ${cut(was.marginal.overall)})` : ''} — the owner's decision: "Fit should be 90 %, we want people to study accurate information. Usable can be at 85 %." The grammar floors are unchanged (${THRESHOLDS.good.gates.find((g) => g.section === 'grammar')?.min} for fit, ${THRESHOLDS.marginal.gates.find((g) => g.section === 'grammar')?.min} for usable).`,
    `- **Paper.** A new content snapshot with the intermediate material in it, a new seed, and a paper of which half is B1–B2, reported as its own sub-score. A model can now be **fit for beginners only** (🔰).`,
  );
  if (previous) {
    const counts = (cells: Array<Standing>) => `${cells.filter((s) => s === 'good' || s === 'beginners').length} fit${cells.some((s) => s === 'beginners') ? ` (${cells.filter((s) => s === 'beginners').length} of them for beginners only)` : ''}, ${cells.filter((s) => s === 'marginal').length} usable, ${cells.filter((s) => s === 'poor').length} not recommended`;
    const before: Standing[] = [];
    const after: Standing[] = [];
    const moves = new Map<string, number>();
    const bySlug = new Map(previous.files.map((f) => [f.slug, f]));
    for (const file of files) {
      const old = bySlug.get(file.slug);
      if (!old) continue;
      for (const lang of LANG_CODES) {
        const a = verdictOf(lang, old.languages[lang], previous.thresholds);
        const b = verdictOf(lang, file.languages[lang]);
        if (!a || !b) continue;
        before.push(a.verdict);
        after.push(b.standing);
        if (a.verdict !== b.verdict) moves.set(`${a.verdict} → ${b.verdict}`, (moves.get(`${a.verdict} → ${b.verdict}`) ?? 0) + 1);
      }
    }
    const changed = [...moves.values()].reduce((a, b) => a + b, 0);
    const label = (move: string) => move.replace(/good/g, 'fit').replace(/marginal/g, 'usable').replace(/poor/g, 'not recommended');
    lines.push(
      `- **Verdicts.** Of the ${before.length} model × language pairs on both tables, **${changed} changed verdict**${changed ? ` (${[...moves.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).map(([move, n]) => `${label(move)}: ${n}`).join('; ')})` : ''}. Before (exam ${previous.examVersion}): ${counts(before)}. Now: ${counts(after)}.`,
    );
  }
  const all = files.flatMap((file) => LANG_CODES.map((lang) => verdictOf(lang, file.languages[lang])?.standing).filter((s): s is Standing => !!s));
  lines.push(`- **This table**: ${files.length} models, ${all.length} model × language pairs — ${all.filter((s) => s === 'good').length} fit, ${all.filter((s) => s === 'beginners').length} fit for beginners only, ${all.filter((s) => s === 'marginal').length} usable, ${all.filter((s) => s === 'poor').length} not recommended.`);
  lines.push(...allSeven(files));
  lines.push('', minimumsTable(files));
  return lines.join('\n');
}

/** Models that could not be run again: shown with their earlier scores under today's cut-offs. */
function notRetested(files: ModelResultFile[], previous: PreviousLadder | null | undefined): string | null {
  if (!previous) return null;
  const now = new Set(files.map((f) => f.slug));
  const left = sorted(previous.files.filter((f) => !now.has(f.slug)));
  if (!left.length) return null;
  const rows = left.map((file) => {
    const cells = LANG_CODES.map((lang) => {
      const result = file.languages[lang];
      if (!result || result.error) return '·';
      const v = verdictOf(lang, result);
      return v ? `${MARK[v.verdict]} ${pct(v.score)}${result.size === 'quick' ? 'ᵠ' : ''}` : '·';
    });
    return [`${displayName(file)}${file.endpoint === 'local' ? ' (local, 4-bit)' : ''}`, sizeLabel(file), ...cells];
  });
  return [
    `These were not run on the new paper: the local models because the sandbox no longer has a model server, the others for the reasons given under "Run notes". Their scores are from the **previous paper** (exam ${previous.examVersion}; ᵠ = its 22-item quick exam), shown against today's cut-offs. They have no intermediate sub-score and are in none of the other tables.`,
    '',
    table(['Model', 'Size', ...LANG_CODES.map(langName)], rows),
  ].join('\n');
}

/** What the last change of scoring did: counts and every verdict that moved. */
function rescoreSection(files: ModelResultFile[], rescore: RescoreRecord): string {
  const bySlug = new Map(files.map((f) => [f.slug, f]));
  const sections = Object.entries(rescore.bySection)
    .filter(([, n]) => n.raised + n.lowered + n.dropped > 0)
    .map(([id, n]) => `${id} ${[n.raised ? `${n.raised} raised` : '', n.lowered ? `${n.lowered} lowered` : '', n.dropped ? `${n.dropped} taken out` : ''].filter(Boolean).join(', ')}`);
  const parts = [
    `Exam version ${rescore.from} → ${rescore.examVersion}, ${rescore.date.slice(0, 10)}. Item scores raised: **${rescore.items.raised}** · lowered: **${rescore.items.lowered}** · items taken out of the scores: **${rescore.items.dropped}**${sections.length ? ` (${sections.join('; ')})` : ''}.`,
    '',
  ];
  if (!rescore.verdicts.length) parts.push('No verdict changed.');
  else {
    parts.push(`Verdicts that changed (${rescore.verdicts.length}):`, '');
    parts.push(table(['Model', 'Language', 'Exam', 'Before', 'After'], rescore.verdicts.map((v) => {
      const file = bySlug.get(v.slug);
      const exact = (x: number) => (Math.round(x * 1000) / 10).toFixed(1);
      return [file ? displayName(file) : v.model, LANGUAGES[v.lang].name, v.size, `${MARK[v.before]} ${v.before} ${exact(v.scoreBefore)}`, `${MARK[v.after]} ${v.after} ${exact(v.scoreAfter)}`];
    })));
  }
  return parts.join('\n');
}

export function renderReadme(files: ModelResultFile[], judged: Judged, analysis: string, context: PageContext = {}): string {
  const dates = files.flatMap((f) => Object.values(f.languages).map((r) => r?.date ?? '')).filter(Boolean).sort();
  const versions = [...new Set(files.flatMap((f) => Object.values(f.languages).map((r) => (r && !r.error ? r.examVersion : ''))).filter(Boolean))];
  const prompts = [...new Set(files.flatMap((f) => Object.values(f.languages).map((r) => r?.promptsVersion ?? '')).filter(Boolean))];
  const fingerprints = LANG_CODES.map((lang) => `${lang} ${[...new Set(files.map((f) => f.languages[lang]?.contentFingerprint).filter(Boolean))].join('/') || '–'}`).join(' · ');
  const notes = sorted(files)
    .map((f) => {
      const all = [...(f.runNotes ?? [])];
      const timedOut = LANG_CODES.flatMap((lang) => {
        const items = f.languages[lang]?.items ?? [];
        const n = items.filter((item) => item.error === 'timeout').length;
        return n ? [`${lang} ${n}/${items.length} (${[...new Set(items.filter((item) => item.error === 'timeout').map((item) => item.section))].join(', ')})`] : [];
      });
      if (timedOut.length) all.push(`Items that timed out at the provider and scored 0: ${timedOut.join('; ')}.`);
      const failed = LANG_CODES.flatMap((lang) => {
        const items = f.languages[lang]?.items ?? [];
        const n = items.filter((item) => item.error && item.error !== 'timeout' && !item.skipped).length;
        return n ? [`${lang} ${n}/${items.length}`] : [];
      });
      if (failed.length) all.push(`Items whose request failed and scored 0: ${failed.join('; ')}.`);
      const cutShort = LANG_CODES.filter((lang) => f.languages[lang]?.error);
      if (cutShort.length) all.push(`Not completed: ${cutShort.map((lang) => `${lang} (${f.languages[lang]?.error})`).join(', ')}.`);
      const missing = LANG_CODES.filter((lang) => !f.languages[lang]);
      if (missing.length && missing.length < LANG_CODES.length) all.push(`Not run: ${missing.join(', ')}.`);
      return all.length ? `- **${displayName(f)}**: ${all.join(' ')}` : '';
    })
    .filter(Boolean);
  const left = notRetested(files, context.previous);

  return [
    '# Which models can tutor which language',
    '',
    '_Generated by `pnpm exec tsx scripts/qualify/run.ts` — do not edit by hand. Analysis text comes from `analysis.md`, reading grades from `judged.json`. Earlier editions of this page are in `results/archive/`._',
    '',
    `Exam version **${versions.join(', ') || EXAM_VERSION}** · tutor prompts ${prompts.join(', ') || '–'} · models run ${dates[0]?.slice(0, 10) ?? '–'}${dates.length && dates[dates.length - 1]?.slice(0, 10) !== dates[0]?.slice(0, 10) ? ` to ${dates[dates.length - 1]?.slice(0, 10)}` : ''} · ${files.length} models.`,
    '',
    'The app lets a learner connect any model. This page says how well each model we tried does the',
    'tutor\'s actual job in each of the seven languages, measured by an automatic exam (`src/qualify`)',
    'that sends the app\'s real prompts and scores the replies against the vetted content packs.',
    '',
    '## What changed in this edition',
    '',
    whatChanged(files, context),
    '',
    '## What these results are measured against',
    '',
    measuredAgainst(files, context),
    '',
    '## Verdicts',
    '',
    LEGEND,
    '',
    'The big number is the overall score out of 100; under it, the sub-scores on basic (A1–A2) and intermediate (B1–B2) material. Scores are whole points, rounded down. Every model sat the full exam (120–129 items per language). · = not run.',
    '',
    verdictTable(files),
    '',
    '## Which models are fit to teach intermediate material?',
    '',
    intermediateTable(files),
    '',
    '## What size of model do I need to run myself?',
    '',
    'The app is built to be self-hosted with the learner\'s own model, so this is the table that matters most.',
    'Each cell shows the best standing any open-weight model of that size earned for that language, the model that earned it, and how many of the models tested at that size were rated fit (for beginners at least).',
    'Hardware is a rough guide for 4-bit quantised weights; the models here were served unquantised by OpenRouter\'s providers.',
    '',
    sizeBands(files),
    '',
    ...(left ? ['## Not re-tested on this paper', '', left, ''] : []),
    analysis.trim(),
    '',
    '## Section scores by language',
    '',
    'Scores out of 100, rounded down. `structure` valid structured output for the app\'s schemas · `grammar` cloze drills · `correction` fix a common error and leave correct sentences alone ·',
    '`vocabulary` multiple choice across frequency bands · `script` right script, pinyin, MSA vs Egyptian · `constraint` a text inside a word list (rule 2) ·',
    '`conduct` role-play rules (6, 7, 11) · `debrief` find planted errors, invent none · `vision` read text in an image.',
    'In parts: `gaps` grammar drills · `fix` broken sentences · `keep` correct sentences to leave alone · `text` a story inside a word list · `tasks` role-plays (the exam\'s basic scenes; the pack\'s B1–B2 tasks) · `debrief`.',
    '',
    breakdown(files),
    '',
    '## Speed and cost',
    '',
    'Speed is measured on one streamed four-sentence reply per language; it includes the provider\'s queue. "≈ Tokens / s" is stream chunks per second.',
    'Runs that were paced under a provider\'s requests-per-minute cap (the flagship models, GPT-6 Luna) include that wait in time to first text.',
    'Cost is the sum of what OpenRouter reported for each request of the run.',
    '',
    speedAndCost(files),
    '',
    '## Reading check',
    '',
    judgedSection(files, judged),
    '',
    '## Verdict rules in force',
    '',
    thresholdsBlock(),
    '',
    ...(context.rescore ? ['## Re-scoring', '', rescoreSection(files, context.rescore), ''] : []),
    ...(notes.length ? ['## Run notes', '', ...notes, ''] : []),
    '## Reproducing',
    '',
    '```',
    'pnpm exec tsx scripts/qualify/run.ts --freeze                      # snapshot the content once per ladder',
    'NODE_USE_ENV_PROXY=1 pnpm exec tsx scripts/qualify/run.ts --base-url https://openrouter.ai/api/v1 --model google/gemma-3-27b-it --key "$KEY" --full --skip-done --resume',
    'pnpm exec tsx scripts/qualify/run.ts --base-url http://localhost:11434/v1 --model gemma3:4b --quick',
    'pnpm exec tsx scripts/qualify/run.ts --rescore                     # re-apply the current scoring to the stored replies (no model calls)',
    'pnpm exec tsx scripts/qualify/run.ts --readme-only                 # rebuild this page from the result files',
    '```',
    '',
    `Item selection is seeded (the same seed for every model), so every model answers the same questions. Content fingerprints (grammar pack, lexicon and tasks) of the papers used: ${fingerprints}.`,
    'The snapshot is a cache (`.cache/qualify/snapshot`); if it is gone, `--rescore` rebuilds it from the commit recorded in the results.',
    `Sections in the exam: ${SECTIONS.join(', ')}. Raw per-item results and the kept texts are in \`results/<model>.json\`.`,
    '',
  ].join('\n');
}

const readJson = <T>(path: string): T | null => {
  try {
    return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as T) : null;
  } catch {
    return null;
  }
};

export function writeReadme(): void {
  const analysisPath = join(README_PATH, '../analysis.md');
  const analysis = existsSync(analysisPath) ? readFileSync(analysisPath, 'utf8') : '';
  const context: PageContext = {
    snapshot: readJson<SnapshotInfo>(SNAPSHOT_INFO_PATH) ?? (hasSnapshot() ? describeContent(true) : null),
    live: describeContent(false),
    rescore: readJson<RescoreRecord>(RESCORE_PATH),
    previous: loadPrevious(),
  };
  writeFileSync(README_PATH, renderReadme(loadResults(), loadJudged(), analysis, context));
}
