// The reward moment after a task list, a focus session or a check. One orchestrated reveal:
// Pip cheers, XP counts up, then the streak and any new badge or level appear.
import { overlay, esc, tape } from './ui.js';
import { mascot, streakIcon, levelOf, last7, streakState } from './game.js';
import { store } from './store.js';

const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function showRewards(events, { title = 'Nice work!', sub = '' } = {}) {
  const xp = events.filter((e) => e.kind === 'xp').reduce((a, e) => a + e.amount, 0);
  const streak = events.find((e) => e.kind === 'streak');
  const level = events.find((e) => e.kind === 'level');
  const badges = events.filter((e) => e.kind === 'badge').map((e) => e.badge);
  const freeze = events.find((e) => e.kind === 'freeze-earned');
  const g = store.get().game;
  const lv = levelOf(g.xp);
  const st = streakState(g);
  const week = last7();

  return new Promise((resolve) => {
    const { panel, close } = overlay('reward', `
      <div class="reward-inner">
        <div class="reward-pip">${mascot(level || badges.length ? 'cheer' : 'proud', { size: 140 })}</div>
        <h2 class="display" id="rw-title">${esc(title)}</h2>
        ${sub ? `<p class="lede">${esc(sub)}</p>` : ''}
        ${xp ? `<p class="reward-xp" aria-label="${xp} XP earned">+<span id="rw-xp">${reduce() ? xp : 0}</span> XP</p>` : ''}
        <div class="reward-cards">
          ${streak ? `<div class="reward-card rc-in" style="--d:1">
            <div class="row">${streakIcon(true, 40)}<div><p class="h3">${streak.count}-day streak</p><p class="small muted">${streak.count === 1 ? 'Day one. Come back tomorrow to keep it going.' : 'Keep it going tomorrow.'}</p></div></div>
            <ol class="week-dots" aria-label="This week">${week.map((d) => `<li class="${d.done ? 'is-done' : ''} ${d.today ? 'is-today' : ''}"><span>${d.label}</span><i></i></li>`).join('')}</ol>
          </div>` : ''}
          ${level ? `<div class="reward-card rc-in" style="--d:2"><p class="small muted">Level up</p><p class="h3">Level ${level.level}</p>${tape(level.title, 'is-lg')}</div>` : ''}
          ${badges.map((b, i) => `<div class="reward-card rc-in" style="--d:${3 + i}"><p class="small muted">New badge</p>${tape(b.name, 'is-lg')}<p class="small muted" style="margin-top:8px">${esc(b.desc)}</p></div>`).join('')}
          ${freeze ? `<div class="reward-card rc-in" style="--d:6"><p class="h3">Streak freeze earned</p><p class="small muted">If you miss a day, it saves your streak. You have ${g.freezes}.</p></div>` : ''}
          ${!streak && st.doneToday ? `<p class="small muted">Today's goal is already done. Your ${st.count}-day streak is safe.</p>` : ''}
        </div>
        <div class="reward-level" aria-label="Level ${lv.level}, ${lv.into} of ${lv.need} XP">
          <div class="row-between small"><span>Level ${lv.level}</span><span class="muted">${lv.into} / ${lv.need} XP</span></div>
          <div class="meter" style="height:10px;border-radius:5px"><i style="transform:scaleX(${lv.pct});background:var(--cobalt)"></i></div>
        </div>
        <button class="btn btn-primary btn-block btn-lg" data-done>Continue</button>
      </div>`, { label: title, initialFocus: '[data-done]' });
    panel.querySelector('[data-done]').onclick = () => { close(); resolve(); };
    // count-up: ~600ms in 30 frames (transform-free, text only)
    const el = panel.querySelector('#rw-xp');
    if (el && !reduce()) {
      let f = 0;
      const tick = () => { f++; el.textContent = Math.round(xp * Math.min(1, f / 24)); if (f < 24) requestAnimationFrame(tick); };
      setTimeout(() => requestAnimationFrame(tick), 200);
    }
  });
}
