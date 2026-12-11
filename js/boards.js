// Answer tools for the Deaf person: YES / NO / I don't know, picture board and typing board.
// Answers go to the caller through onAnswer; nothing is stored here.
import { el, icon } from './ui.js';
import { SignAnswer } from './sign-answer.js';
import { expectedAnswers } from './ml/recognise.js';

const PICS = './assets/pictures/board.svg';

function picture(id) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'board-pic');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `${PICS}#${id}`);
  svg.append(use);
  return svg;
}

/** Simple front-view body outline. Regions are for pointer users; the labelled buttons next to it are the accessible way in. */
const BODY_REGIONS = [
  { part: 'head', d: 'M60 6a18 18 0 1 1 0 36a18 18 0 1 1 0-36z' },
  { part: 'chest', d: 'M36 48h48a8 8 0 0 1 8 8v32H28V56a8 8 0 0 1 8-8z' },
  { part: 'stomach', d: 'M28 92h64v34a6 6 0 0 1-6 6H34a6 6 0 0 1-6-6z' },
  { part: 'arm', d: 'M16 50h8v84a6 6 0 0 1-12 0V58a8 8 0 0 1 4-8z' },
  { part: 'arm', d: 'M96 50h8a8 8 0 0 1 4 8v76a6 6 0 0 1-12 0z' },
  { part: 'leg', d: 'M34 136h22v74a7 7 0 0 1-7 7h-8a7 7 0 0 1-7-7z' },
  { part: 'leg', d: 'M64 136h22v74a7 7 0 0 1-7 7h-8a7 7 0 0 1-7-7z' },
];

function bodySvg(onTap) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 120 222');
  svg.setAttribute('class', 'body-svg');
  svg.setAttribute('aria-hidden', 'true');
  for (const r of BODY_REGIONS) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', r.d);
    p.setAttribute('class', 'body-region');
    p.dataset.part = r.part;
    p.addEventListener('click', () => onTap(r.part));
    svg.append(p);
  }
  return svg;
}

const KEY_ROWS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
  ['Z', 'X', 'C', 'V', 'B', 'N', 'M'],
];

export class AnswerPanel {
  /**
   * @param {HTMLElement} root
   * @param {object} h
   * @param {(answer: {kind, value, text, urgent?: boolean}) => void} h.onAnswer
   * @param {(reason: string) => void} h.onUrgent
   * @param {() => void} h.onReplay  replay the current question's signs
   */
  constructor(root, h) {
    this.h = h;
    this.root = root;
    this.pack = null;
    this.question = null;
    this.mode = 'picture';
    this.selected = [];        // [{ id, label, urgent? }]
    this.flagged = new Set();  // urgent reasons already raised for this selection

    root.classList.add('answer-panel');

    // Heading and current question
    this.qText = el('p', { className: 'answer-q' });
    const head = el('div', { className: 'answer-head' }, [
      el('h3', { className: 'pane-sub', textContent: 'Your answer' }),
      this.qText,
    ]);

    // YES / NO / I don't know
    this.yesNo = el('div', { className: 'yesno', hidden: true }, this.yesNoButtons('yesno-btn'));

    // Sign | Picture board | Type
    this.segSign = el('button', { type: 'button', className: 'seg', 'aria-pressed': 'false' }, [icon('hand'), el('span', { textContent: 'Sign your answer' })]);
    this.segPicture = el('button', { type: 'button', className: 'seg', 'aria-pressed': 'true', textContent: 'Picture board' });
    this.segType = el('button', { type: 'button', className: 'seg', 'aria-pressed': 'false', textContent: 'Type' });
    this.segSign.addEventListener('click', () => this.setMode('sign'));
    this.segPicture.addEventListener('click', () => this.setMode('picture'));
    this.segType.addEventListener('click', () => this.setMode('type'));
    const seg = el('div', { className: 'segmented segmented-wide', role: 'group', 'aria-label': 'How to answer' }, [this.segSign, this.segPicture, this.segType]);
    this.seg = seg;
    this.modes = ['sign', 'picture', 'type'];
    this.signReady = false; // trained signs exist for this question: the camera can be used
    this.maxSelect = Infinity;
    this.recog = null; // sign recognition state (js/ml/readiness.js), set by the host

    this.signView = el('div', { className: 'sign-view', hidden: true });
    this.signer = new SignAnswer(this.signView, {
      onAnswer: (e, p) => this.sendSigned(e, p),
      onFallback: (why) => this.signFallback(why),
      onSigning: (on) => h.onSigning?.(on),
    });
    // Shown instead of the camera when no trained signs can answer this question.
    this.signEmptyText = el('p', { className: 't-title-md' });
    this.signEmpty = el('div', { className: 'notice sign-empty', role: 'status', hidden: true }, [
      icon('hand'), el('div', {}, [
        this.signEmptyText,
        el('p', { className: 't-body-md', textContent: 'Please answer with the buttons, the picture board or typing.' }),
      ]),
    ]);
    this.pictureView = el('div', { className: 'picture-view' });
    this.typeView = this.buildTypeView();
    this.typeView.hidden = true;

    this.sent = el('p', { className: 'sent-note', 'aria-live': 'polite', hidden: true });

    root.replaceChildren(head, this.yesNo, seg, this.signView, this.signEmpty, this.pictureView, this.typeView, this.sent);
    this.setQuestion(null);
  }

  /* ---------------------------------------------------------------- Sign answers */

  /** Recognition state from currentRecognition() (or null when off). Applies from the next question. */
  setRecognition(state) {
    this.recog = state;
  }

  sendSigned(e, p) {
    const base = { via: 'sign', confidence: Math.round(p * 100) / 100, testing: !!this.recog?.testing };
    if (e.gloss === 'YES' || e.gloss === 'NO') {
      this.send({ ...base, kind: 'yesno', value: e.value, text: e.value });
    } else if (typeof e.value === 'number') {
      this.send({ ...base, kind: 'number', value: e.value, text: withUnit(e.value, this.question) });
    } else {
      if (e.item?.urgent && !this.flagged.has(e.item.urgent)) { this.flagged.add(e.item.urgent); this.h.onUrgent(e.item.urgent); }
      this.send({ ...base, kind: 'picture', value: [e.label], text: e.label, urgent: !!e.item?.urgent });
    }
  }

  /** 2 misses, or the camera cannot be used: answer another way for this question. */
  signFallback(why) {
    this.modes = this.modes.filter((m) => m !== 'sign');
    this.signReady = false;
    this.signer.stop();
    this.signNote = why === 'misses'
      ? (this.question?.type === 'yesno' ? 'Please use the YES / NO buttons.' : 'Please use the picture board.')
      : '';
    this.setMode(this.modes[0] || null);
    if (this.signNote) {
      this.sent.hidden = false;
      this.sent.replaceChildren(icon('hand'), el('span', { textContent: this.signNote }));
    }
  }

  /** Possible answers to recognise: the question's, or for a free answer YES / NO and the board. */
  expectedForSign() {
    if (this.question) return expectedAnswers(this.question, this.pack);
    return expectedAnswers({ type: 'picture', input: 'picture' }, this.pack)
      .concat(expectedAnswers({ type: 'yesno' }, this.pack));
  }

  pauseSign() { this.signer.pause(); }
  resumeSign() { this.signer.resume(); }
  stopSign() { this.signer.stop(); }

  yesNoButtons(cls) {
    const make = (value, text, extra) => {
      const b = el('button', { type: 'button', className: `btn ${cls} ${extra}` }, [el('span', { textContent: text })]);
      b.addEventListener('click', () => this.send({ kind: 'yesno', value, text }));
      return b;
    };
    return [
      make('YES', 'YES', 'is-yes'),
      make('NO', 'NO', 'is-no'),
      make('DONT_KNOW', "I don't know", 'is-unknown'),
    ];
  }

  /* ---------------------------------------------------------------- Public */

  setPack(pack) {
    if (pack === this.pack) return;
    this.pack = pack;
    this.selected = [];
    this.flagged.clear();
    this.buildPictureView();
    this.renderSuggestions();
  }

  /**
   * The question the answer is for (a pack entry), or null for a free answer.
   * opts.modes     which of 'picture' and 'type' to offer (default both; [] = YES/NO only)
   * opts.maxSelect most picture-board choices allowed (default no limit)
   */
  setQuestion(entry, opts = {}) {
    this.question = entry && entry.type !== 'phrase' ? entry : null;
    // "Sign your answer" is always offered. It opens the camera when recognition is on and at
    // least 2 of this question's possible answers are trained, ready signs (then it comes
    // first); otherwise it says that no signs are trained yet.
    this.modes = ['sign', ...(opts.modes || ['picture', 'type'])];
    const enabled = this.recog?.on ? this.expectedForSign().filter((e) => this.recog.ready.has(e.gloss)) : [];
    const signOk = enabled.length >= 2;
    this.signReady = signOk;
    if (signOk) this.signer.setExpected(enabled, { testing: this.recog.testing });
    this.signEmptyText.textContent = this.recog?.on
      ? 'No signs trained for this question yet, ask staff to train signs.'
      : 'No signs trained yet, ask staff to train signs.';
    this.maxSelect = opts.maxSelect || Infinity;
    this.qText.textContent = this.question ? this.question.text : 'Tap a picture or type to tell staff something.';
    this.typeQ.textContent = this.question ? this.question.text : 'Type what you want to say';
    this.typeReplay.hidden = !this.question;
    const yesno = this.question?.type === 'yesno';
    this.yesNo.hidden = !yesno;
    this.typeQuick.hidden = yesno; // the big row above already offers them
    this.seg.hidden = !this.modes.length; // "Sign your answer" shows even on YES/NO-only questions
    if (this.selected.length > this.maxSelect) { this.selected.length = this.maxSelect; this.renderSelection(); }
    if (this.doneLabel) this.doneLabel.textContent = Number.isFinite(this.maxSelect) ? `Done — send to staff (up to ${this.maxSelect})` : 'Done — send to staff';

    let mode = this.mode;
    if (signOk) mode = 'sign';
    else if (this.question?.answerWith) mode = this.question.answerWith;
    else if (this.question) mode = ['open', 'number'].includes(this.question.type) ? 'type' : 'picture';
    if (!this.modes.includes(mode)) mode = this.modes[0] || null;
    // Never open "Sign your answer" by itself when it cannot recognise anything yet.
    if (mode === 'sign' && !signOk) mode = this.modes.find((m) => m !== 'sign') || null;
    this.setMode(mode);
  }

  setMode(mode) {
    this.mode = mode;
    this.seg.hidden = !this.modes.length; // "Sign your answer" shows even on YES/NO-only questions
    for (const [m, b] of [['sign', this.segSign], ['picture', this.segPicture], ['type', this.segType]]) {
      b.hidden = !this.modes.includes(m);
      b.setAttribute('aria-pressed', String(mode === m));
    }
    this.seg.dataset.count = String(this.modes.length);
    const signing = mode === 'sign' && this.signReady;
    this.signView.hidden = !signing;
    this.signEmpty.hidden = !(mode === 'sign' && !this.signReady);
    this.pictureView.hidden = mode !== 'picture';
    this.typeView.hidden = mode !== 'type';
    // The camera runs only while answering by Sign, and only when trained signs can answer.
    if (signing) this.signer.show(); else this.signer.stop();
  }

  reset() {
    this.signer.reset();
    this.question = null;
    this.selected = [];
    this.flagged.clear();
    this.typeBox.value = '';
    this.renderSelection();
    this.renderSuggestions();
    this.sent.hidden = true;
    this.setQuestion(null);
    this.setMode('picture');
  }

  /* ---------------------------------------------------------------- Sending */

  send(answer) {
    this.h.onAnswer(answer);
    clearTimeout(this.sentTimer);
    this.sent.hidden = false;
    this.sent.replaceChildren(icon('check'), el('span', { textContent: `Sent to staff: ${answer.text}` }));
    this.sentTimer = setTimeout(() => { this.sent.hidden = true; }, 4000);
  }

  /* ---------------------------------------------------------------- Picture board */

  buildPictureView() {
    const board = this.pack.board;
    this.tileButtons = new Map();
    const parts = [];

    parts.push(el('h4', { className: 'board-title', textContent: board.title }));

    if (board.bodyParts?.length) {
      this.bodySvgEl = bodySvg((part) => this.toggle(board.bodyParts.find((b) => b.id === part)));
      const buttons = board.bodyParts.map((p) => this.tileButton(p, 'body-btn'));
      parts.push(
        el('div', { className: 'body-board' }, [
          this.bodySvgEl,
          el('div', { className: 'body-side' }, [
            el('p', { className: 'board-sub', textContent: board.bodyTitle || 'Where?' }),
            el('div', { className: 'body-buttons' }, buttons),
          ]),
        ]),
      );
    } else {
      this.bodySvgEl = null;
    }

    parts.push(el('p', { className: 'board-sub', textContent: board.itemsTitle || '' }));
    parts.push(el('div', { className: 'tile-board' }, board.items.map((item) => this.tileButton(item, 'board-tile'))));

    this.chips = el('div', { className: 'chip-row selected-chips', 'aria-label': 'Chosen', 'aria-live': 'polite' });
    this.doneLabel = el('span', { textContent: 'Done — send to staff' });
    this.doneBtn = el('button', { type: 'button', className: 'btn btn-primary btn-xl', disabled: true }, [icon('check'), this.doneLabel]);
    this.limitNote = el('p', { className: 'board-sub limit-note', hidden: true, 'aria-live': 'polite' });
    this.doneBtn.addEventListener('click', () => this.sendPictures());
    parts.push(el('div', { className: 'board-footer' }, [this.chips, this.limitNote, this.doneBtn]));

    this.pictureView.replaceChildren(...parts);
    this.renderSelection();
  }

  tileButton(item, cls) {
    const children = item.picture
      ? [picture(item.picture), el('span', { className: 'tile-label', textContent: item.label })]
      : [el('span', { textContent: item.label })];
    const b = el('button', {
      type: 'button',
      className: `${cls}${item.urgent ? ' is-urgent' : ''}`,
      'aria-pressed': 'false',
    }, children);
    b.addEventListener('click', () => this.toggle(item));
    this.tileButtons.set(item.id, b);
    return b;
  }

  toggle(item) {
    if (!item) return;
    const i = this.selected.findIndex((s) => s.id === item.id);
    if (i >= 0) {
      this.selected.splice(i, 1);
    } else if (this.selected.length >= this.maxSelect) {
      this.limitNote.hidden = false;
      this.limitNote.textContent = `You can choose up to ${this.maxSelect}. Remove one to add another.`;
      return;
    } else {
      this.selected.push(item);
    }
    this.limitNote.hidden = true;
    this.renderSelection();
    this.checkUrgent();
  }

  checkUrgent() {
    const ids = new Set(this.selected.map((s) => s.id));
    const reasons = [];
    for (const s of this.selected) if (s.urgent) reasons.push(s.urgent);
    for (const rule of this.pack.urgentRules || []) {
      if (rule.when.every((id) => ids.has(id))) reasons.push(rule.reason);
    }
    for (const r of reasons) {
      if (!this.flagged.has(r)) {
        this.flagged.add(r);
        this.h.onUrgent(r);
      }
    }
  }

  renderSelection() {
    if (!this.chips) return;
    const ids = new Set(this.selected.map((s) => s.id));
    for (const [id, b] of this.tileButtons) b.setAttribute('aria-pressed', String(ids.has(id)));
    if (this.bodySvgEl) {
      for (const r of this.bodySvgEl.querySelectorAll('.body-region')) r.classList.toggle('is-selected', ids.has(r.dataset.part));
    }
    this.chips.replaceChildren(
      ...this.selected.map((s) => {
        const remove = el('button', { type: 'button', className: 'chip-remove', 'aria-label': `Remove ${s.label}` }, [icon('close', 'icon icon-sm')]);
        remove.addEventListener('click', () => this.toggle(s));
        return el('span', { className: `chip chip-input${s.urgent ? ' is-urgent' : ''}` }, [el('span', { textContent: s.label }), remove]);
      }),
    );
    this.chips.hidden = this.selected.length === 0;
    this.doneBtn.disabled = this.selected.length === 0;
  }

  sendPictures() {
    if (!this.selected.length) return;
    const labels = this.selected.map((s) => s.label);
    const urgent = this.flagged.size > 0;
    this.send({ kind: 'picture', value: labels, text: labels.join(', '), urgent });
    this.selected = [];
    this.flagged.clear();
    this.renderSelection();
  }

  /* ---------------------------------------------------------------- Typing board */

  buildTypeView() {
    this.typeQ = el('p', { className: 'type-q' });
    this.typeReplay = el('button', { type: 'button', className: 'btn btn-tonal' }, [icon('replay'), el('span', { textContent: 'Replay' })]);
    this.typeReplay.addEventListener('click', () => this.h.onReplay());

    this.typeBox = el('textarea', {
      id: 'type-box',
      className: 'type-box',
      rows: 2,
      placeholder: 'Type your answer',
      autocomplete: 'off',
      spellcheck: false,
    });
    this.typeBox.setAttribute('autocapitalize', 'sentences');
    // On touch screens use our big keyboard instead of the device keyboard.
    if (window.matchMedia('(pointer: coarse)').matches) this.typeBox.setAttribute('inputmode', 'none');
    this.typeBox.addEventListener('input', () => this.renderSuggestions());
    this.typeBox.addEventListener('click', () => this.renderSuggestions());
    this.typeBox.addEventListener('keyup', (e) => { if (e.key.startsWith('Arrow')) this.renderSuggestions(); });
    this.typeBox.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this.sendTyped(); }
    });

    this.typeQuick = el('div', { className: 'yesno yesno-small' }, this.yesNoButtons('yesno-btn'));
    this.suggestions = el('div', { className: 'chip-row suggestions', 'aria-label': 'Word suggestions' });

    const keyboard = el('div', { className: 'keyboard', role: 'group', 'aria-label': 'On-screen keyboard' }, [
      ...KEY_ROWS.map((row, r) => el('div', { className: 'key-row' },
        row.map((k) => this.key(k, k, () => this.insert(r === 0 ? k : k.toLowerCase()))))),
      el('div', { className: 'key-row' }, [
        this.key('Space', null, () => this.insert(' '), 'key-space'),
        this.key('Delete', null, () => this.backspace(), 'key-wide', 'arrow-left'),
      ]),
    ]);

    this.sendBtn = el('button', { type: 'button', className: 'btn btn-primary btn-xl' }, [icon('arrow-right'), el('span', { textContent: 'Send to staff' })]);
    this.sendBtn.addEventListener('click', () => this.sendTyped());
    const toPictures = el('button', { type: 'button', className: 'btn btn-ghost' }, [el('span', { textContent: 'Picture board' })]);
    toPictures.addEventListener('click', () => this.setMode('picture'));

    return el('div', { className: 'type-view' }, [
      el('div', { className: 'type-head' }, [this.typeQ, this.typeReplay]),
      el('label', { className: 't-title-md', htmlFor: 'type-box', textContent: 'Type your answer' }),
      this.typeBox,
      this.typeQuick,
      this.suggestions,
      keyboard,
      el('div', { className: 'type-footer' }, [this.sendBtn, toPictures]),
    ]);
  }

  key(label, aria, fn, cls = '', iconId = null) {
    const b = el('button', { type: 'button', className: `key ${cls}` }, iconId
      ? [icon(iconId), el('span', { textContent: label })]
      : [el('span', { textContent: label })]);
    if (aria && aria !== label) b.setAttribute('aria-label', aria);
    // Keep focus (and the caret) where it is when tapping keys.
    b.addEventListener('pointerdown', (e) => e.preventDefault());
    b.addEventListener('click', fn);
    return b;
  }

  insert(text) {
    const t = this.typeBox;
    let { selectionStart: s, selectionEnd: e, value } = t;
    // Capitalise the first letter of the answer.
    if (s === 0 && /[a-z]/.test(text) && !value.slice(0, s).trim()) text = text.toUpperCase();
    t.setRangeText(text, s, e, 'end');
    this.renderSuggestions();
  }

  backspace() {
    const t = this.typeBox;
    const { selectionStart: s, selectionEnd: e } = t;
    if (s !== e) t.setRangeText('', s, e, 'end');
    else if (s > 0) t.setRangeText('', s - 1, s, 'end');
    this.renderSuggestions();
  }

  currentWord() {
    const before = this.typeBox.value.slice(0, this.typeBox.selectionStart);
    const m = before.match(/([A-Za-z']+)$/);
    return m ? m[1] : '';
  }

  renderSuggestions() {
    if (!this.suggestions) return;
    const word = this.currentWord().toLowerCase();
    const vocab = this.pack?.vocabulary || [];
    const list = word
      ? vocab.filter((v) => v.toLowerCase().startsWith(word) && v.toLowerCase() !== word).slice(0, 6)
      : [];
    this.suggestions.replaceChildren(...list.map((v) => {
      const b = el('button', { type: 'button', className: 'chip' }, [el('span', { textContent: v })]);
      b.addEventListener('pointerdown', (e) => e.preventDefault());
      b.addEventListener('click', () => this.useSuggestion(v));
      return b;
    }));
    this.suggestions.hidden = list.length === 0;
    this.sendBtn.disabled = !this.typeBox.value.trim();
  }

  useSuggestion(word) {
    const t = this.typeBox;
    const partial = this.currentWord();
    const end = t.selectionStart;
    const start = end - partial.length;
    const atStart = !t.value.slice(0, start).trim();
    const text = atStart ? word.charAt(0).toUpperCase() + word.slice(1) : word;
    t.setRangeText(`${text} `, start, end, 'end');
    this.renderSuggestions();
  }

  sendTyped() {
    const text = this.typeBox.value.trim();
    if (!text) return;
    this.send({ kind: 'text', value: text, text });
    this.typeBox.value = '';
    this.renderSuggestions();
  }
}

/* ---------------------------------------------------------------- Number keypad with confirm */

/** A question's unit is a word ('years') or { one: 'night', many: 'nights' }. */
function unitWord(question, n) {
  const u = question?.unit;
  if (!u) return '';
  if (typeof u === 'string') return u;
  return Number(n) === 1 ? u.one : u.many;
}

/** "3 nights", "1 night", or just "3" when the question has no unit. */
export function withUnit(n, question) {
  const word = unitWord(question, n);
  return word ? `${n} ${word}` : `${n}`;
}

export class NumberAnswer {
  /**
   * @param {HTMLElement} root
   * @param {object} h
   * @param {(answer) => void} h.onAnswer
   * @param {() => void} [h.onConfirmShown]  e.g. sign "Is this correct?"
   */
  constructor(root, h) {
    this.h = h;
    this.root = root;
    this.value = '';
    this.question = null;
    root.classList.add('number-answer');

    this.display = el('output', { className: 'num-display', 'aria-live': 'polite' });
    this.unit = el('span', { className: 'num-unit' });
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'done'].map((k) => {
      let b;
      if (k === 'del') b = el('button', { type: 'button', className: 'num-key num-key-del' }, [icon('arrow-left'), el('span', { textContent: 'Delete' })]);
      else if (k === 'done') b = el('button', { type: 'button', className: 'num-key num-key-done' }, [icon('check'), el('span', { textContent: 'Done' })]);
      else b = el('button', { type: 'button', className: 'num-key', textContent: k });
      b.addEventListener('click', () => this.press(k));
      if (k === 'done') this.doneKey = b;
      return b;
    });
    this.pad = el('div', { className: 'num-pad-view' }, [
      el('div', { className: 'num-display-row' }, [this.display, this.unit]),
      el('div', { className: 'num-pad', role: 'group', 'aria-label': 'Number keypad' }, keys),
    ]);

    this.confirmValue = el('p', { className: 'num-confirm-value' });
    const yes = el('button', { type: 'button', className: 'btn yesno-btn is-yes' }, [el('span', { textContent: 'YES' })]);
    const no = el('button', { type: 'button', className: 'btn yesno-btn is-no' }, [el('span', { textContent: 'NO' })]);
    yes.addEventListener('click', () => this.finish());
    no.addEventListener('click', () => this.showPad());
    this.confirmView = el('div', { className: 'num-confirm', hidden: true }, [
      el('p', { className: 'type-q', textContent: 'Is this correct?' }),
      this.confirmValue,
      el('div', { className: 'yesno' }, [yes, no]),
    ]);

    root.replaceChildren(this.pad, this.confirmView);

    // Laptop keyboard: digits, Backspace and Enter work while the keypad is shown.
    document.addEventListener('keydown', (e) => {
      if (!this.isShown() || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.target instanceof Element && e.target.closest('input, textarea, select')) return;
      if (/^[0-9]$/.test(e.key)) { this.press(e.key); e.preventDefault(); }
      else if (e.key === 'Backspace') { this.press('del'); e.preventDefault(); }
      else if (e.key === 'Enter' && !this.pad.hidden && document.activeElement?.tagName !== 'BUTTON') { this.press('done'); e.preventDefault(); }
    });
  }

  isShown() {
    return !this.root.hidden && this.root.offsetParent !== null;
  }

  start(question) {
    this.question = question;
    this.value = '';
    this.unit.textContent = unitWord(question, 2); // plural form beside the display
    this.showPad();
  }

  showPad() {
    this.pad.hidden = false;
    this.confirmView.hidden = true;
    this.render();
  }

  render() {
    this.display.textContent = this.value || '–';
    this.doneKey.disabled = !this.value;
  }

  press(k) {
    if (!this.pad.hidden || k === 'done') {
      if (k === 'del') this.value = this.value.slice(0, -1);
      else if (k === 'done') {
        if (!this.value || this.pad.hidden) return;
        if (this.question?.confirm) {
          this.pad.hidden = true;
          this.confirmView.hidden = false;
          this.confirmValue.textContent = withUnit(this.value, this.question);
          this.h.onConfirmShown?.();
        } else {
          this.finish();
        }
        return;
      } else {
        const next = (this.value + k).replace(/^0+(?=\d)/, '');
        const max = this.question?.max ?? 999;
        if (Number(next) <= max && next.length <= 3) this.value = next;
      }
      this.render();
    }
  }

  finish() {
    const n = Number(this.value);
    this.h.onAnswer({ kind: 'number', value: n, text: withUnit(n, this.question) });
    this.value = '';
    this.showPad();
  }
}

/* ---------------------------------------------------------------- Large picture choices */

export class ChoiceBoard {
  constructor(root, h) {
    this.h = h;
    this.root = root;
    root.classList.add('choice-board');
  }

  start(question) {
    this.root.replaceChildren(...(question.options || []).map((o) => {
      const b = el('button', { type: 'button', className: 'choice-btn' }, [
        o.picture ? picture(o.picture) : null,
        el('span', { textContent: o.label }),
      ]);
      b.addEventListener('click', () => this.h.onAnswer({ kind: 'choice', value: o.id, text: o.label }));
      return b;
    }));
  }
}
