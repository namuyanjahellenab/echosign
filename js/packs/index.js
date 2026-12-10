// Registry of service packs. To add a pack: create js/packs/<id>.js and add it here.
import clinic from './clinic.js';
import hotel from './hotel.js';

export const PACKS = [clinic, hotel];

export function getPack(id) {
  return PACKS.find((p) => p.id === id) || PACKS[0];
}
