// The signs the recogniser can learn: every answer a patient or guest can give in the packs
// (YES / NO, picture board items, choices, numbers 0–10), plus NOTHING: hands resting,
// scratching, adjusting clothes, so the model can say "that was not a sign".
import { PACKS } from '../packs/index.js';

export const NOTHING = 'NOTHING';
export const NUMBER_WORDS = ['ZERO', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN'];

/** Board/option id → class name, e.g. "wake-up" → "WAKE-UP". */
export const glossOf = (id) => String(id).toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '');

let cache = null;

/**
 * [{ gloss, label, group, packs: [...] }] in a stable order. Groups: Answers, Body,
 * Symptoms and needs, Choices, Numbers, Not a sign.
 */
export function answerVocabulary() {
  if (cache) return cache;
  const map = new Map();
  const add = (gloss, label, group, pack) => {
    if (!map.has(gloss)) map.set(gloss, { gloss, label, group, packs: [] });
    const e = map.get(gloss);
    if (pack && !e.packs.includes(pack)) e.packs.push(pack);
  };
  add('YES', 'Yes', 'Answers');
  add('NO', 'No', 'Answers');
  for (const pack of PACKS) {
    add('YES', 'Yes', 'Answers', pack.id);
    add('NO', 'No', 'Answers', pack.id);
    for (const b of pack.board?.bodyParts || []) add(glossOf(b.id), b.label, 'Body', pack.id);
    for (const it of pack.board?.items || []) add(glossOf(it.id), it.label, 'Symptoms and needs', pack.id);
    for (const step of pack.steps || []) {
      for (const q of step.questions || []) {
        for (const o of q.options || []) add(glossOf(o.id), o.label, 'Choices', pack.id);
      }
    }
  }
  NUMBER_WORDS.forEach((w, n) => add(w, String(n), 'Numbers'));
  add(NOTHING, 'Not a sign (hands resting, scratching, adjusting clothes)', 'Not a sign');
  cache = [...map.values()];
  return cache;
}

export const vocabEntry = (gloss) => answerVocabulary().find((v) => v.gloss === gloss) || null;
