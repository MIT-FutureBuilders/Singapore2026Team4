// Small helpers shared by every /api route (Vercel functions and the local server).
import { randomUUID } from 'node:crypto';

export class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}

export function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

export async function readJson(req, limit = 2_000_000) {
  if (req.body && typeof req.body === 'object') return req.body; // Vercel parses JSON for us
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, 'That photo is too large to send. Try again; Tidy Map shrinks it first.', 'too_large');
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
  catch { throw new HttpError(400, 'The request could not be read.', 'bad_json'); }
}

// Wraps a route: method check, JSON errors, and an error id the user can copy for support.
export function route(methods, fn) {
  return async (req, res) => {
    if (!methods.includes(req.method)) return send(res, 405, { error: 'Method not allowed' });
    try {
      await fn(req, res);
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message, code: e.code });
      const id = randomUUID().slice(0, 8);
      console.error(`[${id}]`, e);
      send(res, 500, { error: 'Something went wrong on our side. Try again in a moment.', code: 'server_error', errorId: id });
    }
  };
}

export const env = (k) => (process.env[k] || '').trim();
