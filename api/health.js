// GET /api/health — confirms the backend is reachable (Vercel function + local server).
export default function handler(req, res) {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify({ ok: true, service: 'tidy-map', time: new Date().toISOString() }));
}
