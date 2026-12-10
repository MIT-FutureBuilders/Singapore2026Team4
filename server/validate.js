// Parses and validates Claude's reply. Nothing from the model is trusted
// until it passes these checks.
const CONFIDENCE = ['high', 'medium', 'low'];
const QUALITY = ['good', 'blurry', 'dark', 'too_far'];

// Claude is told to reply with JSON only. We still tolerate a ```json fence
// around it, but anything else that isn't JSON is rejected.
function parseJson(text) {
  let t = String(text || '').trim();
  const fence = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) t = fence[1].trim();
  try {
    return { value: JSON.parse(t) };
  } catch (e) {
    return { error: e.message };
  }
}

const isStr = (v) => typeof v === 'string' && v.trim() !== '';
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Returns { ok: true, value } (normalised) or { ok: false, problems: [...] }.
function validateResult(data, spotNames) {
  const problems = [];
  const bad = (msg) => {
    if (problems.length < 12) problems.push(msg);
  };
  const byLower = new Map(spotNames.map((n) => [n.toLowerCase(), n]));

  if (!isObj(data)) return { ok: false, problems: ['The reply is not a JSON object.'] };

  if (!Array.isArray(data.tasks)) bad('"tasks" must be an array.');
  if (!Array.isArray(data.unclear_items) || !data.unclear_items.every((s) => typeof s === 'string')) {
    bad('"unclear_items" must be an array of strings.');
  }
  if (!QUALITY.includes(data.photo_quality)) {
    bad('"photo_quality" must be one of: ' + QUALITY.join(', ') + '.');
  }
  if (problems.length) return { ok: false, problems };

  const tasks = data.tasks.map((task, ti) => {
    const where = `tasks[${ti}]`;
    if (!isObj(task)) {
      bad(`${where} must be an object.`);
      return null;
    }
    if (!Number.isInteger(task.step) || task.step < 1) bad(`${where}.step must be a whole number from 1.`);
    else if (task.step !== ti + 1) bad(`${where}.step is ${task.step} but should be ${ti + 1}.`);
    if (!isStr(task.instruction)) bad(`${where}.instruction must be a non-empty string.`);
    if (!Array.isArray(task.items) || task.items.length === 0) {
      bad(`${where}.items must be a non-empty array.`);
      return null;
    }
    const items = task.items.map((item, ii) => {
      const w = `${where}.items[${ii}]`;
      if (!isObj(item)) {
        bad(`${w} must be an object.`);
        return null;
      }
      if (!isStr(item.name)) bad(`${w}.name must be a non-empty string.`);
      if (!Number.isInteger(item.count) || item.count < 1) bad(`${w}.count must be a whole number of at least 1.`);
      if (!CONFIDENCE.includes(item.confidence)) bad(`${w}.confidence must be high, medium or low.`);

      let goesTo = null;
      if (item.goes_to !== null) {
        if (!isStr(item.goes_to)) bad(`${w}.goes_to must be a spot name or null.`);
        else if (byLower.has(item.goes_to.trim().toLowerCase())) goesTo = byLower.get(item.goes_to.trim().toLowerCase());
        else bad(`${w}.goes_to "${String(item.goes_to).slice(0, 60)}" is not one of your storage spots.`);
      }

      const box = item.box;
      const boxOk =
        Array.isArray(box) &&
        box.length === 4 &&
        box.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1) &&
        box[0] < box[2] &&
        box[1] < box[3];
      if (!boxOk) bad(`${w}.box must be [x_min, y_min, x_max, y_max], numbers from 0 to 1, with min below max.`);

      return { name: item.name, count: item.count, goes_to: goesTo, confidence: item.confidence, box };
    });
    return { step: task.step, instruction: task.instruction, items };
  });

  if (problems.length) return { ok: false, problems };
  // An empty task list is only valid when the model says nothing is out of place.
  if (tasks.length === 0 && Array.isArray(data.unclear_items) && data.unclear_items.length > 0) {
    return { ok: false, problems: ['The model listed unclear items but returned no tasks. Try again.'] };
  }
  return {
    ok: true,
    value: { tasks, unclear_items: data.unclear_items, photo_quality: data.photo_quality },
  };
}

module.exports = { parseJson, validateResult };
