// Applies the appearance settings to <html> (see the attribute list in css/tokens.css).
// Called on start and whenever a setting changes: everything restyles at once, no reload.
import { getPref } from './prefs.js';
import './accent-math.js'; // sets globalThis.EchoAccent (also loaded early by index.html)

const prefersLight = window.matchMedia('(prefers-color-scheme: light)');
const prefersLessMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const root = document.documentElement;

export function resolvedTheme() {
  const t = getPref('theme');
  return t === 'auto' ? (prefersLight.matches ? 'light' : 'dark') : t;
}

export function applyAppearance() {
  const theme = resolvedTheme();
  root.dataset.theme = theme;
  // Custom accent: computed colours as inline styles; anything else uses css/tokens.css.
  let accent = getPref('accent');
  if (accent === 'custom' && !globalThis.EchoAccent.apply(root, getPref('accentCustom'), theme, getPref('contrast') === 'high')) accent = 'brand';
  if (accent !== 'custom') globalThis.EchoAccent.clear(root);
  root.dataset.accent = accent;
  if (getPref('contrast') === 'high') root.dataset.contrast = 'high';
  else delete root.dataset.contrast;
  root.dataset.text = getPref('textSize');
  const motion = getPref('motion');
  if (motion === 'auto') delete root.dataset.motion;
  else root.dataset.motion = motion;

  // Browser chrome (address bar on phones) follows the page surface.
  const css = getComputedStyle(root);
  const header = css.getPropertyValue('--header-bg').trim();
  const surface = /^#[0-9a-f]{6}$/i.test(header) ? header : css.getPropertyValue('--surface').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', surface || '#F5F7FB');
}

/** True when animations should be cut: the setting says so, or it matches the device and the device asks. */
export const reducedMotion = {
  get matches() {
    const m = getPref('motion');
    return m === 'reduce' || (m === 'auto' && prefersLessMotion.matches);
  },
};

// "Match device" follows system changes live.
prefersLight.addEventListener('change', () => { if (getPref('theme') === 'auto') applyAppearance(); });
window.addEventListener('echosign:pref', (e) => {
  if (['theme', 'accent', 'accentCustom', 'contrast', 'textSize', 'motion'].includes(e.detail.name)) applyAppearance();
});
