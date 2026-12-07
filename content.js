(() => {
  const HIT_CLASS = 'wwf-hit';
  const CURRENT_CLASS = 'wwf-current';
  const MATCHED_CLASS = 'wwf-matched'; // filter-mode marker: no visual style
  const FOCUS_CLASS = 'wwf-focus'; // filter-mode current match: outline only
  const ROW_CLASS = 'wwf-row'; // marks coin rows the extension knows about
  const FILTER_BODY_CLASS = 'wwf-filter-on';
  const OVERLAY_ID = 'wwf-overlay';

  let state = { obv: '', obvDesc: '', rev: '', revDesc: '', mint: '', denom: '', filter: false, hits: [], rows: 0, current: -1 };
  let overlayPosEl = null;
  let overlayChipsEl = null;
  let overlayNomEl = null;
  const nomismaCache = new Map(); // row element → {status, num, pick, n}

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
    [HIT_CLASS, CURRENT_CLASS, MATCHED_CLASS, FOCUS_CLASS].forEach((cls) => {
      document.querySelectorAll('.' + cls).forEach((el) => el.classList.remove(cls));
    });
    clearAllFocusBg();
    document.body.classList.remove(FILTER_BODY_CLASS);
  }

  // drop-shadow casts around PAINTED pixels — transparent cells would leave
  // only the text glyphs in the silhouette, shadowing the text itself. While
  // a row is focused (filter mode), fill the row strip with the colour it
  // already appears to have (resolved from its ancestors) so the shadow wraps
  // the row BOX instead. The inline fill is removed when focus leaves.
  function setFocusBg(el, on) {
    if (!el || el.tagName !== 'TR') return;
    if (on) {
      if (getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)') return;
      let p = el.parentElement;
      let bg = '';
      while (p) {
        const c = getComputedStyle(p).backgroundColor;
        if (c && c !== 'rgba(0, 0, 0, 0)') {
          bg = c;
          break;
        }
        p = p.parentElement;
      }
      el.dataset.wwfSolid = '1';
      el.style.backgroundColor = bg || '#ffffff';
    } else if (el.dataset.wwfSolid) {
      el.style.backgroundColor = '';
      delete el.dataset.wwfSolid;
    }
  }

  function clearAllFocusBg() {
    document.querySelectorAll('[data-wwf-solid]').forEach((el) => setFocusBg(el, false));
  }

  // Apply the current view mode to the hits: highlight mode paints matched
  // rows yellow (.wwf-hit) and the current row strongly (.wwf-current);
  // filter mode leaves row colours alone, hides non-matching coin rows via
  // the body class, and outlines only the current match (.wwf-focus).
  function applyMatchMarks() {
    const queryActive = !!(state.obv || state.obvDesc || state.rev || state.revDesc || state.mint || state.denom);
    document.body.classList.toggle(FILTER_BODY_CLASS, state.filter && queryActive);
    clearAllFocusBg();
    state.hits.forEach((h, i) => {
      h.el.classList.toggle(MATCHED_CLASS, state.filter);
      h.el.classList.toggle(HIT_CLASS, !state.filter);
      h.el.classList.toggle(FOCUS_CLASS, state.filter && i === state.current);
      h.el.classList.toggle(CURRENT_CLASS, !state.filter && i === state.current);
    });
    if (state.filter && state.current >= 0 && state.hits[state.current]) {
      setFocusBg(state.hits[state.current].el, true);
    }
  }

  function setFilter(on) {
    state.filter = !!on;
    applyMatchMarks();
    renderOverlay();
    return { ok: true, filter: state.filter };
  }

  function posResult() {
    return { ok: true, current: state.current, count: state.hits.length, nomisma: currentNomisma() };
  }

  function currentNomisma() {
    const hit = state.hits[state.current];
    return hit ? nomismaCache.get(hit.el) || null : null;
  }

  function slug(id) {
    return String(id || '').replace(/^.*\//, '');
  }

  const NOMISMA_BY = { legends: '', rev: 'by reverse legend', obv: 'by obverse legend', number: 'by RIC number alone' };

  // --- image preview: shows the selected row's coin photo ~1s after the
  // selection settles (preloaded immediately so it's usually ready) ---
  const IMAGE_CARD_ID = 'wwf-image-card';
  let imageTimer = null;
  let imageCardEl = null;
  let imageCardImg = null;
  let imageCardLink = null;
  let imageCardNote = null;
  let imageCardExpand = null;
  let imageDismissed = false;

  function findImageUrl(el) {
    if (!el || !el.querySelectorAll) return null;
    for (const a of el.querySelectorAll('a[href]')) {
      const href = a.getAttribute('href') || '';
      if (/\.(jpe?g|gif|png)$/i.test(href)) {
        try {
          return new URL(href, location.href).href;
        } catch (e) {
          return null;
        }
      }
    }
    return null;
  }

  function hideImageCard() {
    if (imageCardEl) imageCardEl.style.display = 'none';
  }

  function setImageExpanded(on) {
    if (!imageCardEl) return;
    imageCardEl.classList.toggle('wwf-img-expanded', !!on);
    imageCardExpand.textContent = on ? '⤡' : '⤢';
    imageCardExpand.title = on ? 'Collapse back to normal size' : 'Expand to double size';
  }

  function ensureImageCard() {
    if (imageCardEl) return;
    imageCardEl = document.createElement('div');
    imageCardEl.id = IMAGE_CARD_ID;
    const close = document.createElement('button');
    close.className = 'wwf-img-close';
    close.textContent = '×';
    close.title = 'Hide image (reappears on the next selection)';
    close.addEventListener('click', () => {
      imageDismissed = true;
      hideImageCard();
    });
    imageCardExpand = document.createElement('button');
    imageCardExpand.className = 'wwf-img-expand';
    imageCardExpand.textContent = '⤢';
    imageCardExpand.addEventListener('click', () =>
      setImageExpanded(!imageCardEl.classList.contains('wwf-img-expanded'))
    );
    imageCardLink = document.createElement('a');
    imageCardLink.target = '_blank';
    imageCardLink.title = 'Open the full image';
    imageCardImg = document.createElement('img');
    imageCardImg.alt = 'Coin image';
    imageCardLink.appendChild(imageCardImg);
    imageCardNote = document.createElement('div');
    imageCardNote.className = 'wwf-img-note';
    imageCardEl.append(close, imageCardExpand, imageCardLink, imageCardNote);
    document.body.appendChild(imageCardEl);
    setImageExpanded(false);
  }

  function showImageCard(url) {
    if (imageDismissed || !url) return;
    ensureImageCard();
    imageCardEl.style.display = '';
    imageCardImg.style.display = 'none';
    imageCardImg.onload = () => {
      imageCardImg.style.display = '';
      imageCardNote.textContent = '';
    };
    imageCardImg.onerror = () => {
      imageCardNote.textContent = 'image failed to load';
    };
    imageCardNote.textContent = 'loading…';
    imageCardImg.src = url;
    imageCardLink.href = url;
  }

  function showImageSoon(el) {
    if (imageTimer) clearTimeout(imageTimer);
    imageTimer = null;
    if (!el) {
      imageDismissed = false;
      hideImageCard();
      return;
    }
    imageDismissed = false;
    const url = findImageUrl(el);
    if (!url) {
      hideImageCard();
      return;
    }
    const pre = new Image(); // warm the browser cache while the user reads
    pre.src = url;
    imageTimer = setTimeout(() => showImageCard(url), 1000);
  }

  function nomismaByText(pick) {
    let t = NOMISMA_BY[pick.by] || '';
    if (pick.baseOf) t = (t ? t + ', ' : '') + 'base type for RIC ' + pick.baseOf;
    return t;
  }

  // Asynchronously resolve the nomisma.org (OCRE) id for the selected row.
  // The background service worker does the SPARQL fetch; core.js picks the
  // candidate whose legends line up with the row. Letter-suffixed numbers
  // ("21b") often don't exist in OCRE — if the exact suffix doesn't produce a
  // LEGEND-based match, retry the bare number and label the result as the
  // base type.
  function triggerNomisma(el) {
    if (!el || nomismaCache.has(el)) {
      updateOverlayNomisma();
      return;
    }
    const desc = rowDesc(el);
    const head =
      el.tagName === 'TR' && el.cells && el.cells.length ? cleanText(el.cells[0]).trim() : '';
    const num = wwfRicNumber(desc, head);
    if (!num) {
      nomismaCache.set(el, { status: 'none' });
      updateOverlayNomisma();
      return;
    }
    const vol = wwfRicVolume(desc, head);
    nomismaCache.set(el, { status: 'pending', num });
    updateOverlayNomisma();
    const runs = wwfLegendRuns(desc);
    const bare = num.replace(/[A-Za-z]$/, '');
    const isLegendBased = (p) => p.by === 'legends' || p.by === 'rev' || p.by === 'obv';

    const finish = (pick, n) => {
      nomismaCache.set(el, { status: 'done', num, pick, n });
      updateOverlayNomisma();
    };

    const queryNum = (q, cb) => {
      chrome.runtime.sendMessage({ type: 'nomismaLookup', num: q, vol }, (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) {
          nomismaCache.set(el, { status: 'failed', num });
          updateOverlayNomisma();
          return;
        }
        const candidates = res.candidates || [];
        cb(wwfPickNomismaId(runs.obv, runs.rev, candidates), candidates.length);
      });
    };

    queryNum(num, (pick, n) => {
      if (pick && isLegendBased(pick)) {
        finish(pick, n);
        return;
      }
      if (bare === num) {
        finish(pick, n);
        return;
      }
      queryNum(bare, (pick2, n2) => {
        if (pick2 && (isLegendBased(pick2) || !pick)) {
          pick2.baseOf = num;
          finish(pick2, n > 0 ? n : n2);
        } else {
          finish(pick, n);
        }
      });
    });
  }

  function fallbackCopy(text, done) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } catch (e) {}
    ta.remove();
    done();
  }

  function copyToClipboard(text, btn) {
    const done = () => {
      const old = btn.textContent;
      btn.textContent = 'Copied';
      btn.disabled = true;
      setTimeout(() => {
        btn.textContent = old;
        btn.disabled = false;
      }, 1200);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
    } else {
      fallbackCopy(text, done);
    }
  }

  function ocreSearchUrl(runs) {
    const q = (runs && (runs.obv || runs.rev)) || '';
    return 'https://numismatics.org/ocre/results?q=' + encodeURIComponent(q).replace(/%20/g, '+');
  }

  // Fill the overlay's nomisma box for the currently selected row.
  function updateOverlayNomisma() {
    if (!overlayNomEl) return;
    const box = overlayNomEl;
    box.textContent = '';
    const res = currentNomisma();
    if (!res || res.status === 'none') return;

    const label = document.createElement('div');
    label.className = 'wwf-nom-label';
    label.textContent = 'Nomisma id — RIC ' + res.num;
    box.appendChild(label);

    if (res.status === 'pending') {
      const p = document.createElement('div');
      p.className = 'wwf-nom-wait';
      p.textContent = 'looking up on nomisma.org…';
      box.appendChild(p);
      return;
    }
    if (res.status === 'failed') {
      const f = document.createElement('div');
      f.className = 'wwf-nom-wait';
      f.textContent = 'nomisma.org unreachable';
      box.appendChild(f);
      return;
    }
    if (res.pick) {
      const row = document.createElement('div');
      row.className = 'wwf-nom-row';
      const id = document.createElement('span');
      id.className = 'wwf-nom-id';
      id.textContent = slug(res.pick.id);
      id.title = res.pick.id;
      row.appendChild(id);
      if (nomismaByText(res.pick)) {
        const by = document.createElement('span');
        by.className = 'wwf-nom-by';
        by.textContent = nomismaByText(res.pick);
        row.appendChild(by);
      }
      const copyBtn = document.createElement('button');
      copyBtn.className = 'wwf-nom-copy';
      copyBtn.textContent = 'Copy';
      copyBtn.title = 'Copy the id for the coinlabel lookup bar';
      copyBtn.addEventListener('click', () => copyToClipboard(slug(res.pick.id), copyBtn));
      row.appendChild(copyBtn);
      const openA = document.createElement('a');
      openA.className = 'wwf-nom-open';
      openA.href = 'https://numismatics.org/ocre/id/' + slug(res.pick.id);
      openA.target = '_blank';
      openA.textContent = 'OCRE ↗';
      openA.title = 'Open the record on OCRE';
      row.appendChild(openA);
      box.appendChild(row);
    } else {
      const row = document.createElement('div');
      row.className = 'wwf-nom-row';
      const miss = document.createElement('span');
      miss.className = 'wwf-nom-miss';
      miss.textContent = res.n
        ? 'no unique match (' + res.n + ' candidates)'
        : 'not found in OCRE';
      row.appendChild(miss);
      const searchA = document.createElement('a');
      searchA.className = 'wwf-nom-open';
      searchA.href = ocreSearchUrl(wwfLegendRuns(rowDesc(state.hits[state.current].el)));
      searchA.target = '_blank';
      searchA.textContent = 'Search ↗';
      row.appendChild(searchA);
      box.appendChild(row);
    }
  }

  // Jump to hit i (wraps like Chrome's find bar). The current match keeps a
  // strong persistent highlight until you navigate elsewhere or clear.
  function gotoHit(i) {
    const n = state.hits.length;
    if (!n) {
      state.current = -1;
      showImageSoon(null);
      return posResult();
    }
    const idx = ((i % n) + n) % n;
    document.querySelectorAll('.' + CURRENT_CLASS).forEach((el) => el.classList.remove(CURRENT_CLASS));
    document.querySelectorAll('.' + FOCUS_CLASS).forEach((el) => el.classList.remove(FOCUS_CLASS));
    clearAllFocusBg();
    state.current = idx;
    const hit = state.hits[idx];
    hit.el.classList.add(state.filter ? FOCUS_CLASS : CURRENT_CLASS);
    if (state.filter) setFocusBg(hit.el, true);
    hit.el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    triggerNomisma(hit.el);
    showImageSoon(hit.el);
    updateOverlayNav();
    return posResult();
  }

  function nextHit() {
    return gotoHit(state.current + 1);
  }

  function prevHit() {
    return gotoHit(state.current - 1);
  }

  function search(q) {
    q = q || {};
    clearMarks();
    const pats = {
      obvRe: wwfLegendRegex(q.obv),
      obvDescRe: wwfLegendRegex(q.obvDesc),
      revRe: wwfLegendRegex(q.rev),
      revDescRe: wwfLegendRegex(q.revDesc),
      mintRe: wwfMintRegex(q.mint),
      denomRe: wwfDenomRegex(q.denom),
    };
    const hits = [];
    let rows = 0;
    if (pats.obvRe || pats.obvDescRe || pats.revRe || pats.revDescRe || pats.mintRe || pats.denomRe) {
      const candidates = findCandidates();
      rows = candidates.length;
      for (const el of candidates) {
        el.classList.add(ROW_CLASS); // marks known coin rows for filter mode
        const raw = cleanText(el);
        const desc = rowDesc(el);
        const head =
          el.tagName === 'TR' && el.cells && el.cells.length ? cleanText(el.cells[0]).trim() : '';
        if (wwfMatchRow(desc, raw, pats).hit) {
          hits.push({ el, label: wwfRicLabel(desc, head) });
        }
      }
    }
    state = {
      obv: q.obv || '',
      obvDesc: q.obvDesc || '',
      rev: q.rev || '',
      revDesc: q.revDesc || '',
      mint: q.mint || '',
      denom: q.denom || '',
      filter: state.filter,
      hits,
      rows,
      current: -1,
    };
    applyMatchMarks();
    renderOverlay();
    if (hits.length) gotoHit(0);
    else showImageSoon(null);
    return {
      count: hits.length,
      labels: hits.map((h) => h.label),
      rows,
      current: state.current,
      nomisma: currentNomisma(),
    };
  }

  function clearAll() {
    clearMarks();
    state = { obv: '', obvDesc: '', rev: '', revDesc: '', mint: '', denom: '', filter: state.filter, hits: [], rows: 0, current: -1 };
    showImageSoon(null);
    renderOverlay();
  }

  function renderOverlay() {
    overlayPosEl = null;
    overlayChipsEl = null;
    overlayNomEl = null;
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
    // the nomisma id box is pinned above the chips so it never needs
    // scrolling to reach — the chip list scrolls internally instead
    overlayNomEl = document.createElement('div');
    overlayNomEl.className = 'wwf-nom';
    ov.appendChild(overlayNomEl);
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
    // the hide-others checkbox lives at the BOTTOM of the overlay, away from
    // the ▲▼ / Clear / chip click lanes
    const filterRow = document.createElement('label');
    filterRow.className = 'wwf-filter-row';
    const filterChk = document.createElement('input');
    filterChk.type = 'checkbox';
    filterChk.checked = !!state.filter;
    filterChk.addEventListener('change', () => setFilter(filterChk.checked));
    filterRow.append(filterChk, document.createTextNode(' hide others'));
    filterRow.title = 'Hide rows that don\'t match; matched rows keep their own colours and the current one is outlined';
    ov.appendChild(filterRow);
    updateOverlayNav();
    updateOverlayNomisma();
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
      obvDesc: state.obvDesc,
      rev: state.rev,
      revDesc: state.revDesc,
      mint: state.mint,
      denom: state.denom,
      filter: state.filter,
      count: state.hits.length,
      rows: state.rows,
      current: state.current,
      nomisma: currentNomisma(),
      labels: state.hits.map((h) => h.label),
    };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== 'object') return false;
    if (msg.type === 'search') {
      sendResponse(search({
        obv: msg.obv || '',
        obvDesc: msg.obvDesc || '',
        rev: msg.rev || '',
        revDesc: msg.revDesc || '',
        mint: msg.mint || '',
        denom: msg.denom || '',
      }));
    }
    else if (msg.type === 'next') sendResponse(nextHit());
    else if (msg.type === 'prev') sendResponse(prevHit());
    else if (msg.type === 'goto') sendResponse(gotoHit(msg.index));
    else if (msg.type === 'setFilter') sendResponse(setFilter(!!msg.on));
    else if (msg.type === 'clear') { clearAll(); sendResponse({ ok: true }); }
    else if (msg.type === 'getState') sendResponse(snapshot());
    return false;
  });

  window.__WWF = { search, next: nextHit, prev: prevHit, goto: gotoHit, setFilter, clear: clearAll, getState: snapshot };
})();
