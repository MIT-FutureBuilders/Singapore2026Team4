# Tidy Map — Build Spec

## Problem
When a room is messy, people often don't tidy because they don't know where to start, and every item they pick up forces a small "where does this go?" decision. That leads to stalling, half-finished tidying and lost belongings. Existing AI cleaning apps give generic checklists ("clear the desk") and don't know the user's own storage spots.

## Solution
Users register their storage spots once. After that, they photograph a messy room and the app recognises each item, matches it to its home, and turns the mess into short, ordered tasks with quick wins first ("Put the 3 books on the shelf by the window"). An after photo confirms what's done, corrections make it smarter, and item memory answers "Where's my charger?". Faces are blurred and item detection runs on the phone, so photos stay private.

## Platform and stack
- Mobile-first web app, installable as a PWA (manifest, icon, full-screen, service worker caching app shell and model files).
- Existing project: Node backend (`server.js`, `server/`), frontend in `public/`. Keep this structure unless there's a strong reason to change it.
- Deploy to Vercel (backend routes as serverless functions). Must run on HTTPS so the phone camera works in Safari (iOS) and Chrome (Android).
- Secrets only in environment variables, never in code or the frontend: `ANTHROPIC_API_KEY`, Supabase URL/keys.

## AI pipeline (per scan)
All steps up to 5 run in the browser.
1. **Photo checks** — reject blurry or too-dark photos with a retake tip.
2. **Resize** to ~1500px longest side on a canvas.
3. **Face blurring** — MediaPipe Face Detector (`@mediapipe/tasks-vision`). Expand each face box 30%, heavily pixelate. Preview screen ("We blurred 2 faces") with manual tap-and-drag blur + undo. If the model fails to load, allow manual blur only. Exporting from canvas also strips EXIF/GPS.
4. **Item detection** — YOLO model in ONNX via ONNX Runtime Web (WebGPU, fall back to WASM). Model file: `public/models/best.onnx`. **Currently a temporary pretrained YOLO11n COCO model (standard 80 COCO classes);** it will be replaced by a custom model fine-tuned on messy-room photos, so read class names from model metadata with a configurable fallback list.
5. **Storage matching** — CLIP via transformers.js. Embed each storage spot (photo + text description) and each detected item crop (image + label text); match by similarity. Below an adjustable threshold → "Needs a home". Check the user's saved corrections first (step 9).
6. **Fallback for uncertain items** — for low-confidence detections, send only that blurred crop to `claude-haiku-5-5` to identify it; if still low confidence, retry with `claude-sonnet-5-5`.
7. **Task planner** — send `claude-haiku-5-5` a text-only JSON list of items, matched spots, confidences and the user's time limit (no photo). It returns ordered tasks in JSON (prompt below).
8. **Before/after check** — "Check my work": user takes an after photo; run the detector on-device only and compare with the before items. Show "9 of 11 items put away" and highlight remaining items.
9. **Learning from corrections** — when a user changes an item's spot, save the crop embedding + correct spot and use it in future matching. When they correct a label, save the crop + label to a training-examples list exportable in YOLO format.

### Planner system prompt
```
You are Tidy Map, a friendly tidying assistant. You receive a JSON list of items detected in a messy room, each with a count, its matched storage spot (or null), and a confidence level, plus the user's time limit.

Turn them into a short, ordered task list:
- Start with quick, easy wins to build momentum.
- Group items going to the same spot into one task.
- Put items with no spot last, as "Needs a home".
- Each task should take under 2 minutes; fit the time limit.
- Write each task as one short, specific instruction, e.g. "Put the 3 books on the shelf by the window."
- Only use items and spots from the input. Never invent items.

Reply with JSON only:
{"tasks":[{"step":1,"instruction":"string","item_ids":["string"]}],"needs_a_home":["item_id"]}
```
Validate the JSON; show a clear error if invalid.

## Features and screens
- **Home:** "Set up my storage", "Scan my room", "Where's my…?" search.
- **Storage setup:** per spot — photo, name, room, what belongs there. List with edit/delete.
- **Scan flow:** camera → checks → face-blur preview → processing → task screen.
- **Task screen:** one task at a time in large text, Done/Skip, progress ("Task 3 of 8"), photo with the current items' boxes highlighted, "This is wrong" correction button, celebration at the end, "Check my work" button.
- **Item memory:** each completed task saves item label, crop embedding, spot and date (on device). "Where's my…?" uses CLIP text search to answer with the spot, date and crop image.
- **Evaluation page (admin only):** upload test photos with ground truth (items + correct spots), run any pipeline (Baseline Haiku, Detector, Detector + Embeddings, Hybrid), see per-photo and overall metrics — items found/missed/wrong, correct matches, time per scan, cost per scan, how often data went to the API, faces detected — save named runs, compare side by side with table + bar charts, export CSV. Keep the original "photo straight to Haiku" pipeline as the baseline.

## Accounts (Supabase)
- Supabase Auth: "Continue with Google" and email magic link. Persistent sessions, including the installed PWA.
- "Continue as guest": everything on device, 3 scans/day per device. On sign-in, offer to move guest data into the account.
- Sync to Supabase: storage spots (text), task history, corrections, settings. Offline-first with sync on reconnect.
- Never store room photos on the server. Storage photos, crops and embeddings stay on device unless the user turns on "Sync my storage photos and item memory" (off by default).
- Row Level Security so users only access their own rows.
- Account page: email + sign-in method, Sign out, Download my data (JSON), Delete my account (confirmation; deletes server and device data).

## Security, privacy and cost
- All backend routes that call Claude require a valid session (except the guest allowance). Admin/evaluation pages restricted to the owner's email, checked on the backend.
- Limit 20 scans/user/day with a friendly message.
- Delete any uploaded image immediately after the API responds.
- One-time consent screen before the first scan: what is sent (blurred crops/text only) to Anthropic's API, not used for training, deleted by Anthropic within ~30 days. Link to privacy policy page. Camera tip: "Keep people, documents and screens out of the photo."
- Log tokens per request; admin page shows scans, tokens, estimated cost (Haiku $0.10/$0.50, Sonnet $2/$10 per million input/output tokens).

## Build order
Build in small steps and test on a phone after each. Keep the app working at every step.
1. PWA + Vercel deploy + camera on HTTPS
2. Evaluation page and baseline pipeline
3. Face blurring and photo checks
4. Detector (ONNX)
5. Embedding matching
6. Planner (text-only) and fallback
7. Task screen, corrections, item memory, before/after check
8. Accounts, sync, security rules, account page, consent/privacy updates
9. Cost limits and comparison report

## Needs a human (tell me when you reach these)
- Adding API keys and Supabase/Google OAuth settings (give exact redirect URLs for preview and Vercel).
- Testing on a real phone.
- Collecting and labelling photos, running the training notebook in Colab, and replacing `best.onnx` + class names.
