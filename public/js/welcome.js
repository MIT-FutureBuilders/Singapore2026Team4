// First-open intro: Pip jets through space past drifting clutter, lands on a sand planet,
// and the planet becomes the landing page (continue as guest, or sign up).
// Shown once per device, never to signed-in users. Transform/opacity only; with reduced
// motion the landing page simply fades in. A "Skip" button is there from the first frame.
import { mascot } from './game.js';
import { mark } from './icons.js';

const SEEN = 'tidymap.welcomed';

const C = { coral: '#f07a62', sand: '#f4ecdf', sand2: '#e3d3b6', navy: '#14213d', blue: '#6f8fc9', white: '#fffbf5' };
const CLUTTER = [
  // sock
  `<svg viewBox="0 0 48 48"><path d="M18 4h14v20c0 6-4 10-9 14l-6 5c-4 3-10 0-9-5 1-3 3-5 6-7l4-3z" fill="${C.coral}"/><path d="M18 4h14v7H18z" fill="${C.white}"/></svg>`,
  // mug
  `<svg viewBox="0 0 48 48"><rect x="8" y="12" width="24" height="28" rx="4" fill="${C.white}"/><path d="M32 18h4a6 6 0 0 1 0 12h-4" stroke="${C.white}" stroke-width="4" fill="none"/><rect x="8" y="18" width="24" height="6" fill="${C.blue}"/></svg>`,
  // book
  `<svg viewBox="0 0 48 48"><rect x="8" y="6" width="30" height="36" rx="3" fill="${C.blue}"/><rect x="8" y="6" width="6" height="36" rx="2" fill="${C.navy}" opacity=".35"/><rect x="18" y="14" width="14" height="4" rx="2" fill="${C.sand}"/></svg>`,
  // sneaker
  `<svg viewBox="0 0 56 40"><path d="M4 26c0-8 2-16 6-18 4 0 6 6 12 8l14 4c8 2 16 4 16 10v2H4z" fill="${C.white}"/><path d="M4 30h48v4H4z" fill="${C.coral}"/><path d="M16 14l4 3M20 11l4 3" stroke="${C.navy}" stroke-width="2"/></svg>`,
  // t-shirt
  `<svg viewBox="0 0 48 48"><path d="M16 6l-12 8 5 8 5-3v23h20V19l5 3 5-8-12-8c-2 4-6 6-8 6s-6-2-8-6z" fill="${C.sand2}"/></svg>`,
  // charger + cable
  `<svg viewBox="0 0 48 48"><rect x="14" y="6" width="16" height="18" rx="3" fill="${C.white}"/><path d="M18 2v5M26 2v5" stroke="${C.white}" stroke-width="3"/><path d="M22 24c0 10-14 6-12 16s18 4 22 2" stroke="${C.coral}" stroke-width="3" fill="none" stroke-linecap="round"/></svg>`,
  // pencil
  `<svg viewBox="0 0 48 48"><path d="M8 40l4-12 22-22 8 8-22 22z" fill="${C.coral}"/><path d="M8 40l4-12 8 8z" fill="${C.sand}"/><path d="M30 10l8 8" stroke="${C.navy}" stroke-width="2" opacity=".4"/></svg>`,
  // headphones
  `<svg viewBox="0 0 48 48"><path d="M8 30v-6a16 16 0 0 1 32 0v6" stroke="${C.white}" stroke-width="4" fill="none"/><rect x="5" y="28" width="9" height="14" rx="3" fill="${C.coral}"/><rect x="34" y="28" width="9" height="14" rx="3" fill="${C.coral}"/></svg>`,
  // cardboard box
  `<svg viewBox="0 0 48 48"><path d="M6 16l18-8 18 8v20l-18 8-18-8z" fill="${C.sand2}"/><path d="M6 16l18 8 18-8M24 24v20" stroke="${C.navy}" stroke-opacity=".25" stroke-width="2" fill="none"/></svg>`,
];

const FLAME = `<svg class="w-flame" viewBox="0 0 40 60" aria-hidden="true"><path d="M20 0c8 14 14 24 14 36a14 14 0 0 1-28 0C6 24 12 14 20 0z" fill="${C.coral}"/><path d="M20 18c4 8 7 13 7 20a7 7 0 0 1-14 0c0-7 3-12 7-20z" fill="#ffd2c4"/></svg>`;

export function shouldWelcome() {
  if (localStorage.getItem(SEEN)) return false;
  if (localStorage.getItem('tidymap.auth')) return false; // already signed in on this device
  if (/^\/(privacy|admin|commit)/.test(location.pathname)) return false; // deep links go straight in
  return true;
}

export function showWelcome({ onSignUp, onGuest }) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const root = document.createElement('div');
  root.className = 'welcome';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', 'w-title');

  const rnd = (a, b) => a + Math.random() * (b - a);
  const stars = Array.from({ length: 70 }, () => `<i style="left:${rnd(0, 100)}%;top:${rnd(0, 100)}%;width:${rnd(1, 3)}px;height:${rnd(1, 3)}px;opacity:${rnd(0.3, 1)}"></i>`).join('');
  const junk = CLUTTER.concat(CLUTTER.slice(0, 5)).map((svg, i) => `<span class="w-junk" data-i="${i}" style="top:${rnd(6, 86)}%;width:${rnd(30, 64)}px">${svg}</span>`).join('');

  root.innerHTML = `
    <div class="w-space" aria-hidden="true"><div class="w-stars">${stars}</div><div class="w-stars w-stars-2">${stars}</div>${junk}</div>
    <div class="w-planet" aria-hidden="true"></div>
    <div class="w-sand" aria-hidden="true"></div>
    <button class="w-skip" type="button">Skip intro</button>
    <div class="w-land">
      <div class="w-brand">${mark}<span>Tidy Map</span></div>
      <div class="w-slot"><div class="w-pip">${FLAME}${mascot('cheer', { size: 150, label: 'Pip, the Tidy Map mascot' })}</div></div>
      <div class="w-copy">
        <h1 class="w-title" id="w-title">Every thing<br>has a home.</h1>
        <p class="w-sub">Snap one photo of a messy room. Pip, your AI tidying agent, works out where each thing lives and turns it into a 10-minute plan.</p>
        <ul class="w-points">
          <li><b>Seconds</b><span>from photo to plan</span></li>
          <li><b>On-device</b><span>your photos stay private</span></li>
          <li><b>Streaks</b><span>race your friends</span></li>
        </ul>
        <div class="w-actions">
          <button class="btn btn-primary btn-lg btn-block" data-signup type="button">Sign up free</button>
          <button class="btn btn-secondary btn-lg btn-block" data-guest type="button">Continue as guest</button>
          <p class="w-fine">Guests get 3 scans a day. Signing up gives 20, syncs your spots and unlocks the league.</p>
        </div>
      </div>
    </div>`;
  document.body.append(root);
  document.documentElement.style.overflow = 'hidden';

  const $ = (s) => root.querySelector(s);
  const anims = [];
  const A = (el, kf, opt) => { if (!el) return null; const a = el.animate(kf, { fill: 'both', easing: 'cubic-bezier(.2,.7,.2,1)', ...opt }); anims.push(a); return a; };
  const copyEls = [$('.w-brand'), $('.w-title'), $('.w-sub'), $('.w-points'), $('.w-actions')];

  function showLanding(instant) {
    root.classList.add('is-landed');
    $('.w-skip').hidden = true;
    const d = instant ? 0 : 1;
    A($('.w-sand'), [{ opacity: 0 }, { opacity: 1 }], { duration: 500 * d || 1 });
    copyEls.forEach((el, i) => A(el, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: instant ? 200 : 400, delay: instant ? 0 : 250 + i * 90 }));
    setTimeout(() => $('[data-signup]').focus({ preventScroll: true }), instant ? 50 : 700);
  }

  function finish() {
    anims.forEach((a) => a.finish?.());
    anims.length = 0;
    root.querySelectorAll('.w-junk, .w-stars').forEach((e) => e.getAnimations().forEach((a) => a.cancel()));
    root.classList.add('is-skipped');
    showLanding(true);
  }

  if (reduce) {
    root.classList.add('is-reduced');
    showLanding(true);
  } else {
    // stars drift (two depths), clutter tumbles past
    root.querySelectorAll('.w-stars').forEach((s, i) => A(s, [{ transform: 'translateX(0)' }, { transform: `translateX(-${i ? 18 : 8}%)` }], { duration: 5000, easing: 'linear' }));
    root.querySelectorAll('.w-junk').forEach((j, i) => {
      const dur = rnd(2200, 3600), rot = rnd(-260, 260);
      A(j, [
        { transform: `translateX(${110 + rnd(0, 30)}vw) rotate(0deg)`, opacity: 1 },
        { transform: `translateX(-30vw) translateY(${rnd(-12, 12)}vh) rotate(${rot}deg)`, opacity: 1 },
      ], { duration: dur, delay: i * 140, easing: 'linear' });
    });
    // Pip swoops in from the bottom left, loops through the clutter, and settles into place
    const pip = $('.w-pip');
    A(pip, [
      { transform: 'translate(-75vw, 55vh) rotate(-30deg) scale(.55)', offset: 0 },
      { transform: 'translate(-22vw, 4vh) rotate(18deg) scale(.7)', offset: 0.3 },
      { transform: 'translate(24vw, -10vh) rotate(-12deg) scale(.75)', offset: 0.55 },
      { transform: 'translate(6vw, -30vh) rotate(8deg) scale(.85)', offset: 0.75 },
      { transform: 'translate(0, -16vh) rotate(0deg) scale(1)', offset: 0.9 },
      { transform: 'translate(0, 0) rotate(0deg) scale(1)', offset: 1 },
    ], { duration: 3400, easing: 'cubic-bezier(.45,.05,.35,1)' });
    A($('.w-flame'), [{ opacity: 1 }, { opacity: 1, offset: 0.88 }, { opacity: 0 }], { duration: 3500, easing: 'linear' });
    // the sand planet rises to meet Pip, then fills the screen
    const slot = $('.w-slot').getBoundingClientRect();
    const planet = $('.w-planet');
    planet.style.top = `${slot.bottom - 8}px`;
    A(planet, [{ transform: 'translate(-50%, 70vh)' }, { transform: 'translate(-50%, 0)' }], { duration: 1100, delay: 2300 });
    A($('.w-space'), [{ opacity: 1 }, { opacity: 0 }], { duration: 500, delay: 3500 });
    const t = setTimeout(() => showLanding(false), 3450);
    $('.w-skip').onclick = () => { clearTimeout(t); finish(); };
  }

  const close = (cb) => {
    localStorage.setItem(SEEN, new Date().toISOString());
    document.documentElement.style.overflow = '';
    root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: reduce ? 1 : 250, fill: 'forwards' }).onfinish = () => root.remove();
    cb?.();
  };
  $('[data-signup]').onclick = () => close(onSignUp);
  $('[data-guest]').onclick = () => close(onGuest);
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (!root.classList.contains('is-landed')) $('.w-skip').click(); }
    if (e.key === 'Tab') { // keep focus inside
      const f = [...root.querySelectorAll('button:not([hidden])')];
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f.at(-1).focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    }
  });
  $('.w-skip').focus({ preventScroll: true });
}
