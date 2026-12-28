/**
 * Reviewed exceptions to the automatic rules.
 *
 * The allocation rule in lemmatize.ts gets the overwhelming majority of forms right, but a few
 * very frequent surface forms are homographs that no rule based on dictionary data alone can
 * split. Each line here was added after reading the generated lexicon; keep the list short and
 * say why.
 */
import type { LangCode } from '../../../src/contracts/languages';

/** Surface form (dictKey) → "<lemma>|<pos>" that takes its whole count. */
export const SURFACE_OVERRIDES: Partial<Record<LangCode, Record<string, string>>> = {
  fr: {
    faut: 'falloir|verb', // also listed as an archaic form of faillir
    vu: 'voir|verb', // the preposition "vu (que)" is rare beside the participle
    dit: 'dire|verb', // not the legal "dit" (alias)
    fois: 'fois|noun', // "time, occasion"; the preposition "times" (3 fois 4) is rare and the noun is invariable
  },
  ar: {
    // أ + ليس "isn't it…?" — the question prefix is not in the tables, and a rare adjective has the same letters.
    اليس: 'لَيْسَ|verb',
    // Unvowelled ان is أَنْ / أَنَّ "that", إِنَّ "indeed" or إِنْ "if"; "that" before a verb is the commonest.
    ان: 'أَنْ|conj',
    // "can": form IV أَمْكَنَ; unvowelled it is also form II مَكَّنَ "to strengthen".
    يمكن: 'أَمْكَنَ|verb', يمكنني: 'أَمْكَنَ|verb', يمكنك: 'أَمْكَنَ|verb', يمكننا: 'أَمْكَنَ|verb', يمكنه: 'أَمْكَنَ|verb',
    يمكنها: 'أَمْكَنَ|verb', يمكنكم: 'أَمْكَنَ|verb', يمكنهم: 'أَمْكَنَ|verb', امكن: 'أَمْكَنَ|verb',
  },
  bn: {
    নেই: 'নাই|adv', // "is not, there is no" — not a form of নেওয়া "to take"
    কথা: 'কথা|noun', // "word, talk"; the postposition "about" is the same noun in use
    ঢাকা: 'ঢাকা|name', // Dhaka, far more often than "lid" or "to cover"
    হয়: 'হওয়া|verb', // "is, becomes"; the conjunction "either" (হয় … নয়) is rare beside it
    হয়ে: 'হওয়া|verb', // "having become"; the postposition "via" is the same form in use
  },
  hi: {
    और: 'और|conj', // "and" — Wiktionary lists the adverb "more" first
    काफी: 'काफ़ी|adv', // "quite, enough" written without the nuqta, not कॉफ़ी "coffee"
  },
  pt: {
    quer: 'querer|verb', // "quer … quer" (whether … or) is rare beside "he/she wants"
    preciso: 'precisar|verb', // "preciso de…" (I need) far outnumbers the adjective "precise"
  },
};

/**
 * Lemmas ("<lemma>|<pos>") kept out of the lexicon although they pass the automatic filters:
 * subtitle credits, letter names filed as nouns, and similar artefacts. They stay in the
 * dictionary.
 */
export const LEXICON_BLOCKLIST: Partial<Record<LangCode, string[]>> = {};

/**
 * Subtitle noises that are not in the dictionary and would otherwise be "analysed" as something
 * else (Arabic أوه "oh" as أو + ه "or him").
 */
export const IGNORED_SURFACES: Partial<Record<LangCode, string[]>> = {
  ar: ['اوه', 'اووه', 'اه', 'هاه', 'امم', 'مم', 'هاي', 'اوو'],
};

/**
 * Lemmas cited under a form a learner would not look up. Bengali files its defective verb
 * "to be, to exist, to have" under the bare stem আছ-; the lexicon shows the everyday form.
 */
export const LEMMA_ALIASES: Partial<Record<LangCode, Record<string, string>>> = {
  bn: { 'আছ-': 'আছে' },
};

/**
 * Reviewed glosses for a few very frequent function words whose dictionary definition is a
 * grammatical description, or lists a rare sense first. "<lemma>|<pos>" → glosses.
 */
export const GLOSS_OVERRIDES: Partial<Record<LangCode, Record<string, string[]>>> = {
  zh: {
    '把|prep': ['(marks the object before the verb)', 'to hold', 'handle'],
    '被|prep': ['by (passive marker)'],
    '跟|prep': ['with', 'and', 'to follow'],
    '在|prep': ['at, in', 'to be at', '(action in progress)'],
    '给|prep': ['to give', 'to, for'],
    '对|prep': ['right, correct', 'to, towards'],
    '得|part': ['(links a verb to its complement)', 'to get', 'must'],
    '着|part': ['(ongoing action or state)'],
    '过|part': ['(have done before)', 'to pass, to cross'],
    '地|part': ['(turns a word into an adverb)', 'earth, ground'],
  },
  ar: {
    'أَنْ|conj': ['that', 'to (before a verb)'],
    'مِنْ|prep': ['from', 'of', 'than'],
    'هَلْ|part': ['(yes/no question particle)'],
    'أَمْكَنَ|verb': ['to be possible', 'can', 'to enable'],
  },
  fr: {
    'ça|pron': ['that, this, it'],
    'se|pron': ['himself, herself, itself', 'oneself', 'each other'],
    'y|pron': ['there', 'to it, about it'],
  },
  pt: {
    'seu|det': ['his, her, their', 'your'],
    'um|num': ['a, an', 'one'],
  },
};
