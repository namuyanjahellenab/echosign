// "Sign" answer mode for the patient or guest: the camera watches for one signed answer, the
// recogniser guesses among the answers the question allows, and the person confirms.
//
//   confident  → "Did you sign: YES?"  [YES — correct] [NO — try again]
//   unsure     → "Not sure — is it one of these?"  [top 3] [None of these]
//   otherwise  → "Didn't catch that. Please sign again."
//   2 misses   → switch to the picture board or the YES / NO buttons
//   no trained signs → the camera preview still opens, with "No signs trained yet, ask staff
//                      to train signs" over it and a Close button; nothing is recognised
//
// The camera runs only while this mode is shown, detection pauses while sign clips play, and
// the camera is released when the person leaves. Frames and guesses live in memory only and
// are dropped after each try: nothing about the person's signing is stored or sent.
import { el, icon } from './ui.js';
import { CameraView } from './vision/camera-view.js';
import { Segmenter } from './vision/segmenter.js';
import { RECOGNISE, decide, recogniseFrames } from './ml/recognise.js';

export class SignAnswer {
  /**
   * @param {HTMLElement} root
   * @param {object} h
   * @param {(e: {gloss, label, value, item?}, confidence: number) => void} h.onAnswer
   * @param {(reason: string) => void} h.onFallback   after RECOGNISE.maxFails misses, or the camera cannot be used
   * @param {(signing: boolean) => void} [h.onSigning]
   * @param {() => void} [h.onClose]   the Close button on the "no signs trained" message
   */
  constructor(root, h) {
    this.h = h;
    this.expected = [];
    this.fails = 0;
    this.state = 'off';      // off | watching | thinking | result | paused
    this.wanted = false;     // the person chose to answer by signing in this visit
    this.paused = false;     // a sign clip is playing
    this.testing = false;
    this.noSigns = '';       // set: preview only, with this message over it (nothing is recognised)

    this.camRoot = el('div', { className: 'sign-cam' });
    this.status = el('p', { className: 'sign-status', role: 'status', 'aria-live': 'polite' });
    this.result = el('div', { className: 'sign-result', hidden: true });
    this.startBtn = el('button', { type: 'button', className: 'btn btn-primary btn-xl' }, [icon('hand'), el('span', { textContent: 'Answer by signing' })]);
    this.startBtn.addEventListener('click', () => { this.wanted = true; this.startCamera(); });
    this.intro = el('div', { className: 'sign-intro' }, [
      el('p', { className: 't-body-lg', textContent: 'Sign your answer to the camera. You will be asked to check it before it is sent. Nothing is recorded.' }),
      this.startBtn,
    ]);
    root.classList.add('sign-answer');
    root.replaceChildren(this.intro, this.camRoot, this.status, this.result);

    this.view = new CameraView(this.camRoot, {
      label: 'Camera for your signed answer',
      fallbacks: [{ label: 'Use the picture board instead', onClick: () => h.onFallback('camera') }],
      onState: (state) => {
        if (state === 'ready') { if (this.noSigns) this.state = 'preview'; else this.watch(); }
        if (['denied', 'no-camera', 'busy', 'unsupported', 'error'].includes(state)) this.state = 'off';
      },
      onFrame: (f) => { if (this.state === 'watching') this.seg.push(f); },
    });
    this.seg = new Segmenter({
      onStart: () => { this.view.setStatus('watching'); this.say('Watching…'); this.h.onSigning?.(true); },
      onEnd: (r) => this.recognise(r.frames),
      onCancel: () => { this.h.onSigning?.(false); this.say('Sign your answer.'); },
    });
    this.camRoot.hidden = true;

    // Over the preview when no trained signs can answer: the person still sees the camera.
    this.noSignsText = el('p', { className: 't-title-md' });
    this.closeBtn = el('button', { type: 'button', className: 'btn btn-primary' }, [icon('close'), el('span', { textContent: 'Close' })]);
    this.closeBtn.addEventListener('click', () => { this.wanted = false; this.stop(); h.onClose?.(); });
    this.overlay = el('div', { className: 'sign-overlay', role: 'status', hidden: true }, [this.noSignsText, this.closeBtn]);
    this.view.stage.append(this.overlay);
  }

  say(text) { this.status.textContent = text; }

  /**
   * '' when trained signs can answer this question; otherwise the message to show over the
   * camera preview. Recognition stays off while it is set.
   */
  setNoSigns(message) {
    this.noSigns = message || '';
    this.noSignsText.textContent = this.noSigns;
    this.overlay.hidden = !this.noSigns;
    if (this.noSigns) {
      this.seg.reset();
      this.result.hidden = true;
      if (this.view.running) this.state = 'preview';
      this.say('');
      this.h.onSigning?.(false);
    } else if (this.view.running && this.state === 'preview') {
      this.watch();
    }
  }

  /** A new question: its allowed answers [{gloss, label, value, item?}] (only the enabled ones). */
  setExpected(expected, { testing = false } = {}) {
    this.expected = expected;
    this.testing = testing;
    this.fails = 0;
    this.result.hidden = true;
    this.seg.reset();
    if (this.state === 'result' || this.state === 'thinking') this.state = this.view.running ? 'watching' : 'off';
    this.say(this.view.running ? 'Sign your answer.' : '');
    if (this.view.running) this.watch();
  }

  /** The sign mode became visible. */
  show() {
    if (this.wanted && !this.view.running) this.startCamera();
    this.intro.hidden = this.wanted;
  }

  /** The sign mode was hidden, or the person left: release the camera. */
  stop() {
    this.seg.reset();
    this.view.stop();
    this.state = 'off';
    this.camRoot.hidden = true;
    this.result.hidden = true;
    this.intro.hidden = this.wanted;
    this.say('');
    this.h.onSigning?.(false);
  }

  /** The visit ended: forget the choice too. */
  reset() { this.stop(); this.wanted = false; this.intro.hidden = false; }

  /** A sign clip started / finished playing: no detection meanwhile. */
  pause() {
    this.paused = true;
    if (this.view.running) { this.view.pause(); this.seg.reset(); this.h.onSigning?.(false); }
  }
  resume() {
    this.paused = false;
    if (this.view.running && this.state === 'watching') this.watch();
  }

  async startCamera() {
    this.intro.hidden = true;
    this.camRoot.hidden = false;
    this.say(this.noSigns ? '' : 'Starting the camera…');
    await this.view.start();
  }

  watch() {
    if (this.noSigns) { this.state = 'preview'; return; } // preview only: nothing to recognise
    if (this.paused) { this.view.pause(); return; }
    this.state = 'watching';
    this.view.resume();
    this.say(this.fails ? 'Please sign again.' : 'Sign your answer.');
  }

  async recognise(frames) {
    this.state = 'thinking';
    this.view.pause();
    this.h.onSigning?.(false);
    this.say('Checking…');
    let d;
    try {
      const { probs, classes } = await recogniseFrames(frames);
      d = decide(probs, classes, this.expected.map((e) => e.gloss));
    } catch {
      this.h.onFallback('error');
      return;
    }
    frames.length = 0; // drop the frames at once
    if (this.state !== 'thinking') return; // question changed meanwhile
    const entry = (g) => this.expected.find((e) => e.gloss === g);
    const tag = this.testing ? ' (testing)' : '';
    this.state = 'result';
    this.view.setStatus('got');

    if (d.kind === 'confident') {
      const e = entry(d.top[0].gloss);
      const p = d.top[0].p;
      const yes = el('button', { type: 'button', className: 'btn yesno-btn is-yes' }, [el('span', { textContent: 'YES — correct' })]);
      const no = el('button', { type: 'button', className: 'btn yesno-btn is-no' }, [el('span', { textContent: 'NO — try again' })]);
      yes.addEventListener('click', () => this.accept(e, p));
      no.addEventListener('click', () => this.miss());
      this.showResult([
        el('p', { className: 't-title-md', textContent: `Did you sign${tag}:` }),
        el('p', { className: 'sign-guess', textContent: e.label }),
        el('div', { className: 'yesno' }, [yes, no]),
      ]);
      this.say(`Did you sign ${e.label}?`);
      yes.focus();
      return;
    }
    if (d.kind === 'unsure' && d.top.length) {
      const btns = d.top.map((t) => {
        const e = entry(t.gloss);
        const b = el('button', { type: 'button', className: 'btn btn-tonal btn-xl sign-choice' }, [el('span', { textContent: e.label })]);
        b.addEventListener('click', () => this.accept(e, t.p));
        return b;
      });
      const none = el('button', { type: 'button', className: 'btn btn-ghost' }, [el('span', { textContent: 'None of these — try again' })]);
      none.addEventListener('click', () => this.miss());
      this.showResult([
        el('p', { className: 't-title-md', textContent: `Not sure — is it one of these?${tag}` }),
        el('div', { className: 'sign-choices' }, btns),
        none,
      ]);
      this.say('Not sure. Is it one of these?');
      btns[0].focus();
      return;
    }
    this.miss("Didn't catch that.");
  }

  showResult(children) {
    this.result.replaceChildren(...children);
    this.result.hidden = false;
  }

  accept(e, p) {
    this.result.hidden = true;
    this.fails = 0;
    this.state = 'watching';
    this.h.onAnswer(e, p);
  }

  miss(text = '') {
    this.fails++;
    this.result.hidden = true;
    if (this.fails >= RECOGNISE.maxFails) {
      this.say('');
      this.h.onFallback('misses');
      return;
    }
    this.watch();
    this.say(`${text ? `${text} ` : ''}Please sign again.`);
  }
}
