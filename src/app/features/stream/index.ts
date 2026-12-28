/**
 * The learning stream — public surface.
 *
 *   useStream() + <StreamView>     the continuous stream on /learn
 *   useActivitySession()           what a renderer can tell the stream while it runs
 *                                  (checkpoint · describe · setAside) — optional for renderers
 *   registry                       kind → renderer
 *   types                          the ActivityRenderer contract (./types)
 */
export { StreamView } from './StreamView';
export type { StreamViewProps } from './StreamView';
export { useStream } from './useStream';
export type { StreamHandle } from './useStream';
export { StreamController, MODEL_COOLDOWN_MS } from './controller';
export type { ActiveActivity, Capabilities, StreamEnv, StreamSnapshot, StreamStatus } from './controller';
export { useAbilities, useLiveSpeechStatus } from './capabilities';
export type { LearnerAbilities } from './capabilities';
export { ActivitySessionContext, useActivitySession } from './session';
export type { ActivitySession } from './session';
export { hasRenderer, registry } from './registry';
export { kindBlurb, kindLabel, summarise, traceFromLog } from './trace';
export type { TraceLine } from './trace';
export { createLocalStreamStorage, createMemoryStreamStorage } from './storage';
export type { StoredContent, StreamDraft, StreamStorage, StreamStored } from './storage';
export type { ActivityCarry, ActivityOutcome, ActivityProps, ActivityRenderer, RendererRegistry } from './types';
