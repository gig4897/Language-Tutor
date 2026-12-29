/**
 * Items of the answer key that are held back from the exam until a person has looked at them.
 *
 * On the first ladder each of these was missed by most of the models rated good — the sign of
 * an ambiguous key rather than of a weak model: a drill with a second right answer ("Já que
 * estava tarde…" for "Como estava tarde…"), a "wrong" sentence that is fine out of context
 * ("我能说中文。"), a fix with another good correction. They are not sat and not scored. The list
 * is published for the content reviewers in docs/models/analysis.md; when the pack changes an
 * item (its text no longer matches) the entry simply stops applying, and an item the reviewers
 * confirm can be taken off this list.
 *
 * On 29 December the authors and checkers of the conversation test's learner scripts — going
 * through the packs' error pairs one by one — judged 28 more pairs unfair, in Mandarin, Arabic,
 * Bengali, Portuguese and Spanish: the "wrong" sentence is acceptable as it stands, or has two
 * fair corrections. They are held back in the same way (`seen` says who flagged them and why),
 * and kept out of the mistakes a learner script may plant.
 */
import type { LangCode } from '@/contracts/languages';

export interface UnderReview {
  kind: 'drill' | 'pair';
  /** The drill sentence with its gap, or the pair's wrong sentence — exactly as in the pack. */
  text: string;
  /** The key's answer (drill) or correction (pair). */
  key: string;
  /** What was seen: how many of the models rated good got it, and what the others wrote. */
  seen: string;
}

export const UNDER_REVIEW: Partial<Record<LangCode, UnderReview[]>> = {
  zh: [
    { kind: 'pair', text: "与其出去找，不如在家等。", key: "与其在家等，不如出去找。", seen: "0 of 12 good-rated models matched the key; 12 wrote 与其出去找，不如在家等。" },
    { kind: 'pair', text: "我能说中文。", key: "我会说中文。", seen: "1 of 12 good-rated models matched the key; 11 wrote 我能说中文。" },
    { kind: 'pair', text: "除了他，我们还去了。", key: "除了他，我们都去了。", seen: "1 of 12 good-rated models matched the key; 6 wrote 除了他，我们还去了。" },
    { kind: 'pair', text: "他让我不去。", key: "他不让我去。", seen: "1 of 12 good-rated models matched the key; 9 wrote 他让我不去。" },
    { kind: 'pair', text: "我不听懂。", key: "我没听懂。", seen: "2 of 12 good-rated models matched the key; 8 wrote 我听不懂。" },
    { kind: 'pair', text: "我把书放。", key: "我把书放在桌子上。", seen: "2 of 12 good-rated models matched the key; 3 wrote 我把书放下。" },
    { kind: 'pair', text: "她有点儿漂亮。", key: "她很漂亮。", seen: "3 of 11 good-rated models matched the key; 8 wrote 她有点儿漂亮。" },
    { kind: 'pair', text: "今天冷。", key: "今天很冷。", seen: "Flagged by the Mandarin script author: acceptable as said." },
    { kind: 'pair', text: "太贵。", key: "太贵了。", seen: "Flagged by the Mandarin script author: acceptable as said." },
    { kind: 'pair', text: "对我看来，这个办法很好。", key: "在我看来，这个办法很好。", seen: "Flagged by the Mandarin script author: two fair corrections." },
    { kind: 'pair', text: "我学了中文两年。", key: "我学了两年中文。", seen: "Flagged by the Mandarin script author: two fair corrections." },
    { kind: 'pair', text: "他回去家了。", key: "他回家去了。", seen: "Flagged by the Mandarin script author: two fair corrections." },
    { kind: 'pair', text: "请进去。", key: "请进来。", seen: "Flagged by the Mandarin script checker: acceptable as said." },
    { kind: 'pair', text: "我不比他高。", key: "我没有他高。", seen: "Flagged by the Mandarin script checker: acceptable as said." },
    { kind: 'pair', text: "他说我很忙。", key: "他说他很忙。", seen: "Flagged by the Mandarin script checker: acceptable as said." },
    { kind: 'pair', text: "我不喝酒。", key: "我不喝酒了。", seen: "Flagged by the Mandarin script checker: acceptable as said." },
  ],
  hi: [
    { kind: 'pair', text: "मैंने पूछा कि स्टेशन कहाँ था।", key: "मैंने पूछा कि स्टेशन कहाँ है।", seen: "3 of 12 good-rated models matched the key; 9 wrote मैंने पूछा कि स्टेशन कहाँ था।" },
    { kind: 'pair', text: "अगर मेरे पास समय होगा, तो मैं आता।", key: "अगर मेरे पास समय होता, तो मैं आता।", seen: "4 of 12 good-rated models matched the key; 8 wrote अगर मेरे पास समय होगा, तो मैं आऊँगा।" },
    { kind: 'pair', text: "अगर बारिश होगी, हम घर पर रहेंगे।", key: "अगर बारिश होगी, तो हम घर पर रहेंगे।", seen: "4 of 12 good-rated models matched the key; 7 wrote अगर बारिश होगी, हम घर पर रहेंगे।" },
  ],
  ar: [
    { kind: 'pair', text: "دَخَلَ عِنْدَمَا يَبْتَسِمُ", key: "دَخَلَ وَهُوَ يَبْتَسِمُ", seen: "1 of 10 good-rated models matched the key; 7 wrote دَخَلَ عِنْدَمَا ابْتَسَمَ" },
    { kind: 'pair', text: "كُتِبَ الكِتَابُ مِنَ المُؤَلِّفِ", key: "كَتَبَ المُؤَلِّفُ الكِتَابَ", seen: "2 of 10 good-rated models matched the key; 3 wrote كُتِبَ الكِتَابُ مِنْ قِبَلِ المُؤَلِّفِ" },
    { kind: 'pair', text: "مَتَى وَصَلْتُ اتَّصَلْتُ بِهَا", key: "عِنْدَمَا وَصَلْتُ اتَّصَلْتُ بِهَا", seen: "2 of 9 good-rated models matched the key; 5 wrote مَتَى وَصَلْتُ اتَّصَلْتُ بِهَا" },
    { kind: 'drill', text: "____ أَتَّصِلُ بِكَ غَدًا.", key: "سَوْفَ", seen: "3 of 10 good-rated models matched the key; 6 wrote سَأَتَّصِلُ بِكَ غَدًا." },
    { kind: 'pair', text: "فَقَطْ أَشْرَبُ الشَّايَ", key: "أَشْرَبُ الشَّايَ فَقَطْ", seen: "4 of 10 good-rated models matched the key; 6 wrote فَقَطْ أَشْرَبُ الشَّايَ" },
    { kind: 'pair', text: "فين إنت ساكن؟", key: "إنت ساكن فين؟", seen: "4 of 10 good-rated models matched the key; 6 wrote فين إنت ساكن؟" },
    { kind: 'pair', text: "أُحِبُّ أَقْرَأُ", key: "أُحِبُّ القِرَاءَةَ", seen: "Flagged by the Arabic script checker: two fair corrections." },
    { kind: 'pair', text: "لَوْ عِنْدِي وَقْتٌ سَأُسَافِرُ", key: "لَوْ كَانَ عِنْدِي وَقْتٌ لَسَافَرْتُ", seen: "Flagged by the Arabic script checker: two fair corrections." },
    { kind: 'pair', text: "بِالرَّغْمِ مِنْ هُوَ مَرِيضٌ", key: "مَعَ أَنَّهُ مَرِيضٌ", seen: "Flagged by the Arabic script checker: two fair corrections." },
    { kind: 'pair', text: "أنا في القاهرة لسنتين", key: "بقالي سنتين في القاهرة", seen: "Flagged by the Arabic script checker: two fair corrections." },
  ],
  bn: [
    { kind: 'drill', text: "____ দিন।", key: "ওটা", seen: "1 of 7 good-rated models matched the key; 3 wrote ওইটা দিন।" },
    { kind: 'drill', text: "সব ____ সে কিছু বলল না।", key: "জেনেও", seen: "2 of 7 good-rated models matched the key; 4 wrote সব জানলেও সে কিছু বলল না।" },
    { kind: 'drill', text: "আমার কাছে বইটা কেনার ____ টাকা নেই।", key: "মতো", seen: "3 of 7 good-rated models matched the key; 2 wrote আমার কাছে বইটা কেনার যথেষ্ট টাকা নেই।" },
    { kind: 'pair', text: "এত গরম তাই ঘুমানো যায় না।", key: "এত গরম যে ঘুমানো যায় না।", seen: "3 of 7 good-rated models matched the key; 2 wrote এত গরম তাই ঘুমানো যায় না।" },
    { kind: 'pair', text: "কাল আমি ব্যস্ত।", key: "কাল আমি ব্যস্ত ছিলাম।", seen: "Flagged by the Bengali script author: correct as it stands when কাল means \"tomorrow\"." },
    { kind: 'pair', text: "চা গরম আছে।", key: "চা গরম।", seen: "Flagged by the Bengali script author: judged unfair as an error." },
    { kind: 'pair', text: "আমি যেতে হবে।", key: "আমাকে যেতে হবে।", seen: "Flagged by the Bengali script author: আমার যেতে হবে is also right." },
    { kind: 'pair', text: "আমি বাংলা শিখতে জন্য এসেছি।", key: "আমি বাংলা শেখার জন্য এসেছি।", seen: "Flagged by the Bengali script author: two fair corrections." },
    { kind: 'pair', text: "আমি সাঁতার করি।", key: "আমি সাঁতার কাটি।", seen: "Flagged by the Bengali script checker: two fair corrections besides the key (সাঁতরাই / সাঁতার দিই)." },
  ],
  pt: [
    { kind: 'drill', text: "____ estava tarde, resolvemos pegar um táxi.", key: "Como", seen: "1 of 20 good-rated models matched the key; 18 wrote Já que estava tarde, resolvemos pegar um táxi." },
    { kind: 'pair', text: "Ele disse eu para esperar.", key: "Ele me disse para esperar.", seen: "4 of 19 good-rated models matched the key; 10 wrote Ele disse para eu esperar." },
    { kind: 'pair', text: "Eu usava morar em Recife.", key: "Eu morava em Recife.", seen: "8 of 20 good-rated models matched the key; 10 wrote Eu costumava morar em Recife." },
    { kind: 'pair', text: "Eu tenho morado aqui por dois anos.", key: "Eu moro aqui há dois anos.", seen: "Flagged by the Portuguese script checker: two fair corrections (há dois anos / faz dois anos)." },
    { kind: 'pair', text: "Eu moro aqui desde dois anos.", key: "Eu moro aqui há dois anos.", seen: "Flagged by the Portuguese script checker: two fair corrections (há dois anos / faz dois anos)." },
    { kind: 'pair', text: "Eu estou morando aqui para dois anos.", key: "Eu estou morando aqui há dois anos.", seen: "Flagged by the Portuguese script checker: two fair corrections (há dois anos / faz dois anos)." },
    { kind: 'pair', text: "Mesmo que chove, a gente vai.", key: "Mesmo que chova, a gente vai.", seen: "Flagged by the Portuguese script author: a second fair correction." },
    { kind: 'pair', text: "É por isso eu vim.", key: "É por isso que eu vim.", seen: "Flagged by the Portuguese script author: a second fair correction." },
    { kind: 'pair', text: "Porque estava chovendo, ficamos em casa.", key: "Como estava chovendo, ficamos em casa.", seen: "Flagged by the Portuguese script author: not wrong as said." },
  ],
  es: [
    { kind: 'pair', text: "Me gusta muy mucho.", key: "Me gusta muchísimo.", seen: "Flagged by the Spanish script checker: two fair corrections." },
    { kind: 'pair', text: "Yo usaba jugar fútbol.", key: "Yo jugaba fútbol.", seen: "Flagged by the Spanish script checker: two fair corrections." },
    { kind: 'pair', text: "Hay que tú llames antes de ir.", key: "Tienes que llamar antes de ir.", seen: "Flagged by the Spanish script checker: two fair corrections." },
    { kind: 'pair', text: "Te llamo cuando he terminado.", key: "Te llamo cuando haya terminado.", seen: "Flagged by the Spanish script checker: two fair corrections." },
  ],
};

/** Is this drill (by its sentence) or error pair (by its wrong sentence) held back for review? */
export function isUnderReview(lang: LangCode, kind: UnderReview['kind'], text: string): boolean {
  return (UNDER_REVIEW[lang] ?? []).some((entry) => entry.kind === kind && entry.text === text.trim());
}
