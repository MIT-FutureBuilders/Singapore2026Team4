// Local dev server: serves public/ and every route in api/ (same files Vercel deploys).
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = join(here, 'public');
const port = Number(process.env.PORT) || 3000;

// Load .env for local development (Vercel sets these in the dashboard).
if (existsSync(join(here, '.env'))) {
  for (const line of readFileSync(join(here, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.onnx': 'application/octet-stream', '.wasm': 'application/wasm',
};

async function api(pathname, req, res) {
  const file = join(here, normalize(pathname).replace(/^(\.\.[/\\])+/, '') + '.js');
  if (!file.startsWith(join(here, 'api')) || !existsSync(file)) { res.writeHead(404).end('{"error":"Not found"}'); return; }
  const mod = await import(pathToFileURL(file).href);
  return mod.default(req, res);
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) return api(url.pathname, req, res);
  let file = join(root, normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, ''));
  try { if ((await stat(file)).isDirectory()) file = join(file, 'index.html'); }
  catch { file = extname(file) ? file : join(root, 'index.html'); } // SPA fallback for routes
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'Cross-Origin-Opener-Policy': 'same-origin' });
    res.end(body);
  } catch { res.writeHead(404).end('Not found'); }
}).listen(port, () => console.log(`Tidy Map running on http://localhost:${port}`));
