/**
 * The services seam. Screens never import another team's module directly: they ask for a
 * contract interface with one of these hooks, and the composition root (./composition.ts)
 * decides what implements it.
 *
 *   const { engine, tutor } = useServices();
 *   const speech = useSpeech();
 */
import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import type { AuthClient, ContentRepo, DataPortability, Engine, EventStore, LanguageTools, ModelHub, ServerInfo, SpeechHub, SyncEngine, Tutor } from '@/contracts';
import type { BoardLoader } from './features/models/board';

export interface Services {
  /** Pure learning engine: reducers, scheduling, fluency model, next activity. (src/engine) */
  engine: Engine;
  /** Turns plans into content with the connected model, or deterministically without one. (src/tutor) */
  tutor: Tutor;
  /** Static content packs: lexicon, dictionary, grammar, tasks, culture, slang, images. (src/content) */
  content: ContentRepo;
  /** Tokenise, romanise, normalise, compare answers. (src/lang) */
  tools: LanguageTools;
  /** The append-only event log on this device. (src/data) */
  events: EventStore;
  /** Push/pull of events for signed-in learners. (src/data) */
  sync: SyncEngine;
  /** Email + password account. (src/data) */
  auth: AuthClient;
  /** Model connections, key vault, capability probe. (src/llm) */
  models: ModelHub;
  /** Text-to-speech and speech-to-text. (src/speech) */
  speech: SpeechHub;
  /**
   * What the server behind this app offers. In app-only hosting `available` is false: there are
   * no accounts and no sync, and every account/sync affordance must be hidden (not disabled).
   */
  server: ServerInfo;
  /** Export, import and erase the learner's data on this device. (src/data) */
  portability: DataPortability;
  /**
   * Where the published model results come from. Left out by the app itself, which then
   * fetches `/models/board.json` (see features/models/board.ts); tests and the sample services
   * set it so that nothing reaches for the network.
   */
  modelBoard?: BoardLoader;
}

const ServicesContext = createContext<Services | null>(null);

export function ServicesProvider({ services, children }: { services: Services; children: ReactNode }) {
  return <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>;
}

/** All services. Throws if used outside <ServicesProvider> — wrap tests in one with fakes. */
export function useServices(): Services {
  const services = useContext(ServicesContext);
  if (!services) throw new Error('useServices() needs a <ServicesProvider> above it');
  return services;
}

export const useEngine = (): Engine => useServices().engine;
export const useTutor = (): Tutor => useServices().tutor;
export const useContent = (): ContentRepo => useServices().content;
export const useLanguageTools = (): LanguageTools => useServices().tools;
export const useEventStore = (): EventStore => useServices().events;
export const useSync = (): SyncEngine => useServices().sync;
export const useAuth = (): AuthClient => useServices().auth;
export const useModelHub = (): ModelHub => useServices().models;
export const useSpeech = (): SpeechHub => useServices().speech;
export const useServer = (): ServerInfo => useServices().server;
export const usePortability = (): DataPortability => useServices().portability;

// The in-memory sample services live in ./sample/services. They are NOT re-exported here: the
// composition root loads them with a dynamic import only when `?sample=1` asks for them, so they
// stay out of the app's first download. Tests import `createSampleServices` from there directly.
