// Staff tools (#staff): a hub for Record signs, Train model, Sign studio and Sign clips,
// behind the 4-digit staff PIN (salted SHA-256 in localStorage, js/staffpin.js).
//
// Unlocking lasts for this page only (memory) and ends after 10 minutes without use, or with
// "Lock". The staff routes below always go through this screen while locked.
import { $ } from '../ui.js';
import { hasPin, setPin, verifyPin, isValidPin, pinUsable } from '../staffpin.js';

export const STAFF_ROUTES = new Set(['record', 'train', 'clips', 'studio', 'avatar-test', 'mirror']);
const UNLOCK_MS = 10 * 60 * 1000;

let unlockedAt = 0;
let lastUse = 0;

export function isUnlocked() {
  if (!unlockedAt) return false;
  if (Date.now() - lastUse > UNLOCK_MS) { unlockedAt = 0; return false; }
  return true;
}
export function lock() { unlockedAt = 0; }
function markUse() { if (unlockedAt) lastUse = Date.now(); }
for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, markUse, { passive: true, capture: true });

export function initStaff() {
  const gate = $('#staff-gate');
  const hub = $('#staff-hub');
  const form = $('#staff-pin-form');
  const pin = $('#staff-pin');
  const pin2 = $('#staff-pin2');
  const err = $('#staff-pin-error');
  let next = null; // route to open after unlocking

  for (const i of [pin, pin2]) i.addEventListener('input', () => { i.value = i.value.replace(/\D/g, '').slice(0, 4); });

  function render() {
    const open = isUnlocked();
    gate.hidden = open;
    hub.hidden = !open;
    if (open) return;
    const creating = !hasPin();
    $('#staff-gate-title').textContent = creating ? 'Set a staff PIN' : 'Enter the staff PIN';
    $('#staff-gate-text').textContent = creating
      ? 'Staff tools are kept away from patients and guests with a 4-digit PIN. Choose one now; you can change it in Settings.'
      : 'Staff tools record volunteer signers and train the sign recogniser.';
    $('#staff-pin-label').textContent = creating ? 'New PIN (4 digits)' : 'PIN';
    $('#staff-pin2-wrap').hidden = !creating;
    $('#staff-unlock-label').textContent = creating ? 'Save PIN and open' : 'Open staff tools';
    pin.value = '';
    pin2.value = '';
    err.textContent = pinUsable() ? '' : 'The PIN needs a secure connection (https or localhost). Staff tools cannot open here.';
    $('#staff-unlock').disabled = !pinUsable();
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!pinUsable()) return;
    const creating = !hasPin();
    if (!isValidPin(pin.value)) { err.textContent = 'The PIN is 4 digits.'; pin.focus(); return; }
    if (creating) {
      if (pin.value !== pin2.value) { err.textContent = 'The two PINs are not the same.'; pin2.focus(); return; }
      await setPin(pin.value);
    } else if (!(await verifyPin(pin.value))) {
      err.textContent = 'That PIN is not right.';
      pin.value = '';
      pin.focus();
      return;
    }
    unlockedAt = lastUse = Date.now();
    if (next) {
      const to = next;
      next = null;
      // The address usually already shows the wanted screen (the PIN screen stood in for
      // it), so setting the same hash would not fire hashchange: route again by hand.
      if (location.hash === `#${to}`) window.dispatchEvent(new HashChangeEvent('hashchange'));
      else location.replace(`#${to}`);
    } else {
      render();
      $('#staff-title').focus();
    }
  });

  $('#staff-lock').addEventListener('click', () => {
    lock();
    render();
    pin.focus();
  });

  return {
    /** param: the staff route that was asked for while locked. */
    enter(param) {
      next = param && STAFF_ROUTES.has(param.split('/')[0]) ? param : null;
      render();
      if (!isUnlocked()) setTimeout(() => pin.focus(), 0);
    },
  };
}
