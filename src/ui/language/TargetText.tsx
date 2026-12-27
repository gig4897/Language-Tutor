import { BookmarkCheck, Eye, EyeOff, Plus, Volume2, X } from 'lucide-react';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { LangCode, Sentence, TextToken } from '@/contracts';
import { useA11yPref } from '../a11y/store';
import { cn } from '../cn';
import { Tag, VarietyTag } from '../primitives/Chip';
import { hasRomanization, langAttrs, romanAttrs, tokenIndexAtChar } from './script';

export type RomanizationMode = 'shown' | 'on-tap' | 'off';
export type TokenState = 'known' | 'new' | 'glossed' | 'plain';

export interface TargetTextProps {
  sentence: Sentence;
  lang: LangCode;
  /** sm: inline examples · md: reading text (default) · lg: a single line in focus · xl: one word or phrase as the hero. */
  size?: 'sm' | 'md' | 'lg' | 'xl';
  /**
   * Romanisation policy for this text (from `ActivityPlan.constraints.romanization`):
   * 'shown' beneath every word · 'on-tap' only inside the gloss popover · 'off' nowhere.
   * The accessibility setting "Always show romanisation" overrides this to 'shown'.
   */
  romanization?: RomanizationMode;
  /** Per-word override, for fading romanisation item by item. Return undefined to use the default. */
  tokenRomanization?: (token: TextToken, index: number) => RomanizationMode | undefined;
  /**
   * The English meaning of the whole sentence: 'hidden' (default — never hand over a translation
   * before the learner has tried), 'reveal' (a "Show meaning" control), or 'shown'.
   */
  translation?: 'hidden' | 'reveal' | 'shown';
  onRevealTranslation?: () => void;
  /** Words can be tapped for a gloss. Default true. */
  interactive?: boolean;
  /** A gloss was opened — record it as a lookup (implicit evidence the word is not yet known). */
  onLookup?: (token: TextToken, index: number) => void;
  /** "Add to my words" was pressed. Omit to hide the action. */
  onAddWord?: (token: TextToken, index: number) => void;
  /** Whether a word is already in the learner's words (shows "In my words" instead of the action). */
  isSaved?: (token: TextToken) => boolean;
  /** Play one word. Omit to hide the control in the popover. */
  onSpeakToken?: (token: TextToken, index: number) => void;
  /** Index of the token being spoken right now … */
  speakingIndex?: number | null;
  /** … or the character index from `SpeakOptions.onBoundary`, which is resolved to a token for you. */
  speakingCharIndex?: number | null;
  /** Variety label for this sentence (Arabic: 'msa' | 'egy'). */
  variety?: string;
  /** 'start' follows the text's own direction (Arabic starts on the right); 'center' for hero lines. */
  align?: 'start' | 'center';
  className?: string;
}

export function tokenState(token: TextToken): TokenState {
  if (!token.isWord) return 'plain';
  if (token.isNew) return 'new';
  if (token.known) return 'known';
  return token.gloss ? 'glossed' : 'plain';
}

const STATE_NOTE: Record<TokenState, string | null> = {
  new: 'new word',
  glossed: 'has a note',
  known: null,
  plain: null,
};

interface PopoverPosition {
  top: number;
  left: number;
  arrow: number;
  placement: 'top' | 'bottom';
}

/**
 * Target-language text — the hero of every screen. Renders a `Sentence` word by word with the
 * correct `lang`/`dir`, a per-script system font, optional romanisation beneath, and a gloss
 * popover on tap. One tab stop per sentence; arrow keys move between words.
 */
export function TargetText({
  sentence,
  lang,
  size = 'md',
  romanization = 'on-tap',
  tokenRomanization,
  translation = 'hidden',
  onRevealTranslation,
  interactive = true,
  onLookup,
  onAddWord,
  isSaved,
  onSpeakToken,
  speakingIndex,
  speakingCharIndex,
  variety,
  align = 'start',
  className,
}: TargetTextProps) {
  const attrs = langAttrs(lang);
  const alwaysRomanize = useA11yPref('alwaysRomanize');
  const canRomanize = hasRomanization(lang);
  const baseId = useId();

  const containerRef = useRef<HTMLDivElement>(null);
  const tokenRefs = useRef<Array<HTMLElement | null>>([]);
  const popoverRef = useRef<HTMLDivElement>(null);

  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [position, setPosition] = useState<PopoverPosition | null>(null);
  const [added, setAdded] = useState<ReadonlySet<number>>(() => new Set());
  const [revealed, setRevealed] = useState(false);

  const tokens = sentence.tokens;
  const wordIndexes = useMemo(() => tokens.flatMap((token, i) => (token.isWord ? [i] : [])), [tokens]);
  const [rovingIndex, setRovingIndex] = useState<number>(() => wordIndexes[0] ?? -1);
  const roving = wordIndexes.includes(rovingIndex) ? rovingIndex : (wordIndexes[0] ?? -1);

  const modeFor = useCallback(
    (token: TextToken, index: number): RomanizationMode => {
      if (!canRomanize) return 'off';
      if (alwaysRomanize) return 'shown';
      return tokenRomanization?.(token, index) ?? romanization;
    },
    [alwaysRomanize, canRomanize, romanization, tokenRomanization],
  );

  const anyTokenRom = tokens.some((token) => token.isWord && token.rom);
  const sentenceMode: RomanizationMode = !canRomanize ? 'off' : alwaysRomanize ? 'shown' : romanization;
  const showSentenceRom = sentenceMode === 'shown' && !anyTokenRom && Boolean(sentence.rom);

  const speaking =
    speakingIndex ?? (speakingCharIndex !== null && speakingCharIndex !== undefined ? tokenIndexAtChar(sentence, speakingCharIndex) : -1);

  const close = useCallback((returnFocus: boolean) => {
    setOpenIndex((current) => {
      if (current !== null && returnFocus) tokenRefs.current[current]?.focus();
      return null;
    });
    setPosition(null);
  }, []);

  const toggle = (index: number) => {
    const token = tokens[index];
    if (!token) return;
    if (openIndex === index) {
      close(false);
      return;
    }
    setPosition(null);
    setOpenIndex(index);
    setRovingIndex(index);
    onLookup?.(token, index);
  };

  // Place the popover next to its word, inside the viewport.
  const place = useCallback(() => {
    if (openIndex === null) return;
    const anchor = tokenRefs.current[openIndex];
    const pop = popoverRef.current;
    if (!anchor || !pop) return;
    const a = anchor.getBoundingClientRect();
    const p = pop.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const gap = 10;
    const centre = a.left + a.width / 2;
    const left = Math.max(margin, Math.min(centre - p.width / 2, vw - p.width - margin));
    const below = a.bottom + gap;
    const fitsBelow = below + p.height <= vh - margin;
    const above = a.top - gap - p.height;
    const placement: 'top' | 'bottom' = !fitsBelow && above >= margin ? 'top' : 'bottom';
    setPosition({
      top: placement === 'bottom' ? below : above,
      left,
      arrow: Math.max(18, Math.min(centre - left, p.width - 18)),
      placement,
    });
  }, [openIndex]);

  useLayoutEffect(() => {
    if (openIndex === null) return;
    const pop = popoverRef.current;
    if (!pop) return;
    // Top layer where the browser has the Popover API, so the gloss is never clipped or covered.
    try {
      if (typeof pop.showPopover === 'function' && !pop.matches(':popover-open')) pop.showPopover();
    } catch {
      // Not supported or already open: the fixed-position fallback still works.
    }
    place();
    pop.focus({ preventScroll: true });
  }, [openIndex, place]);

  useEffect(() => {
    if (openIndex === null) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target)) return;
      if (tokenRefs.current[openIndex]?.contains(target)) return;
      close(false);
    };
    const onReflow = () => place();
    // Escape closes the gloss first — before any sheet it sits in, and wherever focus has gone.
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close(true);
    };
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('resize', onReflow);
    window.addEventListener('scroll', onReflow, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('resize', onReflow);
      window.removeEventListener('scroll', onReflow, true);
    };
  }, [openIndex, close, place]);

  const onTokenKeyDown = (event: KeyboardEvent<HTMLElement>, index: number) => {
    const at = wordIndexes.indexOf(index);
    if (at < 0) return;
    const forward = attrs.dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    const backward = attrs.dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
    let next = at;
    if (event.key === forward) next = Math.min(wordIndexes.length - 1, at + 1);
    else if (event.key === backward) next = Math.max(0, at - 1);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = wordIndexes.length - 1;
    else return;
    event.preventDefault();
    const target = wordIndexes[next];
    if (target === undefined) return;
    setRovingIndex(target);
    tokenRefs.current[target]?.focus();
  };

  const openToken = openIndex !== null ? tokens[openIndex] : undefined;
  const openMode = openToken && openIndex !== null ? modeFor(openToken, openIndex) : 'off';
  const saved = openToken && openIndex !== null ? added.has(openIndex) || Boolean(isSaved?.(openToken)) : false;
  const portalTarget = typeof document === 'undefined' ? null : (containerRef.current?.closest('dialog') ?? document.body);

  const showTranslation = translation === 'shown' || (translation === 'reveal' && revealed);

  let body: ReactNode;
  if (tokens.length === 0) {
    body = sentence.text;
  } else {
    body = tokens.map((token, index) => {
      if (!token.isWord) {
        return (
          <span key={index} className="tl-punct">
            {token.surface}
          </span>
        );
      }
      const state = tokenState(token);
      const mode = modeFor(token, index);
      const showRom = mode === 'shown' && Boolean(token.rom);
      const inner = (
        <>
          <span className="tl-surface">{token.surface}</span>
          {showRom ? (
            <span className="tl-rom" {...romanAttrs(lang)}>
              {token.rom}
            </span>
          ) : null}
        </>
      );
      const common = {
        className: 'tl-token',
        'data-state': state,
        'data-rom': showRom || undefined,
        'data-speaking': speaking === index || undefined,
        'data-open': openIndex === index || undefined,
      } as const;
      if (!interactive) {
        return (
          <span key={index} {...common}>
            {inner}
          </span>
        );
      }
      const note = STATE_NOTE[state];
      return (
        <button
          key={index}
          type="button"
          ref={(element) => {
            tokenRefs.current[index] = element;
          }}
          {...common}
          tabIndex={index === roving ? 0 : -1}
          aria-haspopup="dialog"
          aria-expanded={openIndex === index}
          aria-controls={openIndex === index ? `${baseId}-gloss` : undefined}
          onClick={() => toggle(index)}
          onKeyDown={(event) => onTokenKeyDown(event, index)}
        >
          {inner}
          {note ? (
            <span className="sr-only" lang="en">
              , {note}
            </span>
          ) : null}
        </button>
      );
    });
  }

  return (
    <div ref={containerRef} className={cn('tl-block', className)} data-dir={attrs.dir} data-align={align}>
      {sentence.speaker || variety ? (
        <div className="tl-meta">
          {sentence.speaker ? <span className="eyebrow">{sentence.speaker}</span> : null}
          {variety ? <VarietyTag variety={variety} /> : null}
        </div>
      ) : null}
      <p className={cn('tl', `tl-${size}`)} {...attrs}>
        {body}
      </p>
      {showSentenceRom ? (
        <p className="tl-rom-line" {...romanAttrs(lang)}>
          {sentence.rom}
        </p>
      ) : null}
      {translation !== 'hidden' ? (
        <div className="tl-translation">
          {showTranslation ? (
            <p lang="en" dir="ltr" className="text-base text-muted">
              {sentence.en}
            </p>
          ) : null}
          {translation === 'reveal' ? (
            <button
              type="button"
              className="tap-area inline-flex min-h-7 items-center gap-1.5 rounded-full text-sm whitespace-nowrap text-muted underline decoration-line-strong underline-offset-4 hover:text-ink"
              aria-expanded={revealed}
              onClick={() => {
                if (!revealed) onRevealTranslation?.();
                setRevealed((value) => !value);
              }}
            >
              {revealed ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
              {revealed ? 'Hide meaning' : 'Show meaning'}
            </button>
          ) : null}
        </div>
      ) : null}

      {openToken && openIndex !== null && portalTarget
        ? createPortal(
            <div
              ref={popoverRef}
              id={`${baseId}-gloss`}
              role="dialog"
              aria-label={`Meaning of ${openToken.surface}`}
              tabIndex={-1}
              popover="manual"
              className="tl-gloss"
              data-placement={position?.placement ?? 'bottom'}
              data-ready={position ? true : undefined}
              style={
                {
                  top: position ? `${position.top}px` : 0,
                  left: position ? `${position.left}px` : 0,
                  '--arrow-x': position ? `${position.arrow}px` : '50%',
                } as CSSProperties
              }
              onBlur={(event) => {
                const next = event.relatedTarget as Node | null;
                if (next && (event.currentTarget.contains(next) || tokenRefs.current[openIndex]?.contains(next))) return;
                if (next) close(false);
              }}
            >
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="tl tl-sm text-left font-medium" {...attrs}>
                    {openToken.surface}
                  </p>
                  {openMode !== 'off' && openToken.rom ? (
                    <p className="text-sm text-muted" {...romanAttrs(lang)}>
                      {openToken.rom}
                    </p>
                  ) : null}
                </div>
                {openToken.isNew ? <Tag tone="new">new</Tag> : null}
                <button
                  type="button"
                  aria-label="Close"
                  onClick={() => close(true)}
                  className="tap-area -m-1.5 inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted hover:bg-sunken hover:text-ink"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>
              <p className="mt-2 text-base text-ink" lang="en">
                {openToken.gloss ?? 'No meaning for this word yet.'}
              </p>
              {onAddWord || onSpeakToken ? (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {onSpeakToken ? (
                    <button
                      type="button"
                      onClick={() => onSpeakToken(openToken, openIndex)}
                      className="tap-area inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line-strong px-3 text-sm font-medium text-ink hover:bg-sunken"
                    >
                      <Volume2 className="size-4" aria-hidden="true" />
                      Hear it
                    </button>
                  ) : null}
                  {onAddWord ? (
                    saved ? (
                      <span className="inline-flex min-h-9 items-center gap-1.5 px-1 text-sm font-medium text-moss-ink" role="status">
                        <BookmarkCheck className="size-4" aria-hidden="true" />
                        In my words
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setAdded((current) => new Set(current).add(openIndex));
                          onAddWord(openToken, openIndex);
                          // The button is about to be replaced by "In my words": keep focus in the gloss.
                          popoverRef.current?.focus({ preventScroll: true });
                        }}
                        className="tap-area inline-flex min-h-9 items-center gap-1.5 rounded-full bg-primary-soft px-3 text-sm font-semibold text-primary-ink hover:bg-[color-mix(in_oklab,var(--primary-soft),var(--primary)_14%)]"
                      >
                        <Plus className="size-4" aria-hidden="true" strokeWidth={2.5} />
                        Add to my words
                      </button>
                    )
                  ) : null}
                </div>
              ) : null}
            </div>,
            portalTarget,
          )
        : null}
    </div>
  );
}
