/**
 * Tools for the authors of the conversation test's learner scripts (scripts/qualify/conversations).
 *
 *   pnpm exec tsx scripts/qualify/conversations/tool.ts check [fr es …]
 *       validate the files (all that exist, or the languages named); exit code 1 if one cannot be used
 *   pnpm exec tsx scripts/qualify/conversations/tool.ts tasks <lang>
 *       list the pack's tasks by level and kind, with their variations
 *   pnpm exec tsx scripts/qualify/conversations/tool.ts describe <lang> <task-slug> [variation]
 *       show a task exactly as it will be played: numbered goal steps, facts, phrases
 *   pnpm exec tsx scripts/qualify/conversations/tool.ts errors <lang> [A1|A2|B1|B2]
 *       list the grammar pack's vetted mistakes (wrong → right), to plant in a learner turn
 *   pnpm exec tsx scripts/qualify/conversations/tool.ts show <lang>
 *       print a file as conversations, for proof-reading
 *
 * Reads the live content files; touches nothing.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GrammarPoint, TaskScenario } from '../../../src/contracts/content';
import { LANG_CODES, isLangCode } from '../../../src/contracts/languages';
import type { LangCode } from '../../../src/contracts/languages';
import type { LanguageTools } from '../../../src/contracts/services';
import { createLanguageTools } from '../../../src/lang';
import { checkConversationFile, fragmentReason, kindOf, rightsOf, vettedPairs, zConversationFile } from '../../../src/qualify';
import type { ConversationFile, ScriptIssue } from '../../../src/qualify';
import { playScenario } from '../../../src/qualify/tutor-seam';
import { ROOT, createDiskContentRepo } from '../lib';

export const CONVERSATIONS_DIR = join(ROOT, 'scripts/qualify/conversations');
export const conversationPath = (lang: LangCode): string => join(CONVERSATIONS_DIR, `${lang}.json`);

export interface LoadedConversations {
  file: ConversationFile;
  /** Things only a person can settle; they do not stop a run. */
  review: ScriptIssue[];
}

/**
 * Read and check a language's script file against the given content. Returns undefined when
 * the language has no file; throws (with every problem listed) when the file cannot be used.
 */
export function loadConversationFile(lang: LangCode, context: { tasks: readonly TaskScenario[]; grammar: readonly GrammarPoint[]; tools: LanguageTools }, dir = CONVERSATIONS_DIR): LoadedConversations | undefined {
  const path = join(dir, `${lang}.json`);
  if (!existsSync(path)) return undefined;
  const parsed = zConversationFile.safeParse(JSON.parse(readFileSync(path, 'utf8')));
  if (!parsed.success) throw new Error(`${path} is not a conversation file:\n${parsed.error.issues.map((i) => `  ${i.path.join('.') || '(file)'}: ${i.message}`).join('\n')}`);
  if (parsed.data.lang !== lang) throw new Error(`${path} says it is for "${parsed.data.lang}".`);
  const issues = checkConversationFile(parsed.data, context);
  const errors = issues.filter((i) => i.level === 'error');
  if (errors.length) throw new Error(`${path} cannot be used:\n${errors.map((i) => `  ${i.where}: ${i.message}`).join('\n')}`);
  return { file: parsed.data, review: issues.filter((i) => i.level === 'review') };
}

const say = (line = '') => process.stdout.write(`${line}\n`);

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  const content = createDiskContentRepo(false);
  const tools = createLanguageTools(content);
  const packs = async (lang: LangCode) => ({ tasks: await content.tasks(lang), grammar: await content.grammar(lang), tools });

  if (command === 'check') {
    const langs = (rest.length ? rest : [...LANG_CODES]).filter(isLangCode);
    let bad = 0;
    for (const lang of langs) {
      if (!existsSync(conversationPath(lang))) {
        if (rest.length) {
          say(`${lang}: no file at ${conversationPath(lang)}`);
          bad++;
        } else say(`${lang}: no file yet`);
        continue;
      }
      await tools.preload?.(lang);
      try {
        const loaded = loadConversationFile(lang, await packs(lang));
        if (!loaded) continue;
        const turns = loaded.file.conversations.reduce((n, c) => n + c.turns.length, 0);
        const planted = loaded.file.conversations.reduce((n, c) => n + c.turns.filter((t) => t.error).length, 0);
        say(`${lang}: OK — revision ${loaded.file.revision}, ${loaded.file.conversations.length} conversations, ${turns} learner turns, ${planted} planted mistakes${loaded.review.length ? `, ${loaded.review.length} point(s) for a second author:` : ''}`);
        for (const issue of loaded.review) say(`    review  ${issue.where}: ${issue.message}`);
      } catch (error) {
        bad++;
        say(`${lang}: NOT USABLE\n${String((error as Error).message).split('\n').slice(1).join('\n') || (error as Error).message}`);
      }
    }
    return bad ? 1 : 0;
  }

  const lang = rest[0];
  if (!lang || !isLangCode(lang)) {
    say('usage: tsx scripts/qualify/conversations/tool.ts check [langs…] | tasks <lang> | describe <lang> <task-slug> [variation] | errors <lang> [level] | show <lang>');
    return 2;
  }
  await tools.preload?.(lang);
  const { tasks, grammar } = await packs(lang);

  if (command === 'tasks') {
    for (const level of ['A1', 'A2', 'B1', 'B2']) {
      say(`\n${level}`);
      for (const task of tasks.filter((t) => t.cefr === level)) say(`  ${kindOf(task).padEnd(10)} ${task.id.split(':')[2]?.padEnd(44)} ${task.title}${task.variations?.length ? `   [variations: ${task.variations.map((v) => v.id).join(', ')}]` : ''}`);
    }
    return 0;
  }

  if (command === 'describe') {
    const task = tasks.find((t) => t.id === `task:${lang}:${rest[1]}` || t.id === rest[1]);
    if (!task) {
      say(`no task "${rest[1]}" in the ${lang} pack (see: tool.ts tasks ${lang})`);
      return 1;
    }
    const variation = rest[2];
    if (variation && !(task.variations ?? []).some((v) => v.id === variation)) {
      say(`the task has no variation "${variation}"; it has: ${(task.variations ?? []).map((v) => v.id).join(', ') || 'none'}`);
      return 1;
    }
    const { scenario, twist } = playScenario(task, variation);
    say(`${task.id}${variation ? `  (variation: ${variation})` : ''}`);
    say(`  ${task.cefr} · ${kindOf(scenario)} · register ${scenario.register}${scenario.variety ? ` · variety ${scenario.variety}` : ''}`);
    say(`  ${task.title} — ${task.canDo}`);
    say(`  place:   ${scenario.setting.place}`);
    say(`  scene:   ${scenario.setting.scene}`);
    if (twist) say(`  twist:   ${twist}`);
    say(`  learner: ${scenario.learnerRole}`);
    say(`  tutor:   ${scenario.tutorRole}`);
    say(`  goal:    ${scenario.goal}`);
    say('  GOAL STEPS (use these numbers in "completes", "met" and "unmet"):');
    // Steps that the tutor cut out of a variation's goal sentence may be fragments: say so here too.
    const picked = (task.variations ?? []).find((v) => v.id === variation);
    const derived = !!picked && !picked.successCriteria && !!picked.goal?.trim();
    scenario.successCriteria.forEach((step, i) => {
      const why = derived ? fragmentReason(step) : undefined;
      say(`    ${i + 1}. ${step}${why ? `      ← looks like a fragment (${why}): do not build on it` : ''}`);
    });
    if (derived) say('    (cut out of the variation\'s goal sentence by the tutor: this variation has no steps of its own)');
    say('  what the tutor character knows:');
    for (const fact of scenario.tutorFacts) say(`    - ${fact}`);
    say('  useful phrases (the hints a learner is offered):');
    for (const chunk of scenario.usefulChunks) say(`    - ${chunk.text}${chunk.en ? `   (${chunk.en})` : ''}`);
    if (task.targetGrammar.length) say(`  target grammar: ${task.targetGrammar.join(', ')}`);
    if (!variation && task.variations?.length) say(`  variations: ${task.variations.map((v) => v.id).join(', ')}`);
    return 0;
  }

  if (command === 'errors') {
    // The mistakes that can be planted, exactly as they must be copied: a romanisation or aside
    // after a dash is cut; pairs with two corrections, pairs that differ only in the romanisation
    // or in vowel signs, and pairs held back for review are left out.
    const level = rest[1];
    const pairs = vettedPairs(lang, grammar, tools);
    for (const point of grammar) {
      if (level && point.cefr !== level) continue;
      const own = pairs.filter((pair) => pair.pointId === point.id);
      if (!own.length) continue;
      say(`${point.id}  (${point.cefr})  ${point.title}`);
      for (const pair of own) say(`    ${pair.wrong}  →  ${pair.right}`);
    }
    return 0;
  }

  if (command === 'show') {
    const loaded = loadConversationFile(lang, { tasks, grammar, tools });
    if (!loaded) {
      say(`no file at ${conversationPath(lang)}`);
      return 1;
    }
    for (const conversation of loaded.file.conversations) {
      const task = tasks.find((t) => t.id === conversation.task) as TaskScenario;
      const { scenario } = playScenario(task, conversation.variation);
      say(`\n── ${conversation.id} · ${conversation.level} · ${kindOf(scenario)} · ${task.title}${conversation.variation ? ` (${conversation.variation})` : ''}`);
      say(`   ${conversation.about}`);
      scenario.successCriteria.forEach((step, i) => say(`   step ${i + 1} ${conversation.met.includes(i + 1) ? 'DONE  ' : 'NOT DONE'} ${step}`));
      conversation.turns.forEach((turn, i) => {
        say(`   ${i + 1}. ${turn.text}${turn.completes.length ? `   → completes ${turn.completes.join(', ')}` : ''}${turn.closing ? '   (goodbye)' : ''}`);
        say(`      ${turn.en}`);
        if (turn.error) say(`      PLANTED: "${turn.error.wrong}" should be "${rightsOf(turn.error).join('" or "')}"${turn.error.grammar ? `  [${turn.error.grammar}]` : '  [not from the pack]'}`);
      });
    }
    return 0;
  }

  say(`unknown command "${command ?? ''}"`);
  return 2;
}

// Run only when called directly (the runner imports `loadConversationFile` from here).
if (process.argv[1] && /conversations[\\/]tool\.ts$/.test(process.argv[1])) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error: unknown) => {
      say(`FAILED: ${(error as Error)?.message ?? String(error)}`);
      process.exit(1);
    },
  );
}
