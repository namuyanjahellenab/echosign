// Visit flow screen (#visit/<step id>), driven entirely by the pack's `steps`.
//   form       reception / check-in: every question needed before moving on
//   questions  triage / room / checkout checklist
//   summary    answer cards, recap to the person, end the visit
import { $, el, fill, icon, timeFmt } from './ui.js';
import { SignPlayer, glossLine } from './signs.js';
import { AnswerPanel, NumberAnswer, ChoiceBoard, withUnit } from './boards.js';
import { speak, canSpeak, stopSpeaking } from './speech.js';
import { stepRoute, findQuestion, answerUrgency } from './packs/index.js';
import { currentRecognition } from './ml/recognise.js';

const AUTO_NEXT_MS = 1500; // form: pause before asking the next question, so the person sees "Sent"

export function initVisit({ session, getPack, onEndRequested }) {
  const staff = $('#visit-staff');
  const panes = $('#visit-panes');
  let pack = null;
  let step = null;
  let current = null;      // question being asked
  let tab = 'questions';   // questions step: 'questions' | 'phrases'
  let autoNext = 0;
  let recapAsked = false;

  // Sign tracking pauses while a sign clip plays (never both at full rate).
  const player = new SignPlayer($('#visit-player'), {
    idleText: 'Signs show here.',
    onPlay: () => panel.pauseSign(),
    onFinish: () => panel.resumeSign(),
    onSequence: (s) => glossLine($('#visit-glosses'), s),
  });
  const panel = new AnswerPanel($('#visit-answer'), {
    onAnswer: (a) => receive(a),
    onUrgent: raiseUrgent,
    onReplay: () => player.replay(),
    onSigning: (on) => {
      const note = $('#visit-signing');
      note.hidden = !on;
      if (on) note.querySelector('span').textContent = `${personCap()} is signing…`;
    },
  });

  /* ---- sign answers: on only when a ready model exists (js/ml/readiness.js) ---- */
  async function refreshRecognition() {
    let st = null;
    try { st = await currentRecognition(); } catch { st = null; }
    const was = panel.recog;
    panel.setRecognition(st?.on ? st : null);
    const changed = (was?.on || false) !== (st?.on || false) || [...(was?.ready || [])].join() !== [...(st?.ready || [])].join() || was?.testing !== st?.testing;
    if (changed && step && current && step.kind !== 'summary' && !$('#visit-answer').hidden) setToolFor(current);
  }
  window.addEventListener('echosign:model', refreshRecognition);
  // Never leave the camera on in the background.
  document.addEventListener('visibilitychange', () => { if (document.hidden) panel.stopSign(); });
  window.addEventListener('pagehide', () => panel.stopSign());
  window.addEventListener('echosign:pref', (e) => { if (e.detail.name === 'testingMode') refreshRecognition(); });
  const numberAns = new NumberAnswer($('#visit-number'), {
    onAnswer: (a) => receive(a),
    onConfirmShown: () => pack.confirm && player.play({ glosses: pack.confirm.gloss, text: pack.confirm.text }),
  });
  const choice = new ChoiceBoard($('#visit-choice'), { onAnswer: (a) => receive(a) });

  /* ---------------------------------------------------------------- helpers */

  const S = () => session.current();
  const answerOf = (id) => S()?.answers[id] || null;
  const skipped = () => new Set(session.getMeta('skipped', []));
  const personCap = () => pack.person.charAt(0).toUpperCase() + pack.person.slice(1);
  const spoken = (a) => (a.kind === 'picture' && Array.isArray(a.value) ? a.value.join('. ') : a.text);

  function raiseUrgent(reason) {
    session.flagUrgent(reason);
    if (navigator.vibrate && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate([200, 100, 200]);
  }

  function stepDone(s) {
    if (s.kind === 'form') return s.questions.every((q) => answerOf(q.id));
    if (s.kind === 'questions') {
      const sk = skipped();
      return s.questions.every((q) => answerOf(q.id) || sk.has(q.id));
    }
    return false;
  }

  /** The first form step before `target` that is not finished, if any. */
  function blockingStep(target) {
    for (const s of pack.steps) {
      if (s === target) return null;
      if (s.kind === 'form' && !stepDone(s)) return s;
    }
    return null;
  }

  function nextStep() {
    const i = pack.steps.indexOf(step);
    return pack.steps[i + 1] || null;
  }

  function nextQuestion(from = current) {
    const sk = skipped();
    const qs = step.questions;
    const start = Math.max(0, qs.indexOf(from));
    for (let k = 1; k <= qs.length; k++) {
      const q = qs[(start + k) % qs.length];
      if (!answerOf(q.id) && !sk.has(q.id) && q !== from) return q;
    }
    return null;
  }

  /** Re-render while keeping keyboard focus on the same control. */
  function keepFocus(render) {
    const key = document.activeElement?.dataset?.fk;
    render();
    if (key) staff.querySelector(`[data-fk="${CSS.escape(key)}"]`)?.focus();
  }

  /* ---------------------------------------------------------------- signing and asking */

  function sign(entry, glosses = entry.gloss) {
    player.play({ glosses, text: entry.text });
    session.addRecent({ text: entry.text, glosses });
  }

  function showTool(which) {
    if (which !== 'answer') panel.stopSign(); // release the camera
    $('#visit-answer').hidden = which !== 'answer';
    $('#visit-number').hidden = which !== 'number';
    $('#visit-choice').hidden = which !== 'choice';
    $('#visit-recap').hidden = which !== 'recap';
  }

  function setToolFor(q) {
    if (step.kind !== 'form') {
      panel.setQuestion(q);
      showTool('answer');
      return;
    }
    switch (q.input) {
      case 'number': numberAns.start(q); showTool('number'); break;
      case 'choice': choice.start(q); showTool('choice'); break;
      case 'picture': panel.setQuestion(q, { modes: ['picture'], maxSelect: q.max }); showTool('answer'); break;
      case 'yesno': panel.setQuestion(q, { modes: [] }); showTool('answer'); break;
      default: panel.setQuestion(q, { modes: ['type'] }); showTool('answer');
    }
  }

  function ask(q, { play = true } = {}) {
    clearTimeout(autoNext);
    current = q;
    session.setMeta(`current:${step.id}`, q.id);
    if (play) sign(q);
    setToolFor(q);
    $('#visit-sent').hidden = true;
    keepFocus(renderStaff);
  }

  /* ---------------------------------------------------------------- answers */

  function receive(answer) {
    const q = current;
    const saved = session.addAnswer({ questionId: q?.id || null, question: q?.text || null, ...answer });
    const reason = answerUrgency(q, saved);
    if (reason) raiseUrgent(reason);
    if (q) {
      const sk = skipped();
      if (sk.delete(q.id)) session.setMeta('skipped', [...sk]);
    }
    speak(spoken(saved));
    if (answer.kind === 'number' || answer.kind === 'choice') {
      const sent = $('#visit-sent');
      sent.hidden = false;
      sent.replaceChildren(icon('check'), el('span', { textContent: `Sent to staff: ${saved.text}` }));
    }
    renderSteps();
    keepFocus(renderStaff);

    if (step.kind === 'form' && answer.kind !== 'staff') {
      const next = nextQuestion(q);
      if (next) {
        const atStep = step;
        autoNext = setTimeout(() => { if (step === atStep && current === q) ask(next); }, AUTO_NEXT_MS);
      }
    }
  }

  /* ---------------------------------------------------------------- top: steps */

  function renderSteps() {
    $('#visit-steps').replaceChildren(el('ol', { className: 'flow-list' }, pack.steps.map((s, i) => {
      const done = stepDone(s);
      const locked = !!blockingStep(s);
      const isCurrent = s === step;
      const b = el('button', {
        type: 'button',
        className: 'flow-step',
        disabled: locked,
        'aria-current': isCurrent ? 'step' : 'false',
      }, [
        el('span', { className: `flow-num${done ? ' is-done' : ''}` }, [done ? icon('check', 'icon icon-sm') : el('span', { textContent: String(i + 1) })]),
        el('span', { textContent: s.title }),
      ]);
      b.addEventListener('click', () => { location.hash = `#${stepRoute(s)}`; });
      return el('li', {}, [b]);
    })));
  }

  /* ---------------------------------------------------------------- staff: shared bits */

  function answerCard(a, label = `${personCap()} answered`) {
    if (!a) return null;
    const via = a.via === 'sign' && !a.edited ? ` · via sign, ${Math.round((a.confidence || 0) * 100)}%${a.testing ? ' (testing)' : ''}` : '';
    const card = el('div', { className: `answer-card${a.urgent ? ' is-urgent' : ''}${a.value === 'YES' ? ' is-yes' : ''}` }, [
      el('p', { className: 't-label-md answer-who', textContent: a.edited ? 'Edited by staff' : a.kind === 'staff' ? 'Entered by staff' : `${label}${via}` }),
      el('p', { className: 'answer-value', textContent: a.text }),
    ]);
    if (canSpeak) {
      const b = el('button', { type: 'button', className: 'btn btn-tonal', dataset: { fk: 'speak' } }, [icon('speaker'), el('span', { textContent: 'Read aloud again' })]);
      b.addEventListener('click', () => speak(spoken(a)));
      card.append(b);
    }
    return card;
  }

  function nowAsking(q) {
    const repeat = el('button', { type: 'button', className: 'btn btn-tonal', dataset: { fk: 'repeat' } }, [icon('replay'), el('span', { textContent: 'Repeat' })]);
    repeat.addEventListener('click', () => sign(q));
    return el('div', { className: 'now-asking' }, [
      el('p', { className: 't-label-md muted', textContent: 'Now asking' }),
      el('p', { className: 't-headline-md', textContent: q.text }),
      el('div', { className: 'btn-row' }, [repeat]),
    ]);
  }

  function goNextButton(enabled, helper) {
    const ns = nextStep();
    if (!ns) return null;
    const b = el('button', { type: 'button', className: 'btn btn-primary btn-xl', disabled: !enabled, dataset: { fk: 'go-next' } }, [
      el('span', { textContent: `Go to ${ns.title.toLowerCase()}` }),
      icon('arrow-right'),
    ]);
    b.addEventListener('click', () => { location.hash = `#${stepRoute(ns)}`; });
    return el('div', { className: 'step-footer' }, [b, !enabled && helper ? el('p', { className: 't-body-md muted', textContent: helper }) : null]);
  }

  /** Staff can type an answer on the person's behalf. */
  function staffEntry(q) {
    if (q.input === 'choice' || q.input === 'yesno') {
      const opts = q.input === 'choice' ? q.options.map((o) => [o.id, o.label]) : [['YES', 'Yes'], ['NO', 'No']];
      return el('div', { className: 'staff-entry' }, [
        el('p', { className: 't-label-md muted', textContent: 'Or choose for them' }),
        el('div', { className: 'chip-row' }, opts.map(([value, label]) => {
          const b = el('button', { type: 'button', className: 'chip', dataset: { fk: `opt-${value}` } }, [el('span', { textContent: label })]);
          b.addEventListener('click', () => receive({ kind: 'staff', value, text: label }));
          return b;
        })),
      ]);
    }
    const id = `staff-input-${q.id}`;
    const input = el('input', {
      id, className: 'text-input', type: q.input === 'number' ? 'number' : 'text',
      autocomplete: 'off', spellcheck: false, inputMode: q.input === 'number' ? 'numeric' : 'text',
    });
    const save = el('button', { type: 'submit', className: 'btn btn-tonal' }, [icon('check'), el('span', { textContent: 'Save' })]);
    const form = el('form', { className: 'staff-entry', autocomplete: 'off' }, [
      el('label', { className: 't-label-md muted', htmlFor: id, textContent: 'Or type the answer yourself' }),
      el('div', { className: 'say-row' }, [el('div', { className: 'input-wrap' }, [input]), save]),
    ]);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = input.value.trim();
      if (!v) return;
      if (q.input === 'number') {
        const n = Number(v);
        if (!Number.isFinite(n) || n < 0 || (q.max && n > q.max)) { input.setCustomValidity(`Enter a number from 0 to ${q.max}`); input.reportValidity(); return; }
        receive({ kind: 'staff', value: n, text: withUnit(n, q) });
      } else {
        receive({ kind: 'staff', value: v, text: v });
      }
    });
    input.addEventListener('input', () => input.setCustomValidity(''));
    return form;
  }

  /* ---------------------------------------------------------------- staff: form step */

  function renderForm() {
    const qs = step.questions;
    const doneCount = qs.filter((q) => answerOf(q.id)).length;

    const list = el('ol', { className: 'form-steps' }, qs.map((q, i) => {
      const a = answerOf(q.id);
      const b = el('button', { type: 'button', className: 'form-step', 'aria-current': String(q === current), dataset: { fk: `field-${q.id}` } }, [
        el('span', { className: `flow-num${a ? ' is-done' : ''}` }, [a ? icon('check', 'icon icon-sm') : el('span', { textContent: String(i + 1) })]),
        el('span', { className: 'form-step-text' }, [
          el('span', { className: 't-title-md', textContent: q.label }),
          el('span', { className: 't-body-md muted', textContent: a ? a.text : 'Not answered yet' }),
        ]),
      ]);
      b.addEventListener('click', () => ask(q));
      return el('li', {}, [b]);
    }));

    fill(staff,
      el('p', { className: 't-label-lg', textContent: `${doneCount} of ${qs.length} done` }),
      list,
      current ? nowAsking(current) : null,
      current ? answerCard(answerOf(current.id)) : null,
      current ? staffEntry(current) : null,
      goNextButton(doneCount === qs.length, `Finish all ${qs.length} steps`),
    );
  }

  /* ---------------------------------------------------------------- staff: questions step */

  function renderQuestions() {
    const qs = step.questions;
    const sk = skipped();
    const answered = qs.filter((q) => answerOf(q.id)).length;

    const progress = el('div', { className: 'q-progress' }, [
      el('p', { className: 't-title-lg', textContent: `${answered} of ${qs.length} answered` }),
      el('div', { className: 'progress', 'aria-hidden': 'true' }, [el('span', { style: `width:${(answered / qs.length) * 100}%` })]),
    ]);

    const tabs = el('div', { className: 'segmented segmented-wide', role: 'group', 'aria-label': 'Show' }, ['questions', 'phrases'].map((t) => {
      const b = el('button', { type: 'button', className: 'seg', 'aria-pressed': String(tab === t), textContent: t === 'questions' ? 'Questions' : 'Phrases', dataset: { fk: `tab-${t}` } });
      b.addEventListener('click', () => { tab = t; keepFocus(renderStaff); });
      return b;
    }));

    let body;
    if (tab === 'phrases') {
      body = el('div', { className: 'chip-row' }, pack.phrases.map((p) => {
        const b = el('button', { type: 'button', className: 'chip chip-lg', dataset: { fk: `phrase-${p.id}` } }, [el('span', { textContent: p.text })]);
        b.addEventListener('click', () => { sign(p); if (p.type !== 'phrase') panel.setQuestion(p); });
        return b;
      }));
    } else {
      const list = el('ol', { className: 'checklist' }, qs.map((q) => {
        const a = answerOf(q.id);
        const status = a ? 'done' : sk.has(q.id) ? 'skipped' : 'open';
        const b = el('button', { type: 'button', className: `check-item is-${status}`, 'aria-current': String(q === current), dataset: { fk: `q-${q.id}` } }, [
          el('span', { className: `flow-num${a ? ' is-done' : ''}` }, [a ? icon('check', 'icon icon-sm') : sk.has(q.id) ? icon('skip', 'icon icon-sm') : el('span', { textContent: String(qs.indexOf(q) + 1) })]),
          el('span', { className: 'form-step-text' }, [
            el('span', { className: 't-body-lg', textContent: q.text }),
            a ? el('span', { className: 't-label-md answer-inline', textContent: a.text }) : status === 'skipped' ? el('span', { className: 't-label-md muted', textContent: 'Skipped' }) : null,
          ]),
        ]);
        b.addEventListener('click', () => ask(q));
        return el('li', {}, [b]);
      }));

      const controls = current ? (() => {
        const rephrase = el('button', { type: 'button', className: 'btn btn-tonal', disabled: !current.altGloss, dataset: { fk: 'rephrase' } }, [icon('chat'), el('span', { textContent: 'Rephrase' })]);
        if (!current.altGloss) rephrase.title = 'No other way to sign this question yet';
        rephrase.addEventListener('click', () => sign(current, current.altGloss));
        const skip = el('button', { type: 'button', className: 'btn btn-tonal', dataset: { fk: 'skip' } }, [icon('skip'), el('span', { textContent: 'Skip' })]);
        skip.addEventListener('click', () => {
          const s = skipped(); s.add(current.id); session.setMeta('skipped', [...s]);
          const n = nextQuestion();
          if (n) ask(n); else { renderSteps(); keepFocus(renderStaff); }
        });
        const interp = session.getMeta('interpreterAt');
        const interpreter = el('button', { type: 'button', className: 'btn btn-tonal btn-toggle', 'aria-pressed': String(!!interp), dataset: { fk: 'interpreter' } }, [icon('person'), el('span', { textContent: interp ? 'Interpreter requested' : 'Request interpreter' })]);
        interpreter.addEventListener('click', () => {
          session.setMeta('interpreterAt', interp ? null : Date.now());
          keepFocus(renderStaff);
        });
        const repeat = el('button', { type: 'button', className: 'btn btn-tonal', dataset: { fk: 'repeat' } }, [icon('replay'), el('span', { textContent: 'Repeat' })]);
        repeat.addEventListener('click', () => sign(current));
        return el('div', { className: 'btn-row' }, [repeat, rephrase, skip, interpreter]);
      })() : null;

      const n = nextQuestion();
      let hint;
      if (n) {
        const askNext = el('button', { type: 'button', className: 'btn btn-primary', dataset: { fk: 'ask-next' } }, [el('span', { textContent: 'Ask next' }), icon('arrow-right')]);
        askNext.addEventListener('click', () => ask(n));
        hint = el('div', { className: 'next-hint' }, [el('p', { className: 't-body-lg' }, [el('span', { className: 'muted', textContent: 'Next step: ' }), el('span', { textContent: n.text })]), askNext]);
      } else {
        const ns = nextStep();
        hint = el('div', { className: 'next-hint' }, [el('p', { className: 't-body-lg', textContent: ns ? `All questions done. Next step: ${ns.title.toLowerCase()}.` : 'All questions done.' })]);
      }

      body = el('div', { className: 'staff-stack' }, [
        current ? el('div', { className: 'now-asking' }, [
          el('p', { className: 't-label-md muted', textContent: 'Now asking' }),
          el('p', { className: 't-headline-md', textContent: current.text }),
        ]) : null,
        controls,
        current ? answerCard(answerOf(current.id)) : null,
        hint,
        list,
      ]);
    }

    staff.replaceChildren(progress, tabs, body, goNextButton(true));
  }

  /* ---------------------------------------------------------------- summary */

  function fieldValue(f) {
    return answerOf(f.from);
  }

  function renderSummary() {
    const s = S();
    const parts = [];

    if (s?.urgent.length) {
      parts.push(el('section', { className: 'urgent-box', 'aria-labelledby': 'urgent-box-title' }, [
        el('h3', { id: 'urgent-box-title', className: 't-title-lg' }, [icon('help'), el('span', { textContent: 'Urgent' })]),
        el('ul', {}, s.urgent.map((u) => el('li', { className: 't-body-lg' }, [
          el('span', { textContent: u.reason === 'help' ? 'HELP button pressed' : u.reason }),
          el('span', { className: 'urgent-time', textContent: ` · ${timeFmt.format(u.at)}` }),
        ]))),
      ]));
    }

    const interp = session.getMeta('interpreterAt');
    if (interp) parts.push(el('p', { className: 'notice' }, [icon('person'), el('span', { textContent: `Interpreter requested at ${timeFmt.format(interp)}` })]));

    const recap = session.getMeta('recap');
    if (recap) {
      parts.push(el('p', { className: `notice recap-result is-${recap === 'YES' ? 'yes' : 'no'}` }, [
        icon(recap === 'YES' ? 'check' : 'help'),
        el('span', { textContent: recap === 'YES' ? `${personCap()} confirmed these answers are correct` : `${personCap()} said these answers are NOT correct — check them together` }),
      ]));
    }

    const fieldIds = new Set(step.fields.map((f) => f.from));
    const cards = step.fields.map((f) => summaryCard(f.label, f.from, fieldValue(f)));
    parts.push(el('div', { className: 'summary-grid' }, cards));

    const others = Object.values(s?.answers || {}).filter((a) => a.questionId && !fieldIds.has(a.questionId));
    if (others.length) {
      parts.push(el('h3', { className: 't-title-lg', textContent: 'Other answers' }));
      parts.push(el('div', { className: 'summary-grid' }, others.map((a) => summaryCard(a.question || a.questionId, a.questionId, a))));
    }
    const free = (s?.log || []).filter((a) => !a.questionId);
    if (free.length) {
      parts.push(el('h3', { className: 't-title-lg', textContent: `Things the ${pack.person} told you` }));
      parts.push(el('ul', { className: 'free-list' }, free.map((a) => el('li', { className: 't-body-lg', textContent: `${timeFmt.format(a.at)} · ${a.text}` }))));
    }

    const recapBtn = el('button', { type: 'button', className: 'btn btn-primary btn-xl', dataset: { fk: 'recap' } }, [icon('hand'), el('span', { textContent: `Sign recap to ${pack.person}` })]);
    recapBtn.addEventListener('click', () => {
      recapAsked = true;
      if (pack.recap) {
        const glosses = [...pack.recap.gloss, ...(pack.confirm?.gloss || [])];
        player.play({ glosses, text: `${pack.recap.text}. ${pack.confirm?.text || ''}`.trim() });
        session.addRecent({ text: pack.recap.text, glosses });
      }
      renderRecap();
    });

    const endBtn = el('button', { type: 'button', className: 'btn btn-danger-tonal btn-xl', dataset: { fk: 'end' } }, [icon('erase'), el('span', { textContent: pack.endLabel || 'End visit' })]);
    endBtn.addEventListener('click', () => onEndRequested(pack));

    parts.push(el('div', { className: 'summary-actions' }, [
      recapBtn,
      el('div', { className: 'end-wrap' }, [endBtn, el('p', { className: 't-body-md muted', textContent: 'All data will be erased' })]),
    ]));

    staff.replaceChildren(...parts);
  }

  function summaryCard(label, questionId, a) {
    const edit = el('button', { type: 'button', className: 'btn btn-ghost btn-edit', dataset: { fk: `edit-${questionId}` } }, [icon('edit'), el('span', { textContent: 'Edit' })]);
    edit.setAttribute('aria-label', `Edit ${label}`);
    edit.addEventListener('click', () => openEdit(label, questionId, a));
    return el('article', { className: `summary-card${a ? '' : ' is-empty'}${a?.urgent ? ' is-urgent' : ''}` }, [
      el('div', { className: 'summary-card-text' }, [
        el('p', { className: 't-label-md muted', textContent: label }),
        el('p', { className: 't-title-lg', textContent: a ? a.text : 'Not answered' }),
        a?.edited ? el('p', { className: 't-label-sm muted', textContent: 'Edited by staff' }) : null,
      ]),
      edit,
    ]);
  }

  function openEdit(label, questionId, a) {
    const dialog = $('#edit-dialog');
    const input = $('#edit-input');
    $('#edit-title').textContent = `Edit ${label.toLowerCase()}`;
    $('#edit-form').querySelector('label').textContent = label;
    const fq = findQuestion(pack, questionId);
    const isNumber = fq?.input === 'number';
    input.value = a ? (isNumber && typeof a.value === 'number' ? String(a.value) : a.text) : '';
    dialog.returnValue = '';
    dialog.showModal();
    input.focus();
    input.select();
    dialog.onclose = () => {
      if (dialog.returnValue === 'save') {
        const v = input.value.trim();
        if (v) {
          const text = isNumber && /^\d+$/.test(v) ? withUnit(Number(v), fq) : v; // "35" -> "35 years"
          session.editAnswer(questionId, text, fq?.text || label);
          keepFocus(renderStaff);
          if (step.kind === 'summary') renderRecap();
        }
      }
      staff.querySelector(`[data-fk="edit-${CSS.escape(questionId)}"]`)?.focus();
    };
  }

  /** Patient side on the summary: their answers in large text, then YES / NO. */
  function renderRecap() {
    const rows = step.fields
      .map((f) => [f.label, fieldValue(f)])
      .filter(([, a]) => a)
      .map(([label, a]) => el('div', { className: 'recap-row' }, [
        el('dt', { className: 't-label-lg muted', textContent: label }),
        el('dd', { className: 'recap-value', textContent: a.text }),
      ]));

    const yes = el('button', { type: 'button', className: 'btn yesno-btn is-yes' }, [el('span', { textContent: 'YES' })]);
    const no = el('button', { type: 'button', className: 'btn yesno-btn is-no' }, [el('span', { textContent: 'NO' })]);
    const answer = (v) => {
      session.setMeta('recap', v);
      speak(v === 'YES' ? `${pack.person} says the answers are correct` : `${pack.person} says the answers are not correct`);
      renderRecap();
      keepFocus(renderStaff);
    };
    yes.addEventListener('click', () => answer('YES'));
    no.addEventListener('click', () => answer('NO'));

    const done = session.getMeta('recap');
    fill($('#visit-recap'),
      el('h3', { className: 'pane-sub', textContent: 'Your answers' }),
      rows.length ? el('dl', { className: 'recap-list' }, rows) : el('p', { className: 'muted', textContent: 'No answers yet.' }),
      recapAsked || done ? el('p', { className: 'type-q', textContent: 'Is this correct?' }) : el('p', { className: 'muted', textContent: 'Staff will check these with you.' }),
      recapAsked || done ? el('div', { className: 'yesno' }, [yes, no]) : null,
      done ? el('p', { className: 'sent-note' }, [icon('check'), el('span', { textContent: `Sent to staff: ${done}` })]) : null,
    );
  }

  /* ---------------------------------------------------------------- render */

  function renderStaff() {
    if (!step) return;
    if (step.kind === 'form') renderForm();
    else if (step.kind === 'questions') renderQuestions();
    else renderSummary();
  }

  /* ---------------------------------------------------------------- pane swap */

  function renderSwap() {
    const onPatient = panes.dataset.focus === 'patient';
    $('#visit-swap').setAttribute('aria-pressed', String(onPatient));
    $('#visit-swap-label').textContent = onPatient ? 'Back to staff' : `Show ${pack?.person || 'patient'}`;
  }
  $('#visit-swap').addEventListener('click', () => {
    panes.dataset.focus = panes.dataset.focus === 'patient' ? 'staff' : 'patient';
    renderSwap();
    window.scrollTo(0, 0);
  });

  /* ---------------------------------------------------------------- lifecycle */

  session.subscribe((s) => {
    if (!s) {
      clearTimeout(autoNext);
      player.reset();
      panel.reset();
      $('#visit-signing').hidden = true;
      current = null;
      step = null;
      recapAsked = false;
      tab = 'questions';
      panes.dataset.focus = 'staff';
      $('#visit-sent').hidden = true;
      $('#visit-recap').replaceChildren();
      stopSpeaking();
    }
  });

  return {
    enter(stepId) {
      const p = getPack();
      session.begin(p.id);
      pack = p;
      panel.setPack(pack);
      refreshRecognition();

      const target = pack.steps.find((s) => s.id === stepId) || pack.steps[0];
      const blocked = blockingStep(target);
      if (blocked) { location.replace(`#${stepRoute(blocked)}`); return; }
      if (target.id !== stepId) { location.replace(`#${stepRoute(target)}`); return; }

      const changed = target !== step;
      step = target;
      session.setMeta('step', step.id);
      $('#visit-title').textContent = `${pack.visitName} · ${step.title}`;
      $('#visit-patient-label').textContent = `For the ${pack.person}`;
      renderSwap();
      renderSteps();

      if (step.kind === 'summary') {
        clearTimeout(autoNext);
        current = null;
        if (changed) { recapAsked = false; player.reset(); }
        showTool('recap');
        $('#visit-sent').hidden = true;
        renderRecap();
        renderStaff();
        return;
      }

      if (changed) {
        tab = 'questions';
        const saved = findQuestion(pack, session.getMeta(`current:${step.id}`));
        const q = (saved && step.questions.includes(saved) ? saved : null)
          || step.questions.find((x) => !answerOf(x.id) && !skipped().has(x.id))
          || step.questions[0];
        ask(q);
      } else {
        renderStaff();
      }
    },
    leave() {
      clearTimeout(autoNext);
      panel.stopSign(); // release the camera
      $('#visit-signing').hidden = true;
    },
  };
}
