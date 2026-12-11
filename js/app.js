// EchoSign Web: app shell, router and Home screen.
import * as session from './session.js';
import { getPref, setPref, fastMode } from './prefs.js';
import { PACKS, getPack, firstRoute as packFirstRoute, stepRoute } from './packs/index.js';
import { initVisit } from './visit.js';
import { initWelcome } from './welcome.js';
import { initTalk } from './talk.js';
import { initClips } from './clips.js';
import { clearClipCache } from './signs.js';
import { initCameraCheck } from './screens/camera-check.js';
import { initSettings } from './screens/settings.js';
import { initStaff, STAFF_ROUTES, isUnlocked as staffUnlocked } from './screens/staff.js';
import { initRecorder } from './screens/recorder.js';
import { initTraining } from './screens/training.js';
import { initAvatarTest } from './screens/avatar-test.js';
import { initMirror } from './screens/mirror.js';
import { preloadVision } from './vision/tracker.js';
import { initStudio } from './screens/studio.js';
import { initInstall } from './install.js';
import { applyAppearance } from './appearance.js';
import { loadLang } from './lang/index.js';
import { $, el, icon, ICONS, timeFmt, reducedMotion } from './ui.js';

const EXIT_MS = 150;

/* ---------------------------------------------------------------- Router */

const screens = new Map(
  [...document.querySelectorAll('section.screen[data-route]')].map((el) => [el.dataset.route, el]),
);
const screenEnter = new Map(); // route -> function(param) called each time the screen is shown
const screenLeave = new Map(); // route -> function called when the screen is left
let activeRoute = null;
let navToken = 0;
let firstRoute = true;

function routeFromHash() {
  return decodeURIComponent(location.hash.replace(/^#/, '')) || 'home';
}

async function showRoute() {
  const wanted = routeFromHash();
  // "visit/triage" -> screen "visit", param "triage"
  const [base, ...rest] = wanted.split('/');
  let param = rest.join('/') || null;
  let route = screens.has(base) ? base : 'not-built';
  // Staff screens open only after the staff PIN; the PIN screen then continues to them.
  if (STAFF_ROUTES.has(route) && !staffUnlocked()) {
    param = wanted;
    route = 'staff';
  }
  const token = ++navToken;

  const prev = activeRoute && screens.get(activeRoute);
  const next = screens.get(route);

  if (prev && prev !== next && !reducedMotion.matches && !firstRoute) {
    prev.classList.add('is-leaving');
    await new Promise((r) => setTimeout(r, EXIT_MS));
    if (token !== navToken) return; // a newer navigation started
  }
  if (prev && prev !== next) screenLeave.get(activeRoute)?.();
  if (prev) {
    prev.classList.remove('is-leaving', 'is-entering');
    prev.hidden = true;
  }

  activeRoute = route;
  next.hidden = false;
  if (!firstRoute && prev !== next) {
    next.classList.remove('is-entering');
    void next.offsetWidth; // restart the enter animation
    next.classList.add('is-entering');
  }
  screenEnter.get(route)?.(param);

  // Move focus to the screen heading so keyboard and screen-reader users land in the new screen.
  if (!firstRoute) {
    window.scrollTo(0, 0);
    next.querySelector('h1')?.focus({ preventScroll: true });
  }
  firstRoute = false;
}


/* ---------------------------------------------------------------- Home */

let selectedPack = getPack(getPref('pack', 'clinic'));

function renderPackPicker() {
  const list = $('#pack-list');
  list.replaceChildren(
    ...PACKS.map((pack) => {
      const input = el('input', {
        type: 'radio',
        name: 'pack',
        value: pack.id,
        checked: pack.id === selectedPack.id,
      });
      input.addEventListener('change', () => selectPack(pack.id));

      const nameId = `pack-name-${pack.id}`;
      const descId = `pack-desc-${pack.id}`;
      input.setAttribute('aria-labelledby', nameId);
      input.setAttribute('aria-describedby', descId);

      return el('label', { className: 'pack-card' }, [
        input,
        el('span', { className: 'pack-icon' }, [icon(pack.icon)]),
        el('span', { className: 'pack-text' }, [
          el('span', { className: 'pack-name', id: nameId, textContent: pack.name }),
          el('span', { className: 'pack-desc', id: descId, textContent: pack.description }),
        ]),
        el('span', { className: 'pack-check' }, [icon('check')]),
      ]);
    }),
  );
}

function selectPack(id) {
  selectedPack = getPack(id);
  setPref('pack', selectedPack.id);
  updateStartButton();
}

/** The running visit for the selected pack, if any (it has reached a step). */
function runningVisit() {
  const s = session.current();
  return s && s.packId === selectedPack.id && s.meta.step ? s : null;
}

function updateStartButton() {
  $('#start-visit-label').textContent = runningVisit()
    ? `Continue ${selectedPack.visitName.toLowerCase()}`
    : selectedPack.startLabel;
  $('#start-visit-icon').setAttribute('href', `${ICONS}#${selectedPack.icon}`);
}

function renderRecent(s) {
  const items = s ? s.recent : [];
  const list = $('#recent-list');
  list.replaceChildren(
    ...items.map((item) => {
      const btn = el('button', { type: 'button', className: 'recent-item', 'aria-label': `Sign again: ${item.text}` }, [
        el('span', { className: 'recent-text' }, [
          el('span', { className: 't-body-lg', textContent: item.text }),
          el('time', {
            className: 'recent-time',
            dateTime: new Date(item.at).toISOString(),
            textContent: timeFmt.format(item.at),
          }),
        ]),
        icon('replay', 'icon icon-sm'),
      ]);
      btn.addEventListener('click', () => {
        talk.queue({ text: item.text, glosses: item.glosses });
        location.hash = '#talk';
      });
      return el('li', {}, [btn]);
    }),
  );
  list.hidden = items.length === 0;
  $('#recent-empty').hidden = items.length > 0;
}

$('#start-visit').addEventListener('click', () => {
  const running = runningVisit();
  session.begin(selectedPack.id);
  const step = running && selectedPack.steps.find((st) => st.id === running.meta.step);
  location.hash = `#${step ? stepRoute(step) : packFirstRoute(selectedPack)}`;
});

/* ---------------------------------------------------------------- HELP and urgent banner */

const URGENT_TEXT = { help: 'help requested' };
let bannerHiddenAt = 0; // urgent flags raised after this time show the banner again

$('#help-btn').addEventListener('click', () => {
  session.flagUrgent('help');
  // Browsers only allow vibration after a real tap.
  if (navigator.vibrate && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate([200, 100, 200]);
});

$('#urgent-hide').addEventListener('click', () => {
  bannerHiddenAt = Date.now();
  renderUrgent(session.current());
  $('#help-btn').focus();
});

function renderUrgent(s) {
  const latest = s && s.urgent.length ? s.urgent[s.urgent.length - 1] : null;
  const show = !!latest && latest.at > bannerHiddenAt;
  $('#urgent-banner').hidden = !show;
  if (show) $('#urgent-reason').textContent = URGENT_TEXT[latest.reason] || latest.reason;
}

/* ---------------------------------------------------------------- Network status pill */

let offlineReady = false; // true once a service worker has cached every app file

function renderNetStatus() {
  const pill = $('#net-status');
  let iconId, text, ok;
  if (offlineReady) {
    [iconId, text, ok] = ['offline-ready', 'Offline ready', true];
  } else if (navigator.onLine) {
    [iconId, text, ok] = ['online', 'Online', false];
  } else {
    [iconId, text, ok] = ['offline', 'Offline', false];
  }
  pill.className = `pill ${ok ? 'pill-success' : 'pill-neutral'}`;
  pill.replaceChildren(icon(iconId, 'icon icon-sm'), el('span', { className: 'pill-text', textContent: text }));
}

window.addEventListener('online', renderNetStatus);
window.addEventListener('offline', renderNetStatus);

/* ---------------------------------------------------------------- Offline: service worker */

// The worker caches every file in its list (sw.js). On each open the app asks it to fetch any
// file still missing ("FILL"); "Offline ready" shows only once nothing is missing.
async function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  try {
    // A newer version took over (files changed and tools/list-assets.sh was rerun): re-read
    // the list of recorded clips from it. The page itself is not reloaded mid-visit.
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      clearClipCache();
      if (updating) location.reload();
    });
    const reg = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
    watchForUpdates(reg);
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data?.type !== 'FILLED') return;
      offlineReady = e.data.missing === 0;
      renderNetStatus();
    });
    const active = (await navigator.serviceWorker.ready).active;
    if (navigator.onLine) active?.postMessage({ type: 'FILL' });
    else { offlineReady = true; renderNetStatus(); } // opened offline from the cache: it is working
  } catch {
    // No offline copy (e.g. a file in the list is missing). The app still works online.
  }
}

/* ---------------------------------------------------------------- Updates */

// Every open (and every return to the screen) asks the server for a newer sw.js. A new
// version installs in the background and then waits; the banner offers to switch. Nothing
// reloads on its own, so a visit in progress is never cut off.
let updating = false;

function watchForUpdates(reg) {
  const offer = () => { if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg); };
  const track = (w) => w?.addEventListener('statechange', offer);
  offer();
  track(reg.installing);
  reg.addEventListener('updatefound', () => track(reg.installing));
  const check = () => { if (navigator.onLine) reg.update().catch(() => {}); };
  check();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
}

function showUpdate(reg) {
  const banner = $('#update-banner');
  // A reload erases the visit (it is only in memory), so say so while one is open.
  $('#update-text').textContent = session.current()
    ? 'Update available, tap to refresh (this ends the visit)'
    : 'Update available, tap to refresh';
  banner.hidden = false;
  banner.onclick = () => {
    if (!reg.waiting) { location.reload(); return; }
    updating = true;
    banner.disabled = true;
    reg.waiting.postMessage({ type: 'SKIP_WAITING' });
  };
}

/* ---------------------------------------------------------------- Install app */

// Home hint and Settings row: the browser's install prompt, or the iPhone instructions.
initInstall();

/* ---------------------------------------------------------------- Shift+R on Home: wipe now */

let homeStatusTimer = 0;
window.addEventListener('keydown', (e) => {
  if (activeRoute !== 'home' || !e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key !== 'R' && e.key !== 'r') return;
  if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]')) return;
  e.preventDefault();
  const had = !!session.current();
  session.wipe();
  const status = $('#home-status');
  status.textContent = had ? 'Session erased.' : 'Nothing to erase. No session is open.';
  clearTimeout(homeStatusTimer);
  homeStatusTimer = setTimeout(() => { status.textContent = ''; }, 4000);
});

/* ---------------------------------------------------------------- Inactivity */

for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
  window.addEventListener(type, () => session.touch(), { passive: true, capture: true });
}
/* ---- "Still there?" warning, 30 seconds before the visit is wiped ---- */

const idleDialog = $('#idle-dialog');
let idleTick = 0;

function closeIdleWarning() {
  clearInterval(idleTick);
  if (idleDialog.open) idleDialog.close();
}

for (const type of ['pointerdown', 'keydown']) {
  // Any activity (including "Keep going") keeps the visit and closes the warning.
  window.addEventListener(type, () => { if (idleDialog.open) closeIdleWarning(); }, { capture: true });
}
idleDialog.addEventListener('cancel', () => session.touch()); // Escape also keeps going
$('#idle-keep').addEventListener('click', () => { session.touch(); closeIdleWarning(); });

session.setIdleHandlers({
  onWarn(msLeft) {
    let left = Math.round(msLeft / 1000);
    $('#idle-count').textContent = String(left);
    if (!idleDialog.open) idleDialog.showModal();
    $('#idle-keep').focus();
    clearInterval(idleTick);
    idleTick = setInterval(() => {
      left = Math.max(0, left - 1);
      $('#idle-count').textContent = String(left);
    }, 1000);
  },
  onExpire() {
    closeIdleWarning();
    endedPack = currentPackAtWipe;
    location.hash = '#cleared/timeout';
  },
});

/* ---------------------------------------------------------------- Session wiring */

let endedPack = null;          // which pack the last visit used (for the "ended" wording)
let currentPackAtWipe = null;

session.subscribe((s) => {
  if (s?.packId) currentPackAtWipe = getPack(s.packId);
  renderRecent(s);
  renderUrgent(s);
  updateStartButton();
  if (!s) bannerHiddenAt = 0;
});

/* ---------------------------------------------------------------- Talk and Sign clips */

// The pack in use: the running visit's pack, otherwise the one picked on Home.
const currentPack = () => getPack(session.current()?.packId || selectedPack.id);

const talk = initTalk({ getPack: currentPack, session });
screenEnter.set('talk', () => { talk.enter(); preloadVision(); });
screenLeave.set('talk', () => talk.leave());

const clips = initClips();
screenEnter.set('clips', () => clips.enter());

const staff = initStaff();
screenEnter.set('staff', (param) => { staff.enter(param); preloadVision(); preloadVision({ studio: true, fast: fastMode() }); });

const recorder = initRecorder();
screenEnter.set('record', () => recorder.enter());
screenLeave.set('record', () => recorder.leave());

const training = initTraining();
screenEnter.set('train', () => training.enter());
screenLeave.set('train', () => training.leave());

const avatarTest = initAvatarTest();
screenEnter.set('avatar-test', () => avatarTest.enter());

const studio = initStudio();
screenEnter.set('studio', (param) => studio.enter(param));
screenLeave.set('studio', () => studio.leave());

const mirror = initMirror();
screenEnter.set('mirror', () => mirror.enter());
screenLeave.set('mirror', () => mirror.leave());

const cameraCheck = initCameraCheck();
screenLeave.set('camera-check', () => cameraCheck.leave());
// Never leave the camera on in the background.
window.addEventListener('pagehide', () => cameraCheck.leave());
document.addEventListener('visibilitychange', () => { if (document.hidden) cameraCheck.leave(); });

/* ---------------------------------------------------------------- Visit flow, end and cleared */

const endDialog = $('#end-dialog');

const visit = initVisit({
  session,
  getPack: currentPack,
  onEndRequested(pack) {
    const noun = pack.endLabel.replace(/^End /, '');
    $('#end-title').textContent = `End this ${noun}?`;
    $('#end-text').textContent = `All information from this ${noun} will be erased. This cannot be undone.`;
    $('#end-confirm-label').textContent = `${pack.endLabel} and erase`;
    endDialog.showModal();
    $('#end-cancel').focus();
  },
});
screenEnter.set('visit', (stepId) => { visit.enter(stepId); preloadVision(); });
screenLeave.set('visit', () => visit.leave());

$('#end-cancel').addEventListener('click', () => endDialog.close());
$('#end-confirm').addEventListener('click', () => {
  endedPack = currentPack();
  endDialog.close();
  session.wipe();
  location.hash = '#cleared';
});

$('#edit-cancel').addEventListener('click', () => $('#edit-dialog').close(''));

screenEnter.set('cleared', (param) => {
  $('#cleared-title').textContent = endedPack?.endedTitle || 'Visit ended';
  $('#cleared-timeout').hidden = param !== 'timeout';
});

/* ---------------------------------------------------------------- Welcome and Settings */

const welcome = initWelcome({
  onFinish() {
    setPref('welcomeSeen', '1');
    location.replace('#home'); // replace, so Back does not return to the slides
  },
});
screenEnter.set('welcome', () => welcome.reset());

const settings = initSettings();
screenEnter.set('settings', () => settings.enter());

$('#show-welcome').addEventListener('click', () => {
  setPref('welcomeSeen', '0');
  location.hash = '#welcome';
});

/* ---------------------------------------------------------------- Boot */

const SPLASH_MS = 5000;

/** Resolves after 5 s from page start, or as soon as the person taps / presses a key. */
function splashTime() {
  const splash = $('#splash');
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      splash.removeEventListener('pointerdown', done);
      window.removeEventListener('keydown', done);
      resolve();
    };
    // performance.now() counts from page start, so the wait matches the CSS progress bar.
    const timer = setTimeout(done, Math.max(0, SPLASH_MS - performance.now()));
    splash.addEventListener('pointerdown', done);
    window.addEventListener('keydown', done);
  });
}

async function waitForAssets() {
  const logo = $('#splash-logo');
  const logoReady = logo.decode ? logo.decode().catch(() => {}) : Promise.resolve();
  const fontsReady = document.fonts
    ? Promise.all([400, 500, 600, 700].map((w) => document.fonts.load(`${w} 16px "Lexend Deca"`))).catch(() => {})
    : Promise.resolve();
  await Promise.all([logoReady, fontsReady]);
}

async function boot() {
  applyAppearance();
  await loadLang(getPref('lang'));
  renderPackPicker();
  updateStartButton();
  renderRecent(session.current());
  renderUrgent(session.current());
  renderNetStatus();

  await Promise.all([waitForAssets(), splashTime()]);

  // First launch: show the welcome slides before Home.
  if (getPref('welcomeSeen') !== '1') history.replaceState(null, '', '#welcome');

  $('#app').hidden = false;
  window.addEventListener('hashchange', showRoute);
  await showRoute();

  registerServiceWorker();

  const splash = $('#splash');
  if (reducedMotion.matches) {
    splash.remove();
  } else {
    splash.classList.add('is-leaving');
    setTimeout(() => splash.remove(), EXIT_MS);
  }
}

boot();
