// Readiness rules: when may sign recognition answer for a patient?
import { test, assert } from './runner.js';
import { READINESS, signReadiness, recognitionState } from '../ml/readiness.js';
import { FEATURE_SPEC } from '../vision/features.js';

const good = { samples: READINESS.minSamples, signers: READINESS.minSigners };
function meta(over = {}) {
  const classes = ['NO', 'NOTHING', 'YES'];
  return {
    classes,
    featureSpec: FEATURE_SPEC,
    perSign: Object.fromEntries(classes.map((g) => [g, { ...good }])),
    perClass: Object.fromEntries(classes.map((g) => [g, { n: 10, correct: 9, acc: 0.9 }])),
    ...over,
  };
}

test('a well-recorded, accurate sign is ready', () => {
  assert(signReadiness('YES', good, meta(), false).ready);
});

test('needs: samples, signers, training, accuracy', () => {
  const r = signReadiness('PAIN', { samples: 5, signers: 1 }, meta(), false);
  assert(!r.ready);
  assert(r.needs.some((n) => n.startsWith('15 more samples')), r.needs.join('|'));
  assert(r.needs.some((n) => n.startsWith('1 more signer')), r.needs.join('|'));
  assert(r.needs.includes('training'));
  const m = meta();
  m.perClass.YES.acc = 0.7;
  assert(signReadiness('YES', good, m, false).needs.some((n) => n.includes('70%')));
});

test('testing mode allows one signer', () => {
  const one = { samples: 25, signers: 1 };
  const m = meta({ perSign: { NO: one, NOTHING: one, YES: one } });
  assert(!signReadiness('YES', one, m, false).ready);
  assert(signReadiness('YES', one, m, true).ready);
  assert(!recognitionState(m, false).on);
  const st = recognitionState(m, true);
  assert(st.on && st.testing);
});

test('recognition is on with NOTHING and 2+ ready signs', () => {
  const st = recognitionState(meta(), false);
  assert(st.on, st.reason);
  assert(st.ready.has('YES') && st.ready.has('NO') && !st.ready.has('NOTHING'));
});

test('recognition is off without a model, NOTHING, or matching features', () => {
  assert(!recognitionState(null, false).on);
  const noNothing = meta({ classes: ['NO', 'YES'] });
  assert(/NOTHING/.test(recognitionState(noNothing, false).reason));
  const old = meta({ featureSpec: { ...FEATURE_SPEC, version: 0 } });
  assert(!recognitionState(old, false).on);
});

test('recognition is off with only one ready sign', () => {
  const m = meta();
  m.perClass.NO.acc = 0.5;
  const st = recognitionState(m, false);
  assert(!st.on && st.ready.size === 1, st.reason);
});
