/**
 * Does a line the character is about to say contradict the scenario's fixed facts (tutorFacts)?
 *
 * Small models drift on numbers: the pack says 45 pesos, the reply says 50. Only prices and clock
 * times are checked, only when the facts state one, and leniently: anything already said in the
 * conversation, honest arithmetic (two coffees, change from a note) and, when the facts allow
 * bargaining, any price in between are all fine. A false alarm costs a model call; everything
 * this cannot read (numbers written as words) passes.
 */
import type { TaskScenario } from '@/contracts';
import { asciiDigits } from './util';

const NUMBER = String.raw`\d{1,3}(?:[ \u00A0\u202F.,]\d{3})+(?!\d)(?:[.,]\d{1,2}(?!\d))?|\d+(?:[.,]\d{1,2}(?!\d))?`;
const THOUSANDS = /^\s*(?:mil(?![\p{L}])|mille(?![\p{L}])|千|हज़ार|हजार|হাজার|ألف|آلاف)/iu;
const TEN_THOUSANDS = /^\s*万/u;
const CURRENCY_AFTER =
  /^\s*(?:MX\$|NT\$|R\$|[$€£₹৳¥]|(?:pesos?|euros?|cents?|francs?|dirhams?|d[oó]lar(?:es)?|dollars?|sol(?:es)?|rea(?:l|is)|pounds?|taka|rupees?|roupies|yuan|riyals?|dinars?|bolivianos?|quetzales|kwanzas?|meticais)(?![\p{L}])|元|块|塊|रुपय|रुपए|रुपै|টাকা|রুপি|جنيه|جنية|ريال|درهم|دولار|دينار|ليرة)/iu;
const CURRENCY_BEFORE = /(?:[$€£₹৳¥])\s*$/u;
const COST_BEFORE = /(?<![\p{L}])(?:cuestan?|valen?|coûte(?:nt)?|custam?)\s*$/iu;
const BARGAIN =
  /\b(?:below|first price|first ask|first asks|offers?|bargain|haggl|negotiat|discount|rounds?|take off|if asked|hesitat|lower)/i;

function digits(text: string): string {
  return asciiDigits(text)
    .replace(/\u066B/g, '.')
    .replace(/\u066C/g, ',');
}

function toNumber(raw: string): number {
  const s = raw.replace(/[ \u00A0\u202F]/g, '');
  const m = /^(\d{1,3}(?:[.,]\d{3})+)(?:[.,](\d{1,2}))?$/.exec(s);
  if (m) return Number(`${(m[1] as string).replace(/[.,]/g, '')}.${m[2] ?? 0}`);
  return Number(s.replace(',', '.'));
}

interface Amount {
  value: number;
  money: boolean;
}

function amounts(text: string): Amount[] {
  const s = digits(text);
  return [...s.matchAll(new RegExp(NUMBER, 'gu'))].map((m) => {
    const start = m.index;
    let after = s.slice(start + m[0].length, start + m[0].length + 24);
    let value = toNumber(m[0]);
    const scale = TEN_THOUSANDS.test(after) ? 10000 : THOUSANDS.test(after) ? 1000 : 1;
    if (scale > 1) {
      value *= scale;
      after = after
        .replace(scale === 1000 ? THOUSANDS : TEN_THOUSANDS, '')
        .replace(/^\s*de\s/i, ' ');
    }
    const before = s.slice(Math.max(0, start - 14), start);
    const money =
      CURRENCY_AFTER.test(after) || CURRENCY_BEFORE.test(before) || COST_BEFORE.test(before);
    return { value, money };
  });
}

/* ───────────── clock times, in minutes ───────────── */

/** "14:21", "14 h 21", "14h21": unmistakably a time. */
const FULL_TIME = /(?<![\d:])(\d{1,2})(?::|\s?h\s?)(\d{2})(?!\d)/giu;
/** An hour alone counts only after "at" or before an o'clock word: "2 h" by itself is a duration. */
const HOUR =
  /(?<![\p{L}])(?:a las?|às|à|at|الساعة|الساعه)\s(\d{1,2})(?![\d:]|[.,]\d|\s?h\s?\d|\s*(?:[$€£₹]|euros?|pesos?|reais|francs?))|(?<![\d:])(\d{1,2})\s?(?:बजे|টায়|টায়|点|點|[ap]\.?m\b)/giu;

interface Clock {
  minutes: number;
  exact: boolean;
}

function clocks(text: string): { found: Clock[]; rest: string } {
  const found: Clock[] = [];
  let rest = digits(text).replace(FULL_TIME, (all, h: string, m: string) => {
    if (Number(h) > 24 || Number(m) > 59) return all;
    found.push({ minutes: Number(h) * 60 + Number(m), exact: true });
    return ' ';
  });
  rest = rest.replace(HOUR, (all, a?: string, b?: string) => {
    const hour = Number(a ?? b);
    if (hour > 24) return all;
    found.push({ minutes: hour * 60, exact: false });
    return ' ';
  });
  return { found, rest };
}

/** Same time on a 12-hour face; an hour alone also covers "half past" and "quarter to". */
function sameClock(said: Clock, known: Clock): boolean {
  const gap = Math.abs((said.minutes % 720) - (known.minutes % 720));
  const apart = Math.min(gap, 720 - gap);
  return said.exact && known.exact ? apart === 0 : apart < 60;
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.005;

/**
 * A check for one scenario at one point in its conversation: true when a line is compatible with
 * the facts. Undefined when the facts state no price and no time, so there is nothing to check.
 */
export function factCheckFor(
  scenario: Pick<
    TaskScenario,
    'tutorFacts' | 'goal' | 'setting' | 'successCriteria' | 'cultureNote'
  >,
  transcript: ReadonlyArray<{ text: string }>,
): ((line: string) => boolean) | undefined {
  const facts = scenario.tutorFacts.map((text) => {
    const { found, rest } = clocks(text);
    return { times: found, amounts: amounts(rest) };
  });
  const moneyFacts = facts.filter((f) => f.amounts.some((a) => a.money));
  const factTimes = facts.flatMap((f) => f.times);
  if (!moneyFacts.length && !factTimes.length) return undefined;

  const context = [
    ...scenario.tutorFacts,
    scenario.goal,
    scenario.setting.scene,
    scenario.cultureNote ?? '',
    ...scenario.successCriteria,
    ...transcript.map((t) => t.text),
  ].map((text) => clocks(text));
  const mentioned = context.flatMap((c) => amounts(c.rest).map((a) => a.value));
  const mentionedTimes = context.flatMap((c) => c.found);
  const prices = [...new Set(moneyFacts.flatMap((f) => f.amounts.map((a) => a.value)))].filter(
    (n) => n > 0,
  );
  const bargaining = scenario.tutorFacts.some((f) => BARGAIN.test(f));

  const totals = new Set<number>();
  for (const a of prices) {
    for (let k = 1; k <= 10; k++) totals.add(a * k);
    for (const b of prices)
      for (let k = 1; k <= 3; k++) for (let m = 1; m <= 3; m++) totals.add(a * k + b * m);
  }
  const priceOk = (n: number) =>
    mentioned.some((m) => near(m, n)) ||
    [...totals].some((t) => near(t, n) || mentioned.some((m) => near(m - t, n))) ||
    (bargaining && n >= Math.min(...prices) && n <= Math.max(...prices));
  const timeOk = (t: Clock) =>
    mentionedTimes.some((m) => sameClock(t, m)) ||
    // "Breakfast is from 7:00 to 9:30": any time in between is compatible.
    facts.some((f) => {
      if (f.times.length < 2) return false;
      const all = f.times.map((x) => x.minutes);
      return [t.minutes, t.minutes + 720].some(
        (x) => x >= Math.min(...all) && x <= Math.max(...all),
      );
    });

  return (line) => {
    const { found, rest } = clocks(line);
    if (factTimes.length && found.some((t) => !timeOk(t))) return false;
    return !moneyFacts.length || amounts(rest).every((a) => !a.money || priceOk(a.value));
  };
}
