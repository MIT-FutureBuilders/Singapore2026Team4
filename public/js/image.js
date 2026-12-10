// Browser-side image preparation. The browser decodes JPEG, PNG and WebP natively
// and applies EXIF orientation. HEIC/HEIF (and anything the browser cannot decode)
// is uploaded as-is to the local backend, which converts it with heic-decode.
// No external CDNs and no WASM loaded in the browser.
//
// Sizes: storage spot photos use 768px, room photos use 1280px.
export const STORAGE_MAX_SIDE = 768;
export const ROOM_MAX_SIDE = 1280;

// Try the browser's own decoder. Returns a drawable source or null.
async function decodeNative(file) {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return null;
  }
}

function drawToJpeg(src, maxSide, quality) {
  const width = src.width || src.naturalWidth;
  const height = src.height || src.naturalHeight;
  const scale = Math.max(width, height) > maxSide ? maxSide / Math.max(width, height) : 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext('2d').drawImage(src, 0, 0, canvas.width, canvas.height);
  if (src.close) src.close();
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not encode image'))),
      'image/jpeg',
      quality,
    );
  });
}

// Upload the original file to the backend for conversion to JPEG.
// kind: 'storage' or 'room' decides the size limit on the server.
async function convertOnServer(file, kind) {
  const res = await fetch(`/api/convert?kind=${encodeURIComponent(kind)}`, {
    method: 'POST',
    headers: { 'content-type': file.type || 'application/octet-stream' },
    body: file,
  });
  if (!res.ok) throw new Error('Server could not convert this photo');
  return res.blob();
}

// Main entry point. maxSide: STORAGE_MAX_SIDE or ROOM_MAX_SIDE.
export async function prepareImage(file, maxSide = ROOM_MAX_SIDE, quality = 0.85) {
  const kind = maxSide === STORAGE_MAX_SIDE ? 'storage' : 'room';
  const native = await decodeNative(file);
  if (native) return drawToJpeg(native, maxSide, quality);
  // Browser cannot decode it (e.g. HEIC on desktop Chrome/Firefox).
  return convertOnServer(file, kind);
}

// Kept for existing callers: resizeImage(file, maxSide, quality).
export const resizeImage = prepareImage;
