/**
 * Reads and validates the authored files the recorder needs — from a FROZEN commit, not from the
 * working tree. The recorded set and its character budget are agreed for the content as it
 * stands at `CONTENT_COMMIT`; phrases added to `content/` later are not recorded until they
 * have been reviewed and the extra characters agreed. To record newer content, move
 * `CONTENT_COMMIT` to the new commit and `RECORDED_COMMIT` to the one it replaces: the
 * difference between the two is what the next run records (see `lib/delta.ts`).
 *
 * The files are read with `git show <commit>:content/<lang>/<name>.json` (a read-only git
 * command) and kept under .cache/audio/content/<commit>/ so later runs need no git at all.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { AUTHORED_FILES } from '../../../src/contracts/content';
import type { LangCode } from '../../../src/contracts/languages';
import { CACHE_DIR, ROOT } from './config';
import type { AuthoredAudioInput } from './plan';

/** The commit whose content/<lang>/{sounds,script,chunks,checkpoint}.json is the recorded set. */
export const CONTENT_COMMIT = 'f74c02885c6967725ec2225d38fb595e4a9d4311';
/** The commit the round before this one was recorded from (the first recording, 4,927 requests). */
export const RECORDED_COMMIT = 'fbb2572edb17ccaeae8a8152844bf65297222045';

export type ContentReader = (lang: LangCode, name: string) => string;

/** A reader of the authored files as they were at `commit`. */
export function readerAt(commit: string): ContentReader {
  return (lang, name) => {
    const cached = join(CACHE_DIR, 'content', commit, lang, `${name}.json`);
    if (existsSync(cached)) return readFileSync(cached, 'utf8');
    const text = execFileSync('git', ['show', `${commit}:content/${lang}/${name}.json`], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    mkdirSync(dirname(cached), { recursive: true });
    writeFileSync(cached, text);
    return text;
  };
}

/** Reads one authored file as it was at the frozen commit. */
export const frozenReader: ContentReader = readerAt(CONTENT_COMMIT);

export function loadAuthored(lang: LangCode, read: ContentReader = frozenReader): AuthoredAudioInput {
  const raw = (name: string): unknown => JSON.parse(read(lang, name));
  const rawCheckpoint = raw('checkpoint') as { imitation?: Array<Record<string, unknown>> };
  const checkpoint = AUTHORED_FILES.checkpoint.parse(rawCheckpoint);
  return {
    sounds: AUTHORED_FILES.sounds.parse(raw('sounds')),
    script: AUTHORED_FILES.script.parse(raw('script')),
    chunks: AUTHORED_FILES.chunks.parse(raw('chunks')),
    // The schema has no `variety` on imitation sentences, but the Arabic file carries one; keep it.
    checkpoint: {
      imitation: checkpoint.imitation.map((sentence, index) => {
        const variety = rawCheckpoint.imitation?.[index]?.variety;
        return typeof variety === 'string' ? { ...sentence, variety } : sentence;
      }),
    },
  };
}
