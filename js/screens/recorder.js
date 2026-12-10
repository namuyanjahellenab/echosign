// Record signs (#record, staff only): collects training samples from consenting volunteer
// signers for the sign recogniser.
//
//   pick a sign and a signer code → Record → 3-2-1 → the segmenter finds the sign →
//   stick-figure replay → Keep or Discard.  "Record 10 in a row" repeats this.
//
// Only landmark numbers are kept (IndexedDB on this laptop, js/ml/store.js). No video or
// picture is ever stored. Signers are codes (S01…), never names.
import { $, el, icon, timeFmt } from '../ui.js';
import { CameraView } from '../vision/camera-view.js';
import { Segmenter } from '../vision/segmenter.js';
import { packFrames, rawFrameCount, unpackFrame } from '../vision/features.js';
import { StickFigure } from '../vision/stickfigure.js';
import { ClipPlayer as SignPlayer } from '../signs.js';
import { answerVocabulary, NOTHING } from '../ml/vocab.js';
import * as store from '../ml/store.js';
import { getPref, setPref } from '../prefs.js';

export const REC = {
  countdown: 3,         // 3-2-1
  waitForSign: 6000,    // ms after the countdown before "No sign seen"
  nothingMs: 2000,      // NOTHING samples: a timed capture of this length
  batch: 10,            // "Record 10 in a row"
  minHands: 0.5,        // warn if hands were seen in fewer frames than this
};

const dateFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });

export function initRecorder() {
  const vocab = answerVocabulary();
  const select = $('#rec-sign');
  const signer = $('#rec-signer');
  const status = $('#rec-status');
  const countEl = $('#rec-count');
  const review = $('#rec-review');
  const list = $('#rec-samples');

  let state = 'idle';     // idle | countdown | capturing | review | replay
  let gloss = vocab[0].gloss;
  let batch = null;       // { kept, target } while recording in a row
  let pending = null;     // { raw, aspect, duration } waiting for Keep / Discard
  let timers = [];
  let counts = {};
  let deleteArmed = null;

  const later = (fn, ms) => { const id = setTimeout(fn, ms); timers.push(id); return id; };
  const clearTimers = () => { timers.forEach(clearTimeout); timers = []; };
  const say = (text) => { status.textContent = text; };

  /* ---- camera, segmenter, replay, reference ---- */
  const seg = new Segmenter({
    onStart: () => { if (state === 'capturing') { clearTimers(); camera.setStatus('watching'); say('Got the start of a sign…'); renderButtons(); } },
    onEnd: (r) => { if (state === 'capturing') showReview(r); },
    onCancel: () => { if (state === 'capturing') retry('That was too short to be a sign.'); },
  });

  const camera = new CameraView($('#rec-view'), {
    label: 'Camera for recording signs',
    fallbacks: [{ label: 'Back to staff tools', icon: 'arrow-left', onClick: () => { location.hash = '#staff'; } }],
    onState: () => renderButtons(),
    onFrame: (f) => { if (state === 'capturing') seg.push(f); },
  });

  const figure = new StickFigure($('#rec-replay'));
  const ref = new SignPlayer($('#rec-ref'), {
    idleText: 'Press "Show the sign" to see the reference clip.',
    onPlay: () => { if (camera.running && state === 'idle') camera.pause(); },
    onFinish: () => { if (camera.running && state === 'idle') camera.resume(); },
  });

  /* ---- consent note (once per device) ---- */
  function renderConsent() {
    const ok = getPref('recorderConsent') === '1';
    $('#rec-consent').hidden = ok;
    $('#rec-main').hidden = !ok;
  }
  $('#rec-consent-ok').addEventListener('click', () => {
    setPref('recorderConsent', '1');
    renderConsent();
    $('#record-title').focus();
  });

  /* ---- sign picker ---- */
  function renderSelect() {
    const groups = new Map();
    for (const v of vocab) {
      if (!groups.has(v.group)) groups.set(v.group, el('optgroup', { label: v.group }));
      const c = counts[v.gloss];
      groups.get(v.group).append(el('option', {
        value: v.gloss,
        selected: v.gloss === gloss,
        textContent: `${v.gloss}${v.gloss !== v.label.toUpperCase() && v.gloss !== NOTHING ? ` — ${v.label}` : ''} (${c ? c.samples : 0})`,
      }));
    }
    select.replaceChildren(...groups.values());
    select.value = gloss;
  }
  select.addEventListener('change', () => {
    // Never mid-capture, and only to a sign in the list.
    if ((state !== 'idle' && state !== 'replay') || !vocab.some((v) => v.gloss === select.value)) { select.value = gloss; return; }
    if (state === 'replay') endReview();
    gloss = select.value;
    ref.reset();
    renderSign();
    renderList();
  });

  function renderSign() {
    const v = vocab.find((x) => x.gloss === gloss);
    const c = counts[gloss];
    $('#rec-gloss').textContent = gloss;
    $('#rec-meaning').textContent = v.label;
    $('#rec-counts').textContent = c
      ? `${c.samples} ${c.samples === 1 ? 'sample' : 'samples'} from ${c.signers.size} ${c.signers.size === 1 ? 'signer' : 'signers'}`
      : 'No samples yet';
    const total = Object.values(counts).reduce((n, x) => n + x.samples, 0);
    $('#rec-total').textContent = `${total} ${total === 1 ? 'sample' : 'samples'} for ${Object.keys(counts).length} signs on this laptop`;
    const nothing = gloss === NOTHING;
    $('#rec-ref-wrap').hidden = nothing;
    $('#rec-nothing-note').hidden = !nothing;
  }

  $('#rec-ref-play').addEventListener('click', () => {
    const v = vocab.find((x) => x.gloss === gloss);
    ref.play({ glosses: [gloss], text: v.label });
  });

  /* ---- signer code: kept in memory only ---- */
  signer.addEventListener('input', () => {
    signer.value = signer.value.toUpperCase().replace(/[^S0-9]/g, '').slice(0, 4);
    $('#rec-signer-error').textContent = '';
  });

  /* ---- recording ---- */
  async function record() {
    if (!store.SIGNER_CODE.test(signer.value)) {
      $('#rec-signer-error').textContent = 'Type the signer code, for example S01. Never a name.';
      signer.focus();
      batch = null;
      return;
    }
    ref.reset();
    figure.stop();
    review.hidden = true;
    if (!camera.running) {
      say('Starting the camera…');
      const ok = await camera.start();
      if (!ok) { batch = null; say('The camera did not start.'); renderButtons(); return; }
    }
    camera.resume();
    state = 'countdown';
    renderButtons();
    let n = REC.countdown;
    const tick = () => {
      if (state !== 'countdown') return;
      if (n === 0) { countEl.hidden = true; capture(); return; }
      countEl.hidden = false;
      countEl.textContent = String(n);
      say(`${batchText()}Get ready: ${n}`);
      n--;
      later(tick, 1000);
    };
    tick();
  }

  function capture() {
    state = 'capturing';
    seg.reset();
    camera.setStatus('watching');
    if (gloss === NOTHING) {
      // "Not a sign" has no clear start or end: record a fixed 2 seconds.
      seg.start();
      say(`${batchText()}Recording "not a sign" for 2 seconds: rest, scratch, adjust clothes…`);
      later(() => { if (state === 'capturing') seg.stop(); }, REC.nothingMs);
    } else if ($('#rec-manual').checked) {
      seg.start();
      say(`${batchText()}Recording. Sign ${gloss}, then press Done.`);
    } else {
      say(`${batchText()}Sign ${gloss} now.`);
      later(() => { if (state === 'capturing' && !seg.active) retry('No sign was seen.'); }, REC.waitForSign);
    }
    renderButtons();
  }

  function retry(why) {
    clearTimers();
    seg.reset();
    state = 'idle';
    camera.setStatus(camera.framed ? 'ready' : 'adjust');
    say(`${why} ${batch ? 'Trying again…' : 'Press Record to try again.'}`);
    renderButtons();
    if (batch) later(record, 1500);
  }

  function showReview(r) {
    clearTimers();
    const raw = packFrames(r.frames);
    const aspect = r.frames[0].aspect || 4 / 3;
    const n = rawFrameCount(raw);
    let withHands = 0;
    for (let i = 0; i < n; i++) { const f = unpackFrame(raw, i); if (f.hands.left || f.hands.right) withHands++; }
    pending = { raw, aspect, duration: r.duration };
    state = 'review';
    camera.pause(); // no tracking while the replay plays
    camera.setStatus('got');
    review.hidden = false;
    const handShare = n ? withHands / n : 0;
    $('#rec-review-title').textContent = `Keep this ${gloss} sample?`;
    $('#rec-review-text').textContent = `${r.duration.toFixed(1)} s, ${n} frames. Hands seen in ${Math.round(handShare * 100)}% of frames.`;
    $('#rec-review-warn').hidden = gloss === NOTHING || handShare >= REC.minHands;
    $('#rec-keep').hidden = false;
    $('#rec-discard').hidden = false;
    $('#rec-close').hidden = true;
    figure.play(raw, aspect);
    say(`${batchText()}Check the replay, then Keep or Discard.`);
    renderButtons();
    $('#rec-keep').focus();
  }

  async function keep() {
    if (!pending) return;
    const p = pending;
    pending = null;
    try {
      await store.addSample({ gloss, signer: signer.value, frames: p.raw, aspect: p.aspect });
    } catch (e) {
      say(`Could not save the sample: ${e.message}`);
      batch = null;
      endReview();
      return;
    }
    if (batch) batch.kept++;
    await refresh();
    afterReview(`Saved ${gloss} sample.`);
  }

  function discard() {
    pending = null;
    afterReview('Discarded.');
  }

  function endReview() {
    figure.stop();
    review.hidden = true;
    state = 'idle';
    if (camera.running) camera.resume();
    renderButtons();
  }

  function afterReview(msg) {
    endReview();
    if (batch && batch.kept < batch.target) {
      say(`${msg} ${batchText()}Next one…`);
      later(record, 800);
    } else if (batch) {
      say(`${msg} Done: ${batch.kept} samples kept in a row.`);
      batch = null;
      renderButtons();
    } else {
      say(`${msg} Press Record for another.`);
      $('#rec-one').focus();
    }
  }

  function batchText() { return batch ? `${batch.kept + 1} of ${batch.target}. ` : ''; }

  function cancel() {
    clearTimers();
    seg.reset();
    batch = null;
    pending = null;
    countEl.hidden = true;
    endReview();
    if (camera.running) camera.setStatus(camera.framed ? 'ready' : 'adjust');
    say('Stopped.');
  }

  $('#rec-one').addEventListener('click', () => { batch = null; record(); });
  $('#rec-batch').addEventListener('click', () => { batch = { kept: 0, target: REC.batch }; record(); });
  $('#rec-done').addEventListener('click', () => { if (state === 'capturing') seg.stop(); });
  $('#rec-cancel').addEventListener('click', cancel);
  $('#rec-keep').addEventListener('click', keep);
  $('#rec-discard').addEventListener('click', discard);
  $('#rec-camera').addEventListener('click', () => (camera.running ? (cancel(), camera.stop(), renderButtons()) : camera.start()));

  function renderButtons() {
    const busy = state === 'countdown' || state === 'capturing' || state === 'review';
    $('#rec-one').disabled = busy;
    $('#rec-batch').disabled = busy;
    $('#rec-done').hidden = !(state === 'capturing' && (seg.state === 'manual' || seg.active) && gloss !== NOTHING);
    $('#rec-cancel').hidden = !(busy || batch);
    select.disabled = busy || !!batch;
    signer.disabled = busy || !!batch;
    $('#rec-camera-label').textContent = camera.running ? 'Stop camera' : 'Start camera';
  }

  /* ---- sample list ---- */
  async function renderList() {
    const items = (await store.listSamples(gloss)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    $('#rec-list-title').textContent = `${gloss} samples (${items.length})`;
    $('#rec-list-empty').hidden = items.length > 0;
    list.replaceChildren(...items.map((s) => {
      const n = rawFrameCount(s.frames);
      const dur = n ? unpackFrame(s.frames, n - 1).t : 0;
      const when = new Date(s.createdAt);
      const play = el('button', { type: 'button', className: 'btn btn-ghost btn-sm', 'aria-label': `Replay sample by ${s.signer}` }, [icon('replay', 'icon icon-sm'), el('span', { textContent: 'Replay' })]);
      play.addEventListener('click', () => {
        if (state !== 'idle' && state !== 'replay') return;
        state = 'replay';
        if (camera.running) camera.pause();
        review.hidden = false;
        $('#rec-review-title').textContent = `${s.gloss} sample by ${s.signer}`;
        $('#rec-review-text').textContent = `${dur.toFixed(1)} s, ${n} frames, ${dateFmt.format(when)} ${timeFmt.format(when)}.`;
        $('#rec-review-warn').hidden = true;
        $('#rec-keep').hidden = true;
        $('#rec-discard').hidden = true;
        $('#rec-close').hidden = false;
        figure.play(s.frames, s.aspect);
      });
      const delLabel = el('span', { textContent: 'Delete' });
      const delBtn = el('button', { type: 'button', className: 'btn btn-ghost btn-sm', 'aria-label': `Delete sample by ${s.signer}` }, [icon('erase', 'icon icon-sm'), delLabel]);
      delBtn.addEventListener('click', async () => {
        if (deleteArmed !== s.id) {
          deleteArmed = s.id;
          delLabel.textContent = 'Delete? Press again';
          setTimeout(() => { if (deleteArmed === s.id) { deleteArmed = null; delLabel.textContent = 'Delete'; } }, 4000);
          return;
        }
        deleteArmed = null;
        await store.deleteSample(s.id);
        await refresh();
        say(`Deleted a ${s.gloss} sample.`);
      });
      return el('li', { className: 'rec-sample' }, [
        el('span', { className: 'rec-sample-text' }, [
          el('span', { className: 't-title-md', textContent: s.signer }),
          el('span', { className: 't-body-md muted', textContent: `${dateFmt.format(when)} ${timeFmt.format(when)} · ${dur.toFixed(1)} s` }),
        ]),
        play, delBtn,
      ]);
    }));
  }

  $('#rec-close').addEventListener('click', () => {
    $('#rec-close').hidden = true;
    endReview();
  });

  /* ---- export / import ---- */
  const fileStatus = $('#rec-file-status');
  async function doExport(only) {
    const text = await store.exportSamples(only);
    const n = JSON.parse(text).count;
    if (!n) { fileStatus.textContent = 'There are no samples to export.'; return; }
    store.download(text, `echosign-${only || 'all'}-${store.dateStamp()}.echosign-samples.json`);
    fileStatus.textContent = `Exported ${n} ${n === 1 ? 'sample' : 'samples'}.`;
  }
  $('#rec-export-sign').addEventListener('click', () => doExport(gloss));
  $('#rec-export-all').addEventListener('click', () => doExport(null));
  $('#rec-import').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const { added, skipped } = await store.importSamples(await file.text());
      fileStatus.textContent = `Added ${added}, skipped ${skipped} (already here).`;
      await refresh();
    } catch (err) {
      fileStatus.textContent = err.message;
    }
  });

  async function refresh() {
    try {
      counts = await store.sampleCounts();
    } catch (e) {
      counts = {};
      say(e.message);
    }
    renderSelect();
    renderSign();
    await renderList();
  }

  function leave() {
    cancel();
    camera.stop();
    ref.reset();
    figure.stop();
    say('');
    renderButtons();
  }
  // Never leave the camera on in the background.
  document.addEventListener('visibilitychange', () => { if (document.hidden && camera.running) leave(); });
  window.addEventListener('pagehide', () => { if (camera.running) leave(); });

  return {
    async enter() {
      renderConsent();
      renderButtons();
      await refresh();
    },
    leave,
  };
}
