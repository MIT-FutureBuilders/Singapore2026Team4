# Tidy

Photograph your storage spots once, photograph a messy room later, and get a
step-by-step tidying list (model: `claude-haiku-5-5`).

## Structure

```
server.js        Node backend: serves /public, hosts /api/* routes, holds the API key
public/          Frontend (plain HTML/CSS/JS, mobile first)
  index.html
  style.css
  app.js            Hash router (#/, #/storage, #/storage/new, #/storage/:id)
  js/db.js          Saves storage spots + photos in the browser (IndexedDB)
  js/views/         home, spot list, add/edit form
.env.example     Template for secrets (copy to .env)
```

## Run

1. `cp .env.example .env` and set `ANTHROPIC_API_KEY=...`
   (or export it as a real environment variable).
2. `npm start` then open http://localhost:3000.

To try it on a phone, connect it to the same Wi-Fi and open `http://<your-computer-ip>:3000`.
Note: camera access in browsers (later feature) needs HTTPS except on `localhost`.

## API key safety

The key is read only in `server.js` from `process.env`. The browser only ever
calls `/api/...`; `/api/status` reports `aiConfigured: true/false`, never the key.
`.env` is in `.gitignore`.
