// Sign answers: turn one signed answer (tracker frames, kept in memory only) into a guess
// among the answers the question allows. Never a final answer by itself: the patient always
// confirms ("YES — correct" / "NO — try again"), and after 2 misses the app switches to the
// picture board or YES/NO buttons. Nothing about the patient's signing is stored.
import { packFrames, rawFeatures } from '../vision/features.js';
import { NOTHING, glossOf, NUMBER_WORDS } from './vocab.js';
import { activeModel, modelInfo, predict } from './model.js';
import { loadTF } from './tf.js';
import { recognitionState } from './readiness.js';

export const RECOGNISE = {
  confident: 0.75,   // top answer at least this…
  margin: 0.2,       // …and this far ahead of the second: "Did you sign YES?"
  unsure: 0.5,       // between this and confident: "Not sure — is it one of these?" (top 3)
  maxFails: 2,       // then switch to the board / YES-NO buttons
};

/**
 * The answers a question allows, as [{ gloss, label, value, item? }].
 * YES/NO questions: YES, NO. Board questions: body parts, board items and the question's own
 * options. Number questions: the numbers in range. Others: none.
 */
export function expectedAnswers(question, pack) {
  if (!question) return [];
  if (question.type === 'yesno' || question.input === 'yesno') {
    return [{ gloss: 'YES', label: 'Yes', value: 'YES' }, { gloss: 'NO', label: 'No', value: 'NO' }];
  }
  if (question.input === 'number') {
    const max = Math.min(question.max ?? 10, 10);
    return NUMBER_WORDS.slice(0, max + 1).map((w, n) => ({ gloss: w, label: String(n), value: n }));
  }
  const out = [];
  for (const o of question.options || []) out.push({ gloss: glossOf(o.id), label: o.label, value: o.id, item: o });
  // The picture board's signs, for questions answered on the board.
  if (question.input === 'picture' || question.answerWith === 'picture' || question.type === 'picture') {
    for (const b of pack?.board?.bodyParts || []) out.push({ gloss: glossOf(b.id), label: b.label, value: b.id, item: b });
    for (const it of pack?.board?.items || []) out.push({ gloss: glossOf(it.id), label: it.label, value: it.id, item: it });
  }
  return out;
}

/**
 * Keep only the expected answers (plus NOTHING), make their probabilities add up to 1 again,
 * and decide what to show. Returns { kind: 'confident' | 'unsure' | 'none', top: [{ gloss, p }] }.
 */
export function decide(probs, classes, expectedGlosses, cfg = RECOGNISE) {
  const allowed = new Set([...expectedGlosses, NOTHING]);
  const list = classes.map((g, i) => ({ gloss: g, p: probs[i] })).filter((x) => allowed.has(x.gloss));
  const sum = list.reduce((s, x) => s + x.p, 0);
  if (!(sum > 0)) return { kind: 'none', top: [] };
  for (const x of list) x.p /= sum;
  list.sort((a, b) => b.p - a.p);
  const [first, second] = list;
  const answers = list.filter((x) => x.gloss !== NOTHING);
  if (first.gloss === NOTHING || first.p < cfg.unsure) return { kind: 'none', top: answers.slice(0, 3) };
  if (first.p >= cfg.confident && first.p - (second?.p || 0) >= cfg.margin) return { kind: 'confident', top: [first] };
  return { kind: 'unsure', top: answers.slice(0, 3) };
}

/** Recognition state for the active model, without loading TensorFlow. */
export async function currentRecognition() {
  const info = await modelInfo();
  return { ...recognitionState(info?.meta || null), meta: info?.meta || null };
}

/** Tracker frames of one sign → class probabilities from the active model ({ probs, classes }). */
export async function recogniseFrames(frames) {
  const [tf, active] = await Promise.all([loadTF(), activeModel()]);
  if (!active) throw new Error('No sign recognition model.');
  const aspect = frames[0]?.aspect || 4 / 3;
  const features = rawFeatures(packFrames(frames), aspect);
  return { probs: predict(tf, active.model, features), classes: active.meta.classes };
}
