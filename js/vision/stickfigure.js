// Replays a stored sample as a moving stick figure (arms and hands), drawn from the landmark
// numbers only. There is no video to replay: none is ever kept.
import { unpackFrame, rawFrameCount } from './features.js';
import { HAND_CONNECTIONS } from './tracker.js';
import { reducedMotion } from '../ui.js';

export class StickFigure {
  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    this.canvas = canvas;
    this.raw = null;
    this.raf = 0;
    this.mirror = true; // shown like a mirror, the same way as the live camera
  }

  /** Play raw frames in a loop (or once, then hold the last frame). */
  play(raw, aspect = 4 / 3, { loop = true } = {}) {
    this.stop();
    this.raw = raw;
    this.aspect = aspect;
    const n = rawFrameCount(raw);
    if (!n) { this.clear(); return; }
    const dur = Math.max(0.2, unpackFrame(raw, n - 1).t / 1000);
    let start = performance.now();
    const tick = () => {
      let t = (performance.now() - start) / 1000;
      if (t > dur + 0.6) {
        if (!loop || reducedMotion.matches) { this.drawAt(dur); return; }
        t = 0;
        start = performance.now();
      }
      this.drawAt(Math.min(t, dur));
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  stop() { cancelAnimationFrame(this.raf); this.raf = 0; }

  clear() {
    const c = this.canvas;
    c.getContext('2d').clearRect(0, 0, c.width, c.height);
  }

  /** Draw the frame at time t (s). */
  drawAt(t) {
    const raw = this.raw;
    const n = rawFrameCount(raw);
    let i = 0;
    while (i < n - 1 && unpackFrame(raw, i + 1).t / 1000 <= t) i++;
    this.drawFrame(unpackFrame(raw, i));
  }

  drawFrame(frame) {
    const c = this.canvas;
    const rect = c.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(rect.width * dpr)), h = Math.max(1, Math.round(rect.height * dpr));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    const css = getComputedStyle(c);
    const teal = css.getPropertyValue('--primary').trim() || '#7CCBC5';
    const dim = css.getPropertyValue('--on-surface-variant').trim() || '#B8C4C4';

    // Fit the 4:3 (or the sample's) image into the canvas, mirrored for display.
    const a = this.aspect || 4 / 3;
    const fitW = Math.min(w, h * a), fitH = fitW / a;
    const ox = (w - fitW) / 2, oy = (h - fitH) / 2;
    const X = (p) => ox + (this.mirror ? 1 - p.x : p.x) * fitW;
    const Y = (p) => oy + p.y * fitH;
    const line = (p, q) => { ctx.beginPath(); ctx.moveTo(X(p), Y(p)); ctx.lineTo(X(q), Y(q)); ctx.stroke(); };
    ctx.lineCap = 'round';

    const P = frame.pose;
    if (P) {
      ctx.strokeStyle = dim;
      ctx.lineWidth = 4 * dpr;
      const v = (p) => p && p.visibility >= 0.3;
      if (v(P.nose)) { ctx.beginPath(); ctx.arc(X(P.nose), Y(P.nose), 0.06 * fitH, 0, Math.PI * 2); ctx.stroke(); }
      const segs = [['leftShoulder', 'rightShoulder'], ['leftShoulder', 'leftElbow'], ['leftElbow', 'leftWrist'], ['rightShoulder', 'rightElbow'], ['rightElbow', 'rightWrist'], ['leftShoulder', 'leftHip'], ['rightShoulder', 'rightHip']];
      for (const [p, q] of segs) if (v(P[p]) && v(P[q])) line(P[p], P[q]);
    }
    ctx.strokeStyle = teal;
    ctx.fillStyle = teal;
    for (const hand of [frame.hands.left, frame.hands.right]) {
      if (!hand) continue;
      ctx.lineWidth = 2.5 * dpr;
      for (const [p, q] of HAND_CONNECTIONS) line(hand.points[p], hand.points[q]);
      for (const p of hand.points) { ctx.beginPath(); ctx.arc(X(p), Y(p), 2.5 * dpr, 0, Math.PI * 2); ctx.fill(); }
    }
  }
}

export { rawFrameCount };
