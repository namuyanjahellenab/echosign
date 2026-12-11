# EchoSign Web

EchoSign helps Deaf people who use Ugandan Sign Language (USL) talk with staff at a clinic
or a hotel, in both directions:

- **Staff → Deaf person:** staff speak or type. A **signing avatar** signs the matching USL
  signs, with the English words in large text. Every sign it plays was captured from a Deaf
  USL signer and approved by a Deaf reviewer (see *The signing avatar* below).
- **Deaf person → staff:** the person answers with big YES / NO buttons, a picture board
  (body parts, symptoms, hotel needs), by typing, or — once a model is trained and ready —
  by **signing** to the camera (always confirmed by the person before it is sent).

There are two guided flows: a **clinic visit** (reception, triage, visit summary) and a
**hotel stay** (check-in, room and services, checkout, stay summary). A red **HELP** button is
always on screen. Urgent answers (chest pain, bleeding, "not safe"…) raise a red banner for
staff.

**Live app:** https://namuyanjahellenab.github.io/echosign/

## What it does not do

- It does not guess. Sign recognition is off until a model trained on Deaf volunteers'
  samples passes the readiness rules (below). Even then every recognised answer is shown back
  ("Did you sign: YES?") and only sent when the person confirms it. After 2 misses it switches
  to the picture board or YES / NO buttons.
- It never invents signs. The avatar only plays motions captured from a Deaf USL signer and
  approved by a Deaf reviewer. It does not translate, generate or build new USL sentences, and
  never swaps in a "closest" sign. When a sign has no approved motion yet, it says so plainly:
  *"Sign not made yet: PAIN"*, shows the English words, and carries on with the next sign.

## Run it on your computer

No install, no build step, no npm.

1. Open the folder in VS Code.
2. Install the **Live Server** extension, then right-click `index.html` → **Open with Live Server**.
3. The app opens at `http://127.0.0.1:5500/`.

Any other static web server works too. Opening `index.html` straight from the file system
does not: browsers block JavaScript modules and the offline worker on `file://`.

The microphone (speech to text) needs Chrome or Edge and an internet connection, because the
browser sends the audio to its own speech service. Offline, the mic is hidden and staff type
or pick a question instead.

## The signing avatar

The avatar (`assets/avatar/echosign.vrm`, a VRM model drawn with three.js) holds a calm rest
pose and signs only captured, approved motions (`*.motion.json`: bone rotations over time). It
does not breathe, sway or idle. *Reduce motion* does not stop signing (it is content); it makes
the blends between signs instant. One renderer is shared by every screen.

**The stand-in model** is pixiv's *VRM1_Constraint_Twist_Sample* (VRM Public License 1.0:
use, change and share allowed, credit not required), with its textures shrunk to 7.2 MB. Swap
in your own by replacing `assets/avatar/echosign.vrm` (keep it under 15 MB; `tools/list-assets.sh`
warns above that) and check it in **Staff tools → Avatar test**, which lists its bones and
expressions and has sliders for the joints. The stand-in has no brow expressions (`browUp`,
`browDown`), so it cannot show raised or furrowed brows; add them in VRoid Studio or Blender.

### Capture, clean up and approve a sign (Staff tools → Sign studio)

1. Pick the sign (the list shows *"12 of 67 approved"* and each sign's status), type the
   signer code (S01…) and choose **Live camera** (3-2-1 countdown, Start/Stop; start and end
   with the hands resting down) or **Video file** (an .mp4/.webm, for example a clip in
   `assets/signs/`, tracked frame by frame and never copied).
2. Watch the tracked skeleton (or the video) next to the avatar, with Replay and Slow, and read
   the quality report (both hands found, low-confidence frames, jitter, "Right hand lost for
   0.4 s at 1.1 s"). **Keep as draft** or **Discard**. Several takes per sign are fine; **Use this
   take** picks the one the app plays.
3. **Edit and review**: scrub and step frames; trim; set where the sign starts and ends
   (the hold); speed 0.8×–1.2×; smoothing; **Mirror sign** for a left-handed signer.
   **Handshape snap** fixes fingers (the weakest part of camera capture) over a time range with
   a shape from the library (flat B, spread 5, fist A, S, index 1, V, bent V, C, O, claw, Y, L,
   thumb up, relaxed); **Save current hand as handshape** adds USL handshapes. **Fix a frame**
   nudges a wrist or elbow, eased over the frames around it. The **Face** lanes raise or lower a
   whole expression.
4. A Deaf reviewer watches it (normal and Slow, front and 3/4 view), types a reviewer code
   (R01…) and presses **Approve** or **Reject with note**. Use the same number for the same
   person (S03 and R03): nobody can approve a take they signed themselves unless testing mode is
   on. **Any later edit sets the take back to Draft.**

**Fast mode** (Settings → Signing, on by default) makes *Avatar copies me* and live capture in
the Sign studio quicker on slower computers: the lite body-tracking model, a 640×360 camera
picture, face tracking paused while tracking runs under 10 frames a second (it comes back above
18), and the avatar drawn at normal resolution. Turn it off for the most accurate capture. Video
files are always tracked with the accurate models.

**Re-solve all drafts** rebuilds every unapproved take from its stored landmarks with the
current solver. **Avatar copies me** (Staff tools) shows the avatar following the camera live,
to check the solver; nothing is recorded there. It smooths strongly and ignores tiny movements
(the avatar keeps still when you do), eases an arm down to rest when its hand is not seen, and
its status line shows the frame rates and how long tracking, solving and drawing take.

**Sign checklist** (Staff tools) shows every sign's status (Approved / Draft / Not made) and
whether a source video exists; tap a sign to open it in the Sign studio.

**Testing mode** (Train model screen, off by default) also plays Draft motions, with a
yellow-outlined *"Draft sign, not reviewed"* label. Never use it in a real visit.

### Source videos (optional)

Clips in `assets/signs/` (`PAIN.mp4`, recorded by Deaf USL signers; see
[`assets/signs/README.md`](assets/signs/README.md)) are now only a source for the Sign studio.
Patients never see video. After adding clips run `bash tools/list-assets.sh`. After changing a
pack (`js/packs/*.js`), run `node tools/build-sign-manifest.mjs` to refresh the sign list.

## Move and ship avatar signs

Approved signs live first in the IndexedDB of the laptop where they were captured. To share them:

- **Laptop to laptop:** Staff tools → Sign studio → **Export approved motions** writes one
  `echosign-YYYYMMDD.echosign-motions.json` file. On the other laptop, **Import motions** checks
  every motion, merges them by sign and date and reports *"Added 9, updated 2, skipped 1"*. If
  both laptops have an approved version of the same sign, it asks which one to keep.
  **Export raw takes** / **Import raw takes** move the captured landmark numbers (no video), so
  another laptop can re-solve them with **Re-solve all drafts**.
- **To every device (ship with the app):**
  1. In the Sign studio, open the sign and press **Export** on its approved take (or export the
     bundle and copy out the motions you want). Each file is `<GLOSS>.motion.json`.
  2. Copy the files into `assets/avatar/signs/`.
  3. Run `bash tools/build-motion-index.sh` (writes `assets/avatar/signs/index.json`).
  4. Run `bash tools/list-assets.sh` (offline list; the cache version changes by itself).
  5. Commit and push.

The player looks for a sign in this order: an approved motion on this laptop, then a shipped
approved file, otherwise it shows *"Sign not made yet: PAIN"*.

## Works offline

After the first visit online, EchoSign works with no internet: every file it needs, including
the avatar and its shipped signs, the sign tracking and recognition engines and three.js
(`vendor/`, about 38 MB, of which 13 MB are Sign studio-only tracking models) and any shipped
model, is stored on the device by a service worker (`sw.js`). The top bar shows
**Offline ready** once that is done. In Chrome or Edge, Home also offers **Install EchoSign** so
it opens like an app.

Rerun `bash tools/list-assets.sh` whenever you change any file. Phones and laptops pick up the
new version the next time they open EchoSign online.

**While developing:** the worker serves saved copies, so an edit only shows after you rerun the
script and reload twice. Or, in DevTools → Application → Service workers, tick
**Update on reload**.

To test offline: open the app once with Live Server running, then in DevTools → Network choose
**Offline** and reload. Every screen and both flows keep working, the avatar loads and signs, and the Sign
studio captures, edits and exports. (Live Server's own reload
script may log a connection error while offline; that is Live Server, not EchoSign.)

## Privacy

- Everything said or answered during a visit lives **only in memory**, in one JavaScript
  object. It is never written to localStorage, IndexedDB, cookies, the console or any server.
- It is erased when staff press **End visit** / **End stay**, after **10 minutes** without
  activity (with a 30-second warning first), when the page is closed, or with **Shift+R** on
  Home.
- The only things saved on the device (localStorage) are non-personal settings: whether the
  welcome slides were seen, the chosen service, the Settings choices (theme, accent colour,
  high contrast, text size, reduce motion, sign speed, language) and the staff tools PIN as a
  salted SHA-256 hash, never the PIN itself.
- The camera (Sign answers, camera check, Record signs, Sign studio, Avatar copies me) never
  stores or sends video. Patient signing is turned into numbers in memory, used once, and
  dropped. Only volunteer samples (Record signs) and Sign studio takes (landmark numbers and
  motions) are saved, on the staff laptop, under signer and reviewer codes. A video file opened
  in the Sign studio is read in the browser and never copied. Nothing leaves the laptop unless
  staff export a file.
- The microphone is the one feature that sends data out: speech goes to the browser maker's
  speech service while the mic is on. Use typing when that is not acceptable.

## Sign recognition (staff tools)

Home → **Staff tools** (4-digit PIN) has three tools:

1. **Record signs**: Deaf USL volunteers, who have agreed to help, sign each answer (YES, NO,
   board items, numbers 0–10) and **NOTHING** (hands resting, scratching: "not a sign").
   Signers are codes (S01, S02…), never names. Only body and hand positions are saved, as
   numbers, in this laptop's IndexedDB. **No video or picture is ever stored.** Samples can be
   replayed as a stick figure, deleted one by one, and exported / imported as
   `.echosign-samples.json` files to combine laptops.
2. **Train model**: trains a small network in the browser (TensorFlow.js) and reports, for each
   sign, how often it read held-out samples correctly (held-out signers when there are 2+),
   plus which signs get mixed up. The previous model is kept for **Roll back**. Models can be
   exported, imported, or shipped to every device in `assets/models/usl/`.
3. **Sign studio**, **Sign checklist**, **Avatar copies me** and **Avatar test**: see
   *The signing avatar* above.

**Readiness** (all in `js/ml/readiness.js`): a sign is used only with 20+ samples from 2+
signers and 80%+ held-out accuracy. Recognition is on only when NOTHING is trained and 2+
answer signs are ready. **Testing mode** allows 1 signer; such answers are labelled "testing".

**For patients**, every answer area has a **Sign your answer** button next to YES / NO, Picture
board and Type (clinic visit, hotel stay and Talk). Until signs are trained it says *"No signs
trained yet, ask staff to train signs"* and never opens the camera. Once they are ready it becomes
the first way to answer a question whose answers are ready signs, and sends the English word to
staff. The camera runs only while answering by Sign (it stops when the person picks
another way to answer or leaves), tracking pauses while the avatar signs, the guess is limited to
the question's possible answers, and staff see "Patient is signing…" and "via sign, 86%".
Patient signing is never stored.

## Settings

Theme (light, dark, match device), six accent colours (each checked for at least 4.5:1
contrast in every mode; red stays reserved for HELP and urgent), high-contrast mode, text size
(small to extra large, applies to every screen), reduce motion, sign speed (0.5×–1.5×; Slow
plays at 0.6 of it), language of screen text, welcome screens, camera check and the staff tools
PIN. Changes apply at once, with no reload.

All colours are CSS variables in `css/tokens.css`; screens must use the variables, never fixed
colours. Screen text in `index.html` carries `data-i18n` keys looked up in `js/lang/en.js`; to
add Luganda, see `js/lang/index.js`.

## Project layout

```
index.html              all screens (hash routes: #home, #talk, #visit/triage, …)
css/tokens.css          colours, type, spacing (dark theme, Lexend Deca)
css/app.css             components and layout
js/app.js               router, Home, HELP, idle wipe, offline and install
js/session.js           the in-memory visit (the only place answers live)
js/visit.js             clinic and hotel flows, driven by the packs
js/talk.js              free Talk screen
js/boards.js            YES/NO, picture board, typing board, number keypad
js/signs.js             SignPlayer (the avatar, for patients) and the staff clip player
js/avatar/              avatar: scene, rig, motion files, player, solver, filters, takes,
                        handshapes, export/import bundles
js/sign-answer.js       patient "Sign" answers (camera, confirm, fall back)
js/vision/              camera, tracking (MediaPipe), features, sign segmenter, stick figure
js/ml/                  samples store, model (TensorFlow.js), readiness rules, recognition
js/screens/             settings, camera check, staff tools, recorder, training, Sign
                        studio, Avatar copies me, Avatar test
vendor/                 MediaPipe, TensorFlow.js, three.js and three-vrm, pinned (see vendor/README.md)
assets/models/usl/      optional shipped sign recognition model
js/packs/*.js           clinic and hotel content (questions, glosses, pictures)
assets/avatar/          echosign.vrm + signs/ (shipped *.motion.json and index.json)
assets/signs/           source videos (optional) + recorded.json + manifest.json
sw.js                   offline service worker
tools/list-assets.sh    rebuilds the offline file list and the recorded-clips list
tools/build-motion-index.sh  lists the shipped avatar motions (assets/avatar/signs/index.json)
tests.html              unit tests (open in a browser; made-up data, nothing stored)
```

The `design/` folder holds the original design mockups. The app does not use it.

## Known limits

- Camera capture of **fingers and the face** is rough: plan to clean every sign up with
  handshape snap and frame fixes before review.
- **Facial grammar** depends on the avatar model's expressions. The stand-in has mouth shapes,
  emotions and blink, but no brows, squint, cheek puff or tongue; tracked channels the model
  cannot show are dropped, never faked.
- The avatar plays only captured signs one after another. It does not translate English to USL
  or build new USL sentences; the gloss lists come from the packs.
- Sign answers (recognition) are offered only for the main answer panel, not yet for the
  form-step number and choice boards.

