// Registry of service packs. To add a pack: create js/packs/<id>.js and add it here.
import clinic from './clinic.js';
import hotel from './hotel.js';

export const PACKS = [clinic, hotel];

export function getPack(id) {
  return PACKS.find((p) => p.id === id) || PACKS[0];
}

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
