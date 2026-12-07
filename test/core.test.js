const assert = require('assert');
const {
  wwfLegendRegex,
  wwfMintRegex,
  wwfDenomRegex,
  wwfNorm,
  wwfLegendRunObv,
  wwfLegendRunRev,
  wwfLegendRuns,
  wwfRomanToInt,
  wwfRicVolume,
  wwfRicNumber,
  wwfSplitRow,
  wwfHasMarkers,
  wwfSplitSides,
  wwfMatchRow,
  wwfPickNomismaId,
  wwfRicLabel,
} = require('../core.js');

let pass = 0;
let fail = 0;
function check(name, fn) {
  try {
    fn();
    pass++;
    console.log('PASS', name);
  } catch (e) {
    fail++;
    console.log('FAIL', name, '→', e.message);
  }
}

// Real WildWinds rows (verbatim from /coins/ric/septimius_severus/i.html)
const REAL_134 =
  'Septimius Severus AR denarius, 2.80 gr, 17.58 mm. Rome. 198-200 AD. L SEPT SEV AVG IMP XI PART MAX, ' +
  'laureate head right / MARTI VICTORI, Mars, helmeted, naked to waist, chlamys draped over left arm, ' +
  'standing half right, holding spear, right hand on shield resting on helmet. RIC 134; RSC 320; Sear 6312 var (obv. legend).';
const REAL_154 =
  'Septimius Severus, AR denarius, struck AD 201-210. 3.33 g. SEVERVS PIVS AVG, laureate head right. / ' +
  'AEQVITAS AVGG, Severus seated left on curule chair with Aequitas standing left before him, looking right, ' +
  'holding scales and cornucopiae. RIC 154 var (obv. legend); RSC 17 var. (ditto).';
const REAL_105 =
  'Septimius Severus AR Denarius. 197 AD. L SEPT SEV PERT AVG IMP VIIII, laureate head right / Rev: ' +
  'P M TR P V COS II P P, Genius, naked, standing half-left, holding patera, sacrificing over altar, and corn ears. Cohen 437.';
const REAL_200_1 =
  'Septimius Severus AR Denarius. Struck 200/1 AD. SEVERVS AVG PART MAX, laureate head right / ' +
  'MONETA AVGG, Moneta standing left, holding scales and corn. RIC 100;';

// Old-style rows with explicit colon markers (rare but still supported)
const ROW_A =
  'RIC 259b. Antoninianus, Siscia. Obv: IMP C LAELIANVS P F AVG, radiate bust right. ' +
  'Rev: FELICITAS AVG, Felicitas standing left, holding cornucopia. Q in exergue.';

const obv = (pat) => ({ obvRe: wwfLegendRegex(pat) });
const rev = (pat) => ({ revRe: wwfLegendRegex(pat) });
const mint = (pat) => ({ mintRe: wwfMintRegex(pat) });
const denom = (pat) => ({ denomRe: wwfDenomRegex(pat) });
const match = (desc, pats, row) => wwfMatchRow(desc, row || desc, pats);

check('legend regex matches plain contains', () => {
  assert.ok(wwfLegendRegex('AVG').test('Imp c Laelianus P F AVG, bust right'));
});

check('*AVG* same as AVG (wildcard contains)', () => {
  assert.ok(wwfLegendRegex('*AVG*').test('blah blah AVGblahblah'));
});

check('? matches one alnum char', () => {
  assert.ok(wwfLegendRegex('L?ELIANVS').test('LAELIANVS'));
  assert.ok(!wwfLegendRegex('L?ELIANVS').test('LELIANVS'));
});

check('spaces in pattern are ignored (glue)', () => {
  assert.ok(wwfLegendRegex('IMP C AVG').test('IMPCAVG'));
  assert.ok(wwfLegendRegex('IMPCAVG').test('IMP·C·AVG'));
  assert.ok(wwfLegendRegex('SEVERVS PIVS AVG').test('3.33 g. SEVERVSPIVSAVG, laureate'));
});

check('glue never skips letters (separators only)', () => {
  assert.ok(!wwfLegendRegex('SEVAVG').test('SEV fake words AVG'));
  assert.ok(!wwfLegendRegex('IMP').test('IM5P'));
});

check('case-insensitive against mixed-case text', () => {
  assert.ok(wwfLegendRegex('sept sev').test('198-200 AD. L SEPT SEV AVG'));
});

check('slash convention: obv side before " / "', () => {
  assert.ok(match(REAL_134, obv('PART MAX')).hit);
  assert.ok(!match(REAL_134, obv('MARTI')).hit);
});

check('slash convention: rev side after " / "', () => {
  assert.ok(match(REAL_134, rev('MARTI')).hit);
  assert.ok(!match(REAL_134, rev('PART MAX')).hit);
});

check('"Struck 200/1 AD" does not break the split (spaced slash wins)', () => {
  assert.ok(match(REAL_200_1, obv('SEVERVS AVG')).hit);
  assert.ok(match(REAL_200_1, rev('MONETA')).hit);
  assert.ok(!match(REAL_200_1, rev('SEVERVS')).hit);
});

check('explicit "Rev:" marker stripped from rev side', () => {
  assert.ok(match(REAL_105, rev('P M TR P')).hit);
  assert.ok(match(REAL_105, rev('^P M TR P')).hit);
  assert.ok(!match(REAL_105, rev('REV:')).hit);
});

check('colon-marker rows keep working (no slash → marker path)', () => {
  const r = match(ROW_A, { obvRe: wwfLegendRegex('LAELIANVS'), revRe: wwfLegendRegex('FELICITAS') });
  assert.ok(r.hit && r.obv && r.rev);
  assert.ok(!match(ROW_A, obv('FELICITAS')).hit);
});

check('^ anchors to the legend run start', () => {
  assert.ok(match(REAL_154, obv('^SEVERVS')).hit);
  assert.ok(match(REAL_154, obv('^SEVERVS PIVS')).hit);
  assert.ok(match(REAL_134, obv('^L SEPT SEV AVG')).hit);
  assert.ok(!match(REAL_134, obv('^PART MAX')).hit); // legend doesn't START with this
  assert.ok(!match(REAL_154, obv('^SEVERVS PERT')).hit); // PERT is not in this obv legend
  assert.ok(match(REAL_105, rev('^P M TR P')).hit);
  assert.ok(match(ROW_A, obv('^IMP C LAELIANVS')).hit);
});

check('^ works on comma-prose rows (no sentence boundary at all)', () => {
  const commaRow =
    'Septimius Severus, AR denarius, 3.22g, IMP CAE L SEP SEV AVG COS II, laureate head right / ' +
    'VICTORIA AVG, Victory standing left. RIC 27;';
  const runs = wwfLegendRuns(commaRow);
  assert.strictEqual(runs.obv, 'IMP CAE L SEP SEV AVG COS II');
  assert.strictEqual(runs.rev, 'VICTORIA AVG');
  assert.ok(match(commaRow, obv('^IMP CAE')).hit);
  assert.ok(match(commaRow, rev('^VICTORIA')).hit);
  assert.ok(!match(commaRow, obv('^SEPTIMIVS')).hit); // old behavior false-positived on the emperor name
  assert.ok(!match(commaRow, obv('^LAUREATE')).hit);
});

check('rev run: prose-first reverse falls back to end-scan', () => {
  const runs = wwfLegendRuns('x / SC in exergue, P M TR P V COS II P P, Severus seated left.');
  assert.strictEqual(runs.rev, 'P M TR P V COS II P P');
});

check('$ anchors to a legend end (punctuation or side end)', () => {
  assert.ok(match(REAL_154, obv('AVG$')).hit); // "SEVERVS PIVS AVG, laureate..."
  assert.ok(match(REAL_134, obv('MAX$')).hit); // "...PART MAX, laureate..."
  assert.ok(!match(REAL_134, obv('AVG$')).hit); // "SEV AVG IMP" — AVG is mid-legend
});

check('AND semantics: legend + mint over whole row', () => {
  assert.ok(match(REAL_134, { ...obv('SEPT SEV'), ...mint('Rome') }).hit);
  const miss = match(REAL_134, { ...obv('SEPT SEV'), ...mint('Siscia') });
  assert.ok(!miss.hit);
});

check('mint regex is case-insensitive + wildcard', () => {
  assert.ok(wwfMintRegex('siscia').test(ROW_A));
  assert.ok(wwfMintRegex('SISC*').test(ROW_A));
});

check('mint ^/$ anchor to tokens (exergue marks)', () => {
  assert.ok(wwfMintRegex('^Q$').test('(in ex. Q)'));
  assert.ok(wwfMintRegex('^Q$').test('Q in exergue.'));
  assert.ok(!wwfMintRegex('^Q$').test('AQ, SISC'));
  assert.ok(!wwfMintRegex('^Q$').test('aquila'));
  assert.ok(wwfMintRegex('^SISC').test('SISC in exergue'));
  assert.ok(wwfMintRegex('^SISC').test('Siscia')); // token STARTS with SISC
  assert.ok(!wwfMintRegex('SISC$').test('Siscia')); // token doesn't END with SISC
  assert.ok(wwfMintRegex('SISC$').test('in exergue: SISC'));
});

check('denom: word match on the description', () => {
  assert.ok(match(REAL_134, denom('Denarius')).hit);
  assert.ok(match(REAL_134, denom('denarius')).hit);
  assert.ok(!match(REAL_134, denom('Sestertius')).hit);
  assert.ok(!match(ROW_A, denom('Denarius')).hit); // antoninianus
});

check('denom: word boundaries keep "As" off Mars/sestertius', () => {
  assert.ok(wwfDenomRegex('As').test('orichalcum as, 8.12g'));
  assert.ok(!wwfDenomRegex('As').test('Mars, helmeted'));
  assert.ok(!wwfDenomRegex('As').test('sestertius'));
  assert.ok(!wwfDenomRegex('Denarius').test('quinarius'));
});

check('denom: AE sizes, spaces optional', () => {
  assert.ok(wwfDenomRegex('AE').test('AE23 of Antioch, Pisidia'));
  assert.ok(wwfDenomRegex('AE').test('AE 26 of Acrasus'));
  assert.ok(wwfDenomRegex('AE 26').test('AE26 of Acrasus'));
  assert.ok(!wwfDenomRegex('AE26').test('AE30 of Aegae'));
});

check('denom ANDs with legends', () => {
  assert.ok(match(REAL_154, { ...obv('SEVERVS'), ...denom('Denarius') }).hit);
  const miss = match(REAL_105, { ...obv('SEPT SEV'), ...denom('Sestertius') });
  assert.ok(!miss.hit);
});

check('empty denom pattern yields no regex', () => {
  assert.strictEqual(wwfDenomRegex(''), null);
  assert.strictEqual(wwfDenomRegex('   '), null);
});

check('marker-less, slash-less rows fall back to whole text', () => {
  const raw = 'Antoninianus. IMP C LAELIANVS P F AVG. FELICITAS AVG.';
  assert.ok(match(raw, obv('LAELIANVS')).hit);
  assert.ok(match(raw, rev('FELICITAS')).hit);
});

check('empty/blank patterns yield no regex', () => {
  assert.strictEqual(wwfLegendRegex(''), null);
  assert.strictEqual(wwfLegendRegex('   '), null);
  assert.strictEqual(wwfMintRegex(''), null);
});

check('wwfHasMarkers needs a colon', () => {
  assert.ok(wwfHasMarkers(ROW_A));
  assert.ok(wwfHasMarkers('Obverse: something'));
  assert.ok(!wwfHasMarkers('mule with obv. legend')); // the parenthetical trap
  assert.ok(!wwfHasMarkers(REAL_134));
  assert.ok(!wwfHasMarkers('REVISION: of a list'));
});

check('wwfSplitSides: markers-only path trims segments', () => {
  const s = wwfSplitSides(ROW_A);
  assert.ok(s.obv.startsWith('IMP C LAELIANVS'));
  assert.ok(s.rev.startsWith('FELICITAS'));
});

check('ricLabel: plain RIC from heading', () => {
  assert.strictEqual(wwfRicLabel(REAL_134, 'RIC 134'), 'RIC 134');
});

check('ricLabel: volume form', () => {
  assert.strictEqual(wwfRicLabel('x', 'RIC II 47. Rome'), 'RIC II 47');
});

check('ricLabel: Sear fallback', () => {
  assert.strictEqual(wwfRicLabel('Sear 7896 description', ''), 'Sear 7896');
});

check('ricLabel: snippet fallback', () => {
  const long = 'a'.repeat(60);
  const l = wwfRicLabel(long, '');
  assert.ok(l.length === 35 && l.endsWith('…'));
});

check('empty patterns → no hit', () => {
  assert.ok(!match(REAL_134, { obvRe: null, revRe: null, mintRe: null }).hit);
});

// --- description fields (side minus legend run) ---

check('obv description: bust text matches, legend text does not', () => {
  const r = match(REAL_134, { obvDescRe: wwfLegendRegex('laureate head') });
  assert.ok(r.obvDesc && r.hit);
  const r2 = match(REAL_134, { obvDescRe: wwfLegendRegex('PART MAX') });
  assert.ok(!r2.obvDesc);
  assert.ok(!r2.hit);
});

check('rev description: type text matches, legend text does not', () => {
  const r = match(REAL_105, { revDescRe: wwfLegendRegex('Genius') });
  assert.ok(r.revDesc && r.hit);
  const r2 = match(REAL_105, { revDescRe: wwfLegendRegex('COS II') });
  assert.ok(!r2.revDesc);
});

check('description fields AND with legends', () => {
  const hit = match(REAL_134, { obvRe: wwfLegendRegex('SEPT SEV'), obvDescRe: wwfLegendRegex('laureate') });
  assert.ok(hit.hit && hit.obv && hit.obvDesc);
  const miss = match(REAL_134, { obvRe: wwfLegendRegex('SEPT SEV'), obvDescRe: wwfLegendRegex('radiate') });
  assert.ok(!miss.hit);
});

check('description: wildcards work on prose', () => {
  assert.ok(match(REAL_134, { revDescRe: wwfLegendRegex('chlamys drap?d') }).hit);
});

// --- nomisma id generation ---

// Trimmed from the live SPARQL response for RIC ".154$" candidates
const CANDIDATES_154 = [
  { id: 'http://nomisma.org/id/ric.5.aur.154', obv: 'IMP C AVRELIANVS AVG', rev: 'SOLI INVICTO' },
  { id: 'http://nomisma.org/id/ric.1(2).ner.154', obv: 'NERO CLAVDIVS CAESAR AVG GER P', rev: 'CONG I DAT POP S C' },
  { id: 'http://nomisma.org/id/ric.1(2).aug.154', obv: 'IMP DIVI F', rev: 'COL NEM' },
  { id: 'http://nomisma.org/id/ric.2_1(2).tit.154', obv: 'IMP T CAES VESP AVG P M TR P P', rev: 'PAX AVGVST S C' },
  { id: 'http://nomisma.org/id/ric.6.rom.154', obv: 'CONSTANTINVS NOB C', rev: 'VIRTVS - MILITVM' },
  { id: 'http://nomisma.org/id/ric.4.ss.154', obv: 'SEVERVS AVG PART MAX', rev: 'AEQVITAS AVGG' },
  { id: 'http://nomisma.org/id/ric.3.ant.154', obv: 'ANTONINVS AVG PIVS P P', rev: 'TR POT COS IIII' },
];

check('legend run: obv = last comma-bearing sentence, rev = first chunk', () => {
  const runs = wwfLegendRuns(REAL_134);
  assert.strictEqual(runs.obv, 'L SEPT SEV AVG IMP XI PART MAX');
  assert.strictEqual(runs.rev, 'MARTI VICTORI');
  const r154 = wwfLegendRuns(REAL_154);
  assert.strictEqual(r154.obv, 'SEVERVS PIVS AVG');
  assert.strictEqual(r154.rev, 'AEQVITAS AVGG');
});

check('legend run: rev marker stripped, works from side start', () => {
  const runs = wwfLegendRuns(REAL_105);
  assert.strictEqual(runs.obv, 'L SEPT SEV PERT AVG IMP VIIII');
  assert.strictEqual(runs.rev, 'P M TR P V COS II P P');
});

check('ricNumber: heading first, single trailing letter, glued <br> safe', () => {
  assert.strictEqual(wwfRicNumber(REAL_134, 'RIC 302A ADD'), '302A');
  assert.strictEqual(wwfRicNumber(REAL_134, 'RIC 154 var'), '154V');
  assert.strictEqual(wwfRicNumber('no refs here', ''), null);
});

check('ricNumber: suffix letter uppercased (OCRE convention)', () => {
  assert.strictEqual(wwfRicNumber('x', 'RIC 21b'), '21B');
  assert.strictEqual(wwfRicNumber('x', 'RIC 386v2 glued'), '386V');
});

check('ricNumber: roman volume forms (RIC VII pages)', () => {
  assert.strictEqual(wwfRicNumber('', 'Heraclea RIC VII 122, A'), '122A');
  assert.strictEqual(wwfRicNumber('', 'RIC VII 122 var'), '122V');
  assert.strictEqual(
    wwfRicNumber('Constantine II AE follis. Heraclea. RIC VII Heraclea 122; Sear 17336.', ''),
    '122'
  );
  assert.strictEqual(wwfRicNumber('x', 'RIC IV 302v'), '302V');
});

check('ricVolume: arabic volume string or null', () => {
  assert.strictEqual(wwfRicVolume('', 'Heraclea RIC VII 122, A'), '7');
  assert.strictEqual(wwfRicVolume('Constantine II AE follis. RIC VII Heraclea 122; Sear.', ''), '7');
  assert.strictEqual(wwfRicVolume('x', 'RIC II 47. Rome'), '2');
  assert.strictEqual(wwfRicVolume('x', 'RIC 134; RSC 320'), null);
  assert.strictEqual(wwfRicVolume('x', 'no citation here'), null);
});

check('nomisma pick: both legends unique → by legends', () => {
  const pick = wwfPickNomismaId('SEVERVS AVG PART MAX', 'AEQVITAS AVGG', CANDIDATES_154);
  assert.ok(pick && pick.id.endsWith('ric.4.ss.154') && pick.by === 'legends');
});

check('nomisma pick: obv-legend variant (WildWinds "var") resolves by reverse', () => {
  const pick = wwfPickNomismaId('SEVERVS PIVS AVG', 'AEQVITAS AVGG', CANDIDATES_154);
  assert.ok(pick && pick.id.endsWith('ric.4.ss.154') && pick.by === 'rev');
});

check('nomisma pick: spacing differences ignored', () => {
  const pick = wwfPickNomismaId('SEVERVSAVGPARTMAX', 'AEQVITAS   AVGG', CANDIDATES_154);
  assert.ok(pick && pick.id.endsWith('ric.4.ss.154'));
});

check('nomisma pick: no legend agreement, single candidate → by number', () => {
  const pick = wwfPickNomismaId('QQQQ WWWW', 'EEEE RRRR', [
    { id: 'http://nomisma.org/id/ric.4.ss.900A', obv: 'OTHER', rev: 'OTHER' },
  ]);
  assert.ok(pick && pick.by === 'number');
});

check('nomisma pick: no agreement, many candidates → null', () => {
  assert.strictEqual(wwfPickNomismaId('QQQQ WWWW', 'EEEE RRRR', CANDIDATES_154), null);
});

check('nomisma pick: ambiguous (two rev matches) → null', () => {
  const dups = CANDIDATES_154.concat([
    { id: 'http://nomisma.org/id/ric.4.car.154', obv: 'M AVR ANTONINVS', rev: 'AEQVITAS AVGG' },
  ]);
  const pick = wwfPickNomismaId('SEVERVS PIVS AVG', 'AEQVITAS AVGG', dups);
  assert.strictEqual(pick, null);
});

check('nomisma pick: no candidates → null', () => {
  assert.strictEqual(wwfPickNomismaId('AVG', 'AVG', []), null);
});

console.log(fail ? `\n${fail} failure(s), ${pass} passed` : `\nall ${pass} tests pass`);
process.exit(fail ? 1 : 0);
