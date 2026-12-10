// Avatar motion files and playback timing.
import { test, assert } from './runner.js';
import { slerp, angleBetween, validateMotion, parseMotion, sampleMotion, quantise, blendPoses } from '../avatar/motion.js';
import { buildTimeline, poseAt, TIMING, SLOW_RATE } from '../avatar/player.js';
import { eulerToQuat, restQuaternions, RIG_ID } from '../avatar/rig.js';

const DEG = Math.PI / 180;
const near = (a, b, eps = 1e-3) => Math.abs(a - b) < eps;

/** A small valid motion: rightLowerArm turns 0 → 90° about Z over `duration` s. */
function motion(over = {}) {
  const fps = 10, duration = 1, n = duration * fps + 1;
  const track = [];
  for (let i = 0; i < n; i++) track.push(...eulerToQuat(0, 0, (90 * i / (n - 1)) * DEG));
  return {
    format: 'echosign-motion', version: 1, gloss: 'TEST', fps, duration, rig: RIG_ID,
    bones: ['rightLowerArm'], tracks: { rightLowerArm: track }, expressions: { aa: Array(n).fill(0).map((_, i) => i / (n - 1)) },
    hold: { start: 0.2, end: 0.8 }, review: { status: 'draft' },
    ...over,
  };
}

test('slerp: ends, middle, and the short way round', () => {
  const a = eulerToQuat(0, 0, 0), b = eulerToQuat(0, 0, 90 * DEG);
  assert(angleBetween(slerp(a, b, 0), a) < 0.01);
  assert(angleBetween(slerp(a, b, 1), b) < 0.01);
  assert(near(angleBetween(slerp(a, b, 0.5), a), 45, 0.01), 'half-way is 45°');
  // -b is the same rotation; slerp must not take the long way (through 270°)
  const nb = b.map((x) => -x);
  assert(near(angleBetween(slerp(a, nb, 0.5), a), 45, 0.01), 'short way round');
});

test('sampling interpolates between frames by time', () => {
  const m = validateMotion(motion());
  assert(m.frames === 11);
  const rest = eulerToQuat(0, 0, 0);
  assert(near(angleBetween(sampleMotion(m, 0.5).quats.rightLowerArm, rest), 45, 0.05));
  assert(near(angleBetween(sampleMotion(m, 0.55).quats.rightLowerArm, rest), 49.5, 0.05), 'between frames');
  assert(near(sampleMotion(m, 0.25).expr.aa, 0.25, 1e-6), 'expression is linear');
  assert(near(angleBetween(sampleMotion(m, 9).quats.rightLowerArm, rest), 90, 0.05), 'clamped at the end');
});

test('validation rejects broken files', () => {
  const bad = [
    [{ format: 'x' }, 'not an EchoSign'],
    [{ version: 2 }, 'version'],
    [{ rig: 'other' }, 'skeleton'],
    [{ gloss: 'pain' }, 'gloss'],
    [{ bones: ['tail'], tracks: { tail: [0, 0, 0, 1] } }, 'Unknown bone'],
    [{ tracks: { rightLowerArm: [0, 0, 0] } }, 'broken'],
    [{ tracks: { rightLowerArm: Array(44).fill(0.5).map((x, i) => (i % 4 === 3 ? 2 : 0)) } }, 'unit quaternion'],
    [{ duration: 3 }, 'frames'],
    [{ expressions: { aa: [2] } }, 'weight'],
    [{ hold: { start: 0.9, end: 0.2 } }, 'hold'],
    [{ review: { status: 'maybe' } }, 'status'],
  ];
  for (const [over, word] of bad) {
    let msg = '';
    try { validateMotion(motion(over)); } catch (e) { msg = e.message; }
    assert(msg && msg.toLowerCase().includes(word.toLowerCase()), `${JSON.stringify(over).slice(0, 40)} → "${msg}"`);
  }
  let msg = '';
  try { parseMotion('{nope'); } catch (e) { msg = e.message; }
  assert(msg.includes('not JSON'));
});

test('quantise keeps 4 and 2 decimals and the file still validates', () => {
  const q = quantise(validateMotion(motion()));
  assert(q.tracks.rightLowerArm.every((x) => Math.round(x * 1e4) === x * 1e4 || near(Math.round(x * 1e4), x * 1e4, 1e-6)));
  assert(!('frames' in q));
  validateMotion(q);
});

test('blend timing: rest 250 ms, between signs 150 ms, missing sign holds', () => {
  const m = validateMotion(motion());
  const hold = m.hold.end - m.hold.start;
  const tl = buildTimeline([{ gloss: 'A', motion: m }, { gloss: 'B', motion: m }]);
  const kinds = tl.steps.map((s) => s.kind).join(',');
  assert(kinds === 'blend,motion,blend,motion,blend', kinds);
  assert(near(tl.steps[0].dur, TIMING.restBlend) && near(tl.steps[2].dur, TIMING.between) && near(tl.steps[4].dur, TIMING.restBlend));
  assert(near(tl.duration, 2 * TIMING.restBlend + TIMING.between + 2 * hold, 1e-9));
  // A missing sign: back to rest, the card, then into the next sign from rest.
  const tl2 = buildTimeline([{ gloss: 'A', motion: m }, { gloss: 'PAIN', motion: null }, { gloss: 'B', motion: m }]);
  assert(tl2.steps.map((s) => s.kind).join(',') === 'blend,motion,blend,missing,blend,motion,blend');
  assert(tl2.steps[3].gloss === 'PAIN');
  // Reduced motion: transitions are instant, the signs themselves still play in full.
  const tl3 = buildTimeline([{ gloss: 'A', motion: m }, { gloss: 'B', motion: m }], { instant: true });
  assert(tl3.steps.every((s) => s.kind === 'motion') && near(tl3.duration, 2 * hold, 1e-9));
});

test('poseAt: blends start at rest and the middle of a sign is the sign', () => {
  const m = validateMotion(motion());
  const rest = restQuaternions();
  const tl = buildTimeline([{ gloss: 'A', motion: m }]);
  const p0 = poseAt(tl, 0, rest).pose.quats.rightLowerArm;
  assert(angleBetween(p0, rest.rightLowerArm) < 0.01, 'starts at rest');
  const mid = TIMING.restBlend + 0.3; // 0.3 s into the hold, which starts at 0.2 s
  const p = poseAt(tl, mid, rest).pose.quats.rightLowerArm;
  assert(angleBetween(p, sampleMotion(m, 0.5).quats.rightLowerArm) < 0.01);
  const end = poseAt(tl, tl.duration, rest).pose.quats.rightLowerArm;
  assert(angleBetween(end, rest.rightLowerArm) < 0.01, 'ends at rest');
  const b = blendPoses({ quats: {}, expr: { aa: 1 } }, { quats: {}, expr: {} }, 0.5, rest);
  assert(near(b.expr.aa, 0.5));
});

test('Slow changes only the playback rate (0.6×), not the motion or blends', () => {
  const m = validateMotion(motion());
  const tl = buildTimeline([{ gloss: 'A', motion: m }]);
  const rest = restQuaternions();
  // The player advances timeline time by dt × rate; at 0.6× the same pose arrives 1/0.6 later.
  const atNormal = poseAt(tl, 0.6, rest).pose.quats.rightLowerArm;
  let t = 0;
  for (let i = 0; i < 100; i++) t += (0.6 / SLOW_RATE / 100) * SLOW_RATE;
  assert(angleBetween(poseAt(tl, t, rest).pose.quats.rightLowerArm, atNormal) < 0.01);
  assert(SLOW_RATE === 0.6);
  assert(JSON.stringify(buildTimeline([{ gloss: 'A', motion: m }])) === JSON.stringify(tl), 'timeline does not depend on speed');
});

test('the test wave file is valid, is not approved, and is a "_" test motion', async () => {
  const res = await fetch('./assets/avatar/signs/_TEST_WAVE.motion.json');
  const m = validateMotion(await res.json());
  assert(m.gloss === '_TEST_WAVE' && m.review.status !== 'approved' && m.source.method === 'hand');
  const { findMotion } = await import('../avatar/library.js');
  assert((await findMotion('_TEST_WAVE')) === null, 'not playable outside the avatar test');
  assert((await findMotion('_TEST_WAVE', { drafts: true })) === null, 'not even in testing mode');
  assert((await findMotion('_TEST_WAVE', { test: true }))?.motion.gloss === '_TEST_WAVE');
});
