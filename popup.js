const $ = (id) => document.getElementById(id);
const obvEl = $('obv');
const revEl = $('rev');
const mintEl = $('mint');
const denomEl = $('denom');
const resultsEl = $('results');
const countEl = $('count');
const navEl = $('nav');
const posEl = $('pos');
const chipsEl = $('chips');
const statusEl = $('status');
let tabId = null;
let debounceTimer = null;
let lastQuery = null;

function showStatus(msg) {
  statusEl.textContent = msg;
  statusEl.style.display = 'block';
  resultsEl.hidden = true;
}

function currentQuery() {
  return { obv: obvEl.value.trim(), rev: revEl.value.trim(), mint: mintEl.value.trim(), denom: denomEl.value.trim() };
}

function updatePos(res) {
  const n = (res && res.count) || 0;
  if (!n || typeof res.current !== 'number' || res.current < 0) return;
  posEl.textContent = res.current + 1 + ' of ' + n;
}

function renderResults(res) {
  statusEl.style.display = 'none';
  resultsEl.hidden = false;
  const n = (res && res.count) || 0;
  navEl.hidden = n === 0;
  if (n === 0) {
    const rows = (res && res.rows) || 0;
    countEl.textContent = rows
      ? 'No matches (' + rows + ' coin rows on page)'
      : 'No WildWinds coin rows found on this page';
  } else {
    countEl.textContent = n === 1 ? '1 coin row matches' : n + ' coin rows match';
    updatePos(res);
  }
  chipsEl.textContent = '';
  ((res && res.labels) || []).forEach((label, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.title = 'Jump to this row';
    b.addEventListener('click', () => {
      if (tabId == null) return;
      chrome.tabs.sendMessage(tabId, { type: 'goto', index: i }, (r) => {
        if (chrome.runtime.lastError) return;
        updatePos(r);
      });
    });
    chipsEl.appendChild(b);
  });
}

function sendSearch() {
  if (tabId == null) return;
  clearTimeout(debounceTimer);
  debounceTimer = null;
  lastQuery = currentQuery();
  chrome.tabs.sendMessage(tabId, { type: 'search', ...lastQuery }, (res) => {
    if (chrome.runtime.lastError) {
      showStatus('Open or reload a WildWinds page, then reopen this popup.');
      return;
    }
    renderResults(res);
  });
}

// dir: 'next' | 'prev'
function nav(dir) {
  if (tabId == null) return;
  chrome.tabs.sendMessage(tabId, { type: dir }, (res) => {
    if (chrome.runtime.lastError) return;
    updatePos(res);
  });
}

function queryInSync() {
  const q = currentQuery();
  return (
    lastQuery &&
    !debounceTimer &&
    q.obv === lastQuery.obv &&
    q.rev === lastQuery.rev &&
    q.mint === lastQuery.mint &&
    q.denom === lastQuery.denom
  );
}

// Enter behaves like Chrome's find bar: finishes a pending search, otherwise
// jumps to the next match.
$('f').addEventListener('submit', (e) => {
  e.preventDefault();
  if (queryInSync()) nav('next');
  else sendSearch();
});

// Shift+Enter goes to the previous match.
window.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.shiftKey) {
    e.preventDefault();
    nav('prev');
  }
});

$('prevBtn').addEventListener('click', () => nav('prev'));
$('nextBtn').addEventListener('click', () => nav('next'));

$('clearBtn').addEventListener('click', () => {
  obvEl.value = '';
  revEl.value = '';
  mintEl.value = '';
  denomEl.value = '';
  lastQuery = null;
  if (tabId != null) chrome.tabs.sendMessage(tabId, { type: 'clear' }, () => void chrome.runtime.lastError);
  statusEl.style.display = 'none';
  resultsEl.hidden = true;
  obvEl.focus();
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') $('clearBtn').click();
});

[obvEl, revEl, mintEl, denomEl].forEach((el) =>
  el.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(sendSearch, 250);
  })
);

chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
  if (!tab) {
    showStatus('No active tab.');
    return;
  }
  tabId = tab.id;
  chrome.tabs.sendMessage(tabId, { type: 'getState' }, (res) => {
    if (chrome.runtime.lastError) {
      showStatus('Open or reload a WildWinds page, then reopen this popup.');
      return;
    }
    if (res && (res.obv || res.rev || res.mint || res.denom)) {
      obvEl.value = res.obv;
      revEl.value = res.rev;
      mintEl.value = res.mint;
      denomEl.value = res.denom;
      lastQuery = currentQuery();
      renderResults(res);
    } else {
      obvEl.focus();
    }
  });
});
