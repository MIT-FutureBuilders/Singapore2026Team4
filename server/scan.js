// POST /api/scan: resize the photo, ask Claude, validate the JSON reply.
// The API key is read from the config passed in by server.js and is only ever
// sent to api.anthropic.com. It never reaches the browser.
const { cleanSpots, buildSystemPrompt } = require('./prompt');
const { resizeForAi } = require('./image');
const { parseJson, validateResult } = require('./validate');

const API_URL = 'https://api.anthropic.com/v1/messages';
const MAX_BODY_BYTES = 25 * 1024 * 1024; // JSON with a base64 phone photo
const AI_TIMEOUT_MS = 90 * 1000;

class HttpError extends Error {
  constructor(status, code, message, extra) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra || {};
  }
}

// --- Tiny per-IP limit so a stray loop can't burn through API credit --------
const hits = new Map();
function rateLimit(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60 * 1000);
  if (recent.length >= 10) throw new HttpError(429, 'rate_limited', 'Too many scans in a row. Please wait a minute and try again.');
  recent.push(now);
  hits.set(ip, recent);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooBig = false;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) tooBig = true;
      else chunks.push(chunk);
    });
    req.on('error', () => reject(new HttpError(400, 'bad_request', 'The upload was interrupted.')));
    req.on('end', () => {
      if (tooBig) return reject(new HttpError(413, 'too_large', 'That photo is too large. Try a smaller one.'));
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new HttpError(400, 'bad_request', 'The request was not valid JSON.'));
      }
    });
  });
}

function decodeImage(value) {
  if (typeof value !== 'string' || !value) throw new HttpError(400, 'no_image', 'No photo was received.');
  const b64 = value.replace(/^data:[^;]+;base64,/, '');
  const buf = Buffer.from(b64, 'base64');
  if (!buf.length) throw new HttpError(400, 'no_image', 'No photo was received.');
  return buf;
}

async function callClaude(config, system, jpegBase64) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), AI_TIMEOUT_MS);
  let res;
  let text;
  try {
    res = await fetch(API_URL, {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': config.anthropicApiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: config.model,
        max_tokens: 4096,
        system,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpegBase64 } },
              { type: 'text', text: 'Here is the photo of the messy room. Reply with JSON only.' },
            ],
          },
        ],
      }),
    });
    text = await res.text();
  } catch (e) {
    if (e && e.name === 'AbortError') throw new HttpError(504, 'ai_timeout', 'Claude took too long to answer. Please try again.');
    console.error('Claude request failed:', e && e.message);
    throw new HttpError(502, 'ai_unreachable', "Couldn't reach Claude. Check the server's internet connection.");
  } finally {
    clearTimeout(timer);
  }

  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    // handled below
  }

  if (!res.ok) {
    const detail = data && data.error && data.error.message ? data.error.message : '';
    console.error(`Claude API error ${res.status}: ${detail}`);
    if (res.status === 401 || res.status === 403) throw new HttpError(502, 'ai_auth', 'Claude rejected the API key. Check ANTHROPIC_API_KEY on the server.');
    if (res.status === 404) throw new HttpError(502, 'ai_model', `Claude could not find the model "${config.model}".`);
    if (res.status === 429) throw new HttpError(503, 'ai_busy', 'Claude is rate limiting requests right now. Please try again shortly.');
    if (res.status === 529 || res.status >= 500) throw new HttpError(503, 'ai_busy', 'Claude is overloaded right now. Please try again shortly.');
    throw new HttpError(502, 'ai_error', 'Claude returned an error' + (detail ? ': ' + detail : '.'));
  }

  if (!data || !Array.isArray(data.content)) throw new HttpError(502, 'ai_error', 'Claude sent a reply the server could not read.');
  const reply = data.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  return { reply, stopReason: data.stop_reason };
}

async function runScan(req, config) {
  if (!config.anthropicApiKey) {
    throw new HttpError(503, 'no_key', 'The server has no ANTHROPIC_API_KEY set. Add it to .env and restart.');
  }
  rateLimit(req.socket.remoteAddress || 'unknown');

  const body = await readJsonBody(req);
  const spots = cleanSpots(body.spots);
  if (!spots.length) throw new HttpError(400, 'no_spots', 'Add at least one storage spot before scanning.');

  let photo;
  try {
    photo = await resizeForAi(decodeImage(body.image));
  } catch (e) {
    if (e instanceof HttpError) throw e;
    console.error('Image error:', e && e.message);
    throw new HttpError(415, 'bad_image', "Couldn't read that photo. Please use a JPEG or PNG image.");
  }

  const system = buildSystemPrompt(spots);
  const { reply, stopReason } = await callClaude(config, system, photo.buffer.toString('base64'));

  const meta = {
    photo: {
      width: photo.width,
      height: photo.height,
      originalWidth: photo.originalWidth,
      originalHeight: photo.originalHeight,
      kb: Math.round(photo.buffer.length / 1024),
    },
    model: config.model,
  };

  const parsed = parseJson(reply);
  if (parsed.error) {
    const why = stopReason === 'max_tokens' ? 'The reply was cut off before it finished.' : 'The reply was not valid JSON.';
    throw new HttpError(502, 'invalid_json', why + ' Please try again.', { raw: reply, problems: [parsed.error], meta });
  }
  const checked = validateResult(parsed.value, spots.map((s) => s.name));
  if (!checked.ok) {
    throw new HttpError(502, 'invalid_shape', "Claude's reply didn't match the expected format. Please try again.", {
      raw: reply,
      problems: checked.problems,
      meta,
    });
  }
  return { ok: true, result: checked.value, meta };
}

async function handleScan(req, res, config, sendJson) {
  try {
    sendJson(res, 200, await runScan(req, config));
  } catch (e) {
    if (e instanceof HttpError) {
      return sendJson(res, e.status, { ok: false, error: e.code, message: e.message, ...e.extra });
    }
    console.error(e);
    sendJson(res, 500, { ok: false, error: 'server_error', message: 'Something went wrong on the server.' });
  }
}

module.exports = { handleScan };
