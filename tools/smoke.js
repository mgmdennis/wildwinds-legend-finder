// End-to-end smoke test: launches real Chrome, loads the unpacked extension
// via CDP Extensions.loadUnpacked (branded Chrome ignores --load-extension),
// maps wildwinds.com → 127.0.0.1, serves a WildWinds-style fake page, and
// drives the content script through its isolated world.
// Run: NODE_PATH="$HOME/node_modules" node tools/smoke.js
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const WebSocket = require('ws');
const puppeteer = require('puppeteer');

const EXT = path.resolve(__dirname, '..');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const PAGE = `<!doctype html><html><body>
<table><tr><td><a href="i.html">Home</a></td><td>Navigation stuff, no legends here at all</td></tr></table>
<table>
<tr><td bgcolor="#C0C0C0">RIC 134</td><td>Septimius Severus AR denarius, 2.80 gr, 17.58 mm. Rome. 198-200 AD. L SEPT SEV AVG IMP XI PART MAX, laureate head right / MARTI VICTORI, Mars, helmeted, naked to waist, chlamys draped over left arm, standing half right, holding spear, right hand on shield resting on helmet. RIC 134; RSC 320; Sear 6312 var (obv. legend).</td><td><A HREF="RIC_0134.txt">Text</A></td><td><A HREF="RIC_0134.jpg">Image</A></td></tr>
<tr><td bgcolor="#C0C0C0">RIC 154 var</td><td>Septimius Severus, AR denarius, struck AD 201-210. 3.33 g. SEVERVS PIVS AVG, laureate head right. / AEQVITAS AVGG, Severus seated left on curule chair with Aequitas standing left before him, looking right, holding scales and cornucopiae. RIC 154 var (obv. legend); RSC 17 var. (ditto).</td><td><A HREF="RIC_0154_var.txt">Text</A></td><td><A HREF="RIC_0154_var.jpg">Image</A></td></tr>
<tr><td bgcolor="#C0C0C0">RIC 105</td><td>Septimius Severus AR Denarius. 197 AD. L SEPT SEV PERT AVG IMP VIIII, laureate head right / Rev: P M TR P V COS II P P, Genius, naked, standing half-left, holding patera, sacrificing over altar, and corn ears. Cohen 437. </td><td><A HREF="RIC_0105.txt">Text</A></td><td><A HREF="RIC_0105.jpg">Image</A></td></tr>
<tr><td bgcolor="#C0C0C0">RIC 302A<br>ADD</td><td>Septimius Severus. AD 193-211. AR Denarius (18mm, 3.41 g, 12h). Rome mint. Struck AD 210. SEVERVS PIVS AVG, Laureate head right / VICTORIAE BRIT, Victory walking right, holding palm and wreath. RIC IV 302v; RSC 727v. (Obverse legend with this reverse type unlisted in RIC). </td><td><A HREF="RIC_0302v.txt">Text</A></td><td><A HREF="RIC_0302v.jpg">Image</A></td></tr>
<tr><td>RIC 259b</td><td>Antoninianus, Siscia. Obv: IMP C LAELIANVS P F AVG, radiate bust right. Rev: FELICITAS AVG, Felicitas standing left, holding cornucopia. Q in exergue.</td></tr>
<tr><td bgcolor="#C0C0C0">RIC 100</td><td>Septimius Severus AR Denarius. Struck 200/1 AD. SEVERVS AVG PART MAX, laureate head right / MONETA AVGG, Moneta standing left, holding scales and corn. RIC 100; eagle on the aquila.</td></tr>
<tr><td bgcolor="#C0C0C0">RIC 154b</td><td>Septimius Severus, AR denarius, struck AD 201-210. 3.31 g. SEVERVS AVG PART MAX, laureate head right. / AEQVITAS AVGG, Severus seated left on curule chair. RIC 154b;</td></tr>
<tr><td bgcolor="#C0C0C0">RIC 555</td><td>Caracalla, AR quinarius, 1.9g, M AVR ANTONINVS AVG, laureate head right / VICTORIA AVG, Victory standing left, holding wreath and palm. RIC 555;</td></tr>
<tr><td bgcolor="#B7A642">Heraclea<br>RIC VII 122, A</td><td>Constantine II AE follis. Heraclea. AD 324-340. CONSTANTINVS IVN NOB C, laureate, cuirassed bust right / GLOR-IA EXERC-ITVS, two soldiers standing facing each other each holding a spear and shield, two standards between them with O on banners. Mintmark dot SMHA dot. RIC VII Heraclea 122; Sear 17336.</td><td><A HREF="_heraclea_RIC_vII_122_A.txt">Text</A></td><td><A HREF="_heraclea_RIC_vII_122_A.jpg">Image</A></td></tr>
</table>
</body></html>`;

let failures = 0;
function check(name, cond, extra) {
  if (cond) console.log('PASS', name);
  else {
    failures++;
    console.log('FAIL', name, extra === undefined ? '' : '→ ' + JSON.stringify(extra));
  }
}

function loadUnpackedViaCdp(wsUrl, extPath) {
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
      const reqId = ++id;
      pending.set(reqId, { resolve, reject });
      ws.send(JSON.stringify({ id: reqId, method: 'Extensions.loadUnpacked', params: { path: extPath } }));
    });
    setTimeout(() => reject(new Error('loadUnpacked timed out')), 15000);
  });
}

(async () => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(PAGE);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wwf-smoke-'));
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
      '--window-size=1200,900',
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );
  proc.stdout.pipe(chromeLog);
  proc.stderr.pipe(chromeLog);
  let wsUrl = null;
  const scanForEndpoint = (data) => {
    const m = /DevTools listening on (ws:\/\/\S+)/.exec(String(data));
    if (m && !wsUrl) wsUrl = m[1];
  };
  proc.stderr.on('data', scanForEndpoint);
  proc.stdout.on('data', scanForEndpoint);
  const deadline = Date.now() + 15000;
  while (!wsUrl && Date.now() < deadline) await new Promise((r) => setTimeout(r, 200));
  if (!wsUrl) {
    const log = fs.readFileSync(path.join(profile, 'chrome.log'), 'utf8');
    throw new Error('Chrome devtools endpoint not found. Chrome log:\n' + log.slice(-2000));
  }

  await loadUnpackedViaCdp(wsUrl, EXT);
  console.log('PASS extension loaded via Extensions.loadUnpacked');

  const browser = await puppeteer.connect({ browserWSEndpoint: wsUrl, defaultViewport: null });

  try {
    const page = await browser.newPage();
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
    await page.goto(`http://wildwinds.com:${port}/coins/ric/test/i.html`, { waitUntil: 'load' });
    await new Promise((r) => setTimeout(r, 1500));
    if (!isolated) throw new Error('content-script isolated world not found');

    const evalIso = async (expr) => {
      const r = await session.send('Runtime.evaluate', { expression: expr, contextId: isolated.id, returnByValue: true });
      if (r.exceptionDetails) {
        throw new Error('eval failed: ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text));
      }
      return r.result.value;
    };

    check('content script injected', await page.evaluate(() => document.documentElement.dataset.wwfLegendFinder === '1'));

    const r1 = await evalIso(`__WWF.search({obv:'SEVERVS',rev:'',mint:''})`);
    check('obv SEVERVS → 4', r1.count === 4, r1);
    check('labels extracted', JSON.stringify(r1.labels) === JSON.stringify(['RIC 154', 'RIC 302A', 'RIC 100', 'RIC 154b']), r1.labels);
    check('rows scanned', r1.rows === 9, r1);
    check('rows highlighted in DOM', (await page.evaluate(() => document.querySelectorAll('.wwf-hit').length)) === 4);

    // --- nomisma id lookup for the selected row (live nomisma.org query) ---
    check('search response carries pending nomisma', r1.nomisma && r1.nomisma.status === 'pending', r1.nomisma);
    let nom = null;
    for (let i = 0; i < 40; i++) {
      const st = await evalIso(`__WWF.getState()`);
      nom = st.nomisma;
      if (nom && nom.status === 'done') break;
      await new Promise((r) => setTimeout(r, 1000));
    }
    check('nomisma lookup completes', nom && nom.status === 'done', nom);
    check('nomisma id → ric.4.ss.154 (by reverse legend)', !!(nom && nom.pick && /ric\.4\.ss\.154$/.test(nom.pick.id) && nom.pick.by === 'rev'), nom && nom.pick);
    check('overlay shows the id pill', (await page.evaluate(() => {
      const el = document.querySelector('#wwf-overlay .wwf-nom-id');
      return el && el.textContent;
    })) === 'ric.4.ss.154');

    // --- find-bar navigation ---
    check('search lands on current 0', r1.current === 0, r1);
    check('current row 0 marked', await page.evaluate(() => {
      const hits = document.querySelectorAll('.wwf-hit');
      return hits[0].classList.contains('wwf-current') && !hits[1].classList.contains('wwf-current');
    }));
    check('overlay pos "1 of 4"', (await page.evaluate(() => {
      const el = document.querySelector('#wwf-overlay .wwf-pos');
      return el && el.textContent;
    })) === '1 of 4');

    const n1 = await evalIso(`__WWF.next()`);
    check('next → 1 of 4', n1.current === 1 && n1.count === 4, n1);
    check('current row 1 marked', await page.evaluate(() => {
      const hits = document.querySelectorAll('.wwf-hit');
      return hits[1].classList.contains('wwf-current') && !hits[0].classList.contains('wwf-current') && !hits[2].classList.contains('wwf-current');
    }));
    check('overlay pos "2 of 4"', (await page.evaluate(() => document.querySelector('#wwf-overlay .wwf-pos').textContent)) === '2 of 4');

    const n2 = await evalIso(`__WWF.next()`);
    check('next → 2 of 4', n2.current === 2, n2);
    const n3 = await evalIso(`__WWF.next()`);
    check('next → 3 of 4', n3.current === 3, n3);
    const n4 = await evalIso(`__WWF.next()`);
    check('next wraps → 0', n4.current === 0, n4);
    const p1 = await evalIso(`__WWF.prev()`);
    check('prev wraps → 3', p1.current === 3, p1);
    const g1 = await evalIso(`__WWF.goto(1)`);
    check('goto(1) → 1', g1.current === 1, g1);

    await page.evaluate(() => document.querySelectorAll('#wwf-overlay .wwf-nav-btn')[1].click());
    check('overlay ▼ button advances to 2', (await evalIso(`__WWF.getState()`)).current === 2);
    await page.evaluate(() => document.querySelectorAll('#wwf-overlay .wwf-nav-btn')[0].click());
    check('overlay ▲ button goes back to 1', (await evalIso(`__WWF.getState()`)).current === 1);

    await new Promise((r) => setTimeout(r, 2300));
    check('current marker persists (no flash timer)', await page.evaluate(() => {
      return document.querySelectorAll('.wwf-hit')[1].classList.contains('wwf-current');
    }));
    check('current chip highlighted', await page.evaluate(() => {
      const chips = document.querySelectorAll('#wwf-overlay .wwf-chip');
      return chips[1].classList.contains('wwf-chip-current') && !chips[0].classList.contains('wwf-chip-current');
    }));

    // --- RIC 154b: letter suffix absent in OCRE → base-number fallback ---
    await evalIso(`__WWF.goto(3)`);
    let nomB = null;
    for (let i = 0; i < 50; i++) {
      const st = await evalIso(`__WWF.getState()`);
      nomB = st.nomisma;
      if (nomB && nomB.status === 'done') break;
      await new Promise((r) => setTimeout(r, 1000));
    }
    check('154b falls back to base 154 (by legends)', !!(nomB && nomB.pick && /ric\.4\.ss\.154$/.test(nomB.pick.id) && nomB.pick.by === 'legends' && nomB.pick.baseOf === '154B'), nomB && nomB.pick);
    check('overlay shows base-type annotation', (await page.evaluate(() => {
      const el = document.querySelector('#wwf-overlay .wwf-nom-by');
      return el && el.textContent;
    })) === 'base type for RIC 154B');

    // --- filter mode: hide non-matching rows, outline the current match ---
    const sf = await evalIso(`__WWF.setFilter(true)`);
    check('setFilter(true) acknowledged', !!(sf && sf.filter === true), sf);
    check('body gets filter class', await page.evaluate(() => document.body.classList.contains('wwf-filter-on')));
    check('matched rows marked but not painted', await page.evaluate(() =>
      document.querySelectorAll('.wwf-matched').length === 4 &&
      document.querySelectorAll('.wwf-hit').length === 0 &&
      document.querySelectorAll('.wwf-current').length === 0
    ));
    check('non-matching coin rows hidden', await page.evaluate(() => {
      const rows = [...document.querySelectorAll('tr.wwf-row:not(.wwf-matched)')];
      return rows.length === 5 && rows.every((r) => getComputedStyle(r).display === 'none');
    }));
    check('nav junk rows still visible', await page.evaluate(() => {
      const junk = [...document.querySelectorAll('tr:not(.wwf-row)')];
      return junk.length > 0 && junk.every((r) => getComputedStyle(r).display !== 'none');
    }));
    check('current match outlined only (wwf-focus)', await page.evaluate(() => {
      const hits = document.querySelectorAll('.wwf-matched');
      return hits[3].classList.contains('wwf-focus') && document.querySelectorAll('.wwf-focus').length === 1;
    }));
    check('focus row has glow + elevation shadows', await page.evaluate(() => {
      const el = document.querySelector('.wwf-focus');
      const cs = getComputedStyle(el);
      return (
        cs.outlineColor === 'rgb(245, 158, 11)' &&
        cs.outlineWidth === '2px' &&
        cs.filter.includes('brightness') &&
        (cs.filter.match(/drop-shadow/g) || []).length === 3
      );
    }));
    check('focus row solidified so the shadow wraps the box, not the text', await page.evaluate(() => {
      const el = document.querySelector('.wwf-focus');
      return (
        el.tagName === 'TR' &&
        getComputedStyle(el).backgroundColor === 'rgb(255, 255, 255)' &&
        el.dataset.wwfSolid === '1'
      );
    }));
    const sfOff = await evalIso(`__WWF.setFilter(false)`);
    check('setFilter(false) restores highlights', await page.evaluate(() =>
      !document.body.classList.contains('wwf-filter-on') &&
      document.querySelectorAll('.wwf-hit').length === 4 &&
      document.querySelectorAll('.wwf-matched').length === 0 &&
      [...document.querySelectorAll('tr.wwf-row:not(.wwf-hit)')].every((r) => getComputedStyle(r).display !== 'none')
    ));
    check('focus fill removed on unfocus', await page.evaluate(() =>
      document.querySelectorAll('[data-wwf-solid]').length === 0
    ));

    check('AND with mint Rome → 1', (await evalIso(`__WWF.search({obv:'SEVERVS',rev:'',mint:'Rome'})`)).count === 1);
    check('obv MARTI → 0 (side isolation)', (await evalIso(`__WWF.search({obv:'MARTI',rev:'',mint:''})`)).count === 0);
    check('rev MARTI → 1', (await evalIso(`__WWF.search({obv:'',rev:'MARTI',mint:''})`)).count === 1);
    check('glue: obv "SEPT SEV AVG" → 1', (await evalIso(`__WWF.search({obv:'SEPT SEV AVG',rev:'',mint:''})`)).count === 1);
    check('glue: rev PMTRP → 1', (await evalIso(`__WWF.search({obv:'',rev:'PMTRP',mint:''})`)).count === 1);
    check('*SEV*AVG* → 6', (await evalIso(`__WWF.search({obv:'*SEV*AVG*',rev:'',mint:''})`)).count === 6);
    check('^SEVERVS → 4', (await evalIso(`__WWF.search({obv:'^SEVERVS',rev:'',mint:''})`)).count === 4);
    check('^M AVR ANTONINVS on comma-prose row → 1', (await evalIso(`__WWF.search({obv:'^M AVR ANTONINVS',rev:'',mint:''})`)).count === 1);
    check('MAX$ → 3', (await evalIso(`__WWF.search({obv:'MAX$',rev:'',mint:''})`)).count === 3);
    check('marker-style row still matches: LAELIANVS → 1', (await evalIso(`__WWF.search({obv:'LAELIANVS',rev:'',mint:''})`)).count === 1);
    check('200/1 row: obv MONETA → 0', (await evalIso(`__WWF.search({obv:'MONETA',rev:'',mint:''})`)).count === 0);
    check('200/1 row: rev MONETA → 1', (await evalIso(`__WWF.search({obv:'',rev:'MONETA',mint:''})`)).count === 1);
    check('mint ^Q$ → 1 (standalone exergue mark)', (await evalIso(`__WWF.search({obv:'',rev:'',mint:'^Q$'})`)).count === 1);
    check('mint plain Q → 5 (AEQVITAS, aquila, quinarius, exergue Q)', (await evalIso(`__WWF.search({obv:'',rev:'',mint:'Q'})`)).count === 5);
    check('obv description: laureate → 8 (radiate row out)', (await evalIso(`__WWF.search({obvDesc:'laureate'})`)).count === 8);
    check('obv description excludes legend text (PART MAX → 0)', (await evalIso(`__WWF.search({obvDesc:'PART MAX'})`)).count === 0);
    check('rev description: Genius → 1', (await evalIso(`__WWF.search({revDesc:'Genius'})`)).count === 1);
    check('RIC VII 122 row matches its legend', (await evalIso(`__WWF.search({obv:'CONSTANTINVS IVN NOB C'})`)).count === 1);
    let nomH = null;
    for (let i = 0; i < 50; i++) {
      const st = await evalIso(`__WWF.getState()`);
      nomH = st.nomisma;
      if (nomH && nomH.status === 'done') break;
      await new Promise((r) => setTimeout(r, 1000));
    }
    check('RIC VII 122, A → ric.7.her.122 (volume-narrowed, by legends)',
      !!(nomH && nomH.pick && /ric\.7\.her\.122$/.test(nomH.pick.id) && nomH.pick.by === 'legends'), nomH && nomH.pick);

    const d1 = await evalIso(`__WWF.search({obv:'',rev:'',mint:'',denom:'Denarius'})`);
    check('denom Denarius → 6 (antoninianus row out)', d1.count === 6, d1);
    check('denom Antoninianus → 1', (await evalIso(`__WWF.search({obv:'',rev:'',mint:'',denom:'Antoninianus'})`)).count === 1);
    check('denom Sestertius → 0', (await evalIso(`__WWF.search({obv:'',rev:'',mint:'',denom:'Sestertius'})`)).count === 0);
    check('denom AE26 → 0 (no AE rows on page)', (await evalIso(`__WWF.search({obv:'',rev:'',mint:'',denom:'AE26'})`)).count === 0);
    check('obv SEVERVS AND Denarius → 4', (await evalIso(`__WWF.search({obv:'SEVERVS',rev:'',mint:'',denom:'Denarius'})`)).count === 4);
    const stD = await evalIso(`__WWF.getState()`);
    check('getState carries denom', stD.denom === 'Denarius', stD);

    const r0 = await evalIso(`__WWF.search({obv:'GETA',rev:'',mint:''})`);
    check('zero-match diagnostic rows=9', r0.count === 0 && r0.rows === 9, r0);
    const st = await evalIso(`__WWF.getState()`);
    check('getState rows', st.rows === 9 && st.count === 0, st);
    check('overlay in DOM', await page.evaluate(() => !!document.getElementById('wwf-overlay')));

    await evalIso(`__WWF.search({obv:'SEVERVS',rev:'',mint:''})`);
    check('overlay chip count', (await page.evaluate(() => document.querySelectorAll('#wwf-overlay .wwf-chip').length)) === 4);

    await evalIso(`__WWF.clear()`);
    check('clear removes overlay', await page.evaluate(() => !document.getElementById('wwf-overlay')));
    check('clear removes highlights', (await page.evaluate(() => document.querySelectorAll('.wwf-hit').length)) === 0);
    check('clear removes current marker', (await page.evaluate(() => document.querySelectorAll('.wwf-current').length)) === 0);
    check('clear hides image card', await page.evaluate(() => {
      const c = document.getElementById('wwf-image-card');
      return !c || c.style.display === 'none';
    }));

    // --- image preview: appears ~1s after the selection settles ---
    await evalIso(`__WWF.search({obv:'SEVERVS',rev:'',mint:'',denom:'Denarius'})`);
    check('image card hidden immediately after selection', await page.evaluate(() => {
      const c = document.getElementById('wwf-image-card');
      return !c || c.style.display === 'none';
    }));
    await new Promise((r) => setTimeout(r, 1700));
    check('image card shows ~1s after selection', await page.evaluate(() => {
      const c = document.getElementById('wwf-image-card');
      return !!(c && c.style.display !== 'none' && c.querySelector('img') &&
        c.querySelector('img').src.includes('RIC_0154_var.jpg'));
    }));
    // expand toggle: 2× width and 2× image height, then collapse back
    await page.evaluate(() => document.querySelector('#wwf-image-card .wwf-img-expand').click());
    check('expand makes the card large', await page.evaluate(() => {
      const c = document.getElementById('wwf-image-card');
      const cs = getComputedStyle(c);
      return (
        c.classList.contains('wwf-img-expanded') &&
        cs.width === '720px' &&
        parseFloat(getComputedStyle(c.querySelector('img')).maxHeight) > 500
      );
    }));
    await page.evaluate(() => document.querySelector('#wwf-image-card .wwf-img-expand').click());
    check('collapse restores normal size', await page.evaluate(() => {
      const c = document.getElementById('wwf-image-card');
      const cs = getComputedStyle(c);
      return (
        !c.classList.contains('wwf-img-expanded') &&
        cs.width !== '720px' &&
        getComputedStyle(c.querySelector('img')).maxHeight === '280px'
      );
    }));
    await evalIso(`__WWF.clear()`);
    check('clear after image shows hides card', await page.evaluate(() => {
      const c = document.getElementById('wwf-image-card');
      return !c || c.style.display === 'none';
    }));

    console.log(failures ? `SMOKE: ${failures} failure(s)` : 'SMOKE: all pass');
  } finally {
    await browser.disconnect().catch(() => {});
    proc.kill('SIGTERM');
    server.close();
  }
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error('SMOKE ERROR:', e.message);
  process.exit(2);
});
