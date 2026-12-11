// "Sign your answer" on the patient answer panel.
import { test, assert } from './runner.js';
import { AnswerPanel } from '../boards.js';
import { PACKS } from '../packs/index.js';

function panel(sent = []) {
  const p = new AnswerPanel(document.createElement('div'), { onAnswer: (a) => sent.push(a), onUrgent: () => {} });
  p.setPack(PACKS[0]);
  return p;
}
const yesno = { id: 't-yesno', text: 'Do you have pain?', gloss: ['YOU', 'PAIN'], type: 'yesno' };
const visible = (n) => !n.hidden;

test('shown with no trained signs: says so, never opens the camera', () => {
  const p = panel();
  p.setRecognition(null);
  p.setQuestion(yesno, { modes: [] }); // a YES/NO-only question
  assert(visible(p.seg) && visible(p.segSign), 'button shown');
  assert(p.mode !== 'sign', 'does not open by itself');
  p.setMode('sign');
  assert(visible(p.signEmpty) && /No signs trained yet, ask staff to train signs/.test(p.signEmpty.textContent));
  assert(p.signView.hidden, 'no camera view');
  p.setQuestion(null); // free answer (Talk)
  assert(visible(p.segSign));
});

test('trained signs: Sign comes first and the camera view opens', () => {
  const p = panel();
  p.setRecognition({ on: true, ready: new Set(['YES', 'NO']), testing: false });
  p.setQuestion(yesno);
  assert(p.mode === 'sign', `mode ${p.mode}`);
  assert(visible(p.signView) && p.signEmpty.hidden);
  p.stopSign();
});

test('recognition on, but nothing trained for this question', () => {
  const p = panel();
  p.setRecognition({ on: true, ready: new Set(['YES', 'NO']), testing: false });
  p.setQuestion({ id: 'x', text: 'Where?', gloss: ['WHERE'], type: 'picture', input: 'picture' });
  p.setMode('sign');
  assert(/No signs trained for this question yet/.test(p.signEmpty.textContent) && p.signView.hidden);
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
