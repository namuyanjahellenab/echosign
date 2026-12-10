// Where motions come from, in this order:
//   1. this laptop's Sign studio (IndexedDB "motions" store), if approved;
//   2. the shipped files in assets/avatar/signs/ (listed in index.json), if approved;
//   3. none: the player says "Sign not made yet".
// Drafts are only used in testing mode, and only staff can turn that on. Glosses starting with
// "_" are test motions (not signs): only the avatar test screen may play them.
import { validateMotion } from './motion.js';
import * as store from '../ml/store.js';

export const SIGNS_DIR = './assets/avatar/signs/';
let index = null;
const cache = new Map(); // gloss -> validated shipped motion or null

/** The shipped list: [{ gloss, status, version, file }]. */
export async function shippedIndex() {
  if (!index) {
    index = fetch(`${SIGNS_DIR}index.json`).then((r) => (r.ok ? r.json() : { motions: [] }))
      .then((d) => (Array.isArray(d.motions) ? d.motions : []))
      .catch(() => []);
  }
  return index;
}

async function shipped(gloss) {
  if (cache.has(gloss)) return cache.get(gloss);
  const entry = (await shippedIndex()).find((e) => e.gloss === gloss);
  let m = null;
  if (entry) {
    try {
      const res = await fetch(`${SIGNS_DIR}${entry.file || `${gloss}.motion.json`}`);
      if (res.ok) m = validateMotion(await res.json());
    } catch { m = null; } // a broken file counts as not made
  }
  cache.set(gloss, m);
  return m;
}

async function local(gloss) {
  try {
    const rec = await store.get('motions', gloss);
    return rec?.motion ? validateMotion(rec.motion) : null;
  } catch { return null; }
}

/**
 * The motion to play for a gloss, or null.
 * opts.drafts: also drafts (testing mode); opts.test: allow "_" test motions.
 * Returns { motion, source: 'laptop' | 'shipped', status }.
 */
export async function findMotion(gloss, { drafts = false, test = false } = {}) {
  if (gloss.startsWith('_') && !test) return null;
  const ok = (m) => m && (m.review?.status === 'approved' || (drafts && m.review?.status === 'draft') || (test && gloss.startsWith('_')));
  const mine = await local(gloss);
  if (ok(mine)) return { motion: mine, source: 'laptop', status: mine.review?.status };
  const ship = await shipped(gloss);
  if (ok(ship)) return { motion: ship, source: 'shipped', status: ship.review?.status };
  return null;
}

/** Forget cached files (after shipping or importing). */
export function clearMotionCache() { index = null; cache.clear(); }

/**
 * Avatar status per gloss for the checklists: { GLOSS: { status: 'approved'|'draft'|'rejected', source } }.
 * The chosen motion on this laptop wins, then the shipped file, then any take. Missing = not made.
 */
export async function motionStatuses() {
  const [motions, takes, ship] = await Promise.all([
    store.getAll('motions').catch(() => []), store.getAll('takes').catch(() => []), shippedIndex(),
  ]);
  const out = {};
  for (const s of ship) if (!s.gloss.startsWith('_')) out[s.gloss] = { status: s.status, source: 'shipped' };
  for (const t of takes) if (!out[t.gloss] || out[t.gloss].source === 'take') out[t.gloss] = { status: t.review?.status || 'draft', source: 'take' };
  for (const m of motions) out[m.gloss] = { status: m.motion?.review?.status || 'draft', source: 'laptop' };
  return out;
}
export const statusName = (s) => ({ approved: 'Approved', draft: 'Draft', rejected: 'Rejected' }[s] || 'Not made');
