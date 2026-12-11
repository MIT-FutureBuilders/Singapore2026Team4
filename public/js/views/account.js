// Account (pattern: settings) and the privacy policy page.
import { store } from '../store.js';
import { session } from '../session.js';
import { icon } from '../icons.js';
import { esc, toast, confirmDestroy, timeAgo } from '../ui.js';
import { CONFIG } from '../config.js';
import { go } from '../app.js';
import { api, deviceId } from '../api.js';
import * as auth from '../auth.js';
import { syncNow, forgetSyncState } from '../sync.js';
import { makeZip, dataUrlBytes, download } from '../zip.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function signedOutHTML(available) {
  if (!available) {
    return `<div class="panel panel-pad"><p class="small muted">Accounts aren't switched on for this copy of Tidy Map yet, so everything is saved on this device. You can keep using every feature as a guest.</p></div>`;
  }
  return `
    <p class="small muted">Sign in to get ${CONFIG.userScansPerDay} scans a day, keep your spots on every device and join a league with friends. Your guest progress moves into the account.</p>
    <div class="stack-sm" style="margin-top:var(--s4)">
      <button class="btn btn-secondary btn-block" id="google" type="button">${icon('google')}Continue with Google</button>
      <form id="code-send" class="field" novalidate>
        <label for="email">Or sign in with a code sent by email</label>
        <div class="row" style="align-items:stretch">
          <input class="input" id="email" type="email" autocomplete="email" inputmode="email" placeholder="name@example.com" aria-describedby="email-err">
          <button class="btn btn-primary" type="submit" style="flex:none">Send code</button>
        </div>
        <span class="field-error" id="email-err" role="alert"></span>
      </form>
      <form id="code-verify" class="field" novalidate hidden>
        <label for="code">Enter the 6-digit code we emailed to <span id="code-to"></span></label>
        <div class="row" style="align-items:stretch">
          <input class="input" id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" aria-describedby="code-err" style="letter-spacing:.3em;font-variant-numeric:tabular-nums">
          <button class="btn btn-primary" type="submit" style="flex:none">Sign in</button>
        </div>
        <span class="field-error" id="code-err" role="alert"></span>
        <button class="btn btn-quiet" type="button" id="code-back" style="justify-self:start">Use a different email</button>
      </form>
    </div>`;
}

function signedInHTML(user, me) {
  const last = localStorage.getItem('tidymap.lastSync');
  return `
    <div class="panel">
      <dl style="margin:0">
        <div class="kv"><dt>Signed in as</dt><dd style="overflow-wrap:anywhere">${esc(user.email || '')}</dd></div>
        <div class="kv" style="border-top:1px solid var(--line)"><dt>Signed in with</dt><dd>${auth.signInMethod(user)}</dd></div>
        <div class="kv" style="border-top:1px solid var(--line)"><dt>Scans left today</dt><dd style="font-variant-numeric:tabular-nums">${me ? `${me.scansLeft} of ${me.limit}` : '—'}</dd></div>
        <div class="kv" style="border-top:1px solid var(--line)"><dt>Last synced</dt><dd id="last-sync">${last ? timeAgo(last) : 'Not yet'}</dd></div>
      </dl>
    </div>
    <form class="field" id="name-form" style="margin-top:var(--s4)" novalidate>
      <label for="dname">Name your friends see in the league</label>
      <div class="row" style="align-items:stretch">
        <input class="input" id="dname" maxlength="30" autocomplete="nickname" value="${esc(store.get().settings.name)}" placeholder="Sam">
        <button class="btn btn-secondary" type="submit" style="flex:none">Save name</button>
      </div>
    </form>
    <div class="row" style="margin-top:var(--s4);flex-wrap:wrap">
      <button class="btn btn-secondary" id="sync-now" type="button">${icon('upload')}Sync now</button>
      <button class="btn btn-quiet" id="signout" type="button">Sign out</button>
      ${me?.isAdmin ? `<a class="btn btn-quiet" href="/admin">Open evaluation</a>` : ''}
    </div>`;
}

export function account() {
  const st = store.get();
  const t = st.settings.timeLimit;
  const train = st.training.length;

  return {
    title: 'Account',
    tab: 'account',
    html: `
      <h1 class="h2">Account</h1>

      <section class="settings-group" aria-labelledby="acc-h" aria-busy="true" id="acc">
        <h2 class="h3" id="acc-h">Your account</h2>
        <div class="panel panel-pad"><p class="small muted">Checking sign-in…</p></div>
      </section>

      <section class="settings-group" aria-labelledby="pref-h">
        <h2 class="h3" id="pref-h">Tidying</h2>
        <div class="panel">
          <div class="switch-row" style="grid-template-columns:1fr;gap:var(--s3)">
            <div><p style="font-weight:500" id="tl-l">Time limit</p><p class="small muted">Task lists are planned to fit.</p></div>
            <div class="segmented" role="radiogroup" aria-labelledby="tl-l">
              ${[5, 15, 30, 60].map((m) => `<label><input type="radio" name="tl" value="${m}" ${m === t ? 'checked' : ''}><span>${m === 60 ? '1 hour' : `${m} min`}</span></label>`).join('')}
            </div>
          </div>
          <div class="switch-row" style="grid-template-columns:1fr;gap:var(--s2);border-top:1px solid var(--line)">
            <label for="thr" style="font-weight:500">How sure before matching a spot</label>
            <input type="range" id="thr" min="0.15" max="0.35" step="0.01" value="${st.settings.threshold}" aria-describedby="thr-h">
            <div class="row-between meta" id="thr-h"><span>Match more items</span><span>Only confident matches</span></div>
          </div>
          <div class="switch-row" style="border-top:1px solid var(--line)">
            <div><label for="sync" style="font-weight:500">Sync my storage photos and item memory</label><p class="small muted">Off: photos and item close-ups stay on this device. Spot names, history and streaks always sync once you sign in.</p></div>
            <span class="switch"><input type="checkbox" id="sync" role="switch" ${st.settings.syncPhotos ? 'checked' : ''}><span></span></span>
          </div>
          <a class="switch-row" href="/commit" style="border-top:1px solid var(--line);text-decoration:none;color:inherit;grid-template-columns:1fr auto">
            <div><p style="font-weight:500">Commit mode</p><p class="small muted">${st.commit.enabled ? `On: ${st.commit.minutes} focus minutes a day` : 'Off: a daily focus session that keeps your streak honest'}</p></div>
            ${icon('chev', { cls: 'chev' })}
          </a>
        </div>
      </section>

      <section class="settings-group" aria-labelledby="data-h">
        <h2 class="h3" id="data-h">Your data</h2>
        <ul class="list">
          <li><button class="list-row" id="dl" style="grid-template-columns:24px 1fr auto;min-height:56px">${icon('download')}<span>Download my data</span><span class="meta">JSON</span></button></li>
          ${train ? `<li><button class="list-row" id="yolo" style="grid-template-columns:24px 1fr auto;min-height:56px">${icon('download')}<span>Export training photos</span><span class="meta">${train} · YOLO zip</span></button></li>` : ''}
          <li><a class="list-row" href="/privacy" style="grid-template-columns:24px 1fr auto;min-height:56px">${icon('shield')}<span>Privacy policy</span>${icon('chev', { cls: 'chev' })}</a></li>
          <li><button class="list-row" id="wipe" style="grid-template-columns:24px 1fr;min-height:56px;color:var(--brick)">${icon('trash')}<span>Delete all data on this device</span></button></li>
          <li id="del-acc-li" hidden><button class="list-row" id="del-acc" style="grid-template-columns:24px 1fr;min-height:56px;color:var(--brick)">${icon('trash')}<span>Delete my account</span></button></li>
        </ul>
        <p class="meta" style="margin-top:var(--s3)">${st.spots.length} spot${st.spots.length === 1 ? '' : 's'}, ${st.memory.length} remembered item${st.memory.length === 1 ? '' : 's'}, ${st.history.length} ${st.history.length === 1 ? 'tidy' : 'tidies'} saved on this device.</p>
      </section>`,
    mount(el) {
      const acc = el.querySelector('#acc');
      let alive = true;

      async function renderAccount() {
        const available = await auth.authAvailable();
        const user = available ? await auth.getUser() : null;
        if (!alive) return;
        let me = null;
        try { me = await api(`/api/me?device=${deviceId()}`); } catch { /* offline */ }
        if (!alive) return;
        acc.removeAttribute('aria-busy');
        el.querySelector('#del-acc-li').hidden = !user;
        if (user) {
          acc.innerHTML = `<h2 class="h3" id="acc-h">Your account</h2>${signedInHTML(user, me)}`;
          bindSignedIn(user);
        } else {
          acc.innerHTML = `<h2 class="h3" id="acc-h">You're using Tidy Map as a guest</h2>
            <div class="panel" style="margin-bottom:var(--s3)"><dl style="margin:0">
              <div class="kv"><dt>Scans left today</dt><dd style="font-variant-numeric:tabular-nums">${me ? `${me.scansLeft} of ${me.limit}` : `${store.scansLeft(CONFIG.guestScansPerDay)} of ${CONFIG.guestScansPerDay}`}</dd></div>
              <div class="kv" style="border-top:1px solid var(--line)"><dt>Saved on</dt><dd>This device only</dd></div>
            </dl></div>${signedOutHTML(available)}`;
          if (available) {
            bindSignedOut();
            if (new URLSearchParams(location.search).has('signup')) acc.querySelector('#google').focus();
          }
        }
      }

      function bindSignedOut() {
        acc.querySelector('#google').onclick = async (e) => {
          e.currentTarget.disabled = true;
          try { await auth.signInWithGoogle(); } // navigates away
          catch (err) { e.currentTarget.disabled = false; toast(`Couldn't open Google sign-in. ${err.message || 'Try the email code instead.'}`); }
        };
        const email = acc.querySelector('#email');
        const err = acc.querySelector('#email-err');
        const clear = (inp, out) => () => { out.textContent = ''; inp.removeAttribute('aria-invalid'); };
        const fail = (inp, out, msg) => { out.textContent = msg; inp.setAttribute('aria-invalid', 'true'); };
        email.addEventListener('blur', () => { if (email.value && !EMAIL_RE.test(email.value.trim())) fail(email, err, 'Enter an email address like name@example.com.'); });
        email.addEventListener('focus', clear(email, err));
        email.addEventListener('input', clear(email, err));

        const sendForm = acc.querySelector('#code-send');
        const verifyForm = acc.querySelector('#code-verify');
        const code = acc.querySelector('#code');
        const codeErr = acc.querySelector('#code-err');
        code.addEventListener('input', clear(code, codeErr));
        code.addEventListener('focus', clear(code, codeErr));

        sendForm.onsubmit = async (e) => {
          e.preventDefault();
          const addr = email.value.trim();
          if (!EMAIL_RE.test(addr)) { email.focus(); fail(email, err, 'Enter an email address like name@example.com.'); return; }
          const btn = sendForm.querySelector('button[type=submit]');
          btn.disabled = true; btn.textContent = 'Sending…';
          try {
            await auth.sendEmailCode(addr);
            sendForm.hidden = true; verifyForm.hidden = false;
            acc.querySelector('#code-to').textContent = addr;
            code.focus();
          } catch (e2) {
            fail(email, err, /rate/i.test(e2.message) ? 'Too many codes requested. Wait a minute, then try again.' : `Couldn't send the code. ${e2.message || 'Check your connection and try again.'}`);
          } finally { btn.disabled = false; btn.textContent = 'Send code'; }
        };
        acc.querySelector('#code-back').onclick = () => { verifyForm.hidden = true; sendForm.hidden = false; email.focus(); };
        verifyForm.onsubmit = async (e) => {
          e.preventDefault();
          const v = code.value.replace(/\D/g, '');
          if (v.length !== 6) { code.focus(); fail(code, codeErr, 'The code has 6 digits.'); return; }
          const btn = verifyForm.querySelector('button[type=submit]');
          btn.disabled = true; btn.textContent = 'Signing in…';
          try {
            await auth.verifyEmailCode(email.value.trim(), v);
            toast('Signed in');
            // app.js handles the guest-data prompt and sync on SIGNED_IN
            renderAccount();
          } catch (e2) {
            fail(code, codeErr, /expired|invalid/i.test(e2.message) ? 'That code has expired or doesn\'t match. Request a new one.' : `Couldn't sign in. ${e2.message || ''}`);
            btn.disabled = false; btn.textContent = 'Sign in';
          }
        };
      }

      function bindSignedIn() {
        acc.querySelector('#signout').onclick = async () => {
          await auth.signOut();
          forgetSyncState();
          toast('Signed out. Your data stays on this device.');
          renderAccount();
        };
        acc.querySelector('#sync-now').onclick = async (e) => {
          const b = e.currentTarget; b.disabled = true;
          const r = await syncNow();
          b.disabled = false;
          if (r.error) toast('Couldn\'t sync right now. It will retry automatically.');
          else if (r.skipped) toast('You\'re offline. Sync will run when you\'re back online.');
          else { toast('Synced'); acc.querySelector('#last-sync').textContent = 'today'; }
        };
        acc.querySelector('#name-form').onsubmit = (e) => {
          e.preventDefault();
          const v = acc.querySelector('#dname').value.trim().slice(0, 30);
          store.set((s) => { s.settings.name = v; });
          toast(v ? `Friends will see you as ${v}` : 'Name cleared');
        };
      }

      renderAccount();

      el.querySelectorAll('input[name=tl]').forEach((r) => (r.onchange = () => store.set((s) => { s.settings.timeLimit = Number(r.value); })));
      el.querySelector('#thr').onchange = (e) => store.set((s) => { s.settings.threshold = Number(e.target.value); });
      el.querySelector('#sync').onchange = async (e) => {
        store.set((s) => { s.settings.syncPhotos = e.target.checked; });
        const user = await auth.getUser();
        toast(e.target.checked ? (user ? 'Photos and item memory will sync' : 'Photos will sync once you sign in') : 'Photos stay on this device');
      };

      el.querySelector('#dl').onclick = () => {
        download(new Blob([store.export()], { type: 'application/json' }), `tidy-map-data-${new Date().toISOString().slice(0, 10)}.json`);
        toast('Downloaded your data');
      };

      el.querySelector('#yolo')?.addEventListener('click', () => {
        // Each saved correction crop becomes one training image whose box fills the frame.
        const items = store.get().training.filter((x) => x.image);
        const names = [...new Set(items.map((x) => x.label))];
        const files = [];
        items.forEach((x, i) => {
          const base = `${String(i + 1).padStart(4, '0')}-${x.label.replace(/[^a-z0-9]+/gi, '_').slice(0, 30)}`;
          files.push({ name: `images/train/${base}.jpg`, data: dataUrlBytes(x.image) });
          files.push({ name: `labels/train/${base}.txt`, data: `${names.indexOf(x.label)} 0.5 0.5 1 1\n` });
        });
        files.push({ name: 'data.yaml', data: `# Tidy Map corrections, exported ${new Date().toISOString()}\npath: .\ntrain: images/train\nval: images/train\nnames:\n${names.map((n, i) => `  ${i}: ${JSON.stringify(n)}`).join('\n')}\n` });
        download(makeZip(files), `tidy-map-training-${new Date().toISOString().slice(0, 10)}.zip`);
        toast(`Exported ${items.length} training photo${items.length === 1 ? '' : 's'}`);
      });

      el.querySelector('#wipe').onclick = async () => {
        const ok = await confirmDestroy({
          title: 'Delete all Tidy Map data on this device?',
          body: `Removes ${st.spots.length} storage spots, ${st.memory.length} remembered items, your streak and your tidy history from this device. A signed-in account keeps its synced copy. This can’t be undone.`,
          verb: 'Delete all data',
        });
        if (!ok) return;
        await auth.signOut().catch(() => {});
        forgetSyncState();
        store.reset(); session.clear();
        toast('Deleted all data on this device');
        go('/', { replace: true });
      };

      el.querySelector('#del-acc').onclick = async () => {
        const user = await auth.getUser();
        const ok = await confirmDestroy({
          title: `Delete the account ${user?.email || ''}?`,
          body: 'Removes your account, synced spots, history, streak and league place from our server, and all Tidy Map data on this device. This can’t be undone.',
          verb: 'Delete my account',
        });
        if (!ok) return;
        try {
          await api('/api/account/delete', { method: 'POST', body: {} });
        } catch (e) {
          toast(`Couldn't delete your account. ${e.message || 'Check your connection and try again.'}`);
          return;
        }
        await auth.signOut().catch(() => {});
        forgetSyncState();
        store.reset(); session.clear();
        toast('Your account and data are deleted');
        go('/', { replace: true });
      };

      return () => { alive = false; };
    },
  };
}

export function privacy() {
  return {
    title: 'Privacy',
    back: '/account',
    backLabel: 'Back to account',
    noTabs: true,
    html: `
      <article class="prose">
        <h1 class="h2">Privacy policy</h1>
        <p class="lede" style="margin-top:8px">Short version: your room photos stay on your phone.</p>
        <h2 class="h3">What stays on your device</h2>
        <p>Room photos never leave your device. Storage spot photos, item close-ups and item memory stay on it too, unless you turn on photo sync. Photo checks, face blurring, item detection and matching run in your browser. Location data is removed from every photo before it's used.</p>
        <h2 class="h3">What is sent, and to whom</h2>
        <p>To plan your tasks, a text list of items, matched spots and your time limit is sent to Anthropic's API. No photo is included. If an item can't be identified, only a blurred close-up of that one item is sent, at most ${CONFIG.maxIdentifyPerScan} per scan.</p>
        <p>Anthropic doesn't use API data to train its models. Tidy Map deletes any uploaded close-up as soon as the API replies and never stores it.</p>
        <h2 class="h3">If you sign in</h2>
        <p>Your spot names, tidy history, corrections, settings, streak and XP sync to your account (stored with Supabase), so they're on every device. Your league shows friends your name, weekly XP and streak, and nothing else. Photos and item memory only sync if you turn on "Sync my storage photos and item memory". It's off by default.</p>
        <h2 class="h3">Commit mode</h2>
        <p>Focus sessions are timed on your device. Tidy Map can't see which other apps you use: the app list you pick is only used for your reminders and setup guide.</p>
        <h2 class="h3">Your controls</h2>
        <p>Download everything as a JSON file, or delete it, from the Account page at any time. Deleting your account removes your data from our server and this device.</p>
      </article>`,
  };
}
