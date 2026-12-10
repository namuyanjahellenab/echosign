# Third-party files

Bundled here so EchoSign never loads code or models from the internet at runtime (no CDN), and
works offline. Versions are pinned. Do not edit these files; to update, download the new
version, replace the files, update this list, run `bash tools/list-assets.sh` and test.

## MediaPipe Tasks Vision 0.10.21 (`vendor/mediapipe/`)

Hand and body tracking in the browser. Licence: Apache-2.0 (Google).

| File | Source | SHA-256 |
|---|---|---|
| `vision_bundle.mjs` | https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/vision_bundle.mjs | `40f4123dfcd75cfa58add046919cc6f52fde66f009ff582997c09ba54c6ba27c` |
| `wasm/vision_wasm_internal.js` | https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm/vision_wasm_internal.js | `4a97e2520ba506c680ecd6ba6acfb146888afa0e2746d57f205352bc6ebb82eb` |
| `wasm/vision_wasm_internal.wasm` (9.6 MB) | https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm/vision_wasm_internal.wasm | `f00ec4731faa23b3e714d00e88d4d10e2df5c0a427d3a2b4ae6e3526fdd14ef7` |
| `hand_landmarker.task` (7.8 MB) | https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task | `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1` |
| `pose_landmarker_lite.task` (5.8 MB) | https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task | `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a` |

Why 0.10.21 and not the newest 1.x: the 1.x WebAssembly file is 14.9 MB, over the project's
10 MB per-file limit; 0.10.21 is 9.6 MB and has the same HandLandmarker / PoseLandmarker API.

Only the SIMD build of the WebAssembly is included. Every current browser has WebAssembly SIMD
(Chrome/Edge 91+, Firefox 89+, Safari 16.4+); older browsers are told sign tracking is not
available and keep the other answer methods.

Download again (Git Bash):

```
B=https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21
curl -fL -o vendor/mediapipe/vision_bundle.mjs $B/vision_bundle.mjs
curl -fL -o vendor/mediapipe/wasm/vision_wasm_internal.js $B/wasm/vision_wasm_internal.js
curl -fL -o vendor/mediapipe/wasm/vision_wasm_internal.wasm $B/wasm/vision_wasm_internal.wasm
curl -fL -o vendor/mediapipe/hand_landmarker.task https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task
curl -fL -o vendor/mediapipe/pose_landmarker_lite.task https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task
sha256sum vendor/mediapipe/*.* vendor/mediapipe/wasm/*
```

## TensorFlow.js 4.22.0 (`vendor/tfjs/`)

Trains and runs the sign recogniser in the browser (staff "Train model" screen and patient
"Sign" answers). Loaded only when needed. Licence: Apache-2.0 (Google).

| File | Source | SHA-256 |
|---|---|---|
| `tf.min.js` (1.4 MB) | `dist/tf.min.js` in https://registry.npmjs.org/@tensorflow/tfjs/-/tfjs-4.22.0.tgz | `300dfae273d20b4046f46a06d735688f03675a807561e9bcb5f664eb2f3d2831` |

It uses the graphics card (WebGL) when there is a real one, otherwise the processor.

Download again (Git Bash):

```
curl -fL -o tfjs.tgz https://registry.npmjs.org/@tensorflow/tfjs/-/tfjs-4.22.0.tgz
tar xzf tfjs.tgz package/dist/tf.min.js && mv package/dist/tf.min.js vendor/tfjs/ && rm -r package tfjs.tgz
sha256sum vendor/tfjs/tf.min.js
```
