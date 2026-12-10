// Avatar test (#avatar-test, staff only): checks the avatar model. Shows which bones and
// expressions it has, and has sliders that move a shoulder, elbow, wrist and finger so staff can
// see the rig turns the right way. Later steps add the test motion here.
import { $, el, icon } from '../ui.js';
import { restQuaternions, EXPRESSIONS, eulerToQuat } from '../avatar/rig.js';

const DEG = Math.PI / 180;

export function initAvatarTest() {
  let stage = null;
  const report = $('#avt-report');

  // Each slider: bone(s) and how its value (degrees) becomes an Euler rotation.
  const SLIDERS = [
    { id: 'shoulder', label: 'Shoulder: arm up / down', min: -20, max: 90, value: 0, apply: (s, v) => ({ [`${s}UpperArm`]: [0, 0, sign(s) * (72 - v)] }) },
    { id: 'forward', label: 'Shoulder: arm forward', min: 0, max: 90, value: 0, apply: (s, v) => ({ [`${s}UpperArm`]: [0, sign(s) * v, sign(s) * 72] }) },
    { id: 'elbow', label: 'Elbow bend', min: 0, max: 140, value: 18, apply: (s, v) => ({ [`${s}LowerArm`]: [0, sign(s) * v, 0] }) },
    { id: 'wrist', label: 'Wrist turn', min: -90, max: 90, value: 0, apply: (s, v) => ({ [`${s}Hand`]: [v, 0, sign(s) * 6] }) },
    { id: 'finger', label: 'Index finger bend', min: 0, max: 90, value: 14, apply: (s, v) => ({
      [`${s}IndexProximal`]: [0, 0, sign(s) * v],
      [`${s}IndexIntermediate`]: [0, 0, sign(s) * v * 1.2],
      [`${s}IndexDistal`]: [0, 0, sign(s) * v * 0.8],
    }) },
  ];
  // Normalised space: the right side bends with + and the left side with -.
  function sign(side) { return side === 'left' ? -1 : 1; }

  const side = () => $('input[name="avt-side"]:checked').value;
  const values = Object.fromEntries(SLIDERS.map((s) => [s.id, s.value]));

  const list = $('#avt-sliders');
  list.replaceChildren(...SLIDERS.map((s) => {
    const input = el('input', { type: 'range', className: 'range', id: `avt-${s.id}`, min: s.min, max: s.max, step: 1, value: s.value });
    const out = el('output', { className: 'set-value', htmlFor: `avt-${s.id}`, textContent: `${s.value}°` });
    input.addEventListener('input', () => {
      values[s.id] = Number(input.value);
      out.textContent = `${input.value}°`;
      input.setAttribute('aria-valuetext', `${input.value} degrees`);
      pose();
    });
    return el('div', { className: 'set-field' }, [
      el('div', { className: 'set-range-head' }, [el('label', { className: 'set-label-strong', htmlFor: `avt-${s.id}`, textContent: s.label }), out]),
      input,
    ]);
  }));

  function pose() {
    if (stage?.state !== 'ready') return;
    // One avatar canvas: moving a slider takes it back from the test-motion player.
    if (player && !$('#avt-player').hidden) closePlayer();
    stage.attach();
    const q = restQuaternions();
    const s = side();
    // "forward" and "shoulder" both drive the upper arm: combine them.
    const euler = {};
    for (const sl of SLIDERS) Object.assign(euler, sl.apply(s, values[sl.id]));
    euler[`${s}UpperArm`] = [0, sign(s) * values.forward, sign(s) * (72 - values.shoulder)];
    for (const [bone, e] of Object.entries(euler)) q[bone] = eulerToQuat(...e.map((d) => d * DEG));
    stage.setPose(q);
    stage.requestRender();
  }

  for (const r of document.querySelectorAll('input[name="avt-side"]')) r.addEventListener('change', () => { stage?.restPose(); pose(); });
  $('#avt-reset').addEventListener('click', () => {
    for (const s of SLIDERS) {
      const input = $(`#avt-${s.id}`);
      input.value = String(s.value);
      input.dispatchEvent(new Event('input')); // updates the number shown and the pose
    }
  });

  function renderReport() {
    if (stage.state !== 'ready') {
      report.replaceChildren(el('p', { className: 'notice', textContent: stage.error?.message || 'The avatar is not loaded.' }));
      return;
    }
    const r = stage.report;
    const row = (name, ok) => el('li', { className: ok ? 'is-ok' : 'is-missing' }, [el('span', { textContent: `${ok ? '✓' : '✗'} ${name}` })]);
    const presetMissing = EXPRESSIONS.preset.filter((n) => !r.preset[n]);
    const customHave = EXPRESSIONS.custom.filter((n) => r.custom[n]);
    report.replaceChildren(
      el('p', { className: 't-body-lg', textContent: `Model: ${stage.vrm.meta?.name || 'unnamed'} (VRM ${stage.vrm.meta?.metaVersion === '0' ? '0.x' : '1.0'}). All ${Object.keys(stage.bones).length} bones EchoSign uses were found, including every finger bone.` }),
      el('h3', { className: 't-title-md', textContent: 'Expressions' }),
      el('ul', { className: 'avt-list' }, [
        ...EXPRESSIONS.preset.map((n) => row(n, r.preset[n])),
        ...EXPRESSIONS.custom.map((n) => row(n, r.custom[n])),
      ]),
      el('p', { className: 't-body-md', textContent: [
        presetMissing.length ? `Missing presets: ${presetMissing.join(', ')}.` : 'Every preset expression is there (mouth shapes, emotions, blink).',
        customHave.length ? `Custom: ${customHave.join(', ')}.` : 'No brow expressions (browUp, browDown), squint, cheekPuff or tongueOut: the avatar cannot raise or furrow its brows, which USL uses to mark yes/no and wh- questions. Add browUp and browDown to the model in Blender or VRoid.',
      ].join(' ') }),
      el('p', { className: 't-label-md muted', textContent: `All expressions in the model: ${r.all.join(', ')}` }),
    );
  }

  // Test motion: a hand-made wave that checks the player. It is not a sign and only plays here.
  let player = null;
  const card = $('#avt-motion-card');
  card.replaceChildren(
    el('h2', { className: 't-title-lg', textContent: 'Test motion' }),
    el('p', { className: 't-body-md muted', textContent: 'A wave made by hand to check playback, blending, Replay and Slow. It is not a USL sign and patients never see it.' }),
    el('button', { type: 'button', className: 'btn btn-filled', id: 'avt-play-wave' }, [icon('play'), el('span', { textContent: 'Play test wave' })]),
  );
  function closePlayer() {
    player.reset();
    $('#avt-player').hidden = true;
    $('#avt-stage').hidden = false;
  }
  $('#avt-play-wave').addEventListener('click', async () => {
    const box = $('#avt-player');
    if (!player) {
      const { AvatarPlayer } = await import('../avatar/player.js');
      player = new AvatarPlayer(box, { test: true, idleText: 'Test motion' });
    }
    box.hidden = false;
    $('#avt-stage').hidden = true;
    await player.show();
    player.play({ glosses: ['_TEST_WAVE'], text: 'Test motion, not a sign' });
  });

  return {
    async enter() {
      if (!stage) {
        // three.js is loaded only when an avatar is first needed.
        const { AvatarStage } = await import('../avatar/scene.js');
        stage = new AvatarStage($('#avt-stage'));
        stage.setFallbackText('Avatar test');
      }
      if (player) closePlayer();
      stage.ready.then(() => { stage.attach(); pose(); renderReport(); }, () => renderReport());
    },
  };
}
