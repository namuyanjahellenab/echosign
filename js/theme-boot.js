// Runs before the page is drawn (plain script in <head>, not a module) so the saved theme,
// accent, contrast, text size and motion are in place from the first frame. js/appearance.js
// applies the same rules when a setting changes. Keep the two in step.
(function () {
  var root = document.documentElement;
  function get(key, allowed, fallback) {
    try {
      var v = localStorage.getItem('echosign.' + key);
      return allowed.indexOf(v) >= 0 ? v : fallback;
    } catch (e) {
      return fallback;
    }
  }
  var theme = get('theme', ['dark', 'light', 'auto'], 'light');
  if (theme === 'auto') theme = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  root.dataset.theme = theme;
  var accent = get('accent', ['brand', 'orange', 'teal', 'blue', 'green', 'purple', 'amber', 'slate', 'custom'], 'brand');
  var high = get('contrast', ['normal', 'high'], 'normal') === 'high';
  if (high) root.dataset.contrast = 'high';
  // Custom colour (js/accent-math.js, loaded just before this file). Not valid: EchoSign colours.
  if (accent === 'custom') {
    var custom = null;
    try { custom = localStorage.getItem('echosign.accentCustom'); } catch (e) { /* blocked */ }
    if (!(window.EchoAccent && window.EchoAccent.apply(root, custom, theme, high))) accent = 'brand';
  }
  root.dataset.accent = accent;
  root.dataset.text = get('textSize', ['small', 'normal', 'large', 'xlarge'], 'normal');
  var motion = get('motion', ['auto', 'reduce', 'full'], 'auto');
  if (motion !== 'auto') root.dataset.motion = motion;
  var lang = get('lang', ['en', 'lg'], 'en');
  root.lang = lang;
})();
