# Avatar model

`echosign.vrm` is a **stand-in** until EchoSign's own avatar is made (VRoid Studio, VRM 1.0,
texture size 1024; see the avatar prompt). Replace the file with the real one under the same
name, then run `bash tools/list-assets.sh`.

## The stand-in

- Model: **VRM1_Constraint_Twist_Sample** by pixiv Inc., from the VRM Consortium's samples:
  https://github.com/vrm-c/vrm-specification/tree/master/samples/VRM1_Constraint_Twist_Sample
- Licence: **VRM Public License 1.0** (https://vrm.dev/licenses/1.0/). The model's own licence
  data says: avatar use by everyone, commercial use by corporations allowed, redistribution
  allowed, modification and redistribution of changes allowed, credit not required. Use that
  is anti-social or hateful is not allowed.
- Changed for EchoSign (allowed by the licence): two textures made smaller so the file is
  under 10 MB: the body normal map 2048 → 1024 px and the thumbnail 2048 → 512 px
  (10.8 MB → 7.2 MB). Nothing else changed.
- Original SHA-256: `12c2b97e95e700783a6a550dc0eee2d7880aeedccef9ae67bc4c5a2f0f2631a2`;
  this file: `01c393a68d84da20e8aa261e170e07573b1af68e1a9d8415b07bb6b2e4355e68`.

It has every humanoid bone EchoSign needs, including all finger bones, and the standard
expressions (happy, angry, sad, surprised, relaxed, aa, ih, ou, ee, oh, blink, look…), but
**no brow expressions** (browUp, browDown), which USL facial grammar needs. Add them in
Blender or VRoid for the real avatar.

## Signs

`signs/` holds approved motion files (`<GLOSS>.motion.json`), captured from Deaf USL signers
in the Sign studio and approved by a Deaf reviewer, plus `signs/index.json`.
