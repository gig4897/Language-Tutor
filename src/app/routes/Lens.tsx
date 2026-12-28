/**
 * /lens — the camera. Two modes on one screen: Read (translate text in view) and Name it (what
 * is this called?). Whatever the learner keeps enters the learner model and the stream recycles
 * it (product rule 13). The screen itself lives in features/lens.
 */
import { LensScreen } from '../features/lens/LensScreen';

export default function Lens() {
  return <LensScreen />;
}
