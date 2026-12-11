// Claude calls: task planner (text only), uncertain-item identification (one blurred crop),
// and the evaluation baseline (whole photo, admin only). Every call logs its token usage.
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { db } from './db.js';
import { env, HttpError } from './http.js';

export const MODELS = { haiku: 'claude-haiku-5-5', sonnet: 'claude-sonnet-5-5' };
// USD per million tokens (input, output), as set in the spec.
export const PRICES = { [MODELS.haiku]: [0.1, 0.5], [MODELS.sonnet]: [2, 10] };

let client;
export function claude() {
  if (!env('ANTHROPIC_API_KEY')) throw new HttpError(503, 'Task planning isn’t set up yet. The app owner needs to add an Anthropic API key.', 'no_api_key');
  client ??= new Anthropic(); // reads ANTHROPIC_API_KEY from the environment
  return client;
}

export function cost(model, usage) {
  const [i, o] = PRICES[model] || [0, 0];
  return ((usage?.input_tokens || 0) * i + (usage?.output_tokens || 0) * o) / 1e6;
}

export async function logUsage({ userId, route, model, usage, image }) {
  const row = {
    user_id: userId || null, route, model,
    input_tokens: usage?.input_tokens || 0, output_tokens: usage?.output_tokens || 0,
    cost_usd: cost(model, usage), sent_image: !!image,
  };
  console.log('[usage]', JSON.stringify(row));
  const sb = db();
  if (sb) { const { error } = await sb.from('api_usage').insert(row); if (error) console.error('usage log failed', error.message); }
  return row;
}

// Maps SDK errors to messages a person can act on.
export function apiError(e) {
  if (e instanceof Anthropic.RateLimitError) return new HttpError(503, 'The planner is busy right now. Try again in a minute.', 'rate_limited');
  if (e instanceof Anthropic.AuthenticationError) return new HttpError(503, 'Task planning isn’t set up correctly. The app owner needs to check the API key.', 'bad_api_key');
  if (e instanceof Anthropic.BadRequestError) return new HttpError(502, 'The planner couldn’t read this list. Try scanning again.', 'bad_request');
  if (e instanceof Anthropic.APIConnectionError) return new HttpError(503, 'Couldn’t reach the planner. Check your connection and try again.', 'connection');
  if (e instanceof Anthropic.APIError) return new HttpError(502, 'The planner had a problem. Try again in a moment.', 'api_error');
  return e;
}

/* ---------------- planner ---------------- */

export const PLANNER_SYSTEM = `You are Tidy Map, a friendly tidying assistant. You receive a JSON list of items detected in a messy room, each with a count, its matched storage spot (or null), and a confidence level, plus the user's time limit.

Turn them into a short, ordered task list:
- Start with quick, easy wins to build momentum.
- Group items going to the same spot into one task.
- Put items with no spot last, as "Needs a home".
- Each task should take under 2 minutes; fit the time limit.
- Write each task as one short, specific instruction, e.g. "Put the 3 books on the shelf by the window."
- Only use items and spots from the input. Never invent items.

Reply with JSON only:
{"tasks":[{"step":1,"instruction":"string","item_ids":["string"]}],"needs_a_home":["item_id"]}`;

const PlanSchema = z.object({
  tasks: z.array(z.object({ step: z.number().int(), instruction: z.string(), item_ids: z.array(z.string()) })),
  needs_a_home: z.array(z.string()),
});

export const PlanInput = z.object({
  items: z.array(z.object({
    id: z.string().max(40),
    label: z.string().max(60),
    count: z.number().int().min(1).max(99),
    spot: z.string().max(60).nullable(),
    confidence: z.enum(['high', 'medium', 'low']),
  })).min(1).max(80),
  time_limit_minutes: z.number().int().min(1).max(240),
});

export async function planTasks(input, userId) {
  let res;
  try {
    res = await claude().messages.parse({
      model: MODELS.haiku,
      max_tokens: 8000,
      system: PLANNER_SYSTEM,
      output_config: { effort: 'low', format: zodOutputFormat(PlanSchema) },
      messages: [{ role: 'user', content: JSON.stringify(input) }],
    });
  } catch (e) { throw apiError(e); }
  const usage = await logUsage({ userId, route: 'plan', model: MODELS.haiku, usage: res.usage });
  if (res.stop_reason === 'refusal') throw new HttpError(502, 'The planner declined this list. Remove anything unusual and scan again.', 'refusal');
  const plan = res.parsed_output;
  if (!plan) throw new HttpError(502, 'The planner sent back a list Tidy Map couldn’t read. Try again.', 'invalid_json');

  // "Never invent items": every id must come from the input.
  const ids = new Set(input.items.map((i) => i.id));
  const bad = [...plan.tasks.flatMap((t) => t.item_ids), ...plan.needs_a_home].filter((id) => !ids.has(id));
  if (bad.length) throw new HttpError(502, 'The planner mentioned items that weren’t in your room. Try again.', 'invented_items');
  plan.tasks = plan.tasks.filter((t) => t.item_ids.length).map((t, i) => ({ ...t, step: i + 1 }));
  return { plan, usage };
}

/* ---------------- uncertain item fallback ---------------- */

const IdSchema = z.object({
  label: z.string().describe('Short everyday name for the main object, lowercase, e.g. "phone charger"'),
  confidence: z.enum(['high', 'medium', 'low']),
});

const ID_PROMPT = (guess) => `This is a close-up crop from a photo of a messy room. Faces and private details may be blurred.
Name the single main object in a few words, as someone tidying would call it.${guess ? ` An on-device detector guessed "${guess}"; it may be wrong.` : ''}
Use "low" confidence if you can't tell.`;

export async function identify({ image, guess }, userId) {
  const content = [
    { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image } },
    { type: 'text', text: ID_PROMPT(guess) },
  ];
  let first;
  try {
    first = await claude().messages.parse({
      model: MODELS.haiku, max_tokens: 2000,
      output_config: { effort: 'low', format: zodOutputFormat(IdSchema) },
      messages: [{ role: 'user', content }],
    });
  } catch (e) { throw apiError(e); }
  const u1 = await logUsage({ userId, route: 'identify', model: MODELS.haiku, usage: first.usage, image: true });
  const a = first.stop_reason === 'refusal' ? null : first.parsed_output;
  if (a && a.confidence !== 'low') return { ...a, model: MODELS.haiku, usage: [u1] };

  // Still unsure: retry once with Sonnet. Server-side fallbacks re-run a policy decline on another model.
  let second;
  try {
    second = await claude().beta.messages.create({
      model: MODELS.sonnet, max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: zodOutputFormat(IdSchema) },
      messages: [{ role: 'user', content }],
    });
  } catch (e) {
    if (a) return { ...a, model: MODELS.haiku, usage: [u1] };
    throw apiError(e);
  }
  const u2 = await logUsage({ userId, route: 'identify', model: MODELS.sonnet, usage: second.usage, image: true });
  if (second.stop_reason === 'refusal') return { label: a?.label || guess || 'unknown item', confidence: 'low', model: MODELS.haiku, usage: [u1, u2] };
  const text = second.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const parsed = IdSchema.safeParse((() => { try { return JSON.parse(text); } catch { return null; } })());
  if (!parsed.success) return { label: a?.label || guess || 'unknown item', confidence: 'low', model: MODELS.haiku, usage: [u1, u2] };
  return { ...parsed.data, model: MODELS.sonnet, usage: [u1, u2] };
}

/* ---------------- evaluation baseline: photo straight to Haiku ---------------- */

const BaselineSchema = z.object({
  items: z.array(z.object({
    label: z.string(),
    count: z.number().int(),
    spot: z.string().nullable().describe('Exact name of one storage spot from the list, or null'),
  })),
});

export async function baseline({ image, spots }, userId) {
  let res;
  try {
    res = await claude().messages.parse({
      model: MODELS.haiku, max_tokens: 8000,
      output_config: { effort: 'low', format: zodOutputFormat(BaselineSchema) },
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image } },
        { type: 'text', text: `List every item in this room that is out of place and should be put away, with how many there are. For each, pick where it belongs from these storage spots, or null if none fit:\n${JSON.stringify(spots)}` },
      ] }],
    });
  } catch (e) { throw apiError(e); }
  const usage = await logUsage({ userId, route: 'baseline', model: MODELS.haiku, usage: res.usage, image: true });
  if (res.stop_reason === 'refusal' || !res.parsed_output) throw new HttpError(502, 'The baseline couldn’t read this photo.', 'invalid_json');
  return { items: res.parsed_output.items, usage };
}
