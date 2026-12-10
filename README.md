# EchoSign Web

EchoSign helps Deaf people who use Ugandan Sign Language (USL) talk with staff at a clinic
or a hotel, in both directions:

- **Staff → Deaf person:** staff speak or type. EchoSign plays the matching sign clips,
  recorded by Deaf USL signers, with the English words in large text.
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
- It never invents signs. Every sign is a real clip recorded by a Deaf USL signer. When a
  clip has not been recorded yet, the app says so plainly: *"Sign not recorded yet: PAIN"*,
  and shows the English words instead.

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

## Add sign clips

The full recording guide is in [`assets/signs/README.md`](assets/signs/README.md). In short:

1. Record each sign with a Deaf USL signer. Name the file after its gloss: `PAIN.mp4`,
   `THANK-YOU.mp4` (MP4 or WebM, capitals and hyphens, as listed in the Sign clips screen).
2. Put the files in `assets/signs/`.
3. Run, from the project folder (Git Bash on Windows, Terminal on Mac/Linux):

   ```
   bash tools/list-assets.sh
   ```

   This updates the list of recorded clips and the offline file list. The offline cache
   version is a hash of the files, so it changes by itself.
4. Reload the app and open **Home → Sign clips**. Recorded clips show a green tick; tap one to
   preview it. **Check again** also warns you if a clip is in the folder but step 3 was skipped.

After changing a pack (`js/packs/*.js`), also run `node tools/build-sign-manifest.mjs` to
refresh the list of glosses the packs use.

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
the recorded clips, the sign tracking and recognition engines (`vendor/`, about 25 MB) and any
shipped model, is stored on the device by a service worker (`sw.js`). The top bar shows
**Offline ready** once that is done. In Chrome or Edge, Home also offers **Install EchoSign** so
it opens like an app.

Rerun `bash tools/list-assets.sh` whenever you change any file. Phones and laptops pick up the
new version the next time they open EchoSign online.

**While developing:** the worker serves saved copies, so an edit only shows after you rerun the
script and reload twice. Or, in DevTools → Application → Service workers, tick
**Update on reload**.

To test offline: open the app once with Live Server running, then in DevTools → Network choose
**Offline** and reload. Every screen and both flows keep working. (Live Server's own reload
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
- The camera (Sign answers, camera check, Record signs) never stores or sends video. Patient
  signing is turned into numbers in memory, used once, and dropped. Only volunteer samples
  from the Record signs tool are saved, on the staff laptop, under signer codes.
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
3. **Sign clips**: the checklist of recorded clips.

**Readiness** (all in `js/ml/readiness.js`): a sign is used only with 20+ samples from 2+
signers and 80%+ held-out accuracy. Recognition is on only when NOTHING is trained and 2+
answer signs are ready. **Testing mode** allows 1 signer; such answers are labelled "testing".

**For patients**, *Sign* then becomes the first way to answer a question whose answers are
ready signs. The camera runs only while answering by Sign (it stops when the person picks
another way to answer or leaves), tracking pauses while sign clips play, the guess is limited to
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
js/signs.js             sign clip player
js/sign-answer.js       patient "Sign" answers (camera, confirm, fall back)
js/vision/              camera, tracking (MediaPipe), features, sign segmenter, stick figure
js/ml/                  samples store, model (TensorFlow.js), readiness rules, recognition
js/screens/             settings, camera check, staff tools, recorder, training
vendor/                 MediaPipe and TensorFlow.js, pinned (see vendor/README.md)
assets/models/usl/      optional shipped sign recognition model
js/packs/*.js           clinic and hotel content (questions, glosses, pictures)
assets/signs/           recorded sign clips + recorded.json + manifest.json
sw.js                   offline service worker
tools/list-assets.sh    rebuilds the offline file list and the recorded-clips list
tests.html              unit tests (open in a browser; made-up data, nothing stored)
```

The `design/` folder holds the original design mockups. The app does not use it.
