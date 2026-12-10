// Loads the bundled TensorFlow.js (vendor/tfjs/tf.min.js, see vendor/README.md) on first use
// only: the training screen and sign recognition need it, nothing else does.
// Graphics card (WebGL) when it works, otherwise the processor.

let loading = null;

/** True when WebGL is only a slow software stand-in (no real graphics card). */
function softwareGL() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|software|basic render/i.test(String(name));
  } catch {
    return true;
  }
}

export function loadTF() {
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const ready = async () => {
        const tf = window.tf;
        try {
          if (softwareGL() || !(await tf.setBackend('webgl'))) throw new Error('no fast webgl');
        } catch {
          await tf.setBackend('cpu');
        }
        await tf.ready();
        tf.enableProdMode();
        resolve(tf);
      };
      if (window.tf) { ready(); return; }
      const s = document.createElement('script');
      s.src = './vendor/tfjs/tf.min.js';
      s.onload = ready;
      s.onerror = () => reject(new Error('The sign recognition engine (TensorFlow.js) could not be loaded.'));
      document.head.append(s);
    }).catch((e) => { loading = null; throw e; });
  }
  return loading;
}
