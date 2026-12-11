// Camera view used by the camera check, the sign recorder and the patient "Sign" answer.
// Mirrored video (display only), teal skeleton, dashed body outline that turns green when the
// person is well framed, a status pill and framing hint chips. Every state that stops the
// camera (blocked, no camera, unsupported, error) says so plainly and offers the host's
// other ways to answer.

import { el, icon } from '../ui.js';
import { Tracker } from './tracker.js';
import { fastMode } from '../prefs.js';

const STATUS = {
  off: { text: 'Camera off', cls: 'pill-neutral' },
  starting: { text: 'Starting…', cls: 'pill-neutral' },
  getting: { text: 'Getting ready…', cls: 'pill-neutral' },
  adjust: { text: 'Adjust position', cls: 'pill-neutral' },
  ready: { text: 'Ready', cls: 'pill-success' },
  watching: { text: 'Watching…', cls: 'pill-primary' },
  got: { text: 'Got it', cls: 'pill-success' },
  paused: { text: 'Paused', cls: 'pill-neutral' },
};

const MESSAGES = {
  denied: {
    title: 'Camera is blocked',
    text: 'Allow the camera: click the camera icon in the address bar, choose Allow, then press Try again.',
  },
  'no-camera': { title: 'No camera found', text: 'Connect a camera, then press Try again.' },
  busy: { title: 'Camera is in use', text: 'Another app or tab is using the camera. Close it, then press Try again.' },
  unsupported: { title: 'Sign tracking is not available here', text: '' },
  error: { title: 'Sign tracking stopped', text: '' },
};

// Head and shoulders, in the 640×480 frame. Drawn dashed; solid green when framing is good.
const OUTLINE = 'M320 70 a62 70 0 1 1 -0.1 0 Z M170 400 C175 300 230 262 286 254 L354 254 C410 262 465 300 470 400';

export class CameraView {
  /**
   * @param {HTMLElement} root  empty element
   * @param {object} [o]
   * @param {{label: string, icon?: string, onClick: () => void}[]} [o.fallbacks]  shown when the camera cannot be used
   * @param {(frame) => void} [o.onFrame]
   * @param {(state: string) => void} [o.onState]
   * @param {string} [o.label]  accessible name of the camera area
   * @param {boolean} [o.studio] high-accuracy tracking with the face (staff tools only)
   */
  constructor(root, o = {}) {
    this.o = o;
    this.root = root;
    this.status = 'starting';
    this.hintKey = '';
    this.hintAt = 0;
    this.framed = false;

    this.video = el('video', { className: 'cam-video', muted: true, playsInline: true, 'aria-hidden': 'true' });
    this.canvas = el('canvas', { className: 'cam-canvas', 'aria-hidden': 'true' });
    this.outline = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.outline.setAttribute('viewBox', '0 0 640 480');
    this.outline.setAttribute('class', 'cam-outline');
    this.outline.setAttribute('aria-hidden', 'true');
    this.outline.setAttribute('preserveAspectRatio', 'xMidYMid slice');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', OUTLINE);
    this.outline.append(path);

    this.pill = el('span', { className: 'pill cam-status', role: 'status' });
    this.message = el('div', { className: 'cam-message', hidden: true });
    this.stage = el('div', { className: 'cam-stage', role: 'img', 'aria-label': o.label || 'Camera view' }, [
      this.video, this.canvas, this.outline, this.pill, this.message,
    ]);
    this.hints = el('ul', { className: 'chip-row cam-hints', 'aria-label': 'Framing', 'aria-live': 'polite' });
    root.classList.add('cam');
    root.replaceChildren(this.stage, this.hints);

    this.tracker = new Tracker({
      video: this.video,
      canvas: this.canvas,
      onFrame: (f) => this.frame(f),
      onState: (s) => this.state(s),
      studio: !!o.studio, // Sign studio and live mirror: full pose model and the face
    });
    this.stage.classList.add('is-off');
    this.setStatus('off');
  }

  get running() { return this.tracker.running; }

  async start() {
    this.previewing = false;
    this.message.hidden = true;
    this.stage.classList.remove('is-off');
    this.setStatus('starting');
    // Studio-mode cameras follow the Fast mode setting (read at each start).
    this.tracker.fast = !!this.o.studio && fastMode();
    return this.tracker.start();
  }

  stop() {
    this.tracker.stop();
    this.stage.classList.add('is-off');
    this.stage.dataset.framed = 'false';
    this.framed = false;
    this.hints.replaceChildren();
    this.hintKey = '';
    this.setStatus('off');
  }

  pause() { this.tracker.pause(); this.setStatus('paused'); }
  resume() { this.tracker.resume(); this.setStatus(this.framed ? 'ready' : 'adjust'); }

  /** Host sets Ready / Watching… / Got it. */
  setStatus(id) {
    this.status = id;
    const s = STATUS[id] || STATUS.starting;
    this.pill.className = `pill cam-status ${s.cls}`;
    this.pill.textContent = s.text;
  }

  frame(f) {
    const framed = f.framing.ok;
    if (framed !== this.framed) {
      this.framed = framed;
      this.stage.dataset.framed = String(framed);
      if (this.status === 'adjust' || this.status === 'ready') this.setStatus(framed ? 'ready' : 'adjust');
    }
    // Update the chips at most ~3 times a second, and only when they change.
    const key = f.framing.hints.map((h) => h.text).join('|');
    if (key !== this.hintKey && f.t - this.hintAt > 300) {
      this.hintKey = key;
      this.hintAt = f.t;
      this.hints.replaceChildren(...f.framing.hints.map((h) => el('li', {
        className: `hint-chip ${h.ok === true ? 'is-ok' : h.ok === false ? 'is-bad' : ''}`,
      }, [
        h.ok === true ? icon('check', 'icon icon-sm') : null,
        el('span', { textContent: h.text }),
      ])));
    }
    this.o.onFrame?.(f);
  }

  state(s) {
    this.o.onState?.(s.state, s);
    if (s.state === 'preview') {
      // The camera picture shows at once; the models finish loading behind it.
      this.previewing = true;
      this.message.hidden = true;
      this.setStatus('getting');
      if (s.progress > 0 && s.progress < 1) this.pill.textContent = `Getting ready… ${Math.round(s.progress * 100)}%`;
      return;
    }
    if (s.state === 'loading' && this.previewing) {
      if (s.progress > 0 && s.progress < 1) this.pill.textContent = `Getting ready… ${Math.round(s.progress * 100)}%`;
      return;
    }
    if (s.state === 'loading') {
      this.showMessage({
        title: 'Opening the camera…',
        text: s.progress > 0 ? `${Math.round(s.progress * 100)}%. The first time takes a little while; after that it loads from this device.` : 'Asking for the camera…',
        progress: s.progress,
      });
      return;
    }
    if (s.state === 'ready') {
      this.previewing = false;
      this.message.hidden = true;
      this.setStatus(this.framed ? 'ready' : 'adjust');
      return;
    }
    const m = MESSAGES[s.state] || MESSAGES.error;
    this.stop();
    this.showMessage({ title: m.title, text: s.message || m.text, retry: s.state !== 'unsupported', fallbacks: true });
  }

  showMessage({ title, text, progress = null, retry = false, fallbacks = false }) {
    const parts = [
      el('p', { className: 't-title-md', textContent: title }),
      text ? el('p', { className: 't-body-md', textContent: text }) : null,
    ];
    if (progress !== null) {
      const bar = el('div', { className: 'progress', 'aria-hidden': 'true' }, [el('span')]);
      bar.firstChild.style.width = `${Math.round(progress * 100)}%`;
      parts.push(bar);
    }
    const actions = [];
    if (retry) {
      const b = el('button', { type: 'button', className: 'btn btn-primary' }, [icon('replay'), el('span', { textContent: 'Try again' })]);
      b.addEventListener('click', () => this.start());
      actions.push(b);
    }
    if (fallbacks) {
      for (const f of this.o.fallbacks || []) {
        const b = el('button', { type: 'button', className: 'btn btn-tonal' }, [f.icon ? icon(f.icon) : null, el('span', { textContent: f.label })]);
        b.addEventListener('click', f.onClick);
        actions.push(b);
      }
    }
    if (actions.length) parts.push(el('div', { className: 'btn-row' }, actions));
    this.message.replaceChildren(...parts.filter(Boolean));
    this.message.hidden = false;
  }
}
