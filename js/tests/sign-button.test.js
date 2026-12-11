// "Sign your answer" on the patient answer panel.
import { test, assert } from './runner.js';
import { AnswerPanel } from '../boards.js';
import { PACKS } from '../packs/index.js';

function panel(sent = []) {
  const p = new AnswerPanel(document.createElement('div'), { onAnswer: (a) => sent.push(a), onUrgent: () => {} });
  p.setPack(PACKS[0]);
  // No real camera in the test page: count the starts instead.
  p.cameraStarts = 0;
  p.signer.view.start = async () => { p.cameraStarts++; };
  return p;
}
const yesno = { id: 't-yesno', text: 'Do you have pain?', gloss: ['YOU', 'PAIN'], type: 'yesno' };
const visible = (n) => !n.hidden;

test('no trained signs: tapping opens the camera preview at once, with the message and Close', () => {
  const p = panel();
  p.setRecognition(null);
  p.setQuestion(yesno, { modes: [] }); // a YES/NO-only question
  assert(visible(p.seg) && visible(p.segSign), 'button shown');
  assert(p.mode !== 'sign' && p.cameraStarts === 0, 'never opens the camera by itself');
  p.segSign.click();
  assert(p.mode === 'sign' && visible(p.signView), 'sign view shown');
  assert(p.cameraStarts === 1, 'camera started straight away');
  assert(p.signer.intro.hidden, 'no extra "Answer by signing" step');
  assert(visible(p.signer.overlay) && p.signer.noSignsText.textContent === 'No signs trained yet, ask staff to train signs.', p.signer.noSignsText.textContent);
  assert(p.signer.view.stage.contains(p.signer.overlay), 'the message is over the preview');
  p.signer.closeBtn.click();
  assert(p.mode !== 'sign' && p.signView.hidden && !p.signer.wanted, 'Close turns the camera off and goes back');
  p.setQuestion(null); // free answer (Talk)
  assert(visible(p.segSign));
});

test('no trained signs: nothing is recognised while the preview is on', () => {
  const p = panel();
  p.setRecognition(null);
  p.setQuestion(yesno);
  p.segSign.click();
  p.signer.watch();
  assert(p.signer.state !== 'watching', `state ${p.signer.state}`);
  p.stopSign();
});

test('trained signs: Sign comes first and the camera view opens without the message', () => {
  const p = panel();
  p.setRecognition({ on: true, ready: new Set(['YES', 'NO']), testing: false });
  p.setQuestion(yesno);
  assert(p.mode === 'sign', `mode ${p.mode}`);
  assert(visible(p.signView) && p.signer.overlay.hidden);
  p.stopSign();
});

test('recognition on, but nothing trained for this question', () => {
  const p = panel();
  p.setRecognition({ on: true, ready: new Set(['YES', 'NO']), testing: false });
  p.setQuestion({ id: 'x', text: 'Where?', gloss: ['WHERE'], type: 'picture', input: 'picture' });
  p.segSign.click();
  assert(visible(p.signView) && p.cameraStarts === 1);
  assert(/No signs trained for this question yet/.test(p.signer.noSignsText.textContent) && visible(p.signer.overlay));
  p.stopSign();
});

test('a recognised sign sends the English word to staff', () => {
  const sent = [];
  const p = panel(sent);
  p.setRecognition({ on: true, ready: new Set(['YES', 'NO']), testing: false });
  p.setQuestion(yesno);
  p.sendSigned({ gloss: 'YES', label: 'Yes', value: 'YES' }, 0.9);
  assert(sent[0]?.text === 'YES' && sent[0].via === 'sign' && sent[0].confidence === 0.9, JSON.stringify(sent[0]));
  p.stopSign();
});
