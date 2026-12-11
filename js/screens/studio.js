// Sign studio (#studio, #studio/GLOSS; staff only).
// Capture a sign from a Deaf signer (live camera or a video file), turn it into an avatar motion,
// clean it up (trim, hold, speed, smoothing, mirror, handshape snap, fix a frame, expression
// strength) and have a Deaf reviewer approve or reject it. Only approved motions reach patients.
//
// Privacy: no video or picture is stored. Live capture keeps only landmark numbers; a video file
// is read in this tab frame by frame and never copied. Signers and reviewers are codes only.
import { $, el, icon } from '../ui.js';
import { getPref, setPref } from '../prefs.js';
import * as store from '../ml/store.js';
import { testingMode } from '../ml/readiness.js';
import { CameraView } from '../vision/camera-view.js';
import { loadStudioVision, detect } from '../vision/tracker.js';
import { solveTake, buildMotion, defaultEdit, qualityReport, takeDuration, motionFile, FPS } from '../avatar/takes.js';
import { sampleMotion } from '../avatar/motion.js';
import { clearMotionCache, motionStatuses, statusName } from '../avatar/library.js';
import { allShapes, saveShape, captureShape } from '../avatar/handshapes.js';
import { restQuaternions } from '../avatar/rig.js';
import { exportBundle, importBundle, exportRawTakes, importRawTakes, exportOne } from '../avatar/bundle.js';

const REVIEWER_CODE = /^R\d{2,3}$/;
const MAX_LIVE = 10; // s
const r3 = (x) => Math.round(x * 1000) / 1000;
const r4 = (x) => Math.round(x * 1e4) / 1e4;

export function initStudio() {
  const root = $('#studio-root');
  let signer = '';           // memory only
  let reviewer = '';         // memory only
  let manifest = null;
  let stage = null;          // avatar stage (shared renderer)
  let camera = null;
  let current = null;        // { gloss, meaning }
  let preview = null;        // motion preview state
  const solvedCache = new Map();

  /* ------------------------------------------------------------ data */

  async function glosses() {
    if (!manifest) {
      manifest = await fetch('./assets/signs/manifest.json').then((r) => r.json()).then((d) => d.glosses || []).catch(() => []);
    }
    return manifest;
  }

  const statuses = motionStatuses;

  async function expressionsHave() {
    try { await ensureStage(); await stage.ready; return stage.report.all; } catch { return null; }
  }

  async function solvedFor(take) {
    const key = `${take.id}:${take.edit.mirror ? 1 : 0}`;
    if (!solvedCache.has(key)) solvedCache.set(key, solveTake(take.raw, { mirror: take.edit.mirror, expressions: await expressionsHave() }));
    return solvedCache.get(key);
  }

  async function saveTake(take) {
    await store.put('takes', take);
    const chosen = await store.get('motions', take.gloss).catch(() => null);
    if (chosen?.takeId === take.id) await choose(take);
  }

  async function choose(take) {
    await store.put('motions', { gloss: take.gloss, takeId: take.id, motion: motionFile(take.motion), updatedAt: new Date().toISOString() });
    clearMotionCache();
  }

  /** Rebuild the motion after an edit; any edit sends the take back to Draft. */
  async function rebuild(take, { keepReview = false } = {}) {
    if (!keepReview) take.review = { status: 'draft', reviewer: '', date: '', notes: '' };
    take.motion = buildMotion(take, await solvedFor(take));
    await saveTake(take);
  }

  /* ------------------------------------------------------------ avatar */

  async function ensureStage() {
    if (!stage) {
      const { AvatarStage } = await import('../avatar/scene.js');
      stage = new AvatarStage(el('div', { className: 'avt-stage studio-stage', role: 'img', 'aria-label': 'The avatar playing the captured sign' }));
      stage.setFallbackText('Sign studio');
    }
    return stage;
  }

  /** Play or scrub a motion on the stage. onTime(t) reports the time on the motion's clock. */
  function startPreview(motion, onTime = () => {}) {
    stopPreview();
    preview = { motion, t: 0, playing: false, slow: false, onTime };
    showAt(0);
    return preview;
  }
  function showAt(t) {
    if (!preview || stage?.state !== 'ready') return;
    preview.t = Math.min(Math.max(0, t), preview.motion.duration);
    const p = sampleMotion(preview.motion, preview.t);
    stage.setPose({ ...restQuaternions(), ...p.quats });
    stage.setExpressions(p.expr);
    stage.requestRender();
    preview.onTime(preview.t);
  }
  function playPreview() {
    if (!preview || stage?.state !== 'ready') return;
    if (preview.t >= preview.motion.duration) preview.t = 0;
    preview.playing = true;
    stage.attach();
    stage.loop((dt) => {
      if (!preview?.playing) return false;
      const t = preview.t + dt * (preview.slow ? 0.6 : 1);
      if (t >= preview.motion.duration) { showAt(preview.motion.duration); preview.playing = false; preview.onEnd?.(); return false; }
      const p = sampleMotion(preview.motion, t);
      preview.t = t;
      stage.setPose({ ...restQuaternions(), ...p.quats });
      stage.setExpressions(p.expr);
      preview.onTime(t);
      return true;
    });
  }
  function pausePreview() { if (preview) preview.playing = false; stage?.stopLoop(); }
  function stopPreview() { pausePreview(); preview = null; }

  /* ------------------------------------------------------------ screens */

  async function enter(param) {
    stopAll();
    if (getPref('studioConsent') !== '1') return renderConsent(param);
    if (!param) return renderList();
    const list = await glosses();
    const g = list.find((x) => x.gloss === param);
    if (!g) return renderList(`No sign called "${param}" in the sign list.`);
    current = g;
    return renderGloss();
  }

  function renderConsent(param) {
    $('#studio-back').href = '#staff';
    root.replaceChildren(el('div', { className: 'card rec-consent narrow' }, [
      el('h2', { className: 't-headline-md', textContent: 'Before you use the Sign studio' }),
      el('ul', { className: 't-body-lg rec-consent-list' }, [
        'Only capture Deaf USL signers who have agreed to help, after explaining that the avatar will copy their signing.',
        'Use codes, never names: signers S01, S02…; reviewers R01, R02…. Use the same number for the same person (S03 and R03).',
        'No video or picture is kept. A live capture saves only the positions of the body, hands and face, as numbers, on this laptop. A video file you pick is read here and never copied.',
        'The avatar only ever plays signs that a Deaf reviewer has approved. It never makes up a sign.',
        'Takes can be deleted at any time.',
      ].map((t) => el('li', { textContent: t }))),
      el('button', { type: 'button', className: 'btn btn-primary', onclick: () => { setPref('studioConsent', '1'); enter(param); } }, [icon('check'), el('span', { textContent: 'I understand' })]),
    ]));
  }

  async function renderList(notice = '') {
    $('#studio-back').href = '#staff';
    current = null;
    const [list, st] = await Promise.all([glosses(), statuses()]);
    const count = (s) => list.filter((g) => st[g.gloss]?.status === s).length;
    const info = el('p', { className: 't-body-md', 'aria-live': 'polite' });
    const importInput = el('input', { type: 'file', accept: '.json,application/json', className: 'visually-hidden', id: 'studio-import' });
    const rawInput = el('input', { type: 'file', accept: '.json,application/json', className: 'visually-hidden', id: 'studio-import-raw' });
    const videosInput = el('input', { type: 'file', accept: 'video/mp4,video/webm', multiple: true, className: 'visually-hidden', id: 'studio-videos' });
    videosInput.addEventListener('change', () => {
      const files = [...videosInput.files]; videosInput.value = '';
      if (files.length) renderBatch(files, list, info, renderListBody);
    });
    importInput.addEventListener('change', async () => {
      const f = importInput.files[0]; importInput.value = '';
      if (!f) return;
      try {
        const r = await importBundle(await f.text(), askKeep);
        info.textContent = `Added ${r.added}, updated ${r.updated}, skipped ${r.skipped}.`;
        renderListBody();
      } catch (e) { info.textContent = e.message; }
    });
    rawInput.addEventListener('change', async () => {
      const f = rawInput.files[0]; rawInput.value = '';
      if (!f) return;
      try { const r = await importRawTakes(await f.text()); info.textContent = `Added ${r.added} takes, skipped ${r.skipped}. Press "Re-solve all drafts" to make their motions.`; renderListBody(); } catch (e) { info.textContent = e.message; }
    });

    const body = el('div', { className: 'studio-list' });
    async function renderListBody() {
      const s2 = await statuses();
      body.replaceChildren(el('table', { className: 'table studio-table' }, [
        el('thead', {}, [el('tr', {}, ['Sign', 'Meaning', 'Status', ''].map((h) => el('th', { scope: 'col', textContent: h })))]),
        el('tbody', {}, list.map((g) => {
          const s = s2[g.gloss]?.status;
          return el('tr', {}, [
            el('th', { scope: 'row', textContent: g.gloss }),
            el('td', { textContent: g.meaning || '' }),
            el('td', {}, [el('span', { className: `pill ${s === 'approved' ? 'pill-success' : 'pill-neutral'}`, textContent: statusName(s) })]),
            el('td', {}, [el('a', { className: 'btn btn-tonal btn-sm', href: `#studio/${encodeURIComponent(g.gloss)}`, textContent: 'Open' })]),
          ]);
        })),
      ]));
    }
    root.replaceChildren(
      notice ? el('p', { className: 'notice', textContent: notice }) : '',
      el('div', { className: 'card rec-card' }, [
        el('h2', { className: 't-headline-md', textContent: `${count('approved')} of ${list.length} signs approved` }),
        el('p', { className: 't-body-md muted', textContent: `${count('draft')} draft, ${count('rejected')} rejected, ${list.length - count('approved') - count('draft') - count('rejected')} not made yet.` }),
        el('div', { className: 'btn-row' }, [
          el('label', { className: 'btn btn-primary file-btn', htmlFor: 'studio-videos' }, [icon('upload'), el('span', { textContent: 'Upload several videos' })]), videosInput,
          el('button', { type: 'button', className: 'btn btn-tonal', onclick: () => resolveAll(info) }, [icon('replay'), el('span', { textContent: 'Re-solve all drafts' })]),
          el('button', { type: 'button', className: 'btn btn-tonal', onclick: async () => { const n = await exportBundle(); info.textContent = n ? `Exported ${n} approved motions.` : 'No approved motions to export yet.'; } }, [icon('download'), el('span', { textContent: 'Export approved motions' })]),
          el('label', { className: 'btn btn-tonal file-btn', htmlFor: 'studio-import' }, [icon('upload'), el('span', { textContent: 'Import motions' })]), importInput,
          el('button', { type: 'button', className: 'btn btn-tonal', onclick: async () => { const n = await exportRawTakes(); info.textContent = n ? `Exported ${n} raw takes.` : 'No takes yet.'; } }, [icon('download'), el('span', { textContent: 'Export raw takes' })]),
          el('label', { className: 'btn btn-tonal file-btn', htmlFor: 'studio-import-raw' }, [icon('upload'), el('span', { textContent: 'Import raw takes' })]), rawInput,
        ]),
        info,
      ]),
      el('div', { id: 'studio-batch' }),
      body,
    );
    renderListBody();
  }

  /** Both laptops have an approved version: ask which to keep. */
  function askKeep(gloss, mine, theirs) {
    return window.confirm(`${gloss}: both laptops have an approved version.\nThis laptop: ${mine.review?.date || '?'} by ${mine.review?.reviewer || '?'}\nImported: ${theirs.review?.date || '?'} by ${theirs.review?.reviewer || '?'}\n\nOK = use the imported one, Cancel = keep this laptop's.`);
  }

  async function resolveAll(info) {
    const takes = (await store.getAll('takes')).filter((t) => t.review?.status !== 'approved');
    const have = await expressionsHave();
    let n = 0;
    for (const t of takes) {
      info.textContent = `Re-solving ${++n} of ${takes.length}…`;
      await new Promise((r) => setTimeout(r));
      const solved = solveTake(t.raw, { mirror: t.edit.mirror, expressions: have });
      t.quality = qualityReport(t.raw, solved);
      try { t.motion = buildMotion(t, solved); } catch { continue; } // nobody seen: leave it
      delete t.needsSolve;
      await saveTake(t);
    }
    solvedCache.clear();
    info.textContent = takes.length ? `Re-solved ${takes.length} draft takes with the current solver.` : 'No draft takes to re-solve.';
  }

  /* ------------------------------------------------------------ one gloss */

  async function renderGloss() {
    $('#studio-back').href = '#studio';
    await ensureStage();
    const g = current;
    const signerInput = el('input', { className: 'text-input', id: 'studio-signer', value: signer, placeholder: 'S01', autocomplete: 'off', maxLength: 4, 'aria-describedby': 'studio-signer-hint' });
    signerInput.addEventListener('input', () => { signer = signerInput.value.trim().toUpperCase(); });
    const fileInput = el('input', { type: 'file', accept: 'video/mp4,video/webm', id: 'studio-file', className: 'visually-hidden' });
    const msg = el('p', { className: 't-body-md', 'aria-live': 'polite', id: 'studio-msg' });
    const work = el('div', { className: 'studio-work' });
    const takesBox = el('div', { className: 'studio-takes' });
    const checkSigner = () => {
      if (!store.SIGNER_CODE.test(signer)) { msg.textContent = 'Enter the signer code first (S01, S02…). Never a name.'; signerInput.focus(); return false; }
      return true;
    };
    fileInput.addEventListener('change', () => { const f = fileInput.files[0]; fileInput.value = ''; if (f && checkSigner()) captureVideo(f, work, msg, refreshTakes); });

    root.replaceChildren(
      el('div', { className: 'card rec-card' }, [
        el('h2', { className: 't-headline-md', textContent: `${g.gloss}${g.meaning ? ` — ${g.meaning}` : ''}` }),
        el('div', { className: 'set-field' }, [
          el('label', { className: 'set-label-strong', htmlFor: 'studio-signer', textContent: 'Signer code' }),
          el('p', { className: 'set-hint', id: 'studio-signer-hint', textContent: 'S01, S02… Never a name. Kept only while this page is open.' }),
          signerInput,
        ]),
        el('div', { className: 'btn-row' }, [
          el('button', { type: 'button', className: 'btn btn-primary', id: 'studio-live', onclick: () => { if (checkSigner()) captureLive(work, msg, refreshTakes); } }, [icon('record'), el('span', { textContent: 'Live camera' })]),
          el('label', { className: 'btn btn-tonal file-btn', htmlFor: 'studio-file' }, [icon('upload'), el('span', { textContent: 'Video file' })]), fileInput,
        ]),
        el('p', { className: 't-label-md muted', textContent: 'Start and end with the hands resting down. A video file is tracked here frame by frame and never saved.' }),
        msg,
      ]),
      work,
      takesBox,
    );

    async function refreshTakes(openId = null) {
      const takes = (await store.getAll('takes', 'gloss', g.gloss)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      const chosen = (await store.get('motions', g.gloss).catch(() => null))?.takeId;
      takesBox.replaceChildren(el('div', { className: 'card rec-card' }, [
        el('h2', { className: 't-title-lg', textContent: takes.length ? `Takes (${takes.length})` : 'No takes yet' }),
        el('ul', { className: 'studio-take-list' }, takes.map((t, i) => {
          let armed = false;
          const del = el('button', { type: 'button', className: 'btn btn-ghost btn-sm', textContent: 'Delete' });
          del.addEventListener('click', async () => {
            if (!armed) { armed = true; del.textContent = 'Press again to delete'; return; }
            await store.del('takes', t.id);
            if (chosen === t.id) { await store.del('motions', g.gloss); clearMotionCache(); }
            refreshTakes();
          });
          return el('li', { className: 'studio-take' }, [
            el('div', {}, [
              el('p', { className: 't-title-md', textContent: `Take ${i + 1} · ${t.signer} · ${t.method === 'video' ? 'video file' : 'live'} · ${t.motion.duration.toFixed(1)} s${chosen === t.id ? ' · chosen' : ''}` }),
              el('p', { className: 't-label-md muted', textContent: `${statusName(t.review?.status)}${t.review?.reviewer ? ` by ${t.review.reviewer}` : ''}${t.review?.notes ? `: ${t.review.notes}` : ''} · both hands ${t.quality.bothHands}% · ${t.quality.lowFrames} low-confidence frames` }),
            ]),
            el('div', { className: 'btn-row' }, [
              el('button', { type: 'button', className: 'btn btn-tonal btn-sm', textContent: 'Edit and review', onclick: () => openEditor(t, work, refreshTakes) }),
              chosen === t.id ? '' : el('button', { type: 'button', className: 'btn btn-tonal btn-sm', textContent: 'Use this take', onclick: async () => { await choose(t); refreshTakes(); } }),
              t.review?.status === 'approved' ? el('button', { type: 'button', className: 'btn btn-ghost btn-sm', textContent: 'Export', onclick: () => exportOne(t.motion) }) : '',
              del,
            ]),
          ]);
        })),
      ]));
      if (openId) { const t = takes.find((x) => x.id === openId); if (t) openEditor(t, work, refreshTakes); }
    }
    refreshTakes();
  }

  /* ------------------------------------------------------------ capture */

  function rawFrame(f, t) {
    const pt = (p) => ({ x: r4(p.x), y: r4(p.y), z: r4(p.z) });
    return {
      t: r3(t),
      pose: f.world.pose ? f.world.pose.map((p) => ({ ...pt(p), visibility: Math.round(p.visibility * 100) / 100 })) : null,
      hands: { left: f.world.hands.left?.map(pt) || null, right: f.world.hands.right?.map(pt) || null },
      face: f.face ? { matrix: f.face.matrix.map(r4), blend: Object.fromEntries(Object.entries(f.face.blend).filter(([, v]) => v > 0.02).map(([k, v]) => [k, Math.round(v * 100) / 100])) } : null,
      img: {
        pose: f.pose ? Object.fromEntries(Object.entries(f.pose).map(([k, p]) => [k, [r3(p.x), r3(p.y)]])) : null,
        hands: { left: f.hands.left?.points.map((p) => [r3(p.x), r3(p.y)]) || null, right: f.hands.right?.points.map((p) => [r3(p.x), r3(p.y)]) || null },
      },
    };
  }

  function captureLive(work, msg, refreshTakes) {
    stopAll();
    const camBox = el('div', { id: 'studio-cam' });
    const count = el('div', { className: 'rec-count', 'aria-hidden': 'true', hidden: true });
    const startBtn = el('button', { type: 'button', className: 'btn btn-primary', disabled: true }, [icon('record'), el('span', { textContent: 'Start recording' })]);
    const stopBtn = el('button', { type: 'button', className: 'btn btn-tonal', hidden: true }, [el('span', { textContent: 'Stop' })]);
    const cancelBtn = el('button', { type: 'button', className: 'btn btn-ghost' }, [el('span', { textContent: 'Close camera' })]);
    work.replaceChildren(el('div', { className: 'card rec-card' }, [
      el('h2', { className: 't-title-lg', textContent: 'Live capture' }),
      el('div', { className: 'rec-stagewrap' }, [camBox, count]),
      el('div', { className: 'btn-row' }, [startBtn, stopBtn, cancelBtn]),
    ]));
    let frames = null, t0 = 0;
    camera = new CameraView(camBox, {
      studio: true,
      label: 'Camera for capturing the sign',
      onState: (s) => { startBtn.disabled = s !== 'ready' && s !== 'adjust'; },
      onFrame: (f) => {
        if (!frames) return;
        if (!t0) t0 = f.t;
        frames.push(rawFrame(f, (f.t - t0) / 1000));
        if ((f.t - t0) / 1000 > MAX_LIVE) finish();
      },
    });
    camera.start();
    cancelBtn.addEventListener('click', () => { stopAll(); work.replaceChildren(); });
    startBtn.addEventListener('click', async () => {
      startBtn.hidden = true;
      count.hidden = false;
      for (const n of [3, 2, 1]) { count.textContent = String(n); msg.textContent = `Recording in ${n}…`; await new Promise((r) => setTimeout(r, 1000)); }
      count.hidden = true;
      frames = []; t0 = 0;
      stopBtn.hidden = false;
      msg.textContent = `Recording… press Stop when the hands are back down (at most ${MAX_LIVE} s).`;
    });
    stopBtn.addEventListener('click', () => finish());
    function finish() {
      if (!frames) return;
      const got = frames; frames = null;
      camera?.stop(); camera = null;
      if (got.length < 5) { msg.textContent = 'Too short: nothing was captured. Try again.'; work.replaceChildren(); return; }
      afterCapture({ frames: got }, 'live', work, msg, refreshTakes, null);
    }
  }

  async function captureVideo(file, work, msg, refreshTakes) {
    stopAll();
    const url = URL.createObjectURL(file); // read in this tab only; never stored or uploaded
    const video = el('video', { className: 'studio-video', muted: true, playsInline: true, src: url, 'aria-label': 'The chosen video' });
    const bar = el('div', { className: 'progress', 'aria-hidden': 'true' }, [el('span')]);
    work.replaceChildren(el('div', { className: 'card rec-card' }, [el('h2', { className: 't-title-lg', textContent: 'Tracking the video, frame by frame' }), video, bar]));
    msg.textContent = 'Loading the trackers…';
    try {
      const frames = await trackVideo(video, (pc) => {
        bar.firstChild.style.width = `${pc}%`;
        msg.textContent = `Tracking… ${pc}%`;
      }, () => work.isConnected);
      if (!frames) return; // left the screen
      afterCapture({ frames }, 'video', work, msg, refreshTakes, url);
    } catch (e) {
      URL.revokeObjectURL(url);
      msg.textContent = e.message || String(e);
    }
  }

  /**
   * Track a loaded-or-loading <video> frame by frame. Returns the raw frames, or null when
   * alive() turns false (the person left the screen). A video file is not live, so it always
   * uses the accurate models.
   */
  async function trackVideo(video, onProgress, alive) {
    if (video.readyState < 2) {
      await new Promise((res, rej) => { video.onloadeddata = res; video.onerror = () => rej(new Error('This video cannot be read here. Use an .mp4 or .webm file.')); });
    }
    const models = await loadStudioVision(null, false);
    const frames = [];
    const step = 1 / FPS;
    let ts = Math.round(performance.now());
    for (let t = 0; t <= video.duration; t += step) {
      if (!alive()) return null;
      video.currentTime = t;
      await new Promise((r) => { video.onseeked = r; });
      ts = Math.max(ts + 1, Math.round(performance.now()));
      frames.push(rawFrame(detect(models, video, ts), t));
      onProgress(Math.round((t / video.duration) * 100));
    }
    return frames;
  }

  /* ------------------------------------------------------------ several video files at once */

  /** The sign a file name points to, if it is in the sign list: "PAIN.mp4", "pain_2.webm", "Pain take 3.mp4". */
  function glossFromName(name, list) {
    const base = name.replace(/\.[^.]+$/, '').toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '');
    const known = new Set(list.map((g) => g.gloss));
    if (known.has(base)) return base;
    // Drop a trailing take number or word: PAIN-2, PAIN-TAKE-3, PAIN-S01.
    const trimmed = base.replace(/(-(TAKE|T|S|V)?\d+)+$/, '');
    return known.has(trimmed) ? trimmed : '';
  }

  function renderBatch(files, list, info, renderListBody) {
    const box = $('#studio-batch');
    const sInput = el('input', { className: 'text-input', id: 'studio-batch-signer', value: signer, placeholder: 'S01', autocomplete: 'off', maxLength: 4 });
    sInput.addEventListener('input', () => { signer = sInput.value.trim().toUpperCase(); });
    const rows = files.map((file, i) => {
      const sel = el('select', { className: 'select', id: `studio-batch-sign-${i}`, 'aria-label': `Sign shown in ${file.name}` }, [
        el('option', { value: '', textContent: 'Choose the sign…' }),
        ...list.map((g) => el('option', { value: g.gloss, textContent: g.meaning ? `${g.gloss} (${g.meaning})` : g.gloss })),
      ]);
      sel.value = glossFromName(file.name, list);
      const status = el('span', { className: 'pill pill-neutral', textContent: sel.value ? 'Ready' : 'Choose the sign' });
      sel.addEventListener('change', () => { status.textContent = sel.value ? 'Ready' : 'Choose the sign'; });
      return { file, sel, status };
    });
    const msg = el('p', { className: 't-body-md', 'aria-live': 'polite' });
    const go = el('button', { type: 'button', className: 'btn btn-primary' }, [icon('upload'), el('span', { textContent: `Track all ${files.length}` })]);
    const cancel = el('button', { type: 'button', className: 'btn btn-ghost', textContent: 'Cancel' });
    const video = el('video', { className: 'visually-hidden', muted: true, playsInline: true, 'aria-hidden': 'true' });
    let running = false;
    cancel.addEventListener('click', () => { running = false; box.replaceChildren(); });

    go.addEventListener('click', async () => {
      if (!store.SIGNER_CODE.test(signer)) { msg.textContent = 'Enter the signer code first (S01, S02…). Never a name.'; sInput.focus(); return; }
      const missing = rows.find((r) => !r.sel.value);
      if (missing) { msg.textContent = `Choose the sign for ${missing.file.name}. Only signs in the sign list can be captured.`; missing.sel.focus(); return; }
      running = true;
      go.disabled = true;
      rows.forEach((r) => { r.sel.disabled = true; r.status.textContent = 'Waiting'; });
      const have = await expressionsHave();
      let kept = 0;
      for (const [n, r] of rows.entries()) {
        if (!running || !box.isConnected) return;
        msg.textContent = `Video ${n + 1} of ${rows.length}: ${r.file.name}`;
        const url = URL.createObjectURL(r.file); // read in this tab only; never stored or uploaded
        try {
          video.src = url;
          const frames = await trackVideo(video, (pc) => { r.status.textContent = `Tracking ${pc}%`; }, () => running && box.isConnected);
          if (!frames) return;
          r.status.textContent = 'Making the motion…';
          await new Promise((res) => setTimeout(res));
          const raw = { frames };
          const take = {
            id: store.newId(), gloss: r.sel.value, signer, method: 'video', createdAt: new Date().toISOString(),
            raw, edit: defaultEdit(takeDuration(raw)), review: { status: 'draft', reviewer: '', date: '', notes: '' },
          };
          const solved = solveTake(raw, { mirror: take.edit.mirror, expressions: have });
          take.quality = qualityReport(raw, solved);
          try { take.motion = buildMotion(take, solved); } catch { throw new Error('nobody'); }
          await store.put('takes', take);
          if (!(await store.get('motions', take.gloss).catch(() => null))) await choose(take);
          r.status.className = 'pill pill-success';
          r.status.textContent = `Draft saved · both hands ${take.quality.bothHands}%`;
          kept++;
        } catch (e) {
          // Neutral, not red: red is kept for HELP and urgent.
          r.status.className = 'pill pill-neutral';
          const m = e?.message || String(e);
          r.status.textContent = m === 'nobody' ? 'Not saved: nobody seen'
            : /cannot be read/.test(m) ? 'Not saved: cannot read this video' : `Not saved: ${m}`;
        } finally {
          video.removeAttribute('src');
          video.load();
          URL.revokeObjectURL(url);
        }
      }
      running = false;
      msg.textContent = `Done: ${kept} of ${rows.length} saved as drafts. Open each sign to edit and review them.`;
      info.textContent = '';
      cancel.textContent = 'Close';
      renderListBody();
    });

    box.replaceChildren(el('div', { className: 'card rec-card' }, [
      el('h2', { className: 't-title-lg', textContent: `${files.length} video files` }),
      el('p', { className: 't-body-md muted', textContent: 'Check the sign shown in each file. Each one is tracked here, frame by frame, and saved as a draft take; the video itself is never saved.' }),
      el('div', { className: 'set-field' }, [
        el('label', { className: 'set-label-strong', htmlFor: 'studio-batch-signer', textContent: 'Signer code' }),
        el('p', { className: 'set-hint', textContent: 'S01, S02… Never a name. The same signer for all these files.' }),
        sInput,
      ]),
      el('table', { className: 'table studio-table studio-batch-table' }, [
        el('thead', {}, [el('tr', {}, ['File', 'Sign', 'Status'].map((h) => el('th', { scope: 'col', textContent: h })))]),
        el('tbody', {}, rows.map((r) => el('tr', {}, [
          el('th', { scope: 'row', textContent: r.file.name }),
          el('td', {}, [r.sel]),
          el('td', {}, [r.status]),
        ]))),
      ]),
      el('div', { className: 'btn-row' }, [go, cancel]),
      msg,
      video,
    ]));
    box.scrollIntoView?.({ block: 'start' });
  }

  async function afterCapture(raw, method, work, msg, refreshTakes, videoUrl) {
    msg.textContent = 'Turning the capture into an avatar motion…';
    await new Promise((r) => setTimeout(r));
    const take = {
      id: store.newId(), gloss: current.gloss, signer, method, createdAt: new Date().toISOString(),
      raw, edit: defaultEdit(takeDuration(raw)), review: { status: 'draft', reviewer: '', date: '', notes: '' },
    };
    const solved = await solvedFor(take);
    take.quality = qualityReport(raw, solved);
    try {
      take.motion = buildMotion(take, solved);
    } catch {
      msg.textContent = 'Nobody was seen in this capture, so there is nothing for the avatar to copy. Check the framing and try again.';
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      work.replaceChildren();
      return;
    }
    msg.textContent = '';

    // Side by side: the tracked skeleton (and the video while it is open) next to the avatar.
    const skel = el('canvas', { className: 'studio-skel', width: 480, height: 360, role: 'img', 'aria-label': 'Replay of the tracked skeleton' });
    const video = videoUrl ? el('video', { className: 'studio-video', muted: true, playsInline: true, src: videoUrl, 'aria-label': 'The source video' }) : null;
    const q = take.quality;
    const report = el('ul', { className: 't-body-md studio-quality' }, [
      el('li', { textContent: `Both hands found in ${q.bothHands}% of frames` }),
      el('li', { textContent: `${q.lowFrames} low-confidence frames` }),
      el('li', { textContent: `Jitter: ${q.jitter}° per frame${q.jitter > 6 ? ' (shaky: raise smoothing in the editor)' : ''}` }),
      ...q.warnings.map((w) => el('li', { className: 'notice', textContent: w })),
    ]);
    const replay = el('button', { type: 'button', className: 'btn btn-tonal' }, [icon('replay'), el('span', { textContent: 'Replay' })]);
    const slow = el('button', { type: 'button', className: 'btn btn-tonal btn-toggle', 'aria-pressed': 'false' }, [icon('slow'), el('span', { textContent: 'Slow' })]);
    const keep = el('button', { type: 'button', className: 'btn btn-primary' }, [icon('check'), el('span', { textContent: 'Keep as draft' })]);
    const discard = el('button', { type: 'button', className: 'btn btn-tonal' }, [el('span', { textContent: 'Discard' })]);
    const avatarBox = el('div', { className: 'studio-avatar' }, [stage.box]);
    work.replaceChildren(el('div', { className: 'card rec-card' }, [
      el('h2', { className: 't-title-lg', textContent: 'Keep this take?' }),
      el('div', { className: 'studio-side' }, [el('div', {}, [video || skel]), avatarBox]),
      el('div', { className: 'btn-row' }, [replay, slow]),
      report,
      el('div', { className: 'btn-row' }, [keep, discard]),
    ]));
    await stage.ready.catch(() => {});
    stage.attach();
    const p = startPreview(take.motion, (t) => drawSkeleton(skel, raw, t * 1));
    const run = () => {
      p.t = 0;
      if (video) { video.currentTime = 0; video.playbackRate = p.slow ? 0.6 : 1; video.play().catch(() => {}); }
      playPreview();
    };
    replay.addEventListener('click', run);
    slow.addEventListener('click', () => { p.slow = !p.slow; slow.setAttribute('aria-pressed', String(p.slow)); if (video) video.playbackRate = p.slow ? 0.6 : 1; });
    const done = () => { stopPreview(); if (videoUrl) URL.revokeObjectURL(videoUrl); };
    keep.addEventListener('click', async () => {
      done();
      await store.put('takes', take);
      const chosen = await store.get('motions', take.gloss).catch(() => null);
      if (!chosen) await choose(take); // the first take is chosen until another is picked
      work.replaceChildren();
      msg.textContent = 'Take kept as a draft. Open "Edit and review" to clean it up.';
      refreshTakes();
    });
    discard.addEventListener('click', () => { done(); work.replaceChildren(); msg.textContent = 'Take discarded.'; });
    run();
  }

  function drawSkeleton(canvas, raw, t) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.fillStyle = '#101418'; ctx.fillRect(0, 0, w, h);
    const fr = raw.frames;
    let i = 0;
    while (i < fr.length - 1 && fr[i + 1].t <= t) i++;
    const img = fr[i]?.img;
    if (!img) return;
    // mirrored, like looking in a mirror
    const P = ([x, y]) => [(1 - x) * w, y * h];
    ctx.strokeStyle = '#F4771A'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    const line = (a, b) => { if (!a || !b) return; const [x1, y1] = P(a), [x2, y2] = P(b); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
    const p = img.pose;
    if (p) for (const [a, b] of [['leftShoulder', 'rightShoulder'], ['leftShoulder', 'leftElbow'], ['leftElbow', 'leftWrist'], ['rightShoulder', 'rightElbow'], ['rightElbow', 'rightWrist']]) line(p[a], p[b]);
    ctx.lineWidth = 2;
    const HC = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];
    for (const hnd of [img.hands.left, img.hands.right]) if (hnd) for (const [a, b] of HC) line(hnd[a], hnd[b]);
  }

  /* ------------------------------------------------------------ editor and review (A5) */

  async function openEditor(take, work, refreshTakes) {
    stopAll();
    if (take.needsSolve) { delete take.needsSolve; take.quality = qualityReport(take.raw, await solvedFor(take)); await rebuild(take); }
    const T = takeDuration(take.raw);
    const e = take.edit;
    const shapes = await allShapes();
    const status = el('p', { className: 't-body-md', 'aria-live': 'polite' });
    let busy = false;

    async function changed(what) {
      if (busy) return;
      busy = true;
      status.textContent = `Updating (${what})…`;
      await rebuild(take);
      busy = false;
      status.textContent = 'Changed: the take is a Draft again and needs a new review.';
      const keepT = preview ? motionTime(preview.t) : 0;
      startPreview(take.motion, onTime);
      showAt(keepT);
      reviewState();
      refreshTakes();
    }
    // Editor times are on the capture's clock; the motion's clock starts at trimStart and runs at "speed".
    const motionTime = (tm) => e.trimStart + tm * (e.speed || 1);
    const toMotion = (tc) => Math.max(0, (tc - e.trimStart) / (e.speed || 1));

    const range = (id, label, min, max, step, value, fmt, onChange) => {
      const input = el('input', { type: 'range', className: 'range', id, min, max, step, value });
      const out = el('output', { className: 'set-value', htmlFor: id, textContent: fmt(value) });
      input.addEventListener('input', () => { out.textContent = fmt(Number(input.value)); });
      input.addEventListener('change', () => onChange(Number(input.value)));
      return el('div', { className: 'set-field' }, [el('div', { className: 'set-range-head' }, [el('label', { className: 'set-label-strong', htmlFor: id, textContent: label }), out]), input]);
    };
    const sec = (v) => `${Number(v).toFixed(2)} s`;

    // Timeline
    const scrub = el('input', { type: 'range', className: 'range', id: 'ed-scrub', min: 0, max: T, step: 1 / FPS, value: 0, 'aria-label': 'Time in the capture' });
    const timeOut = el('output', { className: 'set-value', htmlFor: 'ed-scrub', textContent: '0.00 s' });
    function onTime(tm) { const tc = motionTime(tm); scrub.value = String(tc); timeOut.textContent = sec(tc); }
    scrub.addEventListener('input', () => { pausePreview(); showAt(toMotion(Number(scrub.value))); timeOut.textContent = sec(scrub.value); });
    const stepBtn = (d, label) => el('button', { type: 'button', className: 'btn btn-tonal btn-sm', 'aria-label': label, textContent: d < 0 ? '◀ frame' : 'frame ▶', onclick: () => { pausePreview(); const tc = Math.min(T, Math.max(0, Number(scrub.value) + d / FPS)); showAt(toMotion(tc)); scrub.value = String(tc); timeOut.textContent = sec(tc); } });
    const playBtn = el('button', { type: 'button', className: 'btn btn-primary btn-sm' }, [icon('play'), el('span', { textContent: 'Play' })]);
    playBtn.addEventListener('click', () => { if (preview?.playing) pausePreview(); else playPreview(); });
    const slowBtn = el('button', { type: 'button', className: 'btn btn-tonal btn-sm btn-toggle', 'aria-pressed': 'false' }, [icon('slow'), el('span', { textContent: 'Slow' })]);
    slowBtn.addEventListener('click', () => { if (!preview) return; preview.slow = !preview.slow; slowBtn.setAttribute('aria-pressed', String(preview.slow)); });
    const viewSel = el('div', { className: 'segmented seg-radio seg-2', role: 'radiogroup', 'aria-label': 'View' }, [
      el('label', { className: 'seg' }, [el('input', { type: 'radio', name: 'ed-view', value: '0', checked: true }), el('span', { textContent: 'Front' })]),
      el('label', { className: 'seg' }, [el('input', { type: 'radio', name: 'ed-view', value: '35' }), el('span', { textContent: '3/4 view' })]),
    ]);
    viewSel.addEventListener('change', (ev) => stage.setView(Number(ev.target.value)));

    // Clean-up controls
    const mirror = el('input', { type: 'checkbox', className: 'switch', id: 'ed-mirror', role: 'switch', checked: !!e.mirror });
    mirror.addEventListener('change', () => { e.mirror = mirror.checked; changed('mirror'); });
    const cleanUp = el('div', { className: 'card rec-card' }, [
      el('h3', { className: 't-title-md', textContent: 'Clean up' }),
      range('ed-trim-a', 'Trim start', 0, T, 1 / FPS, e.trimStart, sec, (v) => { e.trimStart = Math.min(v, e.trimEnd - 0.2); changed('trim'); }),
      range('ed-trim-b', 'Trim end', 0, T, 1 / FPS, e.trimEnd, sec, (v) => { e.trimEnd = Math.max(v, e.trimStart + 0.2); changed('trim'); }),
      range('ed-hold-a', 'Sign starts (hold start)', 0, T, 1 / FPS, e.hold[0], sec, (v) => { e.hold = [v, Math.max(e.hold[1], v + 0.1)]; changed('hold'); }),
      range('ed-hold-b', 'Sign ends (hold end)', 0, T, 1 / FPS, e.hold[1], sec, (v) => { e.hold = [Math.min(e.hold[0], v - 0.1), v]; changed('hold'); }),
      range('ed-speed', 'Speed', 0.8, 1.2, 0.05, e.speed, (v) => `${Number(v).toFixed(2)}×`, (v) => { e.speed = v; changed('speed'); }),
      range('ed-smooth', 'Smoothing', 0, 1, 0.1, e.smoothing, (v) => `${Math.round(v * 100)}%`, (v) => { e.smoothing = v; changed('smoothing'); }),
      el('div', { className: 'set-row' }, [el('div', { className: 'set-row-text' }, [el('label', { className: 'set-label-strong', htmlFor: 'ed-mirror', textContent: 'Mirror sign' }), el('p', { className: 'set-hint', textContent: 'For a left-handed signer.' })]), mirror]),
    ]);

    // Handshape snap
    const handSel = (id) => el('select', { className: 'select', id }, [el('option', { value: 'right', textContent: "Avatar's right hand" }), el('option', { value: 'left', textContent: "Avatar's left hand" })]);
    const snapHand = handSel('ed-snap-hand');
    const shapeSel = el('select', { className: 'select', id: 'ed-snap-shape' }, Object.keys(shapes).map((n) => el('option', { value: n, textContent: n })));
    const from = el('input', { type: 'number', className: 'text-input', id: 'ed-snap-from', min: 0, max: T, step: 0.05, value: r3(e.hold[0]) });
    const to = el('input', { type: 'number', className: 'text-input', id: 'ed-snap-to', min: 0, max: T, step: 0.05, value: r3(e.hold[1]) });
    const snapList = el('ul', { className: 'studio-mini-list' });
    const renderSnaps = () => snapList.replaceChildren(...e.snaps.map((s, i) => el('li', {}, [
      el('span', { textContent: `${s.shape}, ${s.side} hand, ${s.from.toFixed(2)}–${s.to.toFixed(2)} s ` }),
      el('button', { type: 'button', className: 'btn btn-ghost btn-sm', textContent: 'Remove', onclick: () => { e.snaps.splice(i, 1); renderSnaps(); changed('snap removed'); } }),
    ])));
    renderSnaps();
    const shapeName = el('input', { className: 'text-input', id: 'ed-shape-name', placeholder: 'e.g. USL flat O', maxLength: 40 });
    const saveHand = handSel('ed-save-hand');
    const snapCard = el('div', { className: 'card rec-card' }, [
      el('h3', { className: 't-title-md', textContent: 'Handshape snap' }),
      el('p', { className: 't-body-md muted', textContent: 'Replaces only the finger bones in the chosen time range, easing in and out. The arm path never changes.' }),
      el('div', { className: 'studio-grid' }, [
        el('label', { className: 'set-label-strong', htmlFor: 'ed-snap-hand', textContent: 'Hand' }), snapHand,
        el('label', { className: 'set-label-strong', htmlFor: 'ed-snap-shape', textContent: 'Handshape' }), shapeSel,
        el('label', { className: 'set-label-strong', htmlFor: 'ed-snap-from', textContent: 'From (s)' }), from,
        el('label', { className: 'set-label-strong', htmlFor: 'ed-snap-to', textContent: 'To (s)' }), to,
      ]),
      el('div', { className: 'btn-row' }, [
        el('button', { type: 'button', className: 'btn btn-tonal btn-sm', textContent: 'Range from scrubber: start here', onclick: () => { from.value = String(r3(Number(scrub.value))); } }),
        el('button', { type: 'button', className: 'btn btn-tonal btn-sm', textContent: 'End here', onclick: () => { to.value = String(r3(Number(scrub.value))); } }),
        el('button', { type: 'button', className: 'btn btn-primary btn-sm', textContent: 'Snap', onclick: () => {
          const a = Number(from.value), b = Number(to.value);
          if (!(b > a)) { status.textContent = 'The "To" time must be after "From".'; return; }
          e.snaps.push({ side: snapHand.value, from: a, to: b, shape: shapeSel.value, bones: shapes[shapeSel.value] });
          renderSnaps(); changed('handshape snap');
        } }),
      ]),
      snapList,
      el('h4', { className: 't-title-sm', textContent: 'Save current hand as handshape' }),
      el('div', { className: 'studio-grid' }, [
        el('label', { className: 'set-label-strong', htmlFor: 'ed-shape-name', textContent: 'Name' }), shapeName,
        el('label', { className: 'set-label-strong', htmlFor: 'ed-save-hand', textContent: 'Hand' }), saveHand,
      ]),
      el('button', { type: 'button', className: 'btn btn-tonal btn-sm', textContent: 'Save handshape', onclick: async () => {
        const name = shapeName.value.trim();
        if (!name) { status.textContent = 'Give the handshape a name.'; return; }
        const p = sampleMotion(take.motion, preview?.t || 0);
        const bones = captureShape(p.quats, saveHand.value);
        if (!Object.keys(bones).length) { status.textContent = 'This motion has no finger data for that hand.'; return; }
        await saveShape(name, bones);
        shapes[name] = bones;
        shapeSel.append(el('option', { value: name, textContent: name }));
        status.textContent = `Saved handshape "${name}" on this laptop.`;
      } }),
    ]);

    // Fix a frame
    const fixHand = handSel('ed-fix-hand');
    const fixVals = { wx: 0, wy: 0, wz: 0, el: 0 };
    const fixRange = (id, label, key) => {
      const input = el('input', { type: 'range', className: 'range', id, min: -30, max: 30, step: 1, value: 0 });
      const out = el('output', { className: 'set-value', htmlFor: id, textContent: '0°' });
      input.addEventListener('input', () => { fixVals[key] = Number(input.value); out.textContent = `${input.value}°`; });
      return el('div', { className: 'set-field' }, [el('div', { className: 'set-range-head' }, [el('label', { className: 'set-label-strong', htmlFor: id, textContent: label }), out]), input]);
    };
    const fixList = el('ul', { className: 'studio-mini-list' });
    const renderFixes = () => fixList.replaceChildren(...e.fixes.map((f, i) => el('li', {}, [
      el('span', { textContent: `${f.side} ${f.bone === 'Hand' ? 'wrist' : 'elbow'} at ${f.t.toFixed(2)} s: ${f.euler.join('°, ')}° ` }),
      el('button', { type: 'button', className: 'btn btn-ghost btn-sm', textContent: 'Remove', onclick: () => { e.fixes.splice(i, 1); renderFixes(); changed('fix removed'); } }),
    ])));
    renderFixes();
    const fixCard = el('div', { className: 'card rec-card' }, [
      el('h3', { className: 't-title-md', textContent: 'Fix a frame' }),
      el('p', { className: 't-body-md muted', textContent: 'Move the scrubber to the frame, adjust, then Apply. The change eases over the frames around it (±0.2 s).' }),
      el('div', { className: 'studio-grid' }, [el('label', { className: 'set-label-strong', htmlFor: 'ed-fix-hand', textContent: 'Side' }), fixHand]),
      fixRange('ed-fix-wx', 'Wrist turn (X)', 'wx'), fixRange('ed-fix-wy', 'Wrist side (Y)', 'wy'), fixRange('ed-fix-wz', 'Wrist bend (Z)', 'wz'), fixRange('ed-fix-el', 'Elbow bend', 'el'),
      el('button', { type: 'button', className: 'btn btn-primary btn-sm', textContent: 'Apply at this frame', onclick: () => {
        const t = Number(scrub.value), side = fixHand.value;
        if (fixVals.wx || fixVals.wy || fixVals.wz) e.fixes.push({ t, side, bone: 'Hand', euler: [fixVals.wx, fixVals.wy, fixVals.wz] });
        if (fixVals.el) e.fixes.push({ t, side, bone: 'LowerArm', euler: [0, (side === 'left' ? -1 : 1) * fixVals.el, 0] });
        renderFixes(); changed('frame fix');
      } }),
      fixList,
    ]);

    // Expression lanes
    const lanes = el('div', { className: 'studio-lanes' });
    function renderLanes() {
      const names = Object.keys(take.motion.expressions);
      lanes.replaceChildren(...(names.length ? names.map((n) => {
        const c = el('canvas', { className: 'studio-lane', width: 300, height: 36, role: 'img', 'aria-label': `${n} over time` });
        const w = take.motion.expressions[n];
        const ctx = c.getContext('2d');
        ctx.strokeStyle = '#F4771A'; ctx.lineWidth = 2; ctx.beginPath();
        w.forEach((v, i) => { const x = (i / Math.max(1, w.length - 1)) * 300, y = 34 - v * 32; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
        ctx.stroke();
        return el('div', { className: 'studio-lane-row' }, [
          el('span', { className: 't-label-lg', textContent: n }), c,
          range(`ed-gain-${n}`, `Strength of ${n}`, 0, 2, 0.1, e.exprGain[n] ?? 1, (v) => `${Math.round(v * 100)}%`, (v) => { e.exprGain[n] = v; changed('expression strength').then(renderLanes); }),
        ]);
      }) : [el('p', { className: 't-body-md muted', textContent: 'No facial expressions in this take (the face was not tracked, or the avatar has none of the tracked expressions).' })]));
    }
    renderLanes();
    const faceCard = el('div', { className: 'card rec-card' }, [el('h3', { className: 't-title-md', textContent: 'Face' }), lanes]);

    // Review
    const revInput = el('input', { className: 'text-input', id: 'ed-reviewer', value: reviewer, placeholder: 'R01', maxLength: 4, autocomplete: 'off' });
    revInput.addEventListener('input', () => { reviewer = revInput.value.trim().toUpperCase(); });
    const notes = el('input', { className: 'text-input', id: 'ed-notes', placeholder: 'What is wrong (for Reject)', maxLength: 200 });
    const revState = el('p', { className: 't-title-md', 'aria-live': 'polite' });
    function reviewState() {
      const r = take.review;
      revState.textContent = r.status === 'approved' ? `Approved by ${r.reviewer} on ${r.date.slice(0, 10)}` : r.status === 'rejected' ? `Rejected by ${r.reviewer}: ${r.notes}` : 'Draft: not reviewed yet';
    }
    reviewState();
    async function review(status) {
      if (!REVIEWER_CODE.test(reviewer)) { revState.textContent = 'Enter your reviewer code first (R01, R02…).'; revInput.focus(); return; }
      if (status === 'approved' && reviewer.slice(1) === take.signer.slice(1) && !testingMode()) {
        revState.textContent = `${reviewer} signed this take as ${take.signer}: another Deaf reviewer must approve it (or turn on testing mode in Train model).`;
        return;
      }
      if (status === 'rejected' && !notes.value.trim()) { revState.textContent = 'Write a short note saying what is wrong.'; notes.focus(); return; }
      take.review = { status, reviewer, date: new Date().toISOString(), notes: status === 'rejected' ? notes.value.trim() : '' };
      await rebuild(take, { keepReview: true });
      reviewState();
      refreshTakes();
    }
    const reviewCard = el('div', { className: 'card rec-card' }, [
      el('h3', { className: 't-title-md', textContent: 'Review (Deaf reviewer)' }),
      el('p', { className: 't-body-md muted', textContent: 'Watch the avatar at normal speed and Slow, from the front and the 3/4 view. Only approved signs are shown to patients.' }),
      revState,
      el('div', { className: 'studio-grid' }, [
        el('label', { className: 'set-label-strong', htmlFor: 'ed-reviewer', textContent: 'Reviewer code' }), revInput,
        el('label', { className: 'set-label-strong', htmlFor: 'ed-notes', textContent: 'Note' }), notes,
      ]),
      el('div', { className: 'btn-row' }, [
        el('button', { type: 'button', className: 'btn btn-primary', id: 'ed-approve', onclick: () => review('approved') }, [icon('check'), el('span', { textContent: 'Approve' })]),
        el('button', { type: 'button', className: 'btn btn-tonal', id: 'ed-reject', onclick: () => review('rejected') }, [el('span', { textContent: 'Reject with note' })]),
      ]),
    ]);

    work.replaceChildren(el('div', { className: 'studio-editor' }, [
      el('div', { className: 'studio-editor-main' }, [
        el('div', { className: 'card rec-card' }, [
          el('h2', { className: 't-title-lg', textContent: `Edit take · ${take.signer} · ${new Date(take.createdAt).toLocaleString()}` }),
          stage.box,
          el('div', { className: 'set-range-head' }, [el('label', { className: 'set-label-strong', htmlFor: 'ed-scrub', textContent: 'Time' }), timeOut]),
          scrub,
          el('div', { className: 'btn-row' }, [stepBtn(-1, 'Back one frame'), playBtn, stepBtn(1, 'Forward one frame'), slowBtn, viewSel]),
          status,
          el('button', { type: 'button', className: 'btn btn-ghost btn-sm', textContent: 'Close editor', onclick: () => { stopAll(); work.replaceChildren(); } }),
        ]),
        reviewCard,
      ]),
      el('div', { className: 'studio-editor-side' }, [cleanUp, snapCard, fixCard, faceCard]),
    ]));
    await stage.ready.catch(() => {});
    stage.attach();
    stage.setView(0);
    startPreview(take.motion, onTime);
    showAt(toMotion(e.hold[0]));
  }

  /* ------------------------------------------------------------ leave */

  function stopAll() {
    stopPreview();
    camera?.stop();
    camera = null;
    stage?.setView(0);
  }

  window.addEventListener('pagehide', stopAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden && location.hash.startsWith('#studio')) stopAll(); });
  return { enter, leave: stopAll };
}
