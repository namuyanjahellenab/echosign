// Settings screen: appearance, signing speed, language, staff PIN. Every change is saved at
// once (localStorage, non-personal) and applied live by js/appearance.js, js/signs.js and
// js/lang/index.js. No reload.
import { $, $$, el, icon } from '../ui.js';
import { getPref, setPref, ACCENTS, SIGN_SPEED, signSpeed } from '../prefs.js';
import { resolvedTheme } from '../appearance.js';
import '../accent-math.js'; // globalThis.EchoAccent
import { LANGS, loadLang, t } from '../lang/index.js';
import { hasPin, setPin, verifyPin, clearPin, isValidPin, pinUsable } from '../staffpin.js';

export function initSettings() {
  /* ---- radio groups: theme, text size, motion ---- */
  const groups = { 'set-theme': 'theme', 'set-text': 'textSize', 'set-motion': 'motion' };
  for (const [name, pref] of Object.entries(groups)) {
    for (const input of $$(`input[name="${name}"]`)) {
      input.addEventListener('change', () => { if (input.checked) setPref(pref, input.value); });
    }
  }

  /* ---- accent swatches, Custom colour, reset ---- */
  const accentBox = $('#set-accents');
  const panel = $('#set-accent-panel');
  const accentStatus = $('#set-accent-status');
  const A = globalThis.EchoAccent;
  const savedCustom = () => A.parse(getPref('accentCustom'));
  const highContrast = () => getPref('contrast') === 'high';

  function swatch(id, input, paint) {
    const dot = el('span', { className: 'swatch-dot' }, [icon('check', 'icon icon-sm swatch-check')]);
    paint(dot);
    return el('label', { className: `swatch swatch-${id}` }, [
      input, dot, el('span', { className: 'swatch-name', textContent: t(`settings.accent.${id}`) }),
    ]);
  }

  function renderAccents() {
    const theme = resolvedTheme();
    const current = getPref('accent');
    const fixed = ACCENTS.map((a) => {
      const input = el('input', { type: 'radio', name: 'set-accent', value: a.id, checked: a.id === current });
      input.addEventListener('change', () => { if (input.checked) { closePanel(); setPref('accent', a.id); } });
      return swatch(a.id, input, (dot) => { dot.style.background = theme === 'light' ? a.light : a.dark; });
    });
    // Custom: shows the saved colour or gradient; choosing it (or tapping it again) opens the picker.
    const saved = savedCustom();
    const customInput = el('input', { type: 'radio', name: 'set-accent', value: 'custom', checked: current === 'custom', 'aria-controls': 'set-accent-panel' });
    customInput.addEventListener('click', () => openPanel());
    const custom = swatch('custom', customInput, (dot) => {
      if (saved) dot.style.background = saved.b ? `linear-gradient(${saved.angle}deg, ${saved.a}, ${saved.b})` : saved.a;
    });
    accentBox.replaceChildren(...fixed, custom);
  }

  function closePanel() { panel.hidden = true; panel.replaceChildren(); }

  function openPanel() {
    if (!panel.hidden) return;
    const start = savedCustom() || { a: '#F4771A', b: '#042B6E', angle: 135 };
    const state = { a: start.a, b: start.b || '#042B6E', angle: start.angle, gradient: !!start.b };

    const modeName = 'set-accent-mode';
    const mode = (value, label) => {
      const input = el('input', { type: 'radio', name: modeName, value, checked: (value === 'gradient') === state.gradient });
      input.addEventListener('change', () => { if (input.checked) { state.gradient = value === 'gradient'; update(); } });
      return el('label', { className: 'seg' }, [input, el('span', { textContent: label })]);
    };
    const colourField = (key, label) => {
      const picker = el('input', { type: 'color', className: 'color-input', id: `set-accent-${key}`, value: state[key].toLowerCase() });
      const hexIn = el('input', { type: 'text', className: 'text-input hex-input', id: `set-accent-${key}-hex`, value: state[key], maxLength: 7, spellcheck: false, autocomplete: 'off', 'aria-label': `${label}, hex code` });
      picker.addEventListener('input', () => { state[key] = picker.value.toUpperCase(); hexIn.value = state[key]; update(); });
      hexIn.addEventListener('input', () => {
        const v = hexIn.value.trim().replace(/^([0-9a-f]{6})$/i, '#$1');
        if (/^#[0-9a-f]{6}$/i.test(v)) { state[key] = v.toUpperCase(); picker.value = v.toLowerCase(); update(); }
      });
      return el('div', { className: 'accent-pick' }, [
        el('label', { className: 'set-label', htmlFor: `set-accent-${key}`, textContent: label }),
        el('div', { className: 'accent-pick-row' }, [picker, hexIn]),
      ]);
    };
    const second = colourField('b', 'Second colour');
    const angle = el('input', { type: 'range', className: 'range', id: 'set-accent-angle', min: '0', max: '360', step: '5', value: String(state.angle) });
    const angleOut = el('span', { className: 'set-value' });
    angle.addEventListener('input', () => { state.angle = Number(angle.value); update(); });
    const angleField = el('div', { className: 'accent-pick' }, [
      el('div', { className: 'set-row-head' }, [el('label', { className: 'set-label', htmlFor: 'set-accent-angle', textContent: 'Gradient angle' }), angleOut]),
      angle,
    ]);

    const preview = el('div', { className: 'accent-preview', role: 'img', 'aria-label': 'Preview of the chosen colour' }, [
      el('div', { className: 'accent-preview-bar' }, [el('span', { textContent: 'EchoSign' }), el('span', { textContent: 'Settings' })]),
      el('div', { className: 'accent-preview-body' }, [
        el('span', { className: 'accent-preview-label', textContent: 'Welcome' }),
        el('span', { className: 'btn btn-primary', textContent: 'Start clinic visit' }),
        el('span', { className: 'accent-preview-chip', textContent: 'Selected' }),
        el('a', { href: '#settings', tabIndex: -1, textContent: 'A link', onclick: (e) => e.preventDefault() }),
      ]),
    ]);
    const check = el('p', { className: 'accent-check', id: 'set-accent-check', role: 'status', 'aria-live': 'polite' });
    const save = el('button', { type: 'button', className: 'btn btn-primary', id: 'set-accent-save' }, [icon('check'), el('span', { textContent: 'Use this colour' })]);
    const cancel = el('button', { type: 'button', className: 'btn btn-ghost', textContent: 'Cancel' });

    let result = null;
    function update() {
      second.hidden = !state.gradient;
      angleField.hidden = !state.gradient;
      angleOut.textContent = `${state.angle}°`;
      angle.setAttribute('aria-valuetext', `${state.angle} degrees`);
      const value = { a: state.a, b: state.gradient ? state.b : null, angle: state.angle };
      result = A.compute(value, resolvedTheme(), highContrast());
      // Live preview: the computed colours on the preview only, not the whole app yet.
      for (const [k, v] of Object.entries(result.vars)) preview.style.setProperty(k, v);
      const name = (c) => (c === '#FFFFFF' ? 'white' : 'black');
      check.classList.toggle('is-warn', result.red || !result.fillOk);
      save.disabled = result.red;
      if (result.red) {
        check.textContent = 'Red is kept for HELP and urgent alerts, so it cannot be an accent colour. Pick another colour.';
      } else if (!result.fillOk) {
        check.textContent = `Warning: text on buttons and the header is hard to read on part of this ${state.gradient ? 'gradient' : 'colour'} (lowest ${result.fillRatio}:1 with ${name(result.fillText)} text; 4.5:1 is needed). Pick colours closer in brightness.`;
      } else {
        check.textContent = `Easy to read: ${name(result.fillText)} text on buttons and the header (${result.fillRatio}:1). `
          + (result.textAdjusted
            ? `Links and labels use a ${resolvedTheme() === 'dark' ? 'lighter' : 'darker'} shade, ${result.textColor}, so they stay readable (${result.textRatio}:1).`
            : `Links and labels use the colour itself (${result.textRatio}:1).`);
      }
    }

    save.addEventListener('click', () => {
      if (!result || result.red) return;
      setPref('accentCustom', JSON.stringify(result.value));
      setPref('accent', 'custom');
      closePanel();
      renderAccents();
      accentStatus.textContent = 'Custom colour saved on this device.';
    });
    cancel.addEventListener('click', () => { closePanel(); renderAccents(); });

    panel.replaceChildren(
      el('fieldset', { className: 'set-field' }, [
        el('legend', { className: 'set-label', textContent: 'Custom colour' }),
        el('div', { className: 'segmented seg-radio' }, [mode('single', 'One colour'), mode('gradient', 'Two-colour gradient')]),
      ]),
      el('div', { className: 'accent-pickers' }, [colourField('a', state.gradient ? 'First colour' : 'Colour'), second]),
      angleField,
      el('p', { className: 'set-hint', textContent: 'Used for buttons and the header. Preview:' }),
      preview,
      check,
      el('div', { className: 'btn-row' }, [save, cancel]),
    );
    panel.hidden = false;
    update();
  }

  $('#set-accent-reset').addEventListener('click', () => {
    closePanel();
    setPref('accentCustom', null);
    setPref('accent', 'brand');
    renderAccents();
    accentStatus.textContent = 'EchoSign colours restored.';
  });

  /* ---- fast mode (camera tracking and avatar) ---- */
  const fast = $('#set-fast');
  fast.addEventListener('change', () => setPref('fastMode', fast.checked ? '1' : '0'));

  /* ---- high contrast ---- */
  const contrast = $('#set-contrast');
  contrast.addEventListener('change', () => setPref('contrast', contrast.checked ? 'high' : 'normal'));

  /* ---- sign speed ---- */
  const speed = $('#set-speed');
  const speedValue = $('#set-speed-value');
  speed.min = String(SIGN_SPEED.min);
  speed.max = String(SIGN_SPEED.max);
  speed.step = String(SIGN_SPEED.step);
  const showSpeed = (v) => {
    const text = `${Number(v).toFixed(1)}×`;
    speedValue.textContent = text;
    speed.setAttribute('aria-valuetext', text);
  };
  speed.addEventListener('input', () => { showSpeed(speed.value); setPref('signSpeed', Number(speed.value).toFixed(1)); });
  $('#set-speed-reset').addEventListener('click', () => {
    speed.value = '1';
    showSpeed(1);
    setPref('signSpeed', '1.0');
  });

  /* ---- language ---- */
  const lang = $('#set-lang');
  function renderLangs() {
    lang.replaceChildren(...LANGS.map((l) => el('option', {
      value: l.id,
      disabled: !l.ready,
      textContent: l.ready ? l.name : `${l.name} (${t('settings.language.notReady')})`,
      selected: l.id === getPref('lang'),
    })));
  }
  lang.addEventListener('change', async () => {
    setPref('lang', lang.value);
    await loadLang(lang.value);
    renderAll();
  });

  /* ---- staff PIN ---- */
  const pinDialog = $('#pin-dialog');
  const pinForm = $('#pin-form');
  const pinErr = $('#pin-error');
  let pinMode = 'set'; // set | change | remove

  function renderPin() {
    const set = hasPin();
    $('#set-pin-status').textContent = set ? t('settings.pin.isSet') : t('settings.pin.notSet');
    $('#set-pin-status').classList.toggle('is-ok', set);
    const setBtn = $('#set-pin-set');
    setBtn.replaceChildren(icon('key'), el('span', { textContent: set ? t('settings.pin.change') : t('settings.pin.set') }));
    $('#set-pin-remove').hidden = !set;
  }

  function openPin(mode) {
    pinMode = mode;
    $('#pin-title').textContent = t(mode === 'set' ? 'settings.pin.titleSet' : mode === 'change' ? 'settings.pin.titleChange' : 'settings.pin.titleRemove');
    $('#pin-current-wrap').hidden = mode === 'set';
    $('#pin-new-wrap').hidden = mode === 'remove';
    $('#pin-repeat-wrap').hidden = mode === 'remove';
    $('#pin-save').textContent = mode === 'remove' ? t('settings.pin.remove') : t('common.save');
    $('#pin-save').className = `btn ${mode === 'remove' ? 'btn-danger' : 'btn-primary'}`;
    for (const i of $$('.pin-input', pinForm)) i.value = '';
    pinErr.textContent = '';
    pinDialog.showModal();
    (mode === 'set' ? $('#pin-new') : $('#pin-current')).focus();
  }

  $('#set-pin-set').addEventListener('click', () => openPin(hasPin() ? 'change' : 'set'));
  $('#set-pin-remove').addEventListener('click', () => openPin('remove'));
  $('#pin-cancel').addEventListener('click', () => pinDialog.close());
  // Digits only, as they are typed.
  for (const i of $$('.pin-input', pinForm)) {
    i.addEventListener('input', () => { i.value = i.value.replace(/\D/g, '').slice(0, 4); });
  }
  pinForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!pinUsable()) { pinErr.textContent = t('settings.pin.errUnavailable'); return; }
    const cur = $('#pin-current').value;
    const next = $('#pin-new').value;
    const again = $('#pin-repeat').value;
    if (pinMode !== 'set' && !(await verifyPin(cur))) {
      pinErr.textContent = isValidPin(cur) ? t('settings.pin.errWrong') : t('settings.pin.errDigits');
      $('#pin-current').focus();
      return;
    }
    if (pinMode === 'remove') {
      clearPin();
    } else {
      if (!isValidPin(next)) { pinErr.textContent = t('settings.pin.errDigits'); $('#pin-new').focus(); return; }
      if (next !== again) { pinErr.textContent = t('settings.pin.errMatch'); $('#pin-repeat').focus(); return; }
      await setPin(next);
    }
    pinDialog.close();
    renderPin();
    $('#set-pin-status').textContent = pinMode === 'remove' ? t('settings.pin.removed') : t('settings.pin.saved');
    $('#set-pin-set').focus();
  });

  /* ---- show current values ---- */
  function renderAll() {
    const values = { 'set-theme': getPref('theme'), 'set-text': getPref('textSize'), 'set-motion': getPref('motion') };
    for (const [name, value] of Object.entries(values)) {
      for (const input of $$(`input[name="${name}"]`)) input.checked = input.value === value;
    }
    contrast.checked = getPref('contrast') === 'high';
    fast.checked = getPref('fastMode') !== '0';
    speed.value = String(signSpeed());
    showSpeed(signSpeed());
    renderAccents();
    renderLangs();
    renderPin();
  }

  // The swatches show the light or dark version of each colour, so redraw on theme change.
  window.addEventListener('echosign:pref', (e) => { if (e.detail.name === 'theme' || e.detail.name === 'contrast') { renderAccents(); if (!panel.hidden) { closePanel(); openPanel(); } } });
  window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', renderAccents);

  renderAll();
  return { enter: renderAll };
}
