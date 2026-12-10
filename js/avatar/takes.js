// Sign studio takes: raw tracked landmarks (never video) → solved rotations → edited motion.
//
// take = {
//   id, gloss, signer: 'S01', method: 'live' | 'video', createdAt,
//   raw: { frames: [{ t, pose, hands: { left, right }, face, img: { pose, hands } }] },  // t in s
//   quality: { bothHands, lowFrames, jitter, warnings: [] },
//   edit: { trimStart, trimEnd, hold: [start, end], speed, smoothing, mirror,
//           snaps: [{ side, from, to, shape, bones }], fixes: [{ t, side, bone, euler }], exprGain: {} },
//   motion,                      // the playable motion file, rebuilt after every edit
//   review: { status, reviewer, date, notes },
// }
// Times in edit (snaps, fixes, trim) are on the original capture's clock, so trimming does not
// move them. Any edit sets the review back to Draft (done by the studio).
import { SolvePipeline } from './solver.js';
import { slerp, angleBetween, quantise, validateMotion, sampleMotion, MOTION_FORMAT, MOTION_VERSION } from './motion.js';
import { RIG_ID, restQuaternions, eulerToQuat, fingerBones } from './rig.js';
import { shapeBones } from './handshapes.js';
import { APP_VERSION } from '../version.js';

export const FPS = 30;
const DEG = Math.PI / 180;
const ease = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

/** A fresh edit for a capture of `duration` seconds: everything kept, hold on the middle 80%. */
export function defaultEdit(duration) {
  return {
    trimStart: 0, trimEnd: duration,
    hold: [duration * 0.1, duration * 0.9],
    speed: 1, smoothing: 0.3, mirror: false,
    snaps: [], fixes: [], exprGain: {},
  };
}

export const takeDuration = (raw) => (raw.frames.length ? raw.frames[raw.frames.length - 1].t : 0);

/**
 * Solve every raw frame, then resample to a steady 30 fps.
 * Returns { duration, frames: [{ quats, expr, low }] } with frame i at i / FPS seconds.
 */
export function solveTake(raw, { mirror = false, expressions = null } = {}) {
  const pipe = new SolvePipeline({ mirror, expressions });
  const solved = raw.frames.map((f) => ({ t: f.t, ...pipe.step(f, f.t) }));
  const duration = takeDuration(raw);
  const n = Math.max(1, Math.round(duration * FPS) + 1);
  const rest = restQuaternions();
  const frames = [];
  let j = 0;
  for (let i = 0; i < n; i++) {
    const t = Math.min(i / FPS, duration);
    while (j < solved.length - 2 && solved[j + 1].t <= t) j++;
    const a = solved[j], b = solved[Math.min(j + 1, solved.length - 1)];
    const u = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0;
    const quats = {};
    for (const bone of new Set([...Object.keys(a.quats), ...Object.keys(b.quats)])) {
      quats[bone] = slerp(a.quats[bone] || rest[bone], b.quats[bone] || rest[bone], u);
    }
    const expr = {};
    for (const k of new Set([...Object.keys(a.expr), ...Object.keys(b.expr)])) expr[k] = (a.expr[k] || 0) * (1 - u) + (b.expr[k] || 0) * u;
    frames.push({ quats, expr, low: u < 0.5 ? a.low : b.low });
  }
  return { duration, frames };
}

/** Quality report for a take. */
export function qualityReport(raw, solved) {
  const n = raw.frames.length || 1;
  const both = raw.frames.filter((f) => f.hands?.left && f.hands?.right).length;
  const lowFrames = solved.frames.filter((f) => f.low).length;
  // jitter: average turn of the hand bones from one frame to the next (degrees per frame)
  let sum = 0, count = 0;
  for (let i = 1; i < solved.frames.length; i++) {
    for (const b of ['leftHand', 'rightHand']) {
      const p = solved.frames[i - 1].quats[b], q = solved.frames[i].quats[b];
      if (p && q) { sum += angleBetween(p, q); count++; }
    }
  }
  const warnings = [];
  for (const side of ['left', 'right']) {
    let start = null;
    const flush = (end) => {
      if (start !== null && end - start >= 0.2) warnings.push(`${side === 'left' ? 'Left' : 'Right'} hand lost for ${(end - start).toFixed(1)} s at ${start.toFixed(1)} s`);
      start = null;
    };
    for (const f of raw.frames) {
      if (!f.hands?.[side]) { if (start === null) start = f.t; } else flush(f.t);
    }
    flush(takeDuration(raw));
  }
  if (!raw.frames.some((f) => f.pose)) warnings.push('The body was never seen: the arms cannot move.');
  return {
    bothHands: Math.round((both / n) * 100),
    lowFrames,
    jitter: count ? Math.round((sum / count) * 10) / 10 : 0,
    warnings,
  };
}

/** Average of nearby frames (window from smoothing 0..1), for rotations and expressions. */
function smooth(frames, amount) {
  const w = Math.round(amount * 6);
  if (!w) return frames;
  return frames.map((f, i) => {
    const quats = {};
    for (const [b, q0] of Object.entries(f.quats)) {
      const acc = [0, 0, 0, 0];
      for (let k = -w; k <= w; k++) {
        const q = frames[Math.min(frames.length - 1, Math.max(0, i + k))].quats[b] || q0;
        const s = q0[0] * q[0] + q0[1] * q[1] + q0[2] * q[2] + q0[3] * q[3] < 0 ? -1 : 1;
        for (let c = 0; c < 4; c++) acc[c] += s * q[c];
      }
      const n = Math.hypot(...acc) || 1;
      quats[b] = acc.map((x) => x / n);
    }
    return { ...f, quats };
  });
}

const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];

/** Apply snaps, fixes and expression gains to solved frames (original clock). */
export function applyEdits(frames, edit) {
  const ramp = 0.15; // s of easing in and out of a snap
  return frames.map((f, i) => {
    const t = i / FPS;
    const quats = { ...f.quats };
    for (const s of edit.snaps || []) {
      const w = Math.min(ease((t - (s.from - ramp)) / ramp), ease(((s.to + ramp) - t) / ramp));
      if (w <= 0) continue;
      const target = shapeBones(s.bones, s.side);
      for (const b of fingerBones(s.side)) if (target[b]) quats[b] = quats[b] ? slerp(quats[b], target[b], w) : target[b];
    }
    for (const fx of edit.fixes || []) {
      const w = 1 - Math.abs(t - fx.t) / 0.2; // eases over the neighbouring frames (±0.2 s)
      if (w <= 0) continue;
      const bone = `${fx.side}${fx.bone}`;
      const off = slerp([0, 0, 0, 1], eulerToQuat(...fx.euler.map((d) => d * DEG)), ease(w));
      quats[bone] = qmul(quats[bone] || restQuaternions()[bone], off);
    }
    const expr = {};
    for (const [k, v] of Object.entries(f.expr)) expr[k] = Math.min(1, Math.max(0, v * (edit.exprGain?.[k] ?? 1)));
    return { ...f, quats, expr };
  });
}

/**
 * The playable motion for a take: trim, smooth, snaps, fixes, expression gains, speed, hold.
 * solved: from solveTake (with the take's mirror setting).
 */
export function buildMotion(take, solved) {
  const e = take.edit;
  let frames = applyEdits(smooth(solved.frames, e.smoothing), e);
  const a = Math.max(0, Math.round(e.trimStart * FPS)), b = Math.min(frames.length - 1, Math.round(e.trimEnd * FPS));
  frames = frames.slice(a, Math.max(a + 2, b + 1));
  const bones = [...new Set(frames.flatMap((f) => Object.keys(f.quats)))];
  const rest = restQuaternions();
  const exprNames = [...new Set(frames.flatMap((f) => Object.keys(f.expr)))];
  let m = {
    format: MOTION_FORMAT, version: MOTION_VERSION, gloss: take.gloss, fps: FPS,
    duration: (frames.length - 1) / FPS, rig: RIG_ID, bones,
    tracks: Object.fromEntries(bones.map((bn) => [bn, frames.flatMap((f) => f.quats[bn] || rest[bn])])),
    expressions: Object.fromEntries(exprNames.map((k) => [k, frames.map((f) => f.expr[k] || 0)])),
    hold: { start: 0, end: 0 },
    source: { signer: take.signer, method: take.method, createdAt: take.createdAt, appVersion: APP_VERSION },
    review: { ...take.review },
  };
  m.frames = frames.length;
  // Speed: resample so the motion plays 0.8×–1.2× as fast.
  const speed = Math.min(1.2, Math.max(0.8, e.speed || 1));
  if (speed !== 1) {
    const dur = m.duration / speed, n = Math.round(dur * FPS) + 1;
    const samples = Array.from({ length: n }, (_, i) => sampleMotion(m, Math.min(m.duration, (i / FPS) * speed)));
    m = { ...m, duration: (n - 1) / FPS, frames: n,
      tracks: Object.fromEntries(bones.map((bn) => [bn, samples.flatMap((s) => s.quats[bn])])),
      expressions: Object.fromEntries(exprNames.map((k) => [k, samples.map((s) => s.expr[k])])) };
  }
  const toMotion = (t) => Math.min(m.duration, Math.max(0, (t - e.trimStart) / speed));
  let hs = toMotion(e.hold[0]), he = toMotion(e.hold[1]);
  if (!(he > hs)) { hs = 0; he = m.duration; }
  m.hold = { start: Math.round(hs * 1000) / 1000, end: Math.round(he * 1000) / 1000 };
  const q = quantise(m);
  q.hold = { start: Math.min(q.hold.start, q.duration), end: Math.min(q.hold.end, q.duration) };
  return validateMotion(q);
}

/** Strip the in-memory frame count before storing or exporting a motion. */
export function motionFile(m) { const { frames, ...rest } = m; return rest; }
