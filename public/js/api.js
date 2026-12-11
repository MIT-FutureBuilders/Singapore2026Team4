// Calls to our own backend. Adds the sign-in token when there is one and a random
// device id (used only for the guest allowance).
import { getToken } from './auth.js';

export function deviceId() {
  let id = localStorage.getItem('tidymap.device');
  if (!id) { id = crypto.randomUUID(); localStorage.setItem('tidymap.device', id); }
  return id;
}

export class ApiError extends Error {
  constructor(message, { status, code, errorId } = {}) { super(message); this.status = status; this.code = code; this.errorId = errorId; }
}

export async function api(path, { method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const token = await getToken().catch(() => null);
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try { res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined }); }
  catch { throw new ApiError('You seem to be offline. Check your connection and try again.', { code: 'offline' }); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status})`, { status: res.status, code: data.code, errorId: data.errorId });
  return data;
}

export const canvasToBase64 = (canvas, q = 0.85) => canvas.toDataURL('image/jpeg', q).split(',')[1];
