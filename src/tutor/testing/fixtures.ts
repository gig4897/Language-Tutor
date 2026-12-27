/**
 * Small packs for tests and the live smoke script. NOT shipped content — just enough Spanish
 * (and slivers of Chinese, Hindi and Arabic) to exercise every code path.
 */
import type {
  CheckpointPack,
  Chunk,
  CultureNote,
  GrammarPoint,
  ImageAsset,
  LexEntry,
  ScriptUnit,
  SlangEntry,
  SoundContrast,
  TaskScenario,
} from '@/contracts';
import type { FakePacks } from './fakes';
import { lexEntry } from './fakes';

const es = (
  rank: number,
  lemma: string,
  pos: LexEntry['pos'],
  gloss: string,
  extra: Partial<LexEntry> = {},
) => lexEntry('es', rank, lemma, pos, gloss, extra);

/** ~120 very common Spanish lemmas with their main present-tense / plural forms, plus a few rarer words. */
export const ES_LEXICON: LexEntry[] = [
  es(1, 'el', 'det', 'the', { forms: ['la', 'los', 'las', 'lo'] }),
  es(2, 'de', 'prep', 'of, from', { forms: ['del'] }),
  es(3, 'ser', 'verb', 'to be', {
    forms: ['soy', 'eres', 'es', 'somos', 'son'],
    examples: [{ text: 'Mi casa es grande.', en: 'My house is big.', source: 'authored' }],
  }),
  es(4, 'y', 'conj', 'and'),
  es(5, 'un', 'det', 'a, an', { forms: ['una', 'unos', 'unas'] }),
  es(6, 'en', 'prep', 'in, on'),
  es(7, 'estar', 'verb', 'to be (state, place)', {
    forms: ['estoy', 'estás', 'está', 'estamos', 'están'],
    examples: [{ text: 'Yo estoy en casa.', en: 'I am at home.', source: 'authored' }],
  }),
  es(8, 'tener', 'verb', 'to have', {
    forms: ['tengo', 'tienes', 'tiene', 'tenemos', 'tienen'],
    examples: [{ text: 'Tengo un amigo.', en: 'I have a friend.', source: 'authored' }],
  }),
  es(9, 'yo', 'pron', 'I'),
  es(10, 'querer', 'verb', 'to want', {
    forms: ['quiero', 'quieres', 'quiere', 'queremos', 'quieren'],
    examples: [
      { text: 'Quiero un café con leche.', en: 'I want a coffee with milk.', source: 'authored' },
    ],
  }),
  es(11, 'café', 'noun', 'coffee', {
    gender: 'm',
    emoji: '☕',
    forms: ['cafés'],
    examples: [
      { text: 'El café está en la mesa.', en: 'The coffee is on the table.', source: 'authored' },
    ],
  }),
  es(12, 'casa', 'noun', 'house', {
    gender: 'f',
    forms: ['casas'],
    examples: [{ text: 'La casa es grande.', en: 'The house is big.', source: 'authored' }],
  }),
  es(13, 'grande', 'adj', 'big', { forms: ['grandes', 'gran'] }),
  es(14, 'comer', 'verb', 'to eat', {
    forms: ['como', 'comes', 'come', 'comemos', 'comen'],
    examples: [{ text: 'Yo como pan.', en: 'I eat bread.', source: 'authored' }],
  }),
  es(15, 'pan', 'noun', 'bread', {
    gender: 'm',
    emoji: '🍞',
    examples: [{ text: 'El pan es bueno.', en: 'The bread is good.', source: 'authored' }],
  }),
  es(16, 'agua', 'noun', 'water', {
    gender: 'f',
    examples: [
      { text: 'Quiero agua, por favor.', en: 'I want water, please.', source: 'authored' },
    ],
  }),
  es(17, 'mesa', 'noun', 'table', { gender: 'f', forms: ['mesas'] }),
  es(18, 'amigo', 'noun', 'friend', {
    gender: 'm',
    forms: ['amigos', 'amiga', 'amigas'],
    examples: [
      {
        text: 'Mi amigo vive en una casa grande.',
        en: 'My friend lives in a big house.',
        source: 'authored',
      },
    ],
  }),
  es(19, 'mi', 'det', 'my', { forms: ['mis'] }),
  es(20, 'con', 'prep', 'with'),
  es(21, 'hola', 'intj', 'hello'),
  es(22, 'gracias', 'intj', 'thank you'),
  es(23, 'por', 'prep', 'for, by'),
  es(24, 'bueno', 'adj', 'good', { forms: ['buena', 'buenos', 'buenas', 'buen'] }),
  es(25, 'día', 'noun', 'day', { gender: 'm', forms: ['días'] }),
  es(26, 'leche', 'noun', 'milk', { gender: 'f' }),
  es(27, 'hablar', 'verb', 'to speak', {
    forms: ['hablo', 'hablas', 'habla', 'hablamos', 'hablan'],
    examples: [
      { text: 'Ella habla con mi amigo.', en: 'She speaks with my friend.', source: 'authored' },
    ],
  }),
  es(28, 'vivir', 'verb', 'to live', { forms: ['vivo', 'vives', 'vive', 'vivimos', 'viven'] }),
  es(29, 'no', 'adv', 'no, not'),
  es(30, 'sí', 'adv', 'yes'),
  es(31, 'qué', 'pron', 'what', { forms: ['que'] }),
  es(32, 'más', 'adv', 'more'),
  es(33, 'tú', 'pron', 'you', { forms: ['te', 'ti'] }),
  es(34, 'él', 'pron', 'he'),
  es(35, 'ella', 'pron', 'she'),
  es(36, 'a', 'prep', 'to', { forms: ['al'] }),
  es(37, 'para', 'prep', 'for'),
  es(38, 'hoy', 'adv', 'today'),
  es(39, 'mucho', 'adj', 'much, a lot', { forms: ['mucha', 'muchos', 'muchas'] }),
  es(40, 'gustar', 'verb', 'to please (to like)', { forms: ['gusta', 'gustan'] }),
  es(41, 'me', 'pron', 'me'),
  es(42, 'favor', 'noun', 'favour', { gender: 'm' }),
  es(43, 'ir', 'verb', 'to go', { forms: ['voy', 'vas', 'va', 'vamos', 'van'] }),
  es(44, 'pero', 'conj', 'but'),
  es(45, 'muy', 'adv', 'very'),
  es(46, 'hacer', 'verb', 'to do, to make', {
    forms: ['hago', 'haces', 'hace', 'hacemos', 'hacen'],
  }),
  es(47, 'poder', 'verb', 'can, to be able', {
    forms: ['puedo', 'puedes', 'puede', 'podemos', 'pueden'],
  }),
  es(48, 'este', 'det', 'this', { forms: ['esta', 'estos', 'estas', 'esto'] }),
  es(49, 'también', 'adv', 'also'),
  es(50, 'dos', 'num', 'two'),
  es(51, 'uno', 'num', 'one'),
  es(52, 'tres', 'num', 'three'),
  es(53, 'aquí', 'adv', 'here'),
  es(54, 'bien', 'adv', 'well, fine'),
  es(55, 'ahora', 'adv', 'now'),
  es(56, 'algo', 'pron', 'something'),
  es(57, 'cómo', 'adv', 'how', { forms: ['como'] }),
  es(58, 'cuánto', 'adv', 'how much', { forms: ['cuánta', 'cuántos', 'cuántas', 'cuanto'] }),
  es(59, 'costar', 'verb', 'to cost', { forms: ['cuesta', 'cuestan'] }),
  es(60, 'peso', 'noun', 'peso (money)', { gender: 'm', forms: ['pesos'] }),
  es(61, 'señor', 'noun', 'sir, mister', { gender: 'm', forms: ['señora'] }),
  es(62, 'tomar', 'verb', 'to take, to drink', {
    forms: ['tomo', 'tomas', 'toma', 'tomamos', 'toman'],
  }),
  es(63, 'pequeño', 'adj', 'small', { forms: ['pequeña', 'pequeños', 'pequeñas'] }),
  es(64, 'otro', 'adj', 'other, another', { forms: ['otra', 'otros', 'otras'] }),
  es(65, 'nuevo', 'adj', 'new', { forms: ['nueva', 'nuevos', 'nuevas'] }),
  es(66, 'ver', 'verb', 'to see', { forms: ['veo', 'ves', 've', 'vemos', 'ven'] }),
  es(67, 'dar', 'verb', 'to give', { forms: ['doy', 'das', 'da', 'damos', 'dan'] }),
  es(68, 'saber', 'verb', 'to know', { forms: ['sé', 'sabes', 'sabe', 'sabemos', 'saben'] }),
  es(69, 'trabajar', 'verb', 'to work', {
    forms: ['trabajo', 'trabajas', 'trabaja', 'trabajamos', 'trabajan'],
  }),
  es(70, 'libro', 'noun', 'book', { gender: 'm', forms: ['libros'] }),
  es(71, 'ciudad', 'noun', 'city', { gender: 'f', forms: ['ciudades'] }),
  es(72, 'calle', 'noun', 'street', { gender: 'f', forms: ['calles'] }),
  es(73, 'tiempo', 'noun', 'time, weather', { gender: 'm' }),
  es(74, 'año', 'noun', 'year', { gender: 'm', forms: ['años'] }),
  es(75, 'hombre', 'noun', 'man', { gender: 'm', forms: ['hombres'] }),
  es(76, 'mujer', 'noun', 'woman', { gender: 'f', forms: ['mujeres'] }),
  es(77, 'niño', 'noun', 'child, boy', { gender: 'm', forms: ['niña', 'niños', 'niñas'] }),
  es(78, 'familia', 'noun', 'family', { gender: 'f' }),
  es(79, 'madre', 'noun', 'mother', { gender: 'f', forms: ['mamá'] }),
  es(80, 'padre', 'noun', 'father', { gender: 'm', forms: ['papá'] }),
  es(81, 'comida', 'noun', 'food, meal', { gender: 'f' }),
  es(82, 'noche', 'noun', 'night', { gender: 'f', forms: ['noches'] }),
  es(83, 'mañana', 'noun', 'morning, tomorrow', { gender: 'f' }),
  es(84, 'tarde', 'noun', 'afternoon', { gender: 'f', forms: ['tardes'] }),
  es(85, 'feliz', 'adj', 'happy', { forms: ['felices'] }),
  es(86, 'cansado', 'adj', 'tired', { forms: ['cansada', 'cansados', 'cansadas'] }),
  es(87, 'perro', 'noun', 'dog', { gender: 'm', emoji: '🐶', forms: ['perros'] }),
  es(88, 'gato', 'noun', 'cat', { gender: 'm', emoji: '🐱', forms: ['gatos'] }),
  es(89, 'se', 'pron', 'oneself (reflexive)'),
  es(90, 'llamar', 'verb', 'to call', { forms: ['llamo', 'llamas', 'llama'] }),
  es(91, 'su', 'det', 'his, her, their', { forms: ['sus'] }),
  es(92, 'hay', 'verb', 'there is, there are'),
  es(93, 'porque', 'conj', 'because'),
  es(94, 'cuando', 'conj', 'when'),
  es(95, 'todo', 'adj', 'all, every', { forms: ['toda', 'todos', 'todas'] }),
  es(96, 'beber', 'verb', 'to drink', { forms: ['bebo', 'bebes', 'bebe', 'bebemos', 'beben'] }),
  es(97, 'comprar', 'verb', 'to buy', {
    forms: ['compro', 'compras', 'compra', 'compramos', 'compran'],
  }),
  es(98, 'necesitar', 'verb', 'to need', { forms: ['necesito', 'necesitas', 'necesita'] }),
  es(99, 'nombre', 'noun', 'name', { gender: 'm' }),
  es(100, 'adiós', 'intj', 'goodbye'),
  es(101, 'o', 'conj', 'or'),
  es(102, 'le', 'pron', 'to him, to her', { forms: ['les'] }),
  es(103, 'nos', 'pron', 'us'),
  es(104, 'usted', 'pron', 'you (formal)'),
  es(105, 'decir', 'verb', 'to say', { forms: ['digo', 'dices', 'dice', 'decimos', 'dicen'] }),
  es(106, 'azúcar', 'noun', 'sugar', { gender: 'm' }),
  es(107, 'caliente', 'adj', 'hot', { forms: ['calientes'] }),
  es(108, 'frío', 'adj', 'cold', { forms: ['fría', 'fríos', 'frías'] }),
  es(109, 'tienda', 'noun', 'shop', { gender: 'f' }),
  es(110, 'dinero', 'noun', 'money', { gender: 'm' }),
  es(111, 'claro', 'adv', 'of course'),
  es(112, 'nada', 'pron', 'nothing'),
  es(113, 'cinco', 'num', 'five'),
  es(114, 'diez', 'num', 'ten'),
  es(115, 'veinte', 'num', 'twenty'),
  es(116, 'treinta', 'num', 'thirty'),
  // Rarer words: unknown to an A1 learner.
  es(620, 'mercado', 'noun', 'market', {
    gender: 'm',
    examples: [{ text: 'El mercado es grande.', en: 'The market is big.', source: 'authored' }],
  }),
  es(1500, 'desayuno', 'noun', 'breakfast', { gender: 'm' }),
  es(2700, 'sobremesa', 'noun', 'conversation at the table after a meal', { gender: 'f' }),
  es(3200, 'ventana', 'noun', 'window', { gender: 'f', forms: ['ventanas'] }),
  es(4800, 'jarra', 'noun', 'jug', { gender: 'f' }),
];

export const ES_GRAMMAR: GrammarPoint[] = [
  {
    id: 'gram:es:ser-vs-estar',
    title: 'Ser and estar',
    cefr: 'A1',
    summary:
      'Spanish has two verbs for "to be". One is for what something is; the other is for how or where it is right now.',
    explanation:
      'Use **ser** for identity and lasting traits. Use **estar** for location and for states that can change, such as feelings.',
    examples: [
      { text: 'Yo estoy cansado.', en: 'I am tired.' },
      { text: 'La casa es grande.', en: 'The house is big.' },
      { text: 'El café está en la mesa.', en: 'The coffee is on the table.' },
    ],
    commonErrors: [
      {
        wrong: 'soy cansado',
        right: 'estoy cansado',
        note: 'Feelings and passing states take estar, so say "estoy cansado".',
      },
    ],
    prerequisites: [],
    cues: ['estoy', 'está', 'están', 'soy', 'es', 'son'],
    drills: [
      { text: 'Yo ____ cansado hoy.', answer: 'estoy', en: 'I am tired today.' },
      { text: 'Mi amigo ____ en casa.', answer: 'está', en: 'My friend is at home.' },
    ],
  },
  {
    id: 'gram:es:gustar',
    title: 'Saying what you like with gustar',
    cefr: 'A1',
    summary:
      'With gustar, the thing liked is the subject: "me gusta el café" is literally "coffee pleases me".',
    explanation: 'Say **me gusta** + one thing, **me gustan** + several things.',
    examples: [
      { text: 'Me gusta el café.', en: 'I like coffee.' },
      { text: 'Me gustan los perros.', en: 'I like dogs.' },
      { text: 'No me gusta la leche.', en: "I don't like milk." },
    ],
    commonErrors: [
      { wrong: 'yo gusto', right: 'me gusta', note: 'Say "me gusta", not "yo gusto".' },
    ],
    prerequisites: [],
    cues: ['me gusta', 'me gustan', 'te gusta'],
    drills: [],
  },
];

export const ES_CHUNKS: Chunk[] = [
  {
    id: 'chunk:es:buenos-dias',
    text: 'Buenos días.',
    en: 'Good morning.',
    cefr: 'A1',
    register: 'neutral',
    function: 'greeting',
  },
  {
    id: 'chunk:es:por-favor',
    text: 'Por favor.',
    en: 'Please.',
    cefr: 'A1',
    register: 'neutral',
    function: 'politeness',
  },
  {
    id: 'chunk:es:muchas-gracias',
    text: 'Muchas gracias.',
    en: 'Thank you very much.',
    cefr: 'A1',
    register: 'neutral',
    function: 'thanking',
  },
];

export const ES_TASK: TaskScenario = {
  id: 'task:es:order-coffee',
  title: 'Order a coffee',
  cefr: 'A1',
  canDo: 'I can order a drink and ask the price.',
  setting: {
    country: 'MX',
    place: 'Café La Habana, Mexico City',
    scene: 'A busy old café in the morning. You are at the counter.',
  },
  learnerRole: 'a customer',
  tutorRole: 'the barista at the counter',
  goal: 'Get a coffee with milk and find out what it costs.',
  successCriteria: [
    'The learner ordered a coffee with milk',
    'The learner asked the price or was told it',
  ],
  tutorFacts: ['A coffee with milk costs 45 pesos.', 'There is no oat milk today.'],
  usefulChunks: [{ text: 'Quiero un café con leche.', en: 'I want a coffee with milk.' }],
  targetGrammar: ['gram:es:ser-vs-estar'],
  register: 'neutral',
  cultureNote: 'Baristas greet customers warmly and briefly.',
  imageId: 'img:es:cafe-la-habana',
};

export const ES_IMAGES: ImageAsset[] = [
  {
    id: 'img:es:cafe-la-habana',
    file: 'media/es/cafe-la-habana.webp',
    width: 1200,
    height: 800,
    alt: 'The counter of an old café with a large espresso machine',
    caption: 'Café La Habana, Mexico City',
    country: 'MX',
    place: 'Mexico City',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Cafe_La_Habana.jpg',
    author: 'Example',
    license: 'CC BY-SA 4.0',
    verifiedAt: '2026-12-01',
    verifiedBy: ['category'],
    depicts: ['cafe'],
  },
  {
    id: 'img:es:madrid-terraza',
    file: 'media/es/madrid-terraza.webp',
    width: 1200,
    height: 800,
    alt: 'People sitting at a café terrace in a city square',
    caption: 'A terrace in Madrid',
    country: 'ES',
    place: 'Madrid',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Madrid_terraza.jpg',
    author: 'Example',
    license: 'CC BY 4.0',
    verifiedAt: '2026-12-01',
    verifiedBy: ['category'],
    depicts: ['terrace'],
  },
];

export const ES_CULTURE: CultureNote = {
  id: 'cult:es:sobremesa',
  kind: 'custom',
  title: 'Sobremesa',
  en: 'In Mexico, people often stay at the table after a meal to talk. This time is called sobremesa, and it can last for two hours on a Sunday.',
  region: { country: 'MX' },
  minCefr: 'A1',
  keyTerms: [{ text: 'sobremesa', en: 'time spent talking at the table after a meal' }],
  imageId: 'img:es:madrid-terraza', // deliberately the wrong country: must NOT be attached
  sources: ['https://example.org/sobremesa'],
  asOf: '2026-11-01',
};

export const ES_SLANG: SlangEntry = {
  id: 'slang:es:que-padre',
  term: 'qué padre',
  meaning: 'how cool, awesome',
  literal: 'what father',
  register: 'colloquial',
  offensiveness: 0,
  regions: ['MX'],
  usage: 'Said by people of all ages in Mexico when something is great. Not used in Spain.',
  example: { text: '¡Qué padre está tu casa!', en: 'Your house is so cool!' },
  sources: ['https://example.org/a', 'https://example.org/b'],
  asOf: '2026-10-15',
  reviewBy: '2027-10-15',
  minCefr: 'A1',
};

export const ES_SOUNDS: SoundContrast[] = [
  {
    id: 'sound:es:r-vs-rr',
    title: 'Single r and rolled rr',
    tip: 'A single r is one quick tap of the tongue; rr is a roll.',
    order: 1,
    pairs: [
      { a: { text: 'pero', en: 'but' }, b: { text: 'perro', en: 'dog' } },
      { a: { text: 'caro', en: 'expensive' }, b: { text: 'carro', en: 'car' } },
      { a: { text: 'para', en: 'for' }, b: { text: 'parra', en: 'vine' } },
      { a: { text: 'cero', en: 'zero' }, b: { text: 'cerro', en: 'hill' } },
    ],
  },
];

const CEFRS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export const ES_CHECKPOINT: CheckpointPack = {
  pseudowords: ['bla', 'tre', 'cu', 'mo', 'fi', 'pla', 'gro', 'sen'].flatMap((head) =>
    ['nto', 'rdo', 'sca', 'lmo', 'pia'].map((tail) => `${head}${tail}`),
  ),
  imitation: CEFRS.flatMap((cefr, level) =>
    Array.from({ length: 4 }, (_, i) => ({
      text: `Frase ${cefr} número ${i + 1}${' más larga'.repeat(level)}.`,
      en: `Sentence ${cefr} number ${i + 1}.`,
      cefr,
    })),
  ),
  prompts: CEFRS.map((cefr) => ({ cefr, en: `Speaking prompt for ${cefr}.` })),
};

export const ES_PACKS: FakePacks = {
  lexicon: ES_LEXICON,
  grammar: ES_GRAMMAR,
  chunks: ES_CHUNKS,
  tasks: [ES_TASK],
  culture: [ES_CULTURE],
  slang: [ES_SLANG],
  sounds: ES_SOUNDS,
  checkpoint: ES_CHECKPOINT,
  images: ES_IMAGES,
  dict: {
    ordenador: [{ headword: 'ordenador', pos: 'noun', glosses: ['computer'], rank: 5200 }],
    madrid: [{ headword: 'Madrid', pos: 'name', glosses: ['Madrid (capital of Spain)'] }],
    taza: [{ headword: 'taza', pos: 'noun', glosses: ['cup'], gender: 'f', rank: 2100 }],
  },
};

/* ───────── slivers of other languages ───────── */

export const ZH_LEXICON: LexEntry[] = [
  lexEntry('zh', 1, '我', 'pron', 'I, me', { rom: 'wǒ' }),
  lexEntry('zh', 2, '是', 'verb', 'to be', { rom: 'shì' }),
  lexEntry('zh', 3, '喜欢', 'verb', 'to like', { rom: 'xǐhuan' }),
  lexEntry('zh', 4, '茶', 'noun', 'tea', { rom: 'chá', classifier: '杯' }),
  lexEntry('zh', 5, '喝', 'verb', 'to drink', { rom: 'hē' }),
  lexEntry('zh', 6, '小', 'adj', 'small', { rom: 'xiǎo' }),
  lexEntry('zh', 7, '明', 'adj', 'bright', { rom: 'míng' }),
  lexEntry('zh', 8, '很', 'adv', 'very', { rom: 'hěn' }),
  lexEntry('zh', 9, '好', 'adj', 'good', { rom: 'hǎo' }),
  lexEntry('zh', 3000, '咖啡', 'noun', 'coffee', { rom: 'kāfēi', classifier: '杯' }),
];

export const HI_LEXICON: LexEntry[] = [
  lexEntry('hi', 1, 'मैं', 'pron', 'I'),
  lexEntry('hi', 2, 'चाय', 'noun', 'tea', { gender: 'f' }),
  lexEntry('hi', 3, 'पीना', 'verb', 'to drink', { forms: ['पीता', 'पीती', 'पीते'] }),
  lexEntry('hi', 4, 'होना', 'verb', 'to be', { forms: ['हूँ', 'है', 'हैं'] }),
];

export const HI_SCRIPT: ScriptUnit[] = [
  {
    id: 'script:hi:a',
    symbol: 'अ',
    kind: 'vowel',
    rom: 'a',
    order: 1,
    group: 'Vowels 1',
    examples: [{ text: 'अब', rom: 'ab', en: 'now' }],
    confusables: ['आ'],
  },
  {
    id: 'script:hi:aa',
    symbol: 'आ',
    kind: 'vowel',
    rom: 'ā',
    order: 2,
    group: 'Vowels 1',
    examples: [{ text: 'आम', rom: 'ām', en: 'mango' }],
    confusables: ['अ'],
  },
  {
    id: 'script:hi:i',
    symbol: 'इ',
    kind: 'vowel',
    rom: 'i',
    order: 3,
    group: 'Vowels 1',
    examples: [{ text: 'इधर', rom: 'idhar', en: 'here' }],
    confusables: ['ई'],
  },
  {
    id: 'script:hi:ii',
    symbol: 'ई',
    kind: 'vowel',
    rom: 'ī',
    order: 4,
    group: 'Vowels 1',
    examples: [{ text: 'ईख', rom: 'īkh', en: 'sugarcane' }],
    confusables: ['इ'],
  },
  {
    id: 'script:hi:ka',
    symbol: 'क',
    kind: 'consonant',
    rom: 'ka',
    order: 5,
    group: 'Consonants 1',
    examples: [{ text: 'कल', rom: 'kal', en: 'tomorrow' }],
    confusables: ['फ'],
  },
  {
    id: 'script:hi:kha',
    symbol: 'ख',
    kind: 'consonant',
    rom: 'kha',
    order: 6,
    group: 'Consonants 1',
    examples: [{ text: 'खग', rom: 'khag', en: 'bird' }],
    confusables: [],
  },
];

export const AR_LEXICON: LexEntry[] = [
  lexEntry('ar', 1, 'في', 'prep', 'in'),
  lexEntry('ar', 2, 'بيت', 'noun', 'house', { forms: ['البيت'] }),
  lexEntry('ar', 3, 'كبير', 'adj', 'big'),
  lexEntry('ar', 4, 'هذا', 'pron', 'this'),
];
