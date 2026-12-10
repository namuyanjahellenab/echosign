// Non-personal preferences only. These are the ONLY things EchoSign writes to
// localStorage. Never add anything about the person being served here.

const KEYS = {
  welcomeSeen: 'echosign.welcomeSeen',
  pack: 'echosign.pack',
  textSize: 'echosign.textSize',
};

export function getPref(name, fallback = null) {
  const key = KEYS[name];
  if (!key) throw new Error(`Unknown preference: ${name}`);
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value;
  } catch {
    return fallback; // storage blocked (e.g. private mode): fall back silently
  }
}

export function setPref(name, value) {
  const key = KEYS[name];
  if (!key) throw new Error(`Unknown preference: ${name}`);
  try {
    localStorage.setItem(key, String(value));
  } catch {
    /* storage blocked: preference just isn't remembered */
  }
}
