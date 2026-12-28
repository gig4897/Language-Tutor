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
    passe: 'passer|verb', // "il passe, ça se passe"; the noun "pass" is mostly a sports term
    fois: 'fois|noun', // "time, occasion"; the preposition "times" (3 fois 4) is rare and the noun is invariable
  },
  ar: {
    // Unvowelled كان is "was"; كَأَنَّ "as if" shares the letters once the alif forms are unified.
    كان: 'كَانَ|verb', وكان: 'كَانَ|verb', لكان: 'كَانَ|verb', فكان: 'كَانَ|verb',
    باس: 'بَأْس|noun', لاباس: 'بَأْس|noun', // "لا بأس" (never mind), not "to kiss"
    يوجد: 'وَجَدَ|verb', توجد: 'وَجَدَ|verb', // "there is": the passive of "to find"
    مثل: 'مِثْل|noun', مثلك: 'مِثْل|noun', مثلي: 'مِثْل|noun', مثله: 'مِثْل|noun', مثلها: 'مِثْل|noun', مثلنا: 'مِثْل|noun', مثلهم: 'مِثْل|noun', // "like"
    قدم: 'قَدَم|noun', القدم: 'قَدَم|noun', // "foot" (كرة القدم), not "time long past"
    ابي: 'أَب|noun', // "my father"
    افهم: 'فَهِمَ|verb', // "I understand"
    // أ + ليس "isn't it…?" — the question prefix is not in the tables, and a rare adjective has the same letters.
    اليس: 'لَيْسَ|verb',
    // Unvowelled ان is أَنْ / أَنَّ "that", إِنَّ "indeed" or إِنْ "if"; "that" before a verb is the commonest.
    ان: 'أَنْ|conj',
    // "can": form IV أَمْكَنَ; unvowelled it is also form II مَكَّنَ "to strengthen".
    يمكن: 'أَمْكَنَ|verb', يمكنني: 'أَمْكَنَ|verb', يمكنك: 'أَمْكَنَ|verb', يمكننا: 'أَمْكَنَ|verb', يمكنه: 'أَمْكَنَ|verb',
    يمكنها: 'أَمْكَنَ|verb', يمكنكم: 'أَمْكَنَ|verb', يمكنهم: 'أَمْكَنَ|verb', امكن: 'أَمْكَنَ|verb',
  },
  es: {
    puede: 'poder|verb', // "can", not the interjection "could be"
    otra: 'otro|det', // also listed as an interjection ("not again!")
    sale: 'salir|verb',
  },
  bn: {
    করার: 'করা|verb', // "of doing"; the noun "agreement" is rare
    নয়: 'নয়|verb', নও: 'নয়|verb', নই: 'নয়|verb', নন: 'নয়|verb', // "is not", far more often than "nine"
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
    terra: 'terra|noun', // "land, earth" — the table of aterrar "to land" lists it too
    certeza: 'certeza|noun', // "ter certeza" (to be sure); translations say "sure", the interjection's gloss
    ei: 'ei|intj', // "hey!", not a northern "here is"
    claro: 'claro|intj', // "of course" in speech; the adjective keeps clara, claros…
  },
};

/**
 * Lemmas ("<lemma>|<pos>") kept out of the lexicon although they pass the automatic filters:
 * subtitle credits, letter names filed as nouns, and similar artefacts. They stay in the
 * dictionary.
 */
export const LEXICON_BLOCKLIST: Partial<Record<LangCode, string[]>> = {
  es: ['otro|intj', 'puede|intj', 'do|noun', 'sale|intj', 'go|noun', 're|noun', 'uh|intj'],
  fr: ['mais|intj', 'al|pron', 'man|det', 'karen|noun', 'boston|noun', 'aimé|verb', 'genre|intj', 'go|noun'],
  pt: ['in|adj', 's|noun', 'h|noun', 'in|prep', 'foda|noun', 'cooper|noun', 'á|prep', 'ma|prep', 'go|noun', 'han|noun', 'amo|intj', 'ei|adv'],
  bn: ['দেওয়া|noun', 'করার|noun', 'জামির|noun', 'রাসেল|noun', 'রাইয়ান|noun', 'সরফরাজ|noun'],
  ar: ['رَأَّى|verb'],
  zh: ['於|noun', '宋体|noun', '简体|noun', '薇|noun', '蔚|noun', '尼|noun', '伊|noun', '艾|noun', '唔|noun', '呦|noun', '过得|noun', '阿|noun'],
};

/** Tatoeba sentences the automatic check wrongly accepts as examples (found when reading the top 300). */
export const EXAMPLE_BLOCKLIST: Partial<Record<LangCode, string[]>> = {
  ar: ['أمرنا بفعل ذلك.'], // "we were ordered": the verb أَمَرَ, offered for the noun أَمْر
};

/**
 * Real but rare lemmas whose forms are written like those of an everyday word: unvowelled أخبرني is
 * أَخْبَرَ "to tell", not خَبَرَ "to know by experience". They only win a form nothing else explains.
 */
export const RARE_LEMMAS: Partial<Record<LangCode, string[]>> = {
  ar: [
    'خَبَرَ|verb', 'خَرَّجَ|verb', 'وَدَى|verb', 'بَاسَ|verb', 'مَثَلَ|verb', 'رَأَّى|verb', 'لَبَدَ|verb', 'أَفْهَمَ|verb', 'أَوْجَدَ|verb',
    'خَبَّرَ|verb', 'خَبُرَ|verb', 'أَبَّى|verb', 'قِدْم|adv', 'حَبَّ|verb', 'نَفَس|noun', 'أَرَى|verb', 
  ],
};

/**
 * Subtitle noises that are not in the dictionary and would otherwise be "analysed" as something
 * else (Arabic أوه "oh" as أو + ه "or him").
 */
export const IGNORED_SURFACES: Partial<Record<LangCode, string[]>> = {
  ar: ['د', 'دي', 'اد', 'ادي', 'اوه', 'اووه', 'اه', 'هاه', 'امم', 'مم', 'هاي', 'اوو'],
};

/**
 * Lemmas cited under a form a learner would not look up. Bengali files its defective verb
 * "to be, to exist, to have" under the bare stem আছ-; the lexicon shows the everyday form.
 */
export const LEMMA_ALIASES: Partial<Record<LangCode, Record<string, string>>> = {
  // "to not be" (নহা, obsolete as such) survives as নয় "is not".
  bn: { 'আছ-': 'আছে', নহা: 'নয়' },
};

/**
 * Reviewed glosses for frequent words whose dictionary definition is a grammatical description,
 * lists a rare sense first, or is too vague to learn from. "<lemma>|<pos>" → glosses. A lemma
 * listed here may enter the lexicon even when all its dictionary senses are filtered out.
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
    '月|noun': ['month', 'moon'],
    '的|part': ['of', '\'s', '(links a description to a noun)'],
    '了|part': ['(completed action or change)'],
    '吗|part': ['(yes/no question)'],
    '吧|part': ['(suggestion: let\'s, shall we)', 'right?, I suppose'],
    '呢|part': ['and what about…?', '(softens a question)'],
    '就|adv': ['then', 'just, right away', 'exactly'],
    '啊|part': ['(adds warmth or emphasis)', 'ah'],
    '别|adv': ['don\'t', 'other'],
    '当|prep': ['when', 'to be, to work as'],
    '才|adv': ['only, only then', 'just now'],
    '们|part': ['(plural of people)'],
    '嘛|part': ['(this is obvious)'],
    '呀|part': ['(adds warmth or emphasis)', 'ah'],
    '啦|part': ['(completed action, with emphasis)'],
    '么|part': ['(question or suffix particle)'],
    '不想|verb': ['not to want to'],
    '不会|verb': ['can\'t, not to know how to', 'won\'t'],
    '先生|noun': ['Mr, sir', 'gentleman', 'husband'],
    '里|noun': ['in, inside'],
    '中|noun': ['in, among', 'middle'],
    '上|noun': ['on, on top', 'up'],
    '下|adj': ['down, under', 'next'],
    '让|verb': ['to let, to allow', 'to make (someone do)'],
    '是|verb': ['to be', 'yes'],
    '只有|conj': ['only', 'only if'],
    '等|verb': ['to wait', 'and so on'],
    '多|adj': ['many, much', 'more'],
    '哪|pron': ['which'],
    '当然|adv': ['of course'],
    '太|adv': ['too', 'so, extremely'],
    '天|noun': ['day', 'sky'],
    '钱|noun': ['money'],
    '带|noun': ['to bring, to take along', 'belt, band'],
    '后|noun': ['after', 'behind, back'],
    '比|prep': ['than, compared with', 'to compare'],
    '妈|noun': ['mum, mom'],
    '干|adj': ['dry', 'to do'],
    '所|part': ['(what is…, that which)', 'place'],
    '点|verb': ['o\'clock', 'a bit', 'to tap, to order'],
    '老|adj': ['old'],
    '第|noun': ['(number prefix: -th)'],
    '之|pron': ['of, \'s (written)'],
    '啥|pron': ['what'],
    '过去|noun': ['past', 'to go over'],
    '走|verb': ['to walk', 'to leave, to go'],
    '女人|noun': ['woman'],
    '出来|verb': ['to come out'],
    '叫|verb': ['to be called', 'to call', 'to shout'],
    '都|adv': ['all, both', 'even'],
    '真|adj': ['real, true', 'really'],
    '哦|part': ['oh'],
    '嗯|intj': ['mm, yes'],
    '没事|intj': ['it\'s nothing, no problem'],
    '明白|verb': ['to understand', 'clear'],
    '大家|pron': ['everyone'],
    '一起|adv': ['together'],
    '想|verb': ['to want to, would like', 'to think', 'to miss'],
    '会|verb': ['can, to know how to', 'will'],
    '您|pron': ['you (polite)'],
    '人|noun': ['person, people'],
    '要|verb': ['to want', 'to need', 'will, going to'],
    '因为|conj': ['because'],
    '再|adv': ['again'],
    '请|verb': ['please', 'to invite'],
    '组|verb': ['group, team', 'to form'],
    '牛|adj': ['awesome', 'ox, cow'],
    '谢谢|intj': ['thank you'],
    '向|prep': ['towards'],
    '些|classifier': ['some, a few'],
    '有人|verb': ['someone, there is someone'],
    '用来|verb': ['to be used for'],
    '个|classifier': ['(general measure word)'],
    '担心|verb': ['to worry'],
    '师父|noun': ['master', 'skilled worker'],
    '咋|noun': ['how, why'],
    '一直|adv': ['always, all along', 'straight ahead'],
    '吃|verb': ['to eat'],
    '为|prep': ['for', 'because of'],
    '而|conj': ['and, but'],
    '真的|adv': ['really'],
    '不错|adj': ['not bad, pretty good'],
    '陛下|noun': ['Your Majesty'],
    '所谓|adj': ['so-called'],
  },
  ar: {
    'أَنْ|conj': ['that', 'to (before a verb)'],
    'مِنْ|prep': ['from', 'of', 'than'],
    'هَلْ|part': ['(yes/no question particle)'],
    'أَمْكَنَ|verb': ['to be possible', 'can', 'to enable'],
    'أَوْ|conj': ['or'],
    'مُنْذُ|prep': ['since', 'ago'],
    'أَيُّهَا|part': ['O… (calling someone)'],
    'وَلَا|conj': ['and not, nor'],
    'أَلَّا|conj': ['that not, not to'],
    'لَقَدْ|part': ['(emphasis: indeed, already)'],
    'كَذَٰلِكَ|adv': ['likewise', 'too, also'],
    'هُوَ|pron': ['he', 'it'],
    'كَانَ|verb': ['to be', 'was, were'],
    'لَا|part': ['no', 'not', 'don\'t'],
    'يَا|part': ['O, hey (calling someone)'],
    'وَجَدَ|verb': ['to find', 'there is (يوجد)', 'to get, to obtain'],
    'بَأْس|noun': ['harm', 'strength, courage'],
    'صَبَاح|noun': ['morning'],
    'يَد|noun': ['hand'],
    'فَعَلَ|verb': ['to do', 'to act'],
    'أَمْ|conj': ['or (in questions)'],
    'فَتَاة|noun': ['girl, young woman'],
    'صَحِيح|adj': ['correct, right', 'true', 'healthy'],
    'عَرَفَ|verb': ['to know', 'to be familiar with'],
    'أَمْر|noun': ['matter, affair', 'order, command'],
    'وَجْه|noun': ['face', 'front'],
    'أَتَى|verb': ['to come', 'to bring'],
    'شَعَرَ|verb': ['to feel', 'to realize, to notice'],
    'أَصْبَحَ|verb': ['to become'],
    'قَامَ|verb': ['to do, to undertake', 'to stand up, to get up'],
    'لَدَى|prep': ['to have (with a pronoun)', 'at, with'],
    'وَدَعَ|verb': ['to let, to let be', 'to leave'],
    'تَعَالَ|verb': ['come!'],
    'جَمِيع|adj': ['all, every', 'whole'],
    'قَدْ|part': ['already', 'might, perhaps'],
    'خَرَجَ|verb': ['to go out, to leave', 'to exit'],
    'عِنْدَ|prep': ['at, with', 'to have (with a pronoun)', 'at the time of'],
    'وَصَلَ|verb': ['to arrive', 'to connect, to join'],
    'نَفْس|noun': ['self', 'same', 'soul'],
    'مِثْل|noun': ['like, similar to', 'similarity'],
    'هَا|part': ['here is, look'],
    'نِسْبَةً|adv': ['in relation to'],
    'رِفَاق|noun': ['companions, friends'],
    'مَال|noun': ['money', 'wealth, property'],
    'عَمَل|noun': ['work, job', 'act, deed'],
    'صُورَة|noun': ['picture, photo', 'image', 'form'],
  },
  bn: {
    'এক|num': ['one'],
    'বেশ|noun': ['quite, rather', 'good', 'appearance'],
    'নয়|verb': ['is not, are not'],
    'জ্বী|part': ['yes (polite)'],
    'আমরা|pron': ['we'],
    'তুমি|pron': ['you (familiar)'],
    'আপনি|pron': ['you (polite)'],
    'তুই|pron': ['you (very informal)'],
    'তো|part': ['(emphasis: so, then)'],
    'নাই|adv': ['is not, there is not', 'not'],
    'সম্ভব|adj': ['possible', 'likely, probable'],
    'দায়িত্ব|noun': ['responsibility, duty'],
    'স্ত্রী|noun': ['wife', 'woman'],
    'ও|pron': ['he, she, that', 'also, and'],
    'এ|pron': ['this', 'he, she'],
    'শেষ|noun': ['end, finish', 'last'],
    'পরিবর্তন|noun': ['change', 'alteration'],
    'নগরী|noun': ['city'],
    'হিসাব|noun': ['calculation', 'account', 'bill'],
    'একজন|det': ['one (person), a'],
    'করোনা|noun': ['corona, coronavirus'],
    'আছে|verb': ['to have', 'there is, there are', 'to exist'],
  },
  hi: {
    'हम|pron': ['we', 'I (informal)'],
    'कार|noun': ['car', 'work, action'],
    'आप|pron': ['you (polite)'],
    'तुम|pron': ['you (familiar)'],
    'से|prep': ['from', 'by, with', 'since', 'than'],
    'भी|part': ['also, too', 'even'],
    'क्या|part': ['(yes/no question)', 'what'],
    'ही|part': ['only, just', '(emphasis)'],
    'ने|prep': ['(marks who did a past action)'],
    'यही|pron': ['this very one'],
    'लोग|part': ['(marks the plural)'],
    'का|prep': ['of, \'s'],
    'को|prep': ['to', '(marks the object)'],
    'अपना|pron': ['one\'s own'],
    'पैसा|noun': ['money', 'paisa'],
    'दुर्गा|noun': ['Durga (goddess)'],
    'नमस्ते|intj': ['hello', 'goodbye'],
    'बारा|noun': ['(के बारे में) about', 'time, turn'],
    'पता|noun': ['address', 'knowledge, clue'],
    'क्षेत्र|noun': ['area, region', 'field'],
    'चीज़|noun': ['thing', 'cheese'],
    'गोली|noun': ['bullet', 'pill', 'ball'],
    'एक|num': ['one', 'a, an'],
    'काम|noun': ['work, task', 'job', 'use, purpose'],
    'साल|noun': ['year'],
    'बार|noun': ['time, occasion', 'bar'],
  },
  fr: {
    'ça|pron': ['that, this, it'],
    'se|pron': ['himself, herself, itself', 'oneself', 'each other'],
    'y|pron': ['there', 'to it, about it'],
    'truc|noun': ['thing, thingy', 'trick'],
    'là|adv': ['there', 'here'],
    'ouais|intj': ['yeah, yep'],
    'eh|intj': ['hey'],
    'papa|noun': ['dad, daddy'],
    'gens|noun': ['people'],
    'plaire|verb': ['to please, to be liked'],
    'désolé|adj': ['sorry', 'desolate'],
    'accord|noun': ['agreement', 'permission, consent', 'chord'],
    'argent|noun': ['money', 'silver'],
    'assez|adv': ['enough', 'quite, rather'],
    'coup|noun': ['blow, hit', 'shot', 'go, time'],
    'bonjour|noun': ['hello', 'good morning'],
    'aux|prep': ['to the, at the'],
    'dès|prep': ['from, as early as', 'as soon as'],
    'noël|noun': ['Christmas', 'Christmas carol'],
    'blague|noun': ['joke'],
    'passion|noun': ['passion, enthusiasm'],
    'voilà|prep': ['there is, there are', 'that\'s it, there you go'],
    'du|prep': ['of the, from the', 'some'],
    'seul|adj': ['alone', 'only, single', 'lonely'],
    'rendre|verb': ['to give back', 'to make (+ adjective)'],
    'soi|pron': ['oneself'],
    'le|det': ['the'],
  },
  es: {
    'partir|verb': ['to leave, to depart', 'to split, to divide'],
    'venir|verb': ['to come'],
    'gustar|verb': ['to like (me gusta: I like)', 'to please'],
    'señora|noun': ['lady', 'Mrs, ma\'am', 'wife'],
    'policía|noun': ['police', 'police officer'],
    'a|prep': ['to', 'at', 'by'],
    'lo|pron': ['it, him', 'you'],
    'mi|det': ['my'],
    'tu|det': ['your'],
    'su|det': ['his, her, its', 'their', 'your'],
    'nuestro|pron': ['our, ours'],
    'historia|noun': ['story', 'history'],
    'intentar|verb': ['to try, to attempt'],
    'acordar|verb': ['to agree', 'to remember (acordarse)'],
    'navidad|noun': ['Christmas'],
    'amigo|intj': ['my friend, buddy'],
    'ello|pron': ['it'],
    'se|pron': ['himself, herself, itself', 'oneself', 'each other'],
    'nos|pron': ['us, to us', 'ourselves', 'each other'],
    'valer|verb': ['to be worth', 'to be useful or valid'],
    'aquello|pron': ['that, that thing'],
    'quién|pron': ['who'],
  },
  pt: {
    'confiar|verb': ['to trust', 'to rely on', 'to confide, to entrust'],
    'fato|noun': ['fact'],
    'esquerda|noun': ['left, left side'],
    'seu|det': ['his, her, their', 'your'],
    'um|num': ['a, an', 'one'],
    'fazer|verb': ['to do', 'to make'],
    'mim|pron': ['me'],
    'ela|pron': ['she', 'it', 'her'],
    'dele|prep': ['his, of him'],
    'dela|prep': ['her, hers, of her'],
    'deles|prep': ['their, theirs'],
    'delas|prep': ['their, theirs (feminine)'],
    'pelo|prep': ['by the, through the', 'for the'],
    'oi|intj': ['hi, hello', 'hey'],
    'homem|noun': ['man', 'human being'],
    'senhor|noun': ['sir, mister', 'gentleman', 'lord'],
    'ligar|verb': ['to call, to phone', 'to turn on', 'to connect'],
    'sem|prep': ['without'],
    'carro|noun': ['car'],
    'tu|pron': ['you (informal)'],
    'às|prep': ['to the, at the'],
    'ao|prep': ['to the, at the'],
    'nas|prep': ['in the, on the'],
    'das|prep': ['of the, from the'],
    'caso|conj': ['if, in case'],
    'grama|noun': ['grass', 'gram'],
    'trazer|verb': ['to bring'],
    'este|det': ['this'],
    'esse|det': ['that, this'],
    'ficar|verb': ['to stay', 'to become, to get', 'to be located'],
    'disso|prep': ['of that, about that'],
    'achar|verb': ['to think, to believe', 'to find'],
    'quanto|prep': ['as (much as)'],
    'pouco|pron': ['little, not much', 'a short while'],
    'índio|noun': ['Indian, indigenous person'],
    'mágico|adj': ['magical'],
    'te|pron': ['you'],
    'passar|verb': ['to pass', 'to spend (time)'],
    'eles|pron': ['they', 'them'],
    'americano|adj': ['American'],
  },
};
