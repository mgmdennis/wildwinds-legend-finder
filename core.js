// core.js — pure matching logic for WildWinds Legend Finder.
// Loaded as a plain script before content.js in the content-script isolated
// world (top-level declarations are shared globals there), and required by
// test/core.test.js via module.exports.
//
// Real WildWinds row layout (verified 2026-12-01 against
// /coins/ric/septimius_severus/i.html, 926/927 rows):
//   <tr><td>RIC 134</td><td>Septimius Severus AR denarius, ... Rome. 198-200
//   AD. L SEPT SEV AVG IMP XI PART MAX, laureate head right / MARTI VICTORI,
//   Mars, ... RIC 134; RSC 320; ...</td><td>Text</td><td>Image</td></tr>
// i.e. the description cell splits obv/rev at a SPACED slash " / ". A few rows
// instead use explicit "Obv:"/"Rev:" colon markers, so both paths are needed.

function wwfEscapeLiteral(ch) {
  return ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Legend patterns run against RAW side text: every pattern letter is followed
// by an allowance for separator chars only ([^A-Z0-9]* under the i flag), so
// "IMP C AVG" also finds "IMPCAVG" and "IMP·C·AVG" — but never skips letters.
//   *   any run of chars
//   ?   one alphanumeric char
//   ^   start of a legend (side start, or after a sentence boundary ". " etc.)
//   $   end of a legend (followed by punctuation or the end of the side)
//   spaces are ignored in the pattern
function wwfLegendRegex(pat) {
  if (pat == null) return null;
  const parts = [];
  for (const ch of String(pat).toUpperCase()) {
    if (ch === '*') parts.push({ t: 'any', re: '[\\s\\S]*' });
    else if (ch === '?') parts.push({ t: 'one', re: '[A-Z0-9]' });
    else if (ch === '^') parts.push({ t: 'start', re: '(?:^|(?<=[.;:!?]\\s)|(?<=[/)]\\s))' });
    else if (ch === '$') parts.push({ t: 'end', re: '(?=[,.;:!?)/]|$)' });
    else if (ch === ' ') continue;
    else parts.push({ t: 'char', re: wwfEscapeLiteral(ch) });
  }
  if (!parts.length) return null;
  let out = '';
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const prev = parts[i - 1];
    if (i > 0 && (p.t === 'char' || p.t === 'one') && (prev.t === 'char' || prev.t === 'one')) {
      out += '[^A-Z0-9]*';
    }
    out += p.re;
  }
  return new RegExp(out, 'i');
}

// Mint-mark / raw-text patterns: case-insensitive substring match, same
// wildcards, nothing stripped.
function wwfMintRegex(pat) {
  if (pat == null) return null;
  let out = '';
  for (const ch of String(pat)) {
    if (ch === '*') out += '.*';
    else if (ch === '?') out += '.';
    else if (ch === '^' || ch === '$') out += ch;
    else out += wwfEscapeLiteral(ch);
  }
  return out ? new RegExp(out, 'i') : null;
}

// Denomination patterns: word-boundary match against the description cell, so
// "As" never hits "Mars" or "sestertius". The trailing anchor blocks letters
// only, so "AE" also matches "AE23"; spaces are optional ("AE 26" ≡ "AE26").
// Case-insensitive. Typed values like "AE26" work too.
function wwfDenomRegex(pat) {
  if (pat == null) return null;
  let out = '';
  for (const ch of String(pat).trim()) {
    if (ch === ' ') out += '\\s*';
    else out += wwfEscapeLiteral(ch);
  }
  return out ? new RegExp('\\b' + out + '(?![A-Za-z])', 'i') : null;
}

// Explicit "Obv: ... Rev: ..." colon markers carve segments out of a cell.
function wwfSplitRow(raw) {
  const text = String(raw);
  const upper = text.toUpperCase();
  const re = /\b(OBV|OBVERSE|REV|REVERSE)\s*:/g;
  const marks = [];
  let m;
  while ((m = re.exec(upper))) {
    marks.push({ i: m.index, len: m[0].length, kind: m[1][0] === 'O' ? 'obv' : 'rev' });
  }
  const obvSegs = [];
  const revSegs = [];
  for (let k = 0; k < marks.length; k++) {
    const end = k + 1 < marks.length ? marks[k + 1].i : text.length;
    (marks[k].kind === 'obv' ? obvSegs : revSegs).push(text.slice(marks[k].i + marks[k].len, end));
  }
  return { obvSegs, revSegs, hasMarkers: marks.length > 0 };
}

function wwfHasMarkers(text) {
  return /\b(?:OBVERSE|REVERSE|OBV|REV)\s*:/i.test(String(text));
}

function wwfStripSideMarker(text) {
  return String(text).replace(/^\s*(?:OBV|OBVERSE|REV|REVERSE)\s*:\s*/i, '');
}

// Split a description cell into obv/rev sides.
// Priority: explicit colon markers (when there is no slash) → the first
// SPACED slash " / " (avoids "Struck 200/1 AD" and "VOTIS/DECEN/NALI/BVS")
// → any slash → the whole cell for both sides.
function wwfSplitSides(desc) {
  const text = String(desc || '').trim();
  const spaced = text.indexOf(' / ');
  const any = text.indexOf('/');
  if (wwfHasMarkers(text) && spaced === -1 && any === -1) {
    const { obvSegs, revSegs } = wwfSplitRow(text);
    return {
      obv: wwfStripSideMarker(obvSegs.join(' ').trim()),
      rev: wwfStripSideMarker(revSegs.join(' ').trim()),
    };
  }
  if (spaced !== -1) {
    return {
      obv: wwfStripSideMarker(text.slice(0, spaced).trim()),
      rev: wwfStripSideMarker(text.slice(spaced + 3).trim()),
    };
  }
  if (any !== -1) {
    return {
      obv: wwfStripSideMarker(text.slice(0, any).trim()),
      rev: wwfStripSideMarker(text.slice(any + 1).trim()),
    };
  }
  return { obv: wwfStripSideMarker(text), rev: wwfStripSideMarker(text) };
}

// All provided patterns are ANDed. Legend patterns match their own side of
// the description cell; the mint pattern matches the whole row text; the
// denomination pattern word-matches the description cell.
function wwfMatchRow(desc, rowText, pats) {
  const { obv, rev } = wwfSplitSides(desc);
  const out = { obv: false, rev: false, mint: false, denom: false, hit: false };
  if (pats.obvRe) out.obv = pats.obvRe.test(obv);
  if (pats.revRe) out.rev = pats.revRe.test(rev);
  if (pats.mintRe) out.mint = pats.mintRe.test(String(rowText));
  if (pats.denomRe) out.denom = pats.denomRe.test(String(desc));
  const active = [pats.obvRe, pats.revRe, pats.mintRe, pats.denomRe].filter(Boolean).length;
  const matched = [out.obv, out.rev, out.mint, out.denom].filter(Boolean).length;
  out.hit = active > 0 && matched === active;
  return out;
}

// Uppercase + strip everything but alphanumerics — used for comparing
// WildWinds legends with OCRE legends (spacing/interpunct-insensitive).
function wwfNorm(s) {
  return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

// Obverse legend run: walk sentences from the end — the legend sentence is the
// last one that still carries a comma ("LEGEND, bust description"), which
// skips trailing references and bust-description sentences alike.
function wwfLegendRunObv(side) {
  let t = String(side || '').trim();
  for (;;) {
    const dot = t.lastIndexOf('. ');
    if (dot === -1) {
      const comma = t.indexOf(',');
      return (comma === -1 ? t : t.slice(0, comma)).trim();
    }
    const comma = t.indexOf(',', dot);
    if (comma !== -1) return t.slice(dot + 2, comma).trim();
    t = t.slice(0, dot + 1).trim();
  }
}

// Reverse legend run: the reverse side starts with the legend (explicit
// Obv:/Rev: markers already stripped), so take the first comma-delimited
// chunk.
function wwfLegendRunRev(side) {
  const t = String(side || '').trim();
  const comma = t.indexOf(',');
  return (comma === -1 ? t : t.slice(0, comma)).trim();
}

function wwfLegendRuns(desc) {
  const { obv, rev } = wwfSplitSides(desc);
  return { obv: wwfLegendRunObv(obv), rev: wwfLegendRunRev(rev) };
}

// The RIC number (with at most one trailing letter) from the heading or the
// description — used to query nomisma.org. "RIC 302A<br>ADD" glues to
// "302AADD" in textContent, hence the single-letter capture. Null when the
// row cites no RIC number (provincial/Greek rows).
function wwfRicNumber(desc, head) {
  const m =
    String(head || '').match(/(?:^|\s)RIC\s*\.?\s*(\d+)([A-Za-z])?/i) ||
    String(desc || '').match(/(?:^|\s)RIC\s*\.?\s*(\d+)([A-Za-z])?/i);
  if (!m) return null;
  // OCRE id suffixes are uppercase (ric.3.ant.111C) — WildWinds writes
  // them either way ("RIC 21b"), so normalize before querying.
  return m[1] + (m[2] ? m[2].toUpperCase() : '');
}

// Pick the OCRE id for a row from SPARQL candidates (items whose id ends in
// the row's RIC number, with their legends). Tiered:
//   1. exactly one candidate matching BOTH legends → by 'legends'
//   2. exactly one matching reverse only → by 'rev'   (WildWinds "var" rows
//      often carry an obv-legend variant; the reverse still names the type)
//   3. exactly one matching obverse only → by 'obv'
//   4. a single candidate overall → by 'number'
//   otherwise null (callers offer an OCRE search link instead).
function wwfPickNomismaId(obvRun, revRun, candidates) {
  if (!candidates || !candidates.length) return null;
  const oN = wwfNorm(obvRun);
  const rN = wwfNorm(revRun);
  const leg = (a, b) => {
    if (!a || !b) return 0;
    if (a === b) return 2;
    if (a.includes(b) || b.includes(a)) return 1;
    return 0;
  };
  let both = [];
  let revOnly = [];
  let obvOnly = [];
  for (const c of candidates) {
    const o = leg(oN, wwfNorm(c.obv));
    const r = leg(rN, wwfNorm(c.rev));
    if (o && r) both.push(c);
    else if (r) revOnly.push(c);
    else if (o) obvOnly.push(c);
  }
  if (both.length === 1) return { id: both[0].id, by: 'legends', n: candidates.length };
  if (revOnly.length === 1 && obvOnly.length === 0) return { id: revOnly[0].id, by: 'rev', n: candidates.length };
  if (obvOnly.length === 1 && revOnly.length === 0) return { id: obvOnly[0].id, by: 'obv', n: candidates.length };
  if (both.length === 0 && revOnly.length === 0 && obvOnly.length === 0 && candidates.length === 1) {
    return { id: candidates[0].id, by: 'number', n: 1 };
  }
  return null;
}


// Best-effort label for the results chips: prefer the heading cell (which on
// WildWinds holds the RIC number), fall back to references in the description,
// then to a truncated snippet.
function wwfRicLabel(desc, head) {
  const trySrc = (src) => {
    const s = String(src || '');
    if (!s) return null;
    let m = s.match(/\bRIC\s+([IVX]+)\s*\.?\s*(\d+[A-Za-z]?)/);
    if (m) return 'RIC ' + m[1] + ' ' + m[2];
    m = s.match(/\bRIC\s*\.?\s*(\d+[A-Za-z]?)/);
    if (m) return 'RIC ' + m[1];
    m = s.match(/\bSear\s*(\d+[A-Za-z]?)/i);
    if (m) return 'Sear ' + m[1];
    return null;
  };
  const labeled = trySrc(head) || trySrc(desc);
  if (labeled) return labeled;
  const t = String(desc || '').trim();
  return t.length > 34 ? t.slice(0, 34) + '…' : t;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    wwfNorm,
    wwfLegendRegex,
    wwfMintRegex,
    wwfDenomRegex,
    wwfSplitRow,
    wwfHasMarkers,
    wwfStripSideMarker,
    wwfSplitSides,
    wwfLegendRunObv,
    wwfLegendRunRev,
    wwfLegendRuns,
    wwfRicNumber,
    wwfMatchRow,
    wwfPickNomismaId,
    wwfRicLabel,
  };
}
