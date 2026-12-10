const http = require('http');
const fs = require('fs');
const path = require('path');

// --- Config -----------------------------------------------------------------
// Load .env (if present) without any dependency. Real environment variables win.
function loadEnv() {
  const file = path.join(__dirname, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    const value = m[2].replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
}
loadEnv();

const { handleScan } = require('./server/scan');
const { handleConvert } = require('./server/convert');
const { handleRecognizeStorage } = require('./server/storage-recognize');

const PORT = Number(process.env.PORT) || 3000;
// Bind to all interfaces so phones on the same Wi-Fi/LAN can reach the app.
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');

// AI runs locally through Ollama. No API key or paid service is needed.
const config = {
  ollamaUrl: process.env.OLLAMA_URL || 'http://localhost:11434/api/chat',
  model: process.env.OLLAMA_MODEL || 'qwen3-vl:4b-instruct',
};

// --- Helpers ----------------------------------------------------------------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

function serveStatic(req, res) {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const rel = urlPath === '/' ? 'index.html' : urlPath;
  const file = path.join(PUBLIC_DIR, rel);

  // Block path traversal outside /public
  if (!file.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.readFile(file, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(content);
  });
}

// --- API routes -------------------------------------------------------------
// POST /api/scan calls the local Ollama model using config.ollamaUrl and config.model.
function handleApi(req, res, pathname) {
  if (req.method === 'POST' && pathname === '/api/scan') {
    return handleScan(req, res, config, sendJson);
  }
  if (req.method === 'POST' && pathname === '/api/recognize-storage') {
    return handleRecognizeStorage(req, res, config, sendJson);
  }
  if (req.method === 'POST' && pathname === '/api/convert') {
    return handleConvert(req, res, sendJson);
  }
  if (req.method === 'GET' && pathname === '/api/status') {
    return sendJson(res, 200, { ok: true, aiConfigured: true, model: config.model });
  }
  sendJson(res, 404, { error: 'Unknown API route' });
}

// --- Server -----------------------------------------------------------------
const server = http.createServer((req, res) => {
  try {
    const { pathname } = new URL(req.url, 'http://x');
    if (pathname.startsWith('/api/')) return handleApi(req, res, pathname);
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405);
      return res.end('Method not allowed');
    }
    serveStatic(req, res);
  } catch (e) {
    console.error(e);
    sendJson(res, 500, { error: 'Server error' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Server running on http://localhost:${PORT} (LAN: http://<this-computer-ip>:${PORT})`);
  console.log(`Using local model "${config.model}" at ${config.ollamaUrl}`);
});
