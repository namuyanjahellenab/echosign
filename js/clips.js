// Sign clips checklist: which glosses from assets/signs/manifest.json have a recorded clip.
import { $, $$, el, icon, reducedMotion } from './ui.js';
import { SignPlayer, findClip, probeClip, clearClipCache } from './signs.js';
import { PACKS, packEntries } from './packs/index.js';

const MANIFEST = './assets/signs/manifest.json';

/** Run async fn over items with at most `limit` running at once. */
async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export function initClips() {
  const player = new SignPlayer($('#clips-player'), { idleText: 'Pick a sign from the list to preview it.' });
  const list = $('#clips-list');
  let glosses = [];       // manifest entries
  let recorded = new Map(); // gloss -> url | null
  let filter = 'all';
  let selected = null;
  let loading = null;

  async function load(force = false) {
    if (loading) return loading;
    loading = (async () => {
      $('#clips-count').textContent = 'Checking clips…';
      if (force) clearClipCache();
      try {
        const res = await fetch(MANIFEST, { cache: 'no-cache' });
        if (!res.ok) throw new Error(String(res.status));
        glosses = (await res.json()).glosses || [];
      } catch {
        glosses = [];
        $('#clips-count').textContent = 'Could not read the clip list';
        showWarning('assets/signs/manifest.json is missing or broken. Run: node tools/build-sign-manifest.mjs');
        list.replaceChildren();
        return;
      }
      const stale = manifestProblems();
      const urls = await pool(glosses, 8, (g) => findClip(g.gloss));
      recorded = new Map(glosses.map((g, i) => [g.gloss, urls[i]]));

      // "Check again" also asks the server about clips the list says are missing, to catch
      // clips that were added without rerunning tools/list-assets.sh.
      let unlisted = [];
      if (force === 'probe' && navigator.onLine) {
        const missing = glosses.filter((g) => !recorded.get(g.gloss));
        const found = await pool(missing, 8, (g) => probeClip(g.gloss));
        unlisted = missing.filter((g, i) => found[i]).map((g) => g.gloss);
      }
      showWarning([
        stale,
        unlisted.length
          ? `${unlisted.length} clip${unlisted.length === 1 ? ' is' : 's are'} in assets/signs but not in the app's list yet (${unlisted.join(', ')}). Run: bash tools/list-assets.sh`
          : null,
      ].filter(Boolean).join(' ') || null);
      render();
    })();
    try { await loading; } finally { loading = null; }
  }

  function showWarning(text) {
    const w = $('#clips-warning');
    w.hidden = !text;
    w.replaceChildren(...(text ? [icon('list'), el('span', { textContent: text })] : []));
  }

  /** A warning if a pack uses a gloss that the manifest doesn't list, else null. */
  function manifestProblems() {
    const inManifest = new Set(glosses.map((g) => g.gloss));
    const missing = new Set();
    for (const pack of PACKS) {
      for (const e of packEntries(pack)) {
        for (const g of [...e.gloss, ...(e.altGloss || [])]) if (!inManifest.has(g)) missing.add(g);
      }
    }
    return missing.size
      ? `The clip list is out of date (${[...missing].join(', ')} not listed). Run: node tools/build-sign-manifest.mjs`
      : null;
  }

  function render() {
    const total = glosses.length;
    const done = glosses.filter((g) => recorded.get(g.gloss)).length;
    $('#clips-count').textContent = `${done} of ${total} recorded`;
    $('#clips-bar').style.width = total ? `${(done / total) * 100}%` : '0';

    const shown = glosses.filter((g) => {
      const has = !!recorded.get(g.gloss);
      return filter === 'all' || (filter === 'recorded' ? has : !has);
    });

    if (!shown.length) {
      list.replaceChildren(el('li', { className: 'empty-state' }, [
        el('p', { textContent: filter === 'recorded' ? 'No clips recorded yet.' : 'Every clip is recorded.' }),
      ]));
      return;
    }

    list.replaceChildren(...shown.map((g) => {
      const has = !!recorded.get(g.gloss);
      const uses = g.usedBy || [];
      const usedText = uses.length
        ? `Used in: ${uses.slice(0, 2).map((u) => u.text).join(' · ')}${uses.length > 2 ? ` and ${uses.length - 2} more` : ''}`
        : '';
      const row = el('button', {
        type: 'button',
        className: 'clip-row',
        'aria-current': String(g.gloss === selected),
      }, [
        el('span', { className: `clip-status ${has ? 'is-recorded' : 'is-missing'}` }, [
          has ? icon('check', 'icon icon-sm') : null,
          el('span', { textContent: has ? 'Recorded' : 'Missing' }),
        ]),
        el('span', { className: 'clip-text' }, [
          el('span', { className: 'clip-gloss', textContent: g.gloss }),
          el('span', { className: 'clip-meaning', textContent: g.meaning }),
          usedText ? el('span', { className: 'clip-used', textContent: usedText }) : null,
        ]),
        icon('chevron-right', 'icon icon-sm'),
      ]);
      row.addEventListener('click', () => {
        selected = g.gloss;
        for (const r of $$('.clip-row', list)) r.setAttribute('aria-current', String(r === row));
        player.play({ glosses: [g.gloss], text: g.meaning });
        if (window.matchMedia('(max-width: 899px)').matches) {
          $('#clips-player').scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth', block: 'center' });
        }
      });
      return el('li', {}, [row]);
    }));
  }

  for (const seg of $$('.seg[data-filter]')) {
    seg.addEventListener('click', () => {
      filter = seg.dataset.filter;
      for (const s of $$('.seg[data-filter]')) s.setAttribute('aria-pressed', String(s === seg));
      render();
    });
  }
  $('#clips-recheck').addEventListener('click', () => load('probe'));

  return {
    enter() { load(true); },
  };
}
