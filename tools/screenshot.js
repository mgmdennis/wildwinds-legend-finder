// Captures README screenshots: the fake wildwinds page with live results
// (highlights, overlay, current match) and the populated popup.
// Run: NODE_PATH="$HOME/node_modules" node tools/screenshot.js
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const WebSocket = require('ws');
const puppeteer = require('puppeteer');

const EXT = path.resolve(__dirname, '..');
const OUT = path.join(EXT, 'screenshots');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const PAGE = `<!doctype html><html><head><title>WildWinds - Septimius Severus, RIC IV part 1</title></head>
<body bgcolor="#D7D5D5">
<font face="Times New Roman">
<div style="max-width:980px;margin:0 auto;padding:14px;background:#fff">
<h2 style="font-family:Times New Roman;font-weight:normal;margin:4px 0">WILDWINDS.COM &mdash; SEPTIMIUS SEVERUS, RIC IV part 1 (193-211 AD)</h2>
<hr>
<table cellspacing="8">
<tr><td bgcolor="#C0C0C0">RIC 134</td><td>Septimius Severus AR denarius, 2.80 gr, 17.58 mm. Rome. 198-200 AD. L SEPT SEV AVG IMP XI PART MAX, laureate head right / MARTI VICTORI, Mars, helmeted, naked to waist, chlamys draped over left arm, standing half right, holding spear, right hand on shield resting on helmet. RIC 134; RSC 320; Sear 6312 var (obv. legend).</td><td>Text</td><td>Image</td></tr>
<tr><td bgcolor="#C0C0C0">RIC 154 var</td><td>Septimius Severus, AR denarius, struck AD 201-210. 3.33 g. SEVERVS PIVS AVG, laureate head right. / AEQVITAS AVGG, Severus seated left on curule chair with Aequitas standing left before him, looking right, holding scales and cornucopiae. RIC 154 var (obv. legend); RSC 17 var. (ditto).</td><td>Text</td><td>Image</td></tr>
<tr><td bgcolor="#C0C0C0">RIC 105</td><td>Septimius Severus AR Denarius. 197 AD. L SEPT SEV PERT AVG IMP VIIII, laureate head right / Rev: P M TR P V COS II P P, Genius, naked, standing half-left, holding patera, sacrificing over altar, and corn ears. Cohen 437. </td><td>Text</td><td>Image</td></tr>
<tr><td bgcolor="#C0C0C0">RIC 302A<br>ADD</td><td>Septimius Severus. AD 193-211. AR Denarius (18mm, 3.41 g, 12h). Rome mint. Struck AD 210. SEVERVS PIVS AVG, Laureate head right / VICTORIAE BRIT, Victory walking right, holding palm and wreath. RIC IV 302v; RSC 727v. (Obverse legend with this reverse type unlisted in RIC). </td><td>Text</td><td>Image</td></tr>
<tr><td bgcolor="#C0C0C0">RIC 519V</td><td>Caracalla AR denarius, 3.36g, 19mm. Rome. 198-209 AD. ANTONINVS PIVS AVG BRIT, laureate head right / PONTIF TR P IIII, Caracalla standing left in military dress, holding spear and rod. RIC 519V; RSC 454.</td><td>Text</td><td>Image</td></tr>
<tr><td bgcolor="#B7A642">RIC 789</td><td>Septimius Severus. Sestertius. 20.42g; 31mm. Rome. 209 AD. L SEPT SEVERVS PIVS AVG, laureate head right / Rev: P M TR P XVIII COS III PP, SC in exergue, Severus and Caracalla standing left and right, facing each other, sacrificing at altar, Concordia or Pietas, veiled, standing behind them. RIC IV 789. </td><td>Text</td><td>Image</td></tr>
<tr><td bgcolor="#C0C0C0">RIC 8</td><td>P SEPT GETA AVG BRIT, laureate head right / ADVENTVI AVG FELICISSIMO, Geta standing right, holding rod and sceptre. AR denarius, Rome, 209 AD. RIC 8; RSC 2.</td><td>Text</td><td>Image</td></tr>
<tr><td bgcolor="#C0C0C0">RIC 100</td><td>Septimius Severus AR Denarius. Struck 200/1 AD. SEVERVS AVG PART MAX, laureate head right / MONETA AVGG, Moneta standing left, holding scales and corn. RIC 100;</td><td>Text</td><td>Image</td></tr>
</table>
<hr>
<center><small>wildwinds.com &mdash; ancient Roman coin catalogue (demo page)</small></center>
</div>
</font>
</body></html>`;

// Stubs injected before popup.html loads so the popup renders populated
// (its real chrome.tabs calls are answered with canned state).
const POPUP_STUB = `
(() => {
  const state = { obv: 'SEVERVS', rev: '', mint: '', denom: 'Denarius', count: 3, rows: 8, current: 1, labels: ['RIC 154', 'RIC 302A', 'RIC 100'] };
  let cur = 1;
  const respond = (msg) => {
    if (!msg || typeof msg !== 'object') return {};
    if (msg.type === 'getState') return state;
    if (msg.type === 'search') return { count: state.count, labels: state.labels, rows: state.rows, current: 0 };
    if (msg.type === 'next') { cur = (cur + 1) % 3; return { ok: true, current: cur, count: 3 }; }
    if (msg.type === 'prev') { cur = (cur + 2) % 3; return { ok: true, current: cur, count: 3 }; }
    if (msg.type === 'goto') { cur = msg.index; return { ok: true, current: cur, count: 3 }; }
    if (msg.type === 'clear') { cur = 0; return { ok: true }; }
    return {};
  };
  chrome.tabs.query = (q, cb) => cb([{ id: 1 }]);
  chrome.tabs.sendMessage = (tabId, msg, cb) => { if (cb) cb(respond(msg)); };
})();
`;

function cdp(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl, { perMessageDeflate: false, maxPayload: 256 * 1024 * 1024 });
    let id = 0;
    const pending = new Map();
    ws.on('message', (data) => {
      const msg = JSON.parse(String(data));
      if (msg.id && pending.has(msg.id)) {
        const { resolve: res, reject: rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(JSON.stringify(msg.error)));
        else res(msg.result);
      }
    });
    ws.on('error', reject);
    ws.on('open', () => {
      resolve({
        send: (method, params) =>
          new Promise((res, rej) => {
            const reqId = ++id;
            pending.set(reqId, { resolve: res, reject: rej });
            ws.send(JSON.stringify({ id: reqId, method, params: params || {} }));
          }),
        close: () => ws.close(),
      });
    });
    setTimeout(() => reject(new Error('cdp connect timed out')), 15000);
  });
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(PAGE);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wwf-shot-'));
  const chromeLog = fs.createWriteStream(path.join(profile, 'chrome.log'));
  const proc = spawn(
    CHROME,
    [
      '--enable-unsafe-extension-debugging',
      '--remote-debugging-port=0',
      '--host-resolver-rules=MAP wildwinds.com 127.0.0.1',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--window-size=1400,940',
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );
  proc.stdout.pipe(chromeLog);
  proc.stderr.pipe(chromeLog);
  let wsUrl = null;
  const scan = (d) => {
    const m = /DevTools listening on (ws:\/\/\S+)/.exec(String(d));
    if (m && !wsUrl) wsUrl = m[1];
  };
  proc.stderr.on('data', scan);
  proc.stdout.on('data', scan);
  const deadline = Date.now() + 15000;
  while (!wsUrl && Date.now() < deadline) await new Promise((r) => setTimeout(r, 200));
  if (!wsUrl) {
    const log = fs.readFileSync(path.join(profile, 'chrome.log'), 'utf8');
    throw new Error('Chrome devtools endpoint not found. Chrome log:\n' + log.slice(-2000));
  }

  const raw = await cdp(wsUrl);
  const loaded = await raw.send('Extensions.loadUnpacked', { path: EXT });
  const extId = loaded.id;
  console.log('extension loaded:', extId);
  raw.close();

  const browser = await puppeteer.connect({ browserWSEndpoint: wsUrl, defaultViewport: null });

  try {
    // --- page shot ---
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 860, deviceScaleFactor: 2 });
    const session = await page.createCDPSession();
    await session.send('Runtime.enable');
    let isolated = null;
    session.on('Runtime.executionContextCreated', (e) => {
      if (
        e.context.auxData &&
        e.context.auxData.type === 'isolated' &&
        e.context.name !== '__puppeteer_utility_world__'
      ) {
        isolated = e.context;
      }
    });
    await page.goto(`http://wildwinds.com:${port}/coins/ric/septimius_severus/i.html`, { waitUntil: 'load' });
    await new Promise((r) => setTimeout(r, 1500));
    if (!isolated) throw new Error('content-script isolated world not found');

    const r = await session.send('Runtime.evaluate', {
      expression: `__WWF.search('SEVERVS', '', '', 'Denarius')`,
      contextId: isolated.id,
      returnByValue: true,
    });
    console.log('search:', JSON.stringify(r.result.value));
    await new Promise((r2) => setTimeout(r2, 1200)); // let smooth scroll settle
    // wait for the nomisma id to resolve so the README shot shows the full UI
    for (let i = 0; i < 20; i++) {
      const done = await page.evaluate(() => !!document.querySelector('#wwf-overlay .wwf-nom-id'));
      if (done) break;
      await new Promise((r2) => setTimeout(r2, 500));
    }
    await page.screenshot({ path: path.join(OUT, 'page.png') });
    console.log('wrote screenshots/page.png');

    // --- popup shot ---
    const pop = await browser.newPage();
    await pop.setViewport({ width: 340, height: 560, deviceScaleFactor: 2 });
    const popSession = await pop.createCDPSession();
    await popSession.send('Page.enable');
    await popSession.send('Page.addScriptToEvaluateOnNewDocument', { source: POPUP_STUB });
    await pop.goto(`chrome-extension://${extId}/popup.html`, { waitUntil: 'load' });
    await new Promise((r) => setTimeout(r, 700));
    const h = await pop.evaluate(() => document.body.scrollHeight);
    await pop.screenshot({
      path: path.join(OUT, 'popup.png'),
      clip: { x: 0, y: 0, width: 340, height: Math.min(h, 560) },
    });
    console.log('wrote screenshots/popup.png');
  } finally {
    await browser.disconnect().catch(() => {});
    proc.kill('SIGTERM');
    server.close();
  }
})().catch((e) => {
  console.error('SCREENSHOT ERROR:', e.message);
  process.exit(2);
});
