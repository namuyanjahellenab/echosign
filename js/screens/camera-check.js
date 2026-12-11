// Camera check (#camera-check): shows the camera with the tracking skeleton and framing hints,
// plus a few live numbers. Nothing is stored. The camera stops when the screen is left.
import { $ } from '../ui.js';
import { CameraView } from '../vision/camera-view.js';

export function initCameraCheck() {
  const startBtn = $('#camcheck-start');
  const stopBtn = $('#camcheck-stop');
  const stats = $('#camcheck-stats');
  let lastStats = 0;

  const view = new CameraView($('#camcheck-view'), {
    label: 'Camera check',
    fallbacks: [{ label: 'Back to settings', icon: 'arrow-left', onClick: () => { location.hash = '#settings'; } }],
    onState(state, s) {
      const on = state === 'loading' || state === 'preview' || state === 'ready';
      startBtn.hidden = on;
      stopBtn.hidden = !on;
      stats.hidden = state !== 'ready';
      if (state === 'ready') $('#cc-delegate').textContent = s.delegate === 'GPU' ? 'Graphics card (GPU)' : 'Processor (CPU)';
    },
    onFrame(f) {
      if (f.t - lastStats < 500) return;
      lastStats = f.t;
      $('#cc-fps').textContent = `${Math.round(view.tracker.fps)} frames a second`;
      $('#cc-hands').textContent = [f.hands.left && 'left', f.hands.right && 'right'].filter(Boolean).join(' and ') || 'none';
      $('#cc-light').textContent = `${f.framing.brightness} of 255${f.framing.light ? '' : ' (too dark)'}`;
      const p = f.pose;
      $('#cc-shoulders').textContent = p && f.framing.shoulders
        ? `${Math.round(Math.abs(p.leftShoulder.x - p.rightShoulder.x) * 100)}% of the picture`
        : 'not seen';
    },
  });

  startBtn.addEventListener('click', () => view.start());
  stopBtn.addEventListener('click', () => {
    view.stop();
    startBtn.hidden = false;
    stopBtn.hidden = true;
    stats.hidden = true;
  });

  return {
    leave() {
      view.stop();
      startBtn.hidden = false;
      stopBtn.hidden = true;
      stats.hidden = true;
    },
  };
}
