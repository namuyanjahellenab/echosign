// Screen text in more than one language.
//
// Any element with data-i18n="key" gets its text from the chosen language file;
// data-i18n-label="key" sets its aria-label. English (en.js) is the source and the fallback:
// a key missing from another language shows in English, never as a blank.
//
// To add Luganda: copy en.js to lg.js, translate every value (by a fluent speaker, reviewed),
// set `ready: true` for 'lg' below, and run `bash tools/list-assets.sh`. Sign content is not
// affected: signs are always Ugandan Sign Language clips.
import en from './en.js';

export const LANGS = [
  { id: 'en', name: 'English', ready: true },
  { id: 'lg', name: 'Luganda', ready: false },
];

let current = en;
let currentId = 'en';

export async function loadLang(id) {
  const lang = LANGS.find((l) => l.id === id && l.ready) ? id : 'en';
  current = lang === 'en' ? en : { ...en, ...(await import(`./${lang}.js`)).default };
  currentId = lang;
  document.documentElement.lang = lang;
  applyLang(document);
  return lang;
}

export function langId() { return currentId; }

/** Text for a key in the current language (English if missing). */
export function t(key) {
  return current[key] ?? en[key] ?? key;
}

export function applyLang(root = document) {
  for (const node of root.querySelectorAll('[data-i18n]')) {
    const text = t(node.dataset.i18n);
    if (node.textContent !== text) node.textContent = text;
  }
  for (const node of root.querySelectorAll('[data-i18n-label]')) {
    node.setAttribute('aria-label', t(node.dataset.i18nLabel));
  }
}
