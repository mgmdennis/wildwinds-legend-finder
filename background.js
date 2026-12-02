// background.js — service worker: the only place cross-origin fetches are
// allowed in MV3. Answers nomisma.org SPARQL lookups for the content script.

const NOMISMA_QUERY = 'https://nomisma.org/query';

async function nomismaLookup(num) {
  const sparql =
    'PREFIX nmo: <http://nomisma.org/ontology#>\n' +
    'SELECT ?id ?obvLegend ?revLegend WHERE {\n' +
    '  ?id a nmo:TypeSeriesItem ;\n' +
    '      nmo:hasObverse ?obv ;\n' +
    '      nmo:hasReverse ?rev .\n' +
    '  ?obv nmo:hasLegend ?obvLegend .\n' +
    '  ?rev nmo:hasLegend ?revLegend .\n' +
    '  FILTER (REGEX(STR(?id), "ric\\\\.[^.]+\\\\.[^.]+\\\\.' + num + '$"))\n' +
    '} LIMIT 500';
  const url = NOMISMA_QUERY + '?query=' + encodeURIComponent(sparql) + '&output=json';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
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
  } finally {
    clearTimeout(timer);
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return false;
  if (msg.type === 'nomismaLookup') {
    if (!/^\d+[A-Za-z]?$/.test(String(msg.num || ''))) {
      sendResponse({ ok: false, error: 'bad number' });
      return false;
    }
    nomismaLookup(String(msg.num))
      .then((candidates) => sendResponse({ ok: true, candidates }))
      .catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
    return true; // async response
  }
  return false;
});
