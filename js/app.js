// EchoSign Web: app shell, router and Home screen.
import * as session from './session.js';
import { getPref, setPref } from './prefs.js';
import { PACKS, getPack } from './packs/index.js';
import { initWelcome } from './welcome.js';
import { initTalk } from './talk.js';
import { initClips } from './clips.js';
import { $, el, icon, ICONS, timeFmt, reducedMotion } from './ui.js';

const EXIT_MS = 150;

/* ---------------------------------------------------------------- Router */

const screens = new Map(
  [...document.querySelectorAll('section.screen[data-route]')].map((el) => [el.dataset.route, el]),
);
const screenEnter = new Map(); // route -> function called each time the screen is shown
const screenLeave = new Map(); // route -> function called when the screen is left
let activeRoute = null;
let navToken = 0;
let firstRoute = true;

function routeFromHash() {
  return decodeURIComponent(location.hash.replace(/^#/, '')) || 'home';
}

async function showRoute() {
  const wanted = routeFromHash();
  const route = screens.has(wanted) ? wanted : 'not-built';
  const token = ++navToken;

  const prev = activeRoute && screens.get(activeRoute);
  const next = screens.get(route);
  if (route === 'not-built') {
    $('#not-built-name').textContent = labelForRoute(wanted);
  }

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
  if (!firstRoute) {
    next.classList.remove('is-entering');
    void next.offsetWidth; // restart the enter animation
    next.classList.add('is-entering');
  }
  screenEnter.get(route)?.();

  // Move focus to the screen heading so keyboard and screen-reader users land in the new screen.
  if (!firstRoute) {
    window.scrollTo(0, 0);
    next.querySelector('h1')?.focus({ preventScroll: true });
  }
  firstRoute = false;
}

function labelForRoute(route) {
  for (const pack of PACKS) {
    const step = pack.steps.find((s) => s.route === route);
    if (step) return `${pack.name}: ${step.title}`;
  }
  return 'This step';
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

function updateStartButton() {
  $('#start-visit-label').textContent = selectedPack.startLabel;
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
  session.begin(selectedPack.id);
  location.hash = `#${selectedPack.firstRoute}`;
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

let offlineReady = false; // set by the service worker once everything is cached (Phase 6)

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

/* ---------------------------------------------------------------- Inactivity */

for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
  window.addEventListener(type, () => session.touch(), { passive: true, capture: true });
}
session.setIdleHandlers({
  // The "Still there?" warning and the Session cleared screen come in Phase 4.
  onExpire() {
    location.hash = '#home';
  },
});

/* ---------------------------------------------------------------- Session wiring */

session.subscribe((s) => {
  renderRecent(s);
  renderUrgent(s);
  if (!s) bannerHiddenAt = 0;
});

/* ---------------------------------------------------------------- Talk and Sign clips */

// The pack in use: the running visit's pack, otherwise the one picked on Home.
const currentPack = () => getPack(session.current()?.packId || selectedPack.id);

const talk = initTalk({ getPack: currentPack, session });
screenEnter.set('talk', () => talk.enter());
screenLeave.set('talk', () => talk.leave());

const clips = initClips();
screenEnter.set('clips', () => clips.enter());

/* ---------------------------------------------------------------- Welcome and Settings */

const welcome = initWelcome({
  onFinish() {
    setPref('welcomeSeen', '1');
    location.replace('#home'); // replace, so Back does not return to the slides
  },
});
screenEnter.set('welcome', () => welcome.reset());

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

  const splash = $('#splash');
  if (reducedMotion.matches) {
    splash.remove();
  } else {
    splash.classList.add('is-leaving');
    setTimeout(() => splash.remove(), EXIT_MS);
  }
}

boot();
