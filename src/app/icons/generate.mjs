// Generates the PWA icons from the thread mark. Run: node src/app/icons/generate.mjs
// Output: public/favicon.svg, public/apple-touch-icon.png, public/icons/{icon,maskable}-{192,512}.png
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const out = (...parts) => resolve(root, 'public', ...parts);

// Keep in step with THREAD_PATH in src/ui/brand/ThreadMark.tsx (64 × 64 box).
const THREAD = 'M11 43c7.5 0 8.5-17 16.5-17s6.5 12 13.5 12 8-18 14-20';
const TEAL = '#0e5f56';
const PAPER = '#fbf7f0';
const SAFFRON = '#f0b55e';

/** scale: how much of the canvas the 64-box mark occupies (1 = edge to edge). radius: corner radius in 64-box units, 0 = full bleed. */
function svg({ scale = 1, radius = 16 } = {}) {
  const inset = (64 - 64 * scale) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="${radius}" fill="${TEAL}"/>
  <g transform="translate(${inset} ${inset}) scale(${scale})">
    <path d="${THREAD}" fill="none" stroke="${PAPER}" stroke-width="4.25" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="55" cy="18" r="4.5" fill="${SAFFRON}"/>
  </g>
</svg>`;
}

async function png(file, size, options) {
  await sharp(Buffer.from(svg(options)), { density: 72 * (size / 64) * 2 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toFile(file);
  console.log('wrote', file);
}

await mkdir(out('icons'), { recursive: true });
await writeFile(out('favicon.svg'), svg({ scale: 1, radius: 14 }) + '\n');
console.log('wrote', out('favicon.svg'));
// "any" icons: the rounded tile on a transparent canvas.
await png(out('icons', 'icon-192.png'), 192, { scale: 1, radius: 14 });
await png(out('icons', 'icon-512.png'), 512, { scale: 1, radius: 14 });
// Maskable: full bleed, with the mark inside the central safe zone (80 % circle).
await png(out('icons', 'maskable-192.png'), 192, { scale: 0.68, radius: 0 });
await png(out('icons', 'maskable-512.png'), 512, { scale: 0.68, radius: 0 });
// iOS masks the corners itself and does not allow transparency.
await png(out('apple-touch-icon.png'), 180, { scale: 0.82, radius: 0 });
