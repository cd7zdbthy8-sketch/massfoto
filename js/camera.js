export function fitSize(width, height, max = 2000) {
  const f = Math.min(1, max / Math.max(width, height));
  return { width: Math.round(width * f), height: Math.round(height * f) };
}

// Foto richtig herum drehen, verkleinern und als JPEG zurückgeben.
export async function importPhoto(file) {
  let bitmap;
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw new Error('Dieses Foto kann nicht gelesen werden.'); }
  const size = fitSize(bitmap.width, bitmap.height);
  const canvas = new OffscreenCanvas(size.width, size.height);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, size.width, size.height);
  bitmap.close();
  return { blob: await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 }), ...size };
}
