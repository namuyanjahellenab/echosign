// When is sign recognition allowed to answer for a patient? All the rules are in READINESS.
//
// A sign is "ready" when the model was trained on it with enough samples from enough
// different signers, and it read held-out samples of it correctly often enough. Recognition
// is on only when a valid model exists, NOTHING ("not a sign") is trained, and at least 2
// answer signs are ready. Otherwise patients answer with YES/NO buttons, pictures or typing.
//
// Testing mode (staff, Train model screen) allows samples from 1 signer; everything recognised
// then is labelled "testing".
import { FEATURE_SPEC } from '../vision/features.js';
import { NOTHING } from './vocab.js';
import { getPref, setPref } from '../prefs.js';

export const READINESS = {
  minSamples: 20,          // per sign
  minSigners: 2,           // different signers per sign
  minSignersTesting: 1,    // in testing mode
  minAccuracy: 0.8,        // per sign, on held-out samples
  featureVersion: FEATURE_SPEC.version,
  minAnswerSigns: 2,       // ready signs (besides NOTHING) needed to turn recognition on
};

export const testingMode = () => getPref('testingMode') === '1';
export const setTestingMode = (on) => setPref('testingMode', on ? '1' : null);

/**
 * What one sign still needs. counts: { samples, signers } recorded on this device (or from the
 * model's own record when it was shipped). Returns { ready, needs: [text] }.
 */
export function signReadiness(gloss, counts, meta, testing = testingMode()) {
  const R = READINESS;
  const needs = [];
  const samples = counts?.samples || 0;
  const signers = counts?.signers || 0;
  const minSigners = testing ? R.minSignersTesting : R.minSigners;
  if (samples < R.minSamples) needs.push(`${R.minSamples - samples} more ${R.minSamples - samples === 1 ? 'sample' : 'samples'}`);
  if (signers < minSigners) needs.push(`${minSigners - signers} more ${minSigners - signers === 1 ? 'signer' : 'signers'}`);
  const trained = !!meta?.classes?.includes(gloss);
  if (!trained) {
    needs.push('training');
  } else {
    // The model's own counts are what it was trained on.
    const m = meta.perSign?.[gloss];
    if (m && !needs.length) {
      if (m.samples < R.minSamples || m.signers < minSigners) needs.push('training again with the new samples');
    }
    const acc = meta.perClass?.[gloss]?.acc;
    if (acc === null || acc === undefined) needs.push('held-out samples to test it (record another signer)');
    else if (acc < R.minAccuracy) needs.push(`better accuracy: ${Math.round(acc * 100)}%, needs ${Math.round(R.minAccuracy * 100)}% (more samples, more signers)`);
  }
  return { ready: needs.length === 0, needs };
}

/**
 * Is recognition on? meta: the active model's metadata (or null).
 * Returns { on, reason, ready: Set of ready answer glosses, testing }.
 */
export function recognitionState(meta, testing = testingMode()) {
  const off = (reason) => ({ on: false, reason, ready: new Set(), testing });
  if (!meta) return off('No sign recognition model has been trained yet.');
  if (meta.featureSpec?.version !== READINESS.featureVersion) return off('The model was made for another version of EchoSign. Train it again.');
  if (!meta.classes?.includes(NOTHING)) return off('"Not a sign" (NOTHING) has not been trained.');
  const ready = new Set();
  for (const g of meta.classes) {
    if (g === NOTHING) continue;
    if (signReadiness(g, meta.perSign?.[g], meta, testing).ready) ready.add(g);
  }
  if (ready.size < READINESS.minAnswerSigns) {
    return { on: false, reason: `Only ${ready.size} ${ready.size === 1 ? 'sign is' : 'signs are'} ready; at least ${READINESS.minAnswerSigns} are needed.`, ready, testing };
  }
  return { on: true, reason: '', ready, testing };
}
