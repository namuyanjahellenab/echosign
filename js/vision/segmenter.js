// Finds where a sign starts and ends in the stream of tracker frames.
//
// A sign starts when a hand is raised above the hip line and moving. It ends when the hands
// drop below the hip line, or stay still for 0.6 s. Shorter than 0.4 s is ignored (a twitch);
// at 4 s it is cut. The manual start()/stop() always overrides the automatic detection.
//
//   const seg = new Segmenter({ onStart, onEnd, onCancel });
//   seg.push(frame)   for every tracker frame (frame.t in ms)
//   onEnd({ frames, start, end, manual })   frames: the tracker frames of the sign

export const SEGMENT = {
  minDuration: 0.4,    // s
  maxDuration: 4,      // s
  stillFor: 0.6,       // s without movement ends a sign
  dropFor: 0.15,       // s with no hand raised ends a sign
  moveSpeed: 0.6,      // shoulder widths per second counts as "moving"
  startFrames: 2,      // raised + moving frames in a row needed to start
  preRoll: 0.15,       // s kept from before the start
  postRoll: 0.1,       // s kept after the end
  hipFallback: 1.5,    // hips not visible: hip line = shoulder line + this × shoulder width
  manualMax: 8,        // s, a manual capture is cut here
};

const VIS = 0.3;

/** Body scale and hip line (iso units: x × aspect, y) for one frame, or null without a person. */
export function bodyFrame(frame) {
  const p = frame.pose;
  const a = frame.aspect || 4 / 3;
  if (!p || p.leftShoulder.visibility < VIS || p.rightShoulder.visibility < VIS) return null;
  const sx = (p.leftShoulder.x + p.rightShoulder.x) / 2 * a;
  const sy = (p.leftShoulder.y + p.rightShoulder.y) / 2;
  const s = Math.hypot((p.leftShoulder.x - p.rightShoulder.x) * a, p.leftShoulder.y - p.rightShoulder.y);
  if (s < 1e-3) return null;
  const hipsSeen = p.leftHip?.visibility >= VIS && p.rightHip?.visibility >= VIS;
  const hipY = hipsSeen ? (p.leftHip.y + p.rightHip.y) / 2 : sy + SEGMENT.hipFallback * s;
  return { sx, sy, s, hipY, aspect: a };
}

export class Segmenter {
  constructor({ onStart = () => {}, onEnd = () => {}, onCancel = () => {}, config = {} } = {}) {
    this.cfg = { ...SEGMENT, ...config };
    Object.assign(this, { onStart, onEnd, onCancel });
    this.reset();
  }

  reset() {
    this.state = 'idle';      // idle | active | manual
    this.buffer = [];         // recent frames (pre-roll) while idle
    this.frames = [];         // frames of the current sign
    this.prev = null;         // { t, hands: {left:[x,y], right:[x,y]} } for speed
    this.lastBody = null;
    this.streak = 0;
    this.lastMove = 0;
    this.lastRaised = 0;
    this.startT = 0;
    this.endAt = 0;
  }

  get active() { return this.state !== 'idle'; }

  /** Manual Start: capture everything until stop(). */
  start(t = performance.now()) {
    this.state = 'manual';
    this.frames = [];
    this.startT = t;
    this.onStart({ t, manual: true });
  }

  /** Manual Stop: ends any capture now. */
  stop() {
    if (this.state === 'idle') return;
    const last = this.frames[this.frames.length - 1];
    this.finish(last ? last.t : this.startT, this.state === 'manual');
  }

  /** Measure one frame: is a hand raised, is it moving? */
  measure(frame) {
    const body = bodyFrame(frame) || this.lastBody;
    if (body) this.lastBody = body;
    const pos = {};
    let raised = false;
    let moving = false;
    for (const side of ['left', 'right']) {
      const h = frame.hands?.[side];
      if (!h || !body) continue;
      const w = h.points[0], m = h.points[9];
      const x = ((w.x + m.x) / 2) * body.aspect, y = (w.y + m.y) / 2;
      pos[side] = [x, y];
      if (w.y < body.hipY) raised = true;
      const before = this.prev?.hands[side];
      if (before && frame.t > this.prev.t) {
        const speed = Math.hypot(x - before[0], y - before[1]) / body.s / ((frame.t - this.prev.t) / 1000);
        if (speed >= this.cfg.moveSpeed && w.y < body.hipY) moving = true;
      }
    }
    this.prev = { t: frame.t, hands: pos };
    return { raised, moving };
  }

  push(frame) {
    const { raised, moving } = this.measure(frame);
    const c = this.cfg;
    const t = frame.t;

    if (this.state === 'manual') {
      this.frames.push(frame);
      if ((t - this.startT) / 1000 >= c.manualMax) this.finish(t, true);
      return;
    }

    if (this.state === 'idle') {
      this.buffer.push(frame);
      // Keep at least the start streak's frames, also on slow devices (few frames a second).
      while (this.buffer.length > c.startFrames && (t - this.buffer[0].t) / 1000 > c.preRoll + 0.5) this.buffer.shift();
      this.streak = raised && moving ? this.streak + 1 : 0;
      if (this.streak >= c.startFrames) {
        // The sign began at the first frame of the streak; keep a little from before it.
        const first = this.buffer[Math.max(0, this.buffer.length - c.startFrames)].t;
        this.startT = first;
        this.frames = this.buffer.filter((f) => f.t >= first - c.preRoll * 1000);
        this.buffer = [];
        this.state = 'active';
        this.lastMove = t;
        this.lastRaised = t;
        this.endAt = 0;
        this.onStart({ t: first, manual: false });
      }
      return;
    }

    // active
    this.frames.push(frame);
    if (moving) this.lastMove = t;
    if (raised) this.lastRaised = t;
    if (this.endAt) {
      if (t >= this.endAt) this.finish(this.endT, false);
      return;
    }
    const dur = (t - this.startT) / 1000;
    if (dur >= c.maxDuration) { this.finish(this.startT + c.maxDuration * 1000, false); return; }
    let endT = 0;
    if ((t - this.lastRaised) / 1000 >= c.dropFor) endT = this.lastRaised;
    else if ((t - this.lastMove) / 1000 >= c.stillFor) endT = this.lastMove;
    if (endT) {
      // Keep collecting for the post-roll, then finish.
      this.endT = endT;
      this.endAt = endT + c.postRoll * 1000;
      if (t >= this.endAt) this.finish(endT, false);
    }
  }

  finish(endT, manual) {
    const c = this.cfg;
    const start = this.startT;
    const keepUntil = endT + (manual ? 0 : c.postRoll * 1000);
    const frames = this.frames.filter((f) => f.t <= keepUntil);
    const duration = (endT - start) / 1000;
    this.state = 'idle';
    this.frames = [];
    this.buffer = [];
    this.streak = 0;
    this.endAt = 0;
    if (duration < c.minDuration || frames.length < 2) {
      this.onCancel({ reason: 'too-short', duration });
      return;
    }
    this.onEnd({ frames, start, end: endT, duration: Math.min(duration, manual ? c.manualMax : c.maxDuration), manual });
  }
}
