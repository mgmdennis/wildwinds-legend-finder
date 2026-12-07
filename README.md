# WildWinds Legend Finder

A Chrome extension that supercharges coin-type searching on
[wildwinds.com](http://www.wildwinds.com/coins/) — "find in page", but on crack.

WildWinds hosts enormous reference tables of Roman, Greek and provincial coin
types. A browser's built-in find can only do a literal substring search over
the whole page. This extension understands the page's structure — rows, the
obverse/reverse split, RIC numbers — so you can search each side of the coin
separately, use wildcards, filter by mint and denomination, and jump between
matching types like Chrome's find bar.

## Features

- **Obverse & reverse legend search** — each pattern matches only its own side
  of a coin row, so an obverse query never hits a reverse legend (and vice
  versa)
- **Wildcards** — `*` matches any run of characters, `?` a single character:
  `IMP*AVG`, `SE?ERVS`
- **Spaces are cosmetic** — `IMP C AVG` finds `IMPCAVG`, `IMP·C·AVG`, and
  anything in between. Separators (spaces, interpuncts, hyphens) never block a
  match — but letters are never skipped, so a pattern can't bleed across
  sentence boundaries by accident
- **Anchors** — `^SEVERVS` = legend *starts with*; `AVG$` = legend *ends with*
- **Mint mark filter** — raw, case-insensitive substring over the whole row:
  `Rome`, `SISC`, `SMTS`
- **Denomination filter** — dropdown of common denominations (Denarius,
  Antoninianus, Sestertius, Aureus, ...) plus free text for the rest (`AE26`,
  `AR`, `Cistophorus`); word-boundary matching so `As` never hits "Mars" and
  `Drachm` never hits "Didrachm"
- **AND semantics** — every filled field must match
- **Live search** as you type; the query persists per tab (reopen the popup and
  your inputs and results are restored)
- **Find-bar navigation** — `Enter` next match, `Shift+Enter` previous (wraps
  like Chrome), ▲/▼ buttons with an "x of X" counter in the popup **and** in a
  floating overlay that stays on the page after the popup closes
- **Results chips** — the matching RIC numbers; click one to jump straight to
  that row. The current match keeps a strong highlight while you browse
- **Hide-others mode** — a checkbox in the popup (bottom) and the overlay
  (bottom, below the chips) hides every non-matching coin row; matched rows
  keep their own colours (no yellow) and the current match is outlined and
  lifted with a glow
- **Image preview** — about a second after you settle on a match, a small
  card appears beside the overlay with that row's coin photo (preloaded
  while you read, click to open the full image, × to dismiss, ⤢ to blow it
  up to a large view and ⤡ back)
- **Nomisma id for the selected piece** — the selected row is resolved to its
  OCRE id (e.g. `ric.4.ss.154`) via a nomisma.org SPARQL query + legend
  matching; one click copies it (for a lookup bar such as
  [coinlabel_app](https://github.com/mgmdennis/)'s), or opens the record on
  OCRE
- **Zero setup** — no build step, no dependencies; works entirely against the
  page DOM (the nomisma lookup needs one host permission)

## Screenshots

Obverse `SEVERVS` + Denomination `Denarius` on a Septimius Severus RIC page —
matching rows are highlighted, the current match carries the strong marker,
and the overlay offers find-bar navigation plus a chip per match:

![WildWinds page with matching rows highlighted and the results overlay](screenshots/page.png)

The popup: live search as you type, RIC chips (click to jump), and the
"x of X" navigation counter:

![The extension popup showing results](screenshots/popup.png)

*(Both captured by `tools/screenshot.js`, which drives the extension in a real
Chrome against a demo WildWinds page — see Development.)*

## Install

1. Download/clone this folder
2. Visit `chrome://extensions`, turn on **Developer mode**
3. Click **Load unpacked** and select the folder
4. Open any WildWinds catalogue page (e.g. a
   `wildwinds.com/coins/ric/<emperor>/i.html` page) and click the extension
   icon

After any code edit, hit reload (⟳) on the extension card and refresh the tab —
Chrome does not hot-reload local extensions.

## Usage

| Field | What it matches | Examples |
| --- | --- | --- |
| Obverse legend | the obverse side of each coin row | `SEPT SEV AVG`, `IMP*PART MAX`, `^SEVERVS` |
| Obverse description | the obverse side minus the legend (prose + bust text) | `laureate head right`, `cuirassed` |
| Reverse legend | the reverse side of each coin row | `FELICITAS`, `VOT?S`, `PMTRP` |
| Reverse description | the reverse side minus the legend (type text) | `Victory standing`, `in exergue` |
| Mint mark | the whole row, raw text, case-insensitive | `Rome`, `SISC`, `^Q$` |
| Denomination | the description, word-boundary match | pick from the dropdown, or type `AE26` |

All filled fields are ANDed. Search runs live as you type (250 ms debounce).

**Navigation**

- `Enter` — next match · `Shift+Enter` — previous match (wraps around)
- ▲ / ▼ buttons with an "x of X" counter — in the popup and in the overlay
- Click any RIC chip (popup or overlay) to jump to that row
- `Esc` — clear everything

## How matching works

WildWinds RIC pages lay each coin type out as a table row:

```text
RIC 134 | Septimius Severus AR denarius, 2.80 gr, 17.58 mm. Rome. 198-200 AD.
        | L SEPT SEV AVG IMP XI PART MAX, laureate head right / MARTI VICTORI,
        | Mars, helmeted, naked to waist, ... RIC 134; RSC 320; Sear 6312 ...
        | Text | Image
```

The extension:

1. Treats each `<tr>` whose longest cell looks like a description as a coin row
2. Splits the description into **obverse / reverse at the first spaced slash
   ` / `** — the obverse legend and bust description come before it, the
   reverse legend and type after. A *spaced* slash is required so date ranges
   like `Struck 200/1 AD` and multi-line legends like `VOTIS/DECEN/NALI/BVS`
   don't split the row. Rows with explicit `Obv:` / `Rev:` markers (rare) use
   those; rows with neither are matched whole
3. Builds a regex from your pattern where each letter is glued to the next by
   an allowance for separator characters only — so spacing is irrelevant
   (`IMP C AVG` ≡ `IMPCAVG`) but a pattern can never skip *letters*. Patterns
   containing `^` or `$` are tested against the **extracted legend run** (the
   legend text picked out of the prose, by taking the last comma-bearing
   sentence or, on comma-prose rows, the last all-caps chunk) — so `^SEVERVS`
   means "the legend starts with SEVERVS", reliably, even on rows like
   `Septimius Severus, AR denarius, 3.22g, IMP CAE L SEP SEV AVG…`
4. Highlights matching rows, collects their RIC numbers for the chips, and
   wires up the navigation

Mint patterns are case-insensitive substrings over the whole row, with
`^`/`$` anchoring to **token boundaries** — `^Q$` finds a standalone exergue
mark `Q`, not every letter Q in the row. Denomination patterns are
word-boundary matches over the description (the trailing anchor blocks
letters only, so `AE` matches every `AE23`-style provincial size).

## Nomisma id lookup

With a row selected (the current match), the extension resolves the piece's
**nomisma.org / OCRE id**:

1. The row's RIC number (heading cell) and its raw legend runs (obverse +
   reverse) are extracted from the description. The extractor understands
   `RIC 134`, `RIC 21b`, `RIC VII 122, A` (roman volumes, division letters),
   and even `RIC VII Heraclea 122`
2. A SPARQL query against `https://nomisma.org/query` (which mirrors OCRE)
   fetches every OCRE type whose id ends in that number — narrowed to the
   cited volume when the row carries one — the number alone is ambiguous
   across ~20 RIC volumes
3. The candidates are legend-matched against the row, in tiers:
   a unique candidate matching **both** legends wins; otherwise a unique
   **reverse** match (WildWinds `var` rows often carry an unlisted obverse
   variant — the reverse still names the type); otherwise a unique obverse
   match; otherwise the single candidate if there is only one
4. **Letter-suffixed numbers fall back to the base number**: a row citing
   `RIC 21b` first tries `…21B`, and if that doesn't produce a legend-based
   match it retries `…21` and labels the id "base type for RIC 21B" so you
   know to eyeball the variant
5. The id is shown in the overlay and the popup with a confidence note
   (`by reverse legend` etc.), a **Copy** button, and an **OCRE ↗** link.
   No unique id → an OCRE search link is offered instead

The query runs in the extension's service worker (MV3 content scripts can't
fetch cross-origin) and is cached per row while you browse.

## Limitations

- Matching depends on WildWinds' row layout (heading cell + description cell,
  ` / ` convention). Rows that don't follow it fall back to whole-cell
  matching, and pages with a different structure may match less precisely.
  Verified against the imperial RIC pages as of December 2026
- A few rows embed legends in Greek-letter HTML entities; those are searchable
  by their Latin portions only
- Denomination `As` matches the literal word "as", so the occasional prose "as"
  in a description can slip in — eyeball the highlights
- The nomisma id lookup targets **OCRE** (`ric.*`); rows citing other
  corpora (RRC, RSC-only, provincial RPC) resolve to "no unique id" with a
  search link. Old-edition numbering on some WildWinds pages (e.g. Hadrian's
  old RIC II) means the id may not exist in OCRE's 2nd edition at all
- Chrome ≥ 137 ignores the `--load-extension` flag for automated testing; the
  smoke test loads the extension via CDP `Extensions.loadUnpacked` instead
  (irrelevant for normal use)

## Development

Pure content-script extension: no build, no dependencies.

```text
core.js          pure matching logic (also require-able from Node for tests)
content.js/.css  row detection, highlighting, overlay, navigation, id lookup UI
background.js    service worker: nomisma.org SPARQL fetches (MV3 cross-origin)
popup.html/.css/.js  the toolbar popup
screenshots/     README images (regenerate with tools/screenshot.js)
tools/           make-icons.js (dependency-free PNG icon generator)
                 smoke.js (end-to-end test in real Chrome via CDP)
                 screenshot.js (captures the README images)
test/            core.test.js (unit tests for the matching engine)
```

```sh
# unit tests
node test/core.test.js

# end-to-end: real Chrome, fake WildWinds page, exercises the content script
NODE_PATH="$HOME/node_modules" node tools/smoke.js

# regenerate icons
node tools/make-icons.js
```

## Version history

- **1.8.2** — the image card's expanded state is a large view (720px wide /
  78vh tall, viewport-proportional) instead of a fixed 2×
- **1.8.1** — RIC VII/VIII-style citations resolve: `RIC VII 122, A`,
  `RIC VII Heraclea 122` etc. extract correctly (roman volumes, mint words,
  comma-separated division letters), and the id query narrows to the cited
  volume
- **1.8.0** — obverse/reverse **description** fields (side text minus the
  legend run, so legend tokens can't pollute description matches); search
  queries are now objects end to end; the nomisma fetch retries once with a
  30s timeout (the SW's fetch occasionally stalls)
- **1.7.2** — `^`/`$` work on the mint-mark field too: token-boundary
  anchors (`^Q$` = standalone Q exergue mark; `^SISC` = token starts with)
- **1.7.1** — expand button on the image card (⤢) doubles it in both
  dimensions; ⤡ collapses back; the choice sticks while the card lives
- **1.7.0** — image preview: the selected row's coin photo pops up in a small
  card ~1s after the selection settles (preloaded, click to enlarge, × to
  dismiss)
- **1.6.0** — `^`/`$` anchors now target the extracted legend run (works on
  comma-prose rows; `^` no longer false-positives on the emperor name); the
  hide-others checkbox moved out of the click lanes (bottom of the popup /
  bottom of the overlay)
- **1.5.2** — the glow/elevation shadows now wrap the row BOX, not the text
  (the focused row is transiently filled with the colour it already appears
  to have, so `drop-shadow` casts around the strip instead of the glyphs)
- **1.5.1** — the selected row in hide-others mode now sticks out: amber
  glow + layered elevation shadows + brightness lift (filter-based, the
  row's own colours are untouched)
- **1.5.0** — hide-others mode (checkbox in popup + overlay): non-matching
  coin rows are hidden, matched rows keep their own colours, the current
  match is outlined only
- **1.4.2** — letter-suffixed RIC numbers (`21b`) fall back to the base
  number when the suffix has no legend-based match in OCRE, labelled as the
  base type
- **1.4.1** — overlay layout: the nomisma id box is pinned above the results
  chips (chips scroll internally), so the id is always in view without
  scrolling — same for the popup
- **1.4.0** — nomisma.org / OCRE id lookup for the selected row (SPARQL +
  legend matching, copy button, OCRE link)
- **1.3.0** — denomination filter (dropdown + free text, word-boundary match)
- **1.2.0** — find-bar navigation (Enter / Shift+Enter, ▲▼, "x of X", wraps)
- **1.1.0** — rewrite for the real WildWinds row structure (spaced-slash
  obv/rev split, sentence-aware anchors)
- **1.0.0** — initial release

## License

[MIT](LICENSE)
