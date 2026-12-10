// IndexedDB on the staff laptop: sign samples (landmark numbers only, never video), model
// metadata, and the avatar Sign studio's takes, motions and handshapes.
//
// Samples come from consenting volunteer signers, identified only by a code (S01, S02…).
// They are not patient data: patient recognition data is never stored anywhere.

import { RAW_SPEC, RAW_STRIDE, FEATURE_SPEC } from '../vision/features.js';
import { APP_VERSION } from '../version.js';

const DB_NAME = 'echosign';
const DB_VERSION = 1;
const STORES = {
  samples: { keyPath: 'id', indexes: ['gloss'] },
  modelMeta: { keyPath: 'key' },
  takes: { keyPath: 'id', indexes: ['gloss'] },       // avatar studio: raw capture + solved motion
  motions: { keyPath: 'gloss' },                       // avatar studio: chosen motion per gloss
  handshapes: { keyPath: 'name' },                     // avatar studio: handshape library
};

let dbPromise = null;

export function openDB() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) { reject(new Error('This browser cannot store data (IndexedDB is missing).')); return; }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const [name, def] of Object.entries(STORES)) {
          if (db.objectStoreNames.contains(name)) continue;
          const os = db.createObjectStore(name, { keyPath: def.keyPath });
          for (const ix of def.indexes || []) os.createIndex(ix, ix);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('Close other EchoSign tabs and try again.'));
    }).catch((e) => { dbPromise = null; throw e; });
  }
  return dbPromise;
}

function done(req) {
  return new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
}
function txDone(tx) {
  return new Promise((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
}

/** Generic helpers used by the stores in this file and by the avatar studio. */
export async function getAll(store, index = null, key = undefined) {
  const db = await openDB();
  const os = db.transaction(store).objectStore(store);
  return done(index ? os.index(index).getAll(key) : os.getAll());
}
export async function get(store, key) {
  const db = await openDB();
  return done(db.transaction(store).objectStore(store).get(key));
}
export async function put(store, value) {
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(value);
  await txDone(tx);
  return value;
}
export async function del(store, key) {
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).delete(key);
  await txDone(tx);
}
export async function putMany(store, values) {
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  const os = tx.objectStore(store);
  for (const v of values) os.put(v);
  await txDone(tx);
}

export const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);

/* ---------------------------------------------------------------- Samples */

export const SIGNER_CODE = /^S\d{2,3}$/;

/** Save a sample. frames: Float32Array of raw frames (see features.js). */
export async function addSample({ gloss, signer, frames, aspect }) {
  if (!SIGNER_CODE.test(signer)) throw new Error('Signer code must look like S01');
  const sample = {
    id: newId(), gloss, signer, aspect,
    createdAt: new Date().toISOString(),
    appVersion: APP_VERSION,
    rawVersion: RAW_SPEC.version,
    frames,
  };
  await put('samples', sample);
  return sample;
}

export const listSamples = (gloss = null) => (gloss ? getAll('samples', 'gloss', gloss) : getAll('samples'));
export const deleteSample = (id) => del('samples', id);

/** { gloss: { samples, signers: Set } } */
export async function sampleCounts() {
  const out = {};
  for (const s of await listSamples()) {
    if (!out[s.gloss]) out[s.gloss] = { samples: 0, signers: new Set() };
    out[s.gloss].samples++;
    out[s.gloss].signers.add(s.signer);
  }
  return out;
}

/* ---------------------------------------------------------------- Export / import */

export const SAMPLES_FORMAT = 'echosign-samples';
export const SAMPLES_VERSION = 1;

function toBase64(f32) {
  const bytes = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromBase64(b64) {
  const s = atob(b64);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return new Float32Array(bytes.buffer);
}

/** All samples (or one sign's) as a JSON string for a .echosign-samples.json file. */
export async function exportSamples(gloss = null) {
  const samples = await listSamples(gloss);
  return JSON.stringify({
    format: SAMPLES_FORMAT,
    version: SAMPLES_VERSION,
    rawSpec: RAW_SPEC,
    featureSpec: FEATURE_SPEC,
    exportedAt: new Date().toISOString(),
    appVersion: APP_VERSION,
    count: samples.length,
    samples: samples.map((s) => ({ ...s, frames: toBase64(s.frames) })),
  });
}

/** Check a parsed samples file. Returns the list of samples or throws a readable error. */
export function validateSamplesFile(data) {
  if (!data || data.format !== SAMPLES_FORMAT) throw new Error('This is not an EchoSign samples file.');
  if (data.version !== SAMPLES_VERSION) throw new Error(`Samples file version ${data.version} is not supported (expected ${SAMPLES_VERSION}).`);
  if (data.rawSpec?.version !== RAW_SPEC.version) throw new Error('The samples were recorded in a different format and cannot be used.');
  if (!Array.isArray(data.samples)) throw new Error('The file has no samples list.');
  return data.samples.map((s, i) => {
    if (typeof s.id !== 'string' || typeof s.gloss !== 'string' || !SIGNER_CODE.test(s.signer || '')) {
      throw new Error(`Sample ${i + 1} is missing its id, sign or signer code.`);
    }
    let frames;
    try { frames = fromBase64(s.frames); } catch { throw new Error(`Sample ${i + 1} has broken landmark data.`); }
    if (!frames.length || frames.length % RAW_STRIDE !== 0 || !frames.every(Number.isFinite)) {
      throw new Error(`Sample ${i + 1} has broken landmark data.`);
    }
    return { ...s, frames, aspect: Number(s.aspect) || 4 / 3 };
  });
}

/** Merge samples from a file text. Returns { added, skipped }. Existing ids are skipped. */
export async function importSamples(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('The file could not be read (not JSON).'); }
  const incoming = validateSamplesFile(data);
  const have = new Set((await listSamples()).map((s) => s.id));
  const fresh = incoming.filter((s) => !have.has(s.id));
  await putMany('samples', fresh);
  return { added: fresh.length, skipped: incoming.length - fresh.length };
}

/** Start a browser download of text. */
export function download(text, filename, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const dateStamp = () => new Date().toISOString().slice(0, 10).replace(/-/g, '');
