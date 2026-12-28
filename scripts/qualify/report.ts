/**
 * Builds docs/models/README.md from the result files in docs/models/results, the judged
 * sample in docs/models/judged.json and the hand-written analysis in docs/models/analysis.md.
 *
 * Verdicts are recomputed here from the stored section scores with the CURRENT thresholds, so
 * recalibrating `src/qualify/verdict.ts` updates the table without re-running any model.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LANG_CODES, LANGUAGES } from '../../src/contracts/languages';
import type { LangCode } from '../../src/contracts/languages';
import type { ModelCapabilities } from '../../src/contracts/model';
import { EXAM_VERSION, SECTIONS, THRESHOLDS, judge } from '../../src/qualify';
import type { ItemResult, Sample, SectionId, SectionSummary, SpeedSummary } from '../../src/qualify';
import { JUDGED_PATH, README_PATH, RESCORE_PATH, RESULTS_DIR, SNAPSHOT_INFO_PATH, describeContent, hasSnapshot } from './lib';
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

/** What the page needs to know beyond the results themselves. */
export interface PageContext {
  /** The frozen content the models sat. */
  snapshot?: SnapshotInfo | null;
  /** The content files as they are now. */
  live?: SnapshotInfo | null;
  rescore?: RescoreRecord | null;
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

export function loadResults(): ModelResultFile[] {
  if (!existsSync(RESULTS_DIR)) return [];
  return readdirSync(RESULTS_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(RESULTS_DIR, f), 'utf8')) as ModelResultFile);
}

export function loadJudged(): Judged {
  return existsSync(JUDGED_PATH) ? (JSON.parse(readFileSync(JUDGED_PATH, 'utf8')) as Judged) : {};
}

/* ───────────────────────────── helpers ───────────────────────────── */

const MARK = { good: '🟢', marginal: '🟡', poor: '🔴' } as const;
const pct = (x: number | undefined) => (x === undefined ? '–' : `${Math.round(x * 100)}`);
const usd = (x: number | undefined) => (x === undefined ? '–' : x < 0.01 ? `$${x.toFixed(4)}` : `$${x.toFixed(2)}`);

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

function verdictOf(lang: LangCode, result: LangResult | undefined) {
  if (!result || result.error || !Object.keys(result.sections).length) return null;
  return judge(lang, result.sections, result.speed);
}

function table(header: string[], rows: string[][]): string {
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
  return [line(header), line(header.map(() => '---')), ...rows.map(line)].join('\n');
}

const GROUP_TITLE: Record<Group, string> = {
  local: 'Local (Ollama in the test sandbox, 4-bit quantised, CPU only)',
  open: 'Open-weight models (served through OpenRouter)',
  cloud: 'Cloud models (through OpenRouter)',
};

/* ───────────────────────────── sections of the page ───────────────────────────── */

function verdictTable(files: ModelResultFile[]): string {
  const out: string[] = [];
  for (const group of ['local', 'open', 'cloud'] as Group[]) {
    const members = sorted(files.filter((f) => groupOf(f) === group));
    if (!members.length) continue;
    const rows = members.map((file) => {
      const cells = LANG_CODES.map((lang) => {
        const result = file.languages[lang];
        if (!result) return '·';
        if (result.error) return `⚠️ ${result.error}`;
        const v = verdictOf(lang, result);
        return v ? `${MARK[v.verdict]} ${pct(v.score)}${result.size === 'quick' ? 'ᵠ' : ''}` : '·';
      });
      return [`**${displayName(file)}**<br><sub>\`${file.model}\`</sub>`, sizeLabel(file), ...cells];
    });
    out.push(`#### ${GROUP_TITLE[group]}\n\n${table(['Model', 'Size', ...LANG_CODES.map((l) => LANGUAGES[l].name.replace('Mandarin Chinese', 'Mandarin'))], rows)}`);
  }
  return out.join('\n\n');
}

function minimums(files: ModelResultFile[]): string {
  const sized = files.filter((f) => metaOf(f.model)?.paramsB);
  const lines: string[] = [];
  for (const lang of LANG_CODES) {
    const ranked = sized
      .map((file) => ({ file, v: verdictOf(lang, file.languages[lang]), size: metaOf(file.model)?.paramsB as number, quick: file.languages[lang]?.size === 'quick' }))
      .filter((x) => x.v)
      .sort((a, b) => a.size - b.size);
    const describe = (x: (typeof ranked)[number] | undefined) =>
      x ? `**${displayName(x.file)}** (${sizeLabel(x.file)}${x.file.endpoint === 'local' ? ', local 4-bit' : ''}, ${pct(x.v?.score)}${x.quick ? ', quick exam' : ''})` : '_none of the open models tested_';
    // The full exam is the evidence; a quick-exam result is about 22 items and is given as provisional.
    const good = ranked.find((x) => x.v?.verdict === 'good' && !x.quick);
    const quickGood = ranked.find((x) => x.v?.verdict === 'good' && x.quick && (!good || x.size < good.size));
    const marginal = ranked.find((x) => x.v?.verdict !== 'poor' && !x.quick);
    const poorAbove = marginal ? ranked.filter((x) => x.v?.verdict === 'poor' && !x.quick && x.size > marginal.size).map((x) => `${displayName(x.file)} ${sizeLabel(x.file)}`) : [];
    lines.push(
      `- **${LANGUAGES[lang].name}** — smallest open model rated good on the full exam: ${describe(good)}; smallest rated at least marginal: ${describe(marginal)}.` +
        (quickGood ? ` Provisional, from a quick exam only: ${describe(quickGood)} was rated good.` : '') +
        (poorAbove.length ? ` Larger models that were still rated poor: ${[...new Set(poorAbove)].join(', ')}.` : ''),
    );
  }
  const everywhere = sized
    .filter((file) => LANG_CODES.every((lang) => verdictOf(lang, file.languages[lang])?.verdict === 'good'))
    .sort((a, b) => (metaOf(a.model)?.paramsB as number) - (metaOf(b.model)?.paramsB as number))[0];
  const nowhereBelow = sized
    .filter((file) => LANG_CODES.filter((lang) => file.languages[lang] && !file.languages[lang]?.error).length >= 5 && LANG_CODES.every((lang) => !file.languages[lang] || file.languages[lang]?.error || verdictOf(lang, file.languages[lang])?.verdict !== 'poor'))
    .sort((a, b) => (metaOf(a.model)?.paramsB as number) - (metaOf(b.model)?.paramsB as number))[0];
  lines.push(
    everywhere
      ? `- **All seven languages** — the smallest open model rated good in every language is **${displayName(everywhere)}** (${sizeLabel(everywhere)}).`
      : `- **All seven languages** — no single open model was rated good in all seven.${nowhereBelow ? ` The smallest with no "poor" in any language it sat is **${displayName(nowhereBelow)}** (${sizeLabel(nowhereBelow)}).` : ''}`,
  );
  return lines.join('\n');
}

/** Size classes a self-hoster thinks in: what fits on which machine. */
const SIZE_BANDS: Array<{ label: string; hardware: string; min: number; max: number }> = [
  { label: '≈ 1B', hardware: 'any laptop, phone-class', min: 0, max: 2.5 },
  { label: '3–4B', hardware: '8 GB RAM, no GPU needed', min: 2.5, max: 6 },
  { label: '8–9B', hardware: '16 GB RAM or 8 GB GPU', min: 6, max: 10.5 },
  { label: '12–14B', hardware: '12 GB GPU or 24 GB RAM', min: 10.5, max: 16 },
  { label: '20–35B', hardware: '24 GB GPU or 32–48 GB Mac', min: 16, max: 50 },
  { label: '70B and up', hardware: '48 GB+ GPU or 64 GB+ Mac', min: 50, max: Infinity },
];

/** For each size class and language: the best verdict any open model of that size earned. */
function sizeBands(files: ModelResultFile[]): string {
  const sized = files.filter((f) => metaOf(f.model)?.paramsB);
  const rank = { good: 2, marginal: 1, poor: 0 } as const;
  const rows = SIZE_BANDS.map((band) => {
    const members = sized.filter((f) => {
      const b = metaOf(f.model)?.paramsB as number;
      return b >= band.min && b < band.max;
    });
    const cells = LANG_CODES.map((lang) => {
      const verdicts = members.map((file) => ({ file, v: verdictOf(lang, file.languages[lang]) })).filter((x) => x.v);
      if (!verdicts.length) return '·';
      verdicts.sort((a, b) => rank[b.v?.verdict ?? 'poor'] - rank[a.v?.verdict ?? 'poor'] || (b.v?.score ?? 0) - (a.v?.score ?? 0));
      const best = verdicts[0] as (typeof verdicts)[number];
      const alsoGood = verdicts.filter((x) => x.v?.verdict === 'good').length;
      const quick = best.file.languages[lang]?.size === 'quick' ? 'ᵠ' : '';
      return `${MARK[best.v?.verdict ?? 'poor']} ${displayName(best.file).replace(/ \(.*\)$/, '')}${quick}${best.v?.verdict === 'good' && alsoGood > 1 ? ` <sub>+${alsoGood - 1}</sub>` : ''}<br><sub>${alsoGood}/${verdicts.length} good</sub>`;
    });
    return [`**${band.label}**<br><sub>${band.hardware}</sub>`, `${members.length}`, ...cells];
  });
  return table(['Model size', 'Tested', ...LANG_CODES.map((l) => LANGUAGES[l].name.replace('Mandarin Chinese', 'Mandarin'))], rows);
}

const BREAKDOWN: SectionId[] = ['structure', 'grammar', 'correction', 'vocabulary', 'script', 'constraint', 'conduct', 'debrief', 'vision'];

function breakdown(files: ModelResultFile[]): string {
  const out: string[] = [];
  for (const lang of LANG_CODES) {
    const rows = sorted(files)
      .filter((f) => verdictOf(lang, f.languages[lang]))
      .map((file) => {
        const result = file.languages[lang] as LangResult;
        const v = verdictOf(lang, result);
        return [
          `${displayName(file)}${file.endpoint === 'local' ? ' (local)' : ''}`,
          `${MARK[v?.verdict ?? 'poor']} ${pct(v?.score)}`,
          ...BREAKDOWN.map((id) => (result.sections[id]?.n ? pct(result.sections[id]?.score) : '–')),
          result.sections.constraint?.metrics.coverage !== undefined ? `${pct(result.sections.constraint.metrics.coverage)}%` : '–',
          result.sections.correction?.metrics.kept !== undefined ? `${pct(result.sections.correction.metrics.kept)}%` : '–',
          result.size,
          v?.failedGates.length ? v.failedGates.join('; ') : '',
        ];
      });
    if (!rows.length) continue;
    out.push(`#### ${LANGUAGES[lang].name}\n\n${table(['Model', 'Verdict', ...BREAKDOWN, 'word-list coverage', 'left correct sentences alone', 'exam', 'gate that held it back'], rows)}`);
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
      `${displayName(file)}${file.endpoint === 'local' ? ' (local)' : ''}`,
      ttft === undefined ? '–' : `${(ttft / 1000).toFixed(1)} s`,
      wps === undefined ? '–' : wps.toFixed(1),
      cps === undefined ? '–' : cps.toFixed(1),
      `${sizes} × ${results.length}`,
      `${(minutes / results.length).toFixed(1)} min`,
      tokensIn ? `${Math.round(tokensIn / results.length / 100) / 10}k / ${Math.round(tokensOut / results.length / 100) / 10}k` : '–',
      cost === undefined ? (file.endpoint === 'local' ? 'free' : '–') : usd(cost / results.length),
      cost === undefined ? (file.endpoint === 'local' ? 'free' : '–') : usd(cost),
      file.pricing ? `$${file.pricing.prompt.toFixed(2)} / $${file.pricing.completion.toFixed(2)}` : '–',
    ];
  });
  return table(
    ['Model', 'Time to first text', 'Words / s', '≈ Tokens / s', 'Exam run', 'Time per language', 'Tokens per language (in / out)', 'Cost per language', 'Cost of this run', 'Listed price per M (in / out)'],
    rows.filter((r): r is string[] => !!r),
  );
}

function judgedSection(files: ModelResultFile[], judged: Judged): string {
  const rows: string[][] = [];
  let agree = 0;
  let total = 0;
  const disagreements: string[] = [];
  for (const file of sorted(files)) {
    const grades = judged[file.slug];
    if (!grades) continue;
    const cells = LANG_CODES.map((lang) => {
      const entry = grades[lang];
      const v = verdictOf(lang, file.languages[lang]);
      if (!entry) return '·';
      if (v) {
        total++;
        // 4–5 reads as good, 3 as marginal, 1–2 as poor.
        const read = entry.grade >= 4 ? 'good' : entry.grade >= 3 ? 'marginal' : 'poor';
        if (read === v.verdict) agree++;
        else disagreements.push(`${displayName(file)}${file.endpoint === 'local' ? ' (local)' : ''} · ${LANGUAGES[lang].name}: exam says ${v.verdict}, reading says ${read} (${entry.grade}/5 — ${entry.reason})`);
      }
      return `${entry.grade} ${v ? MARK[v.verdict] : ''}`;
    });
    rows.push([`${displayName(file)}${file.endpoint === 'local' ? ' (local)' : ''}`, ...cells]);
  }
  if (!rows.length) return '_No judged sample recorded yet._';
  const parts = [
    table(['Model', ...LANG_CODES.map((l) => LANGUAGES[l].name.replace('Mandarin Chinese', 'Mandarin'))], rows),
    '',
    `Grade (1–5) from reading each model's generated texts, next to the exam's verdict. Reading a grade of 4–5 as good, 3 as marginal and 1–2 as poor, the two agree on **${agree} of ${total}** model × language pairs.`,
  ];
  if (disagreements.length) parts.push('', 'Where they differ:', '', ...disagreements.map((d) => `- ${d}`));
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
    `- **good** needs overall ≥ ${THRESHOLDS.good.overall} and every gate: ${gates(THRESHOLDS.good.gates)}.`,
    `- **marginal** needs overall ≥ ${THRESHOLDS.marginal.overall} and: ${gates(THRESHOLDS.marginal.gates)}.`,
    '- anything else is **poor**.',
  ].join('\n');
}

const sum = (info: SnapshotInfo | null | undefined, key: 'points' | 'drills' | 'errorPairs') => LANG_CODES.reduce((n, lang) => n + (info?.languages[lang]?.[key] ?? 0), 0);
const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** Which content the scores are against, and what has not been sat. */
function measuredAgainst(files: ModelResultFile[], context: PageContext): string {
  const { snapshot, live, rescore } = context;
  const commits = [...new Set(files.flatMap((f) => Object.values(f.languages).map((r) => r?.contentCommit).filter(Boolean)))];
  const commit = snapshot?.commit ?? commits[0] ?? null;
  const day = snapshot?.frozenAt?.slice(0, 10);
  const lines: string[] = [];
  lines.push(
    `- **The answer key is the content snapshot${day ? ` of ${day}` : ''}**${commit ? ` (repository commit \`${commit}\`)` : ''}${snapshot && sum(snapshot, 'points') ? `: ${thousands(sum(snapshot, 'points'))} grammar points, ${thousands(sum(snapshot, 'drills'))} drills and ${thousands(sum(snapshot, 'errorPairs'))} error pairs across the seven languages` : ''}. Every model sat a paper drawn from it and every score on this page is against it.` +
      (commits.length > 1 ? ` (Results record more than one content commit: ${commits.join(', ')}.)` : ''),
  );
  const changed = LANG_CODES.filter((lang) => snapshot?.languages[lang] && live?.languages[lang] && snapshot.languages[lang]?.fingerprint !== live.languages[lang]?.fingerprint);
  if (snapshot && live && changed.length) {
    const levels = ['A1', 'A2', 'B1', 'B2', 'C1'].map((level) => {
      const delta = LANG_CODES.reduce((n, lang) => n + ((live.languages[lang]?.levels?.[level] ?? 0) - (snapshot.languages[lang]?.levels?.[level] ?? 0)), 0);
      return delta ? `${level} ${delta > 0 ? '+' : ''}${delta}` : '';
    }).filter(Boolean);
    lines.push(
      `- **The content has moved on since.** The live packs now hold ${thousands(sum(live, 'points'))} grammar points (${sum(live, 'points') - sum(snapshot, 'points') >= 0 ? '+' : ''}${sum(live, 'points') - sum(snapshot, 'points')}${levels.length ? `: ${levels.join(', ')}` : ''}), ${thousands(sum(live, 'drills'))} drills and ${thousands(sum(live, 'errorPairs'))} error pairs, and earlier points were corrected (changed in: ${changed.join(', ')}). ` +
        '**None of the added or corrected material has been sat by any model**: stored replies can only be scored on the questions that were asked. The next ladder must freeze the content again and re-run the models.',
    );
  }
  if (rescore) {
    lines.push(
      `- **Scoring is exam version ${rescore.examVersion}.** The replies stored under version ${rescore.from} were re-scored on ${rescore.date.slice(0, 10)} after fixes to the scorers — against the same snapshot, without re-running any model. What moved is listed under "Re-scoring" below.`,
    );
  }
  if (snapshot && live) {
    const cell = (c: SnapshotInfo['languages'][LangCode]) => (c ? `${c.points} / ${c.drills} / ${c.errorPairs}` : '–');
    lines.push('', table(['Grammar points / drills / error pairs', ...LANG_CODES.map((l) => LANGUAGES[l].name.replace('Mandarin Chinese', 'Mandarin'))], [
      ['Snapshot the models sat', ...LANG_CODES.map((l) => cell(snapshot.languages[l]))],
      ['Live content now (not sat)', ...LANG_CODES.map((l) => cell(live.languages[l]))],
    ]));
  }
  return lines.join('\n');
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
      const name = file ? `${displayName(file)}${file.endpoint === 'local' ? ' (local)' : ''}` : v.model;
      const exact = (x: number) => (Math.round(x * 1000) / 10).toFixed(1);
      return [name, LANGUAGES[v.lang].name, v.size, `${MARK[v.before]} ${v.before} ${exact(v.scoreBefore)}`, `${MARK[v.after]} ${v.after} ${exact(v.scoreAfter)}`];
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
      // Items that ran out of time on the test machine (local runs) or at the provider.
      const timedOut = LANG_CODES.flatMap((lang) => {
        const items = f.languages[lang]?.items ?? [];
        const n = items.filter((item) => item.error === 'timeout').length;
        return n ? [`${lang} ${n}/${items.length} (${[...new Set(items.filter((item) => item.error === 'timeout').map((item) => item.section))].join(', ')})`] : [];
      });
      if (timedOut.length) all.push(f.endpoint === 'local' ? `Items that ran out of time on the shared test CPU were left out of the scores: ${timedOut.join('; ')}.` : `Items that timed out at the provider and scored 0: ${timedOut.join('; ')}.`);
      const cut = LANG_CODES.filter((lang) => f.languages[lang]?.error);
      if (cut.length) all.push(`Not completed: ${cut.map((lang) => `${lang} (${f.languages[lang]?.error})`).join(', ')}.`);
      return all.length ? `- **${displayName(f)}${f.endpoint === 'local' ? ' (local)' : ''}**: ${all.join(' ')}` : '';
    })
    .filter(Boolean);

  return [
    '# Which models can tutor which language',
    '',
    '_Generated by `pnpm exec tsx scripts/qualify/run.ts` — do not edit by hand. Analysis text comes from `analysis.md`, reading grades from `judged.json`._',
    '',
    `Exam version **${versions.join(', ') || EXAM_VERSION}** · tutor prompts ${prompts.join(', ') || '–'} · models run ${dates[0]?.slice(0, 10) ?? '–'}${dates.length && dates[dates.length - 1]?.slice(0, 10) !== dates[0]?.slice(0, 10) ? ` to ${dates[dates.length - 1]?.slice(0, 10)}` : ''} · ${files.length} models.`,
    '',
    'The app lets a learner connect any model. This page says how well each model we tried does the',
    'tutor\'s actual job in each of the seven languages, measured by an automatic exam (`src/qualify`)',
    'that sends the app\'s real prompts and scores the replies against the vetted content packs.',
    '',
    '## What these results are measured against',
    '',
    measuredAgainst(files, context),
    '',
    '## Verdicts',
    '',
    '🟢 good — fit to tutor this language · 🟡 marginal — usable, expect mistakes · 🔴 poor — not recommended.',
    'The number is the overall score out of 100. ᵠ marks a quick exam (about 22 items); the rest sat the full exam (about 115 items). · = not run.',
    '',
    verdictTable(files),
    '',
    '## What size of model do I need to run myself?',
    '',
    'The app is built to be self-hosted with the learner\'s own model, so this is the table that matters most.',
    'Each cell shows the best verdict any open-weight model of that size earned for that language, the model that earned it, and how many of the models tested at that size were rated good.',
    'Hardware is a rough guide for 4-bit quantised weights.',
    '',
    sizeBands(files),
    '',
    '## The minimum that worked',
    '',
    'Among open-weight models, by parameter count (cloud models have no published size):',
    '',
    minimums(files),
    '',
    analysis.trim(),
    '',
    '## Section scores by language',
    '',
    'Scores out of 100. `structure` valid structured output for the app\'s schemas · `grammar` cloze drills · `correction` fix a common error and leave correct sentences alone ·',
    '`vocabulary` multiple choice across frequency bands · `script` right script, pinyin, MSA vs Egyptian · `constraint` a text inside a word list (rule 2) ·',
    '`conduct` role-play rules (6, 7, 11) · `debrief` find planted errors, invent none · `vision` read text in an image.',
    '',
    breakdown(files),
    '',
    '## Speed and cost',
    '',
    'Speed is measured on one streamed four-sentence reply per language. Local numbers are from a shared 4-core CPU with no GPU and say nothing about a learner\'s own machine; cloud numbers include the provider\'s queue. "≈ Tokens / s" is stream chunks per second.',
    'Runs that were paced under a provider\'s requests-per-minute cap (the flagship models, GPT-6 Luna) include that wait in time to first text.',
    'Cost is the sum of what OpenRouter reported for each request of the run.',
    '',
    speedAndCost(files),
    '',
    '## Reading check (judged sample)',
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
    'pnpm exec tsx scripts/qualify/run.ts --base-url http://localhost:11434/v1 --model gemma3:4b --quick',
    'NODE_USE_ENV_PROXY=1 pnpm exec tsx scripts/qualify/run.ts --base-url https://openrouter.ai/api/v1 --model google/gemma-3-27b-it --key "$KEY" --full',
    'pnpm exec tsx scripts/qualify/run.ts --rescore                     # re-apply the current scoring to the stored replies (no model calls)',
    'pnpm exec tsx scripts/qualify/run.ts --readme-only                 # rebuild this page from the result files',
    '```',
    '',
    `Item selection is seeded (the same seed for every model), so every model answers the same questions. Content fingerprints (grammar pack + lexicon) of the papers used: ${fingerprints}.`,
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
  };
  writeFileSync(README_PATH, renderReadme(loadResults(), loadJudged(), analysis, context));
}
