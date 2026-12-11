// "Where's my…?" (pattern: list with search). Instant text match over item memory, CLIP photo
// search when few text matches, and "Ask Pip" (the memory agent) for anything harder.
import { store } from '../store.js';
import { icon } from '../icons.js';
import { esc, tape, timeAgo } from '../ui.js';
import { cropSVG } from '../sample-room.js';
import { go } from '../app.js';
import { mascot } from '../game.js';
import { askPip, traceHTML } from '../planner.js';

const SYN = { charger: ['cable', 'plug', 'adapter'], mug: ['cup', 'mugs', 'cups'], book: ['books', 'novel', 'notebook'], clothes: ['shirt', 't-shirt', 'tshirt', 'hoodie', 'jumper', 'sweater', 'top'], shoes: ['trainers', 'sneakers', 'shoe'] };
function matches(m, q) {
  const l = m.label.toLowerCase();
  return q.split(/\s+/).filter(Boolean).some((w) => l.includes(w) || w.includes(l) || (SYN[l] || []).some((s) => s.includes(w) || w.includes(s)));
}
const thumb = (m) => (m.crop?.box ? cropSVG(m.crop.box) : m.thumb ? `<img src="${m.thumb}" alt="">` : icon('image'));

const row = (m) => `
        <li class="list-row" style="grid-template-columns:56px 1fr auto">
          <span class="thumb">${thumb(m)}</span>
          <span class="row-body"><span style="display:block;font-weight:500">${esc(m.label.charAt(0).toUpperCase() + m.label.slice(1))}${m.count > 1 ? ` <span class="muted">×${m.count}</span>` : ''}</span>${tape(m.spotName)}</span>
          <span class="meta">${timeAgo(m.date)}</span>
        </li>`;

export default function find(_m, url) {
  const q = (url.searchParams.get('q') || '').trim();
  const { memory } = store.get();
  // newest sighting per label+spot
  const seen = new Set();
  const latest = memory.filter((m) => { const k = `${m.label}|${m.spotName}`; if (seen.has(k)) return false; seen.add(k); return true; });
  const hits = q ? latest.filter((m) => matches(m, q.toLowerCase())) : latest;
  const top = q && hits[0];

  let body;
  if (!memory.length) {
    body = `<div class="list empty"><span class="tape is-ghost">Nothing remembered yet</span><h2 class="h3">Tidy once and Tidy Map remembers</h2><p>Every item you put away during a tidy is saved here with its spot and date, so you can ask where it went.</p><div class="row" style="flex-wrap:wrap;margin-top:var(--s5)"><a class="btn btn-primary" style="margin-top:0" href="/scan">${icon('camera')}Scan my room</a><a class="btn btn-secondary" href="/scan?sample=1">Try a sample room</a></div></div>`;
  } else if (q && !hits.length) {
    body = `<div class="list empty"><h2 class="h3">No match for "${esc(q)}"</h2><p>Tidy Map only knows items you've put away during a tidy. Try a simpler word, like "charger" instead of "phone charger cable".</p><a class="btn btn-secondary" href="/find">Clear search</a></div>`;
  } else {
    body = `
      ${top ? `<div class="panel answer" aria-live="polite">
        <div class="row" style="align-items:flex-start;gap:var(--s4)">
          <span class="thumb" style="width:96px;height:96px;border-radius:12px">${thumb(top)}</span>
          <div class="stack-sm" style="min-width:0">
            <p class="small muted">Your ${esc(top.count > 1 && !top.label.endsWith('s') ? `${top.label}s` : top.label)} ${top.count > 1 || top.label.endsWith('s') ? 'are' : 'is'} in the</p>
            ${tape(top.spotName, 'is-xl')}
            <p class="small muted">${esc(top.room || '')}. Put away ${timeAgo(top.date)}.</p>
          </div>
        </div>
      </div>` : ''}
      <div class="section-head" style="margin-top:var(--s6)"><h2 class="h3">${q ? 'All matches' : 'Recently put away'}</h2><span class="meta">${hits.length} item${hits.length === 1 ? '' : 's'}</span></div>
      <ul class="list">${hits.slice(0, 50).map(row).join('')}</ul>`;
  }

  return {
    title: 'Find',
    tab: 'find',
    html: `
      <form id="find-form" role="search" class="field">
        <label for="q" class="h2" style="font-size:var(--t-h2);font-stretch:var(--wide)">Where's my…?</label>
        <div class="search">${icon('search')}<input class="input" id="q" name="q" type="search" value="${esc(q)}" autocomplete="off" enterkeyhint="search" placeholder="charger, keys, blue hoodie"></div>
      </form>
      <div style="margin-top:var(--s5)">${body}</div><div id="clip-hits"></div>
      ${q ? `<section class="section ask-pip" aria-labelledby="ask-h" id="ask">
        <div class="pip-talk">${mascot('happy', { size: 56 })}<div><h2 class="h3" id="ask-h">${hits.length ? 'Not it?' : 'Ask Pip'}</h2><p class="small muted">Pip's memory agent searches everything you've put away, tries other names, and makes a best guess from your spots.</p></div></div>
        <button class="btn ${hits.length ? 'btn-secondary' : 'btn-primary'}" id="ask-btn" type="button">${icon('sparkle')}Ask Pip where my ${esc(q)} is</button>
        <div id="ask-out" aria-live="polite"></div>
      </section>` : ''}`,
    mount(el) {
      const input = el.querySelector('#q');
      // CLIP search: "blue hoodie" finds the photo of it even if it was saved as "clothes".
      const withEmb = latest.filter((m) => m.emb);
      if (q && withEmb.length && hits.length < 3) {
        (async () => {
          try {
            const { embedText, unpackVec, cosine, loadClip } = await import('../embed.js');
            await Promise.race([loadClip(), new Promise((_, r) => setTimeout(() => r(new Error('slow')), 8000))]);
            const [t] = await embedText([`a photo of ${q}`]);
            const extra = withEmb.map((m) => ({ m, s: cosine(t, unpackVec(m.emb)) })).filter((x) => x.s > 0.22 && !hits.includes(x.m)).sort((a, b) => b.s - a.s).slice(0, 5);
            if (!extra.length) return;
            const box = el.querySelector('#clip-hits');
            if (box) box.innerHTML = `<div class="section-head" style="margin-top:var(--s6)"><h2 class="h3">Looks like "${esc(q)}"</h2><span class="meta">Matched by photo</span></div><ul class="list">${extra.map(({ m }) => row(m)).join('')}</ul>`;
          } catch (e) { console.warn('photo search unavailable', e.message); }
        })();
      }
      el.querySelector('#ask-btn')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget; const out = el.querySelector('#ask-out');
        btn.disabled = true; btn.textContent = 'Pip is looking…';
        try {
          const a = await askPip(q);
          btn.hidden = true;
          out.innerHTML = `<div class="panel panel-pad stack-sm"><p>${esc(a.text)}</p>${a.spot ? tape(a.spot, 'is-lg') : ''}<p class="meta">${a.confidence === 'high' ? 'From your item memory' : a.confidence === 'medium' ? 'Probably' : 'A best guess'}</p>
            <details class="trace-details"><summary class="small">How Pip found this</summary>${traceHTML(a.trace, icon)}</details></div>`;
        } catch (err) {
          btn.disabled = false; btn.innerHTML = `${icon('sparkle')}Try asking again`;
          out.innerHTML = `<p class="small muted">${esc(err.code === 'no_api_key' ? 'Pip’s agent isn’t switched on in this copy of the app yet (it needs an Anthropic API key).' : err.message || 'Pip couldn’t answer right now.')}</p>`;
        }
      });
      if (!q) input.focus({ preventScroll: true });
      el.querySelector('#find-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const v = input.value.trim();
        go(`/find${v ? `?q=${encodeURIComponent(v)}` : ''}`, { replace: true });
      });
    },
  };
}
