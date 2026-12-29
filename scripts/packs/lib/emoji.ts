/**
 * A single emoji for clearly imageable, concrete meanings.
 *
 * Source: Unicode CLDR English annotations (the emoji's name) and emoji-test.txt (its group).
 * An emoji is attached only when
 *   • the entry is a noun,
 *   • its primary gloss, with no disambiguating qualifier, is exactly an emoji's CLDR name
 *     ("dog", "house", "airplane") or one of a short reviewed list of everyday synonyms
 *     ("car" → automobile), and
 *   • the emoji comes from a concrete group (animals, food, places, objects, activities,
 *     body parts, people) — never smileys, symbols or flags.
 * English words with several unrelated concrete meanings ("bat", "seal", "date") are excluded.
 * When in doubt there is no emoji.
 */
import { readFileSync } from 'node:fs';

const ALLOWED_GROUPS = new Set(['Animals & Nature', 'Food & Drink', 'Travel & Places', 'Activities', 'Objects']);
const ALLOWED_SUBGROUPS = new Set(['body-parts', 'person']);
const ALLOWED_PERSON_NAMES = new Set(['baby', 'child', 'boy', 'girl', 'man', 'woman', 'old man', 'old woman']);

/** Everyday words whose emoji has a different CLDR name. Reviewed by hand; keep it short. */
const SYNONYMS: Record<string, string> = {
  car: 'automobile', apple: 'red apple', book: 'open book', heart: 'red heart', tree: 'deciduous tree',
  moon: 'crescent moon', home: 'house', cheese: 'cheese wedge', milk: 'glass of milk', coffee: 'hot beverage',
  beer: 'beer mug', wine: 'wine glass', rice: 'cooked rice', meat: 'cut of meat', train: 'locomotive',
  plane: 'airplane', aeroplane: 'airplane', boat: 'sailboat', bike: 'bicycle', shoe: "man's shoe",
  shirt: 't-shirt', hand: 'raised hand', beach: 'beach with umbrella', island: 'desert island',
  computer: 'laptop', knife: 'kitchen knife', ball: 'soccer ball', gift: 'wrapped gift', present: 'wrapped gift',
  box: 'package', orange: 'tangerine', corn: 'ear of corn', honey: 'honey pot', cake: 'shortcake',
  chocolate: 'chocolate bar', soup: 'pot of food', bee: 'honeybee', sheep: 'ewe', whale: 'spouting whale',
  sea: 'water wave', ocean: 'water wave', office: 'office building', truck: 'delivery truck', lorry: 'delivery truck',
  piano: 'musical keyboard', lock: 'locked', diamond: 'gem stone', telephone: 'telephone', phone: 'mobile phone',
  rain: 'cloud with rain', lightning: 'high voltage', world: 'globe showing Europe-Africa', earth: 'globe showing Europe-Africa',
  map: 'world map', city: 'cityscape', money: 'money bag', tea: 'teacup without handle', dog: 'dog', cat: 'cat',
  cow: 'cow', pig: 'pig', horse: 'horse', chicken: 'chicken', rabbit: 'rabbit', mouse: 'mouse', monkey: 'monkey',
  tiger: 'tiger', flower: 'blossom', bridge: 'bridge at night', glasses: 'glasses', spectacles: 'glasses',
  eye: 'eye', letter: 'envelope', film: 'film frames', egg: 'egg', bus: 'bus', taxi: 'taxi', key: 'key',
  bread: 'bread', tooth: 'tooth', newspaper: 'newspaper', lemon: 'lemon', potato: 'potato', tomato: 'tomato',
  grape: 'grapes', grapes: 'grapes', peanut: 'peanuts', sun: 'sun', star: 'star', fire: 'fire', cloud: 'cloud',
  ship: 'ship', bed: 'bed', door: 'door', chair: 'chair', umbrella: 'umbrella', clock: 'alarm clock',
  television: 'television', tv: 'television', pencil: 'pencil', pen: 'pen', bell: 'bell', hammer: 'hammer',
  mountain: 'mountain', school: 'school', hospital: 'hospital', bank: 'bank', hotel: 'hotel', church: 'church',
  fish: 'fish', bird: 'bird', snake: 'snake', lion: 'lion', bear: 'bear', elephant: 'elephant', wolf: 'wolf',
  duck: 'duck', frog: 'frog', spider: 'spider', ant: 'ant', butterfly: 'butterfly', rose: 'rose', leaf: 'leaf fluttering in wind',
  banana: 'banana', strawberry: 'strawberry', carrot: 'carrot', onion: 'onion', garlic: 'garlic', salt: 'salt',
  butter: 'butter', pizza: 'pizza', sandwich: 'sandwich', bicycle: 'bicycle', motorcycle: 'motorcycle',
  airplane: 'airplane', rocket: 'rocket', guitar: 'guitar', drum: 'drum', camera: 'camera', radio: 'radio',
  candle: 'candle', scissors: 'scissors', spoon: 'spoon', ring: 'ring', crown: 'crown', dress: 'dress',
  watch: 'watch', nose: 'nose', ear: 'ear', mouth: 'mouth', foot: 'foot', leg: 'leg', bone: 'bone', brain: 'brain',
  baby: 'baby', child: 'child', boy: 'boy', girl: 'girl', man: 'man', woman: 'woman', house: 'house',
  rainbow: 'rainbow', snowman: 'snowman', volcano: 'volcano', desert: 'desert', tent: 'tent', castle: 'castle',
  factory: 'factory', stadium: 'stadium', helicopter: 'helicopter', anchor: 'anchor', trophy: 'trophy',
  balloon: 'balloon', battery: 'battery', magnet: 'magnet', ladder: 'ladder', broom: 'broom', basket: 'basket',
  soap: 'soap', toilet: 'toilet', shower: 'shower', bathtub: 'bathtub', toothbrush: 'toothbrush', pill: 'pill',
  syringe: 'syringe', microscope: 'microscope', telescope: 'telescope', coin: 'coin', calendar: 'calendar',
  notebook: 'notebook', briefcase: 'briefcase', backpack: 'backpack', luggage: 'luggage', envelope: 'envelope',
  mushroom: 'mushroom', goat: 'goat', camel: 'camel', dolphin: 'dolphin', shark: 'shark', octopus: 'octopus',
  turtle: 'turtle', eagle: 'eagle', owl: 'owl', fox: 'fox', rat: 'rat', violin: 'violin', trumpet: 'trumpet',
  microphone: 'microphone', ticket: 'ticket', kite: 'kite', flashlight: 'flashlight', shield: 'shield',
};

/** Glosses that name several unrelated concrete things — never given an emoji. */
const AMBIGUOUS = new Set([
  'seal', 'bat', 'crane', 'club', 'rock', 'bow', 'date', 'palm', 'nail', 'bark', 'spring', 'temple', 'organ', 'mole',
  'pipe', 'fly', 'bill', 'note', 'pitcher', 'mint', 'pool', 'post', 'trunk', 'court', 'match', 'model', 'monitor',
  'bug', 'log', 'jam', 'tie', 'fan', 'top', 'tip', 'can', 'cap', 'plug', 'chip', 'chips', 'bowl', 'pot', 'pan',
  'safe', 'scale', 'scales', 'toll', 'mail', 'file', 'chest', 'iron', 'light', 'right', 'left', 'back', 'saw',
  'ruler', 'pupil', 'check', 'tap', 'wing', 'shell', 'horn', 'letter', 'film', 'present', 'ball', 'orange', 'office',
  'record', 'label', 'bolt', 'joint', 'plane', 'sink', 'trap', 'ticket', 'stamp', 'toast', 'squash', 'bar',
]);

export interface EmojiTable {
  /** Lower-case English word or phrase → emoji. */
  byGloss: Map<string, string>;
}

/** Build the gloss → emoji table from the two Unicode files (paths in the cache). */
export function loadEmojiTable(annotationsPath: string, emojiTestPath: string): EmojiTable {
  const ann = JSON.parse(readFileSync(annotationsPath, 'utf8')) as {
    annotations: { annotations: Record<string, { tts?: string[] }> };
  };
  return buildEmojiTable(ann.annotations.annotations, readFileSync(emojiTestPath, 'utf8'));
}

export function buildEmojiTable(annotations: Record<string, { tts?: string[] }>, emojiTest: string): EmojiTable {
  const strip = (e: string) => e.replace(/\ufe0f/g, '');
  const cldrName = new Map<string, string>();
  for (const [emoji, a] of Object.entries(annotations)) if (a.tts?.[0]) cldrName.set(strip(emoji), a.tts[0].toLowerCase());

  const byName = new Map<string, string>();
  let group = '';
  let subgroup = '';
  for (const line of emojiTest.split('\n')) {
    if (line.startsWith('# group:')) group = line.slice(8).trim();
    else if (line.startsWith('# subgroup:')) subgroup = line.slice(11).trim();
    const m = /;\s*fully-qualified\s*#\s*(\S+)\s+E[\d.]+\s+(.+)$/.exec(line);
    if (!m) continue;
    const emoji = m[1]!;
    const name = (cldrName.get(strip(emoji)) ?? m[2]!).toLowerCase();
    if (name.includes(':')) continue; // skin-tone and hair variants
    const ok =
      ALLOWED_GROUPS.has(group) || (ALLOWED_SUBGROUPS.has(subgroup) && (subgroup !== 'person' || ALLOWED_PERSON_NAMES.has(name)));
    if (ok && !byName.has(name)) byName.set(name, emoji);
  }

  const byGloss = new Map<string, string>();
  for (const [name, emoji] of byName) {
    if (name.split(' ').length <= 2 && !/\b(?:button|sign|symbol|face|flag|arrow|mark|square|circle|suit)\b/.test(name)) byGloss.set(name, emoji);
  }
  for (const [word, name] of Object.entries(SYNONYMS)) {
    const emoji = byName.get(name);
    if (emoji) byGloss.set(word, emoji);
  }
  for (const word of AMBIGUOUS) byGloss.delete(word);
  return { byGloss };
}

/**
 * The emoji for a noun's primary gloss, or undefined. `rawPrimary` is the unedited first
 * definition: a qualifier in brackets ("key (of a keyboard)") means a non-default sense.
 */
export function emojiFor(table: EmojiTable, pos: string, primaryGloss: string | undefined, rawPrimary?: string): string | undefined {
  if (pos !== 'noun' || !primaryGloss) return undefined;
  if (rawPrimary && /[([]/.test(rawPrimary)) return undefined;
  const first = primaryGloss.split(/,\s*/)[0]!;
  const word = first
    .toLowerCase()
    .replace(/^(?:a|an|the)\s+/, '')
    .trim();
  if (!word || word.split(' ').length > 2) return undefined;
  return table.byGloss.get(word);
}
