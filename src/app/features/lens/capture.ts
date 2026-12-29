/**
 * Turning what the camera sees (or a chosen photo) into the image that is sent to the model:
 * a JPEG no larger than 1280 px on its long edge. Smaller uploads are faster on a phone
 * connection and cheaper on a metered model; the text on a sign or menu is still legible.
 */

/** Long edge of the image sent to the model, in pixels. */
export const LENS_MAX_EDGE = 1280;
const JPEG_QUALITY = 0.85;

export interface Size {
  width: number;
  height: number;
}

export interface Region extends Size {
  x: number;
  y: number;
}

/** Scale a size down (never up) so its long edge is at most `maxEdge`. */
export function fitWithin(width: number, height: number, maxEdge = LENS_MAX_EDGE): Size {
  const long = Math.max(width, height);
  if (!(long > 0)) return { width: 0, height: 0 };
  const scale = Math.min(1, maxEdge / long);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * The part of a video frame that is actually on screen when the video fills its box with
 * `object-fit: cover` — so the picture that is sent is the picture the learner framed.
 */
export function visibleRegion(frame: Size, box: Size): Region {
  if (!(frame.width > 0) || !(frame.height > 0)) return { x: 0, y: 0, width: 0, height: 0 };
  if (!(box.width > 0) || !(box.height > 0)) return { x: 0, y: 0, width: frame.width, height: frame.height };
  const scale = Math.max(box.width / frame.width, box.height / frame.height);
  const width = Math.min(frame.width, box.width / scale);
  const height = Math.min(frame.height, box.height / scale);
  return { x: (frame.width - width) / 2, y: (frame.height - height) / 2, width, height };
}

function draw(source: CanvasImageSource, region: Region): string {
  const size = fitWithin(region.width, region.height);
  if (size.width === 0 || size.height === 0) throw new Error('There is no picture to read yet.');
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser could not prepare the picture.');
  context.drawImage(source, region.x, region.y, region.width, region.height, 0, 0, size.width, size.height);
  return canvas.toDataURL('image/jpeg', JPEG_QUALITY);
}

/** Grab the visible part of the live camera view. */
export function frameToJpeg(video: HTMLVideoElement): string {
  const frame = { width: video.videoWidth, height: video.videoHeight };
  const box = { width: video.clientWidth, height: video.clientHeight };
  return draw(video, visibleRegion(frame, box));
}

/** Decode a chosen photo (honouring its EXIF rotation) and shrink it. */
export async function fileToJpeg(file: Blob): Promise<string> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      try {
        return draw(bitmap, { x: 0, y: 0, width: bitmap.width, height: bitmap.height });
      } finally {
        bitmap.close();
      }
    } catch {
      // Some formats (HEIC on older browsers) only decode through an <img>; try that next.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('That file could not be opened as a picture.'));
      image.src = url;
    });
    return draw(image, { x: 0, y: 0, width: image.naturalWidth, height: image.naturalHeight });
  } finally {
    URL.revokeObjectURL(url);
  }
}
