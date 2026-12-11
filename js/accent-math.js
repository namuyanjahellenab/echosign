// Custom accent colour: the maths that keeps it readable.
// Loaded as a plain script before js/theme-boot.js (so a saved custom colour is in place from
// the first frame) and imported by js/appearance.js and js/screens/settings.js. It only sets
// globalThis.EchoAccent, so it works both ways.
//
// A custom choice is one colour or a two-colour gradient with an angle:
//   { a: '#RRGGBB', b: '#RRGGBB' | null, angle: 0…360 }
// stored as JSON in the 'accentCustom' preference (non-personal).
//
// What it sets (see css/tokens.css):
//   --primary-bg, --header-bg       the colour or gradient (buttons, the header)
//   --primary-fill                  the first colour (borders, switches)
//   --on-primary-fill, --on-header  white or black, whichever reads better on every part
//   --primary                       text, links and icons on the page: the colour itself, or a
//                                   darker (light theme) / lighter (dark theme) shade of it
//                                   when needed for 4.5:1 against every surface
//   --on-primary, --primary-container, --on-primary-container
// Red stays reserved for HELP and urgent alerts: reddish colours are refused.
(function (g) {
  // Page surfaces per theme, in step with css/tokens.css.
  var SURFACES = {
    light: ['#F5F7FB', '#FFFFFF', '#E6ECF5'],
    dark: ['#0B1628', '#13213A', '#1C2D4A'],
    'light-hc': ['#FFFFFF', '#EEF1F1'],
    'dark-hc': ['#000000', '#0E1213', '#1B2223'],
  };
  var MIN = 4.5;
  var PROPS = ['--primary', '--on-primary', '--primary-fill', '--on-primary-fill', '--primary-bg',
    '--primary-container', '--on-primary-container', '--header-bg', '--on-header'];
  var HEX = /^#[0-9a-f]{6}$/i;

  function rgb(hex) { return [1, 3, 5].map(function (i) { return parseInt(hex.slice(i, i + 2), 16); }); }
  function hex(c) { return '#' + c.map(function (v) { return Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0'); }).join('').toUpperCase(); }
  function lum(h) {
    var c = rgb(h).map(function (v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function contrast(x, y) { var a = lum(x), b = lum(y); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); }
  function minContrast(x, list) { return Math.min.apply(null, list.map(function (y) { return contrast(x, y); })); }
  function mix(x, y, t) { var a = rgb(x), b = rgb(y); return hex(a.map(function (v, i) { return v + (b[i] - v) * t; })); }

  function hsl(h) {
    var c = rgb(h).map(function (v) { return v / 255; });
    var max = Math.max.apply(null, c), min = Math.min.apply(null, c), l = (max + min) / 2, d = max - min, hue = 0, s = 0;
    if (d) {
      s = d / (1 - Math.abs(2 * l - 1));
      if (max === c[0]) hue = ((c[1] - c[2]) / d) % 6;
      else if (max === c[1]) hue = (c[2] - c[0]) / d + 2;
      else hue = (c[0] - c[1]) / d + 4;
      hue = (hue * 60 + 360) % 360;
    }
    return [hue, s, l];
  }
  function fromHsl(h, s, l) {
    var c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2, r;
    if (h < 60) r = [c, x, 0]; else if (h < 120) r = [x, c, 0]; else if (h < 180) r = [0, c, x];
    else if (h < 240) r = [0, x, c]; else if (h < 300) r = [x, 0, c]; else r = [c, 0, x];
    return hex(r.map(function (v) { return (v + m) * 255; }));
  }

  /** True for colours that read as red: those are kept for HELP and urgent alerts. */
  function isReddish(h) {
    var x = hsl(h);
    return (x[0] < 18 || x[0] > 340) && x[1] >= 0.35 && x[2] >= 0.15 && x[2] <= 0.85;
  }

  /** White or black, whichever reads better on every one of `backgrounds`. */
  function textOn(backgrounds) {
    var w = minContrast('#FFFFFF', backgrounds), k = minContrast('#000000', backgrounds);
    return w >= k ? { color: '#FFFFFF', ratio: w } : { color: '#000000', ratio: k };
  }

  /** The colour, or the nearest shade of it (same hue) that reaches 4.5:1 on all `surfaces`. */
  function readableShade(h, surfaces) {
    if (minContrast(h, surfaces) >= MIN) return { color: h, adjusted: false };
    var darken = lum(surfaces[0]) > 0.4, x = hsl(h);
    for (var l = x[2]; l >= 0 && l <= 1; l += darken ? -0.01 : 0.01) {
      var c = fromHsl(x[0], x[1], Math.min(1, Math.max(0, l)));
      if (minContrast(c, surfaces) >= MIN) return { color: c, adjusted: true };
    }
    return { color: darken ? '#000000' : '#FFFFFF', adjusted: true };
  }

  /** Parse a stored value; null when it is not a valid custom choice. */
  function parse(value) {
    var v = value;
    if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { return null; } }
    if (!v || !HEX.test(v.a || '')) return null;
    var b = v.b && HEX.test(v.b) ? v.b.toUpperCase() : null;
    var angle = Math.round(Number(v.angle));
    if (!isFinite(angle)) angle = 135;
    return { a: v.a.toUpperCase(), b: b, angle: ((angle % 360) + 360) % 360 };
  }

  /** Everything needed to show and apply a custom choice in one theme. */
  function compute(value, theme, highContrast) {
    var v = parse(value);
    if (!v) return null;
    var key = (theme === 'dark' ? 'dark' : 'light') + (highContrast ? '-hc' : '');
    var surfaces = SURFACES[key];
    var stops = v.b ? [v.a, v.b, mix(v.a, v.b, 0.5)] : [v.a];
    var bg = v.b ? 'linear-gradient(' + v.angle + 'deg, ' + v.a + ', ' + v.b + ')' : v.a;
    var on = textOn(stops);
    var text = readableShade(v.a, surfaces);
    var container = mix(surfaces[0], v.a, theme === 'dark' ? 0.32 : 0.16);
    var onContainer = readableShade(text.color, [container]).color;
    var vars = {
      '--primary': text.color,
      '--on-primary': textOn([text.color]).color,
      '--primary-fill': v.a,
      '--on-primary-fill': on.color,
      '--primary-bg': bg,
      '--primary-container': container,
      '--on-primary-container': onContainer,
      '--header-bg': bg,
      '--on-header': on.color,
    };
    return {
      value: v,
      vars: vars,
      red: isReddish(v.a) || (!!v.b && isReddish(v.b)),
      fillText: on.color,
      fillRatio: Math.round(on.ratio * 10) / 10,
      fillOk: on.ratio >= MIN,
      textColor: text.color,
      textAdjusted: text.adjusted,
      textRatio: Math.round(minContrast(text.color, surfaces) * 10) / 10,
    };
  }

  function apply(el, value, theme, highContrast) {
    var r = compute(value, theme, highContrast);
    if (!r || r.red) { clear(el); return false; }
    for (var k in r.vars) el.style.setProperty(k, r.vars[k]);
    return true;
  }
  function clear(el) { PROPS.forEach(function (k) { el.style.removeProperty(k); }); }

  g.EchoAccent = {
    parse: parse, compute: compute, apply: apply, clear: clear,
    contrast: contrast, isReddish: isReddish, SURFACES: SURFACES, MIN: MIN,
  };
})(globalThis);
