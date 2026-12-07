const $ = (id) => document.getElementById(id);
const obvEl = $('obv');
const revEl = $('rev');
const mintEl = $('mint');
const denomEl = $('denom');
const obvDescEl = $('obvDesc');
const revDescEl = $('revDesc');
const resultsEl = $('results');
const countEl = $('count');
const navEl = $('nav');
const posEl = $('pos');
const nomEl = $('nomisma');
const chipsEl = $('chips');
const statusEl = $('status');
const filterChkEl = $('filterChk');
let tabId = null;
let debounceTimer = null;
let lastQuery = null;

function showStatus(msg) {
  statusEl.textContent = msg;
  statusEl.style.display = 'block';
  resultsEl.hidden = true;
}

function currentQuery() {
  return { obv: obvEl.value.trim(), obvDesc: obvDescEl.value.trim(), rev: revEl.value.trim(), revDesc: revDescEl.value.trim(), mint: mintEl.value.trim(), denom: denomEl.value.trim() };
}

function updatePos(res) {
  const n = (res && res.count) || 0;
  if (!n || typeof res.current !== 'number' || res.current < 0) return;
  posEl.textContent = res.current + 1 + ' of ' + n;
}

const NOMISMA_BY = { legends: '', rev: 'by reverse legend', obv: 'by obverse legend', number: 'by RIC number alone' };

function nomismaByText(pick) {
  let t = NOMISMA_BY[pick.by] || '';
  if (pick.baseOf) t = (t ? t + ', ' : '') + 'base type for RIC ' + pick.baseOf;
  return t;
}

function slug(id) {
  return String(id || '').replace(/^.*\//, '');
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
  navigator.clipboard.writeText(text).then(done, () => {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } catch (e) {}
    ta.remove();
    done();
  });
}

function renderNomisma(n) {
  nomEl.textContent = '';
  if (!n || n.status === 'none' || n.status === 'failed') {
    nomEl.hidden = true;
    return;
  }
  if (n.status === 'pending') {
    nomEl.hidden = false;
    const s = document.createElement('span');
    s.className = 'nom-wait';
    s.textContent = 'RIC ' + n.num + ': looking up nomisma id…';
    nomEl.appendChild(s);
    setTimeout(() => {
      if (tabId != null) chrome.tabs.sendMessage(tabId, { type: 'getState' }, (r) => {
        if (chrome.runtime.lastError) return;
        if (nomEl.contains(s)) renderNomisma(r && r.nomisma);
      });
    }, 2000);
    return;
  }
  if (n.pick) {
    nomEl.hidden = false;
    const id = document.createElement('span');
    id.className = 'nom-id';
    id.textContent = slug(n.pick.id);
    id.title = n.pick.id;
    nomEl.appendChild(id);
    if (nomismaByText(n.pick)) {
      const by = document.createElement('span');
      by.className = 'nom-by';
      by.textContent = nomismaByText(n.pick);
      nomEl.appendChild(by);
    }
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'nom-copy';
    copyBtn.textContent = 'Copy';
    copyBtn.addEventListener('click', () => copyToClipboard(slug(n.pick.id), copyBtn));
    nomEl.appendChild(copyBtn);
    const openA = document.createElement('a');
    openA.className = 'nom-open';
    openA.href = 'https://numismatics.org/ocre/id/' + slug(n.pick.id);
    openA.target = '_blank';
    openA.textContent = 'OCRE ↗';
    nomEl.appendChild(openA);
  } else {
    nomEl.hidden = false;
    const miss = document.createElement('span');
    miss.className = 'nom-miss';
    miss.textContent = 'RIC ' + n.num + ': no unique nomisma id';
    nomEl.appendChild(miss);
  }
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
  renderNomisma(res && res.nomisma);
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
        renderNomisma(r && r.nomisma);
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
    renderNomisma(res && res.nomisma);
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
    q.denom === lastQuery.denom &&
    q.obvDesc === lastQuery.obvDesc &&
    q.revDesc === lastQuery.revDesc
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

filterChkEl.addEventListener('change', () => {
  if (tabId == null) return;
  chrome.tabs.sendMessage(tabId, { type: 'setFilter', on: filterChkEl.checked }, () => void chrome.runtime.lastError);
});

$('prevBtn').addEventListener('click', () => nav('prev'));
$('nextBtn').addEventListener('click', () => nav('next'));

$('clearBtn').addEventListener('click', () => {
  obvEl.value = '';
  obvDescEl.value = '';
  revEl.value = '';
  revDescEl.value = '';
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

[obvEl, obvDescEl, revEl, revDescEl, mintEl, denomEl].forEach((el) =>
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
    filterChkEl.checked = !!(res && res.filter);
    if (res && (res.obv || res.obvDesc || res.rev || res.revDesc || res.mint || res.denom)) {
      obvEl.value = res.obv;
      revEl.value = res.rev;
      obvDescEl.value = res.obvDesc || '';
      revDescEl.value = res.revDesc || '';
      mintEl.value = res.mint;
      denomEl.value = res.denom;
      lastQuery = currentQuery();
      renderResults(res);
    } else {
      obvEl.focus();
    }
  });
});
