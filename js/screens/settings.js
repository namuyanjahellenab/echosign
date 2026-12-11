// Settings screen: appearance, signing speed, language, staff PIN. Every change is saved at
// once (localStorage, non-personal) and applied live by js/appearance.js, js/signs.js and
// js/lang/index.js. No reload.
import { $, $$, el, icon } from '../ui.js';
import { getPref, setPref, ACCENTS, SIGN_SPEED, signSpeed } from '../prefs.js';
import { resolvedTheme } from '../appearance.js';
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

  /* ---- accent swatches ---- */
  const accentBox = $('#set-accents');
  function renderAccents() {
    const theme = resolvedTheme();
    const current = getPref('accent');
    accentBox.replaceChildren(...ACCENTS.map((a) => {
      const input = el('input', { type: 'radio', name: 'set-accent', value: a.id, checked: a.id === current });
      input.addEventListener('change', () => { if (input.checked) setPref('accent', a.id); });
      const dot = el('span', { className: 'swatch-dot' }, [icon('check', 'icon icon-sm swatch-check')]);
      dot.style.background = theme === 'light' ? a.light : a.dark;
      return el('label', { className: 'swatch' }, [
        input,
        dot,
        el('span', { className: 'swatch-name', textContent: t(`settings.accent.${a.id}`) }),
      ]);
    }));
  }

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
  window.addEventListener('echosign:pref', (e) => { if (e.detail.name === 'theme') renderAccents(); });
  window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', renderAccents);

  renderAll();
  return { enter: renderAll };
}
