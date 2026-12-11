// "Avatar copies me" (#mirror, staff only): the camera on the right, the avatar on the left,
// following the person live. Only for checking the solver: nothing is recorded or stored, and
// patients never see it. The camera stops when the screen is left.
//
// Speed: tracking and the avatar take turns. A tracked frame is only stored; the next
// animation frame (which the tracker gives up) solves it and draws the avatar, without the
// spring-bone physics. The pipeline runs in live mode: stronger smoothing, a dead zone so the
// avatar keeps still when the person does, and an arm whose hand is not seen eases to rest.
import { $ } from '../ui.js';
import { CameraView } from '../vision/camera-view.js';

export function initMirror() {
  let active = false, stage = null, cam = null, pipe = null, Pipeline = null, last = 0, pending = null, drawn = 0, solveMs = 0, drawMs = 0;
  const info = $('#mirror-info');

  async function enter() {
    active = true;
    const [{ AvatarStage }, solver] = await Promise.all([import('../avatar/scene.js'), import('../avatar/solver.js')]);
    Pipeline = solver.SolvePipeline;
    if (!stage) {
      stage = new AvatarStage($('#mirror-avatar'));
      stage.setFallbackText('Avatar copies me');
    }
    try { await stage.ready; } catch { info.textContent = 'The avatar could not load, so it cannot copy you here.'; return; }
    if (!active) return; // left while loading
    stage.attach();
    stage.restPose();
    stage.requestRender();
    makePipe();
    if (!cam) {
      cam = new CameraView($('#mirror-cam'), { studio: true, label: 'Your camera', onFrame });
      cam.tracker.beforeTick = drawPending; // alternate frames: track, then draw
    }
    pending = null;
    cam.start();
  }

  function makePipe() {
    const have = stage?.report?.all || null;
    pipe = new Pipeline({ mirror: $('#mirror-flip').checked, expressions: have, live: true });
  }
  $('#mirror-flip').addEventListener('change', makePipe);

  /** A tracked frame: keep only the newest; it is solved and drawn on the next frame. */
  function onFrame(f) { pending = f; }

  /** Runs at the start of each animation frame: if a tracked frame is waiting, use this frame
   *  to solve and draw it (and tell the tracker to skip this one). */
  function drawPending() {
    const f = pending;
    if (!f || !pipe || stage?.state !== 'ready') return false;
    pending = null;
    const t0 = performance.now();
    const r = pipe.step(f, f.t / 1000);
    const t1 = performance.now();
    stage.setPose(r.quats);
    stage.setExpressions(r.expr);
    stage.renderNow(true);
    const t2 = performance.now();
    solveMs = solveMs ? solveMs * 0.9 + (t1 - t0) * 0.1 : t1 - t0;
    drawMs = drawMs ? drawMs * 0.9 + (t2 - t1) * 0.1 : t2 - t1;
    drawn++;
    if (f.t - last > 1000) {
      const secs = last ? (f.t - last) / 1000 : 1;
      last = f.t;
      const parts = [`Tracking ${Math.round(cam.tracker.fps || 0)} frames a second`, `avatar ${Math.round(drawn / secs)}`,
        `(tracking ${Math.round(cam.tracker.trackMs || 0)} ms, solving ${Math.round(solveMs)} ms, drawing ${Math.round(drawMs)} ms)`];
      drawn = 0;
      if (r.lost.pose) parts.push('body not seen');
      else if (r.lost.left && r.lost.right) parts.push('hands not seen: arms resting');
      if (cam.tracker.faceOff) parts.push('face off to keep up (Fast mode)');
      else if (!f.face) parts.push('face not seen');
      if (cam.tracker.fast) parts.push('Fast mode on');
      parts.push(cam.tracker.delegate === 'CPU' ? 'tracking on the processor' : 'tracking on the graphics chip');
      info.textContent = parts.join(' · ');
    }
    return true;
  }

  function leave() {
    active = false;
    cam?.stop();
    pending = null;
    stage?.restPose();
    pipe = null;
  }
  window.addEventListener('pagehide', leave);
  document.addEventListener('visibilitychange', () => { if (document.hidden && location.hash.startsWith('#mirror')) leave(); });
  return { enter, leave };
}
