// Claude calls: task planner (text only), uncertain-item identification (one blurred crop),
// and the evaluation baseline (whole photo, admin only). Every call logs its token usage.
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { ollamaChat, OLLAMA_MODEL, VISION_MODEL } from './ollama.js';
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
  const res = await ollamaChat({
    model: OLLAMA_MODEL,
    messages: [
      { role: 'system', content: PLANNER_SYSTEM },
      { role: 'user', content: JSON.stringify(input) }
    ],
    format: 'json'
  });

  const usage = await logUsage({
    userId, route: 'plan',
    model: OLLAMA_MODEL, usage: res.usage
  });

  const plan = parseOutput(res, PlanSchema);
  const homeless = new Set(input.items.filter(i => i.spot === null).map(i => i.id));
  plan.needs_a_home = [...homeless];
  plan.tasks = plan.tasks.map(t => ({
    ...t,
    item_ids: t.item_ids.filter(id => !homeless.has(id))
  })).filter(t => t.item_ids.length);
  const ids = input.items.map(i => i.id);
  const used = [...plan.tasks.flatMap(t => t.item_ids), ...plan.needs_a_home];

  if (used.length !== ids.length ||
      new Set(used).size !== ids.length ||
      used.some(id => !ids.includes(id))) {
    throw new HttpError(502, 'Invalid item allocation.', 'invalid_plan');
  }

  plan.tasks = plan.tasks.filter(t => t.item_ids.length)
    .map((t, i) => ({ ...t, step: i + 1 }));

  return { plan, usage };
}

function parseOutput(res, schema) {
  let data;
  try {
    data = JSON.parse(res.message.content);
  } catch {
    throw new HttpError(502, 'Invalid model JSON.', 'invalid_json');
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new HttpError(502, 'Invalid model output.', 'invalid_output');
  }
  return parsed.data;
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
  const res = await ollamaChat({
    model: VISION_MODEL,
    messages: [{
      role: 'user',
      content: ID_PROMPT(guess) +
        '\\nReturn JSON with label and confidence (high, medium or low).',
      images: [image]
    }],
    format: 'json'
  });

  const usage = await logUsage({
    userId, route: 'identify',
    model: VISION_MODEL, usage: res.usage, image: true
  });

  let result;
  try {
    result = parseOutput(res, IdSchema);
  } catch {
    result = {
      label: guess || 'unknown item',
      confidence: 'low'
    };
  }

  return { ...result, model: VISION_MODEL, usage: [usage] };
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
  const visionRes = await ollamaChat({
    model: VISION_MODEL,
    messages: [{
      role: 'user',
      content:
        'Carefully inspect this photo from top to bottom. ' +
        'List visible physical objects that appear loose, stored on open shelves, or otherwise relevant to tidying. ' +
        'Group identical objects when reasonable and mention estimated quantities. ' +
        'Be concrete and descriptive. Do not output JSON.',
      images: [image]
    }]
  });

  const inventoryText = (visionRes.message?.content || '').trim();

  const structRes = await ollamaChat({
    model: OLLAMA_MODEL,
    messages: [
      {
        role: 'system',
        content:
          'Convert room inventory notes into strict JSON only. ' +
          'Return an object with this shape: ' +
          '{"items":[{"label":"string","count":1,"spot":"string|null"}]}. ' +
          'Merge duplicates. Count must be an integer >= 1. ' +
          'Use only the exact storage spot names provided by the user, or null. ' +
          'If no good storage spot matches, use null. ' +
          'Do not invent spot names. Do not include extra keys.'
      },
      {
        role: 'user',
        content:
          'Storage spots: ' + JSON.stringify(spots) + '\n\n' +
          'Inventory notes:\n' + inventoryText
      }
    ],
    format: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          maxItems: 30,
          items: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              count: { type: 'integer', minimum: 1 },
              spot: { type: ['string', 'null'] }
            },
            required: ['label', 'count', 'spot'],
            additionalProperties: false
          }
        }
      },
      required: ['items'],
      additionalProperties: false
    }
  });

  const combinedUsage = {
    input_tokens: (visionRes.usage?.input_tokens || 0) + (structRes.usage?.input_tokens || 0),
    output_tokens: (visionRes.usage?.output_tokens || 0) + (structRes.usage?.output_tokens || 0),
  };

  const usage = await logUsage({
    userId,
    route: 'baseline',
    model: `${VISION_MODEL}+${OLLAMA_MODEL}`,
    usage: combinedUsage,
    image: true
  });

  return {
    items: parseOutput(structRes, BaselineSchema).items,
    usage
  };
}


/* Counted local photo recognition */

const COUNT_PROMPT =
  'Identify all visible movable objects and count each object type. ' +
  'Output one line per object type in the format: object name | quantity. ' +
  'Count only visible objects. Ignore furniture and background. ' +
  'Do not repeat entries. No explanations.';

export async function countedScan({ image, spots }, userId) {
  const vision = await ollamaChat({
    model: VISION_MODEL,
    messages: [{
      role: 'user',
      content: COUNT_PROMPT,
      images: [image]
    }],
    options: {
      temperature: 0.1,
      num_ctx: 8192,
      num_predict: 256
    },
    keepAlive: 0
  });

  if (vision.done_reason !== 'stop') {
    throw new HttpError(
      502, 'Incomplete recognition.', 'incomplete_scan'
    );
  }

  const items = [];
  const seen = new Set();

  const lines = (vision.message?.content || '')
    .trim().split(/\r?\n/).filter(x => x.trim());

  for (const line of lines) {
    const match = line.match(
      /^\s*(?:[-*]\s*)?([^|]+)\|\s*(\d+)\s*$/
    );

    if (!match) {
      throw new HttpError(
        502, 'Invalid inventory format.', 'invalid_inventory'
      );
    }

    const label = match[1].trim().toLowerCase();
    const count = Number(match[2]);

    if (!label || label.length > 60 ||
        count < 1 || count > 99 || seen.has(label)) {
      throw new HttpError(
        502, 'Invalid inventory entry.', 'invalid_inventory'
      );
    }

    seen.add(label);
    items.push({ label, count, spot: null });
  }

  if (!items.length || items.length > 80) {
    throw new HttpError(
      502, 'Invalid inventory size.', 'invalid_inventory'
    );
  }

  const storage = (spots || []).map(s =>
    typeof s === 'string'
      ? { name: s, holds: '' }
      : { name: s?.name, holds: s?.holds || '' }
  ).filter(s => typeof s.name === 'string' && s.name);

  const allowed = new Set(storage.map(s => s.name));
  let matchingUsage = {};

  if (storage.length) {
    try {
      const result = await ollamaChat({
        model: OLLAMA_MODEL,
        messages: [
          {
            role: 'system',
            content:
              'Match each item to a suitable storage spot. ' +
              'Use the exact spot names provided, or null. ' +
              'Consider the holds descriptions. ' +
              'Return JSON only: ' +
              '{"matches":[{"index":0,"spot":null}]}. ' +
              'Never invent storage spots.'
          },
          {
            role: 'user',
            content: JSON.stringify({
              items: items.map((x, index) => ({
                index, label: x.label, count: x.count
              })),
              storage
            })
          }
        ],
        format: 'json',
        options: { num_predict: 1024 },
        keepAlive: 0
      });

      matchingUsage = result.usage || {};

      const parsed = JSON.parse(result.message.content);
      const assigned = new Set();

      for (const m of parsed.matches || []) {
        if (Number.isInteger(m.index) &&
            items[m.index] &&
            !assigned.has(m.index) &&
            (m.spot === null || allowed.has(m.spot))) {
          items[m.index].spot = m.spot;
          assigned.add(m.index);
        }
      }
    } catch (e) {
      console.warn('Storage matching failed:', e.message);
    }
  }

  const usage = await logUsage({
    userId,
    route: 'baseline',
    model: `${VISION_MODEL}+${OLLAMA_MODEL}`,
    usage: {
      input_tokens:
        (vision.usage?.input_tokens || 0) +
        (matchingUsage.input_tokens || 0),
      output_tokens:
        (vision.usage?.output_tokens || 0) +
        (matchingUsage.output_tokens || 0)
    },
    image: true
  });

  console.log('[counted-scan]', JSON.stringify(items));

  return { items, usage };
}
