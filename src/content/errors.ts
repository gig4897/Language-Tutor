import type { LangCode } from '@/contracts/languages';

/**
 * Why a pack could not be read:
 *  - `missing`  the file does not exist (not built yet, or not shipped for this language)
 *  - `network`  the request failed or the server answered with an error; worth retrying
 *  - `invalid`  the file exists but is not shaped like the pack it should be
 */
export type ContentErrorCode = 'missing' | 'network' | 'invalid';

export class ContentError extends Error {
  override readonly name = 'ContentError';
  readonly code: ContentErrorCode;
  readonly lang: LangCode;
  /** Which pack: 'lexicon', 'manifest', 'checkpoint', 'dict/12', 'grammar' … */
  readonly resource: string;

  constructor(code: ContentErrorCode, lang: LangCode, resource: string, message?: string, options?: { cause?: unknown }) {
    super(message ?? `Content pack "${resource}" for "${lang}" is ${code === 'network' ? 'unreachable' : code}`, options);
    this.code = code;
    this.lang = lang;
    this.resource = resource;
  }
}

export function isContentError(error: unknown): error is ContentError {
  return error instanceof ContentError;
}
