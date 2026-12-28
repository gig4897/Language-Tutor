/**
 * Binds the stream controller to the services, the learner store and what the learner can do
 * right now. One controller per language lives as long as the services do, so moving between
 * the app's tabs does not restart the stream.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { LangCode, NewEvent } from '@/contracts';
import { useActiveLang } from '../../hooks';
import { nudgeInstall } from '../../pwa/install';
import { useServices } from '../../services';
import type { Services } from '../../services';
import { useLearner } from '../../state/learner';
import type { Learner } from '../../state/learner';
import { useAbilities } from './capabilities';
import type { LearnerAbilities } from './capabilities';
import { StreamController } from './controller';
import type { StreamSnapshot } from './controller';
import { hasRenderer } from './registry';
import { createLocalStreamStorage } from './storage';

interface Entry {
  controller: StreamController;
  record: { current: (events: NewEvent[]) => Promise<void> };
}

const controllers = new WeakMap<Services, Map<LangCode, Entry>>();

function entryFor(services: Services, lang: LangCode, record: (events: NewEvent[]) => Promise<void>): Entry {
  let byLang = controllers.get(services);
  if (!byLang) {
    byLang = new Map();
    controllers.set(services, byLang);
  }
  let entry = byLang.get(lang);
  if (!entry) {
    const ref = { current: record };
    entry = {
      record: ref,
      controller: new StreamController(
        {
          engine: services.engine,
          tutor: services.tutor,
          content: services.content,
          events: services.events,
          record: (events) => ref.current(events),
          hasRenderer,
          storage: createLocalStreamStorage(),
          onPause: nudgeInstall,
        },
        lang,
      ),
    };
    byLang.set(lang, entry);
  }
  return entry;
}

/** How long to wait for the model list and the speech status before starting without them. */
const ABILITIES_GRACE_MS = 1500;

export interface StreamHandle {
  snapshot: StreamSnapshot;
  controller: StreamController;
  abilities: LearnerAbilities;
  learner: Learner;
  lang: LangCode;
}

export function useStream(): StreamHandle {
  const services = useServices();
  const { lang, hasChosen } = useActiveLang();
  const learner = useLearner();
  const abilities = useAbilities(lang);
  const entry = entryFor(services, lang, learner.record);
  const { controller } = entry;
  entry.record.current = learner.record;

  const [graceOver, setGraceOver] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setGraceOver(true), ABILITIES_GRACE_MS);
    return () => clearTimeout(timer);
  }, []);

  // Capabilities first, so the very first plan is made with them.
  const { hasModel, canListen, canSpeak } = abilities;
  const caps = useRef({ hasModel, canListen, canSpeak });
  caps.current = { hasModel, canListen, canSpeak };
  useEffect(() => {
    controller.setCapabilities({ hasModel, canListen, canSpeak });
  }, [controller, hasModel, canListen, canSpeak]);

  const canStart = hasChosen && learner.ready && !learner.error && learner.lang === lang && (abilities.ready || graceOver);
  useEffect(() => {
    if (!canStart) return;
    controller.setCapabilities(caps.current);
    controller.attach();
    return () => controller.detach();
  }, [controller, canStart]);

  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  return { snapshot, controller, abilities, learner, lang };
}
