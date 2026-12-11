// Scan flow (pattern: form, as a sequential flow on one route):
// consent (first time) → camera → photo checks → face-blur preview → processing → /tasks
import { store } from '../store.js';
import { session } from '../session.js';
import { icon } from '../icons.js';
import { esc, toast, tape } from '../ui.js';
import { CONFIG } from '../config.js';
import { drawToCanvas, fileToCanvas, photoChecks, pixelate, detectFaces, loadFaceDetector } from '../photo.js';
import { sceneSVG } from '../sample-room.js';
import { go } from '../app.js';
import { track } from '../game.js';

const STEPS = ['Photo', 'Checks', 'Privacy', 'Tasks'];
const stepBar = (n) => `<div class="flow-steps" role="img" aria-label="Step ${n} of 4: ${STEPS[n - 1]}">${STEPS.map((_, i) => `<i class="${i < n ? 'is-on' : ''}"></i>`).join('')}</div>`;
const wait = (ms) => new Promise((r) => setTimeout(r, matchMedia('(prefers-reduced-motion: reduce)').matches ? Math.min(ms, 150) : ms));

export default function scan(_m, url) {
  const sample = url.searchParams.get('sample') === '1';
  return {
    title: sample ? 'Sample room' : 'Scan my room',
    back: '/',
    backIcon: 'x',
    backLabel: 'Stop scanning',
    noTabs: true,
    html: '<div id="flow"></div>',
    mount(el) {
      const flow = el.querySelector('#flow');
      let stream = null;
      let photo = null; // canvas
      let scansInfo = null;
      const history = []; // manual blur undo stack (ImageData)
      const stopCamera = () => { stream?.getTracks().forEach((t) => t.stop()); stream = null; };

      // ---------- consent ----------
      function consent() {
        flow.innerHTML = `
          <div class="stack-lg">
            <div class="stack">
              <h1 class="h2">Before your first scan</h1>
              <p class="lede">Here's exactly what happens to your photo.</p>
            </div>
            <ul class="list">
              <li class="switch-row" style="grid-template-columns:32px 1fr;align-items:start">${icon('lock')}<div><p style="font-weight:500">Your photo stays on this phone</p><p class="small muted">Photo checks, face blurring and finding items all run on the device. Room photos are never stored on our server.</p></div></li>
              <li class="switch-row" style="grid-template-columns:32px 1fr;align-items:start">${icon('shield')}<div><p style="font-weight:500">Only small pieces go to Anthropic's API</p><p class="small muted">A text list of items, plus a blurred close-up of any item Tidy Map can't identify. Anthropic doesn't train on them and deletes them within about 30 days.</p></div></li>
              <li class="switch-row" style="grid-template-columns:32px 1fr;align-items:start">${icon('face')}<div><p style="font-weight:500">Faces are blurred first</p><p class="small muted">Location data is removed from every photo. Keep people, documents and screens out of the shot.</p></div></li>
            </ul>
            <div class="stack-sm">
              <button class="btn btn-primary btn-block btn-lg" id="agree">Agree and open camera</button>
              <a class="btn btn-quiet btn-block" href="/privacy">Read the privacy policy</a>
            </div>
          </div>`;
        flow.querySelector('#agree').onclick = () => { store.set((s) => { s.settings.consented = true; }); camera(); };
      }

      // ---------- camera ----------
      async function camera() {
        const info = scansInfo;
        flow.innerHTML = `
          ${stepBar(1)}
          <div class="camera" id="cam">
            <video playsinline muted autoplay aria-label="Camera preview"></video>
            <svg class="finder-frame" viewBox="0 0 100 100" preserveAspectRatio="none" fill="none" stroke="currentColor" stroke-width="3" vector-effect="non-scaling-stroke" aria-hidden="true"><path vector-effect="non-scaling-stroke" d="M0 12V0h12M88 0h12v12M100 88v12H88M12 100H0V88"/></svg>
            <p class="cam-tip">Fit the whole mess in. Keep people, documents and screens out.</p>
          </div>
          <div class="camera-bar">
            <label class="btn btn-secondary" style="justify-self:start;padding:0 16px">
              ${icon('image')}<span>Upload</span>
              <input type="file" accept="image/*" id="file" class="visually-hidden">
            </label>
            <button class="shutter-btn" id="snap" aria-label="Take photo"></button>
            <button class="icon-btn tip-left" id="flip" aria-label="Switch camera" data-tip="Switch camera" style="justify-self:end">${icon('flip')}</button>
          </div>
          ${info ? `<p class="meta" style="text-align:center;margin-top:var(--s4)">${info.scansLeft} of ${info.limit} scans left today</p>` : ''}`;

        loadFaceDetector(); // warm up while framing the shot
        const video = flow.querySelector('video');
        let facing = 'environment';
        const open = async () => {
          stopCamera();
          try {
            stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false });
            video.srcObject = stream;
          } catch (e) {
            const why = e?.name === 'NotAllowedError'
              ? 'Camera access is turned off for this site. Allow it in your browser settings, or upload a photo instead.'
              : !window.isSecureContext
                ? 'The camera only works over HTTPS. Upload a photo instead, or open the secure link.'
                : 'No camera was found. Upload a photo of the room instead.';
            flow.querySelector('#cam').insertAdjacentHTML('beforeend', `<div class="camera-empty"><div>${icon('camera')}<p class="h3" style="margin-top:12px">Camera isn't available</p><p>${why}</p></div></div>`);
            flow.querySelector('#snap').setAttribute('aria-disabled', 'true');
          }
        };
        await open();

        flow.querySelector('#flip').onclick = () => { facing = facing === 'environment' ? 'user' : 'environment'; open(); };
        flow.querySelector('#snap').onclick = () => {
          if (!stream || !video.videoWidth) { toast('Upload a photo instead. The camera isn’t on.'); flow.querySelector('#file').click(); return; }
          photo = drawToCanvas(video);
          stopCamera();
          checks();
        };
        flow.querySelector('#file').onchange = async (e) => {
          const f = e.target.files[0];
          if (!f) return;
          try { photo = await fileToCanvas(f); stopCamera(); checks(); }
          catch { toast('That file couldn’t be opened. Try a JPEG or PNG photo.'); }
        };
      }

      // ---------- checks ----------
      function checks() {
        const r = photoChecks(photo);
        const ok = !r.dark && !r.blurry;
        const row = (good, title, detail, ico) => `<li class="${good ? 'is-ok' : 'is-bad'}"><span class="ico">${icon(good ? 'check' : ico)}</span><div><p style="font-weight:500">${title}</p><p class="small muted">${detail}</p></div></li>`;
        flow.innerHTML = `
          ${stepBar(2)}
          <h1 class="h2">${ok ? 'Photo looks good' : 'Let’s retake that'}</h1>
          <div class="camera" style="margin-top:var(--s5);aspect-ratio:auto"><img alt="Your photo" src="${photo.toDataURL('image/jpeg', 0.85)}"></div>
          <ul class="check-list" style="margin-top:var(--s4)">
            ${row(!r.dark, r.dark ? 'Too dark' : 'Bright enough', r.dark ? 'Turn on a light or open the curtains, then retake.' : 'Items should be easy to recognise.', 'sun')}
            ${row(!r.blurry, r.blurry ? 'A bit blurry' : 'Sharp', r.blurry ? 'Hold the phone still with both hands, or lean on a doorframe.' : 'Edges are crisp enough to find small items.', 'focus')}
            ${row(true, `Resized to ${Math.max(photo.width, photo.height)} px`, 'Location data removed.', 'check')}
          </ul>
          <div class="stack-sm" style="margin-top:var(--s5)">
            ${ok
              ? `<button class="btn btn-primary btn-block btn-lg" id="next">Blur faces and continue</button><button class="btn btn-quiet btn-block" id="retake">Retake photo</button>`
              : `<button class="btn btn-primary btn-block btn-lg" id="retake">${icon('camera')}Retake photo</button><button class="btn btn-quiet btn-block" id="next">Use this photo anyway</button>`}
          </div>`;
        flow.querySelector('#retake').onclick = camera;
        flow.querySelector('#next').onclick = blur;
      }

      // ---------- face blur preview ----------
      async function blur() {
        flow.innerHTML = `
          ${stepBar(3)}
          <h1 class="h2" id="blur-h">Looking for faces…</h1>
          <p class="lede small" id="blur-sub" style="margin-top:8px">This runs on your phone.</p>
          <div class="blur-stage skel" style="margin-top:var(--s5);aspect-ratio:${photo.width}/${photo.height}"></div>`;
        const res = await detectFaces(photo);
        res.boxes.forEach((b) => pixelate(photo, b, CONFIG.faceExpand));
        const n = res.boxes.length;
        const title = !res.available ? 'Blur any faces by hand' : n ? `We blurred ${n} face${n === 1 ? '' : 's'}` : 'No faces found';
        const sub = !res.available
          ? 'Automatic face blur couldn’t load. Drag over any face, screen or document to blur it.'
          : 'Drag over anything else you’d like hidden, such as a screen or a letter.';

        flow.innerHTML = `
          ${stepBar(3)}
          <h1 class="h2">${title}</h1>
          <p class="lede small" style="margin-top:8px">${sub}</p>
          <div class="blur-stage" style="margin-top:var(--s5)"><canvas aria-label="Your photo. Drag to blur an area."></canvas></div>
          <div class="blur-tools">
            <span class="meta" id="blur-count">${n ? `${n} automatic` : 'Nothing blurred yet'}</span>
            <button class="btn btn-secondary" id="undo" style="min-height:44px">${icon('undo')}Undo blur</button>
          </div>
          <button class="btn btn-primary btn-block btn-lg" id="use" style="margin-top:var(--s5)">Use this photo</button>`;

        const stage = flow.querySelector('.blur-stage');
        const cv = stage.querySelector('canvas');
        cv.width = photo.width; cv.height = photo.height;
        const ctx = cv.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(photo, 0, 0);
        let manual = 0;
        const undoBtn = flow.querySelector('#undo');
        const sync = () => {
          undoBtn.setAttribute('aria-disabled', history.length ? 'false' : 'true');
          undoBtn.style.opacity = history.length ? '' : '.5';
          flow.querySelector('#blur-count').textContent = [n && `${n} automatic`, manual && `${manual} by hand`].filter(Boolean).join(', ') || 'Nothing blurred yet';
        };
        sync();

        let start = null, box = null;
        const pt = (e) => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left), y: (e.clientY - r.top), k: cv.width / r.width }; };
        cv.addEventListener('pointerdown', (e) => {
          start = pt(e); cv.setPointerCapture(e.pointerId);
          box = document.createElement('div'); box.className = 'drag-box'; stage.append(box);
        });
        cv.addEventListener('pointermove', (e) => {
          if (!start) return;
          const p = pt(e);
          Object.assign(box.style, { left: `${Math.min(p.x, start.x)}px`, top: `${Math.min(p.y, start.y)}px`, width: `${Math.abs(p.x - start.x)}px`, height: `${Math.abs(p.y - start.y)}px` });
        });
        const end = (e) => {
          if (!start) return;
          const p = pt(e);
          let [x, y, w, h] = [Math.min(p.x, start.x), Math.min(p.y, start.y), Math.abs(p.x - start.x), Math.abs(p.y - start.y)];
          if (w < 12 && h < 12) { const s = 60; x = p.x - s / 2; y = p.y - s / 2; w = h = s; } // a tap blurs a small square
          history.push(ctx.getImageData(0, 0, cv.width, cv.height));
          pixelate(cv, [x * p.k, y * p.k, w * p.k, h * p.k]);
          manual++; start = null; box.remove(); sync();
        };
        cv.addEventListener('pointerup', end);
        cv.addEventListener('pointercancel', () => { start = null; box?.remove(); });

        undoBtn.onclick = () => {
          if (!history.length) { toast('Nothing to undo'); return; }
          ctx.putImageData(history.pop(), 0, 0); manual = Math.max(0, manual - 1); sync();
        };
        flow.querySelector('#use').onclick = () => { photo = cv;
          if (['localhost', '127.0.0.1'].includes(location.hostname)) {
            const allow = window.confirm(
              'Allow local AI to analyse this entire blurred photo on your computer?'
            );
            sessionStorage.setItem('fullscanConsent', allow ? 'yes' : 'no');
          }
          processing({ faces: n + manual }); };
      }

      // ---------- processing ----------
      async function processing({ faces = 0 } = {}) {
        const steps = sample
          ? [['Checking the photo', 'On your phone'], ['Blurring faces', 'On your phone'], ['Finding items', 'On your phone'], ['Matching items to your storage', 'On your phone'], ['Planning your tasks', 'Text only, no photo']]
          : [['Finding items', 'On your phone'], ['Matching items to your storage', 'On your phone'], ['Planning your tasks', 'Text only, no photo']];
        const imgHTML = sample ? sceneSVG() : `<img alt="Your blurred photo" src="${photo.toDataURL('image/jpeg', 0.85)}">`;
        flow.innerHTML = `
          ${stepBar(4)}
          <div class="proc">
            <h1 class="h2" id="proc-h" aria-live="polite">Reading your room…</h1>
            <div class="scene" aria-hidden="${sample}">${imgHTML}</div>
            <ol class="proc-list" aria-busy="true">${steps.map(([t, w]) => `<li class="is-pending"><span class="dot" aria-hidden="true"></span><span>${t}</span><span class="where">${w}</span></li>`).join('')}</ol>
            <div id="proc-out"></div>
          </div>`;
        const lis = [...flow.querySelectorAll('.proc-list li')];
        const tick = async (i, ms) => { lis[i].className = 'is-active'; await wait(ms); lis[i].className = 'is-done'; };

        if (sample) {
          for (let i = 0; i < lis.length; i++) await tick(i, [500, 500, 900, 700, 800][i]);
          flow.querySelector('.proc-list').setAttribute('aria-busy', 'false');
          flow.querySelector('#proc-h').textContent = 'Found 11 items. 6 short tasks.';
          await wait(600);
          session.startSample();
          track('sampleScans');
          go('/tasks', { replace: true });
          return;
        }

        // Real scan: detector → unsure items → matching → planner.
        const keys = { detect: 0, match: 1, plan: 2 };
        lis.splice(1, 0, (() => {
          const li = document.createElement('li');
          li.className = 'is-pending'; li.hidden = true;
          li.innerHTML = '<span class="dot" aria-hidden="true"></span><span>Checking unsure items</span><span class="where">Blurred close-up only</span>';
          flow.querySelector('.proc-list').insertBefore(li, lis[1]);
          return li;
        })());
        Object.assign(keys, { identify: 1, match: 2, plan: 3 });
        const onStep = (k, state, note) => {
          const li = lis[keys[k]]; if (!li) return;
          li.hidden = false;
          li.className = state === 'active' ? 'is-active' : 'is-done';
          if (note) li.querySelector('.where').textContent = note;
        };
        try {
          const { runScan } = await import('../pipeline.js');
          const out = await runScan(photo, { onStep });
          flow.querySelector('.proc-list').setAttribute('aria-busy', 'false');
          const n = out.items.reduce((a, i) => a + i.count, 0);
          if (!n) {
            flow.querySelector('#proc-h').textContent = 'Nothing out of place found';
            flow.querySelector('#proc-out').innerHTML = `<div class="notice notice-ok">${icon('check')}<p>Either this room is already tidy, or the items are too small to spot. Step back so the floor and surfaces are in view, then retake.</p></div><div class="stack-sm" style="margin-top:var(--s5)"><button class="btn btn-primary btn-block btn-lg" id="again">${icon('camera')}Retake photo</button><a class="btn btn-quiet btn-block" href="/">Go to home</a></div>`;
            flow.querySelector('#again').onclick = camera;
            return;
          }
          flow.querySelector('#proc-h').textContent = `Found ${n} item${n === 1 ? '' : 's'}. ${out.plan.tasks.length} short task${out.plan.tasks.length === 1 ? '' : 's'}.`;
          session.start({
            sample: false,
            photo: photo.toDataURL('image/jpeg', 0.8),
            dims: out.dims,
            items: out.items,
            plan: out.plan,
            planSource: out.planSource,
            planWarning: out.planWarning,
            trace: out.trace,
            planUsage: out.planUsage,
            spots: structuredClone(store.get().spots.map(({ emb, embKey, photo: p, ...rest }) => rest)),
            stats: { faces, sentCrops: out.sentCrops, ms: out.ms, backend: out.backend, usedClip: out.usedClip },
          });
          track('scans'); track('planned', out.plan.tasks.length);
          await wait(500);
          go('/tasks', { replace: true });
        } catch (e) {
          flow.querySelector('.proc-list').setAttribute('aria-busy', 'false');
          lis.forEach((li) => { if (li.className === 'is-active') li.className = 'is-pending'; });
          const noModel = e.code === 'no_model';
          const limit = e.code === 'daily_limit';
          flow.querySelector('#proc-h').textContent = noModel ? 'Item detection isn’t installed yet' : limit ? 'That’s today’s scans' : 'This scan didn’t finish';
          flow.querySelector('#proc-out').innerHTML = `
            <div class="notice ${limit ? 'notice-warn' : 'notice-info'}">${icon('info')}<div><p>${noModel
              ? 'The detector model file (best.onnx) hasn’t been added to the app yet. Your blurred photo stayed on this phone.'
              : esc(e.message || 'Something stopped the scan.')}</p>${e.errorId ? `<button class="btn btn-quiet" id="copy-err" style="padding:0;min-height:44px">Copy error details</button>` : ''}</div></div>
            <div class="stack-sm" style="margin-top:var(--s5)">
              ${noModel || limit ? '<a class="btn btn-primary btn-block btn-lg" href="/scan?sample=1">Try the sample room</a>' : `<button class="btn btn-primary btn-block btn-lg" id="retry">Try again</button>`}
              <a class="btn btn-quiet btn-block" href="/">Go to home</a>
            </div>`;
          flow.querySelector('#retry')?.addEventListener('click', () => processing({ faces }));
          flow.querySelector('#copy-err')?.addEventListener('click', () => { navigator.clipboard?.writeText(`Tidy Map error ${e.errorId}: ${e.message}`); toast('Copied error details'); });
        }
      }

      if (sample) processing();
      else if (!store.get().settings.consented) consent();
      else (async () => {
        let me = null;
        try { const { api, deviceId } = await import('../api.js'); me = await api(`/api/me?device=${deviceId()}`); } catch {}
        if (me && me.scansLeft <= 0) {
          flow.innerHTML = `<div class="empty">${tape(`${me.limit} of ${me.limit} used`, 'is-ghost')}<h1 class="h2">That's today's scans</h1><p>${me.signedIn ? 'You get 20 scans a day. Finish today\u2019s tasks, or come back tomorrow.' : 'Guests get 3 scans a day. Sign in for 20 a day, or try the sample room.'}</p><div class="row" style="flex-wrap:wrap;margin-top:var(--s5)">${me.signedIn ? '' : '<a class="btn btn-primary" style="margin-top:0" href="/account">Sign in for more scans</a>'}<a class="btn btn-secondary" href="/scan?sample=1">Try the sample room</a></div></div>`;
          return;
        }
        scansInfo = me;
        camera();
      })();

      return stopCamera;
    },
  };
}
