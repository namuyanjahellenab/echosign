// Tracked landmarks → avatar bone rotations and expression weights, for one frame.
//
// Input (from js/vision/tracker.js detect()): world landmarks in metres, MediaPipe axes
// (x = image right = the signer's own left, y down, z away from the camera), plus the optional
// face matrix and blendshapes. Output: { quats: { bone: [x,y,z,w] }, expr: { name: w }, lost }.
//
// Avatar (VRM normalised) space: faces +Z (towards the viewer), its left at +X, up +Y. A signer
// facing the camera maps straight across: X = x, Y = -y, Z = -z. The signer's right hand drives
// the avatar's right hand (no mirroring), unless "Mirror sign" is on (for left-handed signers).
//
// Every joint is clamped to LIMITS in rig.js, so fingers never bend backwards.
import { LIMITS, restQuaternions, eulerToQuat } from './rig.js';
import { PointsFilter, QuatFilter, HandHold } from './filters.js';

const DEG = Math.PI / 180;

/* ---------------------------------------------------------------- small vector / quaternion maths */
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b)))));

export const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qinv = (q) => [-q[0], -q[1], -q[2], q[3]];
export function qrot(q, v) {
  const p = qmul(qmul(q, [v[0], v[1], v[2], 0]), qinv(q));
  return [p[0], p[1], p[2]];
}
const qaxis = (axis, a) => { const s = Math.sin(a / 2); const u = unit(axis); return [u[0] * s, u[1] * s, u[2] * s, Math.cos(a / 2)]; };

/** The shortest rotation taking unit vector a to b. */
export function qfromTo(a, b) {
  a = unit(a); b = unit(b);
  const d = dot(a, b);
  if (d < -0.999999) {
    const axis = Math.abs(a[0]) < 0.9 ? cross([1, 0, 0], a) : cross([0, 1, 0], a);
    return qaxis(axis, Math.PI);
  }
  const c = cross(a, b);
  const q = [c[0], c[1], c[2], 1 + d];
  const n = Math.hypot(...q);
  return q.map((x) => x / n);
}

/** Rotation matrix (columns c0, c1, c2) → quaternion. */
function qfromMatrix(c0, c1, c2) {
  const [m00, m10, m20] = c0, [m01, m11, m21] = c1, [m02, m12, m22] = c2;
  const tr = m00 + m11 + m22;
  let q;
  if (tr > 0) { const s = 0.5 / Math.sqrt(tr + 1); q = [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s]; }
  else if (m00 > m11 && m00 > m22) { const s = 2 * Math.sqrt(1 + m00 - m11 - m22); q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
  else if (m11 > m22) { const s = 2 * Math.sqrt(1 + m11 - m00 - m22); q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s]; }
  else { const s = 2 * Math.sqrt(1 + m22 - m00 - m11); q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s]; }
  const n = Math.hypot(...q);
  return q.map((x) => x / n);
}

/** Orthonormal frame from a main axis and a second direction. */
function frame(axis, second) {
  const a = unit(axis);
  const b = unit(sub(second, scale(a, dot(second, a))));
  return [a, b, cross(a, b)];
}
/** Rotation taking frame r (rest) onto frame o (observed). */
function qfromFrames(o, r) {
  const qo = qfromMatrix(...o), qr = qfromMatrix(...r);
  return qmul(qo, qinv(qr));
}

/** Quaternion → Euler XYZ (radians), like three.js. */
export function quatToEuler(q) {
  const [x, y, z, w] = q;
  const m11 = 1 - 2 * (y * y + z * z), m12 = 2 * (x * y - z * w), m13 = 2 * (x * z + y * w);
  const m22 = 1 - 2 * (x * x + z * z), m23 = 2 * (y * z - x * w);
  const m32 = 2 * (y * z + x * w), m33 = 1 - 2 * (x * x + y * y);
  const ey = Math.asin(Math.max(-1, Math.min(1, m13)));
  if (Math.abs(m13) < 0.9999999) return [Math.atan2(-m23, m33), ey, Math.atan2(-m12, m11)];
  return [Math.atan2(m32, m22), ey, 0];
}

/** Clamp a bone's rotation to its limits in rig.js. */
export function clampBone(bone, q) {
  const lim = LIMITS[bone];
  if (!lim) return q;
  const e = quatToEuler(q).map((r) => r / DEG);
  const c = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));
  return eulerToQuat(c(e[0], lim.x) * DEG, c(e[1], lim.y) * DEG, c(e[2], lim.z) * DEG);
}

/* ---------------------------------------------------------------- landmark access */
const toAvatar = (p) => [p.x, -p.y, -p.z];
const POSE = { lShoulder: 11, rShoulder: 12, lElbow: 13, rElbow: 14, lWrist: 15, rWrist: 16, lHip: 23, rHip: 24 };
const FINGER_POINTS = { Index: [5, 6, 7, 8], Middle: [9, 10, 11, 12], Ring: [13, 14, 15, 16], Little: [17, 18, 19, 20] };

/**
 * Mirror a tracked frame (for left-handed signers): left and right swap and x flips.
 * Works on the solver input: { pose: [33], hands: { left, right }, face }.
 */
export function mirrorFrame(f) {
  const flip = (pts) => pts && pts.map((p) => ({ ...p, x: -p.x }));
  let pose = null;
  if (f.pose) {
    pose = flip(f.pose);
    const swap = [[11, 12], [13, 14], [15, 16], [23, 24], [7, 8], [2, 5]];
    for (const [a, b] of swap) [pose[a], pose[b]] = [pose[b], pose[a]];
  }
  let face = null;
  if (f.face) {
    // M' = S M S with S = diag(-1, 1, 1): flips the yaw and roll of the head.
    const m = [...f.face.matrix];
    for (const i of [1, 2, 4, 8, 12]) m[i] = -m[i];
    const blend = {};
    for (const [k, v] of Object.entries(f.face.blend || {})) blend[k.replace(/Left$/, '\0').replace(/Right$/, 'Left').replace('\0', 'Right')] = v;
    face = { matrix: m, blend };
  }
  return { pose, hands: { left: flip(f.hands?.right), right: flip(f.hands?.left) }, face };
}

/* ---------------------------------------------------------------- the solver */

const REST = restQuaternions();
const IDENTITY = [0, 0, 0, 1];

/**
 * Solve one frame. f = { pose: [33 world points] | null, hands: { left, right } (21 world points
 * each, or null), face: { matrix, blend } | null }.
 * opts.expressions: names the avatar has (others are dropped, never faked).
 * Returns { quats, expr, lost: { left, right, pose } }.
 */
export function solveFrame(f, opts = {}) {
  const quats = {};
  const lost = { pose: !f.pose, left: !f.hands?.left, right: !f.hands?.right };
  let chest = IDENTITY;

  if (f.pose) {
    const P = (i) => toAvatar(f.pose[i]);
    // Torso: turn the spine so the shoulder line matches (lean and twist of the upper body).
    const shoulderLine = sub(P(POSE.lShoulder), P(POSE.rShoulder));
    const hipMid = scale(add(P(POSE.lHip), P(POSE.rHip)), 0.5);
    const shoulderMid = scale(add(P(POSE.lShoulder), P(POSE.rShoulder)), 0.5);
    chest = qfromFrames(frame(shoulderLine, sub(shoulderMid, hipMid)), [[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
    chest = clampTorso(chest);
    quats.spine = chest;

    for (const side of ['left', 'right']) {
      const L = side === 'left';
      const sh = P(L ? POSE.lShoulder : POSE.rShoulder), el = P(L ? POSE.lElbow : POSE.rElbow), wr = P(L ? POSE.lWrist : POSE.rWrist);
      // Directions in the chest's own frame.
      const toLocal = (v) => qrot(qinv(chest), v);
      const upper = toLocal(sub(el, sh)), fore = toLocal(sub(wr, el));
      const restAxis = [L ? 1 : -1, 0, 0];
      const bend = angle(upper, fore);
      let ua;
      const perp = sub(fore, scale(unit(upper), dot(fore, unit(upper))));
      if (len(perp) > 0.2 * len(fore)) {
        // The elbow bends towards +Z in the rest frame: match the tracked bend plane (gives twist).
        ua = qfromFrames(frame(upper, perp), frame(restAxis, [0, 0, 1]));
      } else {
        ua = qfromTo(restAxis, upper); // arm (nearly) straight: no bend plane, swing only
      }
      quats[`${side}UpperArm`] = ua;
      const la = clampBone(`${side}LowerArm`, qaxis([0, 1, 0], (L ? -1 : 1) * bend));
      quats[`${side}LowerArm`] = la;

      const hand = f.hands?.[side];
      if (hand) {
        const parent = qmul(chest, qmul(ua, la)); // the forearm's rotation in avatar space
        Object.assign(quats, solveHand(side, hand, parent));
      }
    }
  } else {
    // No body: hands can still be posed (fingers only), arms stay at rest.
    for (const side of ['left', 'right']) {
      const hand = f.hands?.[side];
      if (hand) {
        const r = solveHand(side, hand, null);
        delete r[`${side}Hand`];
        Object.assign(quats, r);
      }
    }
  }

  // Head from the face matrix (camera axes match avatar axes for a signer facing the camera).
  let expr = {};
  if (f.face) {
    const m = f.face.matrix;
    const head = qfromMatrix(unit([m[0], m[1], m[2]]), unit([m[4], m[5], m[6]]), unit([m[8], m[9], m[10]]));
    const local = qmul(qinv(chest), head);
    const neck = slerpQ(IDENTITY, local, 0.4);
    quats.neck = neck;
    quats.head = qmul(qinv(neck), local);
    expr = faceExpressions(f.face.blend || {}, opts.expressions);
  }
  return { quats, expr, lost };
}

function clampTorso(q) {
  const e = quatToEuler(q).map((r) => r / DEG);
  const c = (v, m) => Math.max(-m, Math.min(m, v));
  return eulerToQuat(c(e[0], 30) * DEG, c(e[1], 40) * DEG, c(e[2], 25) * DEG);
}

function slerpQ(a, b, u) {
  let d = dot(a, b) + a[3] * b[3];
  const bb = d < 0 ? b.map((x) => -x) : b;
  d = Math.abs(d);
  if (d > 0.9995) { const q = a.map((x, i) => x + (bb[i] - x) * u); const n = Math.hypot(...q); return q.map((x) => x / n); }
  const th = Math.acos(d), s = Math.sin(th);
  return a.map((x, i) => (x * Math.sin((1 - u) * th) + bb[i] * Math.sin(u * th)) / s);
}

/**
 * Wrist and fingers for one hand. pts: 21 world points. parent: the forearm's rotation (or null).
 * Rest hand frame: fingers along ±X (left +X), back of the hand up (+Y), thumb forward (+Z).
 */
export function solveHand(side, pts, parent) {
  const L = side === 'left';
  const p = pts.map(toAvatar);
  const out = {};
  const toward = sub(p[9], p[0]);                                  // wrist → middle knuckle
  const back = cross(sub(p[5], p[0]), sub(p[17], p[0]));           // left: back of hand; right: palm
  const observed = frame(toward, L ? back : scale(back, -1));      // [fingers, back of hand, …]
  const rest = frame([L ? 1 : -1, 0, 0], [0, 1, 0]);
  const handWorld = qfromFrames(observed, rest);
  if (parent) out[`${side}Hand`] = clampBone(`${side}Hand`, qmul(qinv(parent), handWorld));

  // Finger angles do not depend on the frame: bend between neighbouring segments.
  const s = L ? -1 : 1; // curl is -Z on the left hand, +Z on the right
  const localOf = (v) => qrot(qinv(handWorld), v);
  for (const [f, [a, b, c, d]] of Object.entries(FINGER_POINTS)) {
    const seg1 = sub(p[b], p[a]), seg2 = sub(p[c], p[b]), seg3 = sub(p[d], p[c]);
    const l1 = localOf(seg1);
    const curl0 = angle(localOf(toward), l1); // knuckle bend, from the palm's direction
    out[`${side}${f}Proximal`] = clampBone(`${side}${f}Proximal`, eulerToQuat(0, spreadOf(l1, L), s * curl0));
    out[`${side}${f}Intermediate`] = clampBone(`${side}${f}Intermediate`, eulerToQuat(0, 0, s * angle(seg1, seg2)));
    out[`${side}${f}Distal`] = clampBone(`${side}${f}Distal`, eulerToQuat(0, 0, s * angle(seg2, seg3)));
  }
  // Thumb: metacarpal swing from a rest direction, then two bends about Y.
  const t1 = localOf(sub(p[2], p[1])), t2 = sub(p[3], p[2]), t3 = sub(p[4], p[3]);
  const thumbRest = unit([L ? 1 : -1, 0, 1]);
  out[`${side}ThumbMetacarpal`] = clampBone(`${side}ThumbMetacarpal`, qfromTo(thumbRest, t1));
  out[`${side}ThumbProximal`] = clampBone(`${side}ThumbProximal`, eulerToQuat(0, (L ? 1 : -1) * angle(sub(p[2], p[1]), t2), 0));
  out[`${side}ThumbDistal`] = clampBone(`${side}ThumbDistal`, eulerToQuat(0, (L ? 1 : -1) * angle(t2, t3), 0));
  return out;
}

/** Spread (abduction) at the knuckle: the finger's sideways angle from straight, about Y. */
function spreadOf(l1, L) {
  // In the rest frame the finger runs along ±X; sideways is Z. Rotation about +Y moves +X to -Z.
  const fwd = L ? l1[0] : -l1[0];
  if (fwd <= 0) return 0;
  const a = Math.atan2(-l1[2], fwd); // left hand: +Y turns +X toward -Z
  return L ? a : -a;
}

/* ---------------------------------------------------------------- face */

/** MediaPipe blendshapes → avatar expressions. Only names the avatar has are returned. */
export function faceExpressions(b, have) {
  const g = (k) => b[k] || 0;
  const avg = (a, c) => (g(a) + g(c)) / 2;
  const all = {
    browUp: Math.max(g('browInnerUp'), avg('browOuterUpLeft', 'browOuterUpRight')),
    browDown: avg('browDownLeft', 'browDownRight'),
    blink: avg('eyeBlinkLeft', 'eyeBlinkRight'),
    squint: avg('eyeSquintLeft', 'eyeSquintRight'),
    cheekPuff: g('cheekPuff'),
    aa: g('jawOpen'),
    oh: g('mouthFunnel'),
    ou: g('mouthPucker'),
    ee: avg('mouthStretchLeft', 'mouthStretchRight'),
    ih: avg('mouthSmileLeft', 'mouthSmileRight') * 0.6,
  };
  const out = {};
  for (const [k, v] of Object.entries(all)) {
    if (have && !have.includes(k)) continue; // the model cannot show it: dropped, never faked
    out[k] = Math.round(Math.min(1, Math.max(0, v)) * 100) / 100;
  }
  return out;
}

export { REST };

/* ---------------------------------------------------------------- frame-by-frame pipeline */
/**
 * Filters + solver for a stream of tracked frames (live or from a video file).
 *   const p = new SolvePipeline({ mirror, expressions });
 *   const { quats, expr, low } = p.step(trackerFrame, seconds);
 * low: this frame used a held hand or had no body (shown as "low confidence").
 */
export class SolvePipeline {
  /**
   * @param {object} [o]
   * @param {boolean} [o.mirror]        Mirror sign (left-handed signer)
   * @param {string[]} [o.expressions]  expressions the avatar has
   * @param {boolean} [o.live]          live mirror: stronger smoothing, a dead zone so the avatar
   *                                    stays still when the person is still, and an arm whose hand
   *                                    is not seen eases down to the rest pose
   */
  constructor({ mirror = false, expressions = null, live = false } = {}) {
    this.mirror = mirror;
    this.expressions = expressions;
    this.live = live;
    this.pose = new PointsFilter(live ? LIVE.pose : { minCutoff: 1.5, beta: 2 });
    const hp = live ? LIVE.hand : { minCutoff: 2, beta: 4 };
    this.hand = { left: new PointsFilter(hp), right: new PointsFilter(hp) };
    this.hold = { left: new HandHold(), right: new HandHold() };
    this.rot = new QuatFilter(live ? LIVE.rot : undefined);
    this.restW = { left: 1, right: 1 }; // 0 = follows the tracking, 1 = at rest
    this.out = {};                      // last pose sent out (for the dead zone and lost bones)
    this.outExpr = {};
    this.lastT = null;
  }
  /** frame: a tracker frame ({ world, face }) or a stored raw frame ({ pose, hands, face }). */
  step(frame, t) {
    const raw = frame.world ? { pose: frame.world.pose, hands: frame.world.hands, face: frame.face } : frame;
    const f = this.mirror ? mirrorFrame(raw) : raw;
    const low = { left: false, right: false };
    const hands = {};
    for (const side of ['left', 'right']) {
      const h = this.hold[side].update(f.hands?.[side] || null, t);
      low[side] = h.low;
      hands[side] = h.points ? this.hand[side].filter(h.points, t) : null;
      if (!h.points) this.hand[side].reset();
    }
    const pose = f.pose ? this.pose.filter(f.pose, t) : null;
    const r = solveFrame({ pose, hands, face: f.face }, { expressions: this.expressions });
    let quats = this.rot.filter(r.quats, t);
    let expr = r.expr;
    if (this.live) {
      const dt = this.lastT === null ? 0 : Math.min(0.25, Math.max(0, t - this.lastT));
      quats = this.deadZone(quats);
      quats = this.restLostArms(quats, hands, pose, dt);
      Object.assign(this.out, quats); // what was sent out: the dead zone compares against it
      expr = this.smoothExpr(expr);
    }
    this.lastT = t;
    return { quats, expr, low: low.left || low.right || !pose, lost: r.lost };
  }

  /** A side whose hand (or the whole body) is not seen eases to rest over LIVE.restEase s. */
  restLostArms(quats, hands, pose, dt) {
    const out = { ...quats };
    for (const side of ['left', 'right']) {
      const target = hands[side] && pose ? 0 : 1;
      const step = dt / LIVE.restEase;
      this.restW[side] = target > this.restW[side] ? Math.min(1, this.restW[side] + step) : Math.max(0, this.restW[side] - step);
      const w = smoothstep(this.restW[side]);
      if (w <= 0) continue;
      for (const b of sideBones(side)) {
        const from = quats[b] || this.out[b] || REST[b];
        out[b] = w >= 1 ? REST[b] : slerpQ(from, REST[b], w);
      }
    }
    return out;
  }

  /** Ignore tiny movements: a bone follows only the part of a turn beyond the dead zone. */
  deadZone(quats) {
    const out = {};
    for (const [b, q] of Object.entries(quats)) {
      const prev = this.out[b];
      const dead = (b.includes('Thumb') || /Index|Middle|Ring|Little/.test(b) ? LIVE.deadFingers : LIVE.deadDeg) * DEG;
      if (!prev) { out[b] = q; continue; }
      const ang = 2 * Math.acos(Math.min(1, Math.abs(dot(prev, q) + prev[3] * q[3])));
      out[b] = ang <= dead ? prev : slerpQ(prev, q, (ang - dead) / ang);
    }
    return out;
  }

  smoothExpr(expr) {
    const out = {};
    for (const k of new Set([...Object.keys(expr), ...Object.keys(this.outExpr)])) {
      const prev = this.outExpr[k] ?? 0, v = expr[k] ?? 0;
      const next = prev + (v - prev) * LIVE.exprFollow;
      out[k] = Math.abs(next - prev) < LIVE.exprDead ? prev : Math.round(next * 100) / 100;
    }
    this.outExpr = out;
    return out;
  }
}

/** Live mirror tuning ("Avatar copies me"). */
export const LIVE = {
  pose: { minCutoff: 0.6, beta: 0.8 },   // One Euro on body points: lower = smoother
  hand: { minCutoff: 0.8, beta: 1.5 },
  rot: { minCutoff: 0.7, beta: 0.4 },
  deadDeg: 1.5,       // arm, wrist, head: turns smaller than this are ignored
  deadFingers: 3,     // fingers are noisier
  exprFollow: 0.35,   // expressions move this share of the way each frame
  exprDead: 0.04,
  restEase: 0.45,     // s for a lost arm to ease down to rest (and back)
};

const smoothstep = (u) => u * u * (3 - 2 * u);
const SIDE_BONES = {};
function sideBones(side) {
  if (!SIDE_BONES[side]) {
    SIDE_BONES[side] = [`${side}UpperArm`, `${side}LowerArm`, `${side}Hand`, ...Object.keys(REST).filter((b) => b.startsWith(side) && /Thumb|Index|Middle|Ring|Little/.test(b))];
  }
  return SIDE_BONES[side];
}
