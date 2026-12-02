// Browser only (design 5.3.7, D1). A receipt photo is drawn again on a canvas and saved as a JPEG of at most 2400 px on
// its long side, so that it fits the 4 MB cap and loads fast on the organiser's screen. A canvas keeps no EXIF data,
// so the photo's location and device are removed. Whatever fails, the original file is returned and the size check
// that follows decides.
import { RECEIPT_MAX_BYTES } from '@/lib/registration/types';

async function encode(bitmap: ImageBitmap, maxSide: number, quality: number): Promise<Blob | null> {
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff'; // a JPEG has no transparency: transparent parts of a PNG become white, not black
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality));
}

export async function prepareReceipt(file: File): Promise<File> {
  try {
    if (typeof createImageBitmap !== 'function') return file;
    const bitmap = await createImageBitmap(file);
    try {
      let blob = await encode(bitmap, 2400, 0.85);
      if (blob && blob.size > RECEIPT_MAX_BYTES) blob = await encode(bitmap, 1600, 0.8);
      if (!blob || blob.size === 0) return file;
      return new File([blob], 'receipt.jpg', { type: 'image/jpeg' });
    } finally {
      bitmap.close();
    }
  } catch {
    return file;
  }
}
