# Sign clips

Every sign EchoSign shows is a short video recorded by a **Deaf Ugandan Sign Language (USL) signer**.
EchoSign never makes up signs. If a clip is missing, the app says "Sign not recorded yet" and shows
the English words in large text instead.

## Which clips are needed

`manifest.json` in this folder lists every gloss the Clinic and Hotel packs use, with its English
meaning and the questions or phrases that use it. In the app, open **Home → Sign clips** to see
which ones are recorded and which are still missing.

The manifest is generated from the packs. After changing a pack (`js/packs/*.js`), run:

```
node tools/build-sign-manifest.mjs
```

## File names

- One file per gloss: `<GLOSS>.mp4`, for example `HELLO.mp4`, `PAIN.mp4`, `THANK-YOU.mp4`.
- Use the gloss exactly as it is in the manifest: **UPPER CASE**, hyphens kept.
  Names are case-sensitive on GitHub Pages: `pain.mp4` will not be found.
- WebM is also accepted (`PAIN.webm`). If both exist, the MP4 is used.

## Format

- MP4 with H.264 video (plays in every browser). WebM (VP9) is fine as a second choice.
- 720p or smaller. 480p is usually enough and keeps the app small.
- **No audio track.**
- Short: trim to the sign itself, with a few frames of stillness at the start and end so clips
  join smoothly when played one after another.
- Every clip of a set at the same size and frame rate.

## Framing

- Signer visible from the head to the waist, centred, hands always in frame.
- Plain, single-colour background that contrasts with skin and clothing.
- Good, even light on the face and hands; no strong shadows or back light.
- Plain top with no patterns or text.
- Camera at chest height, steady (use a tripod).

## Consent and review

- Clips must be recorded **by Deaf USL signers, with their informed, written consent** to the
  clips being used in EchoSign and published with the app.
- Each clip must be **checked by the Deaf community** (ideally a second Deaf signer or the
  Uganda National Association of the Deaf) for correctness and clarity before it is used with
  patients or guests.
- The gloss order in the packs is only a starting suggestion. The signers decide the real signs
  and their order; update the packs to match what they recorded.

## After adding clips

1. Drop the files into this folder.
2. Open **Home → Sign clips** and press **Check again**. The new clips show a green tick.
3. Once the offline service worker is in place: rerun `tools/list-assets.sh` and bump the cache
   version so the new clips are saved for offline use.
