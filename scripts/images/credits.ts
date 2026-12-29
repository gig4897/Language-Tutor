/**
 * Regenerate public/media/CREDITS.md from every content/<lang>/images.json.
 *
 *   pnpm exec tsx scripts/images/credits.ts
 */
import { relative } from 'node:path';
import { CREDITS_FILE, REPO_ROOT } from './lib/config';
import { writeCredits } from './lib/credits';

const { changed, total } = writeCredits();
console.log(`${relative(REPO_ROOT, CREDITS_FILE)}: ${total} image(s) credited${changed ? ' (file updated)' : ' (already up to date)'}`);
