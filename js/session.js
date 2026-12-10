// In-memory visit session.
//
// PRIVACY: everything about the person being served lives only in the one
// `session` object below. It is never written to localStorage, IndexedDB,
// cookies, the console or any server. wipe() drops it.

const IDLE_LIMIT_MS = 10 * 60 * 1000;   // wipe after 10 minutes without activity
const WARN_AT_MS = 9.5 * 60 * 1000;     // warn 30 seconds before

let session = null;
const listeners = new Set();
let warnTimer = 0;
let expireTimer = 0;
let idleHandlers = { onWarn() {}, onExpire() {} };

function blank(packId) {
  return {
    packId: packId || null,
    startedAt: Date.now(),
    recent: [],    // [{ text, glosses, at }] pack phrases signed in this visit
    answers: {},   // questionId -> latest answer
    log: [],       // every answer in order: { questionId, question, kind, value, text, at }
    urgent: [],    // [{ reason, at }]
    meta: {},      // visit position and flags: step, current, skipped, interpreterAt, recap
  };
}

function emit() {
  for (const fn of listeners) fn(session);
}

function clearTimers() {
  clearTimeout(warnTimer);
  clearTimeout(expireTimer);
  warnTimer = expireTimer = 0;
}

/** The live session, or null when there is none. Do not keep a reference to it. */
export function current() {
  return session;
}

/**
 * Begin (or continue) a visit for a pack. A session that is already running
 * for the same pack, or one with no pack yet (e.g. HELP pressed on Home),
 * is continued; a session for a different pack is wiped first.
 */
export function begin(packId) {
  if (session && session.packId && session.packId !== packId) wipe();
  if (!session) session = blank(packId);
  session.packId = packId;
  touch();
  emit();
  return session;
}

function ensure() {
  if (!session) session = blank(null);
  return session;
}

export function addRecent({ text, glosses }) {
  ensure().recent.unshift({ text, glosses: [...glosses], at: Date.now() });
  touch();
  emit();
}

/** Record a patient/guest answer. Memory only. */
export function addAnswer(answer) {
  const s = ensure();
  const entry = { ...answer, at: Date.now() };
  s.log.push(entry);
  if (answer.questionId) s.answers[answer.questionId] = entry;
  touch();
  emit();
  return entry;
}

/** Change a stored answer (staff edit on the summary). */
export function editAnswer(questionId, text, question = null) {
  const s = ensure();
  const prev = s.answers[questionId];
  const entry = {
    ...(prev || { questionId, question }),
    kind: 'staff',
    value: text,
    text,
    edited: true,
    via: null,
    confidence: null,
    at: Date.now(),
  };
  s.answers[questionId] = entry;
  s.log.push(entry);
  touch();
  emit();
}

export function setMeta(key, value) {
  ensure().meta[key] = value;
  emit();
}

export function getMeta(key, fallback = null) {
  return session && key in session.meta ? session.meta[key] : fallback;
}

export function flagUrgent(reason) {
  const s = ensure();
  s.urgent.push({ reason, at: Date.now() });
  touch();
  emit();
}

/** Erase everything from this visit. */
export function wipe() {
  clearTimers();
  if (session) {
    // Drop the contents too, in case anything still holds the old object.
    session.recent.length = 0;
    session.urgent.length = 0;
    session.log.length = 0;
    for (const k of Object.keys(session.answers)) delete session.answers[k];
    for (const k of Object.keys(session.meta)) delete session.meta[k];
  }
  session = null;
  emit();
}

/** Call on any user activity. Restarts the inactivity countdown while a session exists. */
export function touch() {
  if (!session) return;
  clearTimers();
  warnTimer = setTimeout(() => idleHandlers.onWarn(IDLE_LIMIT_MS - WARN_AT_MS), WARN_AT_MS);
  expireTimer = setTimeout(() => {
    wipe();
    idleHandlers.onExpire();
  }, IDLE_LIMIT_MS);
}

export function setIdleHandlers(handlers) {
  idleHandlers = { ...idleHandlers, ...handlers };
}

/** Subscribe to changes. Returns an unsubscribe function. */
export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
