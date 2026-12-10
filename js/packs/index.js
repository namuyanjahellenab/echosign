// Registry of service packs. To add a pack: create js/packs/<id>.js and add it here.
import clinic from './clinic.js';
import hotel from './hotel.js';

export const PACKS = [clinic, hotel];

export function getPack(id) {
  return PACKS.find((p) => p.id === id) || PACKS[0];
}

/** Route of a visit step, e.g. "visit/reception". */
export const stepRoute = (step) => `visit/${step.id}`;

/** First route of a pack's visit. */
export const firstRoute = (pack) => stepRoute(pack.steps[0]);

/**
 * Every phrase and question of a pack, once each (same text = same entry),
 * tagged with the section it comes from.
 */
export function packEntries(pack) {
  const seen = new Set();
  const out = [];
  const push = (entry, section) => {
    if (seen.has(entry.text)) return;
    seen.add(entry.text);
    out.push({ ...entry, section });
  };
  for (const step of pack.steps || []) for (const q of step.questions || []) push(q, step.title);
  for (const p of pack.phrases || []) push(p, 'Phrases');
  return out;
}

/** A question of the pack by id. */
export function findQuestion(pack, id) {
  for (const step of pack.steps) {
    const q = (step.questions || []).find((x) => x.id === id);
    if (q) return q;
  }
  return null;
}

/** The urgent reason an answer raises, from the question's `urgentIf` rule, or null. */
export function answerUrgency(question, answer) {
  const rule = question?.urgentIf;
  if (!rule || !answer) return null;
  if (rule.value && answer.value === rule.value) return rule.reason;
  if (rule.includes) {
    const values = Array.isArray(answer.value) ? answer.value : [answer.text || ''];
    const hit = values.some((v) => String(v).toLowerCase().includes(rule.includes.toLowerCase()));
    if (hit) return rule.reason;
  }
  return null;
}
