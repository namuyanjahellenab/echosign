// Motion files: one captured, reviewed USL sign as bone rotations over time.
//
// { "format": "echosign-motion", "version": 1, "gloss": "PAIN", "meaning": "pain / it hurts",
//   "fps": 30, "duration": 1.8, "rig": "vrm-normalised-v1",
//   "bones": ["leftUpperArm", ...], "tracks": { "<bone>": [qx,qy,qz,qw, ...per frame] },
//   "expressions": { "aa": [w, ...] },
//   "hold": { "start": 0.25, "end": 1.55 },
//   "source": { "signer": "S01", "method": "live|video|hand", "createdAt": "...", "appVersion": "..." },
//   "review": { "status": "draft|approved|rejected", "reviewer": "R01", "date": "...", "notes": "" } }
//
// Quaternions are stored to 4 decimals and expression weights to 2. Bones not in the file stay
// in the rest pose. Playback samples by time, so it looks the same at any frame rate.
import { BONES, RIG_ID } from './rig.js';

export const MOTION_FORMAT = 'echosign-motion';
export const MOTION_VERSION = 1;
export const STATUSES = ['draft', 'approved', 'rejected'];
// A sign gloss (PAIN, THANK-YOU), or a test motion's name starting with "_" (_TEST_WAVE).
const GLOSS = /^([A-Z0-9]+(-[A-Z0-9]+)*|_[A-Z0-9_]+)$/;

/* ---------------------------------------------------------------- quaternions */

export function normalise(q) {
  const n = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
}

/** Spherical interpolation from a to b (u = 0…1), always the short way round. */
export function slerp(a, b, u) {
  let [bx, by, bz, bw] = b;
  let cos = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
  if (cos < 0) { cos = -cos; bx = -bx; by = -by; bz = -bz; bw = -bw; }
  let k0, k1;
  if (cos > 0.9995) { k0 = 1 - u; k1 = u; } // nearly equal: linear is fine
  else {
    const th = Math.acos(Math.min(1, cos));
    const s = Math.sin(th);
    k0 = Math.sin((1 - u) * th) / s;
    k1 = Math.sin(u * th) / s;
  }
  return normalise([a[0] * k0 + bx * k1, a[1] * k0 + by * k1, a[2] * k0 + bz * k1, a[3] * k0 + bw * k1]);
}

/** Angle between two rotations, in degrees. */
export function angleBetween(a, b) {
  const n = Math.hypot(...a) * Math.hypot(...b) || 1; // stored values are rounded: normalise
  const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]) / n;
  return (2 * Math.acos(Math.min(1, d)) * 180) / Math.PI;
}

/** Ease in and out (smooth start and stop) for transitions. */
export const ease = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

/* ---------------------------------------------------------------- validation */

const fail = (msg) => { throw new Error(msg); };

/**
 * Check a parsed motion file and return it ready to play (frame count in .frames).
 * Throws a readable error for anything wrong.
 */
export function validateMotion(m) {
  if (!m || typeof m !== 'object') fail('This is not a motion file.');
  if (m.format !== MOTION_FORMAT) fail('This is not an EchoSign motion file.');
  if (m.version !== MOTION_VERSION) fail(`Motion file version ${m.version} is not supported (expected ${MOTION_VERSION}).`);
  if (m.rig !== RIG_ID) fail(`The motion was made for another skeleton ("${m.rig}"), not ${RIG_ID}.`);
  if (typeof m.gloss !== 'string' || !GLOSS.test(m.gloss)) fail('The motion has no valid gloss (capitals, digits and - only).');
  if (!(m.fps > 0 && m.fps <= 120)) fail('The motion has no valid frame rate.');
  if (!(m.duration > 0 && m.duration <= 20)) fail('The motion has no valid duration.');
  if (!Array.isArray(m.bones) || !m.bones.length) fail('The motion has no bones.');
  const tracks = m.tracks || {};
  let frames = null;
  for (const b of m.bones) {
    if (!BONES.includes(b)) fail(`Unknown bone "${b}".`);
    const t = tracks[b];
    if (!Array.isArray(t) || !t.length || t.length % 4) fail(`The track for ${b} is broken.`);
    const n = t.length / 4;
    if (frames === null) frames = n; else if (n !== frames) fail(`The track for ${b} has ${n} frames, others have ${frames}.`);
    for (let i = 0; i < t.length; i += 4) {
      const q = [t[i], t[i + 1], t[i + 2], t[i + 3]];
      if (!q.every(Number.isFinite)) fail(`The track for ${b} has a number that is not valid at frame ${i / 4}.`);
      if (Math.abs(Math.hypot(...q) - 1) > 0.01) fail(`The track for ${b} has a rotation that is not a unit quaternion at frame ${i / 4}.`);
    }
  }
  const expected = Math.round(m.duration * m.fps) + 1;
  if (Math.abs(frames - expected) > 1) fail(`The motion has ${frames} frames but ${m.duration} s at ${m.fps} fps needs ${expected}.`);
  for (const [name, w] of Object.entries(m.expressions || {})) {
    if (!Array.isArray(w) || w.length !== frames) fail(`The expression "${name}" does not have one weight per frame.`);
    if (!w.every((x) => Number.isFinite(x) && x >= 0 && x <= 1)) fail(`The expression "${name}" has weights outside 0–1.`);
  }
  const hold = m.hold || { start: 0, end: m.duration };
  if (!(hold.start >= 0 && hold.end <= m.duration + 1e-6 && hold.start < hold.end)) fail('The hold range is not inside the motion.');
  if (m.review && !STATUSES.includes(m.review.status)) fail(`Unknown review status "${m.review.status}".`);
  return { ...m, hold: { start: hold.start, end: hold.end }, expressions: m.expressions || {}, frames };
}

/** Parse + validate a motion file's text. */
export function parseMotion(text) {
  let m;
  try { m = JSON.parse(text); } catch { fail('The motion file could not be read (not JSON).'); }
  return validateMotion(m);
}

/** Round to file precision: quaternions 4 decimals, expressions 2. */
export function quantise(m) {
  const r4 = (x) => Math.round(x * 1e4) / 1e4;
  const r2 = (x) => Math.round(x * 100) / 100;
  const tracks = {};
  for (const b of m.bones) {
    const t = m.tracks[b];
    const out = [];
    for (let i = 0; i < t.length; i += 4) out.push(...normalise([t[i], t[i + 1], t[i + 2], t[i + 3]]).map(r4));
    tracks[b] = out;
  }
  const expressions = Object.fromEntries(Object.entries(m.expressions || {}).map(([k, w]) => [k, w.map(r2)]));
  const { frames, ...rest } = m;
  return { ...rest, duration: Math.round(m.duration * 1000) / 1000, tracks, expressions };
}

/* ---------------------------------------------------------------- sampling */

/**
 * The pose at time t (seconds, clamped to the motion): { quats: { bone: [x,y,z,w] }, expr: { name: w } }.
 * Interpolates between frames by time (slerp for rotations, linear for expressions).
 */
export function sampleMotion(m, t) {
  const f = Math.min(Math.max(t, 0), m.duration) * m.fps;
  const i = Math.min(Math.floor(f), m.frames - 1);
  const j = Math.min(i + 1, m.frames - 1);
  const u = f - i;
  const quats = {};
  for (const b of m.bones) {
    const tr = m.tracks[b];
    const a = [tr[i * 4], tr[i * 4 + 1], tr[i * 4 + 2], tr[i * 4 + 3]];
    quats[b] = i === j || u === 0 ? a : slerp(a, [tr[j * 4], tr[j * 4 + 1], tr[j * 4 + 2], tr[j * 4 + 3]], u);
  }
  const expr = {};
  for (const [k, w] of Object.entries(m.expressions)) expr[k] = w[i] + (w[j] - w[i]) * u;
  return { quats, expr };
}

/** Blend pose a → b (u = 0…1). Bones/expressions missing on one side come from `base` (the rest pose). */
export function blendPoses(a, b, u, base) {
  const quats = {};
  for (const bone of new Set([...Object.keys(a.quats), ...Object.keys(b.quats)])) {
    quats[bone] = slerp(a.quats[bone] || base[bone], b.quats[bone] || base[bone], u);
  }
  const expr = {};
  for (const k of new Set([...Object.keys(a.expr), ...Object.keys(b.expr)])) expr[k] = (a.expr[k] || 0) * (1 - u) + (b.expr[k] || 0) * u;
  return { quats, expr };
}

/** Is the motion allowed for patients? Only approved ones. */
export const isApproved = (m) => m?.review?.status === 'approved';
