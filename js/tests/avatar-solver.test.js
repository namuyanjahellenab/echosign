// Solver: tracked landmarks → bones, on made-up fixture frames.
import { test, assert } from './runner.js';
import { solveFrame, mirrorFrame, quatToEuler } from '../avatar/solver.js';
import { restQuaternions } from '../avatar/rig.js';
import { angleBetween } from '../avatar/motion.js';
import { OneEuro, HandHold } from '../avatar/filters.js';

const DEG = Math.PI / 180;
const rest = restQuaternions();
// Fixtures are written in avatar space (X = signer's left, Y up, Z toward the camera) and turned
// into MediaPipe world axes (x = X, y = -Y, z = -Z).
const mp = ([X, Y, Z]) => ({ x: X, y: -Y, z: -Z, visibility: 1 });
const addv = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const dir = (deg, len) => [Math.cos(deg * DEG) * len, -Math.sin(deg * DEG) * len, 0];

/** Body with arms hanging 72° below horizontal and elbows bent 18° forward (the rest pose). */
export function restBody() {
  const pose = Array.from({ length: 33 }, () => mp([0, 0.3, 0]));
  const put = (i, p) => { pose[i] = mp(p); };
  put(23, [0.1, 0, 0]); put(24, [-0.1, 0, 0]);
  for (const [s, sh, el, wr] of [[1, 11, 13, 15], [-1, 12, 14, 16]]) {
    const S = [s * 0.17, 0.45, 0];
    const up = dir(72, 0.28); up[0] *= s;
    const E = addv(S, up);
    // forearm: continue the upper arm direction, bent 18° toward +Z
    const u = [up[0] / 0.28, up[1] / 0.28, 0];
    const f = [u[0] * Math.cos(18 * DEG), u[1] * Math.cos(18 * DEG), Math.sin(18 * DEG)];
    const W = addv(E, f.map((x) => x * 0.25));
    put(sh, S); put(el, E); put(wr, W);
  }
  return pose;
}

/** A left hand in the rest frame (fingers +X, back up +Y, thumb +Z). curl: 0 open, 1 fist. */
export function hand(curl, side = 'left') {
  const s = side === 'left' ? 1 : -1;
  const pts = Array(21).fill(0).map(() => [0, 0, 0]);
  pts[0] = [0, 0, 0];
  const knuckles = { 5: 0.03, 9: 0.01, 13: -0.01, 17: -0.03 };
  for (const [k, z] of Object.entries(knuckles)) {
    const base = +k;
    let p = [0.09, 0, z];
    pts[base] = p;
    let a = 0;
    for (let j = 1; j <= 3; j++) {
      a += curl * [80, 95, 70][j - 1] * DEG;
      p = addv(p, [Math.cos(a) * 0.03, -Math.sin(a) * 0.03, 0]);
      pts[base + j] = p;
    }
  }
  pts[1] = [0.02, 0, 0.03]; pts[2] = [0.045, 0, 0.055]; pts[3] = [0.065, 0, 0.07]; pts[4] = [0.085, 0, 0.08];
  return pts.map(([x, y, z]) => mp([x * s, y, z]));
}

const curlOf = (q) => Math.abs(quatToEuler(q)[2] / DEG);

test('arms down gives the rest pose within a few degrees', () => {
  const r = solveFrame({ pose: restBody(), hands: {} });
  for (const b of ['leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm']) {
    const d = angleBetween(r.quats[b], rest[b]);
    assert(d < 4, `${b} is ${d.toFixed(1)}° from rest`);
  }
  assert(angleBetween(r.quats.spine, [0, 0, 0, 1]) < 2, 'spine straight');
});

test('fist bends every finger, open hand keeps them straight', () => {
  const fist = solveFrame({ pose: null, hands: { left: hand(1), right: hand(1, 'right') } }).quats;
  const open = solveFrame({ pose: null, hands: { left: hand(0), right: hand(0, 'right') } }).quats;
  for (const side of ['left', 'right']) {
    for (const f of ['Index', 'Middle', 'Ring', 'Little']) {
      for (const j of ['Proximal', 'Intermediate', 'Distal']) {
        const b = `${side}${f}${j}`;
        assert(curlOf(fist[b]) > 50, `${b} fist ${curlOf(fist[b]).toFixed(0)}°`);
        assert(curlOf(open[b]) < 8, `${b} open ${curlOf(open[b]).toFixed(0)}°`);
      }
    }
  }
  // the bend goes towards the palm: -Z on the left, +Z on the right (the joint limits allow only that)
  assert(quatToEuler(fist.leftIndexIntermediate)[2] < 0 && quatToEuler(fist.rightIndexIntermediate)[2] > 0);
});

test('mirrored input gives mirrored bones', () => {
  const body = restBody();
  // raise the signer's right arm only
  body[14] = mp([-0.45, 0.45, 0]); body[16] = mp([-0.7, 0.45, 0]);
  const f = { pose: body, hands: {} };
  const a = solveFrame(f).quats, b = solveFrame(mirrorFrame(f)).quats;
  assert(angleBetween(a.rightUpperArm, rest.rightUpperArm) > 40, 'right arm raised');
  assert(angleBetween(b.leftUpperArm, rest.leftUpperArm) > 40, 'mirrored: left arm raised');
  assert(angleBetween(b.rightUpperArm, rest.rightUpperArm) < 4, 'mirrored: right arm at rest');
  const ea = quatToEuler(a.rightUpperArm), eb = quatToEuler(b.leftUpperArm);
  assert(Math.abs(ea[2] + eb[2]) < 0.05, 'z rotations are opposite');
});

test('expressions the avatar does not have are dropped', () => {
  const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const r = solveFrame({ pose: null, hands: {}, face: { matrix: m, blend: { browInnerUp: 0.9, jawOpen: 0.5 } } }, { expressions: ['aa', 'blink'] });
  assert(r.expr.aa === 0.5 && !('browUp' in r.expr), JSON.stringify(r.expr));
  assert(angleBetween(r.quats.head, [0, 0, 0, 1]) < 0.5);
});

test('filters: One Euro smooths noise, a lost hand is held then flagged', () => {
  const f = new OneEuro({ minCutoff: 1, beta: 0 });
  let last = 0, maxJump = 0;
  for (let i = 0; i < 60; i++) {
    const v = f.filter(i % 2 ? 1 : -1, i / 30); // raw input jumps by 2 every frame
    if (i > 10) maxJump = Math.max(maxJump, Math.abs(v - last));
    last = v;
  }
  assert(maxJump < 0.5, `jumps ${maxJump.toFixed(2)}`);
  const h = new HandHold({ holdFor: 0.3 });
  const pts = hand(0);
  assert(h.update(pts, 0).low === false);
  assert(h.update(null, 0.1).points === pts && h.update(null, 0.2).low === true, 'held and low confidence');
  assert(h.update(null, 0.5).points === null, 'gone after the hold');
  // a single-frame jump is rejected
  const far = pts.map((p) => ({ ...p, x: p.x + 0.5 }));
  const h2 = new HandHold({ holdFor: 0.3 });
  h2.update(pts, 0);
  assert(h2.update(far, 0.033).points === pts, 'outlier held back');
  assert(h2.update(far, 0.066).points === far, 'a real move is accepted on the next frame');
});
