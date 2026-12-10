// Staff tools PIN. Only a salted SHA-256 hash is stored (localStorage, via prefs), never the
// PIN itself. A 4-digit PIN is a light barrier that keeps staff tools away from patients and
// guests; it is not strong security against someone who has the laptop.
import { getPref, setPref } from './prefs.js';

const enc = new TextEncoder();

function hex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hash(salt, pin) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(`echosign-pin:${salt}:${pin}`)));
}

export const pinUsable = () => !!globalThis.crypto?.subtle;
export const isValidPin = (pin) => /^\d{4}$/.test(pin);

function stored() {
  try {
    const v = JSON.parse(getPref('staffPin') || 'null');
    return v && typeof v.salt === 'string' && typeof v.hash === 'string' ? v : null;
  } catch {
    return null;
  }
}

export function hasPin() {
  return !!stored();
}

export async function setPin(pin) {
  if (!isValidPin(pin)) throw new Error('PIN must be 4 digits');
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  setPref('staffPin', JSON.stringify({ v: 1, salt, hash: await hash(salt, pin) }));
}

export async function verifyPin(pin) {
  const s = stored();
  if (!s || !isValidPin(pin)) return false;
  return (await hash(s.salt, pin)) === s.hash;
}

export function clearPin() {
  setPref('staffPin', null);
}
