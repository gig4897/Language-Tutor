/**
 * /progress — PLACEHOLDER. The fluency score over time is the app's one motivator, so this
 * screen is built around the chart. Sample data; the real screen (wave 2) reads LearnerState.
 *
 * Rule 12: competence information only — score, words known, can-do milestones and a forgiving
 * "days this week". No streaks, XP, hearts or leagues, and nothing here is tied to time-on-app.
 */
import { Check, Circle } from 'lucide-react';
import { SKILLS } from '@/contracts/learner';
import type { Skill } from '@/contracts';
import { SAMPLE_STRANDS, SAMPLE_WEEK, sampleFluency } from '@/ui/sample/data';
import { Card, cn, FluencyChart, LEVEL_NAME, LevelBadge, StrandBalance } from '@/ui';
import { useActiveLang } from '../hooks';
import { Page } from '../shell/Page';

const SKILL_LABEL: Record<Skill, string> = { listening: 'Listening', speaking: 'Speaking', reading: 'Reading', writing: 'Writing' };
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MILESTONES = [
  { text: 'I can greet someone and introduce myself.', done: true },
  { text: 'I can order food and say what I want.', done: true },
  { text: 'I can ask where something is and follow the answer.', done: false },
];

export default function Progress() {
  const { info } = useActiveLang();
  const fluency = sampleFluency();
  const week = SAMPLE_WEEK;
  const score = Math.round(fluency.score);
  const next = fluency.cefr === 'pre-A1' ? 'A1' : fluency.cefr === 'C2' ? null : (['A2', 'B1', 'B2', 'C1', 'C2'] as const)[['A1', 'A2', 'B1', 'B2', 'C1'].indexOf(fluency.cefr)];
  const studied = new Set(week.days.map((day) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

  return (
    <Page title="Progress" eyebrow={info.name}>
      <Card as="section" aria-labelledby="fluency-heading" padding="lg">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
          <div>
            <h2 id="fluency-heading" className="eyebrow !font-sans">
              Fluency score
            </h2>
            <p className="mt-1 flex items-end gap-4">
              <span className="numeral text-score text-ink">{score}</span>
              <span className="mb-2 flex flex-col items-start gap-1.5">
                <LevelBadge level={fluency.cefr} progress={fluency.levelProgress} showName />
                <span className="text-sm text-muted">
                  likely {Math.round(fluency.lo)}–{Math.round(fluency.hi)}
                </span>
              </span>
            </p>
          </div>
          <p className="max-w-xs text-muted">
            {next ? (
              <>
                <span className="font-semibold text-ink">{Math.round(fluency.levelProgress * 100)}% of the way to {next}.</span>{' '}
              </>
            ) : null}
            It moves only on what you show you can do, never on time spent.
          </p>
        </div>
        <FluencyChart className="mt-6" history={fluency.history} height={240} />
      </Card>

      <Card as="section" aria-label="In numbers" padding="none" className="mt-4 grid divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <StatTile label="Words you know" value={fluency.wordsKnown.toLocaleString('en')} note={fluency.vocabEstimate ? `about ${fluency.vocabEstimate.value} in all, likely ${fluency.vocabEstimate.lo}–${fluency.vocabEstimate.hi}` : undefined} />
        <StatTile label={next ? `Study hours to ${next}` : 'Study hours'} value={fluency.hoursToNext ? `${fluency.hoursToNext.lo}–${fluency.hoursToNext.hi}` : '—'} note="at your own recent pace" />
        <StatTile label="Time studied" value={`${Math.round(fluency.studyMs / 3_600_000)} h`} note="for the record — it does not move the score" />
      </Card>

      <div className="mt-4 grid gap-4 desk:grid-cols-2">
        <Card as="section" aria-labelledby="skills-heading">
          <h2 id="skills-heading" className="text-xl text-ink">
            The four skills
          </h2>
          <p className="mt-1 text-sm text-muted">Each is measured on its own. The band shows how sure the estimate is.</p>
          <ul className="mt-5 flex flex-col gap-4">
            {SKILLS.map((skill) => {
              const estimate = fluency.bySkill[skill];
              const value = Math.round(estimate.theta * 100);
              const spread = Math.round(estimate.sigma * 100);
              const floor = Math.floor(Math.min(...SKILLS.map((s) => fluency.bySkill[s].theta * 100 - fluency.bySkill[s].sigma * 100)) / 50) * 50;
              const ceil = floor + 150;
              const pos = (v: number) => `${Math.max(0, Math.min(100, ((v - floor) / (ceil - floor)) * 100))}%`;
              return (
                <li key={skill}>
                  <div className="mb-1.5 flex items-baseline justify-between gap-3">
                    <span className="text-sm font-medium text-ink">{SKILL_LABEL[skill]}</span>
                    <span className="text-sm text-muted tabular-nums">
                      <span className="font-semibold text-ink">{value}</span> ± {spread}
                    </span>
                  </div>
                  <span aria-hidden="true" className="relative block h-2 rounded-full bg-sunken">
                    <span className="absolute inset-y-0 rounded-full bg-[var(--chart-band)]" style={{ left: pos(value - spread), right: `calc(100% - ${pos(value + spread)})` }} />
                    <span className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-thread" style={{ left: pos(value) }} />
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>

        <Card as="section" aria-labelledby="balance-heading">
          <h2 id="balance-heading" className="text-xl text-ink">
            Balance this week
          </h2>
          <p className="mt-1 text-sm text-muted">Four kinds of practice, about a quarter each. The centre mark is the aim.</p>
          <StrandBalance className="mt-5" balance={SAMPLE_STRANDS} />
        </Card>

        <Card as="section" aria-labelledby="week-heading">
          <h2 id="week-heading" className="text-xl text-ink">
            This week
          </h2>
          <p className="mt-1 text-muted">
            <span className="font-semibold text-ink">
              {week.daysThisWeek} of {week.goalDays} days.
            </span>{' '}
            Miss a day and nothing is lost — the week simply starts again on Monday.
          </p>
          <ol className="mt-5 flex justify-between gap-1" aria-label="Days studied this week">
            {WEEKDAYS.map((day, i) => {
              const done = studied.has(i);
              return (
                <li key={day} className="flex flex-1 flex-col items-center gap-1.5">
                  <span
                    className={cn(
                      'inline-flex size-9 items-center justify-center rounded-full border',
                      done ? 'border-transparent bg-moss-soft text-moss-ink' : 'border-line text-transparent',
                    )}
                  >
                    <Check className="size-4" aria-hidden="true" strokeWidth={3} />
                  </span>
                  <span className="text-xs text-muted">
                    {day}
                    <span className="sr-only">{done ? ': studied' : ': not yet'}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        </Card>

        <Card as="section" aria-labelledby="cando-heading">
          <h2 id="cando-heading" className="text-xl text-ink">
            What you can do
          </h2>
          <p className="mt-1 text-sm text-muted">
            {LEVEL_NAME[fluency.cefr]} level. Each line is something you have actually done in a conversation.
          </p>
          <ul className="mt-4 flex flex-col gap-3">
            {MILESTONES.map((item) => (
              <li key={item.text} className="flex items-start gap-3">
                <span className={cn('mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full', item.done ? 'bg-moss-soft text-moss-ink' : 'text-subtle')}>
                  {item.done ? <Check className="size-4" aria-hidden="true" strokeWidth={3} /> : <Circle className="size-4" aria-hidden="true" />}
                </span>
                <span className={item.done ? 'text-ink' : 'text-muted'}>
                  <span className="sr-only">{item.done ? 'Done: ' : 'Next: '}</span>
                  {item.text}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </Page>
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
