import { ImageOff } from 'lucide-react';
import { useState } from 'react';
import type { ImageAsset } from '@/contracts';
import { cn } from '../cn';

export type FigureImage = Pick<ImageAsset, 'file' | 'width' | 'height' | 'alt' | 'caption' | 'author' | 'license' | 'sourceUrl'> &
  Partial<Pick<ImageAsset, 'licenseUrl' | 'place' | 'country'>>;

export interface ImageFigureProps {
  image: FigureImage;
  /** Override the URL (defaults to `/${image.file}`). */
  src?: string;
  /** Crop to a fixed shape, or keep the photo's own proportions. */
  aspect?: 'natural' | '16/9' | '4/3' | '1/1';
  /** Load eagerly — only for the first image on a screen. */
  priority?: boolean;
  /** Hide the caption (the attribution line always stays). */
  hideCaption?: boolean;
  className?: string;
}

const ASPECT = { '16/9': 16 / 9, '4/3': 4 / 3, '1/1': 1 } as const;

/**
 * A photo with its caption and a discreet attribution line. Every image in the app has verified
 * provenance and only illustrates content from the same country — so the credit is not optional.
 */
export function ImageFigure({ image, src, aspect = 'natural', priority = false, hideCaption = false, className }: ImageFigureProps) {
  const [failed, setFailed] = useState(false);
  const ratio = aspect === 'natural' ? image.width / image.height : ASPECT[aspect];
  return (
    <figure className={cn('min-w-0', className)}>
      <div className="relative overflow-hidden rounded-lg bg-sunken" style={{ aspectRatio: String(ratio) }}>
        {failed ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-sm text-muted">
            <ImageOff className="size-6" aria-hidden="true" />
            <span>{image.alt}</span>
          </div>
        ) : (
          <img
            src={src ?? `/${image.file}`}
            alt={image.alt}
            width={image.width}
            height={image.height}
            loading={priority ? 'eager' : 'lazy'}
            decoding="async"
            onError={() => setFailed(true)}
            className="absolute inset-0 size-full object-cover"
          />
        )}
      </div>
      <figcaption className="mt-2">
        {hideCaption ? null : <span className="block text-sm text-ink">{image.caption}</span>}
        <span className="mt-0.5 block text-xs text-subtle">
          Image: {image.author} ·{' '}
          {image.licenseUrl ? (
            <a href={image.licenseUrl} target="_blank" rel="noopener noreferrer license" className="underline decoration-line-strong underline-offset-2 hover:text-ink">
              {image.license}
            </a>
          ) : (
            image.license
          )}{' '}
          ·{' '}
          <a href={image.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline decoration-line-strong underline-offset-2 hover:text-ink">
            Source<span className="sr-only"> (opens in a new tab)</span>
          </a>
        </span>
      </figcaption>
    </figure>
  );
}
