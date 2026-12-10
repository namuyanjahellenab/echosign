// Sign checklist: for every gloss in assets/signs/manifest.json, the avatar motion's status
// (Approved / Draft / Not made) and whether a source video exists in assets/signs/ (used only
// as a source for the Sign studio). This is how staff see what is left to capture.
import { $, $$, el, icon } from './ui.js';
import { findClip, probeClip, clearClipCache } from './signs.js';
import { PACKS, packEntries } from './packs/index.js';
import { motionStatuses, statusName } from './avatar/library.js';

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
  const list = $('#clips-list');
  let glosses = [];       // manifest entries
  let recorded = new Map(); // gloss -> url | null (source video)
  let motion = {};          // gloss -> { status }
  let filter = 'all';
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
      motion = await motionStatuses().catch(() => ({}));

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
    const st = (g) => motion[g.gloss]?.status;
    const done = glosses.filter((g) => st(g) === 'approved').length;
    const drafts = glosses.filter((g) => st(g) === 'draft').length;
    const videos = glosses.filter((g) => recorded.get(g.gloss)).length;
    $('#clips-count').textContent = `${done} of ${total} signs approved`;
    $('#clips-sub').textContent = `${drafts} draft · ${total - done - drafts} not made or rejected · ${videos} source videos`;
    $('#clips-bar').style.width = total ? `${(done / total) * 100}%` : '0';

    const shown = glosses.filter((g) => {
      const ok = st(g) === 'approved';
      return filter === 'all' || (filter === 'recorded' ? ok : !ok);
    });

    if (!shown.length) {
      list.replaceChildren(el('li', { className: 'empty-state' }, [
        el('p', { textContent: filter === 'recorded' ? 'No signs approved yet.' : 'Every sign is approved.' }),
      ]));
      return;
    }

    list.replaceChildren(...shown.map((g) => {
      const has = !!recorded.get(g.gloss);
      const s = st(g);
      const uses = g.usedBy || [];
      const usedText = uses.length
        ? `Used in: ${uses.slice(0, 2).map((u) => u.text).join(' · ')}${uses.length > 2 ? ` and ${uses.length - 2} more` : ''}`
        : '';
      const row = el('button', {
        type: 'button',
        className: 'clip-row',
      }, [
        el('span', { className: `clip-status ${s === 'approved' ? 'is-recorded' : 'is-missing'}` }, [
          s === 'approved' ? icon('check', 'icon icon-sm') : null,
          el('span', { textContent: statusName(s) }),
        ]),
        el('span', { className: 'clip-text' }, [
          el('span', { className: 'clip-gloss', textContent: g.gloss }),
          el('span', { className: 'clip-meaning', textContent: g.meaning }),
          el('span', { className: 'clip-used', textContent: has ? 'Source video: yes' : 'Source video: no' }),
          usedText ? el('span', { className: 'clip-used', textContent: usedText }) : null,
        ]),
        icon('chevron-right', 'icon icon-sm'),
      ]);
      // Opens the sign in the Sign studio, where its takes can be captured, edited and reviewed.
      row.addEventListener('click', () => { location.hash = `#studio/${encodeURIComponent(g.gloss)}`; });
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
