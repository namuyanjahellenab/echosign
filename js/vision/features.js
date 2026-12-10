// Landmarks → numbers a classifier can learn from.
//
// Two layers:
//  1. RAW frames: what the recorder stores. One Float32Array per sample, RAW_STRIDE numbers
//     per frame (time, upper-body pose, both hands, in image coordinates). Kept raw so the
//     features can change later without recording again.
//  2. FEATURES: computed from raw frames when training or recognising:
//     - every point centred on the mid-shoulder point and divided by shoulder width, so where
//       the signer sits and how far from the camera does not matter;
//     - each hand also in hand-local coordinates (relative to the wrist, divided by hand size),
//       which describes the handshape;
//     - a missing hand is zeros plus a presence flag of 0;
//     - resampled to a fixed 32 frames.
//
// Nothing here stores video or pictures: only these numbers exist.

export const POSE_KEYS = ['nose', 'leftShoulder', 'rightShoulder', 'leftElbow', 'rightElbow', 'leftWrist', 'rightWrist', 'leftHip', 'rightHip'];
const HAND_N = 21;
const HAND_STRIDE = 1 + HAND_N * 3;                 // present + 21 × (x, y, z)
export const RAW_SPEC = { version: 1, layout: 't, pose 9×(x,y,vis), left(present, 21×xyz), right(present, 21×xyz)' };
export const RAW_STRIDE = 1 + POSE_KEYS.length * 3 + 2 * HAND_STRIDE; // 156
const OFF_POSE = 1;
const OFF_LEFT = OFF_POSE + POSE_KEYS.length * 3;
const OFF_RIGHT = OFF_LEFT + HAND_STRIDE;

// Feature layout, per frame
const BODY_POINTS = [0, 4, 8, 12, 16, 20];          // wrist and the five fingertips, body-relative
const POSE_FEATS = ['nose', 'leftElbow', 'rightElbow', 'leftWrist', 'rightWrist'];
export const FEATURE_SPEC = {
  version: 1,
  frames: 32,
  perFrame: POSE_FEATS.length * 2 + 2 * (1 + BODY_POINTS.length * 2 + HAND_N * 3), // 162
};

const VIS_MIN = 0.3;

/* ---------------------------------------------------------------- Raw packing */

/** Tracker frame → raw numbers. t0 (ms) is the sample's start time. */
export function packFrame(frame, t0 = 0) {
  const a = new Float32Array(RAW_STRIDE);
  a[0] = (frame.t - t0) / 1000;
  if (frame.pose) {
    POSE_KEYS.forEach((k, i) => {
      const p = frame.pose[k];
      if (!p) return;
      a[OFF_POSE + i * 3] = p.x;
      a[OFF_POSE + i * 3 + 1] = p.y;
      a[OFF_POSE + i * 3 + 2] = p.visibility ?? 1;
    });
  }
  for (const [side, off] of [['left', OFF_LEFT], ['right', OFF_RIGHT]]) {
    const h = frame.hands?.[side];
    if (!h) continue;
    a[off] = 1;
    h.points.forEach((p, i) => { a[off + 1 + i * 3] = p.x; a[off + 2 + i * 3] = p.y; a[off + 3 + i * 3] = p.z; });
  }
  return a;
}

/** Tracker frames → one Float32Array for storage. */
export function packFrames(frames) {
  const t0 = frames[0]?.t ?? 0;
  const out = new Float32Array(frames.length * RAW_STRIDE);
  frames.forEach((f, i) => out.set(packFrame(f, t0), i * RAW_STRIDE));
  return out;
}

export const rawFrameCount = (raw) => Math.floor(raw.length / RAW_STRIDE);

/** Raw numbers of frame i → { t, pose, hands } (image coords), the same shape as a tracker frame. */
export function unpackFrame(raw, i) {
  const o = i * RAW_STRIDE;
  const pose = {};
  let anyPose = false;
  POSE_KEYS.forEach((k, j) => {
    const vis = raw[o + OFF_POSE + j * 3 + 2];
    pose[k] = { x: raw[o + OFF_POSE + j * 3], y: raw[o + OFF_POSE + j * 3 + 1], z: 0, visibility: vis };
    if (vis > 0) anyPose = true;
  });
  const hand = (off) => {
    if (!raw[o + off]) return null;
    const points = [];
    for (let k = 0; k < HAND_N; k++) points.push({ x: raw[o + off + 1 + k * 3], y: raw[o + off + 2 + k * 3], z: raw[o + off + 3 + k * 3] });
    return { points, score: 1 };
  };
  return { t: raw[o] * 1000, pose: anyPose ? pose : null, hands: { left: hand(OFF_LEFT), right: hand(OFF_RIGHT) } };
}

/* ---------------------------------------------------------------- Normalisation */

/**
 * One frame in body space: { pose: {name: [x, y]}, hands: { left, right } } where each hand is
 * null or { body: [[x, y]…6], local: [[x, y, z]…21] }. Returns the normaliser used, so a frame
 * without a visible person can reuse the previous one.
 */
export function normaliseFrame(frame, aspect, prev = null) {
  const iso = (p) => [p.x * aspect, p.y, (p.z || 0) * aspect];
  let norm = prev;
  const ls = frame.pose?.leftShoulder, rs = frame.pose?.rightShoulder;
  if (ls && rs && ls.visibility >= VIS_MIN && rs.visibility >= VIS_MIN) {
    const a = iso(ls), b = iso(rs);
    const s = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (s > 1e-3) norm = { cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, s };
  }
  if (!norm) norm = { cx: 0.5 * aspect, cy: 0.45, s: 0.3 }; // nobody seen yet: a typical framing

  const body = (p) => { const q = iso(p); return [(q[0] - norm.cx) / norm.s, (q[1] - norm.cy) / norm.s]; };
  const pose = {};
  for (const k of POSE_FEATS) {
    const p = frame.pose?.[k];
    pose[k] = p && p.visibility >= VIS_MIN ? body(p) : [0, 0];
  }
  const hand = (h) => {
    if (!h) return null;
    const pts = h.points.map(iso);
    const w = pts[0];
    const size = Math.hypot(pts[9][0] - w[0], pts[9][1] - w[1], pts[9][2] - w[2]) || 1e-3;
    return {
      body: BODY_POINTS.map((i) => [(pts[i][0] - norm.cx) / norm.s, (pts[i][1] - norm.cy) / norm.s]),
      local: pts.map((p) => [(p[0] - w[0]) / size, (p[1] - w[1]) / size, (p[2] - w[2]) / size]),
    };
  };
  return { t: frame.t, pose, hands: { left: hand(frame.hands?.left), right: hand(frame.hands?.right) }, norm };
}

/** Raw sample → normalised frames. */
export function normaliseRaw(raw, aspect) {
  const out = [];
  let prev = null;
  for (let i = 0; i < rawFrameCount(raw); i++) {
    const n = normaliseFrame(unpackFrame(raw, i), aspect, prev);
    prev = n.norm;
    out.push(n);
  }
  return out;
}

/** Left/right mirror image: swap the hands (and arms) and flip x. For augmentation and left-handed signers. */
export function mirrorNorm(nf) {
  const fx = ([x, y, z]) => (z === undefined ? [-x, y] : [-x, y, z]);
  const hand = (h) => (h ? { body: h.body.map(fx), local: h.local.map(fx) } : null);
  return {
    ...nf,
    pose: {
      nose: fx(nf.pose.nose),
      leftElbow: fx(nf.pose.rightElbow), rightElbow: fx(nf.pose.leftElbow),
      leftWrist: fx(nf.pose.rightWrist), rightWrist: fx(nf.pose.leftWrist),
    },
    hands: { left: hand(nf.hands.right), right: hand(nf.hands.left) },
  };
}

/** Normalised frame → flat feature vector (FEATURE_SPEC.perFrame numbers). */
export function flatten(nf) {
  const v = new Float32Array(FEATURE_SPEC.perFrame);
  let i = 0;
  for (const k of POSE_FEATS) { v[i++] = nf.pose[k][0]; v[i++] = nf.pose[k][1]; }
  for (const side of ['left', 'right']) {
    const h = nf.hands[side];
    v[i++] = h ? 1 : 0;
    for (let k = 0; k < BODY_POINTS.length; k++) { v[i++] = h ? h.body[k][0] : 0; v[i++] = h ? h.body[k][1] : 0; }
    for (let k = 0; k < HAND_N; k++) { v[i++] = h ? h.local[k][0] : 0; v[i++] = h ? h.local[k][1] : 0; v[i++] = h ? h.local[k][2] : 0; }
  }
  return v;
}

/**
 * Resample a list of equal-length vectors with times (seconds) to n frames, by linear
 * interpolation over time. Returns one Float32Array of n × dim.
 */
export function resample(vectors, times, n = FEATURE_SPEC.frames) {
  const dim = vectors[0]?.length ?? FEATURE_SPEC.perFrame;
  const out = new Float32Array(n * dim);
  if (!vectors.length) return out;
  if (vectors.length === 1) { for (let k = 0; k < n; k++) out.set(vectors[0], k * dim); return out; }
  const t0 = times[0], t1 = times[times.length - 1];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const t = t0 + ((t1 - t0) * k) / (n - 1);
    while (j < times.length - 2 && times[j + 1] < t) j++;
    const span = times[j + 1] - times[j];
    const f = span > 0 ? Math.min(1, Math.max(0, (t - times[j]) / span)) : 0;
    const a = vectors[j], b = vectors[j + 1];
    for (let d = 0; d < dim; d++) out[k * dim + d] = a[d] + (b[d] - a[d]) * f;
  }
  return out;
}

/** Normalised frames → model input (32 × perFrame). */
export function sequenceFeatures(nfs, { mirror = false } = {}) {
  const frames = mirror ? nfs.map(mirrorNorm) : nfs;
  return resample(frames.map(flatten), frames.map((f) => f.t / 1000));
}

/** Raw sample → model input. */
export const rawFeatures = (raw, aspect, opts) => sequenceFeatures(normaliseRaw(raw, aspect), opts);

/* ---------------------------------------------------------------- Augmentation (training only) */

/** Seeded random numbers, so a training run can be repeated. */
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
const gauss = (r) => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());

/**
 * A slightly different copy of a sign: rotation ±10°, scale ±10%, small jitter, and a
 * time-stretch (a little trimmed at either end, so speed and timing vary).
 */
export function augmentNorm(nfs, r, { rotate = 10, scale = 0.1, jitter = 0.02, trim = 0.1 } = {}) {
  const ang = ((r() * 2 - 1) * rotate * Math.PI) / 180;
  const sc = 1 + (r() * 2 - 1) * scale;
  const c = Math.cos(ang), s = Math.sin(ang);
  const rot2 = ([x, y]) => [(c * x - s * y) * sc + gauss(r) * jitter, (s * x + c * y) * sc + gauss(r) * jitter];
  const rot3 = ([x, y, z]) => [c * x - s * y + gauss(r) * jitter, s * x + c * y + gauss(r) * jitter, z + gauss(r) * jitter];
  const n = nfs.length;
  const a = Math.floor(r() * trim * n);
  const b = n - Math.floor(r() * trim * n);
  return nfs.slice(a, Math.max(a + 2, b)).map((nf) => ({
    ...nf,
    pose: Object.fromEntries(Object.entries(nf.pose).map(([k, v]) => [k, rot2(v)])),
    hands: Object.fromEntries(Object.entries(nf.hands).map(([k, h]) => [k, h ? { body: h.body.map(rot2), local: h.local.map(rot3) } : null])),
  }));
}
