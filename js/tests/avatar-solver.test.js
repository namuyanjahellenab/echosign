// Solver: tracked landmarks → bones, on made-up fixture frames.
import { test, assert } from './runner.js';
import { solveFrame, mirrorFrame, quatToEuler, SolvePipeline, LIVE } from '../avatar/solver.js';
import { restQuaternions } from '../avatar/rig.js';
import { angleBetween } from '../avatar/motion.js';
import { OneEuro, HandHold } from '../avatar/filters.js';
import { restBody, hand } from './avatar-fixtures.js';

const DEG = Math.PI / 180;
const rest = restQuaternions();
const mp = ([X, Y, Z]) => ({ x: X, y: -Y, z: -Z, visibility: 1 });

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

/** Body with the signer's right arm bent up in front (like holding a hand up). */
function bentBody() {
  const body = restBody();
  body[14] = mp([-0.3, 0.3, 0.1]); body[16] = mp([-0.25, 0.55, 0.25]);
  return body;
}

test('live mirror: an arm whose hand is not seen eases down to rest', () => {
  const p = new SolvePipeline({ live: true });
  let q;
  for (let i = 0; i <= 30; i++) q = p.step({ pose: bentBody(), hands: { left: hand(0.2), right: hand(0.2, 'right') } }, i / 30).quats;
  assert(angleBetween(q.rightLowerArm, rest.rightLowerArm) > 30, 'follows the bent arm while the hand is seen');
  const t0 = 1;
  const mid = p.step({ pose: bentBody(), hands: { left: hand(0.2), right: null } }, t0 + 0.6).quats; // past the 0.4 s hold
  let end;
  for (let i = 1; i <= 30; i++) end = p.step({ pose: bentBody(), hands: { left: hand(0.2), right: null } }, t0 + 0.6 + i / 30).quats;
  assert(angleBetween(end.rightLowerArm, rest.rightLowerArm) < 1 && angleBetween(end.rightUpperArm, rest.rightUpperArm) < 1, 'at rest after the ease');
  assert(angleBetween(end.rightIndexIntermediate, rest.rightIndexIntermediate) < 1, 'fingers relaxed too');
  assert(angleBetween(mid.rightLowerArm, rest.rightLowerArm) > 1, 'eases, does not jump');
  assert(angleBetween(end.leftLowerArm, rest.leftLowerArm) < 6, 'the seen arm still follows');
});

test('live mirror: tiny movements are ignored, real ones followed', () => {
  const p = new SolvePipeline({ live: true });
  const jitter = (pts, k) => pts.map((pt, i) => ({ ...pt, x: pt.x + 0.002 * Math.sin(k * 7 + i), y: pt.y + 0.002 * Math.cos(k * 5 + i) }));
  let prev = null, maxMove = 0;
  for (let i = 0; i < 90; i++) {
    const q = p.step({ pose: jitter(restBody(), i), hands: { left: jitter(hand(0.2), i), right: jitter(hand(0.2, 'right'), i) } }, i / 30).quats;
    if (i > 45 && prev) for (const b of ['rightUpperArm', 'rightLowerArm', 'rightHand', 'rightIndexProximal']) maxMove = Math.max(maxMove, angleBetween(q[b], prev[b]));
    prev = q;
  }
  assert(maxMove < 0.1, `still while still: moved ${maxMove.toFixed(3)}°`);
  let q;
  for (let i = 0; i < 30; i++) q = p.step({ pose: bentBody(), hands: { left: hand(0.2), right: hand(0.2, 'right') } }, 3 + i / 30).quats;
  assert(angleBetween(q.rightLowerArm, rest.rightLowerArm) > 30, 'a real movement still comes through');
  assert(LIVE.deadDeg > 0);
});
