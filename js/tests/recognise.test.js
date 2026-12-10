// Sign answers: thresholds and which answers a question allows.
import { test, assert, near } from './runner.js';
import { decide, expectedAnswers, RECOGNISE } from '../ml/recognise.js';
import clinic from '../packs/clinic.js';

const classes = ['HEAD', 'NO', 'NOTHING', 'PAIN', 'YES'];

test('confident: renormalised over expected answers and NOTHING only', () => {
  // HEAD and PAIN are not allowed for a yes/no question; their share is removed.
  const d = decide([0.3, 0.05, 0.05, 0.1, 0.5], classes, ['YES', 'NO']);
  assert(d.kind === 'confident', d.kind);
  assert(d.top[0].gloss === 'YES');
  near(d.top[0].p, 0.5 / 0.6, 1e-6);
});

test('confident starts at 0.75', () => {
  assert(decide([0, 0.24, 0, 0, 0.76], classes, ['YES', 'NO']).kind === 'confident');
  assert(decide([0, 0.26, 0, 0, 0.74], classes, ['YES', 'NO']).kind === 'unsure');
  // With a custom config the 0.2 margin rule is checked too.
  assert(decide([0, 0.3, 0, 0, 0.7], classes, ['YES', 'NO'], { ...RECOGNISE, confident: 0.6, margin: 0.5 }).kind === 'unsure');
});

test('between 0.5 and 0.75: unsure, top 3 without NOTHING', () => {
  const d = decide([0.2, 0.1, 0.05, 0.05, 0.6], classes, ['YES', 'NO', 'HEAD', 'PAIN']);
  assert(d.kind === 'unsure', d.kind);
  assert(d.top.length === 3 && d.top[0].gloss === 'YES' && !d.top.some((t) => t.gloss === 'NOTHING'));
});

test('below 0.5 or NOTHING on top: did not catch it', () => {
  assert(decide([0.3, 0.3, 0, 0, 0.4], classes, ['YES', 'NO', 'HEAD']).kind === 'none');
  assert(decide([0, 0.1, 0.8, 0, 0.1], classes, ['YES', 'NO']).kind === 'none');
});

test('thresholds are in one config object', () => {
  assert(RECOGNISE.confident === 0.75 && RECOGNISE.margin === 0.2 && RECOGNISE.unsure === 0.5 && RECOGNISE.maxFails === 2);
});

test('expected answers: yes/no, board, numbers, open', () => {
  assert(expectedAnswers({ type: 'yesno' }, clinic).map((e) => e.gloss).join() === 'YES,NO');
  const board = expectedAnswers({ type: 'picture' }, clinic);
  assert(board.length === (clinic.board.bodyParts?.length || 0) + clinic.board.items.length, `board ${board.length}`);
  assert(board.every((e) => /^[A-Z0-9-]+$/.test(e.gloss)));
  const num = expectedAnswers({ input: 'number', max: 3 }, clinic);
  assert(num.map((e) => e.gloss).join() === 'ZERO,ONE,TWO,THREE');
  assert(expectedAnswers({ type: 'open' }, clinic).length === 0);
  assert(expectedAnswers({ type: 'open', answerWith: 'picture' }, clinic).length === board.length);
  assert(expectedAnswers(null, clinic).length === 0);
});
