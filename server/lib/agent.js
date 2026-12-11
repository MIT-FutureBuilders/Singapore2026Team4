// Pip, the planning agent. A manual tool-use loop on Claude Haiku: the agent looks things up
// (items, spots, past corrections, item memory), may ask the user ONE clarifying question,
// and finishes by calling a submit tool. Submissions are validated on the server; a bad one
// (an invented item, a missing item) goes back to the agent as a tool error so it fixes it.
// Every step is recorded in a trace the app shows as "How Pip planned this".
// Text only: no image ever reaches this code.
import { z } from 'zod';
import { ollamaChat } from './ollama.js';
import { HttpError } from './http.js';

const MAX_TURNS = 8;
const clip = (s, n = 160) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/* ---------------- inputs ---------------- */

const Item = z.object({
  id: z.string().max(40), label: z.string().max(60), count: z.number().int().min(1).max(99),
  spot: z.string().max(60).nullable(), confidence: z.enum(['high', 'medium', 'low']),
  matched_by: z.string().max(20).optional(),
});
const Spot = z.object({ name: z.string().max(60), room: z.string().max(40).optional().default(''), holds: z.string().max(200).optional().default('') });
const Memory = z.object({ label: z.string().max(60), spot: z.string().max(60).nullable(), date: z.string().max(30) });
const Correction = z.object({ label: z.string().max(60), new_label: z.string().max(60).nullable().optional(), spot: z.string().max(60).nullable() });
const Answer = z.object({ question: z.string().max(300), answer: z.string().max(200) });

export const AgentInput = z.object({
  mode: z.enum(['plan', 'replan', 'inspect', 'ask']).default('plan'),
  items: z.array(Item).max(80).default([]),
  spots: z.array(Spot).max(80).default([]),
  memory: z.array(Memory).max(200).default([]),
  corrections: z.array(Correction).max(100).default([]),
  answers: z.array(Answer).max(2).default([]),
  time_limit_minutes: z.number().int().min(1).max(240).default(15),
  done_items: z.array(z.string().max(60)).max(80).default([]),        // replan: already put away
  inspection: z.object({                                              // inspect: diff against the standard
    space: z.string().max(60),
    kind: z.string().max(30),
    missing: z.array(z.object({ label: z.string().max(60), count: z.number().int() })).max(60),
    out_of_place: z.array(z.object({ id: z.string().max(40), label: z.string().max(60), count: z.number().int() })).max(60),
    moved: z.array(z.object({ id: z.string().max(40), label: z.string().max(60), count: z.number().int() })).max(60),
    score: z.number().min(0).max(100),
  }).optional(),
  query: z.string().max(120).optional(),                               // ask: "Where's my …?"
});

/* ---------------- tools ---------------- */

const TOOLS = {
  list_items: {
    description: 'List the items found in the photo, with id, label, count, the storage spot they were matched to (null = no spot fits) and how confident the match is.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
    modes: ['plan', 'replan', 'inspect'],
  },
  list_spots: {
    description: "List the user's storage spots: name, room and what each one holds.",
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
    modes: ['plan', 'replan', 'inspect', 'ask'],
  },
  recall_memory: {
    description: 'Search where the user put things away in past tidies. Use it to check where an item usually lives, or to answer "where is my X".',
    input_schema: { type: 'object', properties: { query: { type: 'string', description: 'An item name, e.g. "charger"' } }, required: ['query'], additionalProperties: false },
    modes: ['plan', 'replan', 'ask'],
  },
  past_corrections: {
    description: 'Corrections the user made to earlier plans (wrong label or wrong spot). Follow them.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
    modes: ['plan', 'replan'],
  },
  ask_user: {
    description: 'Ask the user ONE short multiple-choice question when the answer changes the plan, e.g. an unsure item could belong in two spots, or several items have no spot. Do not ask about things you can decide yourself. Ends your turn; you will be called again with the answer.',
    input_schema: {
      type: 'object',
      properties: {
        question: { type: 'string', description: 'Under 100 characters, friendly' },
        options: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 4, description: 'Short answers, usually spot names' },
        item_id: { type: 'string', description: 'The item this is about, if any' },
      },
      required: ['question', 'options'], additionalProperties: false,
    },
    modes: ['plan', 'replan'],
  },
  submit_plan: {
    description: 'Submit the final ordered task list. Every item id from list_items must appear exactly once, either in a task or in needs_a_home. Only use ids that list_items returned.',
    input_schema: {
      type: 'object',
      properties: {
        tasks: { type: 'array', items: { type: 'object', properties: { instruction: { type: 'string' }, item_ids: { type: 'array', items: { type: 'string' } } }, required: ['instruction', 'item_ids'], additionalProperties: false } },
        needs_a_home: { type: 'array', items: { type: 'string' } },
        summary: { type: 'string', description: 'One encouraging sentence for the user, under 120 characters' },
      },
      required: ['tasks', 'needs_a_home', 'summary'], additionalProperties: false,
    },
    modes: ['plan', 'replan', 'inspect'],
  },
  answer: {
    description: 'Give the final answer to the user\'s "where is my …" question.',
    input_schema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'One or two short sentences' },
        spot: { type: ['string', 'null'], description: 'The most likely storage spot name, or null' },
        confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
      },
      required: ['text', 'spot', 'confidence'], additionalProperties: false,
    },
    modes: ['ask'],
  },
};

const SubmitSchema = z.object({
  tasks: z.array(z.object({ instruction: z.string().min(3).max(200), item_ids: z.array(z.string()) })).max(60),
  needs_a_home: z.array(z.string()),
  summary: z.string().max(200),
});
const AskSchema = z.object({ question: z.string().min(3).max(200), options: z.array(z.string().max(60)).min(2).max(4), item_id: z.string().optional() });
const AnswerSchema = z.object({ text: z.string().min(1).max(400), spot: z.string().nullable(), confidence: z.enum(['high', 'medium', 'low']) });

/* ---------------- prompts ---------------- */

const BASE = `You are Pip, the planning agent inside Tidy Map, a tidying app. You work by calling tools.
Rules:
- If an item has a non-null spot and high confidence, use that spot directly.
- Never ask the user about high-confidence matches.
- Only search memory for actual items with uncertain or missing storage spots.
- Never treat examples in tool descriptions as actual items.
- If all items have high-confidence storage spots, submit the plan immediately after retrieving the required data.
- If an item has a non-null spot and high confidence, use that spot directly.
- Never ask the user about high-confidence matches.
- Only search memory for actual items with uncertain or missing storage spots.
- Never treat examples in tool descriptions as actual items.
- If all items have high-confidence storage spots, submit the plan immediately after retrieving the required data.
- Only use items and spots that your tools return. Never invent items.
- Instructions are one short, specific sentence, e.g. "Put the 3 books on the shelf by the window."
- Group items going to the same spot into one task. Each task should take under 2 minutes.
- Start with quick, easy wins to build momentum. Items with no spot go last, in needs_a_home.
- Follow the user's past corrections over the automatic match.`;

const SYSTEM = {
  plan: `${BASE}
Steps: call list_items, list_spots and past_corrections. Use recall_memory for any unsure item to see where the user usually keeps it. If one decision really needs the user (and they haven't answered it yet), call ask_user once. Then call submit_plan, fitting the time limit.`,
  replan: `${BASE}
This is a re-plan: the user already tidied part of the room and took an after photo. list_items returns only what is STILL out of place. Items they already put away are listed in the first message. Make a short new plan for what's left, quickest first, and say something encouraging about their progress in the summary.`,
  inspect: `${BASE}
This is a workplace inspection against a reference standard (for example a hotel room after a guest checks out, or a lab bench at closing). The first message gives the inspection result: items missing compared with the standard, items that don't belong, and items that are moved from their standard position. Write tasks a staff member can follow to bring the space back to standard: put moved items back, remove items that don't belong (out_of_place ids), and restock missing items (write these as "Restock 2 towels" tasks with item_ids []). Order by what guests or inspectors notice first. Every id from list_items must appear once. Keep the summary factual and under 120 characters.`,
  ask: `You are Pip, the memory agent inside Tidy Map. The user asks where something is. Call recall_memory (try a synonym too if the first search finds nothing) and list_spots, then call answer. Base the answer only on what the tools return. If memory has nothing, suggest the most likely spot from list_spots by what it holds, and say you're guessing.`,
};

/* ---------------- running tools ---------------- */

function search(memory, q) {
  const words = q.toLowerCase().split(/\W+/).filter((w) => w.length > 2).map((w) => w.replace(/s$/, ''));
  return memory
    .map((m) => ({ m, s: words.filter((w) => m.label.toLowerCase().includes(w)).length }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || b.m.date.localeCompare(a.m.date))
    .slice(0, 8)
    .map((x) => x.m);
}

function validatePlan(plan, input) {
  const ids = new Set(input.items.map((i) => i.id));
  const seen = new Map();
  for (const id of [...plan.tasks.flatMap((t) => t.item_ids), ...plan.needs_a_home]) seen.set(id, (seen.get(id) || 0) + 1);
  const invented = [...seen.keys()].filter((id) => !ids.has(id));
  const missing = [...ids].filter((id) => !seen.has(id));
  const twice = [...seen.entries()].filter(([, n]) => n > 1).map(([id]) => id);
  const empty = input.mode === 'inspect' ? [] : plan.tasks.filter((t) => !t.item_ids.length).map((t) => t.instruction);
  const problems = [];
  if (invented.length) problems.push(`These ids are not real items, remove them: ${invented.join(', ')}.`);
  if (missing.length) problems.push(`These items are missing from the plan, add each to a task or needs_a_home: ${missing.join(', ')}.`);
  if (twice.length) problems.push(`These items appear more than once, keep each in one place: ${twice.join(', ')}.`);
  if (empty.length) problems.push(`These tasks have no items: ${empty.join(' | ')}.`);
  return problems;
}

function runTool(name, args, input, state) {
  switch (name) {
    case 'list_items': return { result: input.items, note: `${input.items.length} item${input.items.length === 1 ? '' : 's'}` };
    case 'list_spots': return { result: input.spots, note: `${input.spots.length} spot${input.spots.length === 1 ? '' : 's'}` };
    case 'past_corrections': return { result: input.corrections, note: `${input.corrections.length} correction${input.corrections.length === 1 ? '' : 's'}` };
    case 'recall_memory': {
      const hits = search(input.memory, String(args.query || ''));
      return { result: hits, note: hits.length ? `"${clip(String(args.query), 30)}": ${hits.map((h) => `${h.label} → ${h.spot ?? 'no spot'}`).slice(0, 3).join(', ')}` : `"${clip(String(args.query), 30)}": nothing remembered` };
    }
    case 'ask_user': {
      if (input.answers.length >= 1 || state.asked) return { error: 'You already asked the user a question. Decide yourself now and call submit_plan.' };
      const q = AskSchema.safeParse(args);
      if (!q.success) return { error: 'ask_user needs a question and 2 to 4 options.' };
      state.asked = true;
      state.final = { type: 'question', ...q.data };
      return { result: 'Question shown to the user.', note: q.data.question, terminal: true };
    }
    case 'submit_plan': {
      const p = SubmitSchema.safeParse(args);
      if (!p.success) return { error: 'The plan was not in the expected shape: tasks [{instruction, item_ids}], needs_a_home [ids], summary.' };
      const problems = validatePlan(p.data, input);
      if (problems.length) return { error: `Plan rejected. ${problems.join(' ')} Fix it and call submit_plan again.`, note: problems[0] };
      state.final = { type: 'plan', ...p.data };
      return { result: 'Plan accepted.', note: `${p.data.tasks.length} task${p.data.tasks.length === 1 ? '' : 's'}`, terminal: true };
    }
    case 'answer': {
      const a = AnswerSchema.safeParse(args);
      if (!a.success) return { error: 'answer needs text, spot and confidence.' };
      state.final = { type: 'answer', ...a.data };
      return { result: 'Answer shown.', note: clip(a.data.text, 80), terminal: true };
    }
    default: return { error: `Unknown tool ${name}.` };
  }
}

function firstMessage(input) {
  const parts = [];
  if (input.mode === 'ask') parts.push(`Where is my ${input.query}?`);
  else parts.push(`Time limit: ${input.time_limit_minutes} minutes.`);
  if (input.mode === 'replan') parts.push(`Already put away: ${input.done_items.join(', ') || 'nothing yet'}.`);
  if (input.mode === 'inspect' && input.inspection) parts.push(`Inspection of "${input.inspection.space}" (${input.inspection.kind}). Compliance score ${Math.round(input.inspection.score)}%. Result: ${JSON.stringify({ missing: input.inspection.missing, out_of_place: input.inspection.out_of_place, moved: input.inspection.moved })}`);
  for (const a of input.answers) parts.push(`You asked: "${a.question}" The user answered: "${a.answer}".`);
  return parts.join('\n');
}

/* ---------------- the loop ---------------- */

export async function runAgent(input, userId) {
  const tools = Object.entries(TOOLS)
    .filter(([, t]) => t.modes.includes(input.mode))
    .map(([name, t]) => ({
      type: 'function',
      function: {
        name,
        description: t.description,
        parameters: t.input_schema
      }
    }));

  const messages = [
    { role: 'system', content: SYSTEM[input.mode] },
    { role: 'user', content: firstMessage(input) }
  ];
  const trace = [];
  const state = { final: null, asked: false };
  const usage = {
    input_tokens: 0,
    output_tokens: 0,
    cost_usd: 0,
    turns: 0
  };
  let nudged = false;

  for (let turn = 0; turn < MAX_TURNS && !state.final; turn++) {
    const res = await ollamaChat({ messages, tools });
    usage.turns++;
    usage.input_tokens += res.usage.input_tokens;
    usage.output_tokens += res.usage.output_tokens;

    const calls = res.message.tool_calls || [];
    messages.push(res.message);

    if (!calls.length) {
      if (nudged) break;
      nudged = true;
      messages.push({
        role: 'user',
        content: `Call ${input.mode === 'ask' ? 'answer' : 'submit_plan'} now.`
      });
      continue;
    }

    for (const call of calls) {
      const name = call.function.name;
      const args = call.function.arguments || {};
      const allowed = TOOLS[name]?.modes.includes(input.mode);

      const out = state.final
        ? { error: 'Already finished.' }
        : !allowed
          ? { error: `Tool ${name} is not available.` }
          : runTool(name, args, input, state);

      trace.push({
        tool: name,
        note: out.note || (out.error ? clip(out.error, 120) : ''),
        ok: !out.error
      });

      messages.push({
        role: 'tool',
        tool_name: name,
        content: JSON.stringify(out.error ? { error: out.error } : out.result)
      });
    }
  }

  if (!state.final) {
    throw new HttpError(502, 'Pip could not finish the plan.', 'agent_incomplete');
  }

  if (state.final.type === 'plan') {
    state.final.tasks = state.final.tasks.map((t, i) => ({
      step: i + 1, ...t
    }));
  }

  return { result: state.final, trace, usage };
}
