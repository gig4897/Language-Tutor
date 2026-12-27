/**
 * A tiny dependency-free PNG encoder for the vision probe: one image, left half one colour and
 * right half another. 8-bit RGB with stored (uncompressed) deflate blocks, so it works the same
 * in every browser and in Node, with no canvas.
 */
export type Rgb = readonly [number, number, number];

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++)
    c = (CRC_TABLE[(c ^ (bytes[i] as number)) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + (bytes[i] as number)) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function u32(value: number): number[] {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const body = new Uint8Array(4 + data.length);
  for (let i = 0; i < 4; i++) body[i] = type.charCodeAt(i);
  body.set(data, 4);
  const out = new Uint8Array(12 + data.length);
  out.set(u32(data.length), 0);
  out.set(body, 4);
  out.set(u32(crc32(body)), 8 + data.length);
  return out;
}

/** zlib stream made of stored blocks (each at most 65535 bytes). */
function zlibStored(raw: Uint8Array): Uint8Array {
  const blocks: number[] = [0x78, 0x01];
  let offset = 0;
  do {
    const size = Math.min(65535, raw.length - offset);
    const last = offset + size >= raw.length ? 1 : 0;
    blocks.push(last, size & 255, size >>> 8, ~size & 255, (~size >>> 8) & 255);
    for (let i = 0; i < size; i++) blocks.push(raw[offset + i] as number);
    offset += size;
  } while (offset < raw.length);
  blocks.push(...u32(adler32(raw)));
  return Uint8Array.from(blocks);
}

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i] as number);
  return btoa(binary);
}

/** PNG bytes for a size×size image split vertically into two flat colours. */
export function twoColorPng(left: Rgb, right: Rgb, size = 64): Uint8Array {
  const stride = 1 + size * 3;
  const raw = new Uint8Array(stride * size);
  for (let y = 0; y < size; y++) {
    const row = y * stride; // filter byte 0 (none) is already there
    for (let x = 0; x < size; x++) {
      const colour = x < size / 2 ? left : right;
      raw.set(colour, row + 1 + x * 3);
    }
  }
  const header = Uint8Array.from([...u32(size), ...u32(size), 8, 2, 0, 0, 0]); // 8-bit, colour type 2 (RGB)
  const parts = [
    Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlibStored(raw)),
    chunk('IEND', new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

export function twoColorPngDataUrl(left: Rgb, right: Rgb, size = 64): string {
  return `data:image/png;base64,${base64(twoColorPng(left, right, size))}`;
}
