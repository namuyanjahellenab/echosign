// Smoothing and clean-up for tracked landmarks and solved rotations.
//   OneEuro      one number (Casiez et al. 2012): smooth when still, quick when moving
//   PointsFilter a list of {x,y,z} points
//   QuatFilter   rotations (keeps the sign continuous, renormalises)
//   HandHold     one hand: rejects single-frame jumps; when the hand is lost, holds its last
//                shape for a short time and marks those frames "low confidence"

export class OneEuro {
  constructor({ minCutoff = 1.2, beta = 0.3, dCutoff = 1 } = {}) {
    Object.assign(this, { minCutoff, beta, dCutoff });
    this.x = null; this.dx = 0; this.t = null;
  }
  static alpha(cutoff, dt) { const tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); }
  filter(v, t) {
    if (this.x === null || t <= this.t) { this.x = v; this.t = t; return v; }
    const dt = t - this.t;
    this.t = t;
    const dx = (v - this.x) / dt;
    this.dx += OneEuro.alpha(this.dCutoff, dt) * (dx - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += OneEuro.alpha(cutoff, dt) * (v - this.x);
    return this.x;
  }
  reset() { this.x = null; this.dx = 0; this.t = null; }
}

export class PointsFilter {
  constructor(opts) { this.opts = opts; this.f = []; }
  filter(points, t) {
    if (!points) return null;
    return points.map((p, i) => {
      const f = this.f[i] || (this.f[i] = [new OneEuro(this.opts), new OneEuro(this.opts), new OneEuro(this.opts)]);
      return { ...p, x: f[0].filter(p.x, t), y: f[1].filter(p.y, t), z: f[2].filter(p.z, t) };
    });
  }
  reset() { this.f = []; }
}

export class QuatFilter {
  constructor(opts = { minCutoff: 1.5, beta: 0.5 }) { this.opts = opts; this.f = {}; this.last = {}; }
  /** quats: { bone: [x,y,z,w] } → smoothed copy. */
  filter(quats, t) {
    const out = {};
    for (const [b, q0] of Object.entries(quats)) {
      let q = q0;
      const prev = this.last[b];
      if (prev && prev[0] * q[0] + prev[1] * q[1] + prev[2] * q[2] + prev[3] * q[3] < 0) q = q.map((x) => -x);
      const f = this.f[b] || (this.f[b] = [0, 1, 2, 3].map(() => new OneEuro(this.opts)));
      const s = q.map((x, i) => f[i].filter(x, t));
      const n = Math.hypot(...s) || 1;
      out[b] = s.map((x) => x / n);
      this.last[b] = out[b];
    }
    return out;
  }
  reset() { this.f = {}; this.last = {}; }
}

/** Mean distance between two point lists (metres). */
function meanMove(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.hypot(a[i].x - b[i].x, a[i].y - b[i].y, a[i].z - b[i].z);
  return s / a.length;
}

export class HandHold {
  /**
   * @param {object} o
   * @param {number} [o.holdFor]  seconds a lost hand keeps its last shape
   * @param {number} [o.jump]     mean move (m) in one frame that counts as a tracking glitch
   */
  constructor({ holdFor = 0.4, jump = 0.04 } = {}) {
    Object.assign(this, { holdFor, jump });
    this.last = null; this.lastT = 0; this.pending = null;
  }
  /** Returns { points | null, low: boolean } for this frame. */
  update(points, t) {
    if (points) {
      if (this.last && meanMove(points, this.last) > this.jump && !this.pending) {
        this.pending = points; // one odd frame: hold back; accept if the next frame agrees
        return { points: this.last, low: true };
      }
      this.pending = null;
      this.last = points; this.lastT = t;
      return { points, low: false };
    }
    this.pending = null;
    if (this.last && t - this.lastT <= this.holdFor) return { points: this.last, low: true };
    this.last = null;
    return { points: null, low: false };
  }
  reset() { this.last = null; this.pending = null; }
}
