// Sign studio: raw take → solved → edited motion.
import { test, assert } from './runner.js';
import { solveTake, buildMotion, defaultEdit, qualityReport, FPS } from '../avatar/takes.js';
import { BUILT_IN } from '../avatar/handshapes.js';
import { angleBetween } from '../avatar/motion.js';
import { restBody, hand } from './avatar-fixtures.js';

function rawTake(seconds = 1, fps = 12, { dropRight = [] } = {}) {
  const frames = [];
  for (let i = 0; i <= seconds * fps; i++) {
    const t = i / fps;
    const lost = dropRight.some(([a, b]) => t >= a && t < b);
    frames.push({ t, pose: restBody(), hands: { left: hand(0.2), right: lost ? null : hand(0.2, 'right') }, face: null });
  }
  return { frames };
}
const take = (raw) => ({ gloss: 'TEST', signer: 'S01', method: 'live', createdAt: '2026-01-01', raw, edit: defaultEdit(1), review: { status: 'draft' } });

test('a take becomes a valid 30 fps motion with a hold', () => {
  const raw = rawTake();
  const solved = solveTake(raw);
  assert(solved.frames.length === FPS + 1, `${solved.frames.length} frames`);
  const m = buildMotion(take(raw), solved);
  assert(m.fps === 30 && m.frames === 31 && m.hold.start > 0 && m.hold.end < m.duration, JSON.stringify(m.hold));
  assert(m.review.status === 'draft' && m.source.signer === 'S01');
});

test('trim and speed change the length; snap changes only finger bones', () => {
  const raw = rawTake();
  const solved = solveTake(raw);
  const t = take(raw);
  const base = buildMotion(t, solved);
  t.edit = { ...t.edit, trimStart: 0.2, trimEnd: 0.8 };
  assert(Math.abs(buildMotion(t, solved).duration - 0.6) < 0.04);
  t.edit = { ...defaultEdit(1), speed: 1.2 };
  assert(Math.abs(buildMotion(t, solved).duration - 1 / 1.2) < 0.04);
  t.edit = { ...defaultEdit(1), snaps: [{ side: 'right', from: 0, to: 1, shape: 'fist A', bones: BUILT_IN['fist A'] }] };
  const snapped = buildMotion(t, solved);
  const at = (m, b, i) => m.tracks[b].slice(i * 4, i * 4 + 4);
  assert(angleBetween(at(snapped, 'rightIndexIntermediate', 15), at(base, 'rightIndexIntermediate', 15)) > 30, 'finger moved');
  for (const b of ['rightUpperArm', 'rightLowerArm', 'rightHand', 'leftIndexIntermediate']) {
    assert(angleBetween(at(snapped, b, 15), at(base, b, 15)) < 0.5, `${b} must not move`);
  }
});

test('quality report: both hands share and lost-hand warnings', () => {
  const raw = rawTake(1, 20, { dropRight: [[0.4, 0.8]] });
  const q = qualityReport(raw, solveTake(raw));
  assert(q.bothHands > 55 && q.bothHands < 70, `${q.bothHands}%`);
  assert(q.warnings.some((w) => /^Right hand lost for 0\.4 s at 0\.4 s/.test(w)), q.warnings.join('|'));
  assert(q.lowFrames > 0);
});
