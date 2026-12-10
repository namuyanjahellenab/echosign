// Plays a list of glosses on the avatar. Same public API as the old video SignPlayer
// (js/signs.js): play({ glosses, text }), replay(), setSlow(on), applyRate(), reset(), with
// caption chips, the "playing now" highlight, Replay and Slow. Plays once automatically.
//
// Between signs it blends from the end of one sign's hold to the start of the next (~150 ms);
// from rest into the first sign and back to rest after the last (~250 ms). Slow = 0.6 × the
// Settings speed. Sampling is by time, so it looks the same at any frame rate.
// A sign without an approved motion is never skipped silently and never replaced: the card
// "Sign not made yet: PAIN" shows while the avatar holds its rest pose, then it carries on.
import { el, icon, reducedMotion } from '../ui.js';
import { signSpeed } from '../prefs.js';
import { restQuaternions } from './rig.js';
import { sampleMotion, blendPoses, ease } from './motion.js';
import { findMotion } from './library.js';

export const TIMING = {
  between: 0.15,     // s, blend from one sign to the next
  restBlend: 0.25,   // s, from rest into the first sign and back to rest
  missingHold: 1.6,  // s, how long "Sign not made yet" shows (at 1×)
};
export const SLOW_RATE = 0.6;

/**
 * Build the timeline for a list of loaded signs: [{ gloss, motion|null }].
 * Returns steps with start time and duration (in "1× seconds").
 * Exported for tests.
 */
export function buildTimeline(signs, { instant = false } = {}) {
  const steps = [];
  let t = 0;
  const push = (s) => { steps.push({ ...s, start: t }); t += s.dur; };
  const blend = (dur) => (instant ? 0 : dur);
  let prev = null; // 'rest' or the previous motion
  signs.forEach((s, i) => {
    if (!s.motion) {
      if (prev && prev !== 'rest') push({ kind: 'blend', index: i, from: { motion: prev, t: prev.hold.end }, to: 'rest', dur: blend(TIMING.restBlend) });
      push({ kind: 'missing', index: i, gloss: s.gloss, dur: TIMING.missingHold });
      prev = 'rest';
      return;
    }
    const m = s.motion;
    const from = !prev || prev === 'rest' ? 'rest' : { motion: prev, t: prev.hold.end };
    push({ kind: 'blend', index: i, from, to: { motion: m, t: m.hold.start }, dur: blend(from === 'rest' ? TIMING.restBlend : TIMING.between) });
    push({ kind: 'motion', index: i, motion: m, t0: m.hold.start, dur: m.hold.end - m.hold.start });
    prev = m;
  });
  if (prev && prev !== 'rest') push({ kind: 'blend', index: signs.length - 1, from: { motion: prev, t: prev.hold.end }, to: 'rest', dur: blend(TIMING.restBlend) });
  return { steps: steps.filter((s) => s.dur > 0 || s.kind === 'missing'), duration: t };
}

/** The pose at timeline time t. */
export function poseAt(timeline, t, rest) {
  const restPose = { quats: rest, expr: {} };
  const at = (p) => (p === 'rest' ? restPose : sampleMotion(p.motion, p.t));
  let step = timeline.steps[timeline.steps.length - 1];
  for (const s of timeline.steps) if (t < s.start + s.dur) { step = s; break; }
  if (!step) return { pose: restPose, step: null };
  const local = Math.min(Math.max(t - step.start, 0), step.dur);
  if (step.kind === 'missing') return { pose: restPose, step };
  if (step.kind === 'motion') return { pose: sampleMotion(step.motion, step.t0 + local), step };
  const u = step.dur ? ease(local / step.dur) : 1;
  return { pose: blendPoses(at(step.from), at(step.to), u, rest), step };
}

export class AvatarPlayer {
  /**
   * @param {HTMLElement} root  empty element to build the player in
   * @param {object} [opts]
   * @param {string} [opts.idleText]
   * @param {(item) => void} [opts.onPlay]    a sequence starts
   * @param {(item) => void} [opts.onFinish]  it has finished (or was stopped)
   * @param {() => boolean} [opts.drafts]     play Draft motions too (testing mode)
   * @param {boolean} [opts.test]             allow "_" test motions (avatar test screen only)
   * @param {(info: {missing: string[], glosses: string[]}) => void} [opts.onSequence]  which signs are missing
   */
  constructor(root, opts = {}) {
    this.opts = opts;
    this.slow = false;
    this.rate = signSpeed();
    this.token = 0;
    this.item = null;
    this.stage = null;
    this.rest = restQuaternions();

    this.stageBox = el('div', { className: 'sp-stage avatar-box' });
    this.missingGloss = el('p', { className: 'sp-missing-gloss' });
    this.missingText = el('p', { className: 'sp-missing-text' });
    this.missing = el('div', { className: 'sp-missing avatar-missing', hidden: true }, [this.missingGloss, this.missingText]);
    this.draftLabel = el('p', { className: 'draft-label', hidden: true, textContent: 'Draft sign, not reviewed' });
    this.testLabel = el('p', { className: 'draft-label', hidden: true, textContent: 'Test motion, not a sign' });
    this.english = el('p', { className: 'sp-english', hidden: true });
    this.chips = el('ol', { className: 'sp-chips', 'aria-label': 'Signs in this sentence' });
    this.status = el('p', { className: 'visually-hidden', 'aria-live': 'polite' });
    this.replayBtn = el('button', { type: 'button', className: 'btn btn-tonal', disabled: true }, [icon('replay'), el('span', { textContent: 'Replay' })]);
    this.slowBtn = el('button', { type: 'button', className: 'btn btn-tonal btn-toggle', 'aria-pressed': 'false' }, [icon('slow'), el('span', { textContent: 'Slow' })]);
    this.replayBtn.addEventListener('click', () => this.replay());
    this.slowBtn.addEventListener('click', () => this.setSlow(!this.slow));
    window.addEventListener('echosign:pref', (e) => { if (e.detail.name === 'signSpeed') this.applyRate(); });

    root.classList.add('sign-player');
    root.replaceChildren(
      el('div', { className: 'avatar-wrap' }, [this.stageBox, this.missing, this.draftLabel, this.testLabel]),
      this.english, this.chips,
      el('div', { className: 'sp-controls' }, [this.replayBtn, this.slowBtn]),
      this.status,
    );
    this.idleText = opts.idleText || 'Signs will show here.';
    this.ensureStage();
    // One renderer for the whole app: when this player comes into view (a screen opens), the
    // avatar canvas moves here.
    new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) this.show();
    }).observe(this.stageBox);
  }

  /** three.js and the avatar load on first use. */
  async ensureStage() {
    if (!this.stagePromise) {
      this.stagePromise = import('./scene.js').then(({ AvatarStage }) => {
        this.stage = new AvatarStage(this.stageBox);
        this.stage.setFallbackText(this.item?.text || '');
        this.stage.ready.then(() => { this.stage.restPose(); this.stage.requestRender(); }, () => {});
        return this.stage;
      });
    }
    return this.stagePromise;
  }

  /** Show this player's avatar (the renderer is shared between screens). */
  async show() {
    const stage = await this.ensureStage();
    await stage.ready.catch(() => {});
    stage.attach();
    stage.requestRender();
  }

  /** Play a sequence once: { glosses: ['HELLO', ...], text: 'Hello' }. */
  async play(item) {
    const token = ++this.token;
    this.item = { glosses: [...item.glosses], text: item.text };
    this.renderChips();
    this.english.textContent = item.text;
    this.english.hidden = !item.text;
    this.replayBtn.disabled = false;
    this.missing.hidden = true;
    this.opts.onPlay?.(this.item);

    const drafts = !!this.opts.drafts?.();
    const found = await Promise.all(this.item.glosses.map((g) => findMotion(g, { drafts, test: !!this.opts.test })));
    if (token !== this.token) return;
    const signs = this.item.glosses.map((g, i) => ({ gloss: g, motion: found[i]?.motion || null, status: found[i]?.status }));
    this.opts.onSequence?.({ glosses: this.item.glosses, missing: signs.filter((s) => !s.motion).map((s) => s.gloss) });

    const stage = await this.ensureStage();
    stage.setFallbackText(item.text);
    let ready = true;
    try { await stage.ready; } catch { ready = false; }
    if (token !== this.token) return;
    if (!ready) {
      // No 3D: the English words show very large instead; still say which signs exist.
      this.highlight(-1);
      this.status.textContent = item.text;
      this.opts.onFinish?.(this.item);
      return;
    }
    stage.attach();
    const timeline = buildTimeline(signs, { instant: reducedMotion.matches });
    let t = 0;
    let shown = -2;
    stage.loop((dt) => {
      if (token !== this.token) return false;
      t += dt * this.rate;
      const { pose, step } = poseAt(timeline, t, this.rest);
      stage.setPose({ ...this.rest, ...pose.quats });
      stage.setExpressions(pose.expr);
      const idx = step ? step.index : -1;
      if (idx !== shown) {
        shown = idx;
        this.showSign(signs[idx], idx);
      }
      if (t >= timeline.duration) {
        stage.restPose();
        this.finish();
        return false;
      }
      return true;
    });
  }

  showSign(s, i) {
    this.highlight(i);
    const missing = s && !s.motion;
    this.missing.hidden = !missing;
    if (missing) {
      this.missingGloss.textContent = `Sign not made yet: ${s.gloss}`;
      this.missingText.textContent = this.item.text || s.gloss;
      this.status.textContent = `Sign not made yet: ${s.gloss}`;
    } else if (s) {
      this.status.textContent = `Signing: ${s.gloss}`;
    }
    const isTest = !!s?.gloss?.startsWith('_');
    this.draftLabel.hidden = !(s?.status === 'draft' && !isTest);
    this.testLabel.hidden = !isTest;
  }

  finish() {
    this.highlight(-1);
    [...this.chips.children].forEach((c) => c.classList.add('is-done'));
    this.missing.hidden = true;
    this.draftLabel.hidden = true;
    this.testLabel.hidden = true;
    this.status.textContent = 'Finished. Press Replay to see it again.';
    this.opts.onFinish?.(this.item);
  }

  replay() { if (this.item) this.play(this.item); }

  setSlow(on) {
    this.slow = on;
    this.slowBtn.setAttribute('aria-pressed', String(on));
    this.applyRate();
  }

  applyRate() { this.rate = signSpeed() * (this.slow ? SLOW_RATE : 1); }

  /** Stop and clear (e.g. when the visit ends). */
  reset() {
    this.token++;
    this.item = null;
    this.stage?.stopLoop();
    if (this.stage?.state === 'ready') { this.stage.restPose(); this.stage.requestRender(); }
    this.stage?.setFallbackText('');
    this.missing.hidden = true;
    this.draftLabel.hidden = true;
    this.testLabel.hidden = true;
    this.english.hidden = true;
    this.chips.replaceChildren();
    this.replayBtn.disabled = true;
    this.opts.onFinish?.(null);
  }

  renderChips() {
    this.chips.replaceChildren(...this.item.glosses.map((g) => el('li', { className: 'sp-chip', textContent: g.startsWith('_') ? 'Test motion, not a sign' : g })));
  }

  highlight(i) {
    [...this.chips.children].forEach((chip, k) => {
      chip.classList.toggle('is-current', k === i);
      chip.classList.toggle('is-done', i >= 0 && k < i);
      if (k === i) chip.setAttribute('aria-current', 'true'); else chip.removeAttribute('aria-current');
    });
  }
}
