// Synthetic tracker frames for tests: a seated person (shoulders, hips) with hands that rest
// below the hip line or are raised and moving. These are made up by code to test the maths;
// they are not recordings of signs.

/** A 21-point hand around a wrist position, open palm pointing up (image coords). */
export function handAt(wx, wy, size = 0.06, spread = 1) {
  const pts = [{ x: wx, y: wy, z: 0 }];
  const fingers = [-0.6, -0.25, 0, 0.25, 0.5].map((a) => a * spread);
  for (let f = 0; f < 5; f++) {
    for (let j = 1; j <= 4; j++) {
      const len = size * (0.5 + j * 0.35);
      pts.push({ x: wx + Math.sin(fingers[f]) * len, y: wy - Math.cos(fingers[f]) * len, z: -0.01 * j * (size / 0.06) });
    }
  }
  return { points: pts, score: 1 };
}

/**
 * One tracker-like frame. opts: left / right: [x, y] wrist or null; shift [dx, dy];
 * scale (about the image centre); aspect.
 */
export function frameAt(t, { left = null, right = null, shift = [0, 0], scale = 1, aspect = 4 / 3, hipsVisible = true } = {}) {
  const T = (x, y) => ({ x: 0.5 + (x - 0.5) * scale + shift[0], y: 0.5 + (y - 0.5) * scale + shift[1] });
  const P = (x, y, visibility = 1) => ({ ...T(x, y), z: 0, visibility });
  const pose = {
    nose: P(0.5, 0.25),
    leftShoulder: P(0.6, 0.42), rightShoulder: P(0.4, 0.42),
    leftElbow: P(0.66, 0.6), rightElbow: P(0.34, 0.6),
    leftWrist: left ? P(...left) : P(0.62, 0.95), rightWrist: right ? P(...right) : P(0.38, 0.95),
    leftHip: P(0.57, 0.85, hipsVisible ? 1 : 0.1), rightHip: P(0.43, 0.85, hipsVisible ? 1 : 0.1),
  };
  const hand = (w) => {
    if (!w) return null;
    const c = T(w[0], w[1]);
    const h = handAt(c.x, c.y, 0.06 * scale);
    return h;
  };
  return { t, aspect, pose, hands: { left: hand(left), right: hand(right) } };
}

/**
 * A timeline at 20 fps: rest (hands below the hips), then a sign (right hand raised, moving in
 * a circle), then still or dropped. Durations in seconds.
 */
export function signSequence({ rest = 1, sign = 1.2, after = 1, end = 'drop', fps = 20 } = {}) {
  const frames = [];
  const dt = 1000 / fps;
  const total = rest + sign + after;
  for (let t = 0; t <= total * 1000 + 1e-6; t += dt) {
    const s = t / 1000;
    let right = [0.4, 0.93]; // resting below the hip line (0.85)
    if (s >= rest && s < rest + sign) {
      const a = (s - rest) * Math.PI * 2;
      right = [0.45 + 0.06 * Math.cos(a), 0.55 + 0.06 * Math.sin(a)];
    } else if (s >= rest + sign && end === 'still') {
      right = [0.51, 0.55]; // stays up, not moving
    }
    frames.push(frameAt(t, { right }));
  }
  return frames;
}
