# Tidy Map: pitch guide

**Panel:** Ketan (Forward Deployed Engineer, Meta, AI agents), Vinay (Strategic partnerships, TCS AI Innovation Centre), Jeff (MIT professor).

## One sentence

Tidy Map is an AI agent that looks at a space, knows where every item belongs, and gets people to put things back. It works at home to beat "where do I start" paralysis, and at work to check rooms against a standard.

## The problem (say this clearly)

1. **For people:** clutter stays because *starting* is hard. A messy room is one overwhelming decision. Generic advice ("start with the floor") doesn't know *your* home. It's worse for people with ADHD, stress or burnout.
2. **For businesses:** hotels, labs, warehouses and offices check rooms and workstations by eye, with a clipboard. Is everything where it should be, is anything missing, did a guest leave something behind? It's slow, inconsistent and undocumented.
3. **The shared technical problem:** recognise objects in a photo and match each one to places that are specific to *this* home or *this* room standard. It must also be cheap enough to run every day and private enough that people allow a camera in their bedroom.

## What we built (the AI system)

```
photo ──► on-device: blur faces · YOLO detector · CLIP image matching to YOUR spots
                │  (free, private, fast; most items stop here)
                ├─ unsure item? ──► blurred crop only ──► Claude Haiku ──► still unsure? ──► Claude Sonnet
                ▼
        text list of items (never the photo)
                ▼
        Pip, the planning agent (Claude Haiku, tool use loop)
          tools: list_items · list_spots · past_corrections · recall_memory · ask_user · submit_plan
          • server validates every plan; an invented or forgotten item is sent back as an error → agent fixes it
          • asks ONE multiple-choice question only when it changes the plan
          • falls back to a single-call planner, then to an on-device planner, so a scan never fails
                ▼
        ordered 2-minute tasks ─► "Check my work" after photo ─► agent re-plans only what's left
                ▼
        learns: corrections → better matching next time · YOLO training export
```

- **Cost-aware cascade:** cheapest component first. Every call's tokens and cost are logged, and the owner dashboard shows cost per day.
- **Privacy by design:** room photos never leave the phone. Only blurred close-ups of unsure items do, at most 5 per scan.
- **Agentic:** tools, memory, self-correction, human-in-the-loop questions and a visible trace ("How Pip planned this").
- **Measured:** an evaluation page compares Baseline (photo straight to Claude), Detector, Detector + CLIP and Hybrid on accuracy, time, cost and images sent. A pilot dashboard tracks behaviour.

## Two products, one engine

| | Home (consumer) | Inspections (business) |
|---|---|---|
| Reference | Your storage spots | A photo of the space as it should be |
| Output | Ordered tidy tasks | Missing / moved / doesn't belong, compliance score, staff tasks, shareable report |
| Keeps people coming | Pip, streaks, XP, badges, weekly league, commit mode | Score trend per space, history, CSV export |
| Who pays | Free, with premium later | Hotels, labs, facilities: per space per month |

The home app is the wedge and the data engine. Inspections is the business.

## 5-minute script

1. **(0:00) Hook.** "Raise your hand if you've stared at a messy room and not known where to start." Show the first-open intro on the phone: Pip flies in and lands.
2. **(0:30) Problem.** Use the three points above, about 30 seconds.
3. **(1:00) Live demo, home:**
   - Show your storage spots, then scan a real room.
   - Show the processing steps: faces blurred, detect, check unsure items, match, plan.
   - Open "How Pip planned this" and point out the self-correction step.
   - Do 2 tasks, then show the reward screen and streak.
4. **(2:30) Live demo, business.** Open Inspections → your desk (or the sample hotel room). Show the reference, take an inspection photo, then show the score, the missing / moved / doesn't-belong lists, and staff tasks. Share the report.
5. **(3:30) Evidence.** Show your evaluation chart: Hybrid vs Baseline on accuracy and cost per scan. Then the pilot numbers: time to first task and day-7 return.
6. **(4:15) Business and partnership.** Who pays, the price you're testing, what you learned from the housekeeping or lab managers, and how a TCS facilities or hospitality client could roll it out.
7. **(4:45) Ask.** For example: pilot introductions to one hotel group or one campus lab.

## Likely questions

- **"Why not just send the photo to GPT or Claude?"** That's our Baseline, and we measured it. Show your numbers: cost per scan, images sent, accuracy. It also doesn't know *your* spots, and it means sending bedroom photos to a server.
- **"Is it really an agent?"** Yes. It decides which tools to call, searches memory, can ask the user, is validated and corrects itself, and re-plans after the after photo. Show the trace.
- **"What if the AI is wrong?"** "This is wrong" saves a correction. The agent must follow corrections next time, and corrections become training data.
- **"How does it make money?"** Inspections, per space per month. The consumer app is free with premium later.
- **"Can it really lock apps?"** Not yet: web apps can't. Commit mode uses Screen Time and Digital Wellbeing today. A native wrapper with Apple's Family Controls entitlement is on the roadmap.
- **"Privacy?"** Room photos stay on the phone, faces are blurred first, and only text and at most 5 blurred close-ups are sent. Uploaded images are deleted right after the reply. Users can download or delete everything.
- **"How does it scale?"** On-device inference means server cost grows with Claude calls only, and those are text and cheap. Show the cost dashboard.

## Numbers to fill in before the pitch (don't invent these)

| Metric | Where it comes from | Value |
|---|---|---|
| Right-spot accuracy, Hybrid vs Baseline | /admin → Compare saved runs | |
| Cost per scan | /admin → API cost | |
| Images sent per scan | /admin → Compare | |
| Median time to first task | /admin → Pilot study | |
| Day-7 return rate | /admin → Pilot study | |
| Inspection time saved per room | Interviews | |
| Market size | Cited source | |
