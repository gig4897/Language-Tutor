/**
 * The per-language model check, shown honestly: good, usable with mistakes, or not recommended —
 * with the notes, the score and the parts it was made of. A poor result is never hidden.
 */
import { LANGUAGES } from '@/contracts/languages';
import type { LangCode, ModelFitness } from '@/contracts';
import { Banner, Button, FitnessTag, Spinner } from '@/ui';
import { timeAgo } from '../account/format';
import type { CheckProgress } from './quick-check';
import { sectionLabel } from './quick-check';

export type CheckState =
  | { status: 'running'; progress: CheckProgress | null }
  | { status: 'failed'; title: string; hint: string }
  | { status: 'cancelled' };

const SUMMARY: Record<ModelFitness['verdict'], (language: string) => string> = {
  good: (language) => `This model handled the ${language} check well. It is a sound choice of tutor.`,
  marginal: (language) => `This model can tutor ${language}, but it made mistakes in the check. Expect some odd sentences; the app verifies what it can and falls back to built-in material when an answer does not hold up.`,
  poor: (language) => `This model did badly on the ${language} check, so it is not recommended as your tutor. You can still use it — reviews, script practice and the dictionary do not depend on it — but a stronger model will teach better.`,
};

export interface FitnessPanelProps {
  lang: LangCode;
  fitness: ModelFitness | null;
  check: CheckState | null;
  /** Start (or repeat) the check. Absent when it cannot be run right now. */
  onRun?: () => void;
  onCancel?: () => void;
  /** Why the check cannot be run, when `onRun` is absent. */
  unavailable?: string;
}

export function FitnessPanel({ lang, fitness, check, onRun, onCancel, unavailable }: FitnessPanelProps) {
  const language = LANGUAGES[lang].name;

  if (check?.status === 'running') {
    const { progress } = check;
    const pct = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;
    return (
      <div className="rounded-lg bg-sunken p-4">
        <div className="flex items-start gap-3">
          <Spinner size="sm" label="" className="mt-1 text-primary" />
          <div className="min-w-0 flex-1" role="status">
            <p className="font-medium text-ink">Checking how well it handles {language}</p>
            <p className="text-sm text-muted">{progress ? `${progress.done} of ${progress.total} questions done` : 'Starting…'}</p>
          </div>
          {onCancel ? (
            <Button variant="ghost" size="sm" onClick={onCancel}>
              Stop
            </Button>
          ) : null}
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-label={`${language} model check`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <div className="h-full rounded-full bg-thread transition-[width] duration-200 ease-soft" style={{ width: `${Math.max(pct, 3)}%` }} />
        </div>
        <p className="mt-2.5 text-sm text-muted">
          A short exam built from the course itself: structure, grammar, vocabulary, script and how it behaves as a tutor. It uses a small amount of your model’s time. You can start learning meanwhile.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {fitness ? (
        <div className="rounded-lg bg-sunken p-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <FitnessTag verdict={fitness.verdict} language={language} />
            <span className="text-sm text-muted">
              {Math.round(fitness.score * 100)} out of 100 on the short check · {timeAgo(fitness.checkedAt)}
            </span>
          </div>
          <p className="mt-2.5 text-sm text-ink">{SUMMARY[fitness.verdict](language)}</p>
          {fitness.notes.length > 0 ? (
            <ul className="mt-2.5 flex list-disc flex-col gap-1 ps-5 text-sm text-muted">
              {fitness.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          ) : null}
          {Object.keys(fitness.sections).length > 0 ? (
            <details className="group mt-2">
              <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-sm font-medium text-primary-ink hover:underline [&::-webkit-details-marker]:hidden">
                <svg viewBox="0 0 16 16" className="size-3.5 transition-transform duration-150 group-open:rotate-90" aria-hidden="true">
                  <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                What was checked
              </summary>
              <ul className="flex flex-col gap-2.5 pb-1">
                {Object.entries(fitness.sections).map(([id, score]) => (
                  <li key={id}>
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="text-ink">{sectionLabel(id)}</span>
                      <span className="text-muted tabular-nums">{Math.round(score * 100)}%</span>
                    </div>
                    <span aria-hidden="true" className="mt-1 block h-1.5 rounded-full bg-line">
                      <span className="block h-full rounded-full bg-thread" style={{ width: `${Math.max(2, Math.round(score * 100))}%` }} />
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-subtle">Exam version {fitness.examVersion}. Scored automatically against the course’s own vetted content.</p>
            </details>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-muted">
          Not checked for {language} yet. A short exam shows whether this model is good enough to tutor it — some models are fine in one language and weak in another.
        </p>
      )}

      {check?.status === 'failed' ? (
        <Banner tone="correction" live title={check.title}>
          {check.hint} {fitness ? 'The earlier result is kept.' : 'You can still use the model; it just has not been checked.'}
        </Banner>
      ) : null}
      {check?.status === 'cancelled' ? (
        <p className="text-sm text-muted" role="status">
          The check was stopped before it finished, so there is no {fitness ? 'new ' : ''}result.
        </p>
      ) : null}

      {onRun ? (
        <div>
          <Button variant={fitness ? 'ghost' : 'tonal'} size="sm" onClick={onRun}>
            {fitness ? 'Check again' : `Check it for ${language}`}
          </Button>
        </div>
      ) : unavailable ? (
        <p className="text-sm text-muted">{unavailable}</p>
      ) : null}
    </div>
  );
}
