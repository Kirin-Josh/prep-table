/**
 * A picture as a JPEG of at most `maxEdge` pixels: smaller to send, and without the photo's hidden details
 * (place, device). Null when the browser can't open it.
 */
export async function toJpeg(file: Blob, maxEdge: number): Promise<Blob | null> {
  let bitmap: ImageBitmap;
  try {
    // HEIC opens only where the browser can decode it (Safari); elsewhere this throws.
    bitmap = await createImageBitmap(file);
  } catch {
    return null;
  }
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  if (!g) return null;
  g.fillStyle = "#fff"; // transparent PNGs would turn black as JPEG
  g.fillRect(0, 0, w, h);
  g.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return new Promise((ok) => canvas.toBlob(ok, "image/jpeg", 0.8));
}
