/**
 * In-memory stand-ins for the tutor's collaborators (model, content repo, language tools,
 * engine), used by the unit tests and by live/smoke.ts. They follow the contract interfaces
 * only — nothing here depends on another team's implementation.
 */
import { dictKey, LANGUAGES, ModelError, rankToB } from '@/contracts';
import type {
  ActivityKind,
  ActivityPlan,
  ChatMessage,
  CheckpointPack,
  Chunk,
  ContentRepo,
  CultureNote,
  DictEntry,
  Engine,
  GenerateObjectOptions,
  GenerateOptions,
  GrammarPoint,
  ImageAsset,
  ItemState,
  LangCode,
  LanguageTools,
  LearnerContext,
  LearnerError,
  LearnerState,
  LexEntry,
  ModelCapabilities,
  RawToken,
  ScriptUnit,
  SlangEntry,
  SoundContrast,
  TaskScenario,
  TextToken,
  TutorModel,
} from '@/contracts';

/* ───────────────────────────── model ───────────────────────────── */

type Scripted<T> = T | Error | ((options: GenerateOptions) => T | Promise<T>);

export interface FakeCall {
  via: 'object' | 'text' | 'stream';
  schemaName?: string;
  messages: ChatMessage[];
  /** All message text joined — convenient for asserting on prompts. */
  prompt: string;
}

/** A model whose answers are scripted per schema name (objects) or in order (text, stream). */
export class FakeModel implements TutorModel {
  readonly connectionId = 'fake';
  readonly label = 'Fake model';
  readonly capabilities: ModelCapabilities;
  readonly calls: FakeCall[] = [];
  private objects = new Map<string, Array<Scripted<unknown>>>();
  private texts: Array<Scripted<string>> = [];
  private streams: Array<Scripted<string | string[]>> = [];

  constructor(capabilities: Partial<ModelCapabilities> = {}) {
    this.capabilities = {
      jsonSchema: true,
      jsonMode: true,
      vision: false,
      streaming: true,
      probedAt: 0,
      ...capabilities,
    };
  }

  /** Queue answers for a schema name; each call consumes one. An unscripted call fails as 'bad-output'. */
  object(schemaName: string, ...answers: Array<Scripted<unknown>>): this {
    this.objects.set(schemaName, [...(this.objects.get(schemaName) ?? []), ...answers]);
    return this;
  }
  text(...answers: Array<Scripted<string>>): this {
    this.texts.push(...answers);
    return this;
  }
  /** Queue streamed replies: a string is cut into tiny chunks to stress the stream filter. */
  stream(...answers: Array<Scripted<string | string[]>>): this {
    this.streams.push(...answers);
    return this;
  }

  count(schemaName: string): number {
    return this.calls.filter((c) => c.schemaName === schemaName).length;
  }
  last(schemaName?: string): FakeCall | undefined {
    return this.calls.filter((c) => !schemaName || c.schemaName === schemaName).at(-1);
  }

  private record(via: FakeCall['via'], options: GenerateOptions, schemaName?: string): void {
    const prompt = options.messages
      .map((m) =>
        typeof m.content === 'string'
          ? m.content
          : m.content.map((p) => (p.type === 'text' ? p.text : '[image]')).join(' '),
      )
      .join('\n');
    this.calls.push({ via, schemaName, messages: options.messages, prompt });
  }

  /** The next text or stream answer is reported as cut off by the token limit. */
  truncateNext(): this {
    this.cutNext = true;
    return this;
  }
  private cutNext = false;
  private takeCut(): boolean {
    const cut = this.cutNext;
    this.cutNext = false;
    return cut;
  }

  private async next<T>(
    queue: Array<Scripted<T>>,
    options: GenerateOptions,
    what: string,
  ): Promise<T> {
    if (options.signal?.aborted) throw new ModelError('aborted', 'aborted');
    const answer = queue.shift();
    if (answer === undefined)
      throw new ModelError('bad-output', `FakeModel: nothing scripted for ${what}`);
    if (answer instanceof Error) throw answer;
    return typeof answer === 'function'
      ? await (answer as (o: GenerateOptions) => T | Promise<T>)(options)
      : answer;
  }

  async generateObject<T>(options: GenerateObjectOptions<T>): Promise<T> {
    this.record('object', options, options.schemaName);
    const raw = await this.next(
      this.objects.get(options.schemaName) ?? [],
      options,
      options.schemaName,
    );
    // Like the real ladder: anything that does not satisfy the schema is a 'bad-output' failure.
    const parsed = options.schema.safeParse(raw);
    if (!parsed.success)
      throw new ModelError(
        'bad-output',
        `FakeModel: scripted answer for ${options.schemaName} does not match the schema`,
      );
    return parsed.data;
  }

  async generateText(options: GenerateOptions): Promise<string> {
    this.record('text', options);
    const cut = this.takeCut();
    const answer = await this.next(this.texts, options, 'generateText');
    options.onFinish?.({ truncated: cut });
    return answer;
  }

  async *streamText(options: GenerateOptions): AsyncIterable<string> {
    this.record('stream', options);
    const cut = this.takeCut();
    const answer = await this.next(this.streams, options, 'streamText');
    const chunks = Array.isArray(answer) ? answer : (answer.match(/[\s\S]{1,3}/g) ?? []);
    for (const chunk of chunks) {
      if (options.signal?.aborted) throw new ModelError('aborted', 'aborted');
      yield chunk;
    }
    options.onFinish?.({ truncated: cut });
  }
}

/**
 * A scripted answer for the blind question check ('questions_check'): picks, for each question in
 * the prompt, the letter of the option whose text is given — wherever the shuffle put it.
 */
export function answersPicking(
  optionTexts: string[],
): (options: GenerateOptions) => { answers: string[] } {
  return (options) => {
    const last = options.messages.at(-1)?.content;
    const prompt = typeof last === 'string' ? last : '';
    const blocks = prompt.split(/\n(?=\d+\. )/).filter((b) => /\n\s+a\) /.test(b));
    return {
      answers: optionTexts.map((text, i) => {
        const line = (blocks[i] ?? '')
          .split('\n')
          .find((l) => l.replace(/^\s*[abc]\) /, '') === text);
        return /^\s*([abc])\)/.exec(line ?? '')?.[1] ?? '?';
      }),
    };
  };
}

/* ───────────────────────────── content ───────────────────────────── */

export interface FakePacks {
  lexicon?: LexEntry[];
  grammar?: GrammarPoint[];
  script?: ScriptUnit[];
  sounds?: SoundContrast[];
  chunks?: Chunk[];
  tasks?: TaskScenario[];
  culture?: CultureNote[];
  slang?: SlangEntry[];
  checkpoint?: CheckpointPack;
  images?: ImageAsset[];
  /** Wider dictionary: normalised headword → entries. */
  dict?: Record<string, DictEntry[]>;
}

export function fakeContent(packs: FakePacks): ContentRepo {
  return {
    lexicon: async () => packs.lexicon ?? [],
    grammar: async () => packs.grammar ?? [],
    script: async () => packs.script ?? [],
    sounds: async () => packs.sounds ?? [],
    chunks: async () => packs.chunks ?? [],
    tasks: async () => packs.tasks ?? [],
    culture: async () => packs.culture ?? [],
    slang: async () => packs.slang ?? [],
    checkpoint: async () => {
      if (!packs.checkpoint) throw new Error('no checkpoint pack');
      return packs.checkpoint;
    },
    images: async () => packs.images ?? [],
    lookup: async (lang, form) => packs.dict?.[dictKey(lang, form)] ?? [],
    search: async () => [],
  };
}

/** Build a lexicon entry with its id and difficulty filled in. */
export function lexEntry(
  lang: LangCode,
  rank: number,
  lemma: string,
  pos: LexEntry['pos'],
  gloss: string | string[],
  extra: Partial<LexEntry> = {},
): LexEntry {
  return {
    id: `lex:${lang}:${lemma}|${pos}`,
    lemma,
    pos,
    rank,
    b: rankToB(rank),
    glosses: Array.isArray(gloss) ? gloss : [gloss],
    ...extra,
  };
}

/* ───────────────────────────── language tools ───────────────────────────── */

export interface FakeToolsOptions {
  /** Local romaniser; default: pinyin from the lexicon for zh, nothing for other scripts. */
  romanize?: (lang: LangCode, text: string) => string | undefined;
}

const PIECE = /([\p{L}\p{M}\p{N}]+(?:['’\-][\p{L}\p{M}\p{N}]+)*)|(\s+)|([^\s\p{L}\p{M}\p{N}]+)/gu;

/** Tokeniser over a given lexicon: form index for spaced scripts, longest match for Chinese. */
export function fakeTools(lexicon: LexEntry[], options: FakeToolsOptions = {}): LanguageTools {
  const forms = new Map<string, LexEntry[]>();
  const sorted = lexicon.slice().sort((a, b) => a.rank - b.rank);
  const add = (lang: LangCode, form: string, entry: LexEntry) => {
    const key = `${lang}:${dictKey(lang, form)}`;
    const list = forms.get(key) ?? [];
    if (!list.includes(entry)) list.push(entry);
    forms.set(key, list);
  };
  const langOf = (entry: LexEntry) => entry.id.split(':')[1] as LangCode;
  for (const entry of sorted) add(langOf(entry), entry.lemma, entry);
  for (const entry of sorted) for (const form of entry.forms ?? []) add(langOf(entry), form, entry);
  const find = (lang: LangCode, surface: string) =>
    forms.get(`${lang}:${dictKey(lang, surface)}`) ?? [];
  const longest = Math.max(1, ...sorted.map((e) => [...e.lemma].length));

  const tokenize = (lang: LangCode, text: string): RawToken[] => {
    const out: RawToken[] = [];
    for (const m of text.matchAll(PIECE)) {
      if (m[1] === undefined) {
        out.push({ surface: m[0], isWord: false, itemIds: [] });
        continue;
      }
      if (lang !== 'zh') {
        const hits = find(lang, m[1]);
        out.push({ surface: m[1], isWord: true, itemIds: hits.map((e) => e.id) });
        continue;
      }
      const chars = [...m[1]];
      for (let i = 0; i < chars.length;) {
        let taken = 1;
        let hits: LexEntry[] = [];
        for (let n = Math.min(longest, chars.length - i); n >= 1; n--) {
          hits = find(lang, chars.slice(i, i + n).join(''));
          if (hits.length) {
            taken = n;
            break;
          }
        }
        const token: RawToken = {
          surface: chars.slice(i, i + taken).join(''),
          isWord: true,
          itemIds: hits.map((e) => e.id),
        };
        if (hits[0]?.rom) token.rom = hits[0].rom;
        out.push(token);
        i += taken;
      }
    }
    return out;
  };

  const normalize = (lang: LangCode, text: string) =>
    dictKey(lang, text)
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\s]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  return {
    tokenize: async (lang, text) => tokenize(lang, text),
    romanize: async (lang, text) => {
      if (options.romanize) return options.romanize(lang, text);
      if (lang !== 'zh') return undefined;
      const tokens = tokenize(lang, text).filter((t) => t.isWord);
      return tokens.length && tokens.every((t) => t.rom)
        ? tokens.map((t) => t.rom).join(' ')
        : undefined;
    },
    normalize,
    compare: (lang, expected, given) => {
      const g = normalize(lang, given);
      const correct = expected.some((e) => normalize(lang, e) === g);
      return { correct, close: correct, accentOnly: false };
    },
  };
}

/* ───────────────────────────── engine ───────────────────────────── */

export interface FakeEngineOptions {
  /** Items at or below this difficulty count as known (a learner "placed" at a level). */
  knownB?: number;
  knownIds?: Iterable<string>;
}

/** Only the engine functions the tutor uses; the rest throw so accidental use is obvious. */
export function fakeEngine(options: FakeEngineOptions = {}): Engine {
  const knownIds = new Set(options.knownIds ?? []);
  const no = (name: string) => () => {
    throw new Error(`fakeEngine.${name} is not implemented`);
  };
  const pKnown = (state: LearnerState, itemId: string, b: number) => {
    const item = state.items.get(itemId);
    if (item) return item.stage === 'known' ? 0.95 : 0.3;
    if (knownIds.has(itemId)) return 0.95;
    return options.knownB !== undefined && b <= options.knownB ? 0.9 : 0.1;
  };
  return {
    reduce: no('reduce'),
    profile: no('profile'),
    nextActivity: no('nextActivity'),
    learnerContext: no('learnerContext'),
    placementEvents: no('placementEvents'),
    pKnown: (state, itemId, b) => pKnown(state, itemId, b),
    isKnown: (state, itemId, b) => pKnown(state, itemId, b) >= 0.85,
    coverage: (tokens: TextToken[]) => {
      const counted = tokens.filter((t) => t.isWord && !t.isNew);
      return counted.length ? counted.filter((t) => t.known).length / counted.length : 1;
    },
  };
}

/* ───────────────────────────── learner + plan builders ───────────────────────────── */

export function makeItem(
  lang: LangCode,
  itemId: string,
  patch: Partial<ItemState> = {},
): ItemState {
  const kind = itemId.slice(0, itemId.indexOf(':')) as ItemState['kind'];
  return {
    itemId,
    kind,
    lang,
    source: 'frequency',
    stage: 'learning',
    introducedAt: 0,
    encounters: 3,
    recalls: 1,
    lapses: 0,
    lookups: 0,
    lastSeenAt: 0,
    stability: 3,
    difficulty: 5,
    dueAt: 0,
    b: 1,
    ...patch,
  };
}

export function makeState(
  lang: LangCode,
  items: ItemState[] = [],
  errors: LearnerError[] = [],
): LearnerState {
  const ability = { theta: 1, sigma: 1, n: 0, updatedAt: 0 };
  return {
    lang,
    items: new Map(items.map((i) => [i.itemId, i])),
    abilities: { listening: ability, speaking: ability, reading: ability, writing: ability },
    fluency: {
      score: 100,
      lo: 60,
      hi: 140,
      peak: 100,
      cefr: 'A1',
      levelProgress: 0,
      bySkill: { listening: ability, speaking: ability, reading: ability, writing: ability },
      history: [],
      wordsKnown: 0,
      vocabEstimate: null,
      studyMs: 0,
      hoursToNext: null,
    },
    strands: {
      ms: { input: 0, output: 0, language: 0, fluency: 0 },
      share: { input: 0.25, output: 0.25, language: 0.25, fluency: 0.25 },
      mostNeeded: 'input',
    },
    week: { daysThisWeek: 0, goalDays: 4, days: [] },
    errors,
    seenTasks: {},
    seenCulture: {},
    lastCheckpointAtStudyMs: 0,
    eventCount: 0,
  };
}

export function makeContext(lang: LangCode, patch: Partial<LearnerContext> = {}): LearnerContext {
  return {
    lang,
    level: 1.2,
    cefrLabel: 'A1',
    reason: 'travel',
    interests: ['food'],
    knownTopRank: 200,
    knownExtra: [],
    unknownInBand: [],
    grammarSeen: [],
    recentErrors: [],
    ...patch,
  };
}

const STRAND: Record<ActivityKind, ActivityPlan['strand']> = {
  review: 'language',
  script: 'language',
  perception: 'language',
  story: 'input',
  culture: 'input',
  task: 'output',
  feedback: 'language',
  retell: 'fluency',
  shadow: 'fluency',
  speedread: 'fluency',
  checkpoint: null,
};

export function makePlan(
  lang: LangCode,
  kind: ActivityKind,
  patch: Partial<Omit<ActivityPlan, 'constraints' | 'seed'>> & {
    constraints?: Partial<ActivityPlan['constraints']>;
    seed?: ActivityPlan['seed'];
  } = {},
): ActivityPlan {
  const fluency = kind === 'retell' || kind === 'shadow' || kind === 'speedread';
  const { constraints, seed, ...rest } = patch;
  return {
    id: `plan-${kind}-1`,
    kind,
    strand: STRAND[kind],
    lang,
    reason: 'test',
    estMinutes: 3,
    level: 1.2,
    reviewItemIds: [],
    newItemIds: [],
    needsModel: kind === 'story' || kind === 'culture' || kind === 'task',
    skills: ['reading', 'listening'],
    ...rest,
    constraints: {
      coverage: fluency ? [0.99, 1] : [0.95, 0.98],
      maxNewItems: 3,
      lengthTokens: 40,
      romanization: LANGUAGES[lang].romanization === 'none' ? 'off' : 'shown',
      metaLanguage: 'en',
      ...constraints,
    },
    seed: seed ?? {},
  };
}

export function makeError(id: string, patch: Partial<LearnerError> = {}): LearnerError {
  return {
    id,
    ts: 1,
    said: 'Yo soy cansado',
    corrected: 'Yo estoy cansado',
    note: 'Use estar for how you feel.',
    category: 'grammar',
    repaired: 0,
    ...patch,
  };
}
