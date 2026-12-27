import { describe, expect, it } from 'vitest';
import { createIndexedDbStorage, createMemoryStorage, openLlmStorage } from './storage';
import type { LlmStorage } from './storage';
import { createKeyVault } from './vault';

let counter = 0;
const freshDb = () => `vault-test-${Date.now()}-${counter++}`;

function bytesOf(value: unknown): Uint8Array {
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value))
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return new Uint8Array();
}

function containsText(haystack: Uint8Array, needle: string): boolean {
  return Array.from(haystack, (b) => String.fromCharCode(b))
    .join('')
    .includes(needle);
}

describe.each([
  ['IndexedDB', () => createIndexedDbStorage(freshDb())],
  ['memory', () => createMemoryStorage()],
] as [string, () => LlmStorage][])('key vault on %s storage', (_name, makeStorage) => {
  it('round-trips a secret', async () => {
    const vault = createKeyVault(makeStorage());
    await vault.put('conn-1', 'sk-live-ABC123-ñ-密钥');
    expect(await vault.get('conn-1')).toBe('sk-live-ABC123-ñ-密钥');
    expect(await vault.has('conn-1')).toBe(true);
    expect(await vault.get('other')).toBeUndefined();
    expect(await vault.has('other')).toBe(false);
  });

  it('stores ciphertext, not the secret', async () => {
    const storage = makeStorage();
    const vault = createKeyVault(storage);
    await vault.put('conn-1', 'sk-live-ABC123');
    const sealed = await storage.get<{ v: number; iv: Uint8Array; data: ArrayBuffer }>(
      'secrets',
      'conn-1',
    );
    expect(sealed!.v).toBe(1);
    expect(bytesOf(sealed!.iv)).toHaveLength(12);
    expect(containsText(bytesOf(sealed!.data), 'sk-live')).toBe(false);
    expect(bytesOf(sealed!.data).length).toBe('sk-live-ABC123'.length + 16); // + GCM tag
  });

  it('uses a non-extractable AES-GCM device key', async () => {
    const storage = makeStorage();
    const vault = createKeyVault(storage);
    await vault.put('conn-1', 'secret');
    const key = await storage.get<CryptoKey>('keys', 'master');
    expect(key!.extractable).toBe(false);
    expect(key!.algorithm.name).toBe('AES-GCM');
    await expect(crypto.subtle.exportKey('raw', key!)).rejects.toThrow();
  });

  it('uses a fresh IV for every write', async () => {
    const storage = makeStorage();
    const vault = createKeyVault(storage);
    await vault.put('a', 'same');
    const first = bytesOf((await storage.get<{ iv: Uint8Array }>('secrets', 'a'))!.iv).join(',');
    await vault.put('a', 'same');
    const second = bytesOf((await storage.get<{ iv: Uint8Array }>('secrets', 'a'))!.iv).join(',');
    expect(first).not.toBe(second);
  });

  it('binds a ciphertext to its connection id', async () => {
    const storage = makeStorage();
    const vault = createKeyVault(storage);
    await vault.put('a', 'secret-a');
    await storage.set('secrets', 'b', await storage.get('secrets', 'a'));
    expect(await vault.get('b')).toBeUndefined();
    expect(await vault.get('a')).toBe('secret-a');
  });

  it('deletes a secret', async () => {
    const vault = createKeyVault(makeStorage());
    await vault.put('a', 'secret');
    await vault.delete('a');
    expect(await vault.get('a')).toBeUndefined();
    expect(await vault.has('a')).toBe(false);
  });

  it('a second vault on the same storage can read what the first wrote', async () => {
    const storage = makeStorage();
    await createKeyVault(storage).put('a', 'kept');
    expect(await createKeyVault(storage).get('a')).toBe('kept');
  });
});

describe('key vault persistence', () => {
  it('reads a secret back through a newly opened IndexedDB database', async () => {
    const name = freshDb();
    await createKeyVault(createIndexedDbStorage(name)).put('a', 'kept-across-reloads');
    expect(await createKeyVault(openLlmStorage(name)).get('a')).toBe('kept-across-reloads');
  });

  it('two vaults racing to create the device key end up sharing one', async () => {
    const name = freshDb();
    const one = createKeyVault(createIndexedDbStorage(name));
    const two = createKeyVault(createIndexedDbStorage(name));
    await Promise.all([one.put('a', 'from-one'), two.put('b', 'from-two')]);
    expect(await two.get('a')).toBe('from-one');
    expect(await one.get('b')).toBe('from-two');
  });

  it('keeps secrets in memory only, never in plain storage, when WebCrypto is unavailable', async () => {
    const storage = createMemoryStorage();
    const vault = createKeyVault(storage, null);
    await vault.put('a', 'secret');
    expect(await vault.get('a')).toBe('secret');
    expect(await storage.all('secrets')).toEqual([]);
    expect(await createKeyVault(storage, null).get('a')).toBeUndefined();
  });
});
