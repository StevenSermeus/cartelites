import fallbackLogo from '../../../../branding/logo.png';
import { brand } from '../brand';
import { API } from '../realtime';
import type { LabelLogo } from './labelLayout';

/** Site logo in pure black and white for a thermal printer, keeping its original proportions. */
export function siteLogoSource() {
  const configured = brand.logo;
  if (configured === '/branding/logo.png') return fallbackLogo;
  return configured.startsWith('/branding/') ? new URL(configured, new URL(API, window.location.origin).origin).href : configured;
}

let cached: Promise<LabelLogo | null> | undefined;
export function monochromeLogo(source = siteLogoSource()): Promise<LabelLogo | null> {
  cached ??= new Promise<LabelLogo | null>(resolve => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      try {
        if (!image.naturalWidth || !image.naturalHeight) return resolve(null);
        // About 600 dpi across a 12 mm wide logo; enough detail without a heavy print job.
        const width = Math.min(image.naturalWidth, 300), height = Math.round(width * image.naturalHeight / image.naturalWidth);
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) return resolve(null);
        context.drawImage(image, 0, 0, width, height);
        const pixels = context.getImageData(0, 0, width, height);
        const data = pixels.data;
        for (let index = 0; index < data.length; index += 4) {
          const luminance = (0.2126 * data[index] + 0.7152 * data[index + 1] + 0.0722 * data[index + 2]) / 255;
          const ink = data[index + 3] >= 128 && luminance < 0.55;
          data[index] = data[index + 1] = data[index + 2] = ink ? 0 : 255;
          data[index + 3] = 255;
        }
        context.putImageData(pixels, 0, 0);
        resolve({ href: canvas.toDataURL('image/png'), aspectRatio: image.naturalWidth / image.naturalHeight });
      } catch {
        resolve(null);
      }
    };
    image.onerror = () => resolve(null);
    image.src = source;
  });
  return cached;
}
