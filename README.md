# xpandoc (`pandoc-plus`)

> **High-Fidelity `.docx → EPUB 3 / HTML5` Converter Powered by Patched Pandoc 3.13 WASM & Lua Style Filters — Say Goodbye to Broken E-Books**

**English** | [中文](README.cn.md)

![xpandoc: High-fidelity DOCX to EPUB 3 conversion cover](docs/readme-images/hero-cover.jpg)

---

## Why `xpandoc`?

Have you ever spent hours polishing a manuscript, thesis, course handout, or internal handbook in Microsoft Word — crisp heading hierarchy, highlights, structured tables, native charts, phonetic ruby guides, and math equations — only to convert it to EPUB and see:

- Fonts, colors, and highlights wiped out into plain black-and-white text;
- Native charts vanishing into `[CHART]` placeholders;
- Math formulas missing or blurred beyond recognition;
- Merged cells and diagonal table headers falling apart;
- Chinese ruby pinyin, enclosed characters, vertical text boxes, and RTL layouts completely broken?

![Standard converters vs. xpandoc reconstruction comparison](docs/readme-images/compare-before-after.jpg)
*▲ Given the same Word source, standard converters often strip styling down to bare text, while `xpandoc` faithfully preserves the crafted reading experience.*

`xpandoc` takes the hard, engineering-first path — **rebuilding the conversion engine from the inside out** at the **Pandoc Haskell Reader + AST + Lua Filter** boundary while staying verifiable and auditable:

1. **Zero Silent Degradation (`docx_style_data` Handshake)**
   - Built on upstream **Pandoc 3.13** (`30b13546`) with **20 source patches** ([`patches/0001`–`0020`](patches/README.md)) adding an opt-in `+docx_style_data` reader extension (default off).
   - [`pandoc-plus`](packages/cli/pandoc-plus.mjs) verifies the WASM binary against [`dist/manifest.json`](dist/manifest.json) and performs a `docx_style_data` handshake — refusing with exit code `3` rather than silently falling back to an unpatched system `pandoc`.
2. **13,200+ Lines of Modular Lua / CSS Style Engine**
   - **19 Lua modules** ([`filters/docx-style.lua`](filters/docx-style.lua) + `filters/lib/*.lua`), 3 stylesheets, and an optional offline note-preview script resolve full OOXML inheritance (`docDefaults → style → basedOn → direct formatting`), theme `tint`/`shade`, relative font scaling, vector charts, fields, and East Asian / RTL layout.
3. **Dual-Engine Math (OMML + Legacy Binary OLE / MTEF v3 & v5)**
   - Patched `texmath 0.13.3.3` ([`build-support/legacy-math/`](build-support/legacy-math/README.md)) parses CFB `Equation Native` and WMF `AppsMFCC v1` binary math directly in Haskell into structured **MathML + `application/x-tex` LaTeX annotations** alongside native OMML, with WMF/EMF → SVG fallback and `--strict` degradation gating.
4. **Sandboxed & Verifiable 3-Stage Pipeline**
   - ZIP/CFB/MTEF budget preflight ([`preflight.mjs`](packages/cli/preflight.mjs)), `--report` source/normalized JSON/CSS bundle inspection, and deterministic exit codes ([`docs/exit-codes.md`](docs/exit-codes.md)).

![xpandoc 3-stage pipeline: Security Preflight → Deep Parse → Styled EPUB 3](docs/readme-images/pipeline-3steps.jpg)
*▲ Security preflight first, full OOXML/math extraction second, and reflowable EPUB 3 / HTML5 typesetting last.*

```text
  input.docx
      │
      ▼  [1] Security Preflight (packages/cli/preflight.mjs)
      │      ZIP bomb / path-traversal / encrypted OLE / budget checks
      ▼
  [2] Patched Pandoc 3.13 WASM (Wasmtime + +docx_style_data)
      │      OOXML Reader (patches 0001–0020) + MTEF v3/v5 binary math
      ├──▶ source.json  (raw Pandoc AST + full DOCX style/object metadata)
      ▼
  [3] 19-Module Lua Style Engine (filters/docx-style.lua + filters/lib/*)
      │      Inheritance, theme colors, size conservation, SVG charts,
      │      fields/refs, section notes, East Asian & Bidi layout
      ├──▶ normalized.json + styles.css + diagnostics.json
      ▼
  output.epub (EPUB 3)  /  output.html (HTML5)
```

---

## Six Core Capabilities

![xpandoc six core capabilities overview](docs/readme-images/features-bento.jpg)
*▲ Six core capabilities at a glance.*

1. **Faithful Fonts, Theme Colors & Size Conservation**: 4-slot script fonts, theme `tint`/`shade`, 9+ underline types with independent colors, double strike, highlights, emphasis marks, drop caps, multi-level Chinese numbering (`一、（一）1.（1）①`), and picture bullets — with configurable font-size conservation so oversized cover titles never skew body scale.
2. **Complex Tables That Stay Intact**: `gridSpan`/`vMerge`, repeating `<thead>`, nested tables, **diagonal cell headers** (`tl2br`/`tr2bl`), rotated/vertical cell text, `cnfStyle` banding, floating tables, and `gridBefore`/`gridAfter` alignment.
3. **Native Word Charts → Pure Vector SVG**: No Excel and no manual screenshots! Column/bar, line/area, dual-axis combo, pie/doughnut, and scatter/bubble charts render directly from `chartN.xml` cached data to razor-sharp SVG.
4. **Dual-Engine Math (Modern & Legacy)**: Both native OMML and legacy **Equation Editor 3.0 / MathType (`MTEF v3 & v5`)** emit structured **MathML + LaTeX annotations**, with SVG preview fallback and `--strict` failure gating.
5. **Dual-Mode TOC, Cross-References & Section Notes**: Default `reflow` mode strips obsolete print page numbers while keeping clickable cross-chapter links and `[1]` index anchors (`preserve` mode keeps original page numbers). Footnotes and endnotes preserve canonical labels (`①..⑤`, `i..iii`), bidirectional links, and optional offline hover/tap preview (`--no-note-preview` for pure script-free EPUB).
6. **Deep East Asian & Global RTL Typography**: `w:ruby` phonetic guides, selectable `EQ` enclosures & stacked text, *warichu*, *tate-chu-yoko*, vertical text boxes, full-book `vertical-rl` (auto `page-progression-direction="rtl"`), `bidiVisual` RTL tables, CJK/Latin auto-spacing, and Thai justification guards.

---

## Visual Verification Gallery (18 Real Side-by-Side Comparisons)

All screenshots below come from the repository's `probe/` test suite (`C01`–`C16`) and [`docs/docx 属性/`](docs/docx%20%E5%B1%9E%E6%80%A7/), verified against **Microsoft Word** reference renders and real **Apple Books / Calibre 9.14** readers.

### Group 1 | Math Formulas, Native Charts & Complex Graphics

- **Inline & Numbered Display Equations (`C13-01 / C13-02`, Apple Books)** — inline fractions stay compact on the baseline, display equations center cleanly, and `(1)` / `(2)` align right:

  ![Math test: inline and numbered display equations](docs/readme-images/proof-c13-math-basic.png)

- **Nested Fractions, Roots, Matrices, Piecewise Functions & Calculus (`C13-03–05`, Apple Books)** — crisp vector rendering for 3×3 matrices, aligned braces, integrals, summations, limits, and double integrals:

  ![Math test: fractions, roots, matrix, piecewise, and calculus](docs/readme-images/proof-c13-math-advanced.png)

- **Line & Dual-Axis Combo Charts (`C09-02`)** — pure vector SVG directly from cached OOXML series (primary bars + secondary percentage line axis):

  ![Line and dual-axis combo chart comparison](docs/readme-images/proof-c09-combo.png)

- **Pie & Doughnut Charts (`C09-03`)** — faithful slice colors, hole ratio, legend ordering, and percentage labels:

  ![Pie and doughnut chart comparison](docs/readme-images/proof-c09-pie.png)

- **Diagonal Cell Headers (`C07-05`)** — classic split headers (`tl2br`) and reverse diagonals (`tr2bl`) matching Word:

  ![Diagonal header table comparison](docs/readme-images/proof-c07-diagonal.png)

- **Freeform Paths, Connectors & Arrowheads (`C08-06`)** — closed polygons, Bezier arrows, elbow connectors, dashed double-tail arrows, and arc arrows:

  ![Freeform curves and arrowheads comparison](docs/readme-images/proof-c08-shapes.png)

### Group 2 | Pinyin, Underlines, Highlights, Numbering, TOC & Notes

- **Chinese `w:ruby` Phonetic Guides (`C14 · A1`)** — before upgrade, all pinyin and 12 base characters vanished completely; `xpandoc` restores all **11 `ruby/rt` groups** (including polyphonic words and phrase annotations):

  ![Chinese ruby pinyin 3-way comparison](docs/readme-images/proof-c14-pinyin.png)

- **9+ Underline Styles & Colors (`C01-03`)** — single, double, thick, dotted, wave, dashed, dot-dash, words-only, and colored underlines:

  ![Underline styles comparison](docs/readme-images/proof-c01-underline.png)

- **Highlights & Character Shading (`C01-07`)** — yellow/green highlights and gray/blue shading preserved:

  ![Highlight and shading comparison](docs/readme-images/proof-c01-highlight.png)

- **5-Level Chinese Numbering (`C04-02`)** — `一、（一）1.（1）①` hierarchy and indentation preserved:

  ![Chinese multi-level numbering comparison](docs/readme-images/proof-c04-numbering.png)

- **Smart Dual-Mode TOC (`C10-01`)** — `reflow` mode strips obsolete print page numbers while keeping clickable nested chapter links:

  ![TOC comparison: Word print pages vs. EPUB reflow](docs/readme-images/proof-c10-toc.png)

- **Section Footnotes & Endnotes (`C11`)** — preserves canonical `①..⑤` and lowercase Roman `i ii` labels with bidirectional return links (instead of flattening to plain blue `1 2 3`):

  ![Footnotes and endnotes 3-way comparison](docs/readme-images/proof-c11-notes.png)

### Group 3 | East Asian Layout & Global Bidirectional Scripts

- **East Asian `EQ` Enclosures (`C14 · A2`)** — restores circle/square/triangle/diamond enclosures while keeping all 10 characters selectable and searchable:

  ![C14 Enclosed Characters Comparison](docs/docx%20%E5%B1%9E%E6%80%A7/C14-%E5%AF%B9%E7%85%A7/A2.png)

- **East Asian `EQ` Stacked Text (`C14 · A5`)** — restores two-line stacked characters with no stray copy-paste line breaks:

  ![C14 Stacked Characters Comparison](docs/docx%20%E5%B1%9E%E6%80%A7/C14-%E5%AF%B9%E7%85%A7/A5.png)

- **Vertical Text Box & Full-Book `vertical-rl` Pagination in Calibre 9.14 (`C14`)**:

  ![C14 Vertical Text Box & Tate-chu-yoko](docs/docx%20%E5%B1%9E%E6%80%A7/C14-%E5%AF%B9%E7%85%A7/box.png)

  ![Calibre 9.14 Vertical Pagination Test](docs/docx%20%E5%B1%9E%E6%80%A7/C14-%E5%AF%B9%E7%85%A7/calibre.png)

- **RTL Paragraphs, `bidiVisual` RTL Tables, Auto-Spacing & Complex Scripts (`C16`)**:

  ![C16-01 RTL Paragraphs & Bidi Isolation](docs/docx%20%E5%B1%9E%E6%80%A7/C16-%E5%AF%B9%E7%85%A7/A1.png)

  ![C16-01 RTL bidiVisual Table](docs/docx%20%E5%B1%9E%E6%80%A7/C16-%E5%AF%B9%E7%85%A7/A2.png)

  ![C16-02 CJK/Latin/Arabic Auto-Spacing](docs/docx%20%E5%B1%9E%E6%80%A7/C16-%E5%AF%B9%E7%85%A7/A3.png)

  ![C16-03 Devanagari & Thai Justification Guard](docs/docx%20%E5%B1%9E%E6%80%A7/C16-%E5%AF%B9%E7%85%A7/A4.png)

---

## Comparison with Other `docx → epub` Tools

| Capability | **xpandoc (`pandoc-plus`)** | **Upstream Pandoc** | **Mammoth.js** | **Calibre** | **LibreOffice Writer** |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Style Cascade & Theme Colors** | Full `basedOn` + `tint`/`shade` + size conservation | Drops inline colors/fonts/sizes by default | Intentionally stripped | Good general CSS | Partial; complex chains flatten |
| **Complex Tables** | `gridSpan`/`vMerge`, diagonals, rotation, `cnfStyle`, `gridAfter` | Basic spans; drops diagonals & banding | Ignores borders, widths & shading | Good; diagonals/floats drift | Nested/fixed tables often break |
| **Native DrawingML Charts** | **Vector SVG from `chartN.xml`** | Unsupported (`[CHART]` / dropped) | Unsupported | Needs pre-rendered image | Needs pre-rendered image |
| **Shapes, Text Boxes & SmartArt** | Cropping, rotation, linked boxes, SmartArt, WordArt | Raster images only | Basic images/boxes only | Basic floats; SmartArt lost | Shapes/boxes often misalign |
| **OMML + Legacy MathType/OLE** | **OMML + MTEF v3/v5 → MathML + TeX** (+ SVG fallback) | OMML only (no MTEF parser) | Unsupported in core | Image fallback / manual edit | Partial; equations often corrupt |
| **Fields (`TOC`/`INDEX`/`REF`)** | **Dual-mode (`reflow`/`preserve`)**, `XE`, dirty fields, empty bookmarks | Basic TOC/links; drops `INDEX`/`XE`/`DOCVARIABLE` | Basic links only | TOC/links; limited `INDEX`/`IF` | Basic TOC/links only |
| **Section Notes** | Section footnotes + `sectEnd`/`docEnd` + native/preview | Document-level only | Appended footnotes only | Basic note linking | Section endnotes drift |
| **East Asian & RTL/Bidi** | `ruby`, `EQ`, *warichu*, `vertical-rl`, `bidiVisual`, Thai guard | Minimal; drops `EQ`, *warichu*, `vertical-rl`, `bidiVisual` | Unsupported | Requires manual CSS/HTML fixes | Ruby & vertical layouts break |

---

## Quick Start

### Prerequisites

- **Node.js** `>= 20`
- **Wasmtime** (locked verification version `48.0.1`; see [`build-lock.json`](build-lock.json))
- **Patched `pandoc.wasm`**: `dist/*.wasm` binaries are gitignored. Build from source via `npm run build` (using locked GHC-WASI `9.12.4.20260731` + `binaryen 132`, see [`docs/howto.md`](docs/howto.md)) or supply `--wasm=/path/to/pandoc.wasm` matching [`dist/manifest.json`](dist/manifest.json).

> **Tip (Legacy `.doc` Files)**: `xpandoc` supports modern OOXML `.docx` only. If you have legacy binary **`.doc`** files, **open them in Microsoft Word and choose *Save As → `.docx`*** first to unlock full high-fidelity conversion.

### Installation & Usage

```bash
npm ci

# Convert DOCX to reflowable EPUB 3 (default epub profile)
node packages/cli/pandoc-plus.mjs tests/fixtures/minimal/hello.docx -o /tmp/hello.epub

# Reflowable fields (default) vs. preserving original TOC/INDEX page numbers
node packages/cli/pandoc-plus.mjs input.docx --profile=epub --field-page-mode=reflow -o /tmp/reflow.epub
node packages/cli/pandoc-plus.mjs input.docx --profile=epub --field-page-mode=preserve -o /tmp/preserve.epub

# Disable note preview JS for pure script-free EPUB
node packages/cli/pandoc-plus.mjs input.docx --profile=epub --no-note-preview -o /tmp/noscript.epub

# Strict mode (exit code 5 on any formula/image degradation) + full diagnostic bundle
node packages/cli/pandoc-plus.mjs input.docx --profile=epub --strict --report=/tmp/report -o /tmp/strict.epub

# Local Web Demo
node web-demo/server.mjs   # http://127.0.0.1:8765/
```

### CLI Options & Exit Codes

| Flag | Description |
| :--- | :--- |
| `--profile=epub\|academic\|web` | Preset layout profile (or path to custom YAML); defaults to `epub` for `.epub`, `academic` otherwise |
| `--preserve-font` / `--preserve-color` / `--preserve-font-size` / `--preserve-highlight` | Granular style preservation toggles (enabled by default; `--no-preserve` disables all) |
| `--docx-size-mode=relative\|absolute\|off` | Font-size scaling mode (`--docx-scale-profile=root-rem\|container-em`, `--docx-base-size=12pt\|auto`) |
| `--field-page-mode=reflow\|preserve` | `reflow` (default: strips print TOC page numbers, clickable `[1]` index links) or `preserve` |
| `--note-preview` / `--no-note-preview` | Enable or disable offline hover/tap footnote preview JS while keeping bidirectional links |
| `--strict` | Fail cleanly (exit `5`) if style resolution fails or any equation/image degrades |
| `--report=PATH` | Emit `source.json`, `normalized.json`, `styles.css`, `diagnostics.json`, and manifest |

Exit codes: `0` success · `2` invalid usage · `3` engine/handshake mismatch · `4` preflight security failure · `5` conversion/strict failure · `6` output write failure · `7` input size/decompression budget exceeded (details in [`docs/exit-codes.md`](docs/exit-codes.md)).

### Running Tests

```bash
# Main WASM & Lua test suites
npm test

# Legacy MTEF math & Pandoc 3.13 upstream fixture suites
npm run test:legacy-math
npm run test:upstream-3.13

# Optional external EPUBCheck 5.3.0 (not vendored in repo)
EPUBCHECK_JAR=/absolute/path/to/epubcheck.jar npm run test:legacy-math
```

---

## Full DOCX Property Support

| Domain | Highlights | Implementation |
| :--- | :--- | :--- |
| **Character Formatting** | 4-slot fonts, half-point & Chinese sizes, 9+ underlines, double strike, `w:position`, spacing/scale, highlight, borders, `w:em`, hidden text, effects | Patch `0008` · `font.lua`, `color.lua`, `css.lua` |
| **Paragraph Layout** | Alignment, indents, exact/multiple line spacing, `contextualSpacing`, tab stops + leaders, 5-side borders, drop caps, CJK kinsoku | Patch `0009` · `para.lua` |
| **Styles & Size Conservation** | `docDefaults`, cycle-safe `basedOn`, toggle inversion, `tint`/`shade` theme colors, `relative` / `absolute` / `off` size scaling | Patches `0002`, `0005` · `resolve.lua`, `size.lua`, `theme.lua` |
| **Numbering & Lists** | Multi-level & Chinese lists (`一、（一）①`), `lvlOverride`, `isLgl`, Symbol/Wingdings mapping, `numPicBullet` picture bullets | Patch `0011` · `numbering.lua` |
| **Sections & Page Semantics** | Section boundaries, `ColBrk`/`PageBrk`, multi-column reflow, document background, header watermarks | Patch `0012` · `section.lua` |
| **Complex Tables** | `gridSpan`/`vMerge`, `<thead>`, `cantSplit`, nested tables, `tl2br`/`tr2bl` diagonal borders, cell rotation, `tblpPr`, `cnfStyle` banding, `gridBefore`/`gridAfter` | Patches `0010`, `0013` · `table.lua` |
| **Images, Drawings & Text Boxes** | `srcRect` crops, rotation/flip, DrawingML shapes/gradients/connectors, groups/canvases, linked text boxes, SmartArt, WordArt, VML | Patch `0014` · `drawing.lua` |
| **Native Charts → SVG** | Pure SVG rendering from `chartN.xml` (no Excel): bar/column, line/area, dual-axis combo, pie/doughnut, scatter/bubble | Patch `0015` · `chart.lua` |
| **Fields & Cross-References** | Dual-mode `reflow` / `preserve`: `TOC`, `STYLEREF`+`SEQ`, `REF`/`PAGEREF`, `INDEX`+`XE`, dirty fields, `DOCVARIABLE`, `IF`, `MERGEFIELD`, empty bookmarks | Patch `0016` · `fields.lua` |
| **Footnotes & Endnotes** | Section-scoped footnotes, `sectEnd`/`docEnd` endnotes, canonical labels (`①..⑤`, `i..iii`), bidirectional links, optional preview | Patch `0017` · `notes.lua`, `notes.js` |
| **Dual-Engine Math** | Native OMML + legacy OLE Equation 3.0 / MathType MTEF v3/v5 & WMF `AppsMFCC v1` → MathML + `x-tex` + SVG fallback | Patches `0006`, `0007` · `packages/legacy-math/` |
| **East Asian Typography** | `w:ruby` guides, selectable `EQ` enclosures & stacked text, *warichu* combined lines, *tate-chu-yoko*, `sideways-lr`, full-book `vertical-rl` | Patches `0018`, `0019` · `east-asian.lua`, `east-asian.css` |
| **I18n & Bidirectional Text** | `w:bidi` + `<span dir="ltr">` isolation, `w:bidiVisual` RTL tables, 3-slot BCP 47 `lang`, `w:cs`/`szCs`, `autoSpaceDE`/`DN`, Thai guard | Patch `0020` · `resolve.lua`, `table.lua` |
| **Metadata & Security** | `docProps/core.xml` → EPUB OPF metadata; prefix-independent XML (`w:`/`m:` URI matching); Zip/CFB/MTEF budget limits | Patches `0004`, `0016` · `preflight.mjs` |

<details>
<summary><strong>Expand Detailed Feature Breakdown (Every Supported OOXML Property)</strong></summary>

#### 1. Typography, Styles & Theme Colors
- **4-Slot Script Fonts**: Resolves `ascii`, `eastAsia`, `hAnsi`, and `cs` font slots per run based on script range and `w:hint`, plus theme font references (`majorHAnsi`, `minorEastAsia`, etc.).
- **Character Styling**: Half-point & named Chinese font sizes; 9+ underline styles (`single`, `double`, `thick`, `dotted`, `dash`, `wave`, etc.) with independent colors; single & double strikethrough; superscript/subscript and baseline shift (`w:position`); character spacing & horizontal scaling (`w:w`, guarded by `@supports` to prevent overlap); text highlight & character shading; character borders; East Asian emphasis marks (`w:em`); hidden text (`w:vanish`); `caps` / `smallCaps`; text effects (`shadow`, `outline`, `imprint`, `emboss`).
- **Cascade & Theme Math**: Full `docDefaults → paragraph style → basedOn chain → character style → direct rPr/pPr` inheritance with cycle detection, toggle property inversion (`bold`/`italic`/`caps` XOR), missing-parent style recovery (`0005`), and linear sRGB theme `tint`/`shade` transforms.
- **Font-Size Conservation**: Configurable `--docx-size-mode` (`relative` | `absolute` | `off`), `--docx-scale-profile` (`root-rem` | `container-em`), and `--docx-base-size` (`auto` or explicit e.g. `12pt`) so large cover titles never skew body scale.

#### 2. Paragraphs, Numbering, Sections & Complex Tables
- **Paragraph Layout**: Left/center/right/justify/distribute alignment; first-line, hanging, and left/right indents; single, 1.5x, multiple, exact, and at-least line spacing; spacing before/after & `contextualSpacing` collapse; left/center/right/decimal tab stops with dot/dash/underscore leaders (`docx-tab`); 5-side paragraph borders (with adjacent border merging) & shading; `keepNext`, `keepLines`, `widowControl`, `pageBreakBefore`; drop caps (`w:framePr`); CJK kinsoku & punctuation compression; `outlineLvl`.
- **Numbering & Lists**: Multi-level lists (`1 / 1.1 / 1.1.1`), Chinese numbering (`一、（一）1.（1）①`), heading-linked numbering, section continuation & `lvlOverride` restarts, legal numbering (`isLgl`), Symbol/Wingdings code mapping, and `numPicBullet` picture bullets injected into `MediaBag`.
- **Sections & Page Semantics**: Preserves section boundaries, explicit column/page breaks (`ColBrk`/`PageBrk`), multi-column reading order (cleanly reflowed), `<w:background>` document backgrounds, and header watermarks (emitted in flow order without obscuring text).
- **Complex Tables**: `gridSpan` and `vMerge` horizontal/vertical spans; repeating `<thead>` rows (`tblHeader`); `cantSplit` row protection; nested tables; diagonal cell borders (`tl2br` / `tr2bl`); cell padding, vertical alignment, and isolated wrappers for vertical/rotated cell text; fixed vs. auto column widths; floating tables (`tblpPr`); border conflict resolution, `tblLook`/`cnfStyle` banded rows/columns, and `gridBefore`/`gridAfter` span alignment.

#### 3. Drawings, Native Charts & Dual-Engine Math
- **Images, Shapes & Text Boxes**: Inline and wrapped floating images; 4-edge `srcRect` crops, rotation, and horizontal/vertical flip; DrawingML preset shapes, gradient fills, strokes, freeform paths, and connectors/arrowheads; grouped shapes & drawing canvases; text boxes and linked text boxes (`docx-txbx-p`); SmartArt text/node graphics; WordArt (`textPath` arch/wave/gradient); legacy VML shapes.
- **Native DrawingML Charts → Pure SVG**: Renders directly from `word/charts/chartN.xml` cached series and theme palettes (no Excel required): clustered/stacked/100%-stacked column & bar charts, marked line & area charts, dual-axis combo charts, pie & doughnut charts (`firstSliceAng`, `holeSize`, `explosion`, leader-line percentage labels), scatter & bubble charts (including `smooth="1"` curves), rotated axis titles, gridlines, legends, and data labels.
- **Dual-Engine Math**:
  - **OMML**: Full native conversion to MathML + `application/x-tex` annotations.
  - **Legacy Binary Math (`OLE Equation Editor 3.0` / `MathType MTEF v3 & v5` / `WMF AppsMFCC v1`)**: Reads CFB `Equation Native` and WMF comment chunks inside Haskell (`0006`/`0007`) and converts via patched `texmath 0.13.3.3` into structured MathML + LaTeX annotations. Unparseable objects fall back to self-contained SVG via WMF/EMF renderers (`rtf.js` / `emf-to-png`), or fail with exit code `5` under `--strict`.

#### 4. Fields, Cross-References, Notes & Metadata
- **Dual-Mode Field Engine (`--field-page-mode=reflow` default, or `preserve`)**:
  - `TOC`: Multi-level indentation & cross-chapter links; hides obsolete print page numbers/dot leaders in `reflow` mode (`\z` / `w:webHidden`) and avoids nested `<a>` tags.
  - `STYLEREF` + `SEQ` figure/table captions; clickable `REF` and `PAGEREF` cross-references.
  - `INDEX` + `XE`: Generates clickable `[1], [2]` back-links to `#docx-xe-N` anchors in `reflow` mode (or original page numbers in `preserve` mode).
  - External hyperlinks (`w:tooltip`), user-named empty bookmarks (insertion-point anchors), dirty-field fallbacks (`DATE`, `docProps`, `DOCVARIABLE`), inline/table `=` formulas, isolated nested `IF` branches, and `MERGEFIELD` pills.
- **Footnotes & Endnotes**: Section-scoped footnotes and `sectEnd` / `docEnd` endnotes preserving original number formats (`①..⑤`, `i..iii`, `IV`), bidirectional links, native popup compatibility (e.g., Apple Books), and optional offline hover/tap preview (`--note-preview` / `--no-note-preview`).
- **EPUB Metadata**: Extracts `docProps/core.xml` (`title`, `creator`, `language`, `subject`, `description`) into EPUB `content.opf`.

#### 5. East Asian Typography & Global Internationalization
- **East Asian Layout**: `w:ruby` phonetic guides with proportional `hps`/`hpsBaseText` scaling; `EQ` character enclosures (circle/square/triangle/diamond) and stacked text kept selectable and searchable without copy-paste line breaks; *warichu* combined lines with grapheme-cluster width estimation (`east-asian-width.lua`) and 5 scaled bracket types; *tate-chu-yoko* (`text-combine-upright`); left-rotated horizontal text (`sideways-lr` + fallback); vertical text boxes (`eaVert` / `vertical-ideographic`) and full-section/full-book `writing-mode: vertical-rl` with automatic OPF `page-progression-direction="rtl"`.
- **RTL & Complex Scripts**: 3-state `w:bidi` cascade + automatic `<span dir="ltr">` isolation for embedded Latin/numbers; `w:bidiVisual` RTL table column order with `w:start`/`w:end` logical borders; 3-slot BCP 47 `lang` propagation (`ascii`/`eastAsia`/`bidi`); `w:cs` complex-script fonts & `szCs` sizes; CSS `autoSpaceDE`/`autoSpaceDN`; justification guard for unspaced Southeast Asian scripts (e.g., Thai).

</details>

---

## Honest Scope & Limitations

- **Out of Scope**: Legacy binary `.doc` (**save as `.docx` in Microsoft Word first**), DOCX round-trip editing, VBA macro execution, live external mail-merge data sources, and live Excel recalculation (charts render from OOXML cached data or degrade with diagnostics).
- **Reflowable EPUB Exclusions**: Focuses on content, semantics, reading order, and styling; intentionally excludes print/editor-only properties such as physical paper size/orientation, gutter, fixed document grid, margin line numbers, cross-page footnote separator lines, and review collaboration UI.
- **Verification Notes**: See [`docs/support-matrix.md`](docs/support-matrix.md) and [`docs/docx 属性/`](docs/docx%20%E5%B1%9E%E6%80%A7/) reports for per-domain verification scope and `not-run` boundaries (`PERF-06` skips when `dist/pandoc.wasm` hash updates ahead of baseline refresh; external `epubcheck.jar` requires `EPUBCHECK_JAR`).

---

## Repository Map

- [`patches/`](patches/README.md) — Pandoc 3.13 source patch series (`0001–0020`) & `series` order
- [`filters/`](filters/docx-style.lua) — 19 Lua filter modules (`13,238` lines with CSS/JS)
- [`packages/cli/`](packages/cli/pandoc-plus.mjs) — `pandoc-plus` CLI, security preflight, and 3-stage pipeline
- [`packages/wasm-runner/`](packages/wasm-runner/pandoc-wasm-run.mjs) — `Wasmtime` runner enforcing `dist/manifest.json`
- [`packages/legacy-math/`](packages/legacy-math/resources.mjs) — WMF/EMF preview fallback & symbol mapping
- [`build-support/legacy-math/`](build-support/legacy-math/README.md) — Patched `texmath 0.13.3.3` & frozen GHC-WASI build inputs
- [`profiles/`](profiles/epub.yaml) — Built-in `epub`, `academic`, and `web` profiles & schema
- [`docs/`](docs/support-matrix.md) — Architecture, [How-To](docs/howto.md), [Legacy Math](docs/legacy-math.md), [Fields & Refs](docs/docx-fields-and-references.md), and domain audit reports
