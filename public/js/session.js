// The current tidy session (photo, items, plan, progress). Kept in sessionStorage so a
// refresh mid-tidy doesn't lose your place. Room photos never leave the device.
import { SAMPLE_ITEMS, SAMPLE_PLAN, SAMPLE_SPOTS, SAMPLE_TRACE } from './sample-room.js';

const KEY = 'tidymap.session';
let s = null;
try { s = JSON.parse(sessionStorage.getItem(KEY)); } catch {}

export const session = {
  get: () => s,
  save() { try { sessionStorage.setItem(KEY, JSON.stringify(s)); } catch {} },
  start(data) { s = { startedAt: Date.now(), index: 0, status: {}, ...data }; session.save(); return s; },
  clear() { s = null; sessionStorage.removeItem(KEY); },
  startSample() {
    return session.start({
      sample: true,
      spots: structuredClone(SAMPLE_SPOTS),
      items: structuredClone(SAMPLE_ITEMS),
      plan: structuredClone(SAMPLE_PLAN),
      trace: structuredClone(SAMPLE_TRACE),
      planUsage: { turns: 5 },
    });
  },
};
