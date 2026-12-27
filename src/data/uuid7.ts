/**
 * UUID version 7: time-ordered ids with a per-generator counter.
 *
 * Replay order is (ts, id). Events appended together usually share a `ts`, so the id has to carry
 * their order: ids from one generator always increase, which keeps "introduced, then reviewed"
 * in that order on every device.
 */

const HEX: string[] = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

export function createUuid7(now: () => number = Date.now): () => string {
  let lastMs = -1;
  let counter = 0;

  return () => {
    const random = crypto.getRandomValues(new Uint8Array(10));
    let ms = Math.max(0, Math.floor(now()));
    if (ms > lastMs) {
      // New millisecond: start the 12-bit counter in its lower half so a burst has room to grow.
      counter = ((random[8]! << 8) | random[9]!) & 0x7ff;
    } else {
      // Same millisecond, or the clock stepped back: keep counting from the last id.
      ms = lastMs;
      counter += 1;
      if (counter > 0xfff) {
        ms += 1;
        counter = 0;
      }
    }
    lastMs = ms;

    const b = new Uint8Array(16);
    b[0] = Math.floor(ms / 2 ** 40) & 0xff;
    b[1] = Math.floor(ms / 2 ** 32) & 0xff;
    b[2] = Math.floor(ms / 2 ** 24) & 0xff;
    b[3] = Math.floor(ms / 2 ** 16) & 0xff;
    b[4] = Math.floor(ms / 2 ** 8) & 0xff;
    b[5] = ms & 0xff;
    b[6] = 0x70 | (counter >> 8); // version 7
    b[7] = counter & 0xff;
    b[8] = 0x80 | (random[0]! & 0x3f); // RFC 4122 variant
    for (let i = 9; i < 16; i++) b[i] = random[i - 8]!;

    let out = '';
    for (let i = 0; i < 16; i++) {
      if (i === 4 || i === 6 || i === 8 || i === 10) out += '-';
      out += HEX[b[i]!];
    }
    return out;
  };
}
