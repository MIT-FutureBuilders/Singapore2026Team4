// POST /api/convert: the browser sends the original photo (any format, including
// HEIC/HEIF). We convert it to a resized, orientation-corrected JPEG locally.
// Query: ?kind=storage (768px) or ?kind=room (1280px, default).
const { resizeForAi } = require('./image');

const MAX_BYTES = 50 * 1024 * 1024;
const SIZES = { storage: 768, room: 1280 };

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BYTES) {
        reject(Object.assign(new Error('too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('error', reject);
    req.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

async function handleConvert(req, res, sendJson) {
  try {
    const url = new URL(req.url, 'http://x');
    const kind = url.searchParams.get('kind') === 'storage' ? 'storage' : 'room';
    const buffer = await readBody(req);
    if (!buffer.length) return sendJson(res, 400, { ok: false, error: 'no_image', message: 'No photo was received.' });

    const out = await resizeForAi(buffer, SIZES[kind]);
    res.writeHead(200, {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'no-store',
      'X-Image-Width': String(out.width),
      'X-Image-Height': String(out.height),
    });
    res.end(out.buffer);
  } catch (e) {
    if (e && e.status === 413) return sendJson(res, 413, { ok: false, error: 'too_large', message: 'That photo is too large.' });
    console.error('Convert failed:', e && e.message);
    sendJson(res, 415, { ok: false, error: 'bad_image', message: "Couldn't read that photo. Please use a JPEG, PNG, WebP, HEIC or HEIF image." });
  }
}

module.exports = { handleConvert };
