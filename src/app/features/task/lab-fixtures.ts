/**
 * DEVELOPMENT ONLY — scripted conversations for the task lab (see lab.tsx).
 *
 * The scenarios, grammar notes and checkpoint material are the real packs; only the tutor
 * character's lines and the debrief are canned here, so the renderers can be developed and
 * photographed without a model. Nothing in this file ships in the app.
 */
import { ModelError } from '@/contracts/model';
import type { LangCode, LearnerState, Sentence, TaskDebrief, TaskTurnResult, Tutor } from '@/contracts';

export interface ScriptedTurn {
  text: string;
  en: string;
  /** How many of the scenario's steps are done after this reply. */
  stepsDone: number;
  /** A recast returned with this reply (the learner's previous line was not understood). */
  recast?: string;
}

export interface LabScript {
  taskId: string;
  opening: { text: string; en: string };
  turns: ScriptedTurn[];
  debrief: Omit<TaskDebrief, 'measures'>;
}

export const LAB_SCRIPTS: Partial<Record<LangCode, LabScript>> = {
  fr: {
    taskId: 'task:fr:order-coffee-paris',
    opening: { text: 'Bonjour\u00a0! Vous désirez\u00a0?', en: 'Hello! What would you like?' },
    turns: [
      { text: 'Bonjour\u00a0! Un café, très bien. Et avec ça\u00a0?', en: 'Hello! A coffee, very good. And with that?', stepsDone: 1 },
      { text: 'Désolé, il n’y a plus de croissants. Un pain au chocolat\u00a0?', en: 'Sorry, there are no croissants left. A pain au chocolat?', stepsDone: 1, recast: 'Vous avez des croissants\u00a0?' },
      { text: 'Très bien. Un café et un pain au chocolat.', en: 'Very good. A coffee and a pain au chocolat.', stepsDone: 2 },
      { text: 'Ça fait quatre euros cinquante, s’il vous plaît.', en: 'That is four euros fifty, please.', stepsDone: 2 },
      { text: 'Merci\u00a0! Bonne journée\u00a0!', en: 'Thank you! Have a nice day!', stepsDone: 3 },
    ],
    debrief: {
      goalMet: true,
      level: 1.3,
      confidence: 0.72,
      wentWell: 'You kept going when there were no croissants and ordered something else instead.',
      errors: [
        { said: 'Vous avez croissants\u00a0?', corrected: 'Vous avez des croissants\u00a0?', note: 'The plural article des cannot be dropped.', category: 'grammar', itemId: 'gram:fr:indefinite-articles', skill: 'writing' },
        { said: 'Je voudrais la facture.', corrected: 'Je voudrais l’addition.', note: 'In a café or a restaurant the bill is l’addition. Une facture is an invoice.', category: 'vocabulary', skill: 'writing' },
      ],
    },
  },
  ar: {
    taskId: 'task:ar:order-koshari',
    opening: { text: 'أهلاً! عايز إيه؟', en: 'Hello! What would you like?' },
    turns: [
      { text: 'هنا ولا تيك أواي؟', en: 'Eat in or take away?', stepsDone: 1 },
      { text: 'تمام. حاجة تانية؟', en: 'Fine. Anything else?', stepsDone: 2 },
      { text: 'حاضر.', en: 'Right away.', stepsDone: 3 },
      { text: 'خمسين جنيه.', en: 'Fifty pounds.', stepsDone: 3 },
      { text: 'شكراً!', en: 'Thank you!', stepsDone: 4 },
    ],
    debrief: {
      goalMet: true,
      level: 1.2,
      confidence: 0.6,
      wentWell: 'You ordered the size you wanted straight away, in a full sentence.',
      errors: [{ said: 'عايز مية', corrected: 'وإزازة مية لو سمحت.', note: 'Adding لو سمحت (please) makes a request polite.', category: 'register', skill: 'writing' }],
    },
  },
  zh: {
    taskId: 'task:zh:order-jianbing',
    opening: { text: '你好！要什么？', en: 'Hello! What would you like?' },
    turns: [
      { text: '好的。加鸡蛋吗？', en: 'OK. Add an egg?', stepsDone: 1 },
      { text: '好，不要辣。', en: 'Right, no chilli.', stepsDone: 2 },
      { text: '一共九块钱。', en: 'Nine yuan altogether.', stepsDone: 2 },
      { text: '谢谢！', en: 'Thank you!', stepsDone: 3 },
    ],
    debrief: {
      goalMet: true,
      level: 1.1,
      confidence: 0.6,
      wentWell: 'You refused the chilli clearly with 不要辣.',
      errors: [{ said: '多少钱一共', corrected: '一共多少钱？', note: '一共 (altogether) comes before the amount it sums up.', category: 'word-order', skill: 'writing' }],
    },
  },
};

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new ModelError('aborted', 'Cancelled.'));
    });
  });

export interface ScriptedTutorOptions {
  /** 1-based learner turn that fails once (to show the retry path). */
  failOnTurn?: number;
  /** Milliseconds between streamed words. */
  pace?: number;
  /** Milliseconds the debrief takes. */
  debriefMs?: number;
}

/**
 * A Tutor whose live conversation follows a script. Everything else (realise, annotate, lens,
 * explain) is the real tutor passed in as `base`.
 */
export function scriptedTutor(base: Tutor, script: LabScript, steps: number, options: ScriptedTutorOptions = {}): Tutor {
  const pace = options.pace ?? 90;
  let failed = false;
  return {
    ...base,
    realise: (plan, state, context) => base.realise(plan, state, context),
    annotate: (lang, text, state, en) => base.annotate(lang, text, state, en),
    lens: (input) => base.lens(input),
    explain: (input) => base.explain(input),
    async taskTurn({ history, state, context, onDelta, signal }): Promise<TaskTurnResult> {
      const turn = history.filter((message) => message.role === 'user').length + 1;
      await sleep(pace * 5, signal);
      if (options.failOnTurn === turn && !failed) {
        failed = true;
        throw new ModelError('network', 'Failed to fetch', 'Could not reach the model — check your internet connection and the address.');
      }
      const line = script.turns[Math.min(turn, script.turns.length) - 1];
      if (!line) throw new ModelError('bad-output', 'The script has no more lines.');
      for (const piece of line.text.match(/\S+\s*/g) ?? [line.text]) {
        await sleep(pace, signal);
        onDelta?.(piece);
      }
      const reply: Sentence = await base.annotate(context.lang, line.text, state as LearnerState, line.en);
      const criteriaMet = Array.from({ length: steps }, (_, i) => i < line.stepsDone);
      return { reply, criteriaMet, goalMet: steps > 0 && criteriaMet.every(Boolean), ...(line.recast ? { inflow: { recast: line.recast } } : {}) };
    },
    async debrief({ history }): Promise<TaskDebrief> {
      await sleep(options.debriefMs ?? 900);
      const words = history.filter((message) => message.role === 'user').reduce((n, message) => n + String(message.content).split(/\s+/).filter(Boolean).length, 0);
      return { ...script.debrief, measures: { tokens: words, lexicalDiversity: 2.4, lexicalSophistication: 1, errorsPer100: words ? Math.round((script.debrief.errors.length / words) * 1000) / 10 : 0 } };
    },
  };
}
