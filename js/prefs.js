// Non-personal preferences only. These are the ONLY things EchoSign writes to
// localStorage. Never add anything about the person being served here.
//
// js/theme-boot.js reads the appearance keys before the page is drawn (so there is no flash
// of the wrong theme). Keep its key names in step with KEYS below.

const KEYS = {
  welcomeSeen: 'echosign.welcomeSeen',
  pack: 'echosign.pack',
  theme: 'echosign.theme',            // 'light' (default) | 'dark' | 'auto'
  accent: 'echosign.accent',          // see ACCENTS, or 'custom'
  accentCustom: 'echosign.accentCustom', // JSON { a, b, angle }: the Custom accent (js/accent-math.js)
  contrast: 'echosign.contrast',      // 'normal' | 'high'
  textSize: 'echosign.textSize',      // 'small' | 'normal' | 'large' | 'xlarge'
  motion: 'echosign.motion',          // 'auto' | 'reduce' | 'full'
  signSpeed: 'echosign.signSpeed',    // '0.5' … '1.5'
  lang: 'echosign.lang',              // UI language, see js/lang/index.js
  staffPin: 'echosign.staffPin',      // salted SHA-256 hash of the staff PIN, never the PIN
  studioConsent: 'echosign.studioConsent',     // '1' once staff have read the Sign studio consent note
  recorderConsent: 'echosign.recorderConsent', // '1' once staff have read the volunteer consent note
  testingMode: 'echosign.testingMode',         // '1': recognition/avatar testing mode (staff only)
  fastMode: 'echosign.fastMode',               // '1' | '0': lighter tracking and avatar for slow computers
};

// Swatch colours shown in Settings; the full palettes are in css/tokens.css.
export const ACCENTS = [
  { id: 'brand', dark: '#A8C4F5', light: '#042B6E' }, // logo navy (default)
  { id: 'orange', dark: '#F4771A', light: '#F4771A' }, // logo orange (fills; text uses a darker shade)
  { id: 'teal', dark: '#7CCBC5', light: '#00676A' },
  { id: 'blue', dark: '#8EC5FF', light: '#1B5FA6' },
  { id: 'green', dark: '#86D49A', light: '#256B37' },
  { id: 'purple', dark: '#C7B8FF', light: '#5D4AB8' },
  { id: 'amber', dark: '#F0C060', light: '#7A5100' },
  { id: 'slate', dark: '#B6C4D6', light: '#44566E' },
];

const ALLOWED = {
  theme: ['dark', 'light', 'auto'],
  accent: [...ACCENTS.map((a) => a.id), 'custom'],
  contrast: ['normal', 'high'],
  textSize: ['small', 'normal', 'large', 'xlarge'],
  motion: ['auto', 'reduce', 'full'],
  fastMode: ['1', '0'],
};

export const DEFAULTS = {
  theme: 'light',
  accent: 'brand',
  contrast: 'normal',
  textSize: 'normal',
  motion: 'auto',
  signSpeed: '1',
  lang: 'en',
  fastMode: '1',
};

export const SIGN_SPEED = { min: 0.5, max: 1.5, step: 0.1 };

export function getPref(name, fallback = DEFAULTS[name] ?? null) {
  const key = KEYS[name];
  if (!key) throw new Error(`Unknown preference: ${name}`);
  try {
    const value = localStorage.getItem(key);
    if (value === null) return fallback;
    if (ALLOWED[name] && !ALLOWED[name].includes(value)) return fallback; // ignore stale values
    return value;
  } catch {
    return fallback; // storage blocked (e.g. private mode): fall back silently
  }
}

export function setPref(name, value) {
  const key = KEYS[name];
  if (!key) throw new Error(`Unknown preference: ${name}`);
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, String(value));
  } catch {
    /* storage blocked: preference just isn't remembered */
  }
  window.dispatchEvent(new CustomEvent('echosign:pref', { detail: { name, value } }));
}

/** Fast mode (on by default): lite body tracking, a 640×360 camera picture, the face skipped
 * when tracking gets slow, and the avatar drawn at normal resolution. */
export const fastMode = () => getPref('fastMode') !== '0';

/** Sign playback speed as a number, clamped to the allowed range. */
export function signSpeed() {
  const n = Number(getPref('signSpeed'));
  if (!Number.isFinite(n)) return 1;
  return Math.min(SIGN_SPEED.max, Math.max(SIGN_SPEED.min, Math.round(n * 10) / 10));
}
