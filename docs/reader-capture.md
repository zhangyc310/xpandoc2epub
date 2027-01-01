# Reader capture — wrap site and field mapping

Protocol: `docx-style-source` **1.0**. Extension: `docx_style_data` (default **off**).  
Reader does **not** emit CSS, em/rem, or a body base-size choice (C04).

Upstream wrap risks and insertion order: `docs/dev00-upstream-audit.md` §4.

## Wrap insertion point

Pipeline (unchanged until conversion):

```
archive → archiveToDocxWithWarnings          -- Parse.hs
            styles / numbering / theme via relationships
            document.xml → BodyPart / Run (rid stamped here)
       → docxToOutput / bodyPartToBlocks     -- Docx.hs
            parPartToInlines → runToInlines
```

**Site:** `runToInlines` in `src/Text/Pandoc/Readers/Docx.hs`, **after** `runStyleToTransform`:

```haskell
rPr <- resolveDependentRunStyle rs          -- semantic bold/italic/mark/…
ils <- smushInlines (map runElemToInlines runElems)
transform <- runStyleToTransform rPr
wrapSourceRun rs (transform ils)            -- only if Ext_docx_style_data
```

- Source Attr is taken from the **unflattened** `rs` (direct `rPr` only). Flattening under `Ext_styles` off still feeds `runStyleToTransform`, so existing Strong/Emph behaviour is unchanged.
- Outermost extra Span sits **outside** Emph/Strong/`custom-style`/`mark`. Combined `+styles` + `+docx_style_data` therefore double-wraps (source Span around `custom-style` Span). That is intended.
- Code runs (`Verbatim Char`) skip `runStyleToTransform`; they still get `wrapSourceRun`.
- Extension **off**: `wrapSourceRun` is identity; Meta is not touched. Semantic AST matches unpatched 3.11.

### Figure / caption exception

`bodyPartToBlocks (Captioned …)` matches `[Para im@[Image{}]]` to build a `Figure`. A Span around that Image would drop the figure.

`applySourceWrap` in `StyleData.hs`:

- If the inlines are a **single `Image`**, merge `docx-source-run` / `data-docx-*` onto the **Image Attr** (do not overwrite `width`/`height`).
- Otherwise `spanWith sourceAttr ils`.

Paragraph-level `Drawing` ParParts already become `Image` without going through `Run`, so caption pairing (`addCaptioned`, BodyPart-level) is untouched. Bookmark Spans (`class=anchor`) are not Runs and are not given source classes.

### Inherited-only runs

A `w:r` with no `w:rPr` still gets a Span: `rid` + `data-docx-part` + `data-docx-context` only. Direct rPr keys are omitted. Context Meta holds paragraph style / numbering / table flags for the resolver.

## Unique ids

Assigned in parse order (`ReaderState` counters), not conversion order:

| id | format | when |
| --- | --- | --- |
| run | `r000001` … | every `elemToRunStyleD` (instance runs) |
| context | `ctx000001` … | every paragraph (and a fallback if a run has no current context) |

Same XML order → same ids (C11: repeatable for the same input and engine version; not a forever-stable editing id).

## Run Attr (`class=docx-source-run`)

Only **direct** `rPr` on that run. Missing element → omit the key (resolver state `missing`). Explicit values are stored as original literals (half-points stay `"24"`, not 12pt).

| Attr key | OOXML | notes |
| --- | --- | --- |
| `data-docx-rid` | — | always |
| `data-docx-part` | — | `document` / `footnote` / `endnote` / `comment` |
| `data-docx-context` | — | always; indexes Meta `contexts` |
| `data-docx-font-ascii` | `w:rFonts/@w:ascii` | four slots, not one `font-family` |
| `data-docx-font-hAnsi` | `@w:hAnsi` | |
| `data-docx-font-eastAsia` | `@w:eastAsia` | |
| `data-docx-font-cs` | `@w:cs` | |
| `data-docx-font-ascii-theme` | `@w:asciiTheme` | `ST_Theme` token, not a face |
| `data-docx-font-hAnsi-theme` | `@w:hAnsiTheme` | |
| `data-docx-font-eastAsia-theme` | `@w:eastAsiaTheme` | |
| `data-docx-font-cs-theme` | `@w:cstheme` | |
| `data-docx-font-hint` | `@w:hint` | |
| `data-docx-lang` | `w:lang/@w:val` | |
| `data-docx-lang-eastAsia` | `@w:eastAsia` | |
| `data-docx-lang-bidi` | `@w:bidi` | |
| `data-docx-size-hp` | `w:sz/@w:val` | original literal; unit = half-points |
| `data-docx-size-cs-hp` | `w:szCs/@w:val` | independent of `sz` |
| `data-docx-color` | `w:color/@w:val` | including explicit `auto` |
| `data-docx-color-auto` | `@w:val="auto"` | `"true"`; distinct from missing |
| `data-docx-theme-color` | `@w:themeColor` | |
| `data-docx-theme-tint` | `@w:themeTint` | `ST_UcharHexNumber` literal |
| `data-docx-theme-shade` | `@w:themeShade` | |
| `data-docx-highlight` | `w:highlight/@w:val` | omit if missing; `"none"` is explicit clear |
| `data-docx-shd-val` | `w:shd/@w:val` | patterned vals kept, not interpreted |
| `data-docx-shd-fill` | `@w:fill` | |
| `data-docx-shd-color` | `@w:color` | |
| `data-docx-shd-theme-fill` | `@w:themeFill` | |
| `data-docx-shd-theme-fill-tint` | `@w:themeFillTint` | |
| `data-docx-shd-theme-fill-shade` | `@w:themeFillShade` | |
| `data-docx-shd-theme-color` | `@w:themeColor` | |
| `data-docx-shd-theme-tint` | `@w:themeTint` | |
| `data-docx-shd-theme-shade` | `@w:themeShade` | |
| `data-docx-rstyle` | `w:rStyle/@w:val` | raw id, even if unresolved |

Existing `RunStyle` flags (`b`/`i`/`strike`/`u`/`vertAlign`/`rtl`/`cs`) stay on the Haskell record and continue to drive Emph/Strong/etc. They are **not** duplicated as `data-docx-*`.

## Document Meta (`docx-style-source`)

Written **last** in `bodyToOutput` via `installStyleSourceMeta` (CAP-14). A pre-existing key is replaced; `conflict: true` is recorded. App-level `docMeta <> optMetadata` is left-biased, so CLI `-M` cannot overwrite the reader key. `--metadata-file` is left-biased the other way (`file <> doc`); Wrapper must not forward a forged `docx-style-source` file.

| Meta path | source |
| --- | --- |
| `protocol` | `"docx-style-source"` |
| `version` | `"1.0"` |
| `engine.extension` | `"docx_style_data"` |
| `doc-defaults.rPr` | `styles.xml` `docDefaults/rPrDefault/rPr` |
| `styles[]` | every `w:style`: `id`, `name`, `type`, `basedOn`, `linked`, style `rPr`, `tblStylePr[]` |
| `theme.part` | relationship `officeDocument/relationships/theme` (not assumed `theme1.xml`) |
| `theme.color-scheme[]` | DrawingML `clrScheme` slots (`srgb` / `sys` / `lastClr`) |
| `theme.font-scheme` | `majorFont` / `minorFont` latin/ea/cs + script typefaces |
| `settings.themeFontLang` | `settings.xml` `w:themeFontLang` |
| `settings.clrSchemeMapping` | `w:clrSchemeMapping` |
| `numbering.levels[]` | `abstractNum/lvl/rPr` **only** — numbering glyph, not body text |
| `contexts.<ctxId>` | paragraph style id, `numId`/`ilvl`/`abstractNumId`, table flags |
| `contexts.<ctxId>.table` | style, `tblLook` val + first/last row/col + noHBand/noVBand, original `gridCol/@w`, row/col, `gridSpan`, `cnfStyle` |

`pPr/rPr` (paragraph mark) is **not** copied onto body runs. Table conditionals are recorded so the Lua resolver can apply ISO/Word order; the Reader does not pick a winner.

## Namespaces

New capture walks use URI matchers in `Text.Pandoc.Readers.OOXML.Shared` (`isWmlElem` / `findWmlChild` / `findWmlAttr`, DrawingML twins). They accept transitional `schemas.openxmlformats.org/.../2006/...` and strict `purl.oclc.org/ooxml/...`. They do **not** require the prefix to be `w` or `a`.

Body structure (`w:p` / `w:r` / …) still uses the existing `isElem ns "w"` helpers. Those already compare **URI** once prefix `w` is bound on the element (QName equality ignores prefix when both URIs are present). Remapping prefixes **and** dropping `xmlns:w` remains an upstream limitation for structure parse; extra rPr fields still use URI fallback once a parent is in hand.

## Modules

| module | role |
| --- | --- |
| `Text.Pandoc.Extensions` | `Ext_docx_style_data`; `getAll "docx"` allow-list |
| `Text.Pandoc.Readers.Docx.StyleData` | Attr/Meta encoding; theme/styles/numbering extract |
| `Text.Pandoc.Readers.Docx.Parse.Styles` | `RunStyle` source fields |
| `Text.Pandoc.Readers.Docx.Parse` | rid/context stamping, table look/cnf, `Docx` carries `StyleSourceDoc` |
| `Text.Pandoc.Readers.Docx` | wrap + last Meta write |
| `pandoc.cabal` `other-modules` | `Text.Pandoc.Readers.Docx.StyleData` |

`pandoc-types` is not modified (C02).
