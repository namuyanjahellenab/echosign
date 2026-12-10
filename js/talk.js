// Talk screen: staff speak, type or pick; the patient pane plays the matching sign clips.
import { $, el, icon } from './ui.js';
import { SignPlayer, glossLine } from './signs.js';
import { match } from './match.js';
import { packEntries, answerUrgency } from './packs/index.js';
import { createListener, micAvailable, micUnavailableReason, onMicAvailabilityChange, speak, canSpeak, stopSpeaking } from './speech.js';
import { AnswerPanel } from './boards.js';

const NO_MATCH = 'No sign for this yet — pick a question, or let the patient use the picture board or typing';

export function initTalk({ getPack, session }) {
  const player = new SignPlayer($('#talk-player'), {
    idleText: 'Signs for the patient show here.',
    onSequence: (s) => glossLine($('#talk-glosses'), s),
  });
  const input = $('#say-input');
  const clearBtn = $('#say-clear');
  const result = $('#say-result');
  const transcript = $('#mic-transcript');
  const micBtn = $('#mic-btn');
  const micLabel = $('#mic-label');
  const panes = $('#talk-panes');
  let pack = null;
  let entries = [];
  let pending = null;

  /* ---- answers from the patient / guest ---- */

  const answers = new AnswerPanel($('#talk-answers'), {
    onAnswer(answer) {
      const q = answers.question;
      const saved = session.addAnswer({
        questionId: q?.id || null,
        question: q?.text || null,
        ...answer,
      });
      const reason = answerUrgency(q, saved);
      if (reason) session.flagUrgent(reason);
      showAnswer(saved);
      speak(spokenText(saved));
    },
    onUrgent(reason) {
      session.flagUrgent(reason);
      if (navigator.vibrate && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate([200, 100, 200]);
    },
    onReplay() {
      player.replay();
    },
  });

  const spokenText = (a) => (a.kind === 'picture' ? a.value.join('. ') : a.text);

  let lastAnswer = null;
  function showAnswer(a) {
    lastAnswer = a;
    $('#answer-card').hidden = false;
    $('#answer-card').classList.toggle('is-urgent', !!a.urgent);
    $('#answer-card').classList.toggle('is-yes', a.value === 'YES');
    $('#answer-question').textContent = a.question ? `To: ${a.question}` : 'Not about a question';
    $('#answer-question').hidden = false;
    $('#answer-value').textContent = a.text;
    $('#answer-speak').hidden = !canSpeak;
    $('#answer-live').textContent = `${pack.person} answered: ${a.text}`;
  }
  $('#answer-speak').addEventListener('click', () => { if (lastAnswer) speak(spokenText(lastAnswer)); });

  function renderLog(s) {
    const log = s ? s.log : [];
    $('#answer-log').hidden = log.length === 0;
    $('#answer-log-count').textContent = String(log.length);
    $('#answer-log-list').replaceChildren(...log.slice().reverse().map((a) => el('li', { className: 'answer-log-item' }, [
      el('span', { className: 't-label-sm muted', textContent: a.question || 'Not about a question' }),
      el('span', { className: 't-title-md', textContent: a.text }),
    ])));
  }

  /* ---- signing ---- */

  function sign(entry, alternatives = []) {
    player.play({ glosses: entry.gloss, text: entry.text });
    answers.setQuestion(entry);
    session.addRecent({ text: entry.text, glosses: entry.gloss });
    showSigning(entry, alternatives);
    markCurrent(entry.text);
  }

  function showSigning(entry, alternatives) {
    const children = [
      el('div', { className: 'result-card' }, [
        el('p', { className: 't-label-md muted', textContent: 'Signing now' }),
        el('p', { className: 't-headline-md', textContent: entry.text }),
        el('p', { className: 'gloss-line', textContent: entry.gloss.join(' · ') }),
      ]),
    ];
    if (alternatives.length) {
      children.push(
        el('div', { className: 'did-you-mean' }, [
          el('p', { className: 't-label-md muted', textContent: 'Did you mean…?' }),
          el('div', { className: 'chip-row' }, alternatives.map((alt) => {
            const b = el('button', { type: 'button', className: 'chip' }, [el('span', { textContent: alt.text })]);
            b.addEventListener('click', () => sign(alt, alternatives.filter((a) => a !== alt).concat(entry)));
            return b;
          })),
        ]),
      );
    }
    result.replaceChildren(...children);
  }

  function showNoMatch() {
    result.replaceChildren(el('p', { className: 'notice' }, [icon('hand'), el('span', { textContent: NO_MATCH })]));
  }

  function signText(texts) {
    const { match: best, alternatives } = match(texts, entries);
    if (best) sign(best, alternatives);
    else showNoMatch(); // play nothing
  }

  function markCurrent(text) {
    for (const b of document.querySelectorAll('#question-list .q-item, #quick-phrases .chip')) {
      if (b.dataset.text === text) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    }
  }

  /* ---- typed text ---- */

  $('#say-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) { input.focus(); return; }
    transcript.hidden = true;
    signText(text);
  });
  input.addEventListener('input', () => { clearBtn.hidden = !input.value; });
  clearBtn.addEventListener('click', () => {
    input.value = '';
    clearBtn.hidden = true;
    input.focus();
  });

  /* ---- mic ---- */

  const listener = createListener({
    onInterim(text) {
      transcript.hidden = false;
      transcript.textContent = `Hearing: “${text}”`;
    },
    onFinal(alts) {
      transcript.hidden = false;
      transcript.textContent = `Heard: “${alts[0]}”`;
      signText(alts);
    },
    onError(message) {
      transcript.hidden = false;
      transcript.textContent = message;
    },
    onEnd() {
      setListening(false);
    },
  });

  function setListening(on) {
    micBtn.setAttribute('aria-pressed', String(on));
    micBtn.classList.toggle('is-listening', on);
    micLabel.textContent = on ? 'Listening… tap to stop' : 'Tap to speak';
  }

  micBtn.addEventListener('click', () => {
    if (!listener) return;
    if (listener.listening) {
      listener.finish();
    } else {
      transcript.hidden = false;
      transcript.textContent = 'Listening…';
      setListening(true);
      listener.start();
    }
  });

  function renderMic() {
    const ok = micAvailable();
    $('#mic-block').hidden = !ok;
    $('#mic-off').hidden = ok;
    $('#mic-off-text').textContent = micUnavailableReason() || '';
    if (!ok && listener?.listening) {
      listener.stop();
      setListening(false);
    }
  }
  onMicAvailabilityChange(renderMic);

  /* ---- pane swap (hand the laptop over) ---- */

  function renderSwap() {
    const onPatient = panes.dataset.focus === 'patient';
    $('#talk-swap').setAttribute('aria-pressed', String(onPatient));
    $('#talk-swap-label').textContent = onPatient ? 'Back to staff' : `Show ${pack?.person || 'patient'}`;
  }
  $('#talk-swap').addEventListener('click', () => {
    panes.dataset.focus = panes.dataset.focus === 'patient' ? 'staff' : 'patient';
    renderSwap();
    window.scrollTo(0, 0);
  });

  /* ---- pack lists ---- */

  function renderPack() {
    $('#talk-pack').textContent = pack.name;
    $('#pane-patient-label').textContent = `For the ${pack.person}`;
    $('#answer-who').textContent = pack.person.charAt(0).toUpperCase() + pack.person.slice(1);
    answers.setPack(pack);
    renderSwap();
    $('#quick-phrases').replaceChildren(
      ...pack.quickPhrases.map((p) => {
        const b = el('button', { type: 'button', className: 'chip chip-lg', dataset: { text: p.text } }, [el('span', { textContent: p.text })]);
        b.addEventListener('click', () => sign(p));
        return b;
      }),
    );

    const groups = new Map();
    for (const e of entries) {
      if (!groups.has(e.section)) groups.set(e.section, []);
      groups.get(e.section).push(e);
    }
    $('#question-list').replaceChildren(
      ...[...groups].map(([section, list]) =>
        el('details', { className: 'q-group', open: section !== 'Phrases' && section !== 'Visit summary' }, [
          el('summary', { className: 't-label-lg' }, [el('span', { textContent: section }), el('span', { className: 'q-count', textContent: String(list.length) })]),
          el('ul', { className: 'q-list' }, list.map((e) => {
            const b = el('button', { type: 'button', className: 'q-item', dataset: { text: e.text } }, [
              el('span', { className: 'q-text', textContent: e.text }),
              icon('chevron-right', 'icon icon-sm'),
            ]);
            b.addEventListener('click', () => sign(e));
            return el('li', {}, [b]);
          })),
        ]),
      ),
    );
  }

  /* ---- lifecycle ---- */

  function clearAll() {
    player.reset();
    input.value = '';
    clearBtn.hidden = true;
    result.replaceChildren();
    transcript.hidden = true;
    transcript.textContent = '';
    listener?.stop();
    setListening(false);
    markCurrent(null);
    answers.reset();
    lastAnswer = null;
    $('#answer-card').hidden = true;
    stopSpeaking();
  }

  session.subscribe((s) => {
    if (!s) clearAll();
    renderLog(s);
  });

  return {
    /** Called every time the Talk screen is shown. */
    enter() {
      const next = getPack();
      if (next !== pack) {
        pack = next;
        entries = packEntries(pack);
        renderPack();
      }
      renderMic();
      if (pending) {
        const item = pending;
        pending = null;
        player.play(item);
        const entry = entries.find((e) => e.text === item.text);
        if (entry) answers.setQuestion(entry);
        showSigning({ text: item.text, gloss: item.glosses }, []);
        markCurrent(item.text);
      }
    },
    /** Replay a phrase (from Recent) next time the screen is shown. */
    queue(item) {
      pending = item;
    },
    leave() {
      if (listener?.listening) { listener.stop(); setListening(false); }
    },
  };
}
