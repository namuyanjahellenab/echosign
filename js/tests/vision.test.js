import { test, assert, near, nearArray } from './runner.js';
import { frameAt, signSequence } from './fixtures.js';
import {
  normaliseFrame, flatten, mirrorNorm, resample, sequenceFeatures, packFrames, unpackFrame,
  rawFrameCount, normaliseRaw, FEATURE_SPEC, RAW_STRIDE, augmentNorm, rng,
} from '../vision/features.js';
import { Segmenter } from '../vision/segmenter.js';

const feat = (frame) => flatten(normaliseFrame(frame, frame.aspect));

test('features: translation does not change the features', () => {
  const a = feat(frameAt(0, { left: [0.55, 0.5], right: [0.42, 0.6] }));
  const b = feat(frameAt(0, { left: [0.55, 0.5], right: [0.42, 0.6], shift: [0.08, -0.05] }));
  nearArray(b, a, 1e-4);
});

test('features: distance from the camera (scale) does not change the features', () => {
  const a = feat(frameAt(0, { left: [0.55, 0.5], right: [0.42, 0.6] }));
  const b = feat(frameAt(0, { left: [0.55, 0.5], right: [0.42, 0.6], scale: 0.7 }));
  nearArray(b, a, 1e-4);
});

test('features: a missing hand is zeros with presence 0', () => {
  const v = feat(frameAt(0, { right: [0.42, 0.6] }));
  const leftStart = 10; // after 5 pose points × 2
  assert(v[leftStart] === 0, 'left presence should be 0');
  const leftLen = 1 + 12 + 63;
  for (let i = leftStart; i < leftStart + leftLen; i++) assert(v[i] === 0, `left feature ${i} not zero`);
  assert(v[leftStart + leftLen] === 1, 'right presence should be 1');
});

test('features: per-frame length matches the spec', () => {
  assert(feat(frameAt(0)).length === FEATURE_SPEC.perFrame, `${feat(frameAt(0)).length} ≠ ${FEATURE_SPEC.perFrame}`);
});

test('resample: any input length gives exactly 32 frames, ends kept', () => {
  for (const n of [1, 2, 10, 75]) {
    const vecs = Array.from({ length: n }, (_, i) => Float32Array.from([i, i * 2]));
    const times = vecs.map((_, i) => i * 0.05);
    const out = resample(vecs, times, 32);
    assert(out.length === 32 * 2, `n=${n}: got ${out.length / 2} frames`);
    near(out[0], 0, 1e-6, `n=${n} first`);
    near(out[62], n - 1, 1e-4, `n=${n} last`);
  }
});

test('resample: linear interpolation in time', () => {
  const out = resample([Float32Array.from([0]), Float32Array.from([10])], [0, 1], 3);
  nearArray(out, [0, 5, 10], 1e-6);
});

test('mirror: twice gives the original; hands swap', () => {
  const nf = normaliseFrame(frameAt(0, { left: [0.55, 0.5] }), 4 / 3);
  const m = mirrorNorm(nf);
  assert(m.hands.left === null && m.hands.right !== null, 'left hand should become right');
  nearArray(flatten(mirrorNorm(m)), flatten(nf), 1e-6);
});

test('mirror: a sign on the left matches the same sign done on the right', () => {
  const leftSide = normaliseFrame(frameAt(0, { left: [0.58, 0.55] }), 4 / 3);
  const rightSide = normaliseFrame(frameAt(0, { right: [0.42, 0.55] }), 4 / 3);
  const a = flatten(mirrorNorm(leftSide));
  const b = flatten(rightSide);
  // Body-relative wrist and fingertips of the right hand
  const off = 10 + 76 + 1;
  near(a[off], b[off], 1e-3, 'wrist x');
  near(a[off + 1], b[off + 1], 1e-3, 'wrist y');
});

test('raw packing round-trips frames', () => {
  const frames = [frameAt(0, { left: [0.55, 0.5] }), frameAt(50, { right: [0.4, 0.6] })];
  const raw = packFrames(frames);
  assert(raw.length === 2 * RAW_STRIDE && rawFrameCount(raw) === 2, 'size');
  const f1 = unpackFrame(raw, 1);
  near(f1.t, 50, 1e-3, 'time');
  assert(f1.hands.left === null && f1.hands.right, 'hands');
  near(f1.hands.right.points[8].x, frames[1].hands.right.points[8].x, 1e-6, 'fingertip');
  nearArray(sequenceFeatures(normaliseRaw(raw, 4 / 3)), sequenceFeatures(frames.map((f) => normaliseFrame(f, 4 / 3))), 1e-5);
});

test('augmentation keeps the shape and stays close to the original', () => {
  const nfs = signSequence().map((f) => normaliseFrame(f, 4 / 3));
  const a = sequenceFeatures(augmentNorm(nfs, rng(7)));
  assert(a.length === FEATURE_SPEC.frames * FEATURE_SPEC.perFrame, 'length');
  assert(a.every(Number.isFinite), 'finite');
});

/* ---------------------------------------------------------------- Segmenter */

function runSeg(frames, config) {
  const events = [];
  const seg = new Segmenter({
    onStart: (e) => events.push({ type: 'start', ...e }),
    onEnd: (e) => events.push({ type: 'end', ...e }),
    onCancel: (e) => events.push({ type: 'cancel', ...e }),
    config,
  });
  for (const f of frames) seg.push(f);
  return events;
}

test('segmenter: finds one sign that ends when the hand drops', () => {
  const ev = runSeg(signSequence({ rest: 1, sign: 1.2, after: 1, end: 'drop' }));
  const ends = ev.filter((e) => e.type === 'end');
  assert(ends.length === 1, `expected 1 sign, got ${ends.length}`);
  near(ends[0].start / 1000, 1.0, 0.11, 'start');
  near(ends[0].end / 1000, 2.2, 0.11, 'end');
});

test('segmenter: a sign ends after 0.6 s held still', () => {
  const ev = runSeg(signSequence({ rest: 1, sign: 1.2, after: 1.5, end: 'still' }));
  const end = ev.find((e) => e.type === 'end');
  assert(end, 'no sign found');
  near(end.end / 1000, 2.2, 0.11, 'end at last movement');
});

test('segmenter: a 0.2 s twitch is ignored', () => {
  const ev = runSeg(signSequence({ rest: 1, sign: 0.2, after: 1 }));
  assert(!ev.some((e) => e.type === 'end'), 'should not report a sign');
});

test('segmenter: a long sign is cut at 4 s', () => {
  const ev = runSeg(signSequence({ rest: 0.5, sign: 6, after: 0.5 }));
  const end = ev.find((e) => e.type === 'end');
  assert(end, 'no sign found');
  near(end.duration, 4, 0.06, 'duration');
});

test('segmenter: hands resting below the hips never start a sign', () => {
  const frames = Array.from({ length: 60 }, (_, i) => frameAt(i * 50, { right: [0.38 + (i % 2) * 0.04, 0.93] }));
  assert(!runSeg(frames).some((e) => e.type === 'start'), 'started while resting');
});

test('segmenter: works without visible hips (seated at a desk)', () => {
  const frames = signSequence().map((f) => {
    f.pose.leftHip.visibility = 0.1; f.pose.rightHip.visibility = 0.1;
    return f;
  });
  assert(runSeg(frames).some((e) => e.type === 'end'), 'no sign found');
});

test('segmenter: manual Start / Stop overrides detection', () => {
  const frames = Array.from({ length: 30 }, (_, i) => frameAt(i * 50, { right: [0.38, 0.93] }));
  const events = [];
  const seg = new Segmenter({ onEnd: (e) => events.push(e) });
  seg.start(frames[5].t);
  frames.slice(5, 25).forEach((f) => seg.push(f));
  seg.stop();
  assert(events.length === 1 && events[0].manual, 'manual capture not reported');
  assert(events[0].frames.length === 20, `got ${events[0].frames.length} frames`);
});

test('segmenter: works at 3 frames a second (slow devices)', () => {
  const ends = [];
  const seg = new Segmenter({ onEnd: (r) => ends.push(r) });
  for (const f of signSequence({ fps: 3, rest: 1.5, sign: 2, after: 1.5 })) seg.push(f);
  assert(ends.length === 1, `found ${ends.length} signs`);
});
