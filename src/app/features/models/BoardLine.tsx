/**
 * What the published results say about one model, in one line — shown where a model is picked
 * or has been connected. It is advice, never a gate: nothing here blocks a choice. If the
 * board cannot be loaded the line is simply not there.
 *
 * The learner's own in-app check (FitnessPanel) is separate and stays as it is. When the two
 * disagree, this says so and both are shown: the board tested the model as its maker serves
 * it; the learner's check is of the model as they run it.
 */
import { BadgeCheck, Ban, Check, CircleDashed, CircleQuestionMark, Sprout, TriangleExclamationPoint } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { LangCode, ModelFitness } from '@/contracts';
import { LANGUAGES } from '@/contracts/languages';
import { cn } from '@/ui';
import { useModelBoard } from './board';
import type { BoardLoader } from './board';
import { asVerdict, boardSentence, boardWord } from './match';
import type { Standing } from './standing';

const ICON: Record<Standing | 'unknown', ReactNode> = {
  recommended: <BadgeCheck className="mt-0.5 size-4 shrink-0 text-primary-ink" aria-hidden="true" />,
  provisional: <CircleDashed className="mt-0.5 size-4 shrink-0 text-primary-ink" aria-hidden="true" />,
  beginners: <Sprout className="mt-0.5 size-4 shrink-0 text-moss-ink" aria-hidden="true" />,
  fit: <Check className="mt-0.5 size-4 shrink-0 text-moss-ink" aria-hidden="true" />,
  usable: <TriangleExclamationPoint className="mt-0.5 size-4 shrink-0 text-saffron-ink" aria-hidden="true" />,
  poor: <Ban className="mt-0.5 size-4 shrink-0 text-terra-ink" aria-hidden="true" />,
  unknown: <CircleQuestionMark className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden="true" />,
};

const OWN_CHECK: Record<ModelFitness['verdict'], string> = {
  good: 'it did well',
  marginal: 'it made mistakes',
  poor: 'it did badly',
};

export interface BoardLineProps {
  /** The model id as the connection names it. */
  model: string;
  lang: LangCode;
  /** The learner's own check for this model and language, if there is one. */
  fitness?: ModelFitness | null;
  loader?: BoardLoader;
  className?: string;
}

export function BoardLine({ model, lang, fitness, loader, className }: BoardLineProps) {
  const state = useModelBoard(loader);
  if (state.status !== 'ready' || !model.trim()) return null;
  const language = LANGUAGES[lang].name;
  const word = boardWord(state.board, model, lang);
  const standing = word.kind === 'result' ? word.standing : null;
  const disagrees = fitness && standing ? asVerdict(standing) !== fitness.verdict : false;
  return (
    <p data-testid="board-line" data-board={standing ?? word.kind} className={cn('flex items-start gap-2 text-sm text-muted', className)}>
      {ICON[standing ?? 'unknown']}
      <span className="min-w-0">
        <span className="text-ink">{boardSentence(word, language)}</span>
        {disagrees && fitness ? (
          <span data-testid="board-disagrees">
            {' '}
            Your own check says otherwise: {OWN_CHECK[fitness.verdict]}. Both are shown — ours is of the model as its maker serves it, yours of the one you run.
          </span>
        ) : null}{' '}
        <Link to={`/models?lang=${lang}`} className="font-semibold whitespace-nowrap text-primary-ink underline underline-offset-4">
          All results
        </Link>
      </span>
    </p>
  );
}
