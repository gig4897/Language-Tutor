/**
 * The character ledger: every character sent to the speech API is counted here BEFORE the
 * request leaves, and the ledger refuses to go past the cap. Characters are counted whether or
 * not the request succeeds, so a failed or retried request is never free in this book.
 *
 * `ledger.json` holds the running totals (and a breakdown by purpose and language);
 * `ledger.log.jsonl` next to it holds one line per request.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export type Purpose = 'probe' | 'pilot' | 'record' | 'retry';

export interface LedgerState {
  cap: number;
  /** Characters sent to text-to-speech so far. */
  characters: number;
  /** Requests made (text-to-speech). */
  requests: number;
  /** Credits the API said it charged for speech (`character-cost` header), where it said. */
  credits: number;
  /** Credits spent on speech-to-text verification (estimated from audio seconds). */
  sttCredits: number;
  sttSeconds: number;
  byPurpose: Record<string, number>;
  byLang: Record<string, number>;
  updatedAt: string;
}

export interface LedgerEntry {
  at: string;
  purpose: Purpose;
  lang: string;
  voice: string;
  model: string;
  characters: number;
  /** Clip key or a short note; never the text of a credential. */
  ref: string;
}

export class CapExceeded extends Error {
  constructor(
    readonly wanted: number,
    readonly spent: number,
    readonly cap: number,
  ) {
    super(`Refusing to send ${wanted} characters: ${spent} of ${cap} already spent.`);
    this.name = 'CapExceeded';
  }
}

/** How the API counts a text: UTF-16 code units, which is never fewer than code points. */
export function countCharacters(text: string): number {
  return text.length;
}

export function emptyLedger(cap: number, now = new Date()): LedgerState {
  return {
    cap,
    characters: 0,
    requests: 0,
    credits: 0,
    sttCredits: 0,
    sttSeconds: 0,
    byPurpose: {},
    byLang: {},
    updatedAt: now.toISOString(),
  };
}

export interface LedgerOptions {
  cap: number;
  /** A tighter limit for one purpose, e.g. the pilot. */
  purposeCaps?: Partial<Record<Purpose, number>>;
  now?: () => Date;
}

export class Ledger {
  private state: LedgerState;
  private readonly now: () => Date;

  constructor(
    private readonly file: string | null,
    private readonly options: LedgerOptions,
  ) {
    this.now = options.now ?? (() => new Date());
    this.state = emptyLedger(options.cap, this.now());
    if (file && existsSync(file)) {
      const stored = JSON.parse(readFileSync(file, 'utf8')) as Partial<LedgerState>;
      this.state = { ...this.state, ...stored, cap: options.cap };
    }
  }

  get snapshot(): LedgerState {
    return structuredClone(this.state);
  }

  get remaining(): number {
    return this.state.cap - this.state.characters;
  }

  /** Would `characters` more fit under the cap (and the purpose's own cap)? */
  canSpend(characters: number, purpose: Purpose): boolean {
    if (this.state.characters + characters > this.state.cap) return false;
    const limit = this.options.purposeCaps?.[purpose];
    return limit === undefined || (this.state.byPurpose[purpose] ?? 0) + characters <= limit;
  }

  /**
   * Count a request that is about to be sent. Throws `CapExceeded` — and counts nothing — if it
   * would pass the cap. The ledger is saved before this returns.
   */
  spend(entry: Omit<LedgerEntry, 'at'>): void {
    const { characters, purpose } = entry;
    if (!Number.isInteger(characters) || characters <= 0) throw new Error('A request must have characters.');
    if (!this.canSpend(characters, purpose)) {
      const limit = this.options.purposeCaps?.[purpose];
      const overPurpose = this.state.characters + characters <= this.state.cap && limit !== undefined;
      throw overPurpose
        ? new CapExceeded(characters, this.state.byPurpose[purpose] ?? 0, limit)
        : new CapExceeded(characters, this.state.characters, this.state.cap);
    }
    this.state.characters += characters;
    this.state.requests += 1;
    this.state.byPurpose[purpose] = (this.state.byPurpose[purpose] ?? 0) + characters;
    this.state.byLang[entry.lang] = (this.state.byLang[entry.lang] ?? 0) + characters;
    this.save();
    if (this.file) appendFileSync(this.logFile(), `${JSON.stringify({ at: this.now().toISOString(), ...entry })}\n`);
  }

  /** Record what the API reported charging for a speech request. */
  charged(credits: number): void {
    if (!Number.isFinite(credits) || credits <= 0) return;
    this.state.credits += credits;
    this.save();
  }

  /** Record speech-to-text use (it draws on the same account, though not on the character cap). */
  transcribed(seconds: number, credits: number): void {
    this.state.sttSeconds = Math.round((this.state.sttSeconds + seconds) * 1000) / 1000;
    this.state.sttCredits = Math.round((this.state.sttCredits + credits) * 1000) / 1000;
    this.save();
  }

  private logFile(): string {
    return (this.file as string).replace(/\.json$/, '.log.jsonl');
  }

  private save(): void {
    this.state.updatedAt = this.now().toISOString();
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(this.state, null, 2)}\n`);
    renameSync(tmp, this.file);
  }
}
