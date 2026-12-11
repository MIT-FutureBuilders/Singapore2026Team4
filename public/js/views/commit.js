// Commit mode. A daily focus session (20 minutes minimum) that counts toward the streak, plus
// a setup guide that uses the phone's own tools to block the apps the user picks.
// A web app can't lock other apps itself; iOS Screen Time and Android Digital Wellbeing can.
import { store, today } from '../store.js';
import { icon } from '../icons.js';
import { esc, toast, confirmDestroy, sheet } from '../ui.js';
import { mascot, award, streakState } from '../game.js';
import { showRewards } from '../rewards.js';
import { go } from '../app.js';

const APPS = ['Instagram', 'TikTok', 'YouTube', 'Snapchat', 'X', 'Reddit', 'Facebook', 'Netflix', 'Games', 'WhatsApp'];
const MINUTES = [20, 30, 45];
const platformGuess = () => (/iPhone|iPad|iPod/.test(navigator.userAgent) ? 'ios' : /Android/.test(navigator.userAgent) ? 'android' : 'other');
const fmt = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

/* ---------- the focus timer: runs while Tidy Map is on screen, on any page ---------- */
const timer = { running: false, last: 0, id: 0, wake: null, listeners: new Set(), awayAt: 0 };

const todaySession = (s = store.get()) => s.commit.sessions[today()] || { elapsed: 0, done: false };
const target = () => store.get().commit.minutes * 60;

function save(patch) {
  store.set((s) => {
    const d = today();
    s.commit.sessions[d] = { ...todaySession(s), ...patch };
    // keep 60 days
    const keys = Object.keys(s.commit.sessions).sort();
    keys.slice(0, Math.max(0, keys.length - 60)).forEach((k) => delete s.commit.sessions[k]);
  });
}

async function lockScreen(on) {
  try {
    if (on && 'wakeLock' in navigator && document.visibilityState === 'visible') timer.wake = await navigator.wakeLock.request('screen');
    if (!on) { await timer.wake?.release(); timer.wake = null; }
  } catch { /* not supported or denied: the timer still works */ }
}

function tick() {
  if (!timer.running) return;
  const now = performance.now();
  const dt = Math.min(5, (now - timer.last) / 1000); // never count time we were away
  timer.last = now;
  const sess = todaySession();
  const elapsed = Math.min(target(), sess.elapsed + dt);
  save({ elapsed });
  timer.listeners.forEach((l) => l(elapsed));
  if (elapsed >= target()) finish();
}

export function startFocus() {
  if (timer.running || todaySession().done) return;
  timer.running = true;
  timer.last = performance.now();
  timer.id = setInterval(tick, 1000);
  lockScreen(true);
  renderPill();
}

export function pauseFocus() {
  if (!timer.running) return;
  tick();
  timer.running = false;
  clearInterval(timer.id);
  lockScreen(false);
  timer.listeners.forEach((l) => l(todaySession().elapsed));
  renderPill();
}

async function finish() {
  timer.running = false;
  clearInterval(timer.id);
  lockScreen(false);
  save({ elapsed: target(), done: true, finishedAt: new Date().toISOString() });
  renderPill();
  timer.listeners.forEach((l) => l(target()));
  const events = award('focus');
  await showRewards(events, { title: 'Focus session done!', sub: `${store.get().commit.minutes} minutes, no distractions. Pip is impressed.` });
  if (location.pathname === '/commit') go('/commit', { replace: true });
}

document.addEventListener('visibilitychange', () => {
  if (!timer.running) return;
  if (document.visibilityState === 'hidden') { tick(); timer.awayAt = Date.now(); }
  else {
    timer.last = performance.now(); // time away is not counted
    lockScreen(true);
    if (timer.awayAt && Date.now() - timer.awayAt > 3000) toast('Welcome back. The timer paused while you were away.');
    timer.awayAt = 0;
  }
});

// A small "focus running" pill shown on other pages so the session follows you while you tidy.
let pill = null;
function renderPill() {
  const show = timer.running && location.pathname !== '/commit';
  if (!show) { pill?.remove(); pill = null; return; }
  if (!pill) {
    pill = document.createElement('a');
    pill.href = '/commit';
    pill.className = 'focus-pill';
    document.body.append(pill);
  }
  const left = target() - todaySession().elapsed;
  pill.innerHTML = `${icon('focus')}<span>Focus ${fmt(left)} left</span>`;
  pill.setAttribute('aria-label', `Focus session, ${Math.ceil(left / 60)} minutes left. Open the timer`);
}
setInterval(renderPill, 1000);
addEventListener('popstate', renderPill);

/* ---------- guides ---------- */
function guideHTML(platform, apps) {
  const list = apps.length ? apps.join(', ') : 'the apps you picked';
  const url = `${location.origin}/commit?from=app`;
  if (platform === 'ios') {
    return `
      <h3 class="h3">Block apps on iPhone</h3>
      <p class="small muted">Two parts: Screen Time locks the apps, and a Shortcut sends you here when you open one.</p>
      <p style="font-weight:500;margin-top:var(--s3)">1. Lock them with Screen Time</p>
      <ol class="steps-ol small">
        <li>Open <b>Settings</b>, then <b>Screen Time</b>, then <b>App Limits</b>.</li>
        <li>Tap <b>Add Limit</b> and choose ${esc(list)}.</li>
        <li>Set the time you allow yourself each day, then turn on <b>Block at End of Limit</b>.</li>
        <li>For a real lock, set a Screen Time passcode a friend or family member knows.</li>
      </ol>
      <p style="font-weight:500;margin-top:var(--s3)">2. Bounce to Tidy Map when you open one</p>
      <ol class="steps-ol small">
        <li>Open <b>Shortcuts</b>, tap <b>Automation</b>, then <b>New Automation</b> (or <b>+</b>).</li>
        <li>Choose <b>App</b>, pick ${esc(list)}, select <b>Is Opened</b> and <b>Run Immediately</b>.</li>
        <li>Choose <b>New Blank Automation</b>, add the <b>Open URLs</b> action and paste:<br><code style="overflow-wrap:anywhere">${esc(url)}</code></li>
        <li>Tap <b>Done</b>. Opening those apps now shows your focus session first.</li>
      </ol>`;
  }
  if (platform === 'android') {
    return `
      <h3 class="h3">Block apps on Android</h3>
      <ol class="steps-ol small">
        <li>Open <b>Settings</b>, then <b>Digital Wellbeing &amp; parental controls</b>.</li>
        <li>Tap <b>Focus mode</b> (on some phones: <b>Bedtime &amp; focus</b>), and select ${esc(list)}.</li>
        <li>Tap <b>Turn on now</b> before each focus session, or <b>Set a schedule</b> for the same time every day.</li>
        <li>Optional: under <b>Dashboard</b>, set an <b>App timer</b> on each app for a daily limit.</li>
      </ol>
      <p class="small muted" style="margin-top:var(--s3)">Add Tidy Map to your home screen so you can jump back in one tap.</p>`;
  }
  return `
    <h3 class="h3">Block sites on a computer</h3>
    <ol class="steps-ol small">
      <li>Mac: <b>System Settings</b>, <b>Screen Time</b>, <b>App Limits</b>, then add ${esc(list)}.</li>
      <li>Windows: <b>Microsoft Family Safety</b> can set app and website limits for your account.</li>
      <li>Keep this tab open during your session: the timer only runs while Tidy Map is on screen.</li>
    </ol>`;
}

function showGuide() {
  const c = store.get().commit;
  const { panel } = sheet('Set up app blocking', `${guideHTML(c.platform || platformGuess(), c.apps)}
    <div class="stack-sm" style="margin-top:var(--s5)"><button class="btn btn-primary btn-block" data-did>I've set it up</button></div>`);
  panel.querySelector('[data-did]').onclick = () => {
    store.set((s) => { s.commit.setupDone = true; });
    panel.querySelector('[data-close]').click();
    toast('Nice. Your distracting apps now send you here.');
  };
}

/* ---------- views ---------- */
function setupHTML(c) {
  const platform = c.platform || platformGuess();
  return `
    <div class="league-head">
      ${mascot('focus', { size: 72 })}
      <div><h1 class="h2">Commit mode</h1><p class="small muted">Promise Pip ${c.minutes} distraction-free minutes a day. It becomes your daily goal, so your streak only grows when you show up.</p></div>
    </div>
    <form id="commit-form" class="stack" style="margin-top:var(--s6)" novalidate>
      <fieldset class="field" style="border:0;padding:0;margin:0">
        <legend class="h3" style="margin-bottom:var(--s2)">Which apps waste your time?</legend>
        <p class="small muted" style="margin-bottom:var(--s3)">Your phone's own settings will block these during focus. Tidy Map never sees which apps you use.</p>
        <div class="app-pick">${APPS.map((a) => `<label><input type="checkbox" name="app" value="${a}" ${c.apps.includes(a) ? 'checked' : ''}><span>${a}</span></label>`).join('')}</div>
        <span class="field-error" id="apps-err" role="alert"></span>
      </fieldset>
      <div class="field">
        <p class="h3" id="min-l">Daily focus</p>
        <div class="segmented" role="radiogroup" aria-labelledby="min-l">
          ${MINUTES.map((m) => `<label><input type="radio" name="min" value="${m}" ${m === c.minutes ? 'checked' : ''}><span>${m} min</span></label>`).join('')}
        </div>
        <p class="hint">20 minutes is the minimum. It's mandatory once you turn commit mode on.</p>
      </div>
      <div class="field">
        <p class="h3" id="plat-l">Your phone</p>
        <div class="segmented" role="radiogroup" aria-labelledby="plat-l">
          ${[['ios', 'iPhone'], ['android', 'Android'], ['other', 'Computer']].map(([v, l]) => `<label><input type="radio" name="plat" value="${v}" ${v === platform ? 'checked' : ''}><span>${l}</span></label>`).join('')}
        </div>
      </div>
      <div class="panel panel-pad small" style="display:grid;grid-template-columns:24px 1fr;gap:var(--s3)">
        ${icon('info')}
        <p class="muted">Web apps aren't allowed to lock other apps, so Tidy Map uses your phone's Screen Time or Digital Wellbeing to do it. Setup takes about 2 minutes.</p>
      </div>
      <button class="btn btn-primary btn-lg btn-block" type="submit">${c.enabled ? 'Save changes' : 'Turn on commit mode'}</button>
    </form>`;
}

function sessionHTML(c, fromApp) {
  const sess = todaySession();
  const left = target() - sess.elapsed;
  const r = 120, circ = 2 * Math.PI * r;
  const st = streakState();
  return `
    ${fromApp && !sess.done ? `<div class="panel panel-pad" role="status" style="margin-bottom:var(--s4)"><p style="font-weight:500">Pip caught you opening a distracting app.</p><p class="small muted">Finish today's ${c.minutes} minutes first. You've got this.</p></div>` : ''}
    <div class="focus-stage">
      ${mascot(sess.done ? 'proud' : 'focus', { size: 96, label: sess.done ? 'Pip looks proud' : 'Pip is focusing' })}
      <div class="ring" role="timer" aria-live="off" aria-label="Focus time left">
        <svg class="track" viewBox="0 0 260 260" aria-hidden="true"><circle class="bg" cx="130" cy="130" r="${r}"/><circle class="fg" id="ring-fg" cx="130" cy="130" r="${r}" stroke-dasharray="${circ}" stroke-dashoffset="${circ * (left / target())}"/></svg>
        <div class="ring-inner">
          <span class="ring-time" id="ring-time">${sess.done ? 'Done' : fmt(left)}</span>
          <span class="small muted" id="ring-sub">${sess.done ? 'See you tomorrow' : timer.running ? 'Stay with it' : sess.elapsed ? 'Paused' : `${c.minutes} minutes`}</span>
        </div>
      </div>
      ${sess.done
        ? `<p class="lede">Today's focus is done${st.count ? ` · ${st.count}-day streak` : ''}.</p><a class="btn btn-secondary" href="/">Back to home</a>`
        : `<div class="stack-sm" style="width:100%;max-width:360px">
            <button class="btn btn-primary btn-lg btn-block" id="toggle" type="button">${timer.running ? `${icon('pause')}Pause` : `${icon('play')}${sess.elapsed ? 'Resume focus' : 'Start focus'}`}</button>
            <p class="small muted">The timer only counts while Tidy Map is on screen. Spend it tidying:</p>
            <div class="row" style="justify-content:center;flex-wrap:wrap"><a class="btn btn-quiet" href="/scan">Scan a room</a><a class="btn btn-quiet" href="/tasks">My tasks</a></div>
          </div>`}
    </div>
    <section class="section" aria-labelledby="cm-h">
      <h2 class="h3" id="cm-h" style="margin-bottom:var(--s3)">Your commitment</h2>
      <ul class="list">
        <li><button class="list-row" id="guide" style="grid-template-columns:24px 1fr auto;min-height:56px">${icon('lock')}<span>App blocking setup<br><span class="meta">${c.setupDone ? 'Set up' : 'Not set up yet'} · ${esc(c.apps.join(', ') || 'No apps picked')}</span></span>${icon('chev', { cls: 'chev' })}</button></li>
        <li><a class="list-row" href="/commit?edit=1" style="grid-template-columns:24px 1fr auto;min-height:56px">${icon('edit')}<span>Change apps or minutes</span>${icon('chev', { cls: 'chev' })}</a></li>
        <li><button class="list-row" id="off" style="grid-template-columns:24px 1fr;min-height:56px;color:var(--brick)">${icon('x')}<span>Turn off commit mode</span></button></li>
      </ul>
    </section>`;
}

export default function commit(m, url) {
  const c = store.get().commit;
  const editing = !c.enabled || url.searchParams.has('edit');
  const fromApp = url.searchParams.get('from') === 'app';

  return {
    title: 'Commit mode',
    back: '/',
    backLabel: 'Back to home',
    noTabs: !editing,
    html: editing ? setupHTML(c) : sessionHTML(c, fromApp),
    mount(el) {
      renderPill();
      if (editing) {
        const form = el.querySelector('#commit-form');
        const err = el.querySelector('#apps-err');
        form.addEventListener('change', () => { err.textContent = ''; });
        form.onsubmit = (e) => {
          e.preventDefault();
          const apps = [...form.querySelectorAll('input[name=app]:checked')].map((x) => x.value);
          if (!apps.length) { err.textContent = 'Pick at least one app to block during focus.'; form.querySelector('input[name=app]').focus(); return; }
          const wasOn = store.get().commit.enabled;
          store.set((s) => {
            s.commit.enabled = true;
            s.commit.apps = apps;
            s.commit.minutes = Math.max(20, Number(form.min.value) || 20);
            s.commit.platform = form.plat.value;
          });
          go('/commit', { replace: true });
          if (!wasOn) { toast('Commit mode is on. Today\'s goal is your focus session.'); showGuide(); }
          else toast('Changes saved');
        };
        return;
      }

      const time = el.querySelector('#ring-time');
      const sub = el.querySelector('#ring-sub');
      const fg = el.querySelector('#ring-fg');
      const circ = 2 * Math.PI * 120;
      const toggle = el.querySelector('#toggle');
      const paint = (elapsed) => {
        const left = Math.max(0, target() - elapsed);
        if (time) time.textContent = fmt(left);
        if (fg) fg.style.strokeDashoffset = String(circ * (left / target()));
        if (sub) sub.textContent = timer.running ? 'Stay with it' : elapsed ? 'Paused' : `${store.get().commit.minutes} minutes`;
        if (toggle) toggle.innerHTML = timer.running ? `${icon('pause')}Pause` : `${icon('play')}${elapsed ? 'Resume focus' : 'Start focus'}`;
      };
      timer.listeners.add(paint);
      if (toggle) toggle.onclick = () => { timer.running ? pauseFocus() : startFocus(); paint(todaySession().elapsed); };
      if (toggle && (url.searchParams.has('start') || fromApp) && !timer.running) { startFocus(); paint(todaySession().elapsed); }

      el.querySelector('#guide').onclick = showGuide;
      el.querySelector('#off').onclick = async () => {
        const ok = await confirmDestroy({
          title: 'Turn off commit mode?',
          body: 'Your daily goal goes back to finishing one tidy task. Your streak and focus history stay. Remember to remove the Screen Time or Focus mode limits on your phone too.',
          verb: 'Turn off commit mode',
        });
        if (!ok) return;
        pauseFocus();
        store.set((s) => { s.commit.enabled = false; });
        toast('Commit mode is off');
        go('/', { replace: true });
      };
      return () => { timer.listeners.delete(paint); };
    },
  };
}
