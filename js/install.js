// "Install app": the Home hint and the Settings row.
//   - Android, Chrome, Edge: the browser offers an install prompt; an "Install app" button opens it.
//   - iPhone and iPad: Safari has no prompt, so both places say "tap Share, then Add to Home Screen".
//   - Already installed (opened from the home screen): the hint stays hidden.
// "Not now" hides the Home hint for this page load only; nothing is saved.
import { $ } from './ui.js';

let prompt = null;
let dismissed = false;

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); // iPadOS shows as a Mac
const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

const IOS_TEXT = 'On iPhone or iPad: tap Share, then Add to Home Screen.';

function render() {
  const installed = isInstalled();
  const ios = !installed && !prompt && isIos(); // a real prompt, if a browser gives one, wins
  const canPrompt = !installed && !!prompt;

  // Home hint
  $('#install-hint').hidden = dismissed || !(canPrompt || ios);
  $('#install-btn').hidden = !canPrompt;
  $('#install-text').textContent = ios
    ? IOS_TEXT
    : 'Open it from your home screen or desktop, and use it without internet.';

  // Settings row
  $('#set-install-btn').hidden = !canPrompt;
  $('#set-install-text').textContent = installed
    ? 'EchoSign is installed on this device.'
    : ios ? IOS_TEXT
      : canPrompt ? 'Put EchoSign on your home screen or desktop. It opens like an app and works without internet.'
        : 'Your browser has not offered to install yet. Look for Install app or Add to Home Screen in its menu.';
}

async function install() {
  if (!prompt) return;
  const p = prompt;
  prompt = null;
  render();
  await p.prompt();
}

export function initInstall() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    prompt = e;
    render();
  });
  window.addEventListener('appinstalled', () => { prompt = null; render(); });
  window.matchMedia('(display-mode: standalone)').addEventListener?.('change', render);
  $('#install-btn').addEventListener('click', install);
  $('#set-install-btn').addEventListener('click', install);
  $('#install-dismiss').addEventListener('click', () => { dismissed = true; render(); });
  render();
}
