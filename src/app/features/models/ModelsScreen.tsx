/**
 * /models — the public page of model results.
 *
 * The owner's rule: recommend only what is acceptable at every level of training, show every
 * result all the same, and mark a recommendation by drawing a box round it — a solid box for
 * recommended, a dashed one for provisional (every automatic check is passed; its
 * conversations have still to be read), and a box round the whole row of a model recommended in every
 * language. Nothing is hidden or greyed out, and a verdict is always said in words.
 *
 * It needs nothing: no onboarding, no model, no server. The board is a static file, fetched
 * (see board.ts). On a phone the seven-column table becomes one language at a time.
 */
import { ArrowLeft, ArrowRight, BadgeCheck, Ban, Check, CircleDashed, Clock, Cloud, HardDrive, Sprout, TriangleExclamationPoint } from 'lucide-react';
import { useId, useMemo, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import type { BoardModel, LangCode, ModelBoard } from '@/contracts';
import { isLangCode, LANG_CODES, LANGUAGES } from '@/contracts/languages';
import { Banner, Button, cn, SegmentedControl, Skeleton, Switch, Tag, ThreadMark, useA11yPref } from '@/ui';
import { BRAND } from '../../brand';
import { FALLBACK_LANG, useLangStore } from '../../hooks';
import { Page, Section } from '../../shell/Page';
import { useModelBoard } from './board';
import type { BoardLoader } from './board';
import { filterModels, languageName, picksEverywhere, picksFor, recommendationState, rowBox, sizeLabel, STANDING_TEXT, subScores, viewCell } from './standing';
import type { Box, BoardFilter, CellView, KindFilter, SortBy, Standing } from './standing';

const DATE_FMT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const dateOf = (iso: string): string => {
  const at = Date.parse(iso);
  return Number.isNaN(at) ? iso : DATE_FMT.format(new Date(at));
};

/** The box itself. Unboxed things have no border at all, so a box always means something. */
const BOX_CLASS: Record<'solid' | 'dashed' | 'none', string> = {
  solid: 'border-2 border-solid border-primary',
  dashed: 'border-2 border-dashed border-primary',
  none: 'border-2 border-transparent',
};
const boxClass = (box: Box): string => BOX_CLASS[box ?? 'none'];

/**
 * Seven language columns need room: the table is for wide screens (the design system's `wide:`
 * breakpoint, 1180 px) at ordinary text sizes. Anything narrower, or larger text, gets the
 * one-language list — the same results and the same boxes, a language at a time.
 */
const WIDE = '(min-width: 73.75rem)';
const wideMedia = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(WIDE) : null);
function useRoomForTable(): boolean {
  const wide = useSyncExternalStore(
    (listener) => {
      const media = wideMedia();
      media?.addEventListener?.('change', listener);
      return () => media?.removeEventListener?.('change', listener);
    },
    () => wideMedia()?.matches ?? false,
    () => false,
  );
  const textScale = useA11yPref('textScale');
  return wide && textScale <= 1.2;
}

const ICON: Record<Standing, ReactNode> = {
  recommended: <BadgeCheck className="size-4 shrink-0 text-primary-ink" aria-hidden="true" />,
  provisional: <CircleDashed className="size-4 shrink-0 text-primary-ink" aria-hidden="true" />,
  beginners: <Sprout className="size-4 shrink-0 text-moss-ink" aria-hidden="true" />,
  fit: <Check className="size-4 shrink-0 text-moss-ink" aria-hidden="true" />,
  usable: <TriangleExclamationPoint className="size-4 shrink-0 text-saffron-ink" aria-hidden="true" />,
  poor: <Ban className="size-4 shrink-0 text-terra-ink" aria-hidden="true" />,
};

export interface ModelsScreenProps {
  /** Where the board comes from. Tests pass their own. */
  loader?: BoardLoader;
  /** Force the wide table or the one-language list (default: by screen width). */
  layout?: 'table' | 'list';
}

export function ModelsScreen({ loader, layout }: ModelsScreenProps) {
  const state = useModelBoard(loader);
  const location = useLocation();
  const navigate = useNavigate();
  // Opened from inside the app: offer the way back. Opened cold (a shared link): offer the app.
  const arrivedInApp = location.key !== 'default';

  return (
    <div className="min-h-dvh">
      <header className="pt-safe px-safe">
        <div className="mx-auto flex min-h-15 w-full max-w-[82rem] items-center gap-3 px-(--page-gutter) pt-2 desk:px-8 desk:pt-4 wide:px-10">
          <Link to="/" aria-label={`${BRAND.name} — home`} className="-ms-1.5 flex shrink-0 items-center gap-2.5 rounded-lg p-1.5">
            <ThreadMark size={2} />
            <span className="display text-xl text-ink">{BRAND.name}</span>
          </Link>
          <span className="flex-1" />
          {arrivedInApp ? (
            <Button variant="ghost" size="sm" leading={<ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />} onClick={() => void navigate(-1)}>
              Back
            </Button>
          ) : (
            <Link to="/" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary-ink underline underline-offset-4">
              Open the app
              <ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" />
            </Link>
          )}
        </div>
      </header>
      <main id="main">
        <Page className="!max-w-[82rem]" title="Model results" lead="How each model did as a language tutor, in the seven languages. A box marks what we recommend; every other result is here too.">
          {state.status === 'loading' ? (
            <div aria-busy="true">
              <span className="sr-only" role="status">
                Loading the results
              </span>
              <Skeleton variant="block" className="h-40" />
              <Skeleton variant="block" className="mt-4 h-72" />
            </div>
          ) : state.status === 'unavailable' ? (
            <Banner
              tone="offline"
              live
              title="The results could not be loaded"
              action={
                <Button size="sm" variant="secondary" onClick={state.retry}>
                  Try again
                </Button>
              }
            >
              They are a file on this site, and it did not arrive — you may be offline. Nothing else in the app depends on it, and any model can still be connected.
            </Banner>
          ) : (
            <Board board={state.board} layout={layout} />
          )}
        </Page>
      </main>
    </div>
  );
}

/* ───────────────────────────── the board ───────────────────────────── */

function Board({ board, layout }: { board: ModelBoard; layout?: 'table' | 'list' }) {
  const chosen = useLangStore((store) => store.chosen);
  const [params] = useSearchParams();
  const asked = params.get('lang');
  const roomy = useRoomForTable();
  const shape = layout ?? (roomy ? 'table' : 'list');
  /** The language a one-language view opens on: the one asked for, else the learner's own. */
  const home: LangCode = isLangCode(asked) ? asked : (chosen ?? FALLBACK_LANG);

  const [kind, setKind] = useState<KindFilter>('all');
  const [lang, setLang] = useState<LangCode | 'all'>(isLangCode(asked) ? asked : 'all');
  const [boxedOnly, setBoxedOnly] = useState(false);
  const [sort, setSort] = useState<SortBy>('size');

  // The list shows one language at a time; "all" there means the home language.
  const shownLang: LangCode | 'all' = shape === 'list' && lang === 'all' ? home : lang;
  const filter: BoardFilter = { kind, lang: shownLang, boxedOnly, sort };
  const rows = useMemo(() => filterModels(board, filter), [board, kind, shownLang, boxedOnly, sort]);
  const standing = useMemo(() => recommendationState(board), [board]);
  const provisionalOnly = standing === 'provisional' || (board.conversationPending === true && standing !== 'settled' && standing !== 'mixed');

  return (
    <>
      <Recommended board={board} state={standing} provisionalOnly={provisionalOnly} first={isLangCode(asked) ? asked : chosen} />

      <Section title="All results" description="Score out of 100 on the exam, and the verdict in words. Nothing is left out.">
        <BoxKey state={standing} rows={shape === 'table'} />
        <Filters
          kind={kind}
          onKind={setKind}
          lang={shownLang}
          onLang={setLang}
          allowAll={shape === 'table'}
          boxedOnly={boxedOnly}
          onBoxedOnly={setBoxedOnly}
          boxedHint={standing === 'settled' ? 'Only the boxed models.' : 'Only the boxed models, provisional ones included.'}
          sort={sort}
          onSort={setSort}
        />
        <p className="mt-4 text-sm text-muted" role="status">
          {rows.length === board.models.length ? `All ${board.models.length} models.` : `${rows.length} of ${board.models.length} models.`}
          {shownLang !== 'all' ? ` ${languageName(shownLang)} only.` : ''}
        </p>
        {rows.length === 0 ? (
          <p className="mt-4 rounded-lg bg-sunken p-4 text-muted">No model matches these choices. Clear one to see more.</p>
        ) : shape === 'table' ? (
          <ResultsTable board={board} rows={rows} langs={shownLang === 'all' ? LANG_CODES : [shownLang]} />
        ) : (
          <ResultsList board={board} rows={rows} lang={shownLang === 'all' ? home : shownLang} />
        )}
      </Section>

      <HowToRead board={board} />
    </>
  );
}

/* ───────────────────────────── 1 · what we recommend ───────────────────────────── */

const NOTE: Record<'provisional' | 'mixed' | 'none', string> = {
  provisional: 'These are provisional: the models below pass every automatic check, and their conversations have still to be read.',
  mixed: 'A dashed box is provisional: that model passes every automatic check, and its conversations have still to be read.',
  none: 'Nothing is recommended yet. Every result so far is in the table below.',
};

function Recommended({ board, state, provisionalOnly, first }: { board: ModelBoard; state: ReturnType<typeof recommendationState>; provisionalOnly: boolean; first: LangCode | null }) {
  const everywhere = useMemo(() => picksEverywhere(board), [board]);
  const order = useMemo(() => (first ? [first, ...LANG_CODES.filter((code) => code !== first)] : [...LANG_CODES]), [first]);
  const note = state === 'none' ? NOTE.none : provisionalOnly ? NOTE.provisional : state === 'mixed' ? NOTE.mixed : null;

  return (
    <Section title={provisionalOnly ? 'What we recommend, for now' : 'What we recommend'} description="Only models that are fit to teach at every level, from a first word to a real conversation.">
      {note ? (
        <p data-testid="recommendation-note" className="rounded-lg bg-primary-soft px-4 py-3 text-ink">
          {note}
        </p>
      ) : null}

      {state === 'none' ? null : (
        <>
          <h3 className="mt-6 font-sans text-base font-semibold text-ink">In every language</h3>
          {everywhere.length > 0 ? (
            <ul className="mt-3 grid gap-3 sm:grid-cols-2" data-testid="recommended-everywhere">
              {everywhere.map(({ model, box }) => (
                <li key={model.id} data-box={box} className={cn('rounded-xl bg-surface p-4', boxClass(box))}>
                  <ModelName model={model} />
                  <p className="mt-1 text-sm text-muted">{box === 'solid' ? 'Recommended in all seven languages.' : 'Provisional in all seven languages.'}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-muted">No model is recommended in all seven yet. Language by language:</p>
          )}

          <h3 className="mt-8 font-sans text-base font-semibold text-ink">Language by language</h3>
          <p className="mt-1 text-sm text-muted">Models you can run yourself first, the smallest at the top with what it takes to run it; then cloud models.</p>
          {/* One language open (the learner's, when there is one), the rest a tap away: with
              a few dozen models tested, seven full lists at once would bury the table below. */}
          <ul className="mt-3 grid gap-2" data-testid="recommended-by-language">
            {order.map((code, index) => (
              <LanguagePicks key={code} board={board} lang={code} yours={code === first} open={index === 0} />
            ))}
          </ul>
        </>
      )}
    </Section>
  );
}

function LanguagePicks({ board, lang, yours, open: startOpen }: { board: ModelBoard; lang: LangCode; yours: boolean; open: boolean }) {
  const { open, cloud } = picksFor(board, lang);
  const headingId = useId();
  const total = open.length + cloud.length;
  const pick = ({ model, view }: { model: BoardModel; view: CellView }) => (
    <li key={model.id} data-box={view.box ?? undefined} data-model={model.id} className={cn('rounded-lg px-3 py-2', boxClass(view.box))}>
      <span className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-medium text-ink">{model.name}</span>
        {view.box === 'dashed' ? <span className="text-xs font-semibold text-primary-ink">provisional</span> : <span className="sr-only">recommended</span>}
      </span>
      {model.open && (sizeLabel(model) || model.hardware) ? (
        <span className="block text-sm text-muted">{[sizeLabel(model), model.hardware].filter(Boolean).join(' · ')}</span>
      ) : null}
    </li>
  );
  const group = (label: string, icon: ReactNode, picks: Array<{ model: BoardModel; view: CellView }>) =>
    picks.length > 0 ? (
      <>
        <p className="mt-3 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted uppercase">
          {icon}
          {label}
        </p>
        <ul className="mt-1.5 grid gap-1.5 sm:grid-cols-2 wide:grid-cols-3">{picks.map(pick)}</ul>
      </>
    ) : null;
  return (
    <li className="rounded-xl bg-sunken" data-lang={lang}>
      <details className="group" open={startOpen}>
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 [&::-webkit-details-marker]:hidden">
          <svg viewBox="0 0 16 16" className="size-3.5 shrink-0 text-muted transition-transform duration-150 group-open:rotate-90" aria-hidden="true">
            <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <h4 id={headingId} className="flex flex-1 flex-wrap items-baseline gap-x-2 font-sans text-base font-semibold text-ink">
            {languageName(lang)}
            {yours ? <span className="text-xs font-medium text-muted">your language</span> : null}
          </h4>
          <span className="shrink-0 text-sm text-muted">{total === 0 ? 'none yet' : total === 1 ? '1 model' : `${total} models`}</span>
        </summary>
        <div className="px-4 pb-4">
          {total === 0 ? (
            <p className="text-sm text-muted">Nothing recommended for {languageName(lang)} yet.</p>
          ) : (
            <div aria-labelledby={headingId} role="group">
              {group('Run it yourself', <HardDrive className="size-3.5" aria-hidden="true" />, open)}
              {group('Cloud', <Cloud className="size-3.5" aria-hidden="true" />, cloud)}
            </div>
          )}
        </div>
      </details>
    </li>
  );
}

function ModelName({ model }: { model: BoardModel }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="font-semibold break-words text-ink">{model.name}</span>
      <Tag tone="outline" icon={model.open ? <HardDrive className="size-3.5" /> : <Cloud className="size-3.5" />}>
        {model.open ? 'Open' : 'Cloud'}
      </Tag>
    </span>
  );
}

/** What it is and what it takes: "31B · 24 GB GPU or 32 GB Mac", or nothing for a cloud model. */
function ModelMeta({ model }: { model: BoardModel }) {
  const facts = model.open ? [sizeLabel(model), model.hardware].filter(Boolean).join(' · ') : '';
  return (
    <>
      {facts ? <span className="mt-0.5 block text-sm text-muted">{facts}</span> : null}
      {model.note ? <span className="mt-0.5 block text-sm text-subtle">{model.note}</span> : null}
    </>
  );
}

/* ───────────────────────────── 2 · all results ───────────────────────────── */

function BoxKey({ state, rows }: { state: ReturnType<typeof recommendationState>; rows: boolean }) {
  const swatch = (box: 'solid' | 'dashed') => <span aria-hidden="true" className={cn('inline-block h-5 w-8 shrink-0 rounded-md', BOX_CLASS[box])} />;
  return (
    <ul className="flex flex-col gap-x-6 gap-y-2 text-sm text-muted sm:flex-row sm:flex-wrap" aria-label="What the boxes mean">
      <li className="flex items-center gap-2">
        {swatch('solid')}
        <span>
          <span className="font-semibold text-ink">Solid box:</span> recommended{state === 'provisional' ? ' (none yet)' : ''}
        </span>
      </li>
      <li className="flex items-center gap-2">
        {swatch('dashed')}
        <span>
          <span className="font-semibold text-ink">Dashed box:</span> provisional — its conversations have still to be read
        </span>
      </li>
      {rows ? (
        <li className="flex items-center gap-2">
          {/* Drawn as the rows are today: dashed while every recommendation is provisional. */}
          <span aria-hidden="true" data-testid="row-key" data-drawn={state === 'provisional' ? 'dashed' : 'solid'} className={cn('inline-block h-5 w-12 shrink-0 rounded-md', BOX_CLASS[state === 'provisional' ? 'dashed' : 'solid'])} />
          <span>
            <span className="font-semibold text-ink">A boxed row:</span> in all seven languages
          </span>
        </li>
      ) : null}
    </ul>
  );
}

function Filters(props: {
  kind: KindFilter;
  onKind: (kind: KindFilter) => void;
  lang: LangCode | 'all';
  onLang: (lang: LangCode | 'all') => void;
  allowAll: boolean;
  boxedOnly: boolean;
  onBoxedOnly: (value: boolean) => void;
  boxedHint: string;
  sort: SortBy;
  onSort: (sort: SortBy) => void;
}) {
  const langId = useId();
  return (
    <div className="mt-5 flex flex-wrap items-end gap-x-6 gap-y-4 rounded-xl bg-sunken p-4">
      <div>
        <p className="mb-1.5 text-sm font-medium text-ink" aria-hidden="true">
          Kind
        </p>
        <SegmentedControl
          size="sm"
          label="Kind of model"
          value={props.kind}
          onChange={props.onKind}
          options={[
            { value: 'all', label: 'All' },
            { value: 'open', label: 'Open', ariaLabel: 'Open models, which you can run yourself' },
            { value: 'cloud', label: 'Cloud', ariaLabel: 'Cloud models' },
          ]}
        />
      </div>
      <div className="w-full sm:w-auto">
        <label htmlFor={langId} className="mb-1.5 block text-sm font-medium text-ink">
          Language
        </label>
        <select
          id={langId}
          value={props.lang}
          onChange={(event) => props.onLang(isLangCode(event.target.value) ? event.target.value : 'all')}
          className="block min-h-11 w-full min-w-44 rounded-md border border-line-strong bg-raised px-3 text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:w-auto"
        >
          {props.allowAll ? <option value="all">All seven</option> : null}
          {LANG_CODES.map((code) => (
            <option key={code} value={code}>
              {LANGUAGES[code].name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <p className="mb-1.5 text-sm font-medium text-ink" aria-hidden="true">
          Order
        </p>
        <SegmentedControl
          size="sm"
          label="Order"
          value={props.sort}
          onChange={props.onSort}
          options={[
            { value: 'size', label: 'By size', ariaLabel: 'By size: the smallest open model first, then cloud models' },
            { value: 'name', label: 'By name' },
          ]}
        />
      </div>
      <Switch className="w-full sm:ms-auto sm:w-auto sm:max-w-xs" label="Recommended only" description={props.boxedHint} checked={props.boxedOnly} onChange={props.onBoxedOnly} />
    </div>
  );
}

/** One result: the score, the verdict in words with its icon, and — when asked — what it is made of. */
function Result({ view, detailed }: { view: CellView; detailed: boolean }) {
  const { cell, standing } = view;
  const parts = subScores(cell);
  return (
    <>
      <span className="numeral block text-2xl leading-tight text-ink">
        {Math.round(cell.score)}
        <span className="sr-only"> out of 100</span>
      </span>
      <span className="mt-0.5 flex items-start gap-1 text-xs leading-snug font-medium text-ink">
        {ICON[standing]}
        <span>{STANDING_TEXT[standing].short}</span>
      </span>
      {view.stale ? (
        <span className="mt-0.5 flex items-start gap-1 text-xs leading-snug text-muted">
          <Clock className="size-3.5 shrink-0" aria-hidden="true" />
          <span>Older result</span>
        </span>
      ) : null}
      {detailed ? (
        <span className="mt-2 block border-t border-line pt-2 text-start" data-testid="sub-scores">
          {parts.length > 0 ? (
            <span className="flex flex-col gap-0.5 text-xs text-muted">
              {parts.map((part) => (
                <span key={part.label} className="flex items-baseline justify-between gap-2">
                  <span>{part.label}</span>
                  <span className="font-semibold text-ink tabular-nums">{Math.round(part.value)}</span>
                </span>
              ))}
            </span>
          ) : (
            <span className="block text-xs text-muted">No sub-scores published.</span>
          )}
          {cell.conversation ? (
            <span className="mt-1 block text-xs text-muted">{cell.conversation.read ? 'Its conversations were read line by line, by an AI reader.' : 'Its conversations have not been read yet.'}</span>
          ) : (
            <span className="mt-1 block text-xs text-muted">Has not sat the conversation test.</span>
          )}
          {(cell.notes ?? []).map((note) => (
            <span key={note} className="mt-1 block text-xs text-ink">
              {note}
            </span>
          ))}
        </span>
      ) : null}
    </>
  );
}

function NotSat({ language }: { language: string }) {
  return (
    <span className="block px-2 py-1.5 text-xs text-muted">
      Not tested<span className="sr-only"> for {language}</span>
    </span>
  );
}

function ResultsTable({ board, rows, langs }: { board: ModelBoard; rows: BoardModel[]; langs: readonly LangCode[] }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const captionId = useId();
  const toggle = (id: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return (
    <div role="region" aria-labelledby={captionId} tabIndex={0} className="mt-3 overflow-x-auto rounded-xl">
      <table className={cn('w-full border-separate border-spacing-x-0 border-spacing-y-2 text-start', langs.length > 1 ? 'table-fixed' : 'max-w-xl')}>
        <caption id={captionId} className="sr-only">
          Exam score out of 100 and verdict for each model in each language. A solid box marks a recommendation, a dashed box a provisional one, and a boxed row a model recommended in every language.
        </caption>
        <colgroup>
          <col className={langs.length > 1 ? 'w-60' : undefined} />
          {langs.map((lang) => (
            <col key={lang} />
          ))}
        </colgroup>
        <thead>
          <tr>
            <th scope="col" className="px-3 pb-1 text-start text-xs font-semibold text-muted">
              Model
            </th>
            {langs.map((lang) => (
              <th key={lang} scope="col" className="px-1.5 pb-1 text-start text-xs font-semibold text-muted">
                {languageName(lang)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((model) => {
            const whole = rowBox(model, board.thresholds);
            const detailed = open.has(model.id);
            // The row's box is drawn on its cells: top and bottom on each, the ends on the first and last.
            const edge = whole === 'solid' ? 'border-solid border-primary' : whole === 'dashed' ? 'border-dashed border-primary' : 'border-transparent';
            return (
              <tr key={model.id} data-model={model.id} data-row-box={whole ?? undefined}>
                <th scope="row" className={cn('rounded-s-xl border-y-2 border-s-2 bg-surface px-3 py-2.5 text-start align-top font-normal', edge)}>
                  <ModelName model={model} />
                  <ModelMeta model={model} />
                  {whole ? <span className="mt-1 block text-xs font-semibold text-primary-ink">{whole === 'solid' ? 'Recommended in all seven' : 'Provisional in all seven'}</span> : null}
                  <button
                    type="button"
                    aria-expanded={detailed}
                    onClick={() => toggle(model.id)}
                    className="mt-1 inline-flex min-h-9 items-center text-xs font-semibold text-primary-ink underline underline-offset-4"
                  >
                    {detailed ? 'Hide sub-scores' : 'Show sub-scores'}
                    <span className="sr-only"> for {model.name}</span>
                  </button>
                </th>
                {langs.map((lang, index) => {
                  const view = viewCell(model, lang, board.thresholds);
                  return (
                    <td key={lang} className={cn('border-y-2 bg-surface px-1 py-1.5 align-top', edge, index === langs.length - 1 && 'rounded-e-xl border-e-2')}>
                      {view ? (
                        <div data-box={view.box ?? undefined} data-standing={view.standing} className={cn('rounded-lg px-2 py-1.5', boxClass(view.box))}>
                          <Result view={view} detailed={detailed} />
                        </div>
                      ) : (
                        <NotSat language={languageName(lang)} />
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Phones: one language, a card for each model, the same boxes. */
function ResultsList({ board, rows, lang }: { board: ModelBoard; rows: BoardModel[]; lang: LangCode }) {
  const language = languageName(lang);
  return (
    <ul className="mt-3 flex flex-col gap-3" aria-label={`Results for ${language}`}>
      {rows.map((model) => {
        const view = viewCell(model, lang, board.thresholds);
        const whole = rowBox(model, board.thresholds);
        return (
          <li key={model.id} data-model={model.id} data-box={view?.box ?? undefined} data-row-box={whole ?? undefined} data-standing={view?.standing} className={cn('rounded-xl bg-surface p-4', boxClass(view?.box ?? null))}>
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <ModelName model={model} />
                <ModelMeta model={model} />
              </div>
              <div className="shrink-0 text-end">
                {view ? (
                  <>
                    <span className="numeral block text-3xl leading-none text-ink">
                      {Math.round(view.cell.score)}
                      <span className="sr-only"> out of 100</span>
                    </span>
                  </>
                ) : null}
              </div>
            </div>
            {view ? (
              <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-medium text-ink">
                <span className="inline-flex items-center gap-1.5">
                  {ICON[view.standing]}
                  {STANDING_TEXT[view.standing].short}
                </span>
                {view.stale ? (
                  <span className="inline-flex items-center gap-1 font-normal text-muted">
                    <Clock className="size-3.5" aria-hidden="true" />
                    Older result
                  </span>
                ) : null}
              </p>
            ) : (
              <p className="mt-2 text-sm text-muted">Not tested for {language}.</p>
            )}
            {whole ? <p className="mt-1 text-sm font-semibold text-primary-ink">{whole === 'solid' ? 'Recommended in all seven languages.' : 'Provisional in all seven languages.'}</p> : null}
            {view ? (
              <details className="group mt-1">
                <summary className="inline-flex min-h-11 cursor-pointer list-none items-center text-sm font-semibold text-primary-ink underline underline-offset-4 [&::-webkit-details-marker]:hidden">
                  <span className="group-open:hidden">Show sub-scores</span>
                  <span className="hidden group-open:inline">Hide sub-scores</span>
                  <span className="sr-only"> for {model.name}</span>
                </summary>
                <div className="max-w-xs">
                  <Details view={view} />
                </div>
              </details>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** The sub-scores as a list (the phone card's disclosure). */
function Details({ view }: { view: CellView }) {
  const { cell } = view;
  const parts = subScores(cell);
  return (
    <div data-testid="sub-scores" className="text-sm text-muted">
      {parts.length > 0 ? (
        <dl className="flex flex-col gap-1">
          {parts.map((part) => (
            <div key={part.label} className="flex items-baseline justify-between gap-3">
              <dt>{part.label}</dt>
              <dd className="font-semibold text-ink tabular-nums">{Math.round(part.value)}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p>No sub-scores published.</p>
      )}
      <p className="mt-2">{cell.conversation ? (cell.conversation.read ? 'Its conversations were read line by line, by an AI reader.' : 'Its conversations have not been read yet.') : 'Has not sat the conversation test.'}</p>
      {(cell.notes ?? []).map((note) => (
        <p key={note} className="mt-1 text-ink">
          {note}
        </p>
      ))}
    </div>
  );
}

/* ───────────────────────────── 3 · how to read it ───────────────────────────── */

function HowToRead({ board }: { board: ModelBoard }) {
  const { fit, usable } = board.thresholds;
  return (
    <Section title="How to read it">
      <div className="grid gap-6 desk:grid-cols-2">
        <div>
          <h3 className="font-sans text-base font-semibold text-ink">The bars</h3>
          <ul className="mt-2 flex list-disc flex-col gap-1.5 ps-5 text-muted" data-testid="thresholds">
            <li>
              <span className="font-semibold text-ink">{fit} or more out of 100:</span> fit to teach.
            </li>
            <li>
              <span className="font-semibold text-ink">
                {usable} to {fit - 1}:
              </span>{' '}
              usable, expect mistakes.
            </li>
            <li>
              <span className="font-semibold text-ink">Below {usable}:</span> not recommended.
            </li>
          </ul>
          <p className="mt-3 text-muted">
            The score is from an exam built out of the course itself. Beginner and intermediate material are scored separately, and the conversation test puts the model through real tutor conversations at each level.
          </p>
        </div>
        <div>
          <h3 className="font-sans text-base font-semibold text-ink">The rules</h3>
          <ul className="mt-2 flex list-disc flex-col gap-1.5 ps-5 text-muted" data-testid="rules">
            {board.rules.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </div>
      </div>
      <p className="mt-6 rounded-lg bg-sunken p-4 text-ink" data-testid="not-a-lock">
        Any model can still be connected. A recommendation is advice, not a lock.{' '}
        <Link to="/connect" className="font-semibold text-primary-ink underline underline-offset-4">
          Connect a model
        </Link>
      </p>
      <p className="mt-4 text-sm text-subtle" data-testid="exam-version">
        Exam version {board.examVersion} · results published {dateOf(board.generatedAt)}.
      </p>
    </Section>
  );
}
