# Tidy Map

Photograph a messy room and get short, ordered tasks that put each thing back in its own home. Pip, the planning agent (and mascot), keeps you coming back with streaks, XP, badges, a weekly league with friends and a daily commit-mode focus session. For teams, Inspections checks hotel rooms, workstations or lab benches against a reference photo.

- **`YOUR-TODO.md`**: what you need to do yourself (detector, keys, evidence, demo prep).
- **`PITCH.md`**: the story, demo script and likely questions for the judges.
- `SPEC.md`: the original brief.

## Run locally

```bash
npm install
npm start
```

Then open http://localhost:3000. `npm start` builds `public/vendor/` (the on-device AI libraries, about 55 MB) and starts the server. After the first build, `npm run dev` starts it without rebuilding.

Without any keys the app still runs: the sample room, storage, streaks, commit mode and the on-device planner all work as a guest. Add keys in a `.env` file (copy `.env.example`) to turn on the Claude planner and accounts.

The camera needs HTTPS on a phone. Use the Vercel preview URL to test on a real device.

## Set up (needs a human)

### 1. Environment variables

Set these in `.env` locally and in Vercel → Project → Settings → Environment Variables. Never put them in code.

| Name | Where to get it |
|---|---|
| `ANTHROPIC_API_KEY` | console.anthropic.com → API keys |
| `SUPABASE_URL` | Supabase → Project Settings → API → Project URL |
| `SUPABASE_ANON_KEY` | same page, `anon` `public` key |
| `SUPABASE_SERVICE_ROLE_KEY` | same page, `service_role` key (server only) |
| `ADMIN_EMAILS` | your email, comma-separated for more than one. Unlocks `/admin` |

### 2. Supabase

1. Create a project, open the SQL editor and run `supabase/schema.sql`.
2. Authentication → URL Configuration:
   - Site URL: `https://<your-project>.vercel.app`
   - Redirect URLs: `https://<your-project>.vercel.app/account`, `https://*-<your-team>.vercel.app/account` (previews) and `http://localhost:3000/account`
3. Authentication → Providers → Google: turn on, and paste the Client ID and secret from Google Cloud.
4. Authentication → Email Templates → Magic Link: include `{{ .Token }}` so the email shows the 6-digit code. The installed app signs in with that code, because a link would open the browser instead of the app.

### 3. Google OAuth (Google Cloud console)

APIs & Services → Credentials → Create OAuth client ID (Web application):
- Authorised JavaScript origins: `https://<your-project>.vercel.app`, `http://localhost:3000`
- Authorised redirect URI: `https://<supabase-ref>.supabase.co/auth/v1/callback`

### 4. Your detector

Train your YOLO model, export it to ONNX and put it at `public/models/best.onnx`. Class names are read from the model's metadata. If they're missing, add `public/models/classes.json` (a JSON list of names). Account → "Export training photos" downloads your corrections as a YOLO dataset for the next round of training.

### 5. Deploy

Import the repo in Vercel. `vercel.json` already sets the build (`npm run build`) and output (`public`). Add the environment variables, deploy, then test on a real phone.

## Commit mode and app blocking

Browsers and installed web apps aren't allowed to lock other apps. Commit mode instead:
- makes a 20-minute (or longer) daily focus session the streak goal,
- times it only while Tidy Map is on screen, and keeps the screen awake,
- walks you through blocking the chosen apps with iPhone Screen Time and a Shortcuts automation (opening a blocked app bounces you to `/commit?from=app`), or Android Digital Wellbeing Focus mode.

Real in-app locking needs a native wrapper: Apple's FamilyControls/ManagedSettings (requires an Apple entitlement) or Android's UsageStats/Accessibility APIs. That fits with the iPhone work.

## Structure

- `public/`: the PWA (vanilla ES modules)
  - `js/app.js` router, sign-in handling · `js/views/*` screens (home, storage, scan, tasks, find, league, commit, inspect, account, admin) · `js/welcome.js` the first-open space intro
  - `js/detector.js` YOLO ONNX · `js/embed.js` CLIP matching · `js/pipeline.js` one scan end to end · `js/planner.js` Claude planner with on-device fallback
  - `js/game.js` XP, levels, streaks, badges, Pip · `js/rewards.js` the reward screen · `js/sync.js` offline-first sync · `js/auth.js` Supabase sign-in
  - `sw.js` offline cache
- `api/`: Vercel functions: `plan` (Pip's agent), `ask` (memory agent), `inspect` (inspection tasks), `identify`, `baseline` (admin), `me`, `config`, `account/delete`, `admin/usage`, `admin/pilot`, `health`. Shared code in `server/lib/` (`agent.js` is the tool-use loop).
- `supabase/schema.sql`: tables, Row Level Security, the friend and leaderboard functions.
- `scripts/build-vendor.mjs`: copies and bundles the browser libraries into `public/vendor/`.

## Design system

Concept: a label maker. Every storage spot gets an embossed coral tape label, and the same coral marks items on the photo, badges, streaks and Pip.
Archivo is the only typeface, varied by width. Weights are 400, 500 and 600.
Colours (navy, sand and coral): sand `#F4ECDF` (background), navy ink `#14213D`, navy `#213A70` (actions), coral `#F07A62` (labels, streaks, Pip), moss `#2A6F4D` (done), brick `#B3352B` (delete).
