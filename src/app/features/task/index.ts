/**
 * Task and feedback renderers for the learning stream.
 *
 *   const registry: RendererRegistry = {
 *     task: () => import('@/app/features/task/task'),
 *     feedback: () => import('@/app/features/task/feedback'),
 *   };
 *
 * Each renderer draws the inside of one activity (the stream supplies the card around it) and
 * calls `onDone` exactly once.
 */
import { lazy } from 'react';
import type { ComponentType } from 'react';

export { default as TaskActivity } from './task';
export { default as FeedbackActivity } from './feedback';

/**
 * Development page that mounts each renderer with realistic content (see lab.tsx). In a
 * production build the import is dropped, so the lab and its fixtures never ship.
 */
export const TaskLab = lazy(async (): Promise<{ default: ComponentType }> => (import.meta.env.DEV ? import('./lab') : { default: () => null }));
