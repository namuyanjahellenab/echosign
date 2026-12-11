// The avatar's 3D scene: one renderer for the whole app, created once and moved between
// screens. Transparent canvas, camera framing the avatar from the top of the head to the
// waist, soft key light + ambient. It draws only when something changes: no render loop while
// the avatar holds still (and it never idles, breathes or sways).
//
//   const stage = new AvatarStage(boxElement);   // shows loading / errors / the avatar
//   await stage.ready;                           // { vrm } or throws
//   stage.setPose({ boneName: [x,y,z,w], ... }); stage.requestRender();
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { el } from '../ui.js';
import { fastMode } from '../prefs.js';
import { BONES, REQUIRED_BONES, EXPRESSIONS, restQuaternions } from './rig.js';

export const AVATAR_URL = './assets/avatar/echosign.vrm';
export const MAX_DPR = 2;
// Fast mode (Settings) draws the avatar at 1 pixel per CSS pixel: much less work on slow GPUs.
const maxDpr = () => (fastMode() ? 1 : MAX_DPR);

/* ---------------------------------------------------------------- WebGL check */

export function webglSupport() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return { ok: false, reason: 'This browser or computer cannot show 3D graphics (WebGL is off or missing).' };
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { ok: true };
  } catch {
    return { ok: false, reason: 'This browser or computer cannot show 3D graphics.' };
  }
}

/* ---------------------------------------------------------------- shared renderer and model */

let shared = null; // { renderer, scene, camera, vrm, bones, report } once loaded
let loading = null;
const progressListeners = new Set();

/** Load the renderer and avatar once for the whole app. Resolves to the shared state. */
export function loadAvatar() {
  if (loading) return loading;
  loading = (async () => {
    const support = webglSupport();
    if (!support.ok) throw Object.assign(new Error(support.reason), { code: 'webgl' });

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'default' });
    renderer.setPixelRatio(Math.min(maxDpr(), window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.className = 'avatar-canvas';
    renderer.domElement.setAttribute('aria-hidden', 'true');

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(22, 1, 0.05, 20);
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(0.8, 1.8, 2.2);
    const fill = new THREE.DirectionalLight(0xffffff, 0.6);
    fill.position.set(-1.2, 1.2, 1.5);
    scene.add(key, fill, new THREE.AmbientLight(0xffffff, 0.9));

    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));
    let gltf;
    try {
      gltf = await loader.loadAsync(AVATAR_URL, (e) => {
        const p = e.total ? e.loaded / e.total : 0;
        for (const fn of progressListeners) fn(p);
      });
    } catch (e) {
      renderer.dispose();
      const missing = /404|not found/i.test(String(e?.message || e));
      throw Object.assign(new Error(missing
        ? 'The avatar file assets/avatar/echosign.vrm is missing.'
        : `The avatar could not be loaded: ${e?.message || e}`), { code: missing ? 'missing' : 'failed' });
    }
    const vrm = gltf.userData.vrm;
    if (!vrm?.humanoid) { renderer.dispose(); throw Object.assign(new Error('assets/avatar/echosign.vrm is not a VRM avatar.'), { code: 'failed' }); }
    if (vrm.meta?.metaVersion === '0') VRMUtils.rotateVRM0(vrm); // face the camera like VRM 1.0
    VRMUtils.removeUnnecessaryVertices(gltf.scene);
    VRMUtils.combineSkeletons?.(gltf.scene);
    vrm.scene.traverse((o) => { o.frustumCulled = false; });

    // Every bone EchoSign animates must exist, fingers included.
    const bones = {};
    const missingBones = [];
    for (const name of BONES) {
      const node = vrm.humanoid.getNormalizedBoneNode(name);
      if (node) bones[name] = node; else if (REQUIRED_BONES.includes(name)) missingBones.push(name);
    }
    if (missingBones.length) {
      renderer.dispose();
      const fingers = missingBones.filter((b) => /Thumb|Index|Middle|Ring|Little/.test(b));
      throw Object.assign(new Error(fingers.length
        ? `The avatar has no finger bones (${fingers.slice(0, 3).join(', ')}…). Signing needs every finger: export the model again with finger bones.`
        : `The avatar is missing bones: ${missingBones.join(', ')}.`), { code: 'bones' });
    }

    scene.add(vrm.scene);
    const report = expressionReport(vrm);
    shared = { renderer, scene, camera, vrm, bones, report, gltf, baseRotY: vrm.scene.rotation.y };
    applyQuats(restQuaternions());
    vrm.update(0);
    frameCamera();
    return shared;
  })();
  loading.catch(() => { loading = null; }); // a later try can load again (e.g. file added)
  return loading;
}

/** Which of EchoSign's expressions the model has. */
function expressionReport(vrm) {
  const names = new Set((vrm.expressionManager?.expressions || []).map((e) => e.expressionName));
  const has = (n) => names.has(n);
  return {
    all: [...names].sort(),
    preset: Object.fromEntries(EXPRESSIONS.preset.map((n) => [n, has(n)])),
    custom: Object.fromEntries(EXPRESSIONS.custom.map((n) => [n, has(n)])),
  };
}

/** Camera from the top of the head to the waist, front view. */
function frameCamera() {
  const { vrm, camera } = shared;
  vrm.scene.updateMatrixWorld(true);
  const pos = (b) => vrm.humanoid.getNormalizedBoneNode(b).getWorldPosition(new THREE.Vector3());
  const head = pos('head'), hips = pos('hips'), neck = pos('neck');
  const top = head.y + Math.max(0.24, (head.y - neck.y) * 3.2); // top of the head, with hair
  const bottom = hips.y - 0.02;                    // waist
  const h = top - bottom;
  const cy = (top + bottom) / 2;
  const fov = (camera.fov * Math.PI) / 180;
  shared.frame = { cy, h, x: head.x, dist: (h / 2) / Math.tan(fov / 2) * 1.06 };
  placeCamera();
}

function placeCamera() {
  const { camera, frame } = shared;
  // Wide boxes: keep the height framing. Narrow boxes: step back so the arms fit.
  const minAspect = 0.75;
  const extra = camera.aspect < minAspect ? minAspect / camera.aspect : 1;
  camera.position.set(frame.x, frame.cy, frame.dist * extra);
  camera.lookAt(frame.x, frame.cy, 0);
  camera.updateProjectionMatrix();
}

/** Set bone rotations: { boneName: [x, y, z, w] } in normalised space. */
function applyQuats(quats) {
  for (const [name, q] of Object.entries(quats)) shared.bones[name]?.quaternion.set(q[0], q[1], q[2], q[3]);
}

/* ---------------------------------------------------------------- the stage (one per screen box) */

let activeStage = null;

export class AvatarStage {
  /**
   * @param {HTMLElement} box  element that holds the avatar (the old sign player box)
   * @param {object} [o]
   * @param {string} [o.label]  accessible name
   */
  constructor(box, o = {}) {
    this.box = box;
    this.box.classList.add('avatar-stage');
    this.holder = el('div', { className: 'avatar-holder' });
    this.statusEl = el('div', { className: 'avatar-status', hidden: true });
    this.fallback = el('p', { className: 'avatar-fallback', hidden: true });
    this.box.append(this.holder, this.statusEl, this.fallback);
    this.state = 'loading';
    this.raf = 0;
    this.lastT = 0;
    this.listeners = new Set();
    this.fallbackText = '';

    const onProgress = (p) => this.showStatus('Loading the signing avatar…', p);
    progressListeners.add(onProgress);
    this.showStatus('Loading the signing avatar…', 0);
    this.ready = loadAvatar().then((s) => {
      progressListeners.delete(onProgress);
      this.state = 'ready';
      this.statusEl.hidden = true;
      this.fallback.hidden = true;
      this.attach();
      return s;
    }, (e) => {
      progressListeners.delete(onProgress);
      this.state = e.code === 'webgl' ? 'no-webgl' : 'failed';
      this.error = e;
      this.showStatus(e.code === 'webgl' ? '3D avatar not available on this device' : 'The signing avatar could not load', null, e.message);
      this.fallback.hidden = !this.fallbackText;
      throw e;
    });
    this.ready.catch(() => {});

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(this.box);
  }

  showStatus(title, progress = null, detail = '') {
    const parts = [el('p', { className: 't-title-md', textContent: title })];
    if (detail) parts.push(el('p', { className: 't-body-md', textContent: detail }));
    if (progress !== null) {
      const bar = el('div', { className: 'progress', 'aria-hidden': 'true' }, [el('span')]);
      bar.firstChild.style.width = `${Math.round(progress * 100)}%`;
      parts.push(bar);
    }
    this.statusEl.replaceChildren(...parts);
    this.statusEl.hidden = false;
  }

  /** The English words, shown very large whenever the avatar cannot be shown. */
  setFallbackText(text) {
    this.fallbackText = text || '';
    this.fallback.textContent = this.fallbackText;
    this.fallback.hidden = this.state === 'ready' || !this.fallbackText;
  }

  /** Move the single shared canvas into this box. */
  attach() {
    if (!shared) return;
    if (activeStage && activeStage !== this) activeStage.stopLoop();
    activeStage = this;
    shared.vrm.scene.rotation.y = shared.baseRotY + (this.viewDeg || 0) * Math.PI / 180;
    if (shared.renderer.domElement.parentNode !== this.holder) this.holder.append(shared.renderer.domElement);
    this.resize();
  }

  resize() {
    if (!shared || activeStage !== this) return;
    const r = this.holder.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    shared.renderer.setPixelRatio(Math.min(maxDpr(), window.devicePixelRatio || 1));
    shared.renderer.setSize(r.width, r.height, false);
    shared.camera.aspect = r.width / r.height;
    placeCamera();
    this.requestRender();
  }

  get vrm() { return shared?.vrm || null; }
  get report() { return shared?.report || null; }
  get bones() { return shared?.bones || {}; }

  /** Turn the avatar for review: 0 = front, 35 = three-quarter view. */
  setView(deg) {
    this.viewDeg = deg;
    if (shared && activeStage === this) { shared.vrm.scene.rotation.y = shared.baseRotY + deg * Math.PI / 180; this.requestRender(); }
  }

  setPose(quats) { if (shared) applyQuats(quats); }
  restPose() { if (shared) { applyQuats(restQuaternions()); this.setExpressions({}); } }

  /** { name: weight } for the model's expressions; names it does not have are ignored. */
  setExpressions(weights) {
    const em = shared?.vrm.expressionManager;
    if (!em) return;
    for (const e of em.expressions) em.setValue(e.expressionName, weights[e.expressionName] || 0);
  }

  /** Draw one frame (soon). */
  requestRender() {
    if (!shared || activeStage !== this || this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.draw(0); });
  }

  draw(dt, light = false) {
    if (light) {
      // Live mirror: copy the pose and expressions to the model, but skip the spring-bone
      // physics (hair, clothes), which costs a lot on slow computers.
      const v = shared.vrm;
      v.humanoid?.update();
      v.expressionManager?.update();
      v.nodeConstraintManager?.update();
    } else {
      shared.vrm.update(dt);
    }
    shared.renderer.render(shared.scene, shared.camera);
  }

  /** Draw right now (inside the caller's animation frame). light: skip spring bones. */
  renderNow(light = false) {
    if (!shared || activeStage !== this) return;
    if (this.raf) { cancelAnimationFrame(this.raf); this.raf = 0; }
    this.draw(0, light);
  }

  /**
   * Run fn(dt) every frame until it returns false (playing a motion). Only one loop runs; the
   * loop stops by itself when the motion ends.
   */
  loop(fn) {
    this.stopLoop();
    if (!shared) return;
    this.attach();
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const more = fn(dt) !== false;
      this.draw(dt);
      this.raf = more ? requestAnimationFrame(tick) : 0;
    };
    this.raf = requestAnimationFrame(tick);
  }

  stopLoop() { cancelAnimationFrame(this.raf); this.raf = 0; }
}

// Fast mode switched in Settings: redraw the visible avatar at the new resolution.
window.addEventListener('echosign:pref', (e) => { if (e.detail.name === 'fastMode') activeStage?.resize(); });
