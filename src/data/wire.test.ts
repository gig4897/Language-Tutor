import { describe, expect, it } from 'vitest';
import { SYNC_MAX_EVENT_BYTES } from '@/contracts/sync-protocol';
import { remoteEvent } from './test-utils';
import { byteLength, checkWireEvent } from './wire';

describe('checkWireEvent', () => {
  it('accepts a normal event and reports its size', () => {
    const event = remoteEvent(1, { note: 'नमस्ते' });
    const check = checkWireEvent(event);
    expect(check).toMatchObject({ ok: true, bytes: byteLength(JSON.stringify(event)) });
  });

  it('rejects a broken envelope', () => {
    expect(checkWireEvent(remoteEvent(1, { id: 'nope' })).ok).toBe(false);
    expect(checkWireEvent(remoteEvent(1, { lang: 'xx' })).ok).toBe(false);
    expect(checkWireEvent(remoteEvent(1, { device: 'short' })).ok).toBe(false);
    expect(checkWireEvent(null).ok).toBe(false);
  });

  it('insists on lower-case ids, which is what the database hands back', () => {
    const upper = remoteEvent(1).id.replace('0000-4000', 'ABCD-4000');
    expect(checkWireEvent(remoteEvent(1, { id: upper }))).toEqual({
      ok: false,
      reason: 'id: must be a lower-case UUID',
    });
  });

  it('counts bytes, not characters, against the size limit', () => {
    const base = remoteEvent(1, { note: '' });
    const room = SYNC_MAX_EVENT_BYTES - byteLength(JSON.stringify(base));
    expect(checkWireEvent({ ...base, note: 'x'.repeat(room) }).ok).toBe(true);
    expect(checkWireEvent({ ...base, note: 'x'.repeat(room + 1) }).ok).toBe(false);
    // 3 bytes each in UTF-8
    expect(checkWireEvent({ ...base, note: '好'.repeat(Math.floor(room / 3)) }).ok).toBe(true);
    expect(checkWireEvent({ ...base, note: '好'.repeat(Math.floor(room / 3) + 1) }).ok).toBe(false);
  });

  it('rejects text the database cannot store, wherever it hides', () => {
    expect(checkWireEvent(remoteEvent(1, { note: 'a\u0000b' })).ok).toBe(false);
    expect(checkWireEvent(remoteEvent(1, { deep: [{ 'k\u0000': 1 }] })).ok).toBe(false);
    expect(checkWireEvent(remoteEvent(1, { said: 'half \ud83d emoji' })).ok).toBe(false);
    // …but not text that merely looks like an escape, nor real emoji.
    expect(checkWireEvent(remoteEvent(1, { note: 'literal \\u0000 and 😀' })).ok).toBe(true);
  });
});
