/**
 * /progress — the one motivator, and an honest one (docs/PLAN.md §4, rule 12): what the learner
 * can do, as an estimate with its uncertainty and its history, setbacks included. Never time
 * spent, never streaks.
 */
import { ArrowRight, BookOpen, Camera, Check, CircleHelp, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { record } from '@/engine';
import { STRANDS } from '@/contracts/learner';
import type { LangCode, LanguageInfo, LearnerState, LexEntry, Profile, Skill, Strand, TaskScenario } from '@/contracts';
import { Banner, Button, buttonClasses, Card, cn, EmptyState, langAttrs, LEVEL_NAME, LevelBadge, romanAttrs, SegmentedControl, Skeleton, StrandBalance, STRAND_LABEL, Tag } from '@/ui';
import { useAccount, useActiveLang, useModelConnections } from '../../hooks';
import { useServices } from '../../services';
import { Page } from '../../shell/Page';
import { useLearner } from '../../state/learner';
import { spanInWords } from '../account/format';
import { SignInSheet } from '../account/SignInSheet';
import { GOAL_DAYS } from '../onboarding/choices';
import { hoursAhead, isBrandNew, measureNote, nextLevelOf, peakOf, rangeLabel, skillRows, studyTime, wordSummary, worthKeeping } from './derive';
import type { MeasureNote, WordRow } from './derive';
import { FluencyHistory } from './FluencyHistory';
import { ScoreExplainer } from './ScoreExplainer';

/**
 * The one sentence about measurement. Time away is never a loss here: the score waits where
 * the learner's answers left it, and a fall after coming back is said to come from their answers.
 */
function measureWords(note: MeasureNote): string {
  if (note.kind === 'starting') return 'This is a starting estimate, from what you told us. Your first answers will check it, and move it if they disagree.';
  if (note.kind === 'unmeasured')
    return `Not measured for ${spanInWords(note.forMs)}. The score is where your answers left it; only the range around it has widened, because nothing has checked it lately. It tightens as you answer again.`;
  const back = `Back since ${dayLabel(note.day)}, after ${note.days} days not measured.`;
  const points = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`;
  if (note.change < 0) return `${back} Your answers since then have put the score ${points(-note.change)} lower than where you left it. That comes from what you answered, not from the time away.`;
  if (note.change > 0) return `${back} Your answers since then have put the score ${points(note.change)} higher than where you left it.`;
  return `${back} Your answers since then have kept the score right where you left it.`;
}

const SKILL_LABEL: Record<Skill, string> = { listening: 'Listening', speaking: 'Speaking', reading: 'Reading', writing: 'Writing' };
const WEEKDAYS: Array<[short: string, full: string]> = [
  ['Mo', 'Monday'],
  ['Tu', 'Tuesday'],
  ['We', 'Wednesday'],
  ['Th', 'Thursday'],
  ['Fr', 'Friday'],
  ['Sa', 'Saturday'],
  ['Su', 'Sunday'],
];
const DAY_FMT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const dayLabel = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return DAY_FMT.format(new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)));
};

export function ProgressScreen() {
  const { lang, info } = useActiveLang();
  const learner = useLearner();
  const { state, profile, lexicon, ready, error } = learner;
  const [explain, setExplain] = useState(false);

  // Due dates and the confidence band move with the clock: look again when the screen opens.
  useEffect(() => {
    learner.refresh();
    // Once per visit.
  }, []);

  return (
    <Page title="Progress" eyebrow={info.name}>
      {error ? (
        <EmptyState
          title="Your progress could not be loaded"
          action={
            <Button variant="secondary" onClick={learner.retry}>
              Try again
            </Button>
          }
        >
          {error} Nothing has been lost.
        </EmptyState>
      ) : !ready || !state ? (
        <div aria-busy="true">
          <span className="sr-only" role="status">
            Working out your progress
          </span>
          <Skeleton variant="block" className="h-72" />
          <Skeleton variant="block" className="mt-4 h-28" />
        </div>
      ) : isBrandNew(state) ? (
        <NewLearner info={info} state={state} onExplain={() => setExplain(true)} />
      ) : (
        <Full lang={lang} info={info} state={state} profile={profile} lexicon={lexicon} onExplain={() => setExplain(true)} onRecordGoal={(days) => learner.record(record.setWeeklyGoalDays(days))} />
      )}
      <ScoreExplainer open={explain} onClose={() => setExplain(false)} />
    </Page>
  );
}

/* ───────────────────────────── brand-new learner ───────────────────────────── */

function NewLearner({ info, state, onExplain }: { info: LanguageInfo; state: LearnerState; onExplain: () => void }) {
  const placed = state.fluency.history.length > 0 && state.fluency.score > 0;
  const coming: Array<{ title: string; body: string }> = [
    { title: 'Your fluency score, day by day', body: 'An estimate of what you can do, with the range it likely lies in — rises, plateaus and dips included.' },
    { title: 'The four skills', body: 'Listening, speaking, reading and writing, each measured on its own.' },
    { title: 'Words you know', body: 'Counted only once there is solid evidence, alongside the words you looked up or caught with the camera.' },
    { title: 'What you can do', body: 'A growing list of real things you have managed in a conversation.' },
  ];
  return (
    <div className="grid gap-4 desk:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <Card as="section" aria-labelledby="start-heading" padding="lg">
        <h2 id="start-heading" className="text-2xl text-ink">
          Your {info.name} starts here
        </h2>
        <p className="mt-2 text-muted">
          {placed
            ? `Your placement puts you at about ${Math.round(state.fluency.score)}${Math.round(state.fluency.lo) === Math.round(state.fluency.hi) ? '' : `, somewhere between ${rangeLabel(state.fluency.lo, state.fluency.hi, ' and ')}`}. That is a first guess; it sharpens as soon as you start.`
            : 'There is nothing to show yet, and that is as it should be. After your first few activities this page begins to fill in.'}
        </p>
        <svg viewBox="0 0 520 90" className="mt-6 w-full max-w-md text-thread" fill="none" aria-hidden="true">
          <path d="M4 78c60 0 70-30 130-30s60 18 120 10 70-40 130-44 80 10 124-8" stroke="var(--line-strong)" strokeWidth="2" strokeLinecap="round" strokeDasharray="1 8" />
          <circle cx="6" cy="78" r="6" fill="currentColor" />
        </svg>
        <p className="mt-5 text-sm text-muted">The score moves on what you show you can do — never on time spent or days in a row.</p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link to="/learn" className={buttonClasses()}>
            Start learning
            <ArrowRight className="size-5" aria-hidden="true" />
          </Link>
          <Button variant="ghost" onClick={onExplain}>
            How the score works
          </Button>
        </div>
      </Card>
      <Card as="section" aria-labelledby="coming-heading" variant="outline" padding="lg">
        <h2 id="coming-heading" className="text-xl text-ink">
          What will appear here
        </h2>
        <ul className="mt-4 flex flex-col gap-4">
          {coming.map((item) => (
            <li key={item.title}>
              <p className="font-medium text-ink">{item.title}</p>
              <p className="text-sm text-muted">{item.body}</p>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

/* ───────────────────────────── a learner with history ───────────────────────────── */

function Full({
  lang,
  info,
  state,
  profile,
  lexicon,
  onExplain,
  onRecordGoal,
}: {
  lang: LangCode;
  info: LanguageInfo;
  state: LearnerState;
  profile: Profile;
  lexicon: LexEntry[];
  onExplain: () => void;
  onRecordGoal: (days: number) => Promise<void>;
}) {
  const { fluency } = state;
  const now = useMemo(() => Date.now(), [state]);
  const score = Math.round(fluency.score);
  const next = nextLevelOf(fluency.cefr);
  const peak = peakOf(fluency.history);
  const note = measureNote(fluency, now);
  const ahead = fluency.hoursToNext ? hoursAhead(fluency.hoursToNext) : null;
  const words = useMemo(() => wordSummary(state, lexicon, now, 6), [state, lexicon, now]);
  const atPeak = !peak || Math.round(peak.score) <= score;

  return (
    <>
      <Card as="section" aria-labelledby="fluency-heading" padding="lg">
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
          <div className="min-w-0">
            <h2 id="fluency-heading" className="eyebrow !font-sans">
              Fluency score
            </h2>
            <p className="mt-1 flex flex-wrap items-end gap-x-4 gap-y-1">
              <span className="numeral text-score text-ink">{score}</span>
              <span className="mb-2 flex flex-col items-start gap-1.5">
                <LevelBadge level={fluency.cefr} progress={fluency.levelProgress} showName />
                <span className="text-sm text-muted">
                  likely {rangeLabel(fluency.lo, fluency.hi)}
                </span>
              </span>
            </p>
          </div>
          <div className="max-w-sm text-muted">
            <p>
              {next ? <span className="font-semibold text-ink">{Math.round(fluency.levelProgress * 100)}% of the way to {next}. </span> : <span className="font-semibold text-ink">The top band of the scale. </span>}
              {atPeak ? 'This is the highest it has been.' : `Highest so far: ${Math.round(peak.score)}, on ${dayLabel(peak.day)}.`}
            </p>
            <p className="mt-2 text-sm">
              It moves when you are scored — up or down with your answers. Never with time, spent or away.{' '}
              <button type="button" onClick={onExplain} aria-haspopup="dialog" className="tap-area inline-flex items-center gap-1 text-start font-semibold text-primary-ink underline underline-offset-4">
                <CircleHelp className="size-4 shrink-0" aria-hidden="true" />
                How is this worked out?
              </button>
            </p>
          </div>
        </div>

        {note ? (
          <div className="mt-5" data-measure-note={note.kind}>
            <Banner tone="info">{measureWords(note)}</Banner>
          </div>
        ) : null}

        <FluencyHistory className="mt-6" history={fluency.history} peak={fluency.peak} />
      </Card>

      <Card as="section" aria-label="In numbers" padding="none" className="mt-4 grid divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <StatTile
          label="Words you know"
          value={fluency.wordsKnown.toLocaleString('en')}
          note={
            fluency.vocabEstimate && fluency.vocabEstimate.value > fluency.wordsKnown
              ? `with solid evidence. Probably about ${fluency.vocabEstimate.value.toLocaleString('en')} in all${
                  // A range is only worth showing when it is one ("10–10" says nothing).
                  fluency.vocabEstimate.hi > fluency.vocabEstimate.lo ? ` (${fluency.vocabEstimate.lo.toLocaleString('en')}–${fluency.vocabEstimate.hi.toLocaleString('en')})` : ''
                }.`
              : 'with solid evidence: met about ten times, recalled unaided, and holding.'
          }
        />
        <StatTile label="Being learned" value={words.learning.toLocaleString('en')} note={words.due > 0 ? `${words.due.toLocaleString('en')} due for another look now.` : 'Nothing is due right now.'} />
        <StatTile
          label={next ? `Study ${ahead?.unit ?? 'hours'} to ${next}` : 'Study hours'}
          value={next ? (ahead ? (ahead.single ? `about ${ahead.count}` : ahead.count) : '—') : studyTime(fluency.studyMs)}
          note={next ? (ahead ? (ahead.single ? 'an estimate, from your own recent pace.' : 'a range, from your own recent pace.') : 'not enough data yet to estimate from your own pace.') : 'so far, for the record.'}
        />
      </Card>

      <div className="mt-4 grid gap-4 desk:grid-cols-2 desk:items-start">
        <div className="grid min-w-0 gap-4">
          <Skills state={state} />
          <Words lang={lang} words={words} />
          <Week state={state} profile={profile} onRecordGoal={onRecordGoal} />
        </div>
        <div className="grid min-w-0 gap-4">
          <CanDo lang={lang} state={state} />
          <Balance state={state} />
          <Hours info={info} state={state} next={next} />
        </div>
      </div>

      <Keep state={state} />
    </>
  );
}

function StatTile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="flex items-center gap-4 px-5 py-4 sm:block sm:py-5">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink">{label}</p>
        {note ? <p className="mt-0.5 text-xs text-subtle sm:hidden">{note}</p> : null}
      </div>
      <p className="numeral shrink-0 text-3xl text-ink sm:mt-1">{value}</p>
      {note ? <p className="mt-1 hidden text-xs text-subtle sm:block">{note}</p> : null}
    </div>
  );
}

function Panel({ id, title, lead, children, className }: { id: string; title: string; lead?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card as="section" aria-labelledby={id} className={cn('min-w-0', className)}>
      <h2 id={id} className="text-xl text-ink">
        {title}
      </h2>
      {lead ? <p className="mt-1 text-sm text-muted">{lead}</p> : null}
      <div className="mt-4">{children}</div>
    </Card>
  );
}

/* ───────────────────────────── skills ───────────────────────────── */

function Skills({ state }: { state: LearnerState }) {
  const rows = skillRows(state);
  const floor = Math.max(0, Math.floor(Math.min(...rows.map((row) => row.value - row.spread)) / 50) * 50);
  const ceil = Math.min(600, Math.max(floor + 150, Math.ceil(Math.max(...rows.map((row) => row.value + row.spread)) / 50) * 50));
  const pos = (value: number) => `${Math.max(0, Math.min(100, ((value - floor) / (ceil - floor)) * 100))}%`;
  const anyBorrowed = rows.some((row) => row.estimatedFrom);
  return (
    <Panel id="skills-heading" title="By skill" lead="Each is measured on its own. The band shows how sure the estimate is.">
      <ul className="flex flex-col gap-4">
        {rows.map((row) => {
          const value = Math.round(row.value);
          const spread = Math.round(row.spread);
          return (
            <li key={row.skill}>
              <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <span className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
                  {SKILL_LABEL[row.skill]}
                  {row.estimatedFrom ? (
                    <Tag tone="outline">
                      {row.noEvidence ? 'from' : 'partly from'} {SKILL_LABEL[row.estimatedFrom].toLowerCase()}
                    </Tag>
                  ) : null}
                </span>
                <span className="text-sm text-muted tabular-nums">
                  <span className="font-semibold text-ink">{value}</span> ± {spread}
                </span>
              </div>
              <span aria-hidden="true" className="relative block h-2 rounded-full bg-sunken hc:border hc:border-line-strong">
                <span className="absolute inset-y-0 rounded-full bg-[var(--chart-band)]" style={{ left: pos(value - spread), right: `calc(100% - ${pos(value + spread)})` }} />
                <span
                  className={cn('absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2', row.estimatedFrom ? 'border-thread bg-surface' : 'border-surface bg-thread')}
                  style={{ left: pos(value) }}
                />
              </span>
            </li>
          );
        })}
      </ul>
      {anyBorrowed ? (
        <p className="mt-4 text-sm text-muted">
          A skill marked “from” another has little evidence of its own yet, so it is estimated from its neighbour, a little lower and less sure. It becomes its own measure as you practise it.
        </p>
      ) : null}
    </Panel>
  );
}

/* ───────────────────────────── words ───────────────────────────── */

const STAGE_LABEL: Record<WordRow['stage'], string> = { introduced: 'new', learning: 'learning', known: 'known', lapsed: 'slipped' };

function WordList({ lang, rows, showSource = false }: { lang: LangCode; rows: WordRow[]; showSource?: boolean }) {
  return (
    <ul className="flex flex-col divide-y divide-line">
      {rows.map((row) => (
        <li key={row.itemId} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2.5">
            <span className="tl tl-sm !leading-snug text-ink" {...langAttrs(lang)}>
              {row.text}
            </span>
            {row.rom ? (
              <span className="text-sm text-muted" {...romanAttrs(lang)}>
                {row.rom}
              </span>
            ) : null}
            {row.en ? <span className="min-w-0 truncate text-sm text-muted">{row.en}</span> : null}
          </span>
          {showSource ? (
            <span className="inline-flex shrink-0 items-center text-subtle" title={row.source === 'lookup' ? 'Looked up' : 'From the camera'}>
              {row.source === 'lookup' ? <Search className="size-4" aria-hidden="true" /> : <Camera className="size-4" aria-hidden="true" />}
              <span className="sr-only">{row.source === 'lookup' ? 'looked up' : 'from the camera'}</span>
            </span>
          ) : null}
          <Tag tone={row.stage === 'known' ? 'known' : row.stage === 'lapsed' ? 'neutral' : row.stage === 'learning' ? 'primary' : 'new'}>{STAGE_LABEL[row.stage]}</Tag>
        </li>
      ))}
    </ul>
  );
}

function Words({ lang, words }: { lang: LangCode; words: ReturnType<typeof wordSummary> }) {
  return (
    <Panel id="words-heading" title="Your words">
      <h3 className="font-sans text-sm font-semibold text-ink">Recently learned</h3>
      <div className="mt-2">
        {words.recent.length > 0 ? <WordList lang={lang} rows={words.recent} /> : <p className="text-sm text-muted">Words appear here once you have recalled them unaided at least once.</p>}
      </div>
      <h3 className="mt-6 font-sans text-sm font-semibold text-ink">From your lens and lookups</h3>
      {words.own.length > 0 ? (
        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-subtle">
          <span className="inline-flex items-center gap-1">
            <Search className="size-3.5" aria-hidden="true" /> looked up
          </span>
          <span className="inline-flex items-center gap-1">
            <Camera className="size-3.5" aria-hidden="true" /> from the camera
          </span>
        </p>
      ) : null}
      <div className="mt-2">
        {words.own.length > 0 ? (
          <>
            <WordList lang={lang} rows={words.own} showSource />
            {words.ownTotal > words.own.length ? <p className="mt-2 text-sm text-muted">And {(words.ownTotal - words.own.length).toLocaleString('en')} more. They come back in your stories and reviews.</p> : null}
          </>
        ) : (
          <p className="text-sm text-muted">
            Anything you look up in the dictionary or catch with the camera is kept here and worked into what you read and review next.{' '}
            <Link to="/lens" className="tap-area inline-block font-semibold text-primary-ink underline underline-offset-4">
              Open the lens
            </Link>
          </p>
        )}
      </div>
    </Panel>
  );
}

/* ───────────────────────────── can-do ───────────────────────────── */

function CanDo({ lang, state }: { lang: LangCode; state: LearnerState }) {
  const { content } = useServices();
  const model = useModelConnections();
  const [tasks, setTasks] = useState<TaskScenario[] | null>(null);
  const achieved = state.canDo ?? [];

  useEffect(() => {
    if (achieved.length === 0) return;
    let live = true;
    content
      .tasks(lang)
      .then((list) => {
        if (live) setTasks(list);
      })
      .catch(() => {
        if (live) setTasks([]);
      });
    return () => {
      live = false;
    };
  }, [content, lang, achieved.length]);

  const lines = useMemo(() => {
    const byId = new Map((tasks ?? []).map((task) => [task.id, task]));
    // One line per task, dated from the first time its goal was met: a task replayed in another
    // variation is the same thing the learner can do, not a second one.
    const first = new Map<string, (typeof achieved)[number]>();
    for (const entry of achieved) {
      const known = first.get(entry.taskId);
      if (!known || entry.achievedAt < known.achievedAt) first.set(entry.taskId, entry);
    }
    return [...first.values()]
      .sort((a, b) => b.achievedAt - a.achievedAt)
      .map((entry) => ({ ...entry, statement: byId.get(entry.taskId)?.canDo ?? null }))
      .filter((entry): entry is typeof entry & { statement: string } => entry.statement !== null);
  }, [achieved, tasks]);
  const distinct = useMemo(() => new Set(achieved.map((entry) => entry.taskId)).size, [achieved]);

  return (
    <Panel id="cando-heading" title="What you can do" lead={`${LEVEL_NAME[state.fluency.cefr]} level. Each line is something you have actually managed in a conversation.`}>
      {achieved.length === 0 ? (
        <p className="text-sm text-muted">
          Nothing here yet. Each conversation task you get through adds a line.
          {model.connected || model.loading ? '' : ' Conversation tasks need a model to talk with.'}
          {model.connected || model.loading ? null : (
            <>
              {' '}
              <Link to="/connect" className="tap-area inline-block font-semibold text-primary-ink underline underline-offset-4">
                Connect one
              </Link>
            </>
          )}
        </p>
      ) : tasks === null ? (
        <Skeleton lines={3} />
      ) : (
        <ul className="flex flex-col gap-3">
          {lines.map((line) => (
            <li key={line.taskId} className="flex items-start gap-3">
              <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-moss-soft text-moss-ink" aria-hidden="true">
                <Check className="size-4" strokeWidth={3} />
              </span>
              <span className="min-w-0 flex-1 text-ink">
                {line.statement}
                <span className="block text-xs text-subtle">first on {new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(line.achievedAt))}</span>
              </span>
            </li>
          ))}
          {lines.length < distinct ? <li className="text-sm text-muted">And {distinct - lines.length} more from tasks that are no longer in the course.</li> : null}
        </ul>
      )}
    </Panel>
  );
}

/* ───────────────────────────── balance ───────────────────────────── */

function Balance({ state }: { state: LearnerState }) {
  const target = state.strands.target;
  const shifted = target ? STRANDS.filter((strand) => Math.abs((target[strand] ?? 0.25) - 0.25) > 0.03) : [];
  const pct = (strand: Strand) => `${Math.round((target?.[strand] ?? 0.25) * 100)}%`;
  return (
    <Panel id="balance-heading" title="Balance over the last 7 days" lead="Four kinds of practice. The app steers towards the one that has had least of its share — you do not have to.">
      <StrandBalance balance={state.strands} />
      <p className="mt-4 text-sm text-muted">
        {target && shifted.length > 0
          ? `Each centre mark is that strand’s aim. For now the aim is tilted: ${STRANDS.map((strand) => `${STRAND_LABEL[strand].short.toLowerCase()} ${pct(strand)}`).join(', ')} — more focused study while sounds and script settle in.`
          : 'The centre mark is the aim, about a quarter each; anywhere in the shaded zone is fine. This is a balance, not a score.'}
      </p>
    </Panel>
  );
}

/* ───────────────────────────── this week ───────────────────────────── */

function weekWords(done: number, goal: number): string {
  if (done >= goal) return done > goal ? 'More than you set out to do.' : 'That is the aim you set for the week.';
  if (done === 0) return 'No days yet. Whenever you are ready — nothing is lost by waiting.';
  return `${goal - done} more would meet your aim. If the week goes otherwise, nothing is lost: it simply starts again on Monday.`;
}

function Week({ state, profile, onRecordGoal }: { state: LearnerState; profile: Profile; onRecordGoal: (days: number) => Promise<void> }) {
  const { week } = state;
  const [editing, setEditing] = useState(false);
  const goal = week.goalDays || profile.weeklyGoalDays;
  const studied = new Set(
    week.days.map((day) => {
      const [y, m, d] = day.split('-').map(Number);
      return (new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)).getUTCDay() + 6) % 7;
    }),
  );
  return (
    <Panel id="week-heading" title="This week">
      <p className="text-muted">
        <span className="font-semibold text-ink">
          {week.daysThisWeek} of {goal} days.
        </span>{' '}
        {weekWords(week.daysThisWeek, goal)}
      </p>
      <ol className="relative mt-5 flex justify-between gap-1 overflow-hidden" aria-label="Days studied this week">
        {WEEKDAYS.map(([short, full], index) => {
          const done = studied.has(index);
          return (
            <li key={full} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
              <span className={cn('inline-flex aspect-square w-full max-w-9 items-center justify-center rounded-full border', done ? 'border-transparent bg-moss-soft text-moss-ink' : 'border-line text-transparent')}>
                <Check className="size-4 max-w-[60%]" aria-hidden="true" strokeWidth={3} />
              </span>
              <span className="text-xs text-muted">
                <span aria-hidden="true">{short}</span>
                <span className="sr-only">
                  {full}: {done ? 'studied' : 'not studied'}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
      {editing ? (
        <div className="mt-5">
          <p className="mb-2 text-sm font-medium text-ink">Days a week to aim for</p>
          <SegmentedControl
            label="Days a week to aim for"
            fullWidth
            size="sm"
            value={goal}
            onChange={(days) => {
              setEditing(false);
              void onRecordGoal(days);
            }}
            options={GOAL_DAYS.map((days) => ({ value: days, label: String(days), ariaLabel: `${days} days a week` }))}
          />
        </div>
      ) : (
        <Button variant="ghost" size="sm" className="mt-4 -ms-3.5" onClick={() => setEditing(true)}>
          Change the aim
        </Button>
      )}
    </Panel>
  );
}

/* ───────────────────────────── hours ───────────────────────────── */

function Hours({ info, state, next }: { info: LanguageInfo; state: LearnerState; next: string | null }) {
  const { fluency } = state;
  const ahead = fluency.hoursToNext ? hoursAhead(fluency.hoursToNext) : null;
  return (
    <Panel id="hours-heading" title="Hours">
      <p className="text-muted">
        <span className="font-semibold text-ink">{studyTime(fluency.studyMs)} studied so far.</span>{' '}
        {next ? (ahead ? `At your recent pace, ${next} is about ${ahead.count} study ${ahead.unit} away.` : `There is not enough data yet to say how far ${next} is at your own pace.`) : ''}
      </p>
      <p className="mt-4 flex items-start gap-2 text-sm text-muted">
        <BookOpen className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>
          For scale: the US Foreign Service Institute allows about {info.fsiClassHours.toLocaleString('en')} class hours for English speakers to reach professional working proficiency in {info.name} (roughly C1). Those are full-time,
          hand-picked learners with a teacher — a yardstick, not a promise. Time is recorded here for your information; it does not move the score.
        </span>
      </p>
    </Panel>
  );
}

/* ───────────────────────────── keeping a copy ───────────────────────────── */

const INVITE_DISMISSED = 'continuo.progress.invite-dismissed';

/**
 * Once there is something worth keeping: with the learner's own server, a gentle invitation to
 * sign in to it; in app-only hosting (no accounts anywhere), a quiet pointer to Export.
 */
function Keep({ state }: { state: LearnerState }) {
  const { server } = useServices();
  const account = useAccount();
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return sessionStorage.getItem(INVITE_DISMISSED) === '1';
    } catch {
      return false;
    }
  });
  if (!worthKeeping(state)) return null;

  if (!server.sync) {
    return (
      <p className="mt-6 text-sm text-muted">
        All of this is stored on this device only.{' '}
        <Link to="/settings" className="font-semibold text-primary-ink underline underline-offset-4">
          Export a copy
        </Link>{' '}
        whenever you like — it is yours to keep or move.
      </p>
    );
  }
  if (account !== null || dismissed) return null;
  return (
    <>
      <Banner
        tone="info"
        className="mt-6"
        title="Keep this in step across your devices"
        action={
          <Button size="sm" variant="secondary" className="max-w-full" onClick={() => setOpen(true)}>
            {server.signup === false ? 'Sign in' : 'Sign in or create an account'}
          </Button>
        }
        onDismiss={() => {
          setDismissed(true);
          try {
            sessionStorage.setItem(INVITE_DISMISSED, '1');
          } catch {
            // it will be offered again next time
          }
        }}
      >
        Right now your progress is on this device only. Sign in to this server and what you have learned here is added to your account, ready on your phone and computer alike.
      </Banner>
      <SignInSheet open={open} mode="signup" onClose={() => setOpen(false)} />
    </>
  );
}
