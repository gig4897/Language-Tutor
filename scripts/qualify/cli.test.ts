import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LANG_CODES } from '../../src/contracts/languages';
import { zModelBoard } from '../../src/contracts/model-board';
import { createLanguageTools } from '../../src/lang';
import { EXAM_VERSION, checkConversationFile, loadBank, vettedPairs, zConversationFile } from '../../src/qualify';
import type { ConversationFile, JudgeSheet } from '../../src/qualify';
import { createExamOracle } from '../../src/qualify/testing';
import { buildBoard } from './board';
import { runCli } from './cli';
import { conversationPath, loadConversationFile } from './conversations/tool';
import { createFakeEndpoint } from './fake-endpoint';
import { PARTIAL_DIR, createDiskContentRepo } from './lib';
import { renderReadme } from './report';
import type { ModelResultFile } from './report';

const SECRET = 'sk-test-0123456789abcdef-do-not-leak';
const MODEL = 'my-box-model';
const BASE = 'http://localhost:11434/v1';

describe('the learner scripts that exist', () => {
  it('pass the checker against the live content', async () => {
    const content = createDiskContentRepo(false);
    const tools = createLanguageTools(content);
    const present = LANG_CODES.filter((lang) => existsSync(conversationPath(lang)));
    expect(present).toContain('fr'); // the worked example
    for (const lang of present) {
      await tools.preload?.(lang);
      const loaded = loadConversationFile(lang, { tasks: await content.tasks(lang), grammar: await content.grammar(lang), tools });
      expect(loaded?.file.conversations, lang).toHaveLength(8);
      // French is the worked example: every planted mistake in it is a vetted pair of the grammar
      // pack. (Other review lines — a turn that opens with a reaction, say — are the checker's list.)
      if (lang === 'fr') expect(loaded?.review.filter((issue) => /grammar pack|fragment/.test(issue.message))).toEqual([]);
    }
  });
});

describe('a planted mistake that is in the grammar pack', () => {
  it('is recognised in every language, also where the pack writes "sentence — romanisation", and the checker\'s own suggestion is accepted', async () => {
    const content = createDiskContentRepo(false);
    const tools = createLanguageTools(content);
    for (const lang of LANG_CODES.filter((code) => existsSync(conversationPath(code)))) {
      await tools.preload?.(lang);
      const context = { tasks: await content.tasks(lang), grammar: await content.grammar(lang), tools };
      const parsed = zConversationFile.safeParse(JSON.parse(readFileSync(conversationPath(lang), 'utf8')));
      if (!parsed.success) continue; // a file in the middle of an edit is reported by the test above
      const file = parsed.data;
      const suggestions = checkConversationFile(file, context).flatMap((issue) => {
        const point = /add "grammar": "(gram:[^"]+)"/.exec(issue.message)?.[1];
        const where = /^(\S+) turn (\d+)$/.exec(issue.where);
        return point && where ? [{ id: where[1] as string, turn: Number(where[2]) - 1, point }] : [];
      });
      for (const { id, turn, point } of suggestions) {
        const error = file.conversations.find((c) => c.id === id)?.turns[turn]?.error;
        expect(error, `${lang} ${id}`).toBeDefined();
        if (error) error.grammar = point;
      }
      const after = checkConversationFile(file, context);
      expect(after.filter((issue) => issue.level === 'error' && /grammar|gram:/.test(issue.message)), lang).toEqual([]);
      expect(after.filter((issue) => /add "grammar"/.test(issue.message)), lang).toEqual([]);
      // every planted mistake that names a point is one of that point's pairs, as a learner writes it
      const pairs = vettedPairs(lang, context.grammar, tools);
      for (const conversation of file.conversations) {
        for (const turn of conversation.turns) {
          if (!turn.error?.grammar) continue;
          const wrong = tools.normalize(lang, turn.error.wrong);
          expect(pairs.some((pair) => pair.pointId === turn.error?.grammar && tools.normalize(lang, pair.wrong) === wrong), `${lang} ${conversation.id}: ${turn.error.wrong}`).toBe(true);
        }
      }
    }
  });
});

describe('sitting a model at any OpenAI-compatible endpoint', () => {
  let out: string;
  let script: ConversationFile;
  let brain: Awaited<ReturnType<typeof makeBrain>>;
  const partial = join(PARTIAL_DIR, `local-${MODEL}.fr.full.json`);

  async function makeBrain() {
    const content = createDiskContentRepo(false);
    const tools = createLanguageTools(content);
    const bank = await loadBank('fr', content, tools);
    const tasks = await content.tasks('fr');
    script = (loadConversationFile('fr', { tasks, grammar: await content.grammar('fr'), tools }) as { file: ConversationFile }).file;
    return createExamOracle(bank, script, tasks, { words: bank.lexicon.slice(0, 120).map((entry) => entry.lemma) });
  }
  const run = async (args: string[], endpoint: { fetch: typeof fetch }, env: Record<string, string> = { MY_BOX_KEY: SECRET }) => {
    const lines: string[] = [];
    const code = await runCli(['--base-url', BASE, '--model', MODEL, '--langs', 'fr', '--live-content', '--out', out, ...args], { fetch: endpoint.fetch, env, say: (line) => lines.push(line) });
    return { code, lines, text: lines.join('\n') };
  };
  const stored = () => JSON.parse(readFileSync(join(out, `local-${MODEL}.json`), 'utf8')) as ModelResultFile;

  beforeAll(async () => {
    out = mkdtempSync(join(tmpdir(), 'qualify-cli-'));
    rmSync(partial, { force: true });
    brain = await makeBrain();
  }, 60_000);
  afterAll(() => {
    rmSync(out, { recursive: true, force: true });
    rmSync(partial, { force: true });
  });

  it('refuses to start without the key it was told to read, and says so without naming a value', async () => {
    const endpoint = createFakeEndpoint({ model: MODEL, brain, key: SECRET });
    const missing = await run(['--key-env', 'MY_BOX_KEY', '--quick'], endpoint, {});
    expect(missing.code).toBe(2);
    expect(missing.text).toMatch(/environment variable MY_BOX_KEY is not set/);
    const wrong = await run(['--key-env', 'MY_BOX_KEY', '--quick'], endpoint, { MY_BOX_KEY: 'not-the-key' });
    expect(wrong.code).toBe(1);
    expect(wrong.text).toMatch(/connection test failed: \[auth\]/);
    expect(wrong.text).not.toContain('not-the-key');
    expect(endpoint.refused).toBeGreaterThan(0);
  });

  it('sits the full exam with the conversation test, can be interrupted and resumed, and never writes the key', async () => {
    // First go: the endpoint stops accepting the key part-way through.
    const flaky = createFakeEndpoint({ model: MODEL, brain, key: SECRET, revokeAfter: 60 });
    const first = await run(['--key-env', 'MY_BOX_KEY', '--full', '--resume', '--skip-done'], flaky);
    expect(first.code).toBe(1);
    expect(first.text).toMatch(/fr FAILED \[auth\]/);
    expect(existsSync(partial)).toBe(true); // what was done is kept

    // Same command again, against a healthy endpoint: it carries on where it stopped.
    const endpoint = createFakeEndpoint({ model: MODEL, brain, key: SECRET });
    const second = await run(['--key-env', 'MY_BOX_KEY', '--full', '--resume', '--skip-done'], endpoint);
    expect(second.text, second.text).toMatch(/fr → /);
    expect(second.code).toBe(0);
    expect(endpoint.refused).toBe(0);
    expect(existsSync(partial)).toBe(false);

    const file = stored();
    const fr = file.languages.fr;
    expect(file).toMatchObject({ slug: `local-${MODEL}`, model: MODEL, endpoint: 'local' });
    expect(fr).toMatchObject({ size: 'full', examVersion: EXAM_VERSION });
    expect(fr?.error).toBeUndefined();
    // the paper, and on top of it the eight conversations through the real tutor
    expect(fr?.items.length).toBeGreaterThan(120);
    const conversations = (fr?.items ?? []).filter((item) => item.section === 'conversation');
    expect(conversations.map((item) => item.level)).toEqual(['A1', 'A1', 'A2', 'A2', 'B1', 'B1', 'B2', 'B2']);
    for (const item of conversations) expect(item.error, item.id).toBeUndefined();
    expect(fr?.conversation).toMatchObject({ n: 8, complete: true, read: false });
    expect(fr?.conversation?.score).toBeGreaterThan(0.8);
    expect(second.text).toMatch(/conversation \d+ \(A1 \d+ A2 \d+ B1 \d+ B2 \d+; not yet read\)/);
    // resumed, not started again: the second go asked less than a whole exam would
    expect(endpoint.requests.length).toBeLessThan(endpoint.requests.length + flaky.requests.length - 50);
    expect(fr?.usage.promptTokens).toBeGreaterThan(1000); // the endpoint's own usage figures were counted

    // The key is in no output line and in no file the run wrote.
    expect(first.text + second.text).not.toContain(SECRET);
    for (const name of readdirSync(out)) expect(readFileSync(join(out, name), 'utf8'), name).not.toContain(SECRET);

    // A third go has nothing left to do.
    const idle = createFakeEndpoint({ model: MODEL, brain, key: SECRET });
    const third = await run(['--key-env', 'MY_BOX_KEY', '--full', '--resume', '--skip-done'], idle);
    expect(third.text).toMatch(/fr already done; skipped/);
    expect(idle.requests.length).toBeLessThan(10); // only the connection test
  }, 120_000);

  it('is picked up by the page and the board', () => {
    const file = stored();
    const page = renderReadme([file], {}, '', {});
    expect(page).toContain(MODEL);
    expect(page).toMatch(/## The conversation test[\s\S]*_\d+ unread_/);
    const board = buildBoard([file]);
    expect(zModelBoard.safeParse(board).success).toBe(true);
    expect(board.conversationPending).toBeUndefined(); // a model has sat it
    const mine = board.models.find((model) => model.id === MODEL);
    expect(mine).toMatchObject({ open: true, recommendedAll: false });
    expect(mine?.results.fr?.conversation).toMatchObject({ read: false });
    expect(Object.keys(mine?.results.fr?.conversation?.byLevel ?? {})).toEqual(['A1', 'A2', 'B1', 'B2']);
    expect(mine?.results.fr?.recommended).toBe(false); // nothing is recommended before it has been read
  });

  it('writes judge sheets that do not name the model, and takes two readers\' judgements in', async () => {
    const judgeDir = join(out, 'judge');
    const none = { fetch: (() => Promise.reject(new Error('no network in this step'))) as typeof fetch };
    const sheets = await run(['--judge-sheet', judgeDir], none);
    expect(sheets.code).toBe(0);
    const names = readdirSync(join(judgeDir, 'sheets'));
    expect(names).toHaveLength(1);
    const raw = readFileSync(join(judgeDir, 'sheets', names[0] as string), 'utf8');
    expect(raw).not.toContain(MODEL);
    expect(raw).not.toContain('local');
    const sheet = JSON.parse(raw) as JudgeSheet;
    expect(sheet.conversations).toHaveLength(8);
    const ids = sheet.conversations.flatMap((c) => c.lines.map((l) => l.id));
    expect(ids.length).toBe(script.conversations.reduce((n, c) => n + c.turns.length + 1, 0));
    // (compared with the script as it is on disk: its wording belongs to its authors and checkers)
    const opening = script.conversations[0]?.turns[0];
    expect(opening?.text).toBeTruthy();
    expect(sheet.conversations[0]?.lines[1]).toMatchObject({ learner: opening?.text, learnerEn: opening?.en });
    // the index, which stays with us, says whose sheet it is
    expect(JSON.parse(readFileSync(join(judgeDir, 'index.json'), 'utf8'))[sheet.sheet]).toMatchObject({ slug: `local-${MODEL}`, lang: 'fr' });

    const judgement = (reader: string, wrong: number[]) => ({ sheet: sheet.sheet, reader, judgements: ids.map((id, i) => ({ id, correct: !wrong.includes(i), natural: true, responsive: true, ...(wrong.includes(i) ? { note: 'not a sentence' } : {}) })) });
    const anaPath = join(out, 'ana.judgement');
    const benPath = join(out, 'ben.judgement');
    writeFileSync(anaPath, JSON.stringify(judgement('ana', [3])));
    writeFileSync(benPath, JSON.stringify(judgement('ben', [])));
    const ana = await run(['--judgements', anaPath], none);
    expect(ana.code).toBe(0);
    expect(ana.text).toMatch(new RegExp(`ana judged ${ids.length} line\\(s\\) of local-${MODEL} fr → read: conversation \\d+`));
    expect(stored().languages.fr?.conversation).toMatchObject({ read: true, readers: ['ana'] });
    const ben = await run(['--judgements', benPath], none);
    expect(ben.text).toMatch(/readers disagree on 1 line\(s\)/);
    expect(ben.text).toMatch(/· correct: ana no, ben yes/);
    const fr = stored().languages.fr;
    expect(fr?.readings?.map((reading) => reading.reader)).toEqual(['ana', 'ben']);
    expect(fr?.conversation).toMatchObject({ read: true, readers: ['ana', 'ben'], disagreements: 1 });
    expect(buildBoard([stored()]).models[0]?.results.fr?.conversation?.read).toBe(true);
    // nothing left to read with one reader wanted; with two wanted there is nothing either
    expect((await run(['--judge-sheet', join(out, 'judge2')], none)).text).toMatch(/nothing to read/);
    // a judgement for a sheet nobody has is refused
    writeFileSync(anaPath, JSON.stringify({ ...judgement('ana', []), sheet: 'sunknown' }));
    expect((await run(['--judgements', anaPath], none)).code).toBe(1);
  }, 60_000);
});
