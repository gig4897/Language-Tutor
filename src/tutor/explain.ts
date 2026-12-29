/**
 * "Why is it said this way?" (rule 11). Candidate grammar points are retrieved locally by
 * their cues; the answer is grounded in them or it is not given at all:
 *   • a point matches and a model is connected → the model applies the vetted note to the sentence;
 *   • a point matches, no model (or the call fails) → the point's own summary;
 *   • nothing matches → an honest "no vetted note", plus word-by-word glosses from the lexicon.
 */
import type { LangCode, LearnerContext } from '@/contracts';
import { ask, attempt, capFor } from './ctx';
import type { Ctx } from './ctx';
import { matchGrammar } from './grammar';
import { explainPrompt } from './prompts/explain';
import { cleanLine, firstSentences } from './util';

export interface ExplainInput {
  lang: LangCode;
  sentence: string;
  question?: string;
  context: LearnerContext;
}
export interface Explanation {
  answer: string;
  grammarIds: string[];
  grounded: boolean;
}

export const MAX_EXPLAIN_NOTES = 3;
const NO_NOTE = "I don't have a vetted note on this, so I won't guess at a rule.";

export async function explain(ctx: Ctx, input: ExplainInput): Promise<Explanation> {
  const { lang, sentence, context } = input;
  const grammar = await ctx.packs.grammar(lang);
  const matches = matchGrammar(lang, grammar, sentence, { question: input.question }).slice(
    0,
    MAX_EXPLAIN_NOTES,
  );
  const top = matches[0]?.point;
  if (!top)
    return {
      answer: `${NO_NOTE}${await wordByWord(ctx, lang, sentence)}`,
      grammarIds: [],
      grounded: false,
    };

  const model = ctx.model;
  if (model) {
    const points = matches.map((m) => m.point);
    const out = await attempt(() =>
      ask(model, {
        id: explainPrompt.id,
        // English up to B1; the target language from B2.
        messages: explainPrompt.build({
          lang,
          cefr: context.cefrLabel,
          sentence,
          question: input.question,
          points,
          answerIn: context.level < 4 ? 'en' : 'target',
        }),
        schema: explainPrompt.schema,
        temperature: 0.2,
        maxTokens: capFor(lang, 400),
      }),
    );
    if (out) {
      const used = points[Math.round(out.note) - 1];
      const answer = cleanLine(out.answer ?? '');
      if (used && answer && answer.length <= 900)
        return { answer: firstSentences(answer, 4), grammarIds: [used.id], grounded: true };
      if (Math.round(out.note) === 0) {
        // The model judged that none of the notes answers the question: say so rather than stretch one.
        return {
          answer: `${NO_NOTE} The closest note I have is “${top.title}”.`,
          grammarIds: [],
          grounded: false,
        };
      }
    }
  }

  const example = top.examples[0];
  return {
    answer: `${top.title}: ${top.summary}${example ? ` For example: ${example.text} — ${example.en}` : ''}`,
    grammarIds: [top.id],
    grounded: true,
  };
}

/** Glosses from the lexicon — vetted, so safe to give even when no grammar note applies. */
async function wordByWord(ctx: Ctx, lang: LangCode, sentence: string): Promise<string> {
  const lex = await ctx.packs.lexicon(lang);
  const parts: string[] = [];
  const seen = new Set<string>();
  for (const token of await ctx.tools.tokenize(lang, sentence)) {
    const entry = token.isWord ? lex.byId.get(token.itemIds[0] ?? '') : undefined;
    if (!entry || seen.has(entry.id)) continue;
    seen.add(entry.id);
    parts.push(`${token.surface} = ${entry.glosses[0]}`);
    if (parts.length >= 8) break;
  }
  return parts.length ? ` Word by word: ${parts.join('; ')}.` : '';
}
