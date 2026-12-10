// Made-up tracked frames for the avatar tests.
const DEG = Math.PI / 180;
// Fixtures are written in avatar space (X = signer's left, Y up, Z toward the camera) and turned
// into MediaPipe world axes (x = X, y = -Y, z = -Z).
const mp = ([X, Y, Z]) => ({ x: X, y: -Y, z: -Z, visibility: 1 });
const addv = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const dir = (deg, len) => [Math.cos(deg * DEG) * len, -Math.sin(deg * DEG) * len, 0];

/** Body with arms hanging 72° below horizontal and elbows bent 18° forward (the rest pose). */
export function restBody() {
  const pose = Array.from({ length: 33 }, () => mp([0, 0.3, 0]));
  const put = (i, p) => { pose[i] = mp(p); };
  put(23, [0.1, 0, 0]); put(24, [-0.1, 0, 0]);
  for (const [s, sh, el, wr] of [[1, 11, 13, 15], [-1, 12, 14, 16]]) {
    const S = [s * 0.17, 0.45, 0];
    const up = dir(72, 0.28); up[0] *= s;
    const E = addv(S, up);
    // forearm: continue the upper arm direction, bent 18° toward +Z
    const u = [up[0] / 0.28, up[1] / 0.28, 0];
    const f = [u[0] * Math.cos(18 * DEG), u[1] * Math.cos(18 * DEG), Math.sin(18 * DEG)];
    const W = addv(E, f.map((x) => x * 0.25));
    put(sh, S); put(el, E); put(wr, W);
  }
  return pose;
}

/** A left hand in the rest frame (fingers +X, back up +Y, thumb +Z). curl: 0 open, 1 fist. */
export function hand(curl, side = 'left') {
  const s = side === 'left' ? 1 : -1;
  const pts = Array(21).fill(0).map(() => [0, 0, 0]);
  pts[0] = [0, 0, 0];
  const knuckles = { 5: 0.03, 9: 0.01, 13: -0.01, 17: -0.03 };
  for (const [k, z] of Object.entries(knuckles)) {
    const base = +k;
    let p = [0.09, 0, z];
    pts[base] = p;
    let a = 0;
    for (let j = 1; j <= 3; j++) {
      a += curl * [80, 95, 70][j - 1] * DEG;
      p = addv(p, [Math.cos(a) * 0.03, -Math.sin(a) * 0.03, 0]);
      pts[base + j] = p;
    }
  }
  pts[1] = [0.02, 0, 0.03]; pts[2] = [0.045, 0, 0.055]; pts[3] = [0.065, 0, 0.07]; pts[4] = [0.085, 0, 0.08];
  return pts.map(([x, y, z]) => mp([x * s, y, z]));
}

