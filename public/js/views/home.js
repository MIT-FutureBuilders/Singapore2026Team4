// Pattern: dashboard. One primary action (scan), then search and storage at a glance.
import { store } from '../store.js';
import { session } from '../session.js';
import { icon } from '../icons.js';
import { esc, tape, timeAgo } from '../ui.js';
import { go } from '../app.js';
import { mascot, moodNow, streakState, goalText, goalMetToday, levelOf, last7, streakIcon } from '../game.js';

function pipLine(s, st, met) {
  const name = s.settings.name ? `, ${s.settings.name}` : '';
  if (!s.game.xp) return `Hi${name}! I'm Pip. Finish one small task today and we start a streak together.`;
  if (met) return st.count > 1 ? `Goal done. ${st.count} days in a row${name}. I'm proud of us.` : `Goal done${name}! Come back tomorrow for day two.`;
  if (st.lost) return `Our ${st.lost}-day streak ended. Let's start a new one today.`;
  if (st.freezeWillSave) return `You missed yesterday, but a streak freeze will save your ${st.count}-day streak if you finish today's goal.`;
  if (st.atRisk) return new Date().getHours() >= 17 ? `Your ${st.count}-day streak ends at midnight. One small task saves it.` : `Day ${st.count + 1} is waiting. One small task keeps the streak.`;
  return `Ready when you are${name}.`;
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Late-night tidy?' : h < 12 ? 'Good morning.' : h < 18 ? 'Good afternoon.' : 'Good evening.';
}

function session_has_tasks() {
  const x = session.get();
  return !!x?.plan?.tasks?.length && (x.index || 0) < x.plan.tasks.length && !x.finished;
}

export default function home() {
  const s = store.get();
  const { spots, history, memory } = s;
  const st = streakState(s.game);
  const met = goalMetToday(s);
  const lv = levelOf(s.game.xp);
  const week = last7();
  const commitOn = s.commit.enabled;
  const goalCta = met
    ? `<a class="btn btn-secondary" href="/league">${icon('trophy')}See the league</a>`
    : commitOn
      ? `<a class="btn btn-primary" href="/commit?start=1">${icon('focus')}Start ${s.commit.minutes}-minute focus</a>`
      : `<a class="btn btn-primary" href="${session_has_tasks() ? '/tasks' : '/scan'}">${session_has_tasks() ? 'Continue my tasks' : 'Scan a room'}</a>`;
  const gameBlock = `
    <section class="pip-card" aria-labelledby="goal-h">
      <div class="pip-stats">
        <a class="pip-stat" href="/league" aria-label="${st.count}-day streak${met ? ', today done' : ''}">${streakIcon(met, 28)}<b>${st.count}</b></a>
        <a class="pip-stat" href="/league#badges" aria-label="Level ${lv.level}, ${s.game.xp} XP"><span class="lv">${lv.level}</span><b>${s.game.xp}</b><span class="muted">XP</span></a>
        ${s.game.freezes ? `<span class="pip-stat" title="Streak freezes: each saves your streak once if you miss a day" aria-label="${s.game.freezes} streak freeze${s.game.freezes === 1 ? '' : 's'}">${icon('shield')}<b>${s.game.freezes}</b></span>` : ''}
      </div>
      <div class="pip-talk">
        ${mascot(moodNow(s), { size: 88 })}
        <p class="bubble">${esc(pipLine(s, st, met))}</p>
      </div>
      <div class="goal ${met ? 'is-met' : ''}">
        <div class="row-between"><h2 class="h3" id="goal-h">Today's goal</h2>${met ? tape('Done', 'tape-stamp') : ''}</div>
        <p class="small muted">${esc(goalText(s))}</p>
        <ol class="week-dots" aria-label="Last 7 days">${week.map((d) => `<li class="${d.done ? 'is-done' : ''} ${d.today ? 'is-today' : ''}"><span>${d.label}</span><i></i></li>`).join('')}</ol>
        <div class="goal-cta">${goalCta}</div>
      </div>
      ${!commitOn ? `<a class="commit-nudge" href="/commit">${icon('lock')}<span><b>Turn on commit mode</b><br><span class="small muted">20 distraction-free minutes a day, picked by you</span></span>${icon('chev', { cls: 'chev' })}</a>` : ''}
    </section>`;
  const last = history[0];
  const hasSpots = spots.length > 0;

  const storageBlock = hasSpots
    ? `<div class="panel panel-pad">
        <div class="spot-strip">${spots.slice(0, 8).map((s) => `<a href="/storage/${s.id}">${tape(s.name)}</a>`).join('')}</div>
        ${spots.length > 8 ? `<p class="meta" style="margin-top:12px">and ${spots.length - 8} more</p>` : ''}
      </div>`
    : `<div class="panel empty">
        <span class="tape is-ghost">Not set up</span>
        <h3 class="h3">Tell Tidy Map where things live</h3>
        <p>Add each shelf, drawer and basket once. Every scan after that matches items to your own spots instead of a generic checklist.</p>
        <a class="btn btn-primary" href="/storage/new">${icon('plus')}Set up my storage</a>
      </div>`;

  const lastBlock = last
    ? `<section class="section" aria-labelledby="last-h">
        <div class="section-head"><h2 class="h3" id="last-h">Last tidy</h2><span class="meta">${timeAgo(last.date)}</span></div>
        <div class="panel stat-line">
          <p class="h2" style="font-variant-numeric:tabular-nums">${last.done}<span class="muted" style="font-size:1rem"> of ${last.total}</span></p>
          <div class="stack-sm">
            <p class="small muted">items put away${last.sample ? ' in the sample room' : ''}</p>
            <div class="meter" role="img" aria-label="${last.done} of ${last.total} items put away"><i style="transform:scaleX(${last.total ? last.done / last.total : 0})"></i></div>
          </div>
        </div>
      </section>`
    : '';

  return {
    title: 'Tidy Map',
    tab: 'home',
    html: `
      <div class="home-hello">
        <h1 class="display">${greeting()}<br>What are we tidying?</h1>
      </div>
      ${gameBlock}

      <a class="scan-hero" href="/scan">
        <svg class="finder" viewBox="0 0 64 44" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M2 12V2h12M50 2h12v10M62 32v10H50M14 42H2V32"/></svg>
        <div>
          <h2>Scan my room</h2>
          <p>Take one photo. Get a short list of tasks, quick wins first.</p>
        </div>
        <span class="shutter" aria-hidden="true"></span>
      </a>
      <div class="scan-hero-sample"><a class="btn btn-quiet" href="/scan?sample=1">Try a sample room first</a></div>

      <section class="section" aria-labelledby="find-h">
        <form class="field" id="home-find" role="search">
          <label for="home-q" class="h3" id="find-h" style="font-size:var(--t-h3)">Where's my…?</label>
          <div class="search">${icon('search')}<input class="input" id="home-q" name="q" type="search" autocomplete="off" enterkeyhint="search" placeholder="charger, keys, blue hoodie"></div>
          ${memory.length ? `<p class="hint">Tidy Map remembers ${memory.length} item${memory.length === 1 ? '' : 's'} you've put away.</p>` : `<p class="hint">Items you put away during a tidy are remembered here.</p>`}
        </form>
      </section>

      <section class="section" aria-labelledby="storage-h">
        <div class="section-head">
          <h2 class="h3" id="storage-h">Your storage</h2>
          ${hasSpots ? `<a class="btn btn-quiet" href="/storage">Edit spots</a>` : ''}
        </div>
        ${storageBlock}
      </section>
      ${lastBlock}
      <section class="section" aria-labelledby="teams-h">
        <a class="biz-card" href="/inspect">
          <span class="biz-ico">${icon('check')}</span>
          <span><span class="meta">For teams</span><h2 class="h3" id="teams-h">Inspections</h2><span class="small muted">Check hotel rooms, workstations or lab benches against a photo of how they should look.</span></span>
          ${icon('chev', { cls: 'chev' })}
        </a>
      </section>`,
    mount(el) {
      el.querySelector('#home-find').addEventListener('submit', (e) => {
        e.preventDefault();
        const q = el.querySelector('#home-q').value.trim();
        go(`/find${q ? `?q=${encodeURIComponent(q)}` : ''}`);
      });
    },
  };
}
