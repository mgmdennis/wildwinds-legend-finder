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

// Legend patterns run against the side text: every pattern letter is followed
// by an allowance for separator chars only ([^A-Z0-9]* under the i flag), so
// "IMP C AVG" also finds "IMPCAVG" and "IMP·C·AVG" — but never skips letters.
//   *   any run of chars
//   ?   one alphanumeric char
//   ^   the legend RUN starts with this (the run is the extracted legend,
//       so it works on period-style AND comma-prose rows alike)
//   $   the legend RUN ends with this
//   spaces are ignored in the pattern
// Patterns containing ^ or $ are tested against the extracted legend run
// (regex .anchored = true); plain patterns are tested against the whole side.
function wwfLegendRegex(pat) {
  if (pat == null) return null;
  const parts = [];
  let anchored = false;
  for (const ch of String(pat).toUpperCase()) {
    if (ch === '*') parts.push({ t: 'any', re: '[\\s\\S]*' });
    else if (ch === '?') parts.push({ t: 'one', re: '[A-Z0-9]' });
    else if (ch === '^' || ch === '$') {
      anchored = true;
      parts.push({ t: 'anchor', re: ch });
    } else if (ch === ' ') continue;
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
  const re = out ? new RegExp(out, 'i') : null;
  if (re) re.anchored = anchored;
  return re;
}

// Mint-mark / raw-text patterns: case-insensitive substring match, same
// wildcards, nothing stripped. ^ and $ anchor to TOKEN boundaries: "^Q$" is
// a standalone Q (an exergue mark), not every letter Q; the \b is only
// emitted next to a word char (parens etc. anchor themselves).
function wwfMintRegex(pat) {
  if (pat == null) return null;
  const chars = Array.from(String(pat));
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch === '*') out += '.*';
    else if (ch === '?') out += '.';
    else if (ch === '^' || ch === '$') {
      const next = chars[i + 1] || '';
      const prev = chars[i - 1] || '';
      if (ch === '^' ? /[A-Z0-9]/i.test(next) : /[A-Z0-9]/i.test(prev)) out += '\\b';
    } else out += wwfEscapeLiteral(ch);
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
// the description cell — anchored patterns (^/$) against the extracted
// legend run, plain patterns against the whole side. Description patterns
// match the side MINUS the legend run (the prose + bust/type text), so
// legend tokens can't pollute description matches. The mint pattern matches
// the whole row text; the denomination pattern word-matches the description
// cell.
function wwfMatchRow(desc, rowText, pats) {
  const { obv, rev } = wwfSplitSides(desc);
  const out = { obv: false, obvDesc: false, rev: false, revDesc: false, mint: false, denom: false, hit: false };
  if (pats.obvRe) out.obv = pats.obvRe.test(pats.obvRe.anchored ? wwfLegendRunObv(obv) : obv);
  if (pats.obvDescRe) {
    const run = wwfLegendRunObv(obv);
    out.obvDesc = pats.obvDescRe.test(run ? obv.replace(run, '') : obv);
  }
  if (pats.revRe) out.rev = pats.revRe.test(pats.revRe.anchored ? wwfLegendRunRev(rev) : rev);
  if (pats.revDescRe) {
    const run = wwfLegendRunRev(rev);
    out.revDesc = pats.revDescRe.test(run ? rev.replace(run, '') : rev);
  }
  if (pats.mintRe) out.mint = pats.mintRe.test(String(rowText));
  if (pats.denomRe) out.denom = pats.denomRe.test(String(desc));
  const active = [pats.obvRe, pats.obvDescRe, pats.revRe, pats.revDescRe, pats.mintRe, pats.denomRe].filter(Boolean).length;
  const matched = [out.obv, out.obvDesc, out.rev, out.revDesc, out.mint, out.denom].filter(Boolean).length;
  out.hit = active > 0 && matched === active;
  return out;
}

// Uppercase + strip everything but alphanumerics — used for comparing
// WildWinds legends with OCRE legends (spacing/interpunct-insensitive).
function wwfNorm(s) {
  return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

// A chunk "looks like" a legend if it has no lowercase letters and enough
// uppercase ones — WildWinds prose ("Septimius Severus, AR denarius") is
// mixed-case, legends are caps ("IMP CAE L SEP SEV AVG COS II").
function wwfLooksLegend(s) {
  const t = String(s || '').trim();
  if (!t || /[a-z]/.test(t)) return false;
  const upper = t.match(/[A-Z]/g) || [];
  return upper.length >= 3;
}

// Obverse legend run: prefer the last comma-bearing sentence (the legend
// sentence on period-style rows). When that isn't legend-like (comma-prose
// rows: "Septimius Severus, AR denarius, 3.22g, IMP CAE L SEP…, laureate…"),
// scan the comma chunks from the end for the first legend-like one.
function wwfLegendRunObv(side) {
  const src = String(side || '').trim();
  let t = src;
  let walked = '';
  for (;;) {
    const dot = t.lastIndexOf('. ');
    if (dot === -1) {
      const comma = t.indexOf(',');
      walked = (comma === -1 ? t : t.slice(0, comma)).trim();
      break;
    }
    const comma = t.indexOf(',', dot);
    if (comma !== -1) {
      walked = t.slice(dot + 2, comma).trim();
      break;
    }
    t = t.slice(0, dot + 1).trim();
  }
  if (wwfLooksLegend(walked)) return walked;
  const chunks = src.split(',');
  for (let i = chunks.length - 1; i > 0; i--) {
    const c = chunks[i].trim();
    if (wwfLooksLegend(c)) return c;
  }
  return walked;
}

// Reverse legend run: the reverse side starts with the legend (explicit
// Obv:/Rev: markers already stripped), so take the first comma-delimited
// chunk — falling back to an end-scan if that chunk isn't legend-like.
function wwfLegendRunRev(side) {
  const t = String(side || '').trim();
  const comma = t.indexOf(',');
  const first = (comma === -1 ? t : t.slice(0, comma)).trim();
  if (wwfLooksLegend(first)) return first;
  const chunks = t.split(',');
  for (let i = chunks.length - 1; i > 0; i--) {
    const c = chunks[i].trim();
    if (wwfLooksLegend(c)) return c;
  }
  return first;
}

function wwfLegendRuns(desc) {
  const { obv, rev } = wwfSplitSides(desc);
  return { obv: wwfLegendRunObv(obv), rev: wwfLegendRunRev(rev) };
}

function wwfRomanToInt(s) {
  const t = String(s || '').toUpperCase();
  const vals = { I: 1, V: 5, X: 10, L: 50 };
  let n = 0;
  for (let i = 0; i < t.length; i++) {
    const c = vals[t[i]];
    if (!c) return 0;
    const next = vals[t[i + 1]] || 0;
    n += next > c ? -c : c;
  }
  return n;
}

// The RIC volume (arabic string) when the citation carries one — "RIC VII
// 122", "RIC IV 302v" — used to narrow the nomisma id query. Null for plain
// "RIC 134" citations.
function wwfRicVolume(desc, head) {
  const m =
    String(head || '').match(/(?:^|\s)RIC\s+([IVXivx]+)\b/i) ||
    String(desc || '').match(/(?:^|\s)RIC\s+([IVXivx]+)\b/i);
  if (!m) return null;
  const n = wwfRomanToInt(m[1]);
  return n >= 1 && n <= 20 ? String(n) : null;
}

// The RIC number (with an optional trailing letter) from the heading or the
// description — used to query nomisma.org. Handles:
//   "RIC 134"                → 134
//   "RIC 302A ADD" (glued)   → 302A   (<br> glues textContent)
//   "RIC 21b" / "154 var"    → 21B / 154V (suffix letters are uppercased;
//     nonexistent suffixes fall back to the bare number downstream)
//   "RIC VII 122, A"         → 122A  (roman volume skipped, division letter
//     after the comma)
//   "RIC VII Heraclea 122"   → 122   (mint name between volume and number)
// Null when the row cites no RIC number (provincial/Greek rows).
function wwfRicNumber(desc, head) {
  const sources = [String(head || ''), String(desc || '')];
  for (const src of sources) {
    let m = src.match(
      /(?:^|\s)RIC\s+([IVXivx]+)\s*\.?\s*(?:[A-Za-z]+\s*)?(\d+)\s*,?\s*([A-Za-z])?/
    );
    if (m) {
      return m[2] + (m[3] ? m[3].toUpperCase() : '');
    }
    m = src.match(/(?:^|\s)RIC\s*\.?\s*(\d+)\s*,?\s*([A-Za-z])?/i);
    if (m) {
      return m[1] + (m[2] ? m[2].toUpperCase() : '');
    }
  }
  return null;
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
    wwfLooksLegend,
    wwfLegendRunObv,
    wwfLegendRunRev,
    wwfLegendRuns,
    wwfRomanToInt,
    wwfRicVolume,
    wwfRicNumber,
    wwfMatchRow,
    wwfPickNomismaId,
    wwfRicLabel,
  };
}
