// Train model (#train, staff only): trains the sign recogniser from the recorded samples, shows
// how well it reads each sign on held-out samples, and manages the saved model (roll back,
// export, import). Everything stays on this laptop unless staff export it.
import { $, el } from '../ui.js';
import * as store from '../ml/store.js';
import { answerVocabulary } from '../ml/vocab.js';
import * as M from '../ml/model.js';
import { READINESS, signReadiness, recognitionState, testingMode, setTestingMode } from '../ml/readiness.js';
import { NOTHING } from '../ml/vocab.js';

const pct = (x) => (x === null || x === undefined ? '–' : `${Math.round(x * 100)}%`);
const dateFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export function initTraining() {
  const status = $('#train-status');
  const bar = $('#train-bar');
  let control = null;
  let lastResult = null; // meta of the run just finished

  const labelOf = (g) => answerVocabulary().find((v) => v.gloss === g)?.label || g;

  /* ---- sample table ---- */
  async function renderTable(meta) {
    const counts = await store.sampleCounts();
    const glosses = [...new Set([...Object.keys(counts), ...(meta?.classes || [])])].sort();
    $('#train-empty').hidden = glosses.length > 0;
    $('#train-table-wrap').hidden = glosses.length === 0;
    $('#train-table tbody').replaceChildren(...glosses.map((g) => {
      const c = counts[g];
      const r = meta?.perClass?.[g];
      const ready = signReadiness(g, { samples: c?.samples || 0, signers: c?.signers.size || 0 }, meta);
      // NOTHING only has to be trained; more samples still make it better.
      const note = ready.ready ? 'Ready'
        : g === NOTHING && meta?.classes?.includes(NOTHING) ? `Trained. Better with: ${ready.needs.join(', ')}`
        : `Needs ${ready.needs.join(', ')}`;
      return el('tr', {}, [
        el('th', { scope: 'row' }, [el('span', { className: 'clip-gloss', textContent: g }), el('span', { className: 't-body-md muted train-label', textContent: labelOf(g) })]),
        el('td', { textContent: String(c?.samples || 0) }),
        el('td', { textContent: String(c?.signers.size || 0) }),
        el('td', { textContent: r ? `${pct(r.acc)}${r.n ? ` (${r.correct}/${r.n})` : ''}` : '–' }),
        el('td', { className: `train-note${ready.ready ? ' is-ok' : ''}`, textContent: note }),
      ]);
    }));
    const total = Object.values(counts).reduce((n, c) => n + c.samples, 0);
    $('#train-summary').textContent = `${total} ${total === 1 ? 'sample' : 'samples'} for ${glosses.length} signs.`;
  }

  /* ---- model on this device ---- */
  async function renderModel() {
    const { current, prev } = await M.deviceModels();
    const info = $('#train-model-info');
    if (current) {
      info.textContent = `Trained ${dateFmt.format(new Date(current.trainedAt))}: ${current.classes.length} signs, ${current.samples} samples from ${current.signers.length} ${current.signers.length === 1 ? 'signer' : 'signers'}. Accuracy on held-out samples: ${pct(current.validation?.accuracy)}.`;
    } else {
      const shipped = await M.modelInfo();
      info.textContent = shipped ? `No model trained on this laptop. Using the model that came with the app (${shipped.meta.classes.length} signs).` : 'No model yet. Record samples, then press Train.';
    }
    $('#train-rollback').hidden = !prev;
    $('#train-export').disabled = !current;
    return current;
  }

  function renderResults(meta) {
    const box = $('#train-results');
    box.hidden = !meta;
    if (!meta) return;
    const v = meta.validation;
    $('#train-overall').textContent = v.accuracy === null
      ? 'Not enough samples to test the model on samples it did not learn from. Record more.'
      : `Read ${pct(v.accuracy)} of ${v.n} held-out samples correctly ${v.mode === 'signer' ? `(signer${v.signers.length > 1 ? 's' : ''} ${v.signers.join(', ')} were kept out of training)` : '(a random 20% of samples, one signer only)'}.`;
    const conf = meta.confusion.slice(0, 8);
    $('#train-confusion-title').hidden = conf.length === 0;
    $('#train-confusion').replaceChildren(...conf.map((c) => el('li', {
      textContent: `${c.true} read as ${c.predicted}: ${c.count} ${c.count === 1 ? 'time' : 'times'}`,
    })));
    $('#train-skipped').hidden = !meta.skipped.length;
    $('#train-skipped').textContent = meta.skipped.length ? `Not trained (fewer than ${M.TRAIN.minPerClass} samples): ${meta.skipped.join(', ')}.` : '';
  }

  /* ---- training ---- */
  $('#train-start').addEventListener('click', async () => {
    if (control) return; // already training
    control = { stop: false };
    $('#train-start').disabled = true;
    $('#train-stop').hidden = false;
    $('#train-progress').hidden = false;
    bar.style.width = '0%';
    status.textContent = 'Loading the training engine…';
    try {
      const samples = await store.listSamples();
      const result = await M.train(samples, {
        control,
        onStatus: (t) => { status.textContent = t; },
        onEpoch: (e) => {
          bar.style.width = `${Math.round((e.epoch / e.epochs) * 100)}%`;
          status.textContent = `Round ${e.epoch} of up to ${e.epochs}. Training accuracy ${pct(e.acc)}${e.valAcc !== undefined ? `, held-out ${pct(e.valAcc)}` : ''}.`;
        },
      });
      if (!result) {
        status.textContent = 'Training stopped. The saved model was not changed.';
      } else {
        await M.saveModel(result.model, result.meta);
        result.model.dispose();
        bar.style.width = '100%';
        lastResult = result.meta;
        status.textContent = `Done after ${result.meta.epochs} rounds. The new model is saved on this laptop; the one before it can be restored with Roll back.`;
      }
    } catch (e) {
      status.textContent = `Training failed: ${e.message}`;
    }
    control = null;
    $('#train-start').disabled = false;
    $('#train-stop').hidden = true;
    await refresh();
    window.dispatchEvent(new CustomEvent('echosign:model'));
  });
  $('#train-stop').addEventListener('click', () => { if (control) { control.stop = true; status.textContent = 'Stopping…'; } });

  /* ---- roll back, export, import ---- */
  const fileStatus = $('#train-file-status');
  $('#train-rollback').addEventListener('click', async () => {
    try { await M.rollBack(); fileStatus.textContent = 'Restored the model from before. Press Roll back again to undo.'; lastResult = null; } catch (e) { fileStatus.textContent = e.message; }
    await refresh();
    window.dispatchEvent(new CustomEvent('echosign:model'));
  });
  $('#train-export').addEventListener('click', async () => {
    try { await M.exportModel(); fileStatus.textContent = 'Saved 3 files: echosign-usl.json, echosign-usl.weights.bin and echosign-usl.meta.json. To ship them with the app, put them in assets/models/usl/ and run tools/list-assets.sh.'; } catch (e) { fileStatus.textContent = e.message; }
  });
  $('#train-import').addEventListener('change', async (e) => {
    const files = e.target.files;
    try {
      const meta = await M.importModel(files);
      fileStatus.textContent = `Imported a model for ${meta.classes.length} signs. It is now in use on this laptop.`;
      lastResult = null;
    } catch (err) { fileStatus.textContent = err.message; }
    e.target.value = '';
    await refresh();
    window.dispatchEvent(new CustomEvent('echosign:model'));
  });

  /* ---- readiness: is recognition on for patients? ---- */
  const testing = $('#train-testing');
  testing.addEventListener('change', () => { setTestingMode(testing.checked); refresh(); });

  async function renderRecognition() {
    const info = await M.modelInfo();
    const st = recognitionState(info?.meta || null);
    const line = $('#train-recog');
    line.classList.toggle('is-ok', st.on);
    line.textContent = st.on
      ? `Sign answers are ON for patients: ${[...st.ready].sort().join(', ')}${st.testing ? ' (testing mode: results are labelled "testing")' : ''}.`
      : `Sign answers are OFF for patients. ${st.reason}`;
    $('#train-rules').textContent = `A sign is ready with ${READINESS.minSamples}+ samples from ${READINESS.minSigners}+ signers (${READINESS.minSignersTesting} in testing mode), read correctly ${Math.round(READINESS.minAccuracy * 100)}%+ of the time on held-out samples. Sign answers turn on when NOTHING is trained and ${READINESS.minAnswerSigns}+ answer signs are ready.`;
  }

  async function refresh() {
    testing.checked = testingMode();
    let current = null;
    try { current = await renderModel(); } catch (e) { $('#train-model-info').textContent = e.message; }
    const meta = lastResult || current;
    await renderTable(meta);
    renderResults(meta);
    await renderRecognition();
  }

  return {
    enter: refresh,
    leave() { if (control) control.stop = true; },
  };
}
