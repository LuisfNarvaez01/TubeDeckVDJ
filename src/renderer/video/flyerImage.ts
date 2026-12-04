/** Flyer upload: any JPG/PNG/WebP is scaled to 1080 px on its longer side and saved as JPEG ~80 %. */
export const FLYER_MAX_SIDE = 1080;
export const FLYER_JPEG_QUALITY = 0.8;

export function fitWithin(width: number, height: number, max = FLYER_MAX_SIDE): { w: number; h: number } {
  const longest = Math.max(width, height);
  if (longest <= max) return { w: Math.round(width), h: Math.round(height) };
  const k = max / longest;
  return { w: Math.max(1, Math.round(width * k)), h: Math.max(1, Math.round(height * k)) };
}

const ACCEPTED = /^image\/(jpeg|png|webp)$/;

export async function fileToFlyerDataUrl(file: File): Promise<string> {
  if (!ACCEPTED.test(file.type)) throw new Error('Usa una imagen JPG, PNG o WebP.');
  const bitmap = await createImageBitmap(file);
  try {
    const { w, h } = fitWithin(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No se pudo preparar la imagen.');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', FLYER_JPEG_QUALITY);
  } finally {
    bitmap.close();
  }
}
