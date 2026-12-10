// Moving motions between laptops.
//   <GLOSS>.motion.json         one approved motion (ships as assets/avatar/signs/<GLOSS>.motion.json)
//   *.echosign-motions.json     all approved motions: { format, version, rig, exportedAt, motions: [...] }
//   *.echosign-takes.json       raw landmark takes, so another laptop can re-solve them
// Import validates every motion, merges by gloss and date, and asks which to keep when both
// laptops have an approved version.
import * as store from '../ml/store.js';
import { validateMotion } from './motion.js';
import { RIG_ID } from './rig.js';
import { clearMotionCache } from './library.js';
import { motionFile } from './takes.js';

export const BUNDLE_FORMAT = 'echosign-motions';
export const TAKES_FORMAT = 'echosign-takes';
export const BUNDLE_VERSION = 1;

/** Download one motion as <GLOSS>.motion.json. */
export function exportOne(motion) {
  store.download(JSON.stringify(motionFile(motion)), `${motion.gloss}.motion.json`);
}

/** Download every approved motion on this laptop as one bundle. Returns how many. */
export async function exportBundle() {
  const motions = (await store.getAll('motions')).map((r) => r.motion).filter((m) => m?.review?.status === 'approved');
  if (!motions.length) return 0;
  const bundle = { format: BUNDLE_FORMAT, version: BUNDLE_VERSION, rig: RIG_ID, exportedAt: new Date().toISOString(), motions };
  store.download(JSON.stringify(bundle), `echosign-${store.dateStamp()}.echosign-motions.json`);
  return motions.length;
}

/** Parse a bundle (or a single motion file) into validated motions. Throws on a broken file. */
export function parseBundle(text) {
  let d;
  try { d = JSON.parse(text); } catch { throw new Error('This file could not be read (not JSON).'); }
  if (d?.format === 'echosign-motion') return [validateMotion(d)];
  if (d?.format !== BUNDLE_FORMAT) throw new Error('This is not an EchoSign motions file.');
  if (d.version !== BUNDLE_VERSION) throw new Error(`Motions file version ${d.version} is not supported.`);
  if (d.rig !== RIG_ID) throw new Error(`These motions were made for another skeleton (${d.rig}).`);
  if (!Array.isArray(d.motions)) throw new Error('The file has no motions.');
  return d.motions.map((m, i) => {
    try { return validateMotion(m); } catch (e) { throw new Error(`Motion ${i + 1} (${m?.gloss || '?'}): ${e.message}`); }
  });
}

const stamp = (m) => m.review?.date || m.source?.createdAt || '';

/**
 * Merge a bundle into this laptop's motions.
 * askKeep(gloss, mine, theirs) → true to take the imported one (both approved).
 * Returns { added, updated, skipped }.
 */
export async function importBundle(text, askKeep = () => false) {
  const incoming = parseBundle(text);
  const result = { added: 0, updated: 0, skipped: 0 };
  for (const m of incoming) {
    const rec = await store.get('motions', m.gloss).catch(() => null);
    const mine = rec?.motion;
    let take = false;
    if (!mine) take = true;
    else if (mine.review?.status === 'approved' && m.review?.status === 'approved') take = stamp(m) !== stamp(mine) && await askKeep(m.gloss, mine, m);
    else if (m.review?.status === 'approved') take = true;               // approved beats draft/rejected
    else if (mine.review?.status !== 'approved') take = stamp(m) > stamp(mine); // newer draft wins
    if (!take) { result.skipped++; continue; }
    await store.put('motions', { gloss: m.gloss, takeId: null, motion: motionFile(m), updatedAt: new Date().toISOString(), imported: true });
    result[mine ? 'updated' : 'added']++;
  }
  clearMotionCache();
  return result;
}

/** Download every take's raw landmarks (with its edits and review), for re-solving elsewhere. */
export async function exportRawTakes() {
  const takes = await store.getAll('takes');
  if (!takes.length) return 0;
  const data = { format: TAKES_FORMAT, version: BUNDLE_VERSION, rig: RIG_ID, exportedAt: new Date().toISOString(), takes: takes.map(({ motion, ...t }) => t) };
  store.download(JSON.stringify(data), `echosign-${store.dateStamp()}.echosign-takes.json`);
  return takes.length;
}

/** Add raw takes from another laptop (as drafts to re-solve). Same id = skipped. */
export async function importRawTakes(text) {
  let d;
  try { d = JSON.parse(text); } catch { throw new Error('This file could not be read (not JSON).'); }
  if (d?.format !== TAKES_FORMAT || !Array.isArray(d.takes)) throw new Error('This is not an EchoSign takes file.');
  const r = { added: 0, skipped: 0 };
  for (const t of d.takes) {
    if (!t?.id || !t.gloss || !t.raw?.frames?.length || !t.edit || !store.SIGNER_CODE.test(t.signer || '')) { r.skipped++; continue; }
    if (await store.get('takes', t.id).catch(() => null)) { r.skipped++; continue; }
    // The motion is rebuilt by "Re-solve all drafts"; keep a placeholder until then.
    await store.put('takes', {
      ...t,
      review: { status: 'draft', reviewer: '', date: '', notes: '' },
      quality: t.quality || { bothHands: 0, lowFrames: 0, jitter: 0, warnings: [] },
      motion: { duration: 0, review: { status: 'draft' } },
      needsSolve: true,
    });
    r.added++;
  }
  return r;
}
