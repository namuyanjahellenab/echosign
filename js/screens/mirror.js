// "Avatar copies me" (#mirror, staff only): the camera on the right, the avatar on the left,
// following the person live. Only for checking the solver: nothing is recorded or stored, and
// patients never see it. The camera stops when the screen is left.
import { $ } from '../ui.js';
import { CameraView } from '../vision/camera-view.js';

export function initMirror() {
  let active = false, stage = null, cam = null, pipe = null, Pipeline = null, last = 0;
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
    if (!cam) cam = new CameraView($('#mirror-cam'), { studio: true, label: 'Your camera', onFrame });
    cam.start();
  }

  function makePipe() {
    const have = stage?.report?.all || null;
    pipe = new Pipeline({ mirror: $('#mirror-flip').checked, expressions: have });
  }
  $('#mirror-flip').addEventListener('change', makePipe);

  function onFrame(f) {
    if (!pipe || stage?.state !== 'ready') return;
    const r = pipe.step(f, f.t / 1000);
    stage.setPose(r.quats);
    stage.setExpressions(r.expr);
    stage.requestRender();
    if (f.t - last > 1000) {
      last = f.t;
      const parts = [`${Math.round(cam.tracker.fps || 0)} frames a second`];
      if (r.lost.pose) parts.push('body not seen');
      if (r.lost.left && r.lost.right) parts.push('hands not seen');
      if (cam.tracker.faceOff) parts.push('face paused to keep up (Fast mode)');
      else if (!f.face) parts.push('face not seen');
      if (cam.tracker.fast) parts.push('Fast mode on');
      info.textContent = parts.join(' · ');
    }
  }

  function leave() {
    active = false;
    cam?.stop();
    stage?.restPose();
    pipe = null;
  }
  window.addEventListener('pagehide', leave);
  document.addEventListener('visibilitychange', () => { if (document.hidden && location.hash.startsWith('#mirror')) leave(); });
  return { enter, leave };
}
