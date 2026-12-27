/**
 * /dictionary — PLACEHOLDER. Layout of search, an entry and "my words" with sample data.
 * The real screen (wave 2) searches `content.search()` / `content.lookup()` and records each
 * lookup so the word enters the learner model (product rule 13).
 */
import { Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { DictEntry } from '@/contracts';
import { sampleSentence } from '@/ui/sample/data';
import { AudioButton, Button, Card, Chip, EmptyState, langAttrs, romanAttrs, Skeleton, Tab, TabList, TabPanel, Tabs, Tag, TargetText, TextField, useToast } from '@/ui';
import { useActiveLang, useSpeak } from '../hooks';
import { useContent } from '../services';
import { Page } from '../shell/Page';

const SUGGESTIONS: Record<string, string[]> = { es: ['leche', 'mañana', 'padre', 'bakery'] };

export default function Dictionary() {
  const { lang, info } = useActiveLang();
  const content = useContent();
  const { toast } = useToast();
  const speak = useSpeak();
  const [tab, setTab] = useState('lookup');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<DictEntry[] | null>(null);
  const example = sampleSentence(lang);
  const words = example.tokens.filter((token) => token.isWord);
  const suggestions = SUGGESTIONS[lang] ?? words.slice(0, 4).map((token) => token.surface);

  useEffect(() => {
    let live = true;
    const q = query.trim() || suggestions[0] || '';
    setResults(null);
    void content.search(lang, q, 8).then((found) => {
      if (live) setResults(found);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content, lang, query]);

  return (
    <Page title="Dictionary" width="reading">
      <TextField
        label={`Search ${info.name} or English`}
        hideLabel
        placeholder={`Search ${info.name} or English`}
        size="lg"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        dir="auto"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        leading={<Search className="size-5" />}
        trailing={
          query ? (
            <button type="button" aria-label="Clear search" onClick={() => setQuery('')} className="tap-area inline-flex size-8 items-center justify-center rounded-full text-muted hover:bg-sunken hover:text-ink">
              <X className="size-4" aria-hidden="true" />
            </button>
          ) : null
        }
      />
      <div className="mt-3 flex flex-wrap gap-2" aria-label="Recent lookups">
        {suggestions.map((word) => (
          <Chip key={word} onClick={() => setQuery(word)}>
            {word}
          </Chip>
        ))}
      </div>

      <Tabs value={tab} onValueChange={setTab} className="mt-7">
        <TabList label="Dictionary views">
          <Tab value="lookup">Look up</Tab>
          <Tab value="mine">My words</Tab>
        </TabList>

        <TabPanel value="lookup">
          {results === null ? (
            <Card>
              <Skeleton variant="block" className="mb-4 h-9 w-40" />
              <Skeleton lines={3} />
            </Card>
          ) : results.length === 0 ? (
            <EmptyState title="Nothing found for that">Check the spelling, or try the English word. Anything you look up is remembered and comes back in what you read.</EmptyState>
          ) : (
            <div className="flex flex-col gap-4">
              {results.map((entry, i) => (
                <Card as="article" key={`${entry.headword}-${entry.pos}-${i}`}>
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <h2 className="tl tl-lg !font-medium" {...langAttrs(lang)}>
                        {entry.headword}
                      </h2>
                      {entry.rom || entry.ipa ? (
                        <p className="text-muted" {...(entry.rom ? romanAttrs(lang) : {})}>
                          {entry.rom ?? entry.ipa}
                        </p>
                      ) : null}
                    </div>
                    <AudioButton
                      label={`Hear ${entry.headword}`}
                      state={speak.stateOf(`d-${i}`)}
                      onPlay={() => speak.speak(entry.headword, lang, `d-${i}`)}
                      onStop={speak.stop}
                    />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <Tag>{entry.pos}</Tag>
                    {entry.gender ? <Tag>{entry.gender === 'f' ? 'feminine' : entry.gender === 'm' ? 'masculine' : entry.gender}</Tag> : null}
                    {entry.tags?.map((tag) => (
                      <Tag key={tag} tone={tag === 'colloquial' ? 'primary' : 'outline'}>
                        {tag}
                      </Tag>
                    ))}
                  </div>
                  <ol className="mt-4 flex list-decimal flex-col gap-1 ps-5 text-lg text-ink marker:text-sm marker:text-subtle">
                    {entry.glosses.map((gloss) => (
                      <li key={gloss}>{gloss}</li>
                    ))}
                  </ol>
                  {i === 0 ? (
                    <div className="mt-5 border-t border-line pt-4">
                      <p className="eyebrow mb-2">Example</p>
                      <TargetText sentence={example} lang={lang} size="sm" romanization="on-tap" translation="shown" />
                    </div>
                  ) : null}
                  <Button className="mt-5" variant="tonal" size="sm" onClick={() => toast({ title: `${entry.headword} added to your words`, tone: 'new' })}>
                    Add to my words
                  </Button>
                </Card>
              ))}
            </div>
          )}
        </TabPanel>

        <TabPanel value="mine">
          <ul className="flex flex-col">
            {words.map((token, i) => (
              <li key={`${token.surface}-${i}`} className="flex min-h-16 items-center gap-4 border-b border-line py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="tl tl-sm !leading-snug" {...langAttrs(lang)}>
                    {token.surface}
                  </p>
                  <p className="truncate text-sm text-muted">{token.gloss}</p>
                </div>
                <Tag tone={token.isNew ? 'new' : token.known ? 'known' : 'neutral'}>{token.isNew ? 'new' : token.known ? 'known' : 'learning'}</Tag>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-sm text-muted">Words arrive here from stories, from Lens and from anything you look up. They return in later reading until they stick.</p>
        </TabPanel>
      </Tabs>
    </Page>
  );
}
