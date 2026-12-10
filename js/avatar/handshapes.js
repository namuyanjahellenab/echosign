// Handshapes for the editor's "snap" tool: finger rotations only (never the arm or wrist).
// Camera tracking of fingers is the weakest part of capture; snapping a time range to a clean
// handshape fixes it. The built-in shapes are generic starting points described by bend angles;
// the Deaf team adds the real USL handshapes with "Save current hand as handshape" (stored on
// this laptop in IndexedDB, exported with motion bundles).
//
// Shapes are stored for the RIGHT hand as { bone suffix: [x, y, z, w] }; the left hand is the
// mirror image (x, -y, -z, w).
import { eulerToQuat, fingerBones } from './rig.js';
import * as store from '../ml/store.js';

const DEG = Math.PI / 180;
const FINGERS = ['Index', 'Middle', 'Ring', 'Little'];

/**
 * Build a right-hand shape from bend angles (degrees).
 * f: { Index: [knuckle, middle, tip, spread], ... } (spread: + = away from the middle finger)
 * t: thumb { meta: [x, y, z], prox, dist } (prox/dist: bend in degrees)
 */
function shape(f, t) {
  const out = {};
  for (const name of FINGERS) {
    const [a, b, c, spread = 0] = f[name] ?? f.all;
    // right hand: curl is +Z; +Y turns the finger towards the thumb (+Z side)
    const sp = (name === 'Index' ? 1 : name === 'Middle' ? 0 : -1) * spread;
    out[`${name}Proximal`] = eulerToQuat(0, sp * DEG, a * DEG);
    out[`${name}Intermediate`] = eulerToQuat(0, 0, b * DEG);
    out[`${name}Distal`] = eulerToQuat(0, 0, c * DEG);
  }
  out.ThumbMetacarpal = eulerToQuat(...t.meta.map((d) => d * DEG));
  out.ThumbProximal = eulerToQuat(0, -t.prox * DEG, 0);
  out.ThumbDistal = eulerToQuat(0, -t.dist * DEG, 0);
  return out;
}

const STRAIGHT = [0, 0, 0], CURLED = [90, 100, 70], HALF = [45, 50, 30];
const thumbOut = { meta: [0, 0, 0], prox: 0, dist: 0 };
const thumbSide = { meta: [0, 20, 0], prox: 10, dist: 5 };   // along the side of the hand
const thumbAcross = { meta: [-20, 35, 15], prox: 40, dist: 30 }; // folded over the fingers

export const BUILT_IN = {
  'flat B': shape({ all: STRAIGHT }, thumbSide),
  'spread 5': shape({ all: [0, 0, 0, 15] }, thumbOut),
  'fist A': shape({ all: CURLED }, thumbSide),
  S: shape({ all: CURLED }, thumbAcross),
  'index 1': shape({ all: CURLED, Index: STRAIGHT }, thumbAcross),
  V: shape({ all: CURLED, Index: [0, 0, 0, 10], Middle: [0, 0, 0, -10] }, thumbAcross),
  'bent V': shape({ all: CURLED, Index: [20, 80, 50, 10], Middle: [20, 80, 50, -10] }, thumbAcross),
  C: shape({ all: [30, 40, 25] }, { meta: [0, 10, 0], prox: 20, dist: 15 }),
  O: shape({ all: [50, 60, 40] }, { meta: [-10, 30, 10], prox: 35, dist: 25 }),
  claw: shape({ all: [10, 80, 60, 10] }, { meta: [0, 10, 0], prox: 30, dist: 30 }),
  Y: shape({ all: CURLED, Little: [0, 0, 0, 10] }, thumbOut),
  L: shape({ all: CURLED, Index: STRAIGHT }, thumbOut),
  'thumb up': shape({ all: CURLED }, { meta: [0, 0, -30], prox: 0, dist: 0 }),
  relaxed: shape({ all: HALF.map((x) => x * 0.35) }, { meta: [0, 12, 0], prox: 5, dist: 5 }),
};

/** Right-hand shape → bone rotations for a side. */
export function shapeBones(shapeQuats, side) {
  const out = {};
  for (const [suffix, q] of Object.entries(shapeQuats)) out[`${side}${suffix}`] = side === 'right' ? q : [q[0], -q[1], -q[2], q[3]];
  return out;
}

/** The current hand (from a pose) as a right-hand shape, to save. */
export function captureShape(quats, side) {
  const out = {};
  for (const b of fingerBones(side)) {
    const q = quats[b];
    if (!q) continue;
    out[b.slice(side.length)] = side === 'right' ? q : [q[0], -q[1], -q[2], q[3]];
  }
  return out;
}

/** Built-in plus saved shapes: { name: shape }. */
export async function allShapes() {
  const saved = await store.getAll('handshapes').catch(() => []);
  return { ...BUILT_IN, ...Object.fromEntries(saved.map((s) => [s.name, s.bones])) };
}
export const saveShape = (name, bones) => store.put('handshapes', { name, bones, savedAt: new Date().toISOString() });
