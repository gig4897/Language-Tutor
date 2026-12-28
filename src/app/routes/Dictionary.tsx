/**
 * /dictionary — search as you type, open a word, add it to your words. Looking a word up is a
 * real-world encounter: it enters the learner model and the stream recycles it (product rule 13).
 * The screen itself lives in features/dictionary.
 */
import { DictionaryScreen } from '../features/dictionary/DictionaryScreen';

export default function Dictionary() {
  return <DictionaryScreen />;
}
