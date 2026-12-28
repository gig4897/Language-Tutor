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
  ],
  bn: [
    { kind: 'drill', text: "____ দিন।", key: "ওটা", seen: "1 of 7 good-rated models matched the key; 3 wrote ওইটা দিন।" },
    { kind: 'drill', text: "সব ____ সে কিছু বলল না।", key: "জেনেও", seen: "2 of 7 good-rated models matched the key; 4 wrote সব জানলেও সে কিছু বলল না।" },
    { kind: 'drill', text: "আমার কাছে বইটা কেনার ____ টাকা নেই।", key: "মতো", seen: "3 of 7 good-rated models matched the key; 2 wrote আমার কাছে বইটা কেনার যথেষ্ট টাকা নেই।" },
    { kind: 'pair', text: "এত গরম তাই ঘুমানো যায় না।", key: "এত গরম যে ঘুমানো যায় না।", seen: "3 of 7 good-rated models matched the key; 2 wrote এত গরম তাই ঘুমানো যায় না।" },
  ],
  pt: [
    { kind: 'drill', text: "____ estava tarde, resolvemos pegar um táxi.", key: "Como", seen: "1 of 20 good-rated models matched the key; 18 wrote Já que estava tarde, resolvemos pegar um táxi." },
    { kind: 'pair', text: "Ele disse eu para esperar.", key: "Ele me disse para esperar.", seen: "4 of 19 good-rated models matched the key; 10 wrote Ele disse para eu esperar." },
    { kind: 'pair', text: "Eu usava morar em Recife.", key: "Eu morava em Recife.", seen: "8 of 20 good-rated models matched the key; 10 wrote Eu costumava morar em Recife." },
  ],
};

/** Is this drill (by its sentence) or error pair (by its wrong sentence) held back for review? */
export function isUnderReview(lang: LangCode, kind: UnderReview['kind'], text: string): boolean {
  return (UNDER_REVIEW[lang] ?? []).some((entry) => entry.kind === kind && entry.text === text.trim());
}
