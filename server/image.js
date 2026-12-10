// Resizes the uploaded photo so its longest side is at most 1500px, then
// re-encodes it as JPEG. Pure JavaScript (jimp), so no native binaries.
// Jimp also applies the EXIF rotation, so phone photos come out upright.
const Jimp = require('jimp');

const MAX_SIDE = 1500;

async function resizeForAi(buffer) {
  const img = await Jimp.read(buffer);
  const { width, height } = img.bitmap;
  if (Math.max(width, height) > MAX_SIDE) {
    if (width >= height) img.resize(MAX_SIDE, Jimp.AUTO);
    else img.resize(Jimp.AUTO, MAX_SIDE);
  }
  img.quality(82);
  const out = await img.getBufferAsync(Jimp.MIME_JPEG);
  return {
    buffer: out,
    width: img.bitmap.width,
    height: img.bitmap.height,
    originalWidth: width,
    originalHeight: height,
  };
}

module.exports = { resizeForAi, MAX_SIDE };
