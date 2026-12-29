import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LangCode, ModelBoard } from '@/contracts';
import { LANG_CODES } from '@/contracts/languages';
import { makeServices, renderScreen, resetDevice } from '../settings/testing';
import { createBoardLoader } from './board';
import type { BoardLoader } from './board';
import { pendingBoard, SAMPLE_BOARD } from './fixtures';
import { ModelsScreen } from './ModelsScreen';
import { rowBox, viewCell } from './standing';

const loaderOf = (board: ModelBoard | null): BoardLoader => createBoardLoader(async () => ({ ok: board !== null, json: async () => board }));

function open(board: ModelBoard | null = SAMPLE_BOARD, options: { layout?: 'table' | 'list'; at?: string; loader?: BoardLoader } = {}) {
  return renderScreen(<ModelsScreen loader={options.loader ?? loaderOf(board)} layout={options.layout ?? 'table'} />, { path: '/models', at: options.at ?? '/models' });
}

/** The row of one model in the results table. */
const rowOf = (table: HTMLElement, id: string): HTMLElement => table.querySelector<HTMLElement>(`tr[data-model="${id}"]`)!;
/** What the table draws for a model: the box (or none) in each language column. */
const boxesIn = (row: HTMLElement): Array<string | null> =>
  Array.from(row.querySelectorAll('td')).map((cell) => cell.querySelector('[data-box]')?.getAttribute('data-box') ?? (cell.querySelector('[data-standing]') ? 'none' : null));
const results = async () => within(await screen.findByRole('region', { name: 'All results' })).getByRole('table');

beforeEach(() => resetDevice(null));
afterEach(cleanup);

describe('the models page — the table', () => {
  it('draws a box exactly where the board says: solid for recommended, dashed for provisional, none for the rest', async () => {
    open();
    const table = await results();
    // Every model is there — nothing is hidden — and every cell agrees with the board.
    expect(table.querySelectorAll('tbody tr')).toHaveLength(SAMPLE_BOARD.models.length);
    for (const model of SAMPLE_BOARD.models) {
      const drawn = boxesIn(rowOf(table, model.id));
      const expected = LANG_CODES.map((lang) => {
        const view = viewCell(model, lang, SAMPLE_BOARD.thresholds);
        return view ? (view.box ?? 'none') : null;
      });
      expect(drawn, model.id).toEqual(expected);
    }
    // Spelled out for one row (columns: Mandarin, Hindi, Spanish, Arabic, French, Bengali, Portuguese).
    expect(boxesIn(rowOf(table, 'mistralai/mistral-small-3.2-24b-instruct'))).toEqual(['none', 'dashed', 'solid', 'none', 'solid', 'none', 'solid']);
    expect(boxesIn(rowOf(table, 'google/gemma-3-12b-it'))).toEqual(['none', 'none', 'dashed', 'none', 'dashed', null, 'none']);
    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Model', 'Mandarin', 'Hindi', 'Spanish', 'Arabic', 'French', 'Bengali', 'Portuguese']);
    // The box is a real border, and the two kinds differ in more than colour.
    const solid = rowOf(table, 'mistralai/mistral-small-3.2-24b-instruct').querySelector('[data-box="solid"]')!;
    const dashed = rowOf(table, 'mistralai/mistral-small-3.2-24b-instruct').querySelector('[data-box="dashed"]')!;
    expect(solid.className).toMatch(/border-2/);
    expect(solid.className).toMatch(/border-solid/);
    expect(dashed.className).toMatch(/border-dashed/);
    const plain = rowOf(table, 'mistralai/mistral-small-3.2-24b-instruct').querySelector('[data-standing="poor"]')!;
    expect(plain.className).toMatch(/border-transparent/);
  });

  it('boxes the whole row of a model recommended in every language, and no other row', async () => {
    open();
    const table = await results();
    const boxed = Array.from(table.querySelectorAll('tr[data-row-box]')).map((row) => [row.getAttribute('data-model'), row.getAttribute('data-row-box')]);
    expect(boxed).toEqual(SAMPLE_BOARD.models.filter((model) => rowBox(model, SAMPLE_BOARD.thresholds)).map((model) => [model.id, 'solid']));
    expect(boxed.map(([id]) => id).sort()).toEqual(['anthropic/claude-sonnet-5.6', 'google/gemma-4-31b-it']);
    const row = rowOf(table, 'google/gemma-4-31b-it');
    // Drawn on its cells: every one carries the top and bottom, the first and last the ends.
    const cells = Array.from(row.children) as HTMLElement[];
    expect(cells).toHaveLength(8);
    for (const cell of cells) expect(cell.className).toMatch(/border-y-2/);
    expect(cells.every((cell) => /border-solid border-primary/.test(cell.className))).toBe(true);
    expect(cells[0]!.className).toMatch(/border-s-2/);
    expect(cells.at(-1)!.className).toMatch(/border-e-2/);
    expect(within(row).getByText('Recommended in all seven')).toBeInTheDocument();
    // An ordinary row has the same cells with no visible border.
    const ordinary = Array.from(rowOf(table, 'qwen/qwen3.5-9b').children) as HTMLElement[];
    expect(ordinary.every((cell) => /border-transparent/.test(cell.className))).toBe(true);
  });

  it('says every verdict in words, shows the score, and never leaves a result out or unreadable', async () => {
    open();
    const table = await results();
    const row = rowOf(table, 'mistralai/mistral-small-3.2-24b-instruct');
    const cells = Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent ?? '');
    expect(cells[0]).toMatch(/^86 out of 100Usable$/); // Mandarin
    expect(cells[1]).toMatch(/^91 out of 100Provisional$/);
    expect(cells[2]).toMatch(/^93 out of 100Recommended$/);
    expect(cells[3]).toMatch(/^90 out of 100Beginners only$/);
    expect(cells[5]).toMatch(/^71 out of 100Not recommended$/);
    // A language the model did not sit, and an older result, are said too.
    const gemma3 = Array.from(rowOf(table, 'google/gemma-3-12b-it').querySelectorAll('td')).map((cell) => cell.textContent ?? '');
    expect(gemma3[5]).toBe('Not tested for Bengali');
    expect(gemma3[1]).toMatch(/^91 out of 100Fit on the examOlder result$/);
    // Nothing is greyed out: no cell is dimmed.
    expect(table.querySelector('[class*="opacity-"]')).toBeNull();
    // What it is and what it takes to run it.
    expect(within(row).getByText('24B · 16 GB GPU or 24 GB Mac')).toBeInTheDocument();
    expect(within(row).getByText('Open')).toBeInTheDocument();
    expect(within(rowOf(table, 'anthropic/claude-sonnet-5.6')).getByText('Cloud')).toBeInTheDocument();
    expect(within(rowOf(table, 'qwen/qwen3.5-9b')).getByText('Tested with reasoning switched off.')).toBeInTheDocument();
  });

  it('shows the sub-scores on demand: beginner, intermediate, and the conversation at each level', async () => {
    open();
    const table = await results();
    const row = rowOf(table, 'mistralai/mistral-small-3.2-24b-instruct');
    expect(row.querySelector('[data-testid="sub-scores"]')).toBeNull();
    const toggle = within(row).getByRole('button', { name: 'Show sub-scores for Mistral Small 3.2 24B' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(within(row).getByRole('button', { name: 'Hide sub-scores for Mistral Small 3.2 24B' })).toHaveAttribute('aria-expanded', 'true');
    const cells = Array.from(row.querySelectorAll('td'));
    const spanish = cells[2]!.querySelector('[data-testid="sub-scores"]')!.textContent ?? '';
    expect(spanish).toMatch(/Beginner95Intermediate91Conversation92Conversation at A196Conversation at A294Conversation at B191Conversation at B288/);
    expect(spanish).toMatch(/Its conversations were read line by line, by an AI reader\./);
    const hindi = cells[1]!.querySelector('[data-testid="sub-scores"]')!.textContent ?? '';
    expect(hindi).toMatch(/Beginner93Intermediate90Has not sat the conversation test\.3 answers were lost to failed or timed-out requests and scored 0\./); // then the board's own note
    expect(cells[3]!.textContent).toMatch(/Fit for beginners only/); // the board's own note
    // Only that row opened.
    expect(rowOf(table, 'google/gemma-4-31b-it').querySelector('[data-testid="sub-scores"]')).toBeNull();
    fireEvent.click(within(row).getByRole('button', { name: /Hide sub-scores/ }));
    expect(row.querySelector('[data-testid="sub-scores"]')).toBeNull();
  });

  it('filters by kind, language and "recommended only", and sorts by size or name — hiding nothing until asked', async () => {
    open();
    const table = await results();
    const region = screen.getByRole('region', { name: 'All results' });
    const names = () => Array.from(table.querySelectorAll('tbody tr th[scope="row"]')).map((cell) => cell.querySelector('.font-semibold')?.textContent);
    expect(within(region).getByRole('status')).toHaveTextContent('All 7 models.');
    expect(names()).toEqual(['Llama 3.1 8B', 'Qwen 3.5 9B', 'Gemma 3 12B', 'Mistral Small 3.2 24B', 'Gemma 4 31B', 'Claude Sonnet 5.6', 'Gemini 3.5 Flash-Lite']);

    fireEvent.click(within(region).getByRole('radio', { name: 'By name' }));
    expect(names()[0]).toBe('Claude Sonnet 5.6');
    fireEvent.click(within(region).getByRole('radio', { name: /^By size/ }));

    fireEvent.click(within(region).getByRole('radio', { name: 'Cloud models' }));
    expect(names()).toEqual(['Claude Sonnet 5.6', 'Gemini 3.5 Flash-Lite']);
    expect(within(region).getByRole('status')).toHaveTextContent('2 of 7 models.');
    fireEvent.click(within(region).getByRole('radio', { name: /^Open models/ }));
    expect(names()).toHaveLength(5);
    fireEvent.click(within(region).getByRole('radio', { name: 'All' }));

    // One language: one column, every model still listed.
    fireEvent.change(within(region).getByLabelText('Language'), { target: { value: 'bn' } });
    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Model', 'Bengali']);
    expect(names()).toHaveLength(7);
    expect(within(region).getByRole('status')).toHaveTextContent('All 7 models. Bengali only.');
    // The row box is still the row's: a model recommended everywhere keeps it.
    expect(rowOf(table, 'google/gemma-4-31b-it')).toHaveAttribute('data-row-box', 'solid');

    fireEvent.click(within(region).getByRole('switch', { name: 'Recommended only' }));
    expect(names()).toEqual(['Gemma 4 31B', 'Claude Sonnet 5.6']);
    fireEvent.change(within(region).getByLabelText('Language'), { target: { value: 'all' } });
    expect(names()).toEqual(['Gemma 3 12B', 'Mistral Small 3.2 24B', 'Gemma 4 31B', 'Claude Sonnet 5.6', 'Gemini 3.5 Flash-Lite']);
    fireEvent.click(within(region).getByRole('radio', { name: 'Cloud models' }));
    fireEvent.change(within(region).getByLabelText('Language'), { target: { value: 'bn' } });
    expect(names()).toEqual(['Claude Sonnet 5.6']);
  });

  it('says so when no model matches, rather than showing an empty table', async () => {
    const onlyLlama = { ...SAMPLE_BOARD, models: SAMPLE_BOARD.models.filter((model) => model.id.includes('llama')) };
    open(onlyLlama);
    const region = await screen.findByRole('region', { name: 'All results' });
    fireEvent.click(within(region).getByRole('switch', { name: 'Recommended only' }));
    expect(within(region).getByText('No model matches these choices. Clear one to see more.')).toBeInTheDocument();
    expect(within(region).queryByRole('table')).not.toBeInTheDocument();
  });
});

describe('the models page — what we recommend', () => {
  it('leads with the recommendations: in every language, then language by language — open by size with what it takes, then cloud', async () => {
    open();
    const section = await screen.findByRole('region', { name: 'What we recommend' });
    const everywhere = within(section).getByTestId('recommended-everywhere');
    expect(within(everywhere).getAllByRole('listitem').map((item) => [item.getAttribute('data-box'), item.textContent])).toEqual([
      ['solid', 'Gemma 4 31BOpenRecommended in all seven languages.'],
      ['solid', 'Claude Sonnet 5.6CloudRecommended in all seven languages.'],
    ]);
    const byLanguage = within(section).getByTestId('recommended-by-language');
    const cards = Array.from(byLanguage.querySelectorAll<HTMLElement>(':scope > li'));
    expect(cards.map((card) => card.getAttribute('data-lang'))).toEqual([...LANG_CODES]);
    const picks = (lang: LangCode) => Array.from(byLanguage.querySelector(`[data-lang="${lang}"]`)!.querySelectorAll('li')).map((item) => [item.getAttribute('data-model'), item.getAttribute('data-box')]);
    expect(picks('es')).toEqual([
      ['google/gemma-3-12b-it', 'dashed'],
      ['mistralai/mistral-small-3.2-24b-instruct', 'solid'],
      ['google/gemma-4-31b-it', 'solid'],
      ['anthropic/claude-sonnet-5.6', 'solid'],
      ['google/gemini-3.5-flash-lite', 'solid'],
    ]);
    expect(picks('bn')).toEqual([
      ['google/gemma-4-31b-it', 'solid'],
      ['anthropic/claude-sonnet-5.6', 'solid'],
    ]);
    const spanish = within(byLanguage.querySelector<HTMLElement>('[data-lang="es"]')!);
    expect(spanish.getByText('12B · 8 GB GPU or 16 GB Mac')).toBeInTheDocument();
    expect(spanish.getByText('Run it yourself')).toBeInTheDocument();
    expect(spanish.getByText('Cloud')).toBeInTheDocument();
    expect(spanish.getByText('provisional')).toBeInTheDocument(); // said in words, not by the dashes alone
    // One language is open at a time, each saying how many it holds: seven full lists would bury the table.
    expect(cards.map((card) => card.querySelector('details')!.hasAttribute('open'))).toEqual([true, false, false, false, false, false, false]);
    expect(cards.map((card) => card.querySelector('summary')!.textContent)).toEqual(['Mandarin3 models', 'Hindi4 models', 'Spanish5 models', 'Arabic3 models', 'French5 models', 'Bengali2 models', 'Portuguese4 models']);
    // Some are solid and some dashed: one sentence says what the dashes mean.
    expect(within(section).getByTestId('recommendation-note')).toHaveTextContent('A dashed box is provisional: that model passes every automatic check, and its conversations have still to be read.');
  });

  it('puts the learner’s own language first, or the one asked for in the link', async () => {
    resetDevice('pt');
    open();
    const first = (await screen.findByTestId('recommended-by-language')).querySelector<HTMLElement>(':scope > li')!;
    expect(first).toHaveAttribute('data-lang', 'pt');
    expect(within(first).getByText('your language')).toBeInTheDocument();
    cleanup();

    open(SAMPLE_BOARD, { at: '/models?lang=hi' });
    expect((await screen.findByTestId('recommended-by-language')).querySelector(':scope > li')).toHaveAttribute('data-lang', 'hi');
    // … and the table opens on that language.
    expect(within(await results()).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Model', 'Hindi']);
  });

  it('reads well before any conversation has been read: provisional, said in one sentence, dashed everywhere', async () => {
    const today = pendingBoard();
    open(today);
    const section = await screen.findByRole('region', { name: 'What we recommend, for now' });
    expect(within(section).getByTestId('recommendation-note')).toHaveTextContent('These are provisional: the models below pass every automatic check, and their conversations have still to be read.');
    expect(within(within(section).getByTestId('recommended-everywhere')).getAllByRole('listitem').map((item) => [item.getAttribute('data-box'), item.textContent])).toEqual([
      ['dashed', 'Gemma 4 31BOpenProvisional in all seven languages.'],
      ['dashed', 'Claude Sonnet 5.6CloudProvisional in all seven languages.'],
    ]);
    // No solid box anywhere on the page; the dashed ones are exactly the board's provisional cells.
    expect(document.querySelector('[data-box="solid"]')).toBeNull();
    expect(document.querySelector('[data-row-box="solid"]')).toBeNull();
    const table = await results();
    const provisional = today.models.reduce((count, model) => count + Object.values(model.results).filter((cell) => cell.provisional && !cell.stale).length, 0);
    expect(table.querySelectorAll('td [data-box="dashed"]')).toHaveLength(provisional);
    expect(Array.from(table.querySelectorAll('tr[data-row-box]')).map((row) => row.getAttribute('data-row-box'))).toEqual(['dashed', 'dashed']);
    expect(within(rowOf(table, 'google/gemma-4-31b-it')).getByText('Provisional in all seven')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'What the boxes mean' })).toHaveTextContent('Solid box: recommended (none yet)');
    expect(screen.getByTestId('row-key')).toHaveAttribute('data-drawn', 'dashed'); // the key shows the rows as they are drawn today
    // "Recommended only" still finds them, and says they are included.
    expect(screen.getByText('Only the boxed models, provisional ones included.')).toBeInTheDocument();
  });

  it('says plainly when nothing is recommended at all', async () => {
    open({ ...SAMPLE_BOARD, models: SAMPLE_BOARD.models.filter((model) => model.id.includes('llama') || model.id.includes('qwen')) });
    const section = await screen.findByRole('region', { name: 'What we recommend' });
    expect(within(section).getByTestId('recommendation-note')).toHaveTextContent('Nothing is recommended yet. Every result so far is in the table below.');
    expect(within(section).queryByTestId('recommended-by-language')).not.toBeInTheDocument();
    expect(document.querySelector('[data-box]')).toBeNull();
    expect((await results()).querySelectorAll('tbody tr')).toHaveLength(2);
  });
});

describe('the models page — how to read it', () => {
  it('gives the bars, the board’s rules word for word, the exam version and date, and says a recommendation is not a lock', async () => {
    open();
    const section = await screen.findByRole('region', { name: 'How to read it' });
    expect(within(section).getByTestId('thresholds')).toHaveTextContent('90 or more out of 100: fit to teach.85 to 89: usable, expect mistakes.Below 85: not recommended.');
    expect(within(within(section).getByTestId('rules')).getAllByRole('listitem').map((item) => item.textContent)).toEqual(SAMPLE_BOARD.rules);
    expect(within(section).getByTestId('exam-version')).toHaveTextContent('Exam version 2026.12-b · results published 28 December 2026.');
    expect(within(section).getByTestId('not-a-lock')).toHaveTextContent('Any model can still be connected. A recommendation is advice, not a lock.');
    expect(within(section).getByRole('link', { name: 'Connect a model' })).toHaveAttribute('href', '/connect');
    expect(screen.getByRole('list', { name: 'What the boxes mean' })).toHaveTextContent(/Solid box: recommended.*Dashed box: provisional — its conversations have still to be read.*A boxed row: in all seven languages/);
    expect(screen.getByTestId('row-key')).toHaveAttribute('data-drawn', 'solid');
  });

  it('is a page of its own: a title, the way into the app, and nothing that needs a language, a model or a server', async () => {
    open();
    expect(await screen.findByRole('heading', { level: 1, name: 'Model results' })).toBeInTheDocument();
    expect(document.title).toMatch(/^Model results/);
    expect(screen.getByRole('link', { name: /Continuo — home/ })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'Open the app' })).toHaveAttribute('href', '/'); // opened cold, from a shared link
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['What we recommend', 'All results', 'How to read it']);
  });
});

describe('the models page — on a phone', () => {
  it('shows one language at a time, a card for each model, with the same boxes', async () => {
    resetDevice('fr');
    open(SAMPLE_BOARD, { layout: 'list' });
    const region = await screen.findByRole('region', { name: 'All results' });
    expect(within(region).queryByRole('table')).not.toBeInTheDocument();
    // The learner's language to start with; "all seven" is not on offer here.
    const select = within(region).getByLabelText('Language') as HTMLSelectElement;
    expect(select.value).toBe('fr');
    expect(Array.from(select.options).map((option) => option.value)).toEqual([...LANG_CODES]);
    const list = within(region).getByRole('list', { name: 'Results for French' });
    const cards = () => Array.from(list.querySelectorAll<HTMLElement>(':scope > li'));
    expect(cards()).toHaveLength(7);
    const drawn = () => Object.fromEntries(cards().map((card) => [card.getAttribute('data-model'), card.getAttribute('data-box')]));
    expect(drawn()).toEqual(Object.fromEntries(SAMPLE_BOARD.models.map((model) => [model.id, viewCell(model, 'fr', SAMPLE_BOARD.thresholds)?.box ?? null])));
    expect(drawn()['google/gemma-3-12b-it']).toBe('dashed');
    expect(drawn()['qwen/qwen3.5-9b']).toBeNull();
    const boxed = cards().find((card) => card.getAttribute('data-model') === 'mistralai/mistral-small-3.2-24b-instruct')!;
    expect(boxed.className).toMatch(/border-2 border-solid border-primary/);
    expect(boxed).toHaveTextContent(/Mistral Small 3\.2 24BOpen24B · 16 GB GPU or 24 GB Mac94 out of 100Recommended/);
    // The row box, said in words on the card.
    const all = cards().find((card) => card.getAttribute('data-model') === 'google/gemma-4-31b-it')!;
    expect(all).toHaveAttribute('data-row-box', 'solid');
    expect(within(all).getByText('Recommended in all seven languages.')).toBeInTheDocument();

    // Another language: the same cards, that language's boxes; one that was not sat says so.
    fireEvent.change(select, { target: { value: 'bn' } });
    const bengali = within(region).getByRole('list', { name: 'Results for Bengali' });
    const gemma3 = bengali.querySelector<HTMLElement>('[data-model="google/gemma-3-12b-it"]')!;
    expect(gemma3).not.toHaveAttribute('data-box');
    expect(within(gemma3).getByText('Not tested for Bengali.')).toBeInTheDocument();
    expect(bengali.querySelector('[data-model="mistralai/mistral-small-3.2-24b-instruct"]')).toHaveTextContent(/71 out of 100Not recommended/);
    // Sub-scores on demand, per card.
    const card = bengali.querySelector<HTMLElement>('[data-model="google/gemma-4-31b-it"]')!;
    expect(within(card).getByText('Show sub-scores')).toBeInTheDocument();
    expect(card.querySelector('details')).not.toHaveAttribute('open');
    expect(card.querySelector('[data-testid="sub-scores"]')).toHaveTextContent(/Beginner93Intermediate90Conversation90/);
  });

  it('keeps the recommendations language by language on a phone too: the learner’s open, the rest a tap away, the same boxes inside', async () => {
    resetDevice('fr');
    open(SAMPLE_BOARD, { layout: 'list' });
    const byLanguage = await screen.findByTestId('recommended-by-language');
    const cards = Array.from(byLanguage.querySelectorAll<HTMLElement>(':scope > li'));
    expect(cards.map((card) => card.getAttribute('data-lang'))).toEqual(['fr', 'zh', 'hi', 'es', 'ar', 'bn', 'pt']);
    expect(cards.map((card) => card.querySelector('details')!.hasAttribute('open'))).toEqual([true, false, false, false, false, false, false]);
    // Each says how many it holds before it is opened.
    expect(cards.map((card) => card.querySelector('summary')!.textContent)).toEqual(['Frenchyour language5 models', 'Mandarin3 models', 'Hindi4 models', 'Spanish5 models', 'Arabic3 models', 'Bengali2 models', 'Portuguese4 models']);
    expect(Array.from(cards[0]!.querySelectorAll('li')).map((item) => [item.getAttribute('data-model'), item.getAttribute('data-box')])).toEqual([
      ['google/gemma-3-12b-it', 'dashed'],
      ['mistralai/mistral-small-3.2-24b-instruct', 'solid'],
      ['google/gemma-4-31b-it', 'solid'],
      ['anthropic/claude-sonnet-5.6', 'solid'],
      ['google/gemini-3.5-flash-lite', 'solid'],
    ]);
    // There are no rows on a phone, so the key does not speak of them.
    const key = screen.getByRole('list', { name: 'What the boxes mean' });
    expect(within(key).getAllByRole('listitem')).toHaveLength(2);
    expect(key).not.toHaveTextContent(/boxed row/);
  });
});

describe('the models page — when the results cannot be had', () => {
  it('says so plainly, offers to try again, and shows them when they arrive', async () => {
    let online = false;
    const loader = createBoardLoader(async () => ({ ok: online, json: async () => SAMPLE_BOARD }));
    open(null, { loader });
    expect(await screen.findByText('The results could not be loaded')).toBeInTheDocument();
    expect(screen.getByText(/Nothing else in the app depends on it, and any model can still be connected\./)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    online = true;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('region', { name: 'All results' })).toBeInTheDocument());
    expect(screen.queryByText('The results could not be loaded')).not.toBeInTheDocument();
  });

  it('uses the services’ loader when none is passed — so tests and sample data never reach for the network', async () => {
    const services = makeServices({ modelBoard: loaderOf(SAMPLE_BOARD) });
    renderScreen(<ModelsScreen layout="table" />, { services, path: '/models' });
    expect(await screen.findByRole('region', { name: 'All results' })).toBeInTheDocument();
    cleanup();
    // The sample services' own loader has no board and asks nobody.
    renderScreen(<ModelsScreen layout="table" />, { path: '/models' });
    expect(await screen.findByText('The results could not be loaded')).toBeInTheDocument();
  });
});
