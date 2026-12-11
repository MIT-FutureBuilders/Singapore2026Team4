# What you need to do (Claude can't do these)

In order of importance for the pitch. Each one says what, why and how.

## 1. Get a real detector working today (30 minutes, free)

**Why:** without `public/models/best.onnx`, real photos can't be scanned. Only the sample room and the sample hotel inspection work. A live demo on a real room is your strongest moment.

**Fastest route: a pretrained model.** It already recognises everyday objects like cup, book, bottle, phone, laptop, backpack, remote and scissors. Tidy Map falls back to these class names automatically.

1. Open https://colab.research.google.com and start a new notebook.
2. Run these two cells:
   ```
   !pip install ultralytics
   ```
   ```
   from ultralytics import YOLO
   YOLO("yolo11n.pt").export(format="onnx", imgsz=640, opset=17, simplify=True)
   ```
3. Download `yolo11n.onnx` from the files panel on the left, rename it to `best.onnx`, and put it in `public/models/`.
4. Commit and push it. It's about 10 MB.

## 2. Train your own detector (before the final pitch, 1 to 2 days)

**Why:** the pretrained model doesn't know clothes, towels, chargers or shoes. A model trained on your own messy-room photos is a real ML contribution the judges will ask about.

1. Take 300 or more photos of messy rooms: yours and friends'. Use different light, angles and rooms. Faces will be blurred by the app, but avoid them anyway.
2. Pick 15 to 25 classes, for example: charger, cable, mug, cup, plate, bottle, book, notebook, clothes, towel, shoes, bag, headphones, remote, pen, laptop, phone, toy, box.
3. Label bounding boxes in **Roboflow** (free, in the browser), then export as **YOLO** format.
4. In Colab, with Runtime → Change runtime type → GPU:
   ```
   !pip install ultralytics
   ```
   ```
   from ultralytics import YOLO
   model = YOLO("yolo11n.pt")
   model.train(data="/content/your-dataset/data.yaml", imgsz=640, epochs=100)
   YOLO("runs/detect/train/weights/best.pt").export(format="onnx", imgsz=640, opset=17, simplify=True)
   ```
5. Replace `public/models/best.onnx`. The class names travel inside the file.
6. Later, Account → "Export training photos" downloads users' corrections as extra YOLO training data.

## 3. Keys, accounts and deployment (1 hour)

Follow `README.md` → "Set up". In short:

1. **Anthropic API key** (console.anthropic.com). This turns on Pip's agent. Put $5 of credit on it; each plan costs a fraction of a cent.
2. **Supabase:** create a project, run `supabase/schema.sql`, and copy the URL and the anon and service-role keys.
3. **Google sign-in:** create an OAuth client in Google Cloud and paste it into Supabase. The redirect URLs are in the README.
4. **Supabase email template:** add `{{ .Token }}` so emails show the 6-digit code.
5. **Vercel:** import the GitHub repo, add the five environment variables (including `ADMIN_EMAILS` = your email), then deploy.
6. Open the Vercel link on your phone. In Safari: Share → Add to Home Screen. Now it runs like an app.

## 4. Collect evidence (judge: Jeff, MIT)

**Evaluation, about 2 hours:**
1. Take 30 photos of messy rooms you haven't trained on.
2. For each photo, write down what's out of place and where it belongs, in one JSON file:
   ```json
   { "room01.jpg": [{ "label": "mug", "spot": "Kitchen sink" }, { "label": "book", "spot": "Shelf by the window" }] }
   ```
   The spot names must match the spots you added in Storage.
3. Open `/admin`, upload the photos and the JSON, and run all four methods: Baseline, Detector, Detector + CLIP, Hybrid.
4. Screenshot the comparison chart and export the CSV. These are your accuracy, speed and cost numbers.

**Pilot study, 1 week:**
1. Recruit 8 to 10 people. Ask them to sign in, so their numbers sync.
2. Ask them to use it once a day for 7 days.
3. Open `/admin` → "Pilot study" for time to first task, the share of tasks finished, and next-day and day-7 return rates.
4. Tell participants what's collected: daily counts only, no photos. The privacy page explains it.

## 5. Business homework (judge: Vinay, TCS)

1. Talk to 2 or 3 people who run housekeeping, a lab or a store room. Even 15-minute calls count. Ask:
   - How are rooms or benches checked today?
   - How long does each check take?
   - How many checks are there per shift?
   - What goes wrong?
2. Find 2 or 3 real, cited numbers: number of hotel rooms in Singapore, housekeeping inspection time per room, and labour cost. Look them up; don't guess.
3. Decide a price to test, for example per room per month for hotels. Keep the consumer app free, with a premium tier.

## 6. Demo preparation

- Rehearse the 5-minute script in `PITCH.md` at least 3 times.
- Before you present, clear the app's data on your phone, or use a fresh browser profile, so the space intro plays.
- Set up your storage spots and one real inspection space (your desk) the day before.
- Have backups: the sample room and the sample hotel room both work with no internet. Also record a screen video of the full demo in case Wi-Fi fails.
- Turn on Do Not Disturb, and charge the phone.

## 7. Later: real app locking (after the pitch)

Locking other apps needs a native app:
1. Wrap the web app with **Capacitor**. It reuses all this code.
2. Request Apple's **Family Controls** entitlement. This needs a paid Apple Developer account and Apple's approval, which can take weeks.
3. On Android, use the **UsageStats** permission or an Accessibility service.

Mention this as roadmap, not as done.
