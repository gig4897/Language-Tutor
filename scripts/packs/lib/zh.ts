/**
 * The Mandarin pipeline. Chinese words do not inflect and the subtitle counts are already
 * word-segmented, so a word is its own lemma:
 *
 *   CC-CEDICT (Simplified headword, pinyin, glosses, measure words)
 *   + part of speech from Wiktionary where it has one (multi-character words mostly)
 *   + OpenSubtitles word counts  ─►  ranked lexicon  ─►  dictionary shards
 *
 * One entry per word (not per part of speech): CC-CEDICT does not split its glosses by part of
 * speech, so the entry carries the word's primary part of speech — a reviewed table for
 * function words, then Wiktionary's first listed one, then what the gloss looks like.
 */
import { pinyin as pinyinPro } from 'pinyin-pro';
import type { DictEntry, LexEntry, LexExample, Pos } from '../../../src/contracts/content';
import { dictKey } from '../../../src/contracts/dict-key';
import { rankToB } from '../../../src/contracts/difficulty';
import type { BuildOptions, BuildResult } from './build-lang';
import { parseCedictLine, transcriptionToPinyin, type CedictEntry } from './cedict';
import { CEDICT, LANG_CONFIG, type Download } from './config';
import { cachePath } from './download';
import { emojiFor } from './emoji';
import { glossStems, looseStems } from './evidence';
import { loadTatoebaPairs, segmentChinese, selectExamples } from './examples';
import { loadFreqSource } from './freq';
import { cleanGlossText, isExplicitOnly, NSFW, splitPieces } from './gloss';
import { GLOSS_OVERRIDES, LEXICON_BLOCKLIST } from './overrides';
import { readLines } from './io';
import { buildEnglishIndex, compactDictEntry, DICT_MAX_BYTES, dictEntryBytes } from './pack';
import { isCoreName } from './names';
import { mapPos } from './wiktionary';

export const CMN_TRANSCRIPTIONS: Download = {
  file: 'tatoeba/cmn_transcriptions.tsv.bz2',
  url: 'https://downloads.tatoeba.org/exports/per_language/cmn/cmn_transcriptions.tsv.bz2',
};

/** Function words and other closed classes, by hand: Wiktionary files single characters without a part of speech. */
const HAND_POS: Array<[Pos, string]> = [
  ['pron', '我 你 他 她 它 您 咱 谁 这 那 哪 啥 其 之 此 彼 某 各 每 另 该 俺 我们 你们 他们 她们 它们 咱们 自己 大家 什么 这个 那个 这些 那些 这里 那里 这儿 那儿 哪里 哪儿 这样 那样 别人 人家'],
  ['part', '的 了 吗 吧 呢 啊 呀 嘛 啦 哦 哇 着 过 得 地 所 么 们 喽 咯 呗 罢 啰 呐 哩 噢 似的 的话 而已 罢了'],
  ['adv', '不 很 都 也 就 还 才 又 再 更 最 太 挺 只 已 曾 刚 正 将 便 却 倒 竟 仍 别 没 未 极 颇 稍 总 常 永 仅 勿 莫 岂 皆 均 亦 尚 既 渐 顿 越 愈 多么 怎么 怎样 怎么样 为什么 非常 已经 一定 一直 一起 马上 立刻 也许 可能 当然 其实 真的 几乎 大概 到底 究竟 终于 忽然 突然 仍然 依然 永远 从来 曾经 刚才 刚刚 正在 常常 经常 总是 只是 就是 还是 或许 恐怕 难道 居然 竟然 果然 简直 尤其 特别 十分 相当 比较 稍微 完全 根本 绝对 确实 的确 实在 反正 毕竟 幸亏 千万 赶紧 赶快 连忙 互相 亲自 逐渐 渐渐 偶尔 往往 始终 随时 顺便 故意'],
  ['prep', '在 从 对 向 往 跟 给 为 被 把 比 以 于 自 由 按 据 朝 离 沿 替 靠 凭 趁 除 当 关于 对于 由于 根据 按照 通过 经过 随着 除了 为了 自从 至于 沿着 朝着 向着 作为 直到'],
  ['conj', '和 与 或 但 而 且 并 及 若 如 虽 因 则 即 可是 但是 不过 然而 所以 因为 因此 于是 如果 要是 假如 虽然 尽管 即使 不但 不仅 而且 并且 或者 还是 无论 不管 只要 只有 除非 否则 不然 既然 以及 以便 以免 那么 然后 接着 同时 此外 另外 总之 可见 何况 况且 要么 宁可 与其 哪怕 就算 万一'],
  ['num', '一 二 三 四 五 六 七 八 九 十 百 千 万 亿 零 两 俩 半 几 壹 贰 叁 第一 一些 许多 多少 若干 一点 一点儿 一切 一半'],
  ['classifier', '个 条 张 件 位 次 块 种 些 辆 棵 片 支 座 层 颗 首 篇 封 套 句 段 根 份 群 批 匹 朵 粒 滴 堆 串 束 幅 顿 趟 遍 番 岁 本 双 副 架 艘 栋 幢 扇 项 枚 盏 株 届'],
  ['intj', '嗯 喂 嘿 哎 唉 哈 呃 哼 嗨 哟 喔 咦 嘘 呸 啧 嗬 哎呀 哎哟 天哪 天啊 哈哈 呵呵 嘿嘿 哇塞 拜拜 再见 你好 谢谢 对不起 没关系 不客气'],
  ['verb', '是 有 会 能 要 想 该 肯 敢 愿 得 让 叫 请 可以 应该 能够 必须 需要 愿意 可能 应当 不用 不要 不能 不会 没有 觉得 知道 认为 以为 希望 喜欢'],
  ['adj', '好 大 小 多 少 高 长 新 快 慢 冷 热 忙 累 远 近 早 晚 对 错 难 坏 美 胖 瘦 红 白 黑 蓝 绿 黄 甜 苦 辣 酸 咸 香 臭 干 湿 脏 穷 富 强 弱 轻 重 深 浅 宽 窄 厚 薄 粗 细 软 硬 亮 暗 贵 乖 笨 傻 疯 帅 酷 棒 糟 惨 怪 真 假 满 空 饿 渴 饱 困 疼 痛 痒 烫 凉 暖 紧 松 静 吵 乱 平 直 弯 圆 尖 旧 短 低 矮 懒 蠢 丑 嫩 熟 鲜 浓 淡 稀 密 老 久 全 整 同 急 稳 准 巧 妙 棒 差 烂 狠 凶 猛 酷 爽 嗨 萌 土 洋 帅 靓 屌 牛'],
];
const HAND = new Map<string, Pos>();
// Earlier rows win: a word listed twice keeps its first (most typical) class.
for (const [pos, words] of HAND_POS) for (const w of words.split(' ')) if (w && !HAND.has(w)) HAND.set(w, pos);

/** The everyday reading of common characters that have several (numbered pinyin, as in CC-CEDICT). */
const PRIMARY_READING: Record<string, string> = {
  的: 'de5', 了: 'le5', 着: 'zhe5', 得: 'de5', 地: 'de5', 吗: 'ma5', 吧: 'ba5', 呢: 'ne5', 啊: 'a5', 么: 'me5', 们: 'men5',
  呀: 'ya5', 啦: 'la5', 嘛: 'ma5', 过: 'guo4', 和: 'he2', 为: 'wei4', 没: 'mei2', 那: 'na4', 哪: 'na3', 谁: 'shei2',
  还: 'hai2', 都: 'dou1', 行: 'xing2', 长: 'chang2', 要: 'yao4', 看: 'kan4', 给: 'gei3', 会: 'hui4', 只: 'zhi3',
  种: 'zhong3', 中: 'zhong1', 把: 'ba3', 好: 'hao3', 几: 'ji3', 少: 'shao3', 倒: 'dao4', 当: 'dang1', 应: 'ying1',
  更: 'geng4', 重: 'zhong4', 难: 'nan2', 教: 'jiao1', 空: 'kong1', 便: 'bian4', 相: 'xiang1', 发: 'fa1', 分: 'fen1',
  正: 'zheng4', 作: 'zuo4', 间: 'jian1', 处: 'chu4', 数: 'shu4', 干: 'gan4', 觉: 'jue2', 乐: 'le4', 血: 'xue4',
  大: 'da4', 不: 'bu4', 一: 'yi1', 说: 'shuo1', 喂: 'wei4', 啥: 'sha2', 这: 'zhe4', 个: 'ge4', 上: 'shang4',
  哦: 'o4', 嗯: 'en5', 哈: 'ha1', 嘿: 'hei1', 哇: 'wa1', 呗: 'bei5', 咯: 'lo5', 喽: 'lou5', 被: 'bei4', 可: 'ke3',
  别: 'bie2', 兴: 'xing4', 似: 'si4', 系: 'xi4', 与: 'yu3', 待: 'dai4', 结: 'jie2', 量: 'liang4',
  切: 'qie1', 散: 'san4', 转: 'zhuan3', 调: 'diao4', 差: 'cha4', 背: 'bei4', 假: 'jia3', 落: 'luo4', 强: 'qiang2',
  // "is not", not bùshi "fault" — the one common word where the neutral-tone reading is the rare one
  不是: 'bu4 shi4',
};

export interface GlossPosTable {
  get(gloss: string): Pos | undefined;
}

/** Pick the primary part of speech of a Mandarin word. Exported for the tests. */
export function chinesePos(word: string, glosses: readonly string[], wikPos: readonly Pos[] | undefined, glossPos?: GlossPosTable): Pos {
  const hand = HAND.get(word);
  if (hand) return hand;
  const fromWik = wikPos?.find((p) => p !== 'name' && p !== 'phrase') ?? wikPos?.[0];
  if (fromWik) return fromWik;
  const first = glosses[0] ?? '';
  if (/^to [a-z]/i.test(first)) return 'verb';
  if (/^classifier for/i.test(first)) return 'classifier';
  if (/\bparticle\b/i.test(first)) return 'part';
  if (/\binterjection\b/i.test(first)) return 'intj';
  const guessed = glossPos?.get(first.toLowerCase());
  if (guessed) return guessed;
  if (ADVERB_GLOSS.test(first)) return 'adv';
  return word.length >= 4 ? 'phrase' : 'noun';
}

const ADVERB_GLOSS =
  /^(?:not|no longer|only|very|just|already|still|again|also|too|always|never|often|maybe|perhaps|quite|rather|really|truly|certainly|probably|suddenly|immediately|gradually|finally|together|almost|nearly|even|merely|simply|especially|extremely|completely|absolutely|exactly|actually|originally|anyway|otherwise|therefore|however|moreover|meanwhile|afterwards|[a-z]+ly)\b/i;

/** Choose the everyday reading among the CC-CEDICT entries of one headword. */
export function primaryEntry(word: string, entries: readonly CedictEntry[]): CedictEntry | undefined {
  const usable = entries.filter((e) => !e.isPointer && e.glosses.length > 0);
  const common = usable.filter((e) => !e.isName);
  const pool = common.length ? common : usable;
  if (pool.length <= 1) return pool[0];
  const forced = PRIMARY_READING[word];
  if (forced) {
    const hit = pool.find((e) => e.numbered.toLowerCase() === forced);
    if (hit) return hit;
  }
  // 告诉 gàosu "to tell" (not gàosù "to press charges"), 东西 dōngxi "thing": for a word of two or
  // more characters the everyday reading is the one whose last syllable has gone neutral.
  if ([...word].length > 1) {
    const neutral = pool.filter((e) => /5$/.test(e.numbered));
    if (neutral.length === 1) return neutral[0];
  }
  const guess = pinyinPro(word, { type: 'array', toneSandhi: false }).join('').toLowerCase();
  return pool.find((e) => e.pinyin.replace(/['\s]/g, '').toLowerCase() === guess) ?? pool[0];
}

const DICT_BUDGET = DICT_MAX_BYTES - 500_000;

export async function buildChinese(opts: BuildOptions): Promise<BuildResult> {
  const cfg = LANG_CONFIG.zh;
  const log = opts.log ?? (() => {});
  const lexiconSize = opts.lexiconSize ?? 5000;
  const dictHeadwords = opts.dictHeadwords ?? 40000;
  const notes: string[] = [];

  const freq = await loadFreqSource(cfg.freq[0]!, cfg);
  log(`  ${cfg.freq[0]!.label}: ${freq.counts.size} types, ${freq.total} tokens`);

  /* CC-CEDICT */
  const cedict = new Map<string, CedictEntry[]>();
  const tradChars = new Set<string>();
  const simpChars = new Set<string>();
  for await (const line of readLines(cachePath(CEDICT))) {
    const e = parseCedictLine(line);
    if (!e) continue;
    const key = dictKey('zh', e.simp);
    const list = cedict.get(key);
    if (list) list.push(e);
    else cedict.set(key, [e]);
    const t = [...e.trad];
    const s = [...e.simp];
    for (const ch of s) simpChars.add(ch);
    if (t.length === s.length) for (let i = 0; i < t.length; i++) if (t[i] !== s[i]) tradChars.add(t[i]!);
  }
  const tradOnly = new Set([...tradChars].filter((c) => !simpChars.has(c)));
  log(`  CC-CEDICT: ${cedict.size} simplified headwords`);

  /* Wiktionary: part of speech per simplified word, and which part of speech an English gloss usually has */
  const wikPos = new Map<string, Pos[]>();
  const glossStats = new Map<string, Map<Pos, number>>();
  for await (const line of readLines(cachePath(cfg.kaikki[0]!.download))) {
    if (!line) continue;
    const e = JSON.parse(line) as {
      word?: string; pos?: string; senses?: Array<{ glosses?: string[]; tags?: string[] }>; forms?: Array<{ form?: string; tags?: string[] }>;
      sounds?: Array<{ tags?: string[] }>;
    };
    const pos = mapPos(e.pos ?? '');
    if (!e.word || !pos) continue;
    if (!e.sounds?.some((s) => s.tags?.includes('Mandarin'))) continue;
    const simps = (e.forms ?? []).filter((f) => f.form && f.tags?.includes('Simplified-Chinese') && !f.tags.includes('alternative')).map((f) => f.form!);
    for (const w of simps.length ? simps : [e.word]) {
      const key = dictKey('zh', w);
      const list = wikPos.get(key) ?? [];
      if (!list.includes(pos)) list.push(pos);
      wikPos.set(key, list);
    }
    if (pos === 'noun' || pos === 'verb' || pos === 'adj' || pos === 'adv') {
      const raw = e.senses?.[0]?.glosses?.[0];
      const piece = raw ? splitPieces(cleanGlossText(raw))[0]?.toLowerCase() : undefined;
      if (piece && piece.split(' ').length <= 3) {
        const m = glossStats.get(piece) ?? new Map<Pos, number>();
        m.set(pos, (m.get(pos) ?? 0) + 1);
        glossStats.set(piece, m);
      }
    }
  }
  const glossPos: GlossPosTable = {
    get(gloss) {
      const m = glossStats.get(gloss);
      if (!m) return undefined;
      let total = 0;
      let best: Pos | undefined;
      let bestN = 0;
      for (const [pos, n] of m) {
        total += n;
        if (n > bestN) {
          bestN = n;
          best = pos;
        }
      }
      return total >= 2 && bestN / total >= 0.5 ? best : undefined;
    },
  };

  /* rank words */
  const blocked = new Set(LEXICON_BLOCKLIST.zh ?? []);
  const reviewed = new Map(Object.entries(GLOSS_OVERRIDES.zh ?? {}));
  interface Word {
    word: string;
    primary: CedictEntry;
    entries: CedictEntry[];
    pos: Pos;
    glosses: string[];
    count: number;
    explicit: boolean;
  }
  const words: Word[] = [];
  let covered = 0;
  for (const [word, count] of freq.counts) {
    const all = cedict.get(word);
    if (!all) continue;
    const primary = primaryEntry(word, all);
    if (!primary) continue;
    covered += count;
    let glosses = [...primary.glosses];
    for (const other of all) {
      if (glosses.length >= 2) break;
      if (other !== primary && !other.isName && !other.isPointer) for (const g of other.glosses) if (!glosses.includes(g)) glosses.push(g);
    }
    const pos: Pos = primary.isName ? 'name' : chinesePos(word, glosses, wikPos.get(word), glossPos);
    glosses = reviewed.get(`${word}|${pos}`) ?? glosses;
    // Slang senses a word list should not lead with stay in the dictionary only.
    if (!NSFW.test(glosses[0] ?? '')) glosses = glosses.filter((g) => !NSFW.test(g));
    // Vulgar or explicit words stay in the dictionary but are not taught.
    const explicit = all.every((e) => e.vulgar || e.isPointer) || isExplicitOnly(glosses);
    words.push({ word, primary, entries: all, pos, glosses: glosses.slice(0, 4), count, explicit });
  }
  words.sort((a, b) => b.count - a.count);
  notes.push(`${cfg.freq[0]!.label}: ${((100 * covered) / freq.total).toFixed(1)}% of tokens are CC-CEDICT headwords.`);

  const minCount = (cfg.minPerMillion * freq.total) / 1e6;
  // Personal and most place names are left out; countries, languages and big cities stay (日本, 北京).
  const lex = words
    .filter((w) => !w.explicit && !blocked.has(`${w.word}|${w.pos}`) && (w.pos !== 'name' || isCoreName(w.glosses[0])) && w.count >= minCount && !/[A-Za-z\d]/.test(w.word))
    .slice(0, lexiconSize);
  const lexRank = new Map<string, number>();
  for (const [r, w] of lex.entries()) lexRank.set(w.word, r + 1);
  const overall = new Map<string, number>();
  for (const [r, w] of words.entries()) overall.set(w.word, r + 1);

  /* examples: Simplified sentences only, pinyin from Tatoeba's own transcriptions */
  const pairs = await loadTatoebaPairs(cfg.tatoeba);
  const wordIndex = new Map<string, number>();
  for (const [i, w] of words.entries()) wordIndex.set(w.word, i);
  const known = (k: string) => cedict.has(k);
  const glossCache = new Map<number, Set<string>>();
  let lastEn = '';
  let lastStems = new Set<string>();
  const chosen = selectExamples(pairs, {
    lang: 'zh',
    known,
    lemmaOf: (k) => wordIndex.get(k),
    rankOf: (i) => lexRank.get(words[i]!.word),
    // Every word is its own lemma, but 别 is "don't" and "to part": prefer sentences whose translation shows the gloss.
    attach: (key, en) => {
      const i = wordIndex.get(key);
      if (i === undefined) return [];
      if (en !== lastEn) {
        lastEn = en;
        lastStems = looseStems(en);
      }
      let g = glossCache.get(i);
      if (!g) glossCache.set(i, (g = glossStems(words[i]!.glosses.slice(0, 3))));
      return [{ lemma: i, via: [...g].some((stem) => lastStems.has(stem)) ? 'unambiguous' : 'unsupported' }];
    },
    reject: (text) => [...text].some((ch) => tradOnly.has(ch)),
  });
  const wantedIds = new Set<number>();
  for (const list of chosen.values()) for (const c of list) wantedIds.add(c.id);
  const transcription = new Map<number, string>();
  for await (const line of readLines(cachePath(CMN_TRANSCRIPTIONS))) {
    const cols = line.split('\t');
    const id = Number(cols[0]);
    if (cols[2] !== 'Latn' || !wantedIds.has(id) || !cols[4]) continue;
    // Prefer a transcription a person reviewed (it has a username) over the automatic one.
    if (!transcription.has(id) || cols[3]) transcription.set(id, cols[4]);
  }
  const sentencePinyin = (id: number, text: string): string => {
    const t = transcription.get(id);
    if (t) return transcriptionToPinyin(t);
    // Fallback: dictionary pinyin per segmented word, pinyin-pro for anything else.
    const parts = segmentChinese(text, known).map((w) => {
      const entry = cedict.get(w) && primaryEntry(w, cedict.get(w)!);
      return entry ? entry.pinyin : pinyinPro(w, { type: 'array' }).join('');
    });
    const s = parts.join(' ');
    return s ? s[0]!.toUpperCase() + s.slice(1) : s;
  };
  log(`  Tatoeba: ${pairs.length} sentence pairs, ${transcription.size} transcriptions used`);

  /* lexicon */
  const entries: LexEntry[] = lex.map((w, r) => {
    const rank = r + 1;
    const examples: LexExample[] = (chosen.get(wordIndex.get(w.word)!) ?? []).map((c) => ({
      text: c.text,
      rom: sentencePinyin(c.id, c.text),
      en: c.en,
      source: 'tatoeba' as const,
    }));
    const trad = w.primary.trad !== w.primary.simp ? [w.primary.trad] : undefined;
    return {
      id: `lex:zh:${w.word}|${w.pos}`,
      lemma: w.word,
      pos: w.pos,
      rank,
      b: rankToB(rank),
      glosses: w.glosses,
      rom: w.primary.pinyin,
      classifier: w.pos === 'noun' ? w.primary.classifiers[0] : undefined,
      forms: trad,
      examples: examples.length ? examples : undefined,
      emoji: emojiFor(opts.emoji, w.pos, w.glosses[0]),
    };
  });

  /* dictionary: one entry per reading; Traditional spellings point at the Simplified headword */
  const dict = new Map<string, DictEntry[]>();
  let dictBytes = 0;
  const put = (key: string, list: DictEntry[]): boolean => {
    if (dict.has(key) || list.length === 0) return false;
    const size = dictEntryBytes(key, list);
    if (dictBytes + size > DICT_BUDGET) return false;
    dict.set(key, list);
    dictBytes += size;
    return true;
  };
  const readings = (w: Word): DictEntry[] => {
    const ordered = [w.primary, ...w.entries.filter((e) => e !== w.primary && !e.isPointer && e.glosses.length > 0)];
    return ordered.slice(0, 4).map((e, i) =>
      compactDictEntry({
        headword: w.word,
        pos: e.isName ? 'name' : i === 0 ? w.pos : chinesePos(w.word, e.glosses, undefined, glossPos),
        glosses: e.glosses.slice(0, 6),
        rom: e.pinyin,
        rank: i === 0 ? (lexRank.get(w.word) ?? overall.get(w.word)) : undefined,
      }),
    );
  };
  for (const w of words) {
    if (dict.size >= dictHeadwords) break;
    put(w.word, readings(w));
  }
  let tradAdded = 0;
  for (const w of words.slice(0, 20000)) {
    const trad = dictKey('zh', w.primary.trad);
    if (trad === w.word || !dict.has(w.word)) continue;
    const ok = put(trad, [
      compactDictEntry({ headword: trad, pos: w.pos, glosses: w.glosses.slice(0, 2), rom: w.primary.pinyin, formOf: w.word, tags: ['traditional'] }),
    ]);
    if (ok) tradAdded++;
  }
  notes.push(`${tradAdded} Traditional spellings point at their Simplified headword.`);

  /* English → target reverse index, most frequent word first; one entry per word (its everyday reading) */
  const english = buildEnglishIndex(
    (function* () {
      for (const w of words) {
        if (w.explicit) continue;
        yield compactDictEntry({ headword: w.word, pos: w.pos, glosses: w.glosses, rom: w.primary.pinyin, rank: lexRank.get(w.word) ?? overall.get(w.word) });
      }
    })(),
  );
  const none = entries.slice(0, 300).filter((e) => !e.examples?.length).length;
  notes.push(`examples, top 300: every word is its own lemma, so each example contains the word itself; ${none} entries have none.`);
  const lexIds = new Set(lex.map((w) => `${w.word}|${w.pos}`));
  for (const id of reviewed.keys()) if (!lexIds.has(id)) notes.push(`gloss override ${id}: lemma is not in the lexicon`);

  return { entries, dict, english, notes };
}
