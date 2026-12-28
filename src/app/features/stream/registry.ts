/**
 * kind → renderer, loaded on first use.
 *
 * The stream team owns the eight kinds below. `task`, `feedback` and `checkpoint` belong to
 * another team: their renderer modules (`features/task/task.tsx`, `features/task/feedback.tsx`,
 * `features/checkpoint/checkpoint.tsx`, each a default export) are found with a glob, so the
 * stream builds and runs whether or not they are there. A kind with no renderer is offered
 * politely and skipped (see ActivityHost).
 */
import type { ActivityKind } from '@/contracts';
import type { ActivityRenderer, RendererRegistry } from './types';

type Loader = NonNullable<RendererRegistry[ActivityKind]>;
type Module = Record<string, unknown>;

const text: Loader = () => import('../activities/TextActivity');
const fluency: Loader = () => import('../activities/FluencyActivity');

const own: RendererRegistry = {
  story: text,
  culture: text,
  speedread: text,
  review: () => import('../activities/ReviewActivity'),
  script: () => import('../activities/ScriptActivity'),
  perception: () => import('../activities/PerceptionActivity'),
  shadow: fluency,
  retell: fluency,
};

/**
 * The other team's files, if they are there. Their renderer modules default-export the
 * component (`task/task.tsx`, `task/feedback.tsx`, `checkpoint/checkpoint.tsx`); the directory
 * index exports the same components by name and is used if a module is missing.
 */
const foreign = import.meta.glob<Module>([
  '../task/task.tsx',
  '../task/feedback.tsx',
  '../checkpoint/checkpoint.tsx',
  '../task/index.ts',
  '../task/index.tsx',
  '../checkpoint/index.ts',
  '../checkpoint/index.tsx',
]);

type ForeignKind = 'task' | 'feedback' | 'checkpoint';

const FOREIGN: Record<ForeignKind, { module: string; index: string; exports: string[] }> = {
  task: { module: '../task/task.tsx', index: '../task/index.', exports: ['TaskActivity', 'TaskRenderer', 'Task', 'task', 'default'] },
  feedback: { module: '../task/feedback.tsx', index: '../task/index.', exports: ['FeedbackActivity', 'FeedbackRenderer', 'Feedback', 'feedback'] },
  checkpoint: { module: '../checkpoint/checkpoint.tsx', index: '../checkpoint/index.', exports: ['CheckpointActivity', 'CheckpointRenderer', 'Checkpoint', 'checkpoint', 'default'] },
};

const isComponent = (value: unknown): value is ActivityRenderer<never> => typeof value === 'function' || (typeof value === 'object' && value !== null && '$$typeof' in value);

/** Find a kind's renderer in a directory index: a named export, or an entry of a `renderers` map. */
export function pickRenderer(module: Module, kind: ForeignKind): ActivityRenderer<never> | null {
  const map = module.renderers ?? module.registry;
  const candidates: unknown[] = [];
  if (map && typeof map === 'object') candidates.push((map as Module)[kind]);
  for (const name of FOREIGN[kind].exports) candidates.push(module[name]);
  return candidates.find(isComponent) ?? null;
}

function foreignLoader(kind: ForeignKind): Loader | undefined {
  const spec = FOREIGN[kind];
  const direct = foreign[spec.module];
  if (direct) {
    return async () => {
      const component = (await direct()).default;
      if (!isComponent(component)) throw new Error(`${spec.module} has no default export to render "${kind}"`);
      return { default: component };
    };
  }
  const path = Object.keys(foreign).find((key) => key.startsWith(spec.index));
  const load = path ? foreign[path] : undefined;
  if (!load) return undefined;
  return async () => {
    const renderer = pickRenderer(await load(), kind);
    if (!renderer) throw new Error(`${spec.index}* does not export a renderer for "${kind}"`);
    return { default: renderer };
  };
}

export const registry: RendererRegistry = { ...own };
for (const kind of ['task', 'feedback', 'checkpoint'] as const) {
  const loader = foreignLoader(kind);
  if (loader) registry[kind] = loader;
}

export function hasRenderer(kind: ActivityKind): boolean {
  return registry[kind] !== undefined;
}
