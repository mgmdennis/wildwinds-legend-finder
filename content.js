(() => {
  const HIT_CLASS = 'wwf-hit';
  const CURRENT_CLASS = 'wwf-current';
  const OVERLAY_ID = 'wwf-overlay';

  let state = { obv: '', rev: '', mint: '', denom: '', hits: [], rows: 0, current: -1 };
  let overlayPosEl = null;
  let overlayChipsEl = null;

  document.documentElement.dataset.wwfLegendFinder = '1';

  function cleanText(el) {
    return (el.textContent || '').replace(/\s+/g, ' ');
  }

  // The description cell is the longest cell of the row (heading is "RIC 134",
  // link cells are "Text"/"Image").
  function rowDesc(el) {
    if (el.tagName === 'TR' && el.cells && el.cells.length) {
      let desc = '';
      let len = -1;
      for (const c of el.cells) {
        const t = cleanText(c).trim();
        if (t.length > len) {
          len = t.length;
          desc = t;
        }
      }
      return desc;
    }
    return cleanText(el).trim();
  }

  function isCandidate(desc) {
    return desc.length >= 120 || desc.includes('/') || wwfHasMarkers(desc);
  }

  function findCandidates() {
    const trs = Array.from(document.querySelectorAll('tr')).filter((tr) =>
      isCandidate(rowDesc(tr))
    );
    if (trs.length) return trs;
    return Array.from(document.querySelectorAll('td')).filter((td) =>
      isCandidate(cleanText(td).trim())
    );
  }

  function clearMarks() {
    document.querySelectorAll('.' + HIT_CLASS).forEach((el) => el.classList.remove(HIT_CLASS));
    document.querySelectorAll('.' + CURRENT_CLASS).forEach((el) => el.classList.remove(CURRENT_CLASS));
  }

  function posResult() {
    return { ok: true, current: state.current, count: state.hits.length };
  }

  // Jump to hit i (wraps like Chrome's find bar). The current match keeps a
  // strong persistent highlight until you navigate elsewhere or clear.
  function gotoHit(i) {
    const n = state.hits.length;
    if (!n) {
      state.current = -1;
      return posResult();
    }
    const idx = ((i % n) + n) % n;
    document.querySelectorAll('.' + CURRENT_CLASS).forEach((el) => el.classList.remove(CURRENT_CLASS));
    state.current = idx;
    const hit = state.hits[idx];
    hit.el.classList.add(CURRENT_CLASS);
    hit.el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    updateOverlayNav();
    return posResult();
  }

  function nextHit() {
    return gotoHit(state.current + 1);
  }

  function prevHit() {
    return gotoHit(state.current - 1);
  }

  function search(obv, rev, mint, denom) {
    clearMarks();
    const pats = {
      obvRe: wwfLegendRegex(obv),
      revRe: wwfLegendRegex(rev),
      mintRe: wwfMintRegex(mint),
      denomRe: wwfDenomRegex(denom),
    };
    const hits = [];
    let rows = 0;
    if (pats.obvRe || pats.revRe || pats.mintRe || pats.denomRe) {
      const candidates = findCandidates();
      rows = candidates.length;
      for (const el of candidates) {
        const raw = cleanText(el);
        const desc = rowDesc(el);
        const head =
          el.tagName === 'TR' && el.cells && el.cells.length ? cleanText(el.cells[0]).trim() : '';
        if (wwfMatchRow(desc, raw, pats).hit) {
          el.classList.add(HIT_CLASS);
          hits.push({ el, label: wwfRicLabel(desc, head) });
        }
      }
    }
    state = { obv: obv || '', rev: rev || '', mint: mint || '', denom: denom || '', hits, rows, current: -1 };
    renderOverlay();
    if (hits.length) gotoHit(0);
    return { count: hits.length, labels: hits.map((h) => h.label), rows, current: state.current };
  }

  function clearAll() {
    clearMarks();
    state = { obv: '', rev: '', mint: '', denom: '', hits: [], rows: 0, current: -1 };
    renderOverlay();
  }

  function renderOverlay() {
    overlayPosEl = null;
    overlayChipsEl = null;
    let ov = document.getElementById(OVERLAY_ID);
    if (!state.obv && !state.rev && !state.mint) {
      if (ov) ov.remove();
      return;
    }
    if (!ov) {
      ov = document.createElement('div');
      ov.id = OVERLAY_ID;
      document.body.appendChild(ov);
    }
    ov.textContent = '';
    const head = document.createElement('div');
    head.className = 'wwf-head';
    const title = document.createElement('span');
    title.className = 'wwf-count';
    const n = state.hits.length;
    title.textContent = n + (n === 1 ? ' match' : ' matches');
    const clearBtn = document.createElement('button');
    clearBtn.className = 'wwf-clear';
    clearBtn.textContent = 'Clear';
    clearBtn.addEventListener('click', clearAll);
    head.append(title, clearBtn);
    ov.appendChild(head);
    if (!n) {
      const none = document.createElement('div');
      none.className = 'wwf-none';
      none.textContent = state.rows
        ? 'No coin rows match (' + state.rows + ' rows on page).'
        : 'No WildWinds coin rows found on this page.';
      ov.appendChild(none);
      return;
    }
    const nav = document.createElement('div');
    nav.className = 'wwf-nav';
    const prevBtn = document.createElement('button');
    prevBtn.className = 'wwf-nav-btn';
    prevBtn.textContent = '▲';
    prevBtn.title = 'Previous match';
    prevBtn.addEventListener('click', prevHit);
    overlayPosEl = document.createElement('span');
    overlayPosEl.className = 'wwf-pos';
    const nextBtn = document.createElement('button');
    nextBtn.className = 'wwf-nav-btn';
    nextBtn.textContent = '▼';
    nextBtn.title = 'Next match';
    nextBtn.addEventListener('click', nextHit);
    nav.append(prevBtn, overlayPosEl, nextBtn);
    ov.appendChild(nav);
    const chips = document.createElement('div');
    chips.className = 'wwf-chips';
    state.hits.forEach((h, i) => {
      const b = document.createElement('button');
      b.className = 'wwf-chip';
      b.textContent = h.label;
      b.title = 'Jump to this row';
      b.addEventListener('click', () => gotoHit(i));
      chips.appendChild(b);
    });
    overlayChipsEl = chips;
    ov.appendChild(chips);
    updateOverlayNav();
  }

  function updateOverlayNav() {
    const n = state.hits.length;
    if (overlayPosEl) {
      overlayPosEl.textContent = n ? state.current + 1 + ' of ' + n : '';
    }
    if (overlayChipsEl) {
      overlayChipsEl.querySelectorAll('.wwf-chip').forEach((b, idx) =>
        b.classList.toggle('wwf-chip-current', idx === state.current)
      );
    }
  }

  function snapshot() {
    return {
      obv: state.obv,
      rev: state.rev,
      mint: state.mint,
      denom: state.denom,
      count: state.hits.length,
      rows: state.rows,
      current: state.current,
      labels: state.hits.map((h) => h.label),
    };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== 'object') return false;
    if (msg.type === 'search') sendResponse(search(msg.obv || '', msg.rev || '', msg.mint || '', msg.denom || ''));
    else if (msg.type === 'next') sendResponse(nextHit());
    else if (msg.type === 'prev') sendResponse(prevHit());
    else if (msg.type === 'goto') sendResponse(gotoHit(msg.index));
    else if (msg.type === 'clear') { clearAll(); sendResponse({ ok: true }); }
    else if (msg.type === 'getState') sendResponse(snapshot());
    return false;
  });

  window.__WWF = { search, next: nextHit, prev: prevHit, goto: gotoHit, clear: clearAll, getState: snapshot };
})();
