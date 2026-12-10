// POST /api/recognize-storage: identify a storage location from one photo using the
// local Ollama model. Returns { name, contents, recommended_items, available_capacity }.
// Unknown values are null, never invented.
const { resizeForAi } = require('./image');
const { parseJson } = require('./validate');

const MODEL_OPTIONS = {
  num_ctx: 8192,
  num_predict: 512,
  temperature: 0.1,
};
const KEEP_ALIVE = '15m';
const MAX_BODY_BYTES = 25 * 1024 * 1024;
const AI_TIMEOUT_MS = 180 * 1000;
const STORAGE_MAX_SIDE = 768;

const SYSTEM_PROMPT = [
  'You identify a storage location (drawer, shelf, box, bin, cabinet, closet) from one photo.',
  'Reply with JSON only, exactly this shape:',
  '{"name": string|null, "contents": string[]|null, "recommended_items": string[]|null, "available_capacity": string|null}',
  'Rules:',
  '- "name": a short descriptive label for the spot, e.g. "Left desk drawer". Use null if the location type is unclear.',
  '- "contents": only objects you can clearly see inside. Use null if the inside is not visible. Never guess hidden items.',
  '- "recommended_items": item types that suit this storage type and apparent size. Use null if the size is unknown.',
  '- "available_capacity": a rough free-space description such as "about half full" or "nearly empty". Use null if you cannot judge it. Never give a number you cannot see.',
  'Do not add any text outside the JSON.',
].join('\n');

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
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

const nullableString = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 120) : null);
const nullableList = (v) => {
  if (!Array.isArray(v)) return null;
  const list = v.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().slice(0, 60)).slice(0, 30);
  return list.length ? list : null;
};

function normalize(value) {
  const obj = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return {
    name: nullableString(obj.name),
    contents: nullableList(obj.contents),
    recommended_items: nullableList(obj.recommended_items),
    available_capacity: nullableString(obj.available_capacity),
  };
}

async function callModel(config, jpegBase64) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), AI_TIMEOUT_MS);
  let res;
  let text;
  try {
    res = await fetch(config.ollamaUrl, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: config.model,
        stream: false,
        format: 'json',
        keep_alive: KEEP_ALIVE,
        options: MODEL_OPTIONS,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: 'Identify this storage spot. Reply with JSON only.', images: [jpegBase64] },
        ],
      }),
    });
    text = await res.text();
  } catch (e) {
    if (e && e.name === 'AbortError') throw new HttpError(504, 'ai_timeout', 'The local model took too long. Please try again, or fill in the fields by hand.');
    console.error('Storage recognition request failed:', e && e.message);
    throw new HttpError(502, 'ai_unreachable', "Couldn't reach the local AI. Is Ollama running on this computer? You can fill in the fields by hand.");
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
    const detail = data && data.error ? String(data.error) : '';
    console.error(`Ollama error ${res.status}: ${detail}`);
    if (res.status === 404) throw new HttpError(502, 'ai_model', `The model "${config.model}" is not installed. Run: ollama pull ${config.model}`);
    throw new HttpError(502, 'ai_error', 'The local AI returned an error. You can fill in the fields by hand.');
  }
  if (!data || !data.message || typeof data.message.content !== 'string') {
    throw new HttpError(502, 'ai_error', 'The local AI sent an unreadable reply. You can fill in the fields by hand.');
  }
  return { reply: data.message.content, stopReason: data.done_reason };
}

async function runRecognition(req, config) {
  const body = await readJsonBody(req);
  if (typeof body.image !== 'string' || !body.image) throw new HttpError(400, 'no_image', 'No photo was received.');
  const b64 = body.image.replace(/^data:[^;]+;base64,/, '');

  let photo;
  try {
    photo = await resizeForAi(Buffer.from(b64, 'base64'), STORAGE_MAX_SIDE);
  } catch (e) {
    console.error('Storage image error:', e && e.message);
    throw new HttpError(415, 'bad_image', "Couldn't read that photo. Please try another one.");
  }

  const { reply, stopReason } = await callModel(config, photo.buffer.toString('base64'));
  console.log('[recognize-storage] raw model reply:', reply);

  const parsed = parseJson(reply);
  if (parsed.error) {
    const why = stopReason === 'length' ? 'The reply was cut off.' : 'The reply was not valid JSON.';
    throw new HttpError(502, 'invalid_json', why + ' You can fill in the fields by hand.');
  }
  return { ok: true, result: normalize(parsed.value) };
}

async function handleRecognizeStorage(req, res, config, sendJson) {
  try {
    sendJson(res, 200, await runRecognition(req, config));
  } catch (e) {
    if (e instanceof HttpError) {
      return sendJson(res, e.status, { ok: false, error: e.code, message: e.message });
    }
    console.error(e);
    sendJson(res, 500, { ok: false, error: 'server_error', message: 'Something went wrong on the server.' });
  }
}

module.exports = { handleRecognizeStorage };
