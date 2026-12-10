// The sign recogniser: a small 1-D convolutional network over 32 frames of landmark features.
//
//   conv1d 32 (k3, ReLU) → batch norm → conv1d 64 (k3, ReLU) → batch norm →
//   global average pooling → dropout 0.3 → softmax over the trained signs
//   (the conv1d layers are built as frame windows + dense, see conv1d3 below)
//
// Trained in the browser on the staff laptop from the recorded samples (js/ml/store.js).
// The model is saved in IndexedDB; the one before it is kept for "Roll back". A model can be
// exported as files and shipped in assets/models/usl/ for other devices.
//
// Load order when recognising: this device's model, then the shipped one, then none.
import { loadTF } from './tf.js';
import * as store from './store.js';
import { FEATURE_SPEC, normaliseRaw, sequenceFeatures, augmentNorm, rng } from '../vision/features.js';
import { APP_VERSION } from '../version.js';

export const TRAIN = {
  maxEpochs: 60,
  batchSize: 32,
  patience: 8,          // early stopping: epochs without a better validation loss
  learningRate: 1e-3,
  dropout: 0.3,
  augmentCopies: 3,     // extra changed copies of each training sample (plus one mirrored copy)
  maxExamples: 6000,    // cap on training examples (memory); copies are reduced to fit
  valShare: 0.2,        // random split when there is only one signer
  minPerClass: 3,       // a sign needs at least this many samples to be trained at all
  seed: 7,
};

const NAME = 'echosign-usl';
const URL_CURRENT = `indexeddb://${NAME}`;
const URL_PREV = `indexeddb://${NAME}-prev`;
const URL_TMP = `indexeddb://${NAME}-tmp`;
export const SHIPPED = { flag: './assets/models/usl/shipped.json', model: `./assets/models/usl/${NAME}.json`, meta: `./assets/models/usl/${NAME}.meta.json` };

/** The shipped model's metadata, or null. shipped.json (written by tools/list-assets.sh) says if there is one. */
async function shippedMeta() {
  try {
    const flag = await fetch(SHIPPED.flag);
    if (!flag.ok || !(await flag.json()).shipped) return null;
    const res = await fetch(SHIPPED.meta);
    return res.ok ? checkMeta(await res.json()) : null;
  } catch {
    return null;
  }
}

/* ---------------------------------------------------------------- Building */

/**
 * A 1-D convolution with kernel 3 and "same" padding, written as: each frame side by side with
 * the frames before and after it (zeros at the ends), then a dense layer over that window.
 * This is exactly the same maths as tf.layers.conv1d, but trains about 50 times faster on
 * laptops without a graphics card (TensorFlow.js's processor version of the conv1d training
 * step is very slow), and uses only standard layers, so models save and load normally.
 */
function conv1d3(tf, x, frames, channels, filters) {
  const r = tf.layers.reshape({ targetShape: [frames, 1, channels] }).apply(x);
  const p = tf.layers.zeroPadding2d({ padding: [[1, 1], [0, 0]] }).apply(r);
  const before = tf.layers.cropping2D({ cropping: [[0, 2], [0, 0]] }).apply(p);
  const now = tf.layers.cropping2D({ cropping: [[1, 1], [0, 0]] }).apply(p);
  const after = tf.layers.cropping2D({ cropping: [[2, 0], [0, 0]] }).apply(p);
  const win = tf.layers.concatenate({ axis: -1 }).apply([before, now, after]);
  const flat = tf.layers.reshape({ targetShape: [frames, 3 * channels] }).apply(win);
  return tf.layers.dense({ units: filters, activation: 'relu' }).apply(flat);
}

export function buildModel(tf, numClasses) {
  const { frames, perFrame } = FEATURE_SPEC;
  const input = tf.input({ shape: [frames, perFrame] });
  let x = conv1d3(tf, input, frames, perFrame, 32);
  x = tf.layers.batchNormalization({ momentum: 0.9 }).apply(x);
  x = conv1d3(tf, x, frames, 32, 64);
  x = tf.layers.batchNormalization({ momentum: 0.9 }).apply(x);
  x = tf.layers.globalAveragePooling1d().apply(x);
  x = tf.layers.dropout({ rate: TRAIN.dropout }).apply(x);
  const output = tf.layers.dense({ units: numClasses, activation: 'softmax' }).apply(x);
  const m = tf.model({ inputs: input, outputs: output });
  m.compile({ optimizer: tf.train.adam(TRAIN.learningRate), loss: 'categoricalCrossentropy', metrics: ['accuracy'] });
  return m;
}

/* ---------------------------------------------------------------- Data */

/** Which signs can be trained, and which samples are too few. */
export function trainableClasses(samples) {
  const by = {};
  for (const s of samples) (by[s.gloss] ||= []).push(s);
  const classes = Object.keys(by).filter((g) => by[g].length >= TRAIN.minPerClass).sort();
  const skipped = Object.keys(by).filter((g) => by[g].length < TRAIN.minPerClass).sort();
  return { classes, skipped, by };
}

/**
 * Validation split. With 2+ signers whole signers are held out (the honest test: can it read
 * someone it never saw?). With one signer, a random 20% of each sign.
 */
export function splitSamples(samples, seed = TRAIN.seed) {
  const r = rng(seed);
  const signers = [...new Set(samples.map((s) => s.signer))].sort();
  if (signers.length >= 2) {
    const shuffled = [...signers].sort(() => r() - 0.5);
    const nVal = Math.max(1, Math.round(signers.length * TRAIN.valShare));
    const val = new Set(shuffled.slice(0, nVal));
    return { mode: 'signer', valSigners: [...val].sort(), train: samples.filter((s) => !val.has(s.signer)), val: samples.filter((s) => val.has(s.signer)) };
  }
  const train = [], val = [];
  const by = {};
  for (const s of samples) (by[s.gloss] ||= []).push(s);
  for (const list of Object.values(by)) {
    const l = [...list].sort(() => r() - 0.5);
    const nVal = l.length >= 3 ? Math.max(1, Math.round(l.length * TRAIN.valShare)) : 0;
    val.push(...l.slice(0, nVal));
    train.push(...l.slice(nVal));
  }
  return { mode: val.length ? 'random' : 'none', valSigners: [], train, val };
}

/** Samples → { x: Float32Array (n × frames × perFrame), y: Int32Array labels, n }. */
export function makeExamples(samples, classes, { augment = false, seed = TRAIN.seed } = {}) {
  const r = rng(seed);
  const size = FEATURE_SPEC.frames * FEATURE_SPEC.perFrame;
  const index = new Map(classes.map((g, i) => [g, i]));
  const use = samples.filter((s) => index.has(s.gloss));
  let copies = augment ? TRAIN.augmentCopies : 0;
  const per = () => 1 + (augment ? 1 : 0) + copies;
  while (copies > 0 && use.length * per() > TRAIN.maxExamples) copies--;
  const n = use.length * per();
  const x = new Float32Array(n * size);
  const y = new Int32Array(n);
  let k = 0;
  const push = (feat, label) => { x.set(feat, k * size); y[k] = label; k++; };
  for (const s of use) {
    const nfs = normaliseRaw(s.frames, s.aspect || 4 / 3);
    const label = index.get(s.gloss);
    push(sequenceFeatures(nfs), label);
    if (!augment) continue;
    push(sequenceFeatures(nfs, { mirror: true }), label);
    for (let c = 0; c < copies; c++) push(sequenceFeatures(augmentNorm(nfs, r), { mirror: r() < 0.5 }), label);
  }
  return { x, y, n };
}

/* ---------------------------------------------------------------- Training */

/**
 * Train on the samples. Callbacks: onStatus(text), onEpoch({epoch, epochs, loss, acc, valLoss, valAcc}).
 * control.stop = true stops after the current batch. Returns { model, meta } or null if stopped.
 */
export async function train(samples, { onStatus = () => {}, onEpoch = () => {}, control = {} } = {}) {
  const tf = await loadTF();
  const { classes, skipped } = trainableClasses(samples);
  if (classes.length < 2) throw new Error(`At least 2 signs need ${TRAIN.minPerClass} or more samples each.`);
  const used = samples.filter((s) => classes.includes(s.gloss));
  const split = splitSamples(used);

  onStatus('Preparing the samples…');
  await tf.nextFrame();
  const tr = makeExamples(split.train, classes, { augment: true });
  const va = makeExamples(split.val, classes);
  const { frames, perFrame } = FEATURE_SPEC;
  const xs = tf.tensor3d(tr.x, [tr.n, frames, perFrame]);
  const ys = tf.oneHot(tf.tensor1d(tr.y, 'int32'), classes.length).toFloat();
  const hasVal = va.n > 0;
  const vx = hasVal ? tf.tensor3d(va.x, [va.n, frames, perFrame]) : null;
  const vy = hasVal ? tf.oneHot(tf.tensor1d(va.y, 'int32'), classes.length).toFloat() : null;

  const model = buildModel(tf, classes.length);
  let best = { loss: Infinity, weights: null, epoch: 0 };
  let stopped = false;
  let lastEpoch = 0;

  onStatus(`Training on ${tr.n} examples (${split.train.length} samples with changed copies)…`);
  try {
    await model.fit(xs, ys, {
      epochs: TRAIN.maxEpochs,
      batchSize: TRAIN.batchSize,
      shuffle: true,
      validationData: hasVal ? [vx, vy] : undefined,
      callbacks: {
        onBatchEnd: async () => {
          await tf.nextFrame(); // keep the page responsive
          if (control.stop) { stopped = true; model.stopTraining = true; }
        },
        onEpochEnd: async (epoch, logs) => {
          lastEpoch = epoch + 1;
          const monitor = hasVal ? logs.val_loss : logs.loss;
          if (monitor < best.loss - 1e-4) {
            best.weights?.forEach((w) => w.dispose());
            best = { loss: monitor, weights: model.getWeights().map((w) => w.clone()), epoch: epoch + 1 };
          } else if (epoch + 1 - best.epoch >= TRAIN.patience) {
            model.stopTraining = true; // early stopping
          }
          onEpoch({ epoch: epoch + 1, epochs: TRAIN.maxEpochs, loss: logs.loss, acc: logs.acc, valLoss: logs.val_loss, valAcc: logs.val_acc });
        },
      },
    });
  } finally {
    xs.dispose(); ys.dispose();
  }
  if (stopped) {
    vx?.dispose(); vy?.dispose();
    best.weights?.forEach((w) => w.dispose());
    model.dispose();
    return null;
  }
  if (best.weights) { model.setWeights(best.weights); best.weights.forEach((w) => w.dispose()); }

  // Results on the held-out samples.
  const perClass = Object.fromEntries(classes.map((g) => [g, { n: 0, correct: 0, acc: null }]));
  const confusion = {};
  let correct = 0;
  if (hasVal) {
    const pred = tf.tidy(() => model.predict(vx).argMax(-1).dataSync());
    for (let i = 0; i < va.n; i++) {
      const t = classes[va.y[i]], p = classes[pred[i]];
      perClass[t].n++;
      if (t === p) { perClass[t].correct++; correct++; } else confusion[`${t}>${p}`] = (confusion[`${t}>${p}`] || 0) + 1;
    }
    for (const c of Object.values(perClass)) c.acc = c.n ? c.correct / c.n : null;
    vx.dispose(); vy.dispose();
  }

  const counts = {};
  for (const s of used) { (counts[s.gloss] ||= { samples: 0, signers: new Set() }); counts[s.gloss].samples++; counts[s.gloss].signers.add(s.signer); }
  const signers = [...new Set(used.map((s) => s.signer))].sort();
  const meta = {
    classes,
    featureSpec: FEATURE_SPEC,
    trainedAt: new Date().toISOString(),
    appVersion: APP_VERSION,
    samples: used.length,
    signers,
    perSign: Object.fromEntries(classes.map((g) => [g, { samples: counts[g].samples, signers: counts[g].signers.size }])),
    skipped,
    validation: { mode: split.mode, signers: split.valSigners, n: va.n, accuracy: hasVal ? correct / va.n : null },
    perClass,
    confusion: Object.entries(confusion).map(([k, count]) => { const [t, p] = k.split('>'); return { true: t, predicted: p, count }; }).sort((a, b) => b.count - a.count),
    epochs: lastEpoch,
    bestEpoch: best.epoch,
  };
  return { model, meta };
}

/* ---------------------------------------------------------------- Storage */

async function idbModels(tf) {
  try { return await tf.io.listModels(); } catch { return {}; }
}

/** Save as the current model; the previous current one becomes "previous" (for Roll back). */
export async function saveModel(model, meta) {
  const tf = await loadTF();
  const have = await idbModels(tf);
  const cur = await store.get('modelMeta', 'current');
  if (have[URL_CURRENT] && cur) {
    await tf.io.copyModel(URL_CURRENT, URL_PREV);
    await store.put('modelMeta', { ...cur, key: 'prev' });
  }
  await model.save(URL_CURRENT);
  await store.put('modelMeta', { ...meta, key: 'current' });
  forgetModel();
}

/** Swap the current and previous models. */
export async function rollBack() {
  const tf = await loadTF();
  const have = await idbModels(tf);
  const prev = await store.get('modelMeta', 'prev');
  if (!have[URL_PREV] || !prev) throw new Error('There is no earlier model to go back to.');
  const cur = await store.get('modelMeta', 'current');
  await tf.io.copyModel(URL_CURRENT, URL_TMP);
  await tf.io.copyModel(URL_PREV, URL_CURRENT);
  await tf.io.copyModel(URL_TMP, URL_PREV);
  await tf.io.removeModel(URL_TMP);
  await store.put('modelMeta', { ...prev, key: 'current' });
  if (cur) await store.put('modelMeta', { ...cur, key: 'prev' });
  cache = null;
}

/** { current, prev } metadata of the models on this device (or null). */
export async function deviceModels() {
  const [current, prev] = await Promise.all([store.get('modelMeta', 'current'), store.get('modelMeta', 'prev')]);
  return { current: current || null, prev: prev || null };
}

/** Download the current model as files: echosign-usl.json, echosign-usl.weights.bin, echosign-usl.meta.json. */
export async function exportModel() {
  const tf = await loadTF();
  const meta = await store.get('modelMeta', 'current');
  if (!meta) throw new Error('There is no trained model on this device yet.');
  const model = await tf.loadLayersModel(URL_CURRENT);
  await model.save(tf.io.browserDownloads(NAME));
  model.dispose();
  const { key, ...plain } = meta;
  store.download(JSON.stringify(plain, null, 1), `${NAME}.meta.json`);
}

export function checkMeta(meta) {
  if (!meta || !Array.isArray(meta.classes) || meta.classes.length < 2) throw new Error('The model information file is not valid.');
  if (meta.featureSpec?.version !== FEATURE_SPEC.version || meta.featureSpec?.perFrame !== FEATURE_SPEC.perFrame || meta.featureSpec?.frames !== FEATURE_SPEC.frames) {
    throw new Error('This model was made for a different version of EchoSign and cannot be used.');
  }
  return meta;
}

/** Import from the three exported files (any order). Becomes the current model. */
export async function importModel(fileList) {
  const tf = await loadTF();
  const files = [...fileList];
  const json = files.find((f) => f.name.endsWith('.json') && !f.name.endsWith('.meta.json'));
  const bin = files.filter((f) => f.name.endsWith('.bin'));
  const metaFile = files.find((f) => f.name.endsWith('.meta.json'));
  if (!json || !bin.length || !metaFile) throw new Error('Choose all three model files: .json, .weights.bin and .meta.json.');
  let meta;
  try { meta = JSON.parse(await metaFile.text()); } catch { throw new Error('The model information file could not be read.'); }
  checkMeta(meta);
  const model = await tf.loadLayersModel(tf.io.browserFiles([json, ...bin]));
  const out = model.outputs[0].shape[1];
  if (out !== meta.classes.length) { model.dispose(); throw new Error('The model files do not belong together.'); }
  await saveModel(model, { ...meta, importedAt: new Date().toISOString() });
  model.dispose();
  cache = null;
  return meta;
}

/* ---------------------------------------------------------------- Loading for recognition */

let cache = null; // { model, meta, source } or { none: true }

/** The model to recognise with: this device's, else the shipped one, else null. */
export async function activeModel({ reload = false } = {}) {
  if (cache && !reload) return cache.none ? null : cache;
  cache?.model?.dispose();
  cache = null;
  const tf = await loadTF();
  try {
    const meta = await store.get('modelMeta', 'current');
    const have = await idbModels(tf);
    if (meta && have[URL_CURRENT]) {
      checkMeta(meta);
      cache = { model: await tf.loadLayersModel(URL_CURRENT), meta, source: 'device' };
      return cache;
    }
  } catch { /* fall through to the shipped model */ }
  try {
    const meta = await shippedMeta();
    if (meta) {
      cache = { model: await tf.loadLayersModel(SHIPPED.model), meta, source: 'shipped' };
      return cache;
    }
  } catch { /* no usable shipped model */ }
  cache = { none: true };
  return null;
}

/** Without loading TensorFlow: is there any model at all (device or shipped)? meta or null. */
export async function modelInfo() {
  try {
    const meta = await store.get('modelMeta', 'current');
    if (meta) return { meta, source: 'device' };
  } catch { /* no IndexedDB */ }
  const meta = await shippedMeta();
  if (meta) return { meta, source: 'shipped' };
  return null;
}

export function forgetModel() { cache?.model?.dispose(); cache = null; }

/** Class probabilities for one 32 × perFrame feature array. */
export function predict(tf, model, features) {
  return tf.tidy(() => Array.from(model.predict(tf.tensor3d(features, [1, FEATURE_SPEC.frames, FEATURE_SPEC.perFrame])).dataSync()));
}
