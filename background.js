// background.js — service worker: the only place cross-origin fetches are
// allowed in MV3. Answers nomisma.org SPARQL lookups for the content script.

const NOMISMA_QUERY = 'https://nomisma.org/query';

async function nomismaLookup(num, vol) {
  // With a volume ("RIC VII 122" → vol 7), narrow to that volume; the
  // [^.]* after the digit tolerates split-volume ids (ric.2_1(2)) and the
  // (?!\d) keeps volume 1 from matching volume-10 ids.
  const idPattern = vol
    ? 'ric\\\\.' + vol + '(?![\\\\d])[^.]*\\\\.[^.]+\\\\.' + num + '$'
    : 'ric\\\\.[^.]+\\\\.[^.]+\\\\.' + num + '$';
  const sparql =
    'PREFIX nmo: <http://nomisma.org/ontology#>\n' +
    'SELECT ?id ?obvLegend ?revLegend WHERE {\n' +
    '  ?id a nmo:TypeSeriesItem ;\n' +
    '      nmo:hasObverse ?obv ;\n' +
    '      nmo:hasReverse ?rev .\n' +
    '  ?obv nmo:hasLegend ?obvLegend .\n' +
    '  ?rev nmo:hasLegend ?revLegend .\n' +
    '  FILTER (REGEX(STR(?id), "' + idPattern + '"))\n' +
    '} LIMIT 500';
  const url = NOMISMA_QUERY + '?query=' + encodeURIComponent(sparql) + '&output=json';
  // The SW's fetch occasionally stalls ~10-15s in Chrome's network stack
  // (curl is fast); give it 30s and one retry before giving up.
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error('nomisma.org HTTP ' + res.status);
      const data = await res.json();
      const bindings = (data && data.results && data.results.bindings) || [];
      return bindings.map((b) => ({
        id: (b.id || {}).value || '',
        obv: (b.obvLegend || {}).value || '',
        rev: (b.revLegend || {}).value || '',
      }));
    } catch (err) {
      if (attempt === 1) throw err;
      // brief pause, then retry with a fresh connection
      await new Promise((r) => setTimeout(r, 800));
    } finally {
      clearTimeout(timer);
    }
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return false;
  if (msg.type === 'nomismaLookup') {
    if (!/^\d+[A-Za-z]?$/.test(String(msg.num || ''))) {
      sendResponse({ ok: false, error: 'bad number' });
      return false;
    }
    const vol = /^\d+$/.test(String(msg.vol || '')) ? String(msg.vol) : null;
    nomismaLookup(String(msg.num), vol)
      .then((candidates) => sendResponse({ ok: true, candidates }))
      .catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
    return true; // async response
  }
  return false;
});
