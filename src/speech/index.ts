/**
 * Speech in and out for the seven launch languages, with nothing for the learner to configure.
 *
 *   const speech = createSpeechHub({ modelHub });
 *   const status = await speech.status('bn');        // what is possible right now
 *   await speech.speak('নমস্কার', { lang: 'bn' });     // a recorded clip, a device voice, or the provider's
 *   const session = await speech.listen({ lang: 'bn', onLevel });
 *   const transcript = await session.done;            // or session.stop()
 *   checkIntelligibility(tools, 'bn', target, transcript.text);
 *
 * `speak`, `stop()` and a newer `speak` reject the interrupted promise with a SpeechError whose
 * code is 'aborted'; treat that as normal. `onBoundary` always fires once when audio starts,
 * then per word where the voice reports it. If `status().canListen` is false, offer typing.
 */
export { createSpeechHub, planSpeech } from './hub';
export type {
  AppSpeechHub,
  DetailedSpeechStatus,
  SpeechAttempt,
  SpeechHubDeps,
  SpeechPlan,
  VoiceInventory,
} from './hub';

// Individual providers, for diagnostics and for wiring a custom hub.
export { createDeviceTts, DeviceTts, deviceChunkLimit } from './deviceTts';
export type { DeviceVoiceInfo } from './deviceTts';
export { buildSpeechRequest, createProviderTts, ProviderTts } from './providerTts';
export { createRecordedTts, RecordedTts } from './recordedTts';
export type { RecordedClip } from './recordedTts';
export { CONSENT_KEY, VendorConsent } from './consent';
export type { ConsentAnswer } from './consent';
export {
  buildTranscriptionForm,
  createTranscribeStt,
  ladderFor,
  parseTranscription,
  promptFor,
  TranscribeStt,
} from './transcribeStt';
export { BrowserStt, createBrowserStt } from './browserStt';

// Honest pronunciation feedback.
export { checkIntelligibility, foldForHearing, primeIntelligibility } from './intelligibility';
export type { IntelligibilityOptions, ZhReadings } from './intelligibility';

// Building blocks.
export { browserEnv, detectPlatform } from './env';
export type { PlatformInfo, SpeechEnv } from './env';
export { classifyVoice, localeRank, onlyNetworkVoices, rankVoices } from './voices';
export type { RankedVoice, VoiceQuality } from './voices';
export { chunkText } from './chunk';
export { extensionFor, MIME_CANDIDATES, pickMimeType } from './recorder';
export { TurnDetector } from './turnDetector';
export { HINTS } from './errors';

// Manual on-device test page (mount on a hidden route).
export { SpeechLab } from './SpeechLab';
