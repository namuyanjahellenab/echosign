// The avatar's skeleton as EchoSign uses it: VRM humanoid bone names, the rest pose and joint
// limits. Everything works in VRM *normalised* bone space (vrm.humanoid.getNormalizedBoneNode):
// there, every model stands in the same T-pose with identity rotations, faces +Z, has its
// left side at +X and up at +Y, so a rotation means the same thing on any VRM model.

export const RIG_ID = 'vrm-normalised-v1';

const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'];
const JOINTS = { Thumb: ['Metacarpal', 'Proximal', 'Distal'], other: ['Proximal', 'Intermediate', 'Distal'] };

export function fingerBones(side) {
  const out = [];
  for (const f of FINGERS) for (const j of f === 'Thumb' ? JOINTS.Thumb : JOINTS.other) out.push(`${side}${f}${j}`);
  return out;
}

export const BODY_BONES = ['hips', 'spine', 'chest', 'neck', 'head'];
export const ARM_BONES = (side) => [`${side}Shoulder`, `${side}UpperArm`, `${side}LowerArm`, `${side}Hand`];
export const OPTIONAL_BONES = ['upperChest', 'leftShoulder', 'rightShoulder'];

/** Every bone a motion may animate, in a fixed order. */
export const BONES = [
  ...BODY_BONES, 'upperChest',
  ...ARM_BONES('left'), ...ARM_BONES('right'),
  ...fingerBones('left'), ...fingerBones('right'),
];

/** Bones the model must have (VRM makes shoulders and upperChest optional). */
export const REQUIRED_BONES = BONES.filter((b) => !OPTIONAL_BONES.includes(b));

/** Expressions EchoSign can use: VRM presets, and custom ones for USL facial grammar. */
export const EXPRESSIONS = {
  preset: ['happy', 'angry', 'sad', 'surprised', 'aa', 'ih', 'ou', 'ee', 'oh', 'blink'],
  custom: ['browUp', 'browDown', 'squint', 'cheekPuff', 'tongueOut'],
};

const DEG = Math.PI / 180;

/**
 * Rest pose: arms down, elbows a little bent, hands relaxed in front of the thighs, fingers
 * softly curled. Euler angles in degrees (XYZ order) in normalised space. Anything not listed
 * is identity. No idle animation is ever added on top of it.
 */
export const REST_EULER = {
  leftUpperArm: [0, 0, -72],
  rightUpperArm: [0, 0, 72],
  leftLowerArm: [0, -18, 0],
  rightLowerArm: [0, 18, 0],
  leftHand: [0, 0, -6],
  rightHand: [0, 0, 6],
};
// Relaxed fingers: a gentle curl (fingers bend around the Z axis in normalised space; the left
// hand curls with -Z, the right with +Z). Thumbs rest alongside.
for (const side of ['left', 'right']) {
  const s = side === 'left' ? -1 : 1;
  for (const f of ['Index', 'Middle', 'Ring', 'Little']) {
    REST_EULER[`${side}${f}Proximal`] = [0, 0, s * 14];
    REST_EULER[`${side}${f}Intermediate`] = [0, 0, s * 18];
    REST_EULER[`${side}${f}Distal`] = [0, 0, s * 10];
  }
  REST_EULER[`${side}ThumbProximal`] = [0, s * -12, 0];
}

/** Rest pose as quaternions [x, y, z, w] for every bone in BONES. */
export function restQuaternions() {
  const out = {};
  for (const b of BONES) out[b] = eulerToQuat(...(REST_EULER[b] || [0, 0, 0]).map((d) => d * DEG));
  return out;
}

/**
 * Joint limits for the solver and the editor, as allowed Euler ranges in degrees (XYZ order,
 * normalised space). Fingers can only curl forward (never bend backwards) and spread a little.
 */
export const LIMITS = {};
for (const side of ['left', 'right']) {
  const s = side === 'left' ? -1 : 1;
  const curl = (min, max) => (s > 0 ? [min, max] : [-max, -min]); // curl is +Z on the right hand, -Z on the left
  for (const f of ['Index', 'Middle', 'Ring', 'Little']) {
    LIMITS[`${side}${f}Proximal`] = { x: [-5, 5], y: [-20, 20], z: curl(-10, 95) };
    LIMITS[`${side}${f}Intermediate`] = { x: [0, 0], y: [0, 0], z: curl(0, 110) };
    LIMITS[`${side}${f}Distal`] = { x: [0, 0], y: [0, 0], z: curl(0, 90) };
  }
  LIMITS[`${side}ThumbMetacarpal`] = { x: [-40, 40], y: [-50, 50], z: [-40, 40] };
  LIMITS[`${side}ThumbProximal`] = { x: [-10, 10], y: s > 0 ? [-60, 10] : [-10, 60], z: [-20, 20] };
  LIMITS[`${side}ThumbDistal`] = { x: [0, 0], y: s > 0 ? [-80, 10] : [-10, 80], z: [0, 0] };
  LIMITS[`${side}Hand`] = { x: [-90, 90], y: [-40, 40], z: [-80, 80] };
  LIMITS[`${side}LowerArm`] = { x: [-90, 90], y: s > 0 ? [0, 150] : [-150, 0], z: [-10, 10] };
}

/* ---------------------------------------------------------------- small quaternion helpers */

/** Euler (radians, XYZ order, like three.js) → [x, y, z, w]. */
export function eulerToQuat(x, y, z) {
  const c1 = Math.cos(x / 2), c2 = Math.cos(y / 2), c3 = Math.cos(z / 2);
  const s1 = Math.sin(x / 2), s2 = Math.sin(y / 2), s3 = Math.sin(z / 2);
  return [
    s1 * c2 * c3 + c1 * s2 * s3,
    c1 * s2 * c3 - s1 * c2 * s3,
    c1 * c2 * s3 + s1 * s2 * c3,
    c1 * c2 * c3 - s1 * s2 * s3,
  ];
}
