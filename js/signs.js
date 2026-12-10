// Sign players.
//
// SignPlayer (patients): the signing avatar (js/avatar/player.js). It plays only motions captured
// from a Deaf signer and approved by a Deaf reviewer; a sign without one shows
// "Sign not made yet: PAIN" with the English words. In testing mode (a staff switch, off by
// default) Draft motions also play, labelled "Draft sign, not reviewed". Patients never see video.
//
// ClipPlayer (staff only, the recorder's reference clip): the original video clip player below.
//
// Plays recorded USL clips (assets/signs/<GLOSS>.mp4 or .webm) one after another, preloading
// the next clip into a second <video> so they join without a gap. Caption chips show which sign
// is playing. Controls: Replay and Slow (0.6x) only.
//
// A missing clip is NEVER faked: the player shows "Sign not recorded yet: <GLOSS>" with the
// English words in large text, then moves on to the next clip.

import { el, icon } from './ui.js';
import { signSpeed } from './prefs.js';
import { AvatarPlayer } from './avatar/player.js';
import { testingMode } from './ml/readiness.js';

/** Staff side: which glosses are being signed and which have no approved sign yet. */
export function glossLine(node, { glosses, missing }) {
  if (!node) return;
  const shown = glosses.filter((g) => !g.startsWith('_'));
  node.hidden = !shown.length;
  node.textContent = `Signing: ${shown.join(' · ')}${missing.length ? `. Not made yet: ${missing.join(', ')}` : ''}`;
}

/** The patient-facing player: the avatar, same API as the old clip player. */
export class SignPlayer extends AvatarPlayer {
  constructor(root, opts = {}) { super(root, { drafts: testingMode, ...opts }); }
}

const SIGN_DIR = './assets/signs/';
const SLOW_RATE = 0.6;
const MISSING_HOLD_MS = 2500;   // how long a "not recorded yet" card stays before moving on

/* ---------------------------------------------------------------- Clip lookup */

// The clips that exist are listed in assets/signs/recorded.json, written by
// tools/list-assets.sh. Reading one list (instead of asking the server for every clip)
// means no failed requests, and it works the same offline.
const RECORDED = `${SIGN_DIR}recorded.json`;
let recorded = null; // Promise<Set<file name>>

function recordedClips() {
  if (!recorded) {
    recorded = fetch(RECORDED, { cache: 'no-cache' })
      .then((res) => (res.ok ? res.json() : { clips: [] }))
      .then((data) => new Set(Array.isArray(data.clips) ? data.clips : []))
      .catch(() => new Set());
  }
  return recorded;
}

/** URL of the clip for a gloss, or null if none is recorded. MP4 first, then WebM. */
export async function findClip(gloss) {
  const files = await recordedClips();
  for (const ext of ['mp4', 'webm']) {
    if (files.has(`${gloss}.${ext}`)) return `${SIGN_DIR}${encodeURIComponent(gloss)}.${ext}`;
  }
  return null;
}

/** Ask the server whether a clip file is really there (Sign clips checklist only). */
export async function probeClip(gloss) {
  for (const ext of ['mp4', 'webm']) {
    const url = `${SIGN_DIR}${encodeURIComponent(gloss)}.${ext}`;
    try {
      const res = await fetch(url, { method: 'HEAD', cache: 'no-cache' });
      if (res.ok) return url;
    } catch { /* offline: treat as not found */ }
  }
  return null;
}

/** Forget what we know, e.g. after clips were added and the list rebuilt. */
export function clearClipCache() {
  recorded = null;
}

/* ---------------------------------------------------------------- Player */

export class ClipPlayer {
  /**
   * @param {HTMLElement} root  empty element to build the player in
   * @param {object} [opts]
   * @param {string} [opts.idleText]  shown before anything has been signed
   * @param {(item: {glosses: string[], text: string}) => void} [opts.onPlay]  called when a sequence starts
   * @param {(item: {glosses: string[], text: string}) => void} [opts.onFinish]  called when it has finished
   */
  constructor(root, opts = {}) {
    this.opts = opts;
    this.slow = false;
    this.rate = signSpeed();
    this.token = 0;
    this.item = null;
    this.urls = [];
    this.holdTimer = 0;

    const makeVideo = () => {
      const v = el('video', { muted: true, playsInline: true, preload: 'auto', disablePictureInPicture: true });
      v.setAttribute('muted', '');
      v.setAttribute('playsinline', '');
      v.setAttribute('aria-hidden', 'true');
      return v;
    };
    this.slots = [{ video: makeVideo(), url: null }, { video: makeVideo(), url: null }];
    this.active = 0;

    this.missingGloss = el('p', { className: 'sp-missing-gloss' });
    this.missingText = el('p', { className: 'sp-missing-text' });
    this.missing = el('div', { className: 'sp-missing', hidden: true }, [this.missingGloss, this.missingText]);

    this.idle = el('div', { className: 'sp-idle' }, [
      icon('hand', 'icon icon-xl'),
      el('p', { textContent: opts.idleText || 'Signs will show here.' }),
    ]);

    this.stage = el('div', { className: 'sp-stage' }, [this.slots[0].video, this.slots[1].video, this.missing, this.idle]);
    this.english = el('p', { className: 'sp-english', hidden: true });
    this.chips = el('ol', { className: 'sp-chips', 'aria-label': 'Signs in this sentence' });
    this.status = el('p', { className: 'visually-hidden', 'aria-live': 'polite' });

    this.replayBtn = el('button', { type: 'button', className: 'btn btn-tonal', disabled: true }, [icon('replay'), el('span', { textContent: 'Replay' })]);
    this.slowBtn = el('button', { type: 'button', className: 'btn btn-tonal btn-toggle', 'aria-pressed': 'false' }, [icon('slow'), el('span', { textContent: 'Slow' })]);
    this.replayBtn.addEventListener('click', () => this.replay());
    this.slowBtn.addEventListener('click', () => this.setSlow(!this.slow));
    // Settings → sign speed applies at once, also to a sign that is playing.
    window.addEventListener('echosign:pref', (e) => { if (e.detail.name === 'signSpeed') this.applyRate(); });

    root.classList.add('sign-player');
    root.replaceChildren(
      this.stage,
      this.english,
      this.chips,
      el('div', { className: 'sp-controls' }, [this.replayBtn, this.slowBtn]),
      this.status,
    );

    for (const [i, slot] of this.slots.entries()) {
      slot.video.addEventListener('ended', () => this.onEnded(i));
      slot.video.addEventListener('error', () => this.onError(i));
    }
  }

  /** Play a sequence once: { glosses: ['HELLO', ...], text: 'Hello' }. */
  async play(item) {
    const token = ++this.token;
    this.stopTimers();
    this.item = { glosses: [...item.glosses], text: item.text };
    this.renderChips();
    this.english.textContent = item.text;
    this.english.hidden = !item.text;
    this.idle.hidden = true;
    this.replayBtn.disabled = false;
    this.opts.onPlay?.(this.item);

    this.urls = await Promise.all(this.item.glosses.map(findClip));
    if (token !== this.token) return; // a newer sequence started meanwhile
    this.playIndex(0, token);
  }

  replay() {
    if (this.item) this.play(this.item);
  }

  /** Slow multiplies the speed chosen in Settings (default 1×) by 0.6. */
  setSlow(on) {
    this.slow = on;
    this.slowBtn.setAttribute('aria-pressed', String(on));
    this.applyRate();
  }

  applyRate() {
    this.rate = signSpeed() * (this.slow ? SLOW_RATE : 1);
    for (const { video } of this.slots) {
      video.defaultPlaybackRate = this.rate;
      video.playbackRate = this.rate;
    }
  }

  /** Stop and clear (e.g. when the visit ends). */
  reset() {
    this.token++;
    this.stopTimers();
    this.item = null;
    for (const slot of this.slots) {
      slot.video.pause();
      slot.video.removeAttribute('src');
      slot.video.load();
      slot.url = null;
      slot.video.classList.remove('is-active');
    }
    this.missing.hidden = true;
    this.idle.hidden = false;
    this.english.hidden = true;
    this.chips.replaceChildren();
    this.replayBtn.disabled = true;
    this.opts.onFinish?.(null); // stopped: anything waiting for the clip can go on
  }

  /* ---- internals ---- */

  stopTimers() {
    clearTimeout(this.holdTimer);
    for (const { video } of this.slots) video.pause();
  }

  renderChips() {
    this.chips.replaceChildren(
      ...this.item.glosses.map((g) => el('li', { className: 'sp-chip', textContent: g })),
    );
  }

  highlight(i) {
    [...this.chips.children].forEach((chip, k) => {
      chip.classList.toggle('is-current', k === i);
      chip.classList.toggle('is-done', k < i);
      if (k === i) chip.setAttribute('aria-current', 'true');
      else chip.removeAttribute('aria-current');
    });
  }

  playIndex(i, token) {
    if (token !== this.token) return;
    this.index = i;
    const n = this.item.glosses.length;
    if (i >= n) {
      this.highlight(-1);
      [...this.chips.children].forEach((c) => c.classList.add('is-done'));
      this.status.textContent = 'Finished. Press Replay to see it again.';
      this.opts.onFinish?.(this.item);
      return;
    }
    this.highlight(i);
    const gloss = this.item.glosses[i];
    const url = this.urls[i];

    if (!url) {
      this.showMissing(gloss);
      this.status.textContent = `Sign not recorded yet: ${gloss}`;
      this.holdTimer = setTimeout(() => this.playIndex(i + 1, token), MISSING_HOLD_MS / this.rate);
      return;
    }

    // Use the slot that already holds this clip (preloaded), otherwise the idle slot.
    let s = this.slots.findIndex((slot) => slot.url === url);
    if (s === -1) s = 1 - this.active;
    const slot = this.slots[s];
    if (slot.url !== url) {
      slot.url = url;
      slot.video.src = url;
    }
    slot.video.defaultPlaybackRate = this.rate;
    slot.video.playbackRate = this.rate;
    try { slot.video.currentTime = 0; } catch { /* not loaded yet */ }

    this.missing.hidden = true;
    this.slots[s].video.classList.add('is-active');
    this.slots[1 - s].video.classList.remove('is-active');
    this.slots[1 - s].video.pause();
    this.active = s;
    this.status.textContent = `Signing: ${gloss}`;

    slot.video.play().catch(() => {
      /* autoplay refused or clip broken: the error handler or Replay takes over */
    });

    // Preload the next recorded clip into the other slot.
    const nextUrl = this.urls[i + 1];
    const other = this.slots[1 - s];
    if (nextUrl && other.url !== nextUrl && nextUrl !== url) {
      other.url = nextUrl;
      other.video.src = nextUrl;
      other.video.load();
    }
  }

  onEnded(s) {
    if (s !== this.active || !this.item) return;
    this.playIndex(this.index + 1, this.token);
  }

  onError(s) {
    const slot = this.slots[s];
    if (!slot.url) return; // src was cleared on purpose
    if (s !== this.active || !this.item || this.urls[this.index] !== slot.url) {
      slot.url = null; // a preload failed; it will be retried when its turn comes
      return;
    }
    // The file exists but cannot be played: say so plainly and move on.
    const gloss = this.item.glosses[this.index];
    slot.url = null;
    slot.video.classList.remove('is-active');
    this.showMissing(gloss, 'This sign clip could not be played');
    const token = this.token;
    this.holdTimer = setTimeout(() => this.playIndex(this.index + 1, token), MISSING_HOLD_MS / this.rate);
  }

  showMissing(gloss, label = 'Sign not recorded yet') {
    for (const slot of this.slots) {
      slot.video.pause();
      slot.video.classList.remove('is-active');
    }
    this.missingGloss.textContent = `${label}: ${gloss}`;
    this.missingText.textContent = this.item.text || gloss;
    this.missing.hidden = false;
  }
}
