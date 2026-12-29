import { BookmarkPlus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Ref } from 'react';
import { Link } from 'react-router';
import type { ImageAsset, LangCode, Sentence, TextToken } from '@/contracts';
import { LANGUAGES } from '@/contracts/languages';
import { AudioButton, Button, hasRomanization, ImageFigure, langAttrs, romanAttrs, Tag, TargetText, useToast } from '@/ui';
import type { RomanizationMode } from '@/ui';
import { useModelConnections, useSpeak, useSpeechStatus } from '../../hooks';
import { useServices } from '../../services';
import { useLearner } from '../../state/learner';
import { frequencyPhrase, genderLabel, isNotForUse, learningForm, posLabel, viewFromDict, viewFromLex } from '../words/model';
import type { WordExample, WordView } from '../words/model';
import { useWords } from '../words/useWords';
import { WordHistoryBlock, WordStatusTag, WordTags } from '../words/WordParts';
import { AskAboutWord } from './AskAboutWord';
import { SlangNote } from './SlangNote';

const MAX_EXAMPLES = 3;

const plainSentence = (example: WordExample): Sentence => ({ text: example.text, rom: example.rom, en: example.en, tokens: [] });

/** Example sentences made tappable (each word resolved against the learner model). */
function useAnnotatedExamples(lang: LangCode, view: WordView): Sentence[] {
  const { tutor } = useServices();
  const { state } = useLearner();
  const examples = useMemo(() => {
    // A slang note attached to a dictionary word brings its own vetted example: show it first.
    const vetted: WordExample[] = view.slang && view.origin !== 'slang' ? [{ ...view.slang.example, source: 'slang' }] : [];
    return [...vetted, ...view.examples].slice(0, MAX_EXAMPLES);
  }, [view]);
  const [annotated, setAnnotated] = useState<{ view: WordView; sentences: Sentence[] } | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const ready = state !== null;

  useEffect(() => {
    const current = stateRef.current;
    if (!current || examples.length === 0) return;
    let live = true;
    void Promise.all(
      examples.map((example) =>
        tutor
          .annotate(lang, example.text, current, example.en)
          .then((sentence): Sentence => ({ ...sentence, en: sentence.en || example.en, rom: sentence.rom ?? example.rom }))
          .catch(() => plainSentence(example)),
      ),
    ).then((sentences) => {
      if (live) setAnnotated({ view, sentences });
    });
    return () => {
      live = false;
    };
  }, [tutor, lang, view, examples, ready]);

  return annotated?.view === view ? annotated.sentences : examples.map(plainSentence);
}

function useImage(lang: LangCode, imageId: string | undefined): ImageAsset | null {
  const { content } = useServices();
  const [image, setImage] = useState<ImageAsset | null>(null);
  useEffect(() => {
    setImage(null);
    if (!imageId) return;
    let live = true;
    content
      .images(lang)
      .then((images) => {
        if (live) setImage(images.find((candidate) => candidate.id === imageId) ?? null);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [content, lang, imageId]);
  return image;
}

export interface WordDetailProps {
  view: WordView;
  lang: LangCode;
  /** Receives the heading, so the screen can move focus to a newly opened word. */
  headingRef?: Ref<HTMLHeadingElement>;
}

/**
 * Everything about one word: how it is written and said, what it means, how common it is, how
 * it is really used, and the learner's own history with it — plus the one action, adding it.
 */
export function WordDetail({ view, lang, headingRef }: WordDetailProps) {
  const { content } = useServices();
  const { state } = useLearner();
  const words = useWords();
  const speak = useSpeak();
  const speech = useSpeechStatus(lang);
  const model = useModelConnections();
  const { toast } = useToast();
  const [adding, setAdding] = useState(false);
  const [justAdded, setJustAdded] = useState<string | null>(null);
  const sentences = useAnnotatedExamples(lang, view);
  const image = useImage(lang, view.imageId);

  const item = words.itemOf(view.itemId);
  const status = words.statusOf(view);
  const canSpeak = speech?.canSpeak !== false;
  const withRom = hasRomanization(lang);
  const form = learningForm(lang, view);
  const pos = posLabel(view.pos);
  const gender = genderLabel(view.gender);
  const frequency = frequencyPhrase(view.rank, view.origin);
  const notForUse = isNotForUse(view);
  const beginner = !state || state.fluency.cefr === 'pre-A1' || state.fluency.cefr === 'A1';
  // Shown under each word for beginners, then on tap (rule 10). Arabic examples are mostly
  // unvowelled, and a romanisation guessed from unvowelled text is often wrong — so there it
  // stays behind a tap, next to the dictionary form it belongs to.
  const exampleRomanization: RomanizationMode = beginner && lang !== 'ar' ? 'shown' : 'on-tap';
  const spoken = form ?? view.headword;

  const add = async () => {
    if (adding) return;
    setAdding(true);
    try {
      if (await words.add(view)) {
        setJustAdded(view.itemId);
        toast({ title: `${view.headword} is in your words`, description: 'It will come back in what you read until it sticks.', tone: 'new' });
      }
    } catch {
      toast({ title: 'That could not be saved', description: 'Nothing was lost. Try again in a moment.', tone: 'correction' });
    } finally {
      setAdding(false);
    }
  };

  /** A word tapped inside an example: add it to the learner's words too. */
  const addToken = async (token: TextToken) => {
    const id = token.itemIds[0];
    try {
      const core = id ? words.lexicon.get(id) : undefined;
      if (core) {
        await words.add(viewFromLex(core));
        return;
      }
      const found = (await content.lookup(lang, token.surface)).find((entry) => !entry.formOf) ?? (await content.lookup(lang, token.surface))[0];
      if (found) await words.add(viewFromDict(lang, found, words.lexicon));
    } catch {
      toast({ title: 'That could not be saved', description: 'Nothing was lost. Try again in a moment.', tone: 'correction' });
    }
  };

  return (
    <article aria-labelledby="word-detail-heading" className="flex flex-col gap-6">
      <header>
        {/* The word never breaks mid-word to make room: at large text sizes the emoji and audio drop below it. */}
        <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
          <div className="max-w-full flex-1">
            <h2 id="word-detail-heading" ref={headingRef} tabIndex={-1} className="tl tl-xl text-left font-medium [overflow-wrap:break-word] focus:outline-none" {...langAttrs(lang)}>
              {view.headword}
            </h2>
            {withRom && view.rom ? (
              <p className="mt-1 text-xl text-muted" {...romanAttrs(lang)}>
                {view.rom}
              </p>
            ) : null}
            {view.ipa ? (
              <p className="mt-1 text-base text-subtle" lang="und-fonipa" dir="ltr">
                <span className="sr-only">Pronunciation: </span>
                {view.ipa}
              </p>
            ) : null}
          </div>
          {view.emoji ? (
            <span aria-hidden="true" className="mt-1 text-5xl leading-none">
              {view.emoji}
            </span>
          ) : null}
          {canSpeak ? (
            <AudioButton
              size="lg"
              label={`Hear ${view.headword}`}
              state={speak.stateOf(`head:${view.itemId}`)}
              onPlay={() => speak.speak(spoken, lang, `head:${view.itemId}`)}
              onStop={speak.stop}
            />
          ) : null}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          <WordStatusTag status={status} />
          {pos ? <Tag>{pos}</Tag> : null}
          {gender ? <Tag srPrefix="Gender">{gender}</Tag> : null}
          {view.classifier ? (
            <Tag srPrefix="Measure word">
              <span className="font-normal">measure word </span>
              <span {...langAttrs(lang)}>{view.classifier}</span>
            </Tag>
          ) : null}
          <WordTags view={view} />
        </div>

        {form || frequency ? (
          <p className="mt-3 text-sm text-muted">
            {form ? (
              <>
                Learn it as{' '}
                <span className="tl !text-base font-medium" {...langAttrs(lang)}>
                  {form}
                </span>
                {frequency ? ' · ' : null}
              </>
            ) : null}
            {frequency ? <span className={form ? undefined : 'first-letter:uppercase'}>{frequency}</span> : null}
          </p>
        ) : null}
        {view.askedForm ? (
          <p className="mt-2 text-sm text-muted">
            <span className="font-medium text-ink" {...langAttrs(lang)}>
              {view.askedForm}
            </span>{' '}
            is a form of this word.
          </p>
        ) : null}
        {!canSpeak ? <p className="mt-2 text-sm text-muted">No voice for {LANGUAGES[lang].name} is available on this device yet, so there is no audio here.</p> : null}
      </header>

      {view.glosses.length > 0 ? (
        <ol aria-label="Meanings" className={view.glosses.length > 1 ? 'flex list-decimal flex-col gap-1.5 ps-6 text-lg text-ink marker:text-sm marker:text-subtle' : 'text-lg text-ink'}>
          {view.glosses.map((gloss) => (
            <li key={gloss} className={view.glosses.length > 1 ? 'ps-1' : 'list-none'}>
              {gloss}
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-muted">No meaning is stored for this word.</p>
      )}

      {image ? <ImageFigure image={image} aspect="4/3" /> : null}

      {view.slang ? <SlangNote entry={view.slang} /> : null}
      {notForUse && !view.slang ? (
        <p className="rounded-lg bg-terra-soft p-4 text-sm font-medium text-terra-ink">Marked vulgar. Good to recognise when you hear it; not one to say yourself.</p>
      ) : null}

      {sentences.length > 0 ? (
        <section aria-label="Examples">
          <p className="eyebrow mb-3">{sentences.length > 1 ? 'Examples' : 'Example'}</p>
          <ul className="flex flex-col gap-4">
            {sentences.map((sentence, i) => {
              const key = `ex:${view.itemId}:${i}`;
              return (
                <li key={key} className="flex items-start gap-3">
                  {canSpeak ? (
                    <AudioButton
                      size="sm"
                      variant="ghost"
                      className="mt-0.5"
                      label="Hear this example"
                      state={speak.stateOf(key)}
                      onPlay={() => speak.speak(sentence.text, lang, key)}
                      onStop={speak.stop}
                    />
                  ) : null}
                  <TargetText
                    className="min-w-0 flex-1"
                    sentence={sentence}
                    lang={lang}
                    size="sm"
                    romanization={exampleRomanization}
                    tokenRomanization={lang === 'ar' ? undefined : (token) => token.romanization}
                    translation="reveal"
                    onLookup={(token) => {
                      const id = token.itemIds[0];
                      if (id && id !== view.itemId) void words.noteLookup(id);
                    }}
                    onAddWord={(token) => void addToken(token)}
                    isSaved={(token) => Boolean(token.itemIds[0] && words.isInWords(token.itemIds[0]))}
                    onSpeakToken={canSpeak ? (token) => speak.speak(token.surface, lang, `${key}:word`) : undefined}
                    speakingCharIndex={speak.activeKey === key ? speak.charIndex : null}
                  />
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <section aria-label="You and this word" className="border-t border-line pt-5">
        {item ? (
          <WordHistoryBlock item={item} now={Date.now()} lead={justAdded === view.itemId ? 'Added to your words.' : 'Already in your words.'} />
        ) : notForUse ? (
          <p className="text-sm text-muted">This one is for recognising, so it is not added to your practice.</p>
        ) : (
          <>
            <div className="sticky bottom-[calc(var(--tabbar-h)+var(--safe-bottom)+0.75rem)] z-10 desk:static">
              <Button fullWidth size="lg" loading={adding} disabled={!words.ready} leading={<BookmarkPlus className="size-5" />} onClick={() => void add()} className="shadow-md desk:shadow-none">
                Add to my words
              </Button>
            </div>
            <p className="mt-3 text-center text-sm text-muted">
              {status.standing === 'likely-known'
                ? 'From your level, you probably know this one already — that is an estimate. Add it if you want to be sure.'
                : 'Words you add are woven into what you read next, then reviewed until they stick.'}
            </p>
          </>
        )}
      </section>

      <footer className="flex flex-col items-start gap-2">
        {model.connected ? (
          <AskAboutWord view={view} lang={lang} modelLabel={model.label} />
        ) : model.loading ? null : (
          <p className="text-sm text-muted">
            With a model connected you can also ask questions about a word.{' '}
            <Link to="/connect" className="font-medium text-primary-ink underline decoration-1 underline-offset-4">
              Connect a model
            </Link>
          </p>
        )}
      </footer>
    </article>
  );
}
