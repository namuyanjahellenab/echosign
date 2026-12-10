// Staff speech input (Web Speech API) and spoken answers (speechSynthesis).
//
// IMPORTANT: In Chrome and Edge, SpeechRecognition sends the microphone audio to the browser
// vendor's servers (Google / Microsoft) to be turned into text. It therefore ONLY works online,
// and staff speech leaves the device. EchoSign never records or stores the audio or the
// transcript itself; the transcript is only used to pick a question or phrase from the pack.
// When offline or unsupported, the mic is hidden and staff type or pick a question instead.

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition || null;

export const speechSupported = !!Recognition;

/** The mic can be offered right now. */
export function micAvailable() {
  return speechSupported && navigator.onLine;
}

/** Why the mic is not offered, as a short message for staff (null if it is available). */
export function micUnavailableReason() {
  if (!speechSupported) return "This browser can't use the mic — type or pick a question";
  if (!navigator.onLine) return 'Mic needs internet — type or pick a question';
  return null;
}

/** Call fn whenever the mic availability changes (online/offline). Returns an unsubscribe. */
export function onMicAvailabilityChange(fn) {
  window.addEventListener('online', fn);
  window.addEventListener('offline', fn);
  return () => {
    window.removeEventListener('online', fn);
    window.removeEventListener('offline', fn);
  };
}

/* ---------------------------------------------------------------- Reading answers aloud */

export const canSpeak = 'speechSynthesis' in window;

function pickVoice() {
  const voices = speechSynthesis.getVoices().filter((v) => /^en(-|_|$)/i.test(v.lang));
  // Voices installed on the device work offline (e.g. Windows voices); prefer those.
  return voices.find((v) => v.localService && /GB|UG|KE|ZA|NG/i.test(v.lang))
    || voices.find((v) => v.localService)
    || voices[0]
    || null;
}

/** Read text aloud for staff. Does nothing where speech synthesis is unavailable. */
export function speak(text) {
  if (!canSpeak || !text) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const voice = pickVoice();
  if (voice) { u.voice = voice; u.lang = voice.lang; } else { u.lang = 'en-GB'; }
  u.rate = 0.95;
  speechSynthesis.speak(u);
}

export function stopSpeaking() {
  if (canSpeak) speechSynthesis.cancel();
}

/* ---------------------------------------------------------------- Errors */

const ERROR_TEXT = {
  'not-allowed': 'The mic is blocked. Allow the microphone for this site, or type instead.',
  'service-not-allowed': 'The mic is blocked. Allow the microphone for this site, or type instead.',
  'audio-capture': 'No microphone was found. Type or pick a question.',
  network: 'Mic needs internet — type or pick a question',
  'no-speech': "Didn't hear anything. Tap to speak again, or type.",
  'language-not-supported': "This browser can't recognise English here. Type or pick a question.",
};

/**
 * One listening session at a time.
 * handlers: onInterim(text), onFinal(alternatives: string[]), onError(message), onEnd()
 */
export function createListener(handlers) {
  if (!Recognition) return null;
  let rec = null;
  let gotFinal = false;

  function start() {
    stop();
    rec = new Recognition();
    rec.lang = 'en-GB';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 3;
    gotFinal = false;

    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const result = e.results[i];
        if (result.isFinal) {
          gotFinal = true;
          const alts = [...result].map((a) => a.transcript.trim()).filter(Boolean);
          handlers.onFinal?.(alts);
        } else {
          interim += result[0].transcript;
        }
      }
      if (interim) handlers.onInterim?.(interim.trim());
    };
    rec.onerror = (e) => {
      if (e.error === 'aborted') return;
      handlers.onError?.(ERROR_TEXT[e.error] || 'The mic stopped. Type or pick a question.');
    };
    rec.onend = () => {
      rec = null;
      handlers.onEnd?.(gotFinal);
    };
    try {
      rec.start();
    } catch {
      handlers.onError?.('The mic could not start. Type or pick a question.');
      rec = null;
      handlers.onEnd?.(false);
    }
  }

  function stop() {
    if (rec) {
      try { rec.abort(); } catch { /* already stopped */ }
      rec = null;
    }
  }

  /** Stop listening but keep what was heard so far (gives a final result). */
  function finish() {
    if (rec) {
      try { rec.stop(); } catch { /* already stopped */ }
    }
  }

  return { start, stop, finish, get listening() { return !!rec; } };
}
