// Match what staff typed or said against a pack's phrases and questions.
// Only entries that exist in the pack can be signed: free text that matches
// nothing is never turned into signs.

const STOPWORDS = new Set(
  ('a an the is are am was were be been do does did you your yours i me my we us our it its this that ' +
   'to of in on at for with and or but so if any some have has had can could would should will shall ' +
   'please ok now just there here what').split(' '),
);
// 'what', 'here', 'please' and 'ok' are stopwords for the free-text overlap, but still count when
// they appear in an entry's keyword groups (see keywordHits).

export function normalise(text) {
  return String(text)
    .toLowerCase()
    .replace(/[’']/g, '')            // don't -> dont
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function singular(word) {
  if (word.length > 4 && word.endsWith('ies')) return word.slice(0, -3) + 'y';
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

function tokens(text) {
  return normalise(text).split(' ').filter(Boolean);
}

/** How many of the entry's keyword groups appear in the input. */
function keywordHits(entry, norm, words) {
  let hits = 0;
  for (const group of entry.keywords || []) {
    const found = group.some((kw) => {
      const k = normalise(kw);
      if (k.includes(' ')) return ` ${norm} `.includes(` ${k} `); // multi-word keyword
      return words.has(k) || words.has(singular(k));
    });
    if (found) hits += 1;
  }
  return hits;
}

/**
 * Rank the entries for a piece of text.
 * Returns [{ entry, score }] best first, only entries that matched something.
 */
export function rank(text, entries) {
  const norm = normalise(text);
  if (!norm) return [];
  const all = tokens(norm);
  const words = new Set([...all, ...all.map(singular)]);
  const content = all.filter((w) => !STOPWORDS.has(w));

  const results = [];
  for (const entry of entries) {
    const phrasings = [entry.text, ...(entry.also || [])].map(normalise);
    if (phrasings.includes(norm)) {
      results.push({ entry, score: 2 }); // exact match
      continue;
    }
    const groups = (entry.keywords || []).length;
    const hits = keywordHits(entry, norm, words);
    if (!hits) continue;
    // Dice-style overlap: rewards entries whose keyword groups are all present,
    // and inputs that contain little else.
    const score = (2 * hits) / (groups + Math.max(content.length, 1));
    results.push({ entry, score });
  }
  return results.sort((a, b) => b.score - a.score);
}

const MIN_SCORE = 0.3;

/**
 * Best match plus up to 2 alternatives ("Did you mean…?").
 * `texts` may hold several speech-recognition alternatives; their rankings are merged.
 */
export function match(texts, entries) {
  const list = Array.isArray(texts) ? texts : [texts];
  const best = new Map(); // entry.text -> best result
  for (const t of list) {
    for (const r of rank(t, entries)) {
      const prev = best.get(r.entry.text);
      if (!prev || r.score > prev.score) best.set(r.entry.text, r);
    }
  }
  const ranked = [...best.values()].sort((a, b) => b.score - a.score).filter((r) => r.score >= MIN_SCORE);
  return {
    match: ranked[0]?.entry || null,
    alternatives: ranked.slice(1, 3).map((r) => r.entry),
  };
}
