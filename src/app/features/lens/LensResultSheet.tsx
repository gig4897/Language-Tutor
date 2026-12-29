import { BookmarkCheck, Camera } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import type { LangCode, LensResult, TextToken } from '@/contracts';
import { AudioButton, Button, Chip, EmptyState, hasRomanization, langAttrs, romanAttrs, Sheet, TargetText, useToast, VarietyTag } from '@/ui';
import type { RomanizationMode } from '@/ui';
import { record } from '@/engine';
import { useSpeak, useSpeechStatus } from '../../hooks';
import { useLearner } from '../../state/learner';
import { snapshotOfText } from '../words/model';
import { useWords } from '../words/useWords';
import { viaLine } from './reader';

type Candidate = LensResult['candidates'][number];

/**
 * The word list's senses that say something the shown meaning does not: "stick, rod" next to
 * "baguette (bread)", nothing next to "apple" when the list says "apple" too.
 */
export function otherSensesOf(shown: string | undefined, glosses: readonly string[] | undefined): string[] {
  const words = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
  const said = words(shown ?? '');
  const out: string[] = [];
  for (const gloss of glosses ?? []) {
    const own = [...words(gloss)];
    // A sense is worth showing if it adds a word; one that only repeats the shown meaning is not.
    if (own.length === 0 || own.every((word) => said.has(word))) continue;
    out.push(gloss.trim());
    if (out.length >= 2) break;
  }
  return out;
}

const FUNCTION_POS = new Set(['det', 'pron', 'prep', 'conj', 'part']);

/** Below this the model is guessing, so the screen asks instead of asserting. */
export const CONFIDENT = 0.6;

export interface LensResultSheetProps {
  /** Null while there is nothing to show (the sheet is closed). */
  result: LensResult | null;
  lang: LangCode;
  /** The picture that was read — shown small so the learner can check the model against it. */
  shot: string | null;
  modelLabel: string | null;
  onClose: () => void;
  /** Close and go straight back to the camera for another try. */
  onRetake: () => void;
}

/**
 * What the model found in a capture, and the one decision the learner makes about it: which
 * words to keep. Meanings of whole lines stay hidden until asked for, so the learner tries first.
 */
export function LensResultSheet({ result, lang, shot, modelLabel, onClose, onRetake }: LensResultSheetProps) {
  const learner = useLearner();
  const words = useWords();
  const speak = useSpeak();
  const speech = useSpeechStatus(lang);
  const navigate = useNavigate();
  const { toast } = useToast();
  const canSpeak = speech?.canSpeak !== false;
  const withRom = hasRomanization(lang);

  // Keep the last result while the sheet closes, so it does not empty mid-transition.
  const [shown, setShown] = useState(result);
  useEffect(() => {
    if (result) setShown(result);
  }, [result]);
  const current = result ?? shown;

  const object = current?.mode === 'object' ? current.object : undefined;
  const unsure = Boolean(object && object.confidence < CONFIDENT);
  const [answer, setAnswer] = useState<'yes' | 'no' | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [adding, setAdding] = useState(false);

  // A new capture: pre-select the words worth keeping — everything not already known, and
  // nothing at all while the model is only guessing what the object is.
  useEffect(() => {
    if (!result) return;
    setAnswer(null);
    const guessing = result.mode === 'object' && (result.object?.confidence ?? 1) < CONFIDENT;
    setSelected(new Set(guessing ? [] : result.candidates.filter((candidate) => !candidate.alreadyKnown).map((candidate) => candidate.itemId)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  // The tutor ranks candidates by frequency, which puts "le" and "de" first; show the words that
  // carry the sign's meaning before the little ones. (Which are pre-selected does not change.)
  const candidates = useMemo(() => {
    const list = current?.candidates ?? [];
    const small = (candidate: Candidate) => (candidate.entry && FUNCTION_POS.has(candidate.entry.pos) ? 1 : 0);
    return list.map((candidate, i) => ({ candidate, i })).sort((a, b) => small(a.candidate) - small(b.candidate) || a.i - b.i).map(({ candidate }) => candidate);
  }, [current]);
  const chosen = candidates.filter((candidate) => selected.has(candidate.itemId));
  const beginner = !learner.state || learner.state.fluency.cefr === 'pre-A1' || learner.state.fluency.cefr === 'A1';
  const romanization: RomanizationMode = beginner ? 'shown' : 'on-tap';

  const toggle = (itemId: string) =>
    setSelected((before) => {
      const next = new Set(before);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });

  const keep = async (items: Candidate[], closeAfter: boolean) => {
    const state = learner.state;
    if (!state || !current || items.length === 0 || adding) return;
    setAdding(true);
    try {
      // `now` stamps the events in the order listed, so they replay the same way on every device.
      await learner.record(
        record.lensCapture({
          state,
          mode: current.mode,
          items: items.map((candidate) => ({ itemId: candidate.itemId, snapshot: snapshotOfText(candidate.text, candidate.entry) })),
          now: Date.now(),
        }),
      );
      const first = items[0] as Candidate;
      toast({
        title: items.length === 1 ? `${first.text.text} is in your words` : `${items.length} words are in your words`,
        description: 'They will come back in what you read until they stick.',
        tone: 'new',
      });
      setSelected((before) => new Set([...before].filter((id) => !items.some((candidate) => candidate.itemId === id))));
      if (closeAfter) onClose();
    } catch {
      toast({ title: 'Those could not be saved', description: 'Nothing was lost. Try again in a moment.', tone: 'correction' });
    } finally {
      setAdding(false);
    }
  };

  /** "Add to my words" inside a tapped word's gloss: keep that one word straight away. */
  const keepToken = (token: TextToken) => {
    const itemId = token.itemIds[0];
    if (!itemId) {
      toast({ title: 'That word is not in the dictionary yet', description: 'It cannot be added, but you can still hear it.', tone: 'info' });
      return;
    }
    const candidate = candidates.find((entry) => entry.itemId === itemId) ?? {
      itemId,
      text: { text: token.surface, rom: token.rom, en: token.gloss ?? '' },
      entry: words.lexicon.get(itemId) ?? null,
      alreadyKnown: token.known,
    };
    void keep([candidate], false);
  };

  const tokenProps = {
    lang,
    romanization,
    tokenRomanization: (token: TextToken) => token.romanization,
    onLookup: (token: TextToken) => {
      const id = token.itemIds[0];
      if (id) void words.noteLookup(id);
    },
    onAddWord: keepToken,
    isSaved: (token: TextToken) => Boolean(token.itemIds[0] && words.isInWords(token.itemIds[0])),
    onSpeakToken: canSpeak ? (token: TextToken) => speak.speak(token.surface, lang, 'lens:word') : undefined,
  } as const;

  const title = !current ? 'Result' : current.mode === 'text' ? 'What it says' : unsure && answer !== 'yes' ? 'Not sure about this one' : 'What it is called';
  const lines = current?.lines ?? [];
  const nothingFound = current?.mode === 'text' && lines.length === 0;
  const rejected = unsure && answer === 'no';
  const single = current?.mode === 'object' ? candidates[0] : undefined;
  const otherSenses = useMemo(() => otherSensesOf(current?.object?.label.en, single?.entry?.glosses), [current, single]);
  const singleInWords = Boolean(single && words.isInWords(single.itemId));

  const footer = !current ? null : nothingFound || rejected ? (
    <Button leading={<Camera className="size-4" />} onClick={onRetake}>
      Try again
    </Button>
  ) : single ? (
    <>
      <Button variant="ghost" onClick={onRetake}>
        Take another
      </Button>
      {singleInWords ? (
        <Button variant="tonal" onClick={onClose}>
          Done
        </Button>
      ) : (
        <Button loading={adding} disabled={unsure && answer !== 'yes'} onClick={() => void keep([single], true)}>
          Add to my words
        </Button>
      )}
    </>
  ) : (
    <>
      <Button variant="ghost" onClick={onRetake}>
        Take another
      </Button>
      {candidates.length === 0 ? (
        <Button variant="tonal" onClick={onClose}>
          Done
        </Button>
      ) : (
        <Button loading={adding} disabled={chosen.length === 0} onClick={() => void keep(chosen, true)}>
          {chosen.length === 0 ? 'Choose words to add' : `Add ${chosen.length} ${chosen.length === 1 ? 'word' : 'words'}`}
        </Button>
      )}
    </>
  );

  return (
    <Sheet open={result !== null} onClose={onClose} title={title} size="lg" footer={footer}>
      {current ? (
        <div className="flex flex-col gap-6">
          {nothingFound ? (
            <EmptyState title="No words found in that picture">Fill the frame with the words, hold steady, and make sure there is enough light.</EmptyState>
          ) : null}

          {current.mode === 'text' && lines.length > 0 ? (
            <section aria-label="Text in the picture">
              <ul className="flex flex-col gap-5">
                {lines.map((line, i) => {
                  const key = `lens:line:${i}`;
                  return (
                    <li key={key} className="flex items-start gap-3">
                      {canSpeak ? (
                        <AudioButton size="sm" variant="ghost" className="mt-1" label="Hear this line" state={speak.stateOf(key)} onPlay={() => speak.speak(line.text, lang, key)} onStop={speak.stop} />
                      ) : null}
                      <TargetText
                        className="min-w-0 flex-1"
                        sentence={line}
                        size="md"
                        translation={line.en ? 'reveal' : 'hidden'}
                        variety={line.variety}
                        speakingCharIndex={speak.activeKey === key ? speak.charIndex : null}
                        {...tokenProps}
                      />
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          {object ? (
            <section aria-label="The thing in the picture">
              <div className="flex items-center justify-between gap-4">
                <p className="eyebrow">{unsure && answer !== 'yes' ? 'Is this' : 'This is'}</p>
                {shot ? <img src={shot} alt="The photo you took" className="size-12 shrink-0 rounded-md object-cover" /> : null}
              </div>
              {/* The name never breaks mid-word to make room: at large text sizes the audio button drops below it. */}
              <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-3">
                <div className="max-w-full flex-1">
                  <p className="tl tl-xl font-medium [overflow-wrap:break-word] text-left" {...langAttrs(lang)}>
                    {object.withArticle ?? object.label.text}
                  </p>
                  {withRom && object.label.rom ? (
                    <p className="text-lg text-muted" {...romanAttrs(lang)}>
                      {object.label.rom}
                    </p>
                  ) : null}
                  <p className="mt-1 text-lg text-ink">
                    {object.label.en}
                    {unsure && answer !== 'yes' ? '?' : ''}
                  </p>
                  {/* The meaning above is for the thing in the photo. What else the word can mean comes second. */}
                  {otherSenses.length > 0 ? (
                    <p className="mt-0.5 text-sm text-muted" data-testid="lens-other-senses">
                      In the dictionary: {otherSenses.join('; ')}
                    </p>
                  ) : null}
                  {object.label.variety ? <VarietyTag className="mt-2" variety={object.label.variety} /> : null}
                </div>
                {canSpeak ? (
                  <AudioButton
                    size="lg"
                    label={`Hear ${object.label.text}`}
                    state={speak.stateOf('lens:label')}
                    onPlay={() => speak.speak(object.withArticle ?? object.label.text, lang, 'lens:label')}
                    onStop={speak.stop}
                  />
                ) : null}
              </div>

              {unsure && answer === null ? (
                <div className="mt-5 rounded-lg bg-sunken p-4">
                  <p className="text-sm text-muted">The model is not sure. You can see the thing — it cannot. Is that what it is?</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      variant="tonal"
                      onClick={() => {
                        setAnswer('yes');
                        setSelected(new Set(candidates.filter((candidate) => !candidate.alreadyKnown).map((candidate) => candidate.itemId)));
                      }}
                    >
                      Yes, that is it
                    </Button>
                    <Button variant="secondary" onClick={() => setAnswer('no')}>
                      No
                    </Button>
                  </div>
                </div>
              ) : null}
              {rejected ? (
                <p role="status" className="mt-5 rounded-lg bg-sunken p-4 text-sm text-muted">
                  Thanks — nothing was added. {object.alternatives.length > 0 ? 'One of the other guesses below may be right, or try another photo.' : 'Try another photo, closer and in good light.'}
                </p>
              ) : null}

              {!rejected ? (
                <div className="mt-6">
                  <p className="eyebrow mb-2">In a sentence</p>
                  <div className="flex items-start gap-3">
                    {canSpeak ? (
                      <AudioButton
                        size="sm"
                        variant="ghost"
                        className="mt-0.5"
                        label="Hear this sentence"
                        state={speak.stateOf('lens:example')}
                        onPlay={() => speak.speak(object.example.text, lang, 'lens:example')}
                        onStop={speak.stop}
                      />
                    ) : null}
                    <TargetText
                      className="min-w-0 flex-1"
                      sentence={object.example}
                      size="sm"
                      translation={object.example.en ? 'reveal' : 'hidden'}
                      speakingCharIndex={speak.activeKey === 'lens:example' ? speak.charIndex : null}
                      {...tokenProps}
                    />
                  </div>
                </div>
              ) : null}

              {object.alternatives.length > 0 ? (
                <div className="mt-6">
                  <p className="eyebrow mb-2">{rejected ? 'Other guesses' : 'It could also be'}</p>
                  <div className="flex flex-wrap gap-2">
                    {object.alternatives.map((alternative) => (
                      <Chip key={alternative.text} onClick={() => navigate(`/dictionary?q=${encodeURIComponent(alternative.text)}`)}>
                        <span {...langAttrs(lang)}>{alternative.text}</span>
                        <span className="font-normal text-muted"> · {alternative.en}</span>
                      </Chip>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-subtle">Tap one to look it up in the dictionary.</p>
                </div>
              ) : null}

              {single && singleInWords ? (
                <p className="mt-6 flex items-center gap-2 text-sm font-medium text-moss-ink">
                  <BookmarkCheck className="size-4" aria-hidden="true" />
                  Already in your words
                </p>
              ) : null}
            </section>
          ) : null}

          {current.mode === 'text' && candidates.length > 0 ? (
            <section aria-labelledby="lens-keep-heading">
              <p id="lens-keep-heading" className="eyebrow">
                Words to keep
              </p>
              <p className="mt-1 text-sm text-muted">Chosen for you: the ones you do not know yet. Tap to change.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {candidates.map((candidate) => (
                  <Chip key={candidate.itemId} selected={selected.has(candidate.itemId)} onClick={() => toggle(candidate.itemId)}>
                    <span {...langAttrs(lang)}>{candidate.text.text}</span>
                    {withRom && candidate.text.rom ? (
                      <span className="font-normal text-muted" {...romanAttrs(lang)}>
                        {' '}
                        {candidate.text.rom}
                      </span>
                    ) : null}
                    <span className="font-normal text-muted"> · {candidate.text.en}</span>
                    {words.isInWords(candidate.itemId) ? <span className="sr-only"> (already in your words)</span> : candidate.alreadyKnown ? <span className="sr-only"> (you probably know this)</span> : null}
                  </Chip>
                ))}
              </div>
            </section>
          ) : null}

          <p className="text-xs text-subtle">{viaLine(current, modelLabel)}</p>
        </div>
      ) : null}
    </Sheet>
  );
}
