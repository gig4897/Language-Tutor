/**
 * Key vault: the learner's API keys, encrypted at rest on this device.
 *
 * A non-extractable AES-GCM key is generated with WebCrypto and kept in IndexedDB (the browser
 * stores the key handle; script can use it but cannot read the key bytes). Each secret is
 * encrypted with a fresh 96-bit IV and bound to its connection id as additional data, so a
 * ciphertext copied onto another record does not decrypt.
 *
 * Secrets are never logged, never placed in a ModelConnection, never synced, and are handed out
 * only to code inside src/llm.
 *
 * What this does and does not protect: it keeps keys out of plain-text storage, backups and
 * anything that reads IndexedDB files. It cannot protect against script running on the app's own
 * origin, which could ask the vault to decrypt — hence the app's strict Content-Security-Policy
 * and no third-party scripts.
 */
import type { LlmStorage } from './storage';

export interface KeyVault {
  put(id: string, secret: string): Promise<void>;
  /** The secret, or undefined when none is stored or it can no longer be decrypted. */
  get(id: string): Promise<string | undefined>;
  has(id: string): Promise<boolean>;
  delete(id: string): Promise<void>;
}

interface SealedSecret {
  v: 1;
  iv: Uint8Array<ArrayBuffer>;
  data: ArrayBuffer;
}

const MASTER_KEY = 'master';

export function createKeyVault(
  storage: LlmStorage,
  cryptoImpl: Crypto | null = globalThis.crypto ?? null,
): KeyVault {
  const subtle = cryptoImpl?.subtle;
  if (!cryptoImpl || !subtle) {
    // No WebCrypto (an insecure context). Never fall back to storing plain text: keep keys for
    // this session only.
    const session = new Map<string, string>();
    return {
      async put(id, secret) {
        session.set(id, secret);
      },
      async get(id) {
        return session.get(id);
      },
      async has(id) {
        return session.has(id);
      },
      async delete(id) {
        session.delete(id);
      },
    };
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let master: Promise<CryptoKey> | undefined;

  const masterKey = () =>
    (master ??= (async () => {
      const existing = await storage.get<CryptoKey>('keys', MASTER_KEY);
      if (existing) return existing;
      const fresh = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
        'encrypt',
        'decrypt',
      ]);
      return storage.setIfAbsent('keys', MASTER_KEY, fresh);
    })().catch((err) => {
      master = undefined;
      throw err;
    }));

  return {
    async put(id, secret) {
      const key = await masterKey();
      const iv = cryptoImpl.getRandomValues(new Uint8Array(12));
      const data = await subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: encoder.encode(id) },
        key,
        encoder.encode(secret),
      );
      const sealed: SealedSecret = { v: 1, iv, data };
      await storage.set('secrets', id, sealed);
    },
    async get(id) {
      const sealed = await storage.get<SealedSecret>('secrets', id);
      if (!sealed) return undefined;
      try {
        const key = await masterKey();
        const plain = await subtle.decrypt(
          { name: 'AES-GCM', iv: sealed.iv, additionalData: encoder.encode(id) },
          key,
          sealed.data,
        );
        return decoder.decode(plain);
      } catch {
        return undefined; // the device key is gone or the record was tampered with
      }
    },
    async has(id) {
      return (await storage.get('secrets', id)) !== undefined;
    },
    async delete(id) {
      await storage.delete('secrets', id);
    },
  };
}
