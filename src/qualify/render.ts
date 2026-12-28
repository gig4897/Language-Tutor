/**
 * Browser text renderer for the vision section: draws a line of text on a white card with a
 * canvas and returns it as a PNG data URL. (The command-line runner uses its own renderer.)
 */
import { LANGUAGES } from '@/contracts/languages';
import type { LangCode } from '@/contracts/languages';

const FONT_STACK = '"Noto Sans", "Noto Sans Devanagari", "Noto Sans Bengali", "Noto Naskh Arabic", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';

export function createCanvasRenderer(): ((text: string, lang: LangCode) => Promise<string>) | undefined {
  const hasOffscreen = typeof OffscreenCanvas !== 'undefined';
  if (!hasOffscreen && typeof document === 'undefined') return undefined;
  return async (text, lang) => {
    const width = 640;
    const height = 160;
    const canvas: OffscreenCanvas | HTMLCanvasElement = hasOffscreen ? new OffscreenCanvas(width, height) : Object.assign(document.createElement('canvas'), { width, height });
    const g = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!g) throw new Error('No 2D canvas is available to draw the test image.');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, width, height);
    g.fillStyle = '#111111';
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    g.direction = LANGUAGES[lang].dir;
    let size = 40;
    do {
      g.font = `${size}px ${FONT_STACK}`;
      size -= 2;
    } while (g.measureText(text).width > width - 40 && size > 14);
    g.fillText(text, width / 2, height / 2);
    if ('convertToBlob' in canvas) {
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return `data:image/png;base64,${btoa(binary)}`;
    }
    return canvas.toDataURL('image/png');
  };
}
