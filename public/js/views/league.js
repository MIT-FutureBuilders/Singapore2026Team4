// League (pattern: list): this week's XP race with friends, invites, and your badges.
import { store } from '../store.js';
import { icon } from '../icons.js';
import { esc, toast, tape, fmtDate } from '../ui.js';
import { supabase, getUser, authAvailable } from '../auth.js';
import { syncNow } from '../sync.js';
import { mascot, streakState, levelOf, BADGES, award } from '../game.js';
import { showRewards } from '../rewards.js';

const initial = (n) => esc((n || '?').trim().charAt(0).toUpperCase() || '?');
const daysLeftInWeek = () => { const d = new Date().getDay(); return d === 0 ? 1 : 8 - d; };

function boardRow(r, i) {
  const name = r.is_me ? 'You' : r.display_name || 'A friend';
  return `<li class="${r.is_me ? 'is-me' : ''}">
    <span class="rank" aria-label="Rank ${i + 1}">${i + 1}</span>
    <span class="avatar" aria-hidden="true">${initial(r.is_me ? store.get().settings.name || 'You' : r.display_name)}</span>
    <span class="who"><b>${esc(name)}</b><span class="meta">${r.streak ? `${r.streak}-day streak` : 'No streak yet'}</span></span>
    <span class="xp">${r.week_xp} XP</span>
  </li>`;
}

function badgesHTML() {
  const g = store.get().game;
  return `<ul class="badge-grid">${BADGES.map((b) => {
    const got = g.badges[b.id];
    return `<li class="${got ? '' : 'is-locked'}">${tape(b.name)}<p class="small muted">${esc(b.desc)}</p><p class="meta">${got ? `Earned ${fmtDate(got)}` : 'Locked'}</p></li>`;
  }).join('')}</ul>`;
}

export default function league() {
  const s = store.get();
  const g = s.game;
  const st = streakState(g);
  const lv = levelOf(g.xp);
  const earned = Object.keys(g.badges).length;

  return {
    title: 'League',
    tab: 'league',
    html: `
      <div class="league-head">
        ${mascot(st.doneToday ? 'proud' : 'happy', { size: 72 })}
        <div>
          <h1 class="h2">This week's league</h1>
          <p class="small muted">Earn XP by tidying and finishing focus sessions. The board resets every Monday · ${daysLeftInWeek()} day${daysLeftInWeek() === 1 ? '' : 's'} left.</p>
        </div>
      </div>

      <section class="section" aria-labelledby="board-h">
        <div class="section-head"><h2 class="h3" id="board-h">Standings</h2><span class="meta" id="board-meta"></span></div>
        <div id="board" aria-busy="true"><div class="panel panel-pad"><p class="small muted">Loading the league…</p></div></div>
      </section>

      <section class="section" aria-labelledby="friends-h" id="friends"></section>

      <section class="section" aria-labelledby="stats-h">
        <h2 class="h3" id="stats-h" style="margin-bottom:var(--s3)">Your progress</h2>
        <div class="panel">
          <dl style="margin:0">
            <div class="kv"><dt>Level</dt><dd>${lv.level} · ${esc(lv.title)}</dd></div>
            <div class="kv" style="border-top:1px solid var(--line)"><dt>Total XP</dt><dd style="font-variant-numeric:tabular-nums">${g.xp}</dd></div>
            <div class="kv" style="border-top:1px solid var(--line)"><dt>Current streak</dt><dd>${st.count} day${st.count === 1 ? '' : 's'}</dd></div>
            <div class="kv" style="border-top:1px solid var(--line)"><dt>Best streak</dt><dd>${g.bestStreak} day${g.bestStreak === 1 ? '' : 's'}</dd></div>
            <div class="kv" style="border-top:1px solid var(--line)"><dt>Streak freezes</dt><dd>${g.freezes} of 2</dd></div>
            <div class="kv" style="border-top:1px solid var(--line)"><dt>Tasks done</dt><dd>${g.tasksDone}</dd></div>
            <div class="kv" style="border-top:1px solid var(--line)"><dt>Focus sessions</dt><dd>${g.focusSessions}</dd></div>
          </dl>
        </div>
        <p class="meta" style="margin-top:var(--s3)">You earn a streak freeze every 7 days in a row (up to 2). A freeze saves your streak if you miss one day.</p>
      </section>

      <section class="section" aria-labelledby="badges" tabindex="-1" id="badges-sec">
        <div class="section-head"><h2 class="h3" id="badges">Badges</h2><span class="meta">${earned} of ${BADGES.length}</span></div>
        ${badgesHTML()}
      </section>`,
    mount(el, url) {
      if (url.hash === '#badges') requestAnimationFrame(() => el.querySelector('#badges-sec').scrollIntoView());
      const board = el.querySelector('#board');
      const friends = el.querySelector('#friends');
      let alive = true;

      const solo = () => boardRow({ is_me: true, week_xp: g.weekXp, streak: st.count }, 0);

      async function load() {
        const available = await authAvailable();
        const user = available && (await getUser());
        if (!alive) return;
        if (!user) {
          board.innerHTML = `<ol class="board">${solo()}</ol>`;
          friends.innerHTML = `<div class="panel empty">
            ${icon('users')}
            <h2 class="h3" id="friends-h">Race your friends</h2>
            <p>${available ? 'Sign in to get an invite code. Friends who join see your weekly XP and streak, and you see theirs.' : 'Leagues need accounts, which aren’t switched on for this copy of Tidy Map yet. Your XP and streak still count on this device.'}</p>
            ${available ? '<a class="btn btn-primary" href="/account">Sign in to invite friends</a>' : ''}
          </div>`;
          board.removeAttribute('aria-busy');
          return;
        }
        await syncNow(); // make sure our own row is current
        const sb = await supabase();
        const [{ data: rows, error }, { data: me }] = await Promise.all([
          sb.rpc('friends_leaderboard'),
          sb.from('profiles').select('invite_code').eq('id', user.id).single(),
        ]);
        if (!alive) return;
        board.removeAttribute('aria-busy');
        if (error) {
          board.innerHTML = `<ol class="board">${solo()}</ol><p class="small muted" style="margin-top:var(--s3)">Couldn't load your friends right now. Pull down or come back in a minute.</p>`;
        } else {
          board.innerHTML = `<ol class="board">${rows.map(boardRow).join('')}</ol>`;
          el.querySelector('#board-meta').textContent = rows.length > 1 ? `${rows.length} players` : '';
          if (rows.length > 1 && !store.get().game.hasFriend) store.set((s2) => { s2.game.hasFriend = true; });
        }
        const code = me?.invite_code || '';
        friends.innerHTML = `
          <h2 class="h3" id="friends-h" style="margin-bottom:var(--s3)">Invite friends</h2>
          <div class="panel panel-pad stack-sm">
            <p class="small muted">Your invite code</p>
            <p class="invite-code" id="my-code">${esc(code)}</p>
            <div class="row" style="flex-wrap:wrap">
              <button class="btn btn-primary" id="share" type="button">${icon('share')}Share my code</button>
              <button class="btn btn-secondary" id="copy" type="button">Copy code</button>
            </div>
          </div>
          <form class="field" id="add" novalidate style="margin-top:var(--s4)">
            <label for="fcode">Add a friend by their code</label>
            <div class="row" style="align-items:stretch">
              <input class="input" id="fcode" maxlength="6" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="6 letters, like K7PQ2D" aria-describedby="fcode-err" style="text-transform:uppercase;letter-spacing:.15em">
              <button class="btn btn-secondary" type="submit" style="flex:none">Add friend</button>
            </div>
            <span class="field-error" id="fcode-err" role="alert"></span>
          </form>`;
        const msg = `Race me on Tidy Map this week. Add my code ${code} in the League tab: ${location.origin}/league`;
        friends.querySelector('#share').onclick = async () => {
          if (navigator.share) { try { await navigator.share({ title: 'Tidy Map league', text: msg }); } catch { /* cancelled */ } }
          else { await navigator.clipboard?.writeText(msg); toast('Invite copied. Paste it in a message to a friend.'); }
        };
        friends.querySelector('#copy').onclick = async () => { await navigator.clipboard?.writeText(code); toast('Code copied'); };
        const input = friends.querySelector('#fcode');
        const err = friends.querySelector('#fcode-err');
        const clear = () => { err.textContent = ''; input.removeAttribute('aria-invalid'); };
        input.addEventListener('focus', clear); input.addEventListener('input', clear);
        friends.querySelector('#add').onsubmit = async (e) => {
          e.preventDefault();
          const v = input.value.trim().toUpperCase();
          const bad = (m) => { err.textContent = m; input.setAttribute('aria-invalid', 'true'); input.focus(); };
          if (!/^[A-Z0-9]{6}$/.test(v)) return bad('Codes are 6 letters and numbers.');
          if (v === code) return bad('That’s your own code. Share it with a friend instead.');
          const { data, error: e2 } = await sb.rpc('add_friend', { code: v });
          if (e2) return bad('Couldn’t add a friend right now. Check your connection and try again.');
          if (!data.ok) return bad(data.reason === 'self' ? 'That’s your own code.' : 'No one has that code. Check it with your friend.');
          input.value = '';
          store.set((s2) => { s2.game.hasFriend = true; });
          const events = award('none');
          toast(`${data.name || 'Your friend'} joined your league`);
          if (events.some((x) => x.kind === 'badge')) await showRewards(events, { title: 'New friend!', sub: 'Now you can race each other every week.' });
          load();
        };
      }
      load().catch(() => {
        board.removeAttribute('aria-busy');
        board.innerHTML = `<ol class="board">${solo()}</ol>`;
      });
      return () => { alive = false; };
    },
  };
}
