import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CapExceeded, countCharacters, Ledger } from './lib/ledger';

const entry = (characters: number, purpose: 'pilot' | 'record' | 'retry' = 'record', lang = 'es') => ({
  purpose,
  lang,
  voice: 'v',
  model: 'm',
  characters,
  ref: 'k-0',
});
const tempFile = () => join(mkdtempSync(join(tmpdir(), 'ledger-')), 'ledger.json');

describe('the character ledger', () => {
  it('counts every character it is told about, by purpose and by language', () => {
    const ledger = new Ledger(null, { cap: 100 });
    ledger.spend(entry(10));
    ledger.spend(entry(5, 'retry', 'zh'));
    expect(ledger.snapshot).toMatchObject({ characters: 15, requests: 2, byPurpose: { record: 10, retry: 5 }, byLang: { es: 10, zh: 5 } });
    expect(ledger.remaining).toBe(85);
  });

  it('refuses to pass the cap — and counts nothing for the refused request', () => {
    const ledger = new Ledger(null, { cap: 20 });
    ledger.spend(entry(15));
    expect(ledger.canSpend(6, 'record')).toBe(false);
    expect(() => ledger.spend(entry(6))).toThrow(CapExceeded);
    expect(ledger.snapshot.characters).toBe(15);
    ledger.spend(entry(5)); // exactly to the cap is allowed
    expect(ledger.remaining).toBe(0);
    expect(() => ledger.spend(entry(1))).toThrow(/20 of 20/);
  });

  it('holds the pilot to its own smaller limit', () => {
    const ledger = new Ledger(null, { cap: 1000, purposeCaps: { pilot: 30 } });
    ledger.spend(entry(25, 'pilot'));
    expect(() => ledger.spend(entry(10, 'pilot'))).toThrow(CapExceeded);
    ledger.spend(entry(500)); // other work is only bound by the overall cap
    expect(ledger.snapshot.byPurpose).toEqual({ pilot: 25, record: 500 });
  });

  it('rejects a request with no characters', () => {
    const ledger = new Ledger(null, { cap: 10 });
    expect(() => ledger.spend(entry(0))).toThrow();
    expect(() => ledger.spend(entry(1.5))).toThrow();
  });

  it('saves before returning, logs one line per request, and picks up where it left off', () => {
    const file = tempFile();
    const first = new Ledger(file, { cap: 50, now: () => new Date('2026-12-28T00:00:00Z') });
    first.spend(entry(20));
    first.spend(entry(10, 'retry'));
    first.charged(12);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ cap: 50, characters: 30, requests: 2, credits: 12 });
    const lines = readFileSync(file.replace(/\.json$/, '.log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatchObject({ purpose: 'retry', characters: 10, ref: 'k-0', at: '2026-12-28T00:00:00.000Z' });

    const second = new Ledger(file, { cap: 50 });
    expect(second.snapshot.characters).toBe(30);
    expect(() => second.spend(entry(21))).toThrow(CapExceeded);
    second.spend(entry(20));
    expect(new Ledger(file, { cap: 50 }).remaining).toBe(0);
  });

  it('takes the cap from the code, not from an edited file', () => {
    const file = tempFile();
    writeFileSync(file, JSON.stringify({ cap: 999_999, characters: 40 }));
    const ledger = new Ledger(file, { cap: 50 });
    expect(ledger.snapshot.cap).toBe(50);
    expect(() => ledger.spend(entry(11))).toThrow(CapExceeded);
  });

  it('books speech-to-text separately from the characters', () => {
    const ledger = new Ledger(null, { cap: 10 });
    ledger.transcribed(2.5, 2);
    ledger.transcribed(1.25, 1);
    expect(ledger.snapshot).toMatchObject({ characters: 0, sttSeconds: 3.75, sttCredits: 3 });
  });

  it('writes nothing when it has no file', () => {
    const ledger = new Ledger(null, { cap: 10 });
    ledger.spend(entry(1));
    expect(existsSync('null')).toBe(false);
  });

  it('counts characters as UTF-16 units, never fewer than the service would', () => {
    expect(countCharacters('perro')).toBe(5);
    expect(countCharacters('كَلْب')).toBe(5);
    expect(countCharacters('नमस्ते')).toBe(6);
    expect(countCharacters('😀')).toBe(2);
  });
});
