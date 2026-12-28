/**
 * The checkpoint renderer for the learning stream.
 *
 *   const registry: RendererRegistry = { checkpoint: () => import('@/app/features/checkpoint/checkpoint') };
 *
 * It draws the inside of the activity (the stream supplies the card) and calls `onDone` exactly once.
 */
export { default as CheckpointActivity } from './checkpoint';
