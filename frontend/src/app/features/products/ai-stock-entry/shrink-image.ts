/** Server limit per photo (GEMINI_MAX_IMAGE_KB). Phone camera photos are often larger. */
export const MAX_PHOTO_BYTES = 3 * 1024 * 1024;

const MAX_EDGE = 2000;

/** Returns the file unchanged when it fits, otherwise a smaller JPEG copy. */
export async function shrinkImage(file: File): Promise<File> {
  if (file.size <= MAX_PHOTO_BYTES) return file;

  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  if (!blob || blob.size > MAX_PHOTO_BYTES) throw new Error('Photo is too large');
  return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
}
