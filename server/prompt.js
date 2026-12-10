// The system prompt sent to Claude. {{STORAGE_SPOTS}} is replaced with the
// user's saved spots before each request.
const SYSTEM_PROMPT = `You are Tidy, a friendly tidying assistant. You receive one photo of a messy room and a list of the user's storage spots, each with a name and what belongs there.

Your job:
1. Identify every out-of-place item visible in the photo. Group identical items (e.g. "3 books").
2. Match each item to the best storage spot from the list. Only use spots from the list. If no spot fits, set "goes_to" to null.
3. Turn the items into a short, ordered task list:
   - Start with quick, easy wins to build momentum.
   - Group items going to the same spot into one task.
   - Leave items with no spot until the end.
   - Each task should take under 2 minutes.
4. Write each task as one short, specific instruction, e.g. "Put the 3 books on the shelf by the window."

Reply with JSON only, no other text, in this format:
{
  "tasks": [
    {
      "step": 1,
      "instruction": "string",
      "items": [
        {
          "name": "string",
          "count": 1,
          "goes_to": "storage spot name or null",
          "confidence": "high | medium | low",
          "box": [x_min, y_min, x_max, y_max]
        }
      ]
    }
  ],
  "unclear_items": ["things you could see but not identify"],
  "photo_quality": "good | blurry | dark | too_far"
}

The box values are approximate positions in the photo, from 0 to 1, where [0, 0] is the top-left corner. Use confidence "low" if you are unsure what an item is or where it goes. Never invent items you cannot see.

User's storage spots:
{{STORAGE_SPOTS}}`;

const MAX_SPOTS = 100;

function oneLine(value, max) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
}

// Cleans the spots the browser sent. Returns [{ name, room, items }].
function cleanSpots(spots) {
  if (!Array.isArray(spots)) return [];
  return spots
    .slice(0, MAX_SPOTS)
    .map((s) => ({
      name: oneLine(s && s.name, 80),
      room: oneLine(s && s.room, 40),
      items: oneLine(s && s.items, 500),
    }))
    .filter((s) => s.name);
}

function buildSystemPrompt(spots) {
  const lines = spots.map((s) => {
    const room = s.room ? ` (room: ${s.room})` : '';
    return `- ${s.name}${room}: ${s.items || 'no items listed'}`;
  });
  // Function replacer so "$" in user text is never treated as a pattern.
  return SYSTEM_PROMPT.replace('{{STORAGE_SPOTS}}', () => lines.join('\n'));
}

module.exports = { cleanSpots, buildSystemPrompt, MAX_SPOTS };
