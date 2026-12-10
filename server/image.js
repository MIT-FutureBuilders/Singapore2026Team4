// Server-side image preparation for the local AI scan. Everything runs on this
// computer. Accepts HEIC, HEIF, JPEG, PNG and WebP, applies the EXIF orientation,
// resizes the longest side and returns a JPEG buffer.
//
// Jimp handles JPEG/PNG/WebP and EXIF rotation (pure JS, no native binaries).
// heic-decode (libheif compiled to WASM) handles HEIC/HEIF.
const Jimp = require('jimp');
const heicDecode = require('heic-decode');

// Room photos are sent to the model at 1280px (storage photos are shrunk in the browser).
const MAX_SIDE = 1280;
const JPEG_QUALITY = 85;

// Detect the container from magic bytes, so a wrong file extension can't mislead us.
function isHeif(buffer) {
  return buffer.length >= 12
    && buffer.toString('ascii', 4, 8) === 'ftyp'
    && ['heic', 'heix', 'mif1', 'msf1', 'heim', 'heis', 'hevc', 'hevx'].includes(buffer.toString('ascii', 8, 12));
}

async function decodeToJimp(buffer) {
  if (isHeif(buffer)) {
    const { width, height, data } = await heicDecode({ buffer });
    return new Jimp({ data: Buffer.from(data), width, height });
  }
  // Jimp reads JPEG, PNG and WebP. Its read() applies EXIF orientation for JPEG.
  return Jimp.read(buffer);
}

async function resizeForAi(buffer, maxSide = MAX_SIDE) {
  const img = await decodeToJimp(buffer);
  const { width, height } = img.bitmap;
  if (Math.max(width, height) > maxSide) {
    if (width >= height) img.resize(maxSide, Jimp.AUTO);
    else img.resize(Jimp.AUTO, maxSide);
  }
  img.quality(JPEG_QUALITY);
  const out = await img.getBufferAsync(Jimp.MIME_JPEG);
  return {
    buffer: out,
    width: img.bitmap.width,
    height: img.bitmap.height,
    originalWidth: width,
    originalHeight: height,
  };
}

module.exports = { resizeForAi, MAX_SIDE, isHeif };
