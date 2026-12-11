// Hand and upper-body tracking with MediaPipe Tasks Vision (bundled in vendor/mediapipe/).
//
// Privacy: camera frames are only read in this tab, to compute landmark numbers. No frame,
// picture or video is stored or sent anywhere. The brightness check reads a tiny 32×24 copy
// of the frame and throws it away.
//
//   const tracker = new Tracker({ video, canvas, onFrame, onState });
//   await tracker.start();   // asks for the camera, loads the models (with progress)
//   tracker.stop();          // stops every camera track at once
//
// States passed to onState({ state, ... }):
//   loading {progress 0..1}  preview (camera picture showing, models still loading)
//   ready  denied  no-camera  busy  unsupported  error {message}
//
// Each frame passed to onFrame(frame):
//   { t, aspect, hands: { left, right }, pose, framing }   (aspect = video width / height)
//   left/right: the signer's own left/right hand (not screen side), or null:
//               { points: [{x,y,z}×21] (image coords 0..1), score }
//   pose: { nose, leftShoulder, rightShoulder, leftElbow, rightElbow, leftWrist, rightWrist,
//           leftHip, rightHip } each {x,y,z,visibility}, or null when no person is seen
//   framing: { ok, light, distance, shoulders, hands, hints: [{ id, text, ok }] }

const VENDOR = new URL('../../vendor/mediapipe/', import.meta.url);
const FILES = {
  bundle: new URL('vision_bundle.mjs', VENDOR).href,
  wasmLoader: new URL('wasm/vision_wasm_internal.js', VENDOR).href,
  wasmBinary: new URL('wasm/vision_wasm_internal.wasm', VENDOR).href,
  hand: new URL('hand_landmarker.task', VENDOR).href,
  pose: new URL('pose_landmarker_lite.task', VENDOR).href,
  // Sign studio only: more accurate pose, and the face (head turn and facial expressions).
  poseFull: new URL('pose_landmarker_full.task', VENDOR).href,
  face: new URL('face_landmarker.task', VENDOR).href,
};

/** Tuning in one place. */
export const VISION = {
  width: 640,
  height: 480,
  maxFps: 20,
  // Framing, from the pose. Shoulder width is a fraction of the frame width.
  shoulderMin: 0.18,          // smaller: "Come closer"
  shoulderMax: 0.55,          // larger: "Step back"
  shoulderVisible: 0.5,       // pose visibility needed to count a shoulder as seen
  edge: 0.02,                 // shoulders this close to the frame edge count as cut off
  darkBelow: 60,              // mean brightness 0..255 below this: "More light please"
  lightEveryMs: 500,
  slowGpuMs: 120,             // GPU frames slower than this (median of 8): switch to the processor
  // Fast mode (Settings, on by default) for the Sign studio and "Avatar copies me":
  fastWidth: 640,
  fastHeight: 360,
  faceOffBelowFps: 10,        // face tracking stops when tracking falls below this…
  faceOnAboveFps: 18,         // …and comes back only above this (no flip-flopping)
  faceCheckFrames: 15,        // frames to wait after a change before judging the speed again
  // Sign studio / live mirror: the avatar shares the graphics chip with tracking, so tracking on
  // the processor can be faster there. Below this rate on the graphics chip, try the processor
  // for a while and keep whichever is faster.
  tryCpuBelowFps: 8,
  abFrames: 30,
};

// Pose landmark indices (MediaPipe BlazePose, the person's own left/right).
const P = { nose: 0, leftShoulder: 11, rightShoulder: 12, leftElbow: 13, rightElbow: 14, leftWrist: 15, rightWrist: 16, leftHip: 23, rightHip: 24 };

export const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],          // thumb
  [0, 5], [5, 6], [6, 7], [7, 8],          // index
  [5, 9], [9, 10], [10, 11], [11, 12],     // middle
  [9, 13], [13, 14], [14, 15], [15, 16],   // ring
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20], // little + palm
];

/** Can this browser run tracking at all? (Camera API, secure page, WebAssembly with SIMD.) */
export function visionSupport() {
  if (!window.isSecureContext) return { ok: false, reason: 'The camera only works on a secure (https) page.' };
  if (!navigator.mediaDevices?.getUserMedia) return { ok: false, reason: 'This browser cannot use a camera.' };
  if (typeof WebAssembly !== 'object' || !simdSupported()) {
    return { ok: false, reason: 'This browser is too old for sign tracking. Use a recent Chrome or Edge.' };
  }
  return { ok: true };
}

function simdSupported() {
  // Smallest module using a v128 instruction; validates only where WebAssembly SIMD exists.
  try {
    return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
  } catch {
    return false;
  }
}

/* ---------------------------------------------------------------- Model loading (once per page) */

let loading = null;      // Promise<{ hands, pose, delegate }>
let downloaded = null;   // Promise<{ vision, fileset, hand, pose }> (files, fetched once)
let cpuModels = null;    // Promise<{ hands, pose, delegate: 'CPU' }>
const progressListeners = new Set();
let lastProgress = 0;

/** Download with progress reports. Returns the bytes. */
async function fetchBytes(url, onBytes) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url.split('/').pop()} (${res.status})`);
  if (!res.body) { const b = new Uint8Array(await res.arrayBuffer()); onBytes(b.length); return b; }
  const reader = res.body.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    size += value.length;
    onBytes(value.length);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// Approximate sizes, only to turn bytes into a progress fraction.
const EXPECTED_BYTES = 9_574_032 + 7_819_105 + 5_777_746 + 350_000;

/**
 * MediaPipe's WebAssembly prints its own info/warning log lines to the console (some through
 * console.error, e.g. "INFO: Created TensorFlow Lite XNNPACK delegate for CPU."). Drop only
 * those routine lines; real errors (glog "E…" lines and everything else) still get through.
 */
let consoleQuiet = false;
function quietMediaPipeLogs() {
  if (consoleQuiet) return;
  consoleQuiet = true;
  const routine = /^(?:[IW]\d{4} \d|INFO: |Graph successfully started running)/;
  for (const level of ['log', 'info', 'warn', 'error']) {
    const original = console[level].bind(console);
    console[level] = (...args) => {
      if (typeof args[0] === 'string' && routine.test(args[0])) return;
      original(...args);
    };
  }
}

function download() {
  quietMediaPipeLogs();
  if (!downloaded) {
    let got = 0;
    const report = (n) => {
      got += n;
      lastProgress = Math.min(0.99, got / EXPECTED_BYTES);
      for (const fn of progressListeners) fn(lastProgress);
    };
    downloaded = Promise.all([
      import(FILES.bundle),
      fetchBytes(FILES.wasmBinary, report),
      fetchBytes(FILES.hand, report),
      fetchBytes(FILES.pose, report),
    ]).then(([vision, wasm, hand, pose]) => {
      // Hand the downloaded WASM to MediaPipe as a blob URL, so it is not downloaded twice.
      const wasmUrl = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
      return { vision, fileset: { wasmLoaderPath: FILES.wasmLoader, wasmBinaryPath: wasmUrl }, hand, pose };
    }).catch((err) => { downloaded = null; throw err; });
  }
  return downloaded;
}

async function makeModels(delegate, studio = false, fullPose = true) {
  const { vision, fileset, hand } = await download();
  let { pose } = await download();
  let face = null;
  if (studio) {
    // Fast mode keeps the lite pose model (about 2-3× quicker than the full one).
    const [full, faceBytes] = await Promise.all([fullPose ? fetchBytes(FILES.poseFull, () => {}) : null, fetchBytes(FILES.face, () => {})]);
    if (full) pose = full;
    face = await vision.FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetBuffer: faceBytes, delegate },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
    });
  }
  // MediaPipe may keep the buffers, so give each model its own copy.
  const hands = await vision.HandLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetBuffer: hand.slice(), delegate },
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  const poseLm = await vision.PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetBuffer: pose.slice(), delegate },
    runningMode: 'VIDEO',
    numPoses: 1,
  });
  return { hands, pose: poseLm, face, delegate, studio };
}

/*
 * Sign studio models (pose + hands + face), loaded only when the studio or live mirror opens.
 * fast: the lite pose model (Fast mode); otherwise the full, more accurate one.
 */
const studioLoading = {};   // 'fast' | 'full' -> Promise
const studioCpu = {};
export function loadStudioVision(onProgress, fast = true) {
  const key = fast ? 'fast' : 'full';
  if (onProgress) { progressListeners.add(onProgress); onProgress(lastProgress); }
  if (!studioLoading[key]) {
    studioLoading[key] = makeModels('GPU', true, !fast).catch(() => studioCpuVision(fast))
      .then((m) => { lastProgress = 1; for (const fn of progressListeners) fn(1); return m; })
      .catch((err) => { delete studioLoading[key]; throw err; });
  }
  return studioLoading[key].finally(() => { if (onProgress) progressListeners.delete(onProgress); });
}
function studioCpuVision(fast) {
  const key = fast ? 'fast' : 'full';
  if (!studioCpu[key]) studioCpu[key] = makeModels('CPU', true, !fast).catch((err) => { delete studioCpu[key]; throw err; });
  return studioCpu[key];
}

/**
 * Track one picture (a video element at its current time). ts must strictly increase per model
 * set. Returns { hands, pose, world, face } (see the top of this file; world and face below).
 *   world: { pose: [{x,y,z,visibility}×33] in metres (hip centre origin) or null,
 *            hands: { left, right } each [{x,y,z}×21] in metres or null }
 *   face:  { matrix: [16 numbers, column-major], blend: { name: score } } or null (studio only)
 */
export function detect(models, source, ts, { face: withFace = true } = {}) {
  const handRes = models.hands.detectForVideo(source, ts);
  const poseRes = models.pose.detectForVideo(source, ts);
  const faceRes = models.face && withFace ? models.face.detectForVideo(source, ts) : null;
  const pose = readPose(poseRes);
  const hands = readHands(handRes, pose);
  const wp = poseRes?.worldLandmarks?.[0];
  const lm = poseRes?.landmarks?.[0];
  const world = {
    pose: wp ? wp.map((p, i) => ({ x: p.x, y: p.y, z: p.z, visibility: lm?.[i]?.visibility ?? 1 })) : null,
    hands: { left: hands.left?.world || null, right: hands.right?.world || null },
  };
  for (const k of ['left', 'right']) if (hands[k]) delete hands[k].world;
  let face = null;
  if (faceRes?.facialTransformationMatrixes?.[0]) {
    face = {
      matrix: Array.from(faceRes.facialTransformationMatrixes[0].data),
      blend: Object.fromEntries((faceRes.faceBlendshapes?.[0]?.categories || []).map((c) => [c.categoryName, c.score])),
    };
  }
  return { hands, pose, world, face };
}

async function loadModels() {
  let result;
  try {
    result = await makeModels('GPU');
  } catch (err) {
    if (!downloaded) throw err; // the files themselves failed: report that
    result = await cpuVision(); // no WebGL / GPU blocked: run on the processor
  }
  lastProgress = 1;
  for (const fn of progressListeners) fn(1);
  return result;
}

/** Processor-only models, used when the GPU path fails or turns out to be slow. */
function cpuVision() {
  if (!cpuModels) cpuModels = makeModels('CPU').catch((err) => { cpuModels = null; throw err; });
  return cpuModels;
}

/**
 * Load the tracking models in the background before the camera is needed (when a staff or
 * patient screen opens), so the camera starts tracking at once. Waits for an idle moment so
 * the screen itself is not slowed. Safe to call many times.
 */
export function preloadVision({ studio = false, fast = true } = {}) {
  if (!visionSupport().ok) return;
  const go = () => (studio ? loadStudioVision(null, fast) : loadVision()).catch(() => {});
  if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 3000 }); else setTimeout(go, 1500);
}

/** Load MediaPipe once; later calls share the same models. onProgress(0..1) while loading. */
export function loadVision(onProgress) {
  if (onProgress) {
    progressListeners.add(onProgress);
    onProgress(lastProgress);
  }
  if (!loading) {
    loading = loadModels().catch((err) => { loading = null; lastProgress = 0; throw err; });
  }
  return loading.finally(() => { if (onProgress) progressListeners.delete(onProgress); });
}

/* ---------------------------------------------------------------- Tracker */

export class Tracker {
  /**
   * @param {object} o
   * @param {HTMLVideoElement} o.video     shows the camera (mirror it with CSS for display)
   * @param {HTMLCanvasElement} [o.canvas] skeleton is drawn here (mirror it the same way)
   * @param {(frame) => void} [o.onFrame]
   * @param {(s: {state: string}) => void} [o.onState]
   */
  constructor({ video, canvas = null, onFrame = () => {}, onState = () => {}, studio = false, fast = false }) {
    Object.assign(this, { video, canvas, onFrame, onState, studio, fast });
    this.faceOff = false;     // fast mode: face tracking paused because tracking got slow
    this.faceCheckAt = 0;
    this.stream = null;
    this.models = null;
    this.running = false;
    this.paused = false;
    this.raf = 0;
    this.lastT = 0;
    this.lastTs = 0;
    this.light = { value: null, at: 0 };
    this.lightCanvas = null;
    this.fps = 0;
    this.startToken = 0;
  }

  get delegate() { return this.models?.delegate || null; }

  async start() {
    const token = ++this.startToken;
    const support = visionSupport();
    if (!support.ok) { this.onState({ state: 'unsupported', message: support.reason }); return false; }

    this.onState({ state: 'loading', progress: lastProgress });
    // Ask for the camera and load the models at the same time.
    const camera = navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: 'user',
        width: { ideal: this.fast ? VISION.fastWidth : VISION.width },
        height: { ideal: this.fast ? VISION.fastHeight : VISION.height },
      },
    }).then((s) => ({ stream: s }), (err) => ({ err }));
    const onLoad = (p) => { if (token === this.startToken) this.onState({ state: 'loading', progress: p }); };
    const models = (this.studio ? loadStudioVision(onLoad, this.fast) : loadVision(onLoad))
      .then((m) => ({ m }), (err) => ({ err }));

    const cam = await camera;
    if (token !== this.startToken) { cam.stream?.getTracks().forEach((t) => t.stop()); return false; }
    if (cam.err) {
      const name = cam.err.name;
      if (name === 'NotAllowedError' || name === 'SecurityError') this.onState({ state: 'denied' });
      else if (name === 'NotFoundError' || name === 'OverconstrainedError') this.onState({ state: 'no-camera' });
      else if (name === 'NotReadableError' || name === 'AbortError') this.onState({ state: 'busy' });
      else this.onState({ state: 'error', message: cam.err.message || String(cam.err) });
      return false;
    }
    this.stream = cam.stream;
    this.video.srcObject = this.stream;
    this.video.muted = true;
    this.video.playsInline = true;
    try { await this.video.play(); } catch { /* autoplay of a muted camera is allowed; ignore */ }
    // Show the picture straight away; tracking joins in when its models are ready.
    if (token === this.startToken) this.onState({ state: 'preview', progress: lastProgress });

    const mod = await models;
    if (token !== this.startToken) {
      // Stopped (and maybe started again) while the models loaded: release only this start's
      // camera. Calling stop() here would also cut off the newer start.
      cam.stream.getTracks().forEach((t) => t.stop());
      if (this.stream === cam.stream) this.stream = null;
      return false;
    }
    if (mod.err) {
      this.stop();
      this.onState({ state: 'error', message: `Sign tracking could not start: ${mod.err.message || mod.err}` });
      return false;
    }
    // Let the first camera frame paint before tracking starts: the first detection is slow
    // (the models warm up), and it must not hold back the picture.
    if (this.video.readyState < 2) {
      await new Promise((r) => { this.video.addEventListener('loadeddata', r, { once: true }); setTimeout(r, 2000); });
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0))));
    if (token !== this.startToken) {
      cam.stream.getTracks().forEach((t) => t.stop());
      if (this.stream === cam.stream) this.stream = null;
      return false;
    }
    this.models = mod.m;
    // Fast mode: the face starts off and comes on only once tracking has room for it.
    this.faceOff = this.fast && !!this.models.face;
    this.faceCheckAt = 0;
    this.frameCount = 0;
    this.ab = this.studio && this.models.delegate === 'GPU' ? { phase: 'gpu', at: 0 } : null;
    this.running = true;
    this.paused = false;
    this.onState({ state: 'ready', delegate: this.models.delegate });
    this.loop();
    return true;
  }

  /** Stop the camera completely (light goes off) and the detection loop. */
  stop() {
    this.startToken++;
    this.running = false;
    cancelAnimationFrame(this.raf);
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    this.stream = null;
    if (this.video) { this.video.pause(); this.video.srcObject = null; }
    this.clearCanvas();
  }

  /** Keep the camera on but stop detecting (e.g. while a sign clip plays). */
  pause() { this.paused = true; this.clearCanvas(); }
  resume() { this.paused = false; }

  loop = () => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.loop);
    if (this.paused || this.video.readyState < 2) return;
    // A host can take this animation frame for its own work (e.g. drawing the avatar), so
    // tracking and drawing happen on alternate frames instead of piling into one.
    if (this.beforeTick?.()) return;
    const now = performance.now();
    if (now - this.lastT < 1000 / VISION.maxFps) return; // at most ~20 fps
    // detectForVideo is synchronous, so a slow frame simply delays the next one (frames are
    // skipped, never queued).
    const dt = now - this.lastT;
    this.lastT = now;
    this.fps = this.fps ? this.fps * 0.9 + (1000 / dt) * 0.1 : 1000 / dt;
    const ts = Math.max(this.lastTs + 1, Math.round(now)); // must strictly increase
    this.lastTs = ts;

    if (this.switching) return;
    // Fast mode: drop the face when tracking falls behind, bring it back once there is room.
    this.frameCount = (this.frameCount || 0) + 1;
    if (this.fast && this.models.face && this.frameCount - this.faceCheckAt >= VISION.faceCheckFrames) {
      if (!this.faceOff && this.fps < VISION.faceOffBelowFps) { this.faceOff = true; this.faceCheckAt = this.frameCount; }
      else if (this.faceOff && this.fps > VISION.faceOnAboveFps) { this.faceOff = false; this.faceCheckAt = this.frameCount; }
    }
    let res;
    const t0 = performance.now();
    try {
      res = detect(this.models, this.video, ts, { face: !this.faceOff });
    } catch (err) {
      this.stop();
      this.onState({ state: 'error', message: `Tracking stopped: ${err.message || err}` });
      return;
    }
    const ms = performance.now() - t0;
    this.trackMs = this.trackMs ? this.trackMs * 0.7 + ms * 0.3 : ms; // recent time per tracked frame
    this.checkSpeed(ms);
    this.compareDelegates();

    const { pose, hands, world, face } = res;
    const framing = this.framing(pose, hands, now);
    const aspect = (this.video.videoWidth || VISION.width) / (this.video.videoHeight || VISION.height);
    const frame = { t: now, aspect, hands, pose, framing, world, face };
    this.draw(frame);
    this.onFrame(frame);
  };

  /**
   * Some computers "have" WebGL only as a slow software fallback. If the GPU path takes too
   * long per frame, move to the processor (XNNPACK), which is then much faster.
   */
  checkSpeed(ms) {
    if (this.models.delegate !== 'GPU' || this.speedChecked) return;
    this.timings = (this.timings || []);
    this.timings.push(ms);
    if (this.timings.length < 8) return;
    this.speedChecked = true;
    const median = [...this.timings].sort((a, b) => a - b)[4];
    if (median <= VISION.slowGpuMs) return;
    this.switching = true;
    (this.studio ? studioCpuVision(this.fast) : cpuVision()).then((m) => {
      if (this.studio) studioLoading[this.fast ? 'fast' : 'full'] = Promise.resolve(m); else loading = Promise.resolve(m); // later trackers on this page start on the processor too
      this.models = m;
      this.switching = false;
      if (this.running) this.onState({ state: 'ready', delegate: 'CPU' });
    }, () => { this.switching = false; });
  }

  /**
   * Studio trackers: if the graphics chip is slow here, measure the processor too and keep the
   * faster one. Runs once per start.
   */
  compareDelegates() {
    const ab = this.ab;
    if (!ab || ab.phase === 'done' || this.switching) return;
    if (this.frameCount - ab.at < VISION.abFrames) return;
    const key = this.fast ? 'fast' : 'full';
    if (ab.phase === 'gpu') {
      // Already moved to the processor by checkSpeed, or fast enough: nothing to compare.
      if (this.models.delegate !== 'GPU' || this.fps >= VISION.tryCpuBelowFps) { ab.phase = 'done'; return; }
      ab.gpuFps = this.fps;
      ab.gpuModels = this.models;
      this.switching = true;
      studioCpuVision(this.fast).then((m) => {
        this.models = m; this.fps = 0; ab.phase = 'cpu'; ab.at = this.frameCount; this.switching = false;
      }, () => { ab.phase = 'done'; this.switching = false; });
    } else if (ab.phase === 'cpu') {
      ab.phase = 'done';
      if (this.fps < ab.gpuFps * 0.9) { this.models = ab.gpuModels; this.fps = ab.gpuFps; }
      else studioLoading[key] = Promise.resolve(this.models); // later starts on this page use the processor
      if (this.running) this.onState({ state: 'ready', delegate: this.models.delegate });
    }
  }

  /** Mean brightness 0..255 of the current frame, sampled twice a second. */
  brightness(now) {
    if (now - this.light.at < VISION.lightEveryMs && this.light.value !== null) return this.light.value;
    if (!this.lightCanvas) {
      this.lightCanvas = document.createElement('canvas');
      this.lightCanvas.width = 32;
      this.lightCanvas.height = 24;
    }
    const ctx = this.lightCanvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(this.video, 0, 0, 32, 24);
    const d = ctx.getImageData(0, 0, 32, 24).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    this.light = { value: sum / (d.length / 4), at: now };
    return this.light.value;
  }

  framing(pose, hands, now) {
    const value = this.brightness(now);
    const light = value >= VISION.darkBelow;
    const ls = pose?.leftShoulder, rs = pose?.rightShoulder;
    const seen = (p) => p && p.visibility >= VISION.shoulderVisible && p.x > VISION.edge && p.x < 1 - VISION.edge && p.y > VISION.edge && p.y < 1 - VISION.edge;
    const shoulders = !!(seen(ls) && seen(rs));
    let distance = 'unknown';
    if (shoulders) {
      const w = Math.abs(ls.x - rs.x);
      distance = w < VISION.shoulderMin ? 'far' : w > VISION.shoulderMax ? 'near' : 'ok';
    } else if (pose && ls && rs && ls.visibility >= VISION.shoulderVisible && rs.visibility >= VISION.shoulderVisible) {
      distance = 'near'; // both shoulders found but cut off by the frame edge
    }
    const handCount = (hands.left ? 1 : 0) + (hands.right ? 1 : 0);

    const hints = [
      light ? { id: 'light', text: 'Good light', ok: true } : { id: 'light', text: 'More light please', ok: false },
    ];
    if (!pose) hints.push({ id: 'person', text: 'Sit in front of the camera', ok: false });
    else if (distance === 'near') hints.push({ id: 'distance', text: 'Step back', ok: false });
    else if (distance === 'far') hints.push({ id: 'distance', text: 'Come closer', ok: false });
    else if (!shoulders) hints.push({ id: 'distance', text: 'Show your shoulders', ok: false });
    else hints.push({ id: 'distance', text: 'Good distance', ok: true });
    hints.push(handCount === 2
      ? { id: 'hands', text: 'Both hands in view', ok: true }
      : { id: 'hands', text: handCount === 1 ? 'One hand in view' : 'Raise your hands into view', ok: null });

    return { ok: light && shoulders && distance === 'ok', light, brightness: Math.round(value), distance, shoulders, hands: handCount, hints };
  }

  clearCanvas() {
    if (!this.canvas) return;
    this.canvas.getContext('2d').clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /** Teal skeleton: arms from the pose, full hands from the hand tracker. */
  draw({ hands, pose }) {
    const c = this.canvas;
    if (!c) return;
    const w = this.video.videoWidth || VISION.width;
    const h = this.video.videoHeight || VISION.height;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    const teal = getComputedStyle(c).getPropertyValue('--primary').trim() || '#7FCDC3';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = teal;
    ctx.fillStyle = teal;

    const line = (a, b) => { ctx.beginPath(); ctx.moveTo(a.x * w, a.y * h); ctx.lineTo(b.x * w, b.y * h); ctx.stroke(); };
    if (pose) {
      ctx.lineWidth = 5;
      ctx.globalAlpha = 0.8;
      const vis = (p) => p && p.visibility >= 0.4;
      const arm = [[pose.leftShoulder, pose.rightShoulder], [pose.leftShoulder, pose.leftElbow], [pose.leftElbow, pose.leftWrist], [pose.rightShoulder, pose.rightElbow], [pose.rightElbow, pose.rightWrist]];
      for (const [a, b] of arm) if (vis(a) && vis(b)) line(a, b);
    }
    ctx.globalAlpha = 1;
    for (const hand of [hands.left, hands.right]) {
      if (!hand) continue;
      ctx.lineWidth = 3;
      for (const [a, b] of HAND_CONNECTIONS) line(hand.points[a], hand.points[b]);
      for (const p of hand.points) { ctx.beginPath(); ctx.arc(p.x * w, p.y * h, 3.5, 0, Math.PI * 2); ctx.fill(); }
    }
  }
}

/* ---------------------------------------------------------------- Result reading */

function readPose(res) {
  const lm = res?.landmarks?.[0];
  if (!lm) return null;
  const out = {};
  for (const [name, i] of Object.entries(P)) {
    const p = lm[i];
    out[name] = { x: p.x, y: p.y, z: p.z, visibility: p.visibility ?? 1 };
  }
  return out;
}

/**
 * Sort the detected hands into the signer's own left and right hand. The pose wrists decide
 * when a person is seen (most reliable); otherwise MediaPipe's handedness label is used. Its
 * labels assume a mirrored (selfie) image and our frames are not mirrored, so they are swapped.
 */
function readHands(res, pose) {
  const found = (res?.landmarks || []).map((points, i) => ({
    points: points.map((p) => ({ x: p.x, y: p.y, z: p.z })),
    score: res.handedness?.[i]?.[0]?.score ?? 1,
    world: res.worldLandmarks?.[i]?.map((p) => ({ x: p.x, y: p.y, z: p.z })) || null,
    label: res.handedness?.[i]?.[0]?.categoryName === 'Left' ? 'right' : 'left',
  }));
  const out = { left: null, right: null };
  if (!found.length) return out;

  const lw = pose?.leftWrist, rw = pose?.rightWrist;
  if (lw && rw && lw.visibility > 0.3 && rw.visibility > 0.3) {
    const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    if (found.length === 1) {
      const wr = found[0].points[0];
      out[d(wr, lw) <= d(wr, rw) ? 'left' : 'right'] = found[0];
    } else {
      const [a, b] = found;
      const straight = d(a.points[0], lw) + d(b.points[0], rw);
      const crossed = d(a.points[0], rw) + d(b.points[0], lw);
      if (straight <= crossed) { out.left = a; out.right = b; } else { out.left = b; out.right = a; }
    }
  } else {
    for (const hnd of found) if (!out[hnd.label]) out[hnd.label] = hnd;
  }
  for (const k of ['left', 'right']) if (out[k]) out[k] = { points: out[k].points, score: out[k].score, world: out[k].world };
  return out;
}
