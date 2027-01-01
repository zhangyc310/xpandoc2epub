# Upstream audit — Pandoc 3.11 (DOCX Reader / extensions / WASM)

Status: research only. No patches applied. Pandoc was **not** cloned into this workspace.

Taskbook reference: `pandoc_style_taskbook_v2.md` (protocol `docx-style-source` 1.0, extension `docx_style_data`, no `pandoc-types` change).

---

## 1. Pandoc 3.11 full commit SHA

Tag `3.11` is a **lightweight tag** (GitHub `object.type` is `"commit"`, not `"tag"`). No annotated-tag peel is required.

| Item | Value |
| --- | --- |
| Tag | `3.11` |
| Object type | `commit` |
| **Full SHA** | **`b913622e1ff87c69ab8b1a606577122e220925cd`** |
| Author date | 2026-08-29T00:30:55Z |
| Message | `circleci release build for wasm: top-level directory in zip.` |
| Parent | `dfd654cf36aa5694672e5672a089022713545f9a` |
| Tree | `0519a347c7993120d1798e31cd8a3d42e66604dd` |

Sources:

- https://api.github.com/repos/jgm/pandoc/git/refs/tags/3.11
- https://api.github.com/repos/jgm/pandoc/git/commits/b913622e1ff87c69ab8b1a606577122e220925cd
- https://github.com/jgm/pandoc/commit/b913622e1ff87c69ab8b1a606577122e220925cd

Snippet from the ref API:

```json
"object": {
  "sha": "b913622e1ff87c69ab8b1a606577122e220925cd",
  "type": "commit",
  "url": "https://api.github.com/repos/jgm/pandoc/git/commits/b913622e1ff87c69ab8b1a606577122e220925cd"
}
```

Lock later patches to this SHA, not merely the name `3.11`.

---

## 2. File map (path → role → patch relevance)

Directory listing: https://api.github.com/repos/jgm/pandoc/contents/src/Text/Pandoc/Readers/Docx?ref=3.11  
Parse subdirectory: https://api.github.com/repos/jgm/pandoc/contents/src/Text/Pandoc/Readers/Docx/Parse?ref=3.11

There is **no** `Types.hs` under `Readers/Docx/`. Types live in `Parse.hs` and `Parse/Styles.hs`.

| Path | Role | Patch? |
| --- | --- | --- |
| `src/Text/Pandoc/Extensions.hs` | `Extension` ADT, `readExtension`/`showExtension`, `getDefaultExtensions`, `getAllExtensions`. Format whitelist for `docx`. | **yes** — add `Ext_docx_style_data`; whitelist it for `docx`; do **not** default-enable |
| `src/Text/Pandoc/Options.hs` | `isEnabled ext opts = ext \`extensionEnabled\` getExtensions opts` | no (call site only) |
| `src/Text/Pandoc/Format.hs` | `.docx` → `defFlavor "docx"`; flavored-format validation uses `getAllExtensions` | no unless flavor plumbing changes |
| `src/Text/Pandoc/Readers/Docx.hs` | Zip → `readDocx`; run/paragraph → Pandoc inlines/blocks; `runStyleToTransform`; headings, captions, track changes | **yes** — gate wrap + Meta dump with `isEnabled Ext_docx_style_data` |
| `src/Text/Pandoc/Readers/Docx/Parse.hs` | OOXML → internal `BodyPart`/`Run`/`ParPart`; heading/list/caption classification; `elemToRun`; `leftBiasedMergeRunStyle` | **yes** — extra rPr parse; keep classification order |
| `src/Text/Pandoc/Readers/Docx/Parse/Styles.hs` | `RunStyle` / `ParStyle` / `CharStyle`; `elemToRunStyle`; `basedOn` tree | **yes** — extend `RunStyle` (pandoc-internal, not pandoc-types) |
| `src/Text/Pandoc/Readers/Docx/Combine.hs` | `smushInlines` / `combineInlines`; Span is an `AttrModifier` | **yes** to review; avoid unless merge must be taught about source spans |
| `src/Text/Pandoc/Readers/Docx/Fields.hs` | `instText` field parse (`HYPERLINK`, `XE`, CSL/EndNote, …) | no |
| `src/Text/Pandoc/Readers/Docx/Lists.hs` | Flat `list-item` Divs → nested lists / definition lists | no (structure already decided) |
| `src/Text/Pandoc/Readers/Docx/Symbols.hs` | `w:sym` / Symbol / Wingdings remap; `rFonts` ascii/hAnsi used only as symbol font | no for capture; do not confuse with body fonts |
| `src/Text/Pandoc/Readers/Docx/Util.hs` | Re-exports OOXML XML helpers | maybe (if capture reuses `findChildByName`) |
| `src/Text/Pandoc/Readers/OOXML/Shared.hs` | Shared OOXML name/attr helpers | maybe |
| **new** `src/Text/Pandoc/Readers/Docx/StyleData.hs` (proposed) | Isolated Attr/Meta encoding, provenance strings, rid/context ids | **yes** — preferred capture module |
| `pandoc.cabal` | `other-modules` lists Docx.* | **yes** if a new module is added |
| `Makefile` (`pandoc.wasm`) | `wasm32-wasi-cabal build pandoc-cli` + optional `wasm-opt -Oz` | **yes** to follow, not rewrite |
| `cabal.project` | wasm32 flags: `-http`, `+lua`, extra git packages + `wasm/patches` | **yes** to keep; do not drop Lua EH flags |
| `pandoc-cli/pandoc-cli.cabal` | `flag lua` default True; wasm `+lua -repl -server` via `cabal.project` | no unless flag wiring breaks |
| `wasm/patches/*.patch` | conduit-extra, lua, memory, splitmix, streaming-commons, xml-conduit | no unless upstream package tags move |
| `wasm/Makefile`, `wasm/pandoc.js` | browser site packaging, not WASI runner | no for local WASI tests |
| `pandoc-types` (external) | `Pandoc` / `Inline` / `Block` / `Attr` / `Meta` | **no** — C02 |

---

## 3. Extension registration recipe (`Ext_docx_style_data`)

`Extension` lives in **pandoc** (`Text.Pandoc.Extensions`), **not** in `pandoc-types`. Adding a constructor does not violate C02.

### 3.1 How extensions are registered

1. Add a constructor on `data Extension` (Show/Read derive `Ext_<name>`).
2. Human name is `showExtension` = drop the `Ext_` prefix.
3. CLI `-f docx+foo` is parsed by `readExtension`:

```haskell
readExtension :: String -> Extension
readExtension "lhs" = Ext_literate_haskell
readExtension name =
  case readMaybe ("Ext_" ++ name) of
    Just ext -> ext
    Nothing -> CustomExtension (T.pack name)
```

4. **Validity** is `getAllExtensions format`. Unknown constructors that fall through to `CustomExtension` are **rejected** unless they appear in that set.
5. Reader code gates with `isEnabled Ext_… opts`.

Nearby constructors (docx / styles):

```haskell
    | Ext_styles              -- ^ Read styles that pandoc doesn't know
    | Ext_tagging             -- ^ Output optimized for PDF tagging
```

`docx` allow-list (3.11):

```haskell
  getAll "docx"            = autoIdExtensions <> extensionsFromList
    [ Ext_empty_paragraphs
    , Ext_native_numbering
    , Ext_styles
    , Ext_citations
    ]
```

`getDefaultExtensions` has **no** `"docx"` clause; it hits:

```haskell
getDefaultExtensions _                 = extensionsFromList
                                          [Ext_auto_identifiers]
```

So `styles` is **opt-in**, not default. Copy that for `docx_style_data`.

Existing reader use of `Ext_styles` (must not be reused as a substitute):

```haskell
      if isEnabled Ext_styles opts
        then return rPr
        else leftBiasedMergeRunStyle rPr <$> resolveDependentRunStyle (cStyleData s)
```

and

```haskell
        | styles, Just s <- rParentStyle rPr =
             spanWith (extraAttr s) . go rPr{rParentStyle = Nothing}
```

`extraAttr` only emits `custom-style`:

```haskell
extraAttr s = ("", [], [("custom-style", fromStyleName $ getStyleName s)])
```

### 3.2 Concrete identifiers to copy

| Piece | Identifier |
| --- | --- |
| Constructor | `Ext_docx_style_data` |
| CLI / format string | `docx_style_data` → `-f docx+docx_style_data` |
| Comment (mirror `Ext_styles`) | `-- ^ Capture DOCX source style data on Attr/Meta` |
| Default | **off** — do not add to `getDefaultExtensions` |
| Allow-list | add to `getAll "docx"` next to `Ext_styles` |
| Gate | `isEnabled Ext_docx_style_data opts` (`Text.Pandoc.Options`) |
| Do **not** use | `CustomExtension "docx_style_data"` (fails `getAll` unless also listed; `readExtension` would only produce Custom if the constructor is missing) |

Alphabetically the constructor sits near `Ext_definition_lists` / `Ext_east_asian_line_breaks`. Existing style-adjacent name is `Ext_styles`.

Do **not** put this in `pandoc-types`.

---

## 4. DOCX Reader module structure and wrap risks

Source: https://raw.githubusercontent.com/jgm/pandoc/3.11/src/Text/Pandoc/Readers/Docx.hs  
Parse: https://raw.githubusercontent.com/jgm/pandoc/3.11/src/Text/Pandoc/Readers/Docx/Parse.hs

### 4.1 Pipeline (order matters)

```
bytes
  → Zip archive
  → archiveToDocxWithWarnings          -- Parse.hs
       styles.xml → CharStyle / ParStyle (basedOn tree)
       document.xml → BodyPart list
         elemToBodyPart: Heading | ListItem | Paragraph | Tbl | …
         addCaptioned / splitMixedParagraphs   -- caption pairing
  → docxToOutput / bodyPartToBlocks    -- Docx.hs
       parPartToInlines → runToInlines
       runStyleToTransform (Emph/Strong/Span/mark/…)
       smushInlines (Combine.hs)
       makeHeaderAnchor
       toCaptioned (figure/table Caption)
  → listsToBullets / definitions
```

Internal types:

```haskell
data BodyPart = Paragraph ParagraphStyle [ParPart]
              | Heading Int ParaStyleName ParagraphStyle T.Text T.Text (Maybe Level) [ParPart]
              | ListItem …
              | Tbl …
              | Captioned ParagraphStyle [ParPart] BodyPart
              | HRule

data ParPart = PlainRun Run | ChangedRuns … | BookMark … | Drawing … | Field … | …

data Run = Run RunStyle [RunElem]
         | Footnote [BodyPart] | Endnote [BodyPart]
         | InlineDrawing … | InlineChart | InlineDiagram
```

Runs are created in `elemToRun`:

```haskell
  | isElem ns "w" "r" element = do
    runElems <- elemToRunElems ns element
    runStyle <- elemToRunStyleD ns element
    return [Run runStyle runElems]
```

Inlines are created in `runToInlines`:

```haskell
runToInlines (Run rs runElems)
  | maybe False isCodeCharStyle $ rParentStyle rs = do
      … code $ T.concat $ map runElemToText runElems …
  | otherwise = do
      rPr <- resolveDependentRunStyle rs
      let ils = smushInlines (map runElemToInlines runElems)
      transform <- runStyleToTransform rPr
      return $ transform ils
```

`runStyleToTransform` already wraps Spans for: kept char-style names, `Ext_styles` `custom-style`, highlight→`class=mark`, RTL `dir`, plus Emph/Strong/SmallCaps/Strikeout/Sup/Sub/Underline.

### 4.2 Heading detection — wrapping runs does **not** change it

Heading is decided in **Parse.hs** from paragraph style `headingLev` (`pHeading`), before any Pandoc `Span`:

```haskell
pHeading :: ParagraphStyle -> Maybe (ParaStyleName, Int)
pHeading = getParStyleField headingLev . pStyle
```

`getHeaderLevel` matches style **name** `heading N` (case-insensitive), not inlines.

`bodyPartToBlocks (Heading n …)` then builds `headerWith` and `makeHeaderAnchor`. Wrapping runs inside the header only affects header **inlines** and possibly auto-ids (see below).

### 4.3 Caption pairing — BodyPart-level is safe; figure heuristic is not

Caption association is also pre-inline, in `addCaptioned`:

```haskell
addCaptioned (Paragraph parstyle parparts : x : xs)
  | hasCaptionStyle parstyle
  , isCaptionable x
    = Captioned parstyle parparts x : addCaptioned xs
```

`isCaptionable` is `Paragraph _ [Drawing{}]` or `Tbl{}`. Run wrapping in Docx.hs cannot change that.

**Risk after conversion** in `bodyPartToBlocks (Captioned …)`:

```haskell
        [Para im@[Image{}]]
          -> singleton $ Figure attr' capt [Plain im]
```

If capture wraps the image in `Span ("docx-source-run") [Image …]`, this pattern **fails** and the figure is not formed. Same for a lone Image nested under extra Divs (already handled) but **not** extra Spans.

### 4.4 Adjacent-string / formatting merge — wrapping **does** change it

`smushInlines` (`Combine.hs`) peels modifiers including:

```haskell
    Span attr lst     -> Just (AttrModifier spanWith attr, lst)
```

Shared modifiers are intersected (`Eq` on `Modifier` compares `f attr mempty`). **Distinct source Attr** (unique `data-docx-rid`, different size/color) means:

- adjacent `Str` will **not** merge
- shared `Strong`/`Emph` across two runs will **not** nest into one wrapper
- `Ext_styles` `custom-style` spans already behave this way when attrs differ

Taskbook invariant is:

```text
erase_source_annotations(enhanced_read(docx))
    ≡ semantic_normalize(upstream_read(docx))
```

So extra splits are acceptable **if** tests strip project Attr and re-smush. Do not “fix” this by teaching Combine to ignore source spans unless tests prove it is required.

### 4.5 Other wrap hazards

| Site | What happens |
| --- | --- |
| `isAnchorSpan (Span (_, ["anchor"], []) _)` | Exact class list. Outer source Span around an empty anchor span, or extra classes on the anchor, breaks `makeHeaderAnchor` rewrite. |
| `uniqueIdent exts ils used` | Uses `inlineListToIdentifier` / stringify of header inlines. Extra Spans usually **do not** change text, so auto-ids should stay stable; still regression-test. |
| Code runs (`Verbatim Char`) | Bypass `runStyleToTransform`; emit `Code`. Wrapping must be explicit if source fonts on code are in scope. |
| Hyperlink children | `InternalHyperLink` / `ExternalHyperLink` already wrap `link`; inner run Spans are OK if they stay **inside** the link. Do not wrap the `Link` itself in a way that splits the target. |
| Track-changes Spans | `insertion` / `deletion` / `comment-*` already use Span. Nest source Span inside those, or compose Attr carefully. |
| `trimSps` | Only Space/SoftBreak/LineBreak. Source Spans around whitespace can prevent paragraph trim. |
| Empty `rPr` | `elemToRunStyleD` → `defaultRunStyle`. Taskbook still requires a run Span (inherited-only). |

### 4.6 Safe insertion points for a capture module

Preferred (small, isolated):

1. **New** `Text.Pandoc.Readers.Docx.StyleData`  
   Encode `Attr` (`docx-source-run`, `data-docx-*`) and document `Meta` (`docx-style-source` protocol). No Writer knowledge. List it in `pandoc.cabal` `other-modules`.
2. **`Parse/Styles.hs` `RunStyle` + `elemToRunStyle`**  
   Capture raw rPr fields (fonts, sz, color, shd, …). Keep existing Bool/highlight/underline fields. Update `defaultRunStyle` and `leftBiasedMergeRunStyle` in `Parse.hs` in the **same** commit (record completeness).
3. **`elemToRunStyleD` / `elemToRun`**  
   Optional rid / XML path / part name while the Element is still in hand. Do **not** move heading/caption classification.
4. **`runToInlines` after `transform ils`**  
   `if isEnabled Ext_docx_style_data opts then spanWith sourceAttr ils' else ils'`.  
   Outermost extra Span after semantic Emph/Strong keeps those constructors intact.
5. **`docxToOutput` / Meta**  
   Once per document: docDefaults, style graph, theme, settings. Not per Span.

Avoid:

- Wrapping **before** `addCaptioned` / `pHeading` (unnecessary; those are BodyPart).
- Wrapping **after** `smushInlines` at paragraph level (loses per-run identity).
- Putting CSS or em/rem in the Reader (C04).
- Using `Ext_styles` as the capture switch.

---

## 5. `RunStyle` inventory vs taskbook

Source: https://raw.githubusercontent.com/jgm/pandoc/3.11/src/Text/Pandoc/Readers/Docx/Parse/Styles.hs

### 5.1 Current fields (complete)

```haskell
data RunStyle = RunStyle { isBold       :: Maybe Bool
                         , isBoldCTL    :: Maybe Bool
                         , isItalic     :: Maybe Bool
                         , isItalicCTL  :: Maybe Bool
                         , isSmallCaps  :: Maybe Bool
                         , isStrike     :: Maybe Bool
                         , isRTL        :: Maybe Bool
                         , isForceCTL   :: Maybe Bool
                         , rHighlight   :: Maybe Text
                         , rVertAlign   :: Maybe VertAlign
                         , rUnderline   :: Maybe Text
                         , rParentStyle :: Maybe CharStyle
                         }
```

Parsed in `elemToRunStyle` from `w:rPr`: `b`, `bCs`, `i`, `iCs`, `smallCaps`, `strike`, `rtl`, `cs`, `highlight/@val`, `vertAlign/@val`, `u/@val`, plus parent `CharStyle`.

**Not on `RunStyle`:** font family, `sz`/`szCs`, color, shading, language, theme refs, eastAsia, hint.

`rFonts` appears only in `elemToRunElems` for **symbol font remapping** (`ascii` / `hAnsi` → `textToFont`), then discarded:

```haskell
        let font = do
                     fontElem <- findElement (qualName "rFonts") element
                     foldr ((<|>) . (flip findAttr fontElem . qualName))
                          Nothing ["ascii", "hAnsi"]
                       >>= textToFont
        local (setFont font) (mapD (elemToRunElem ns) (elChildren element))
```

No `theme`, `themeColor`, `w:color`, `w:sz`, `w:shd` matches in `Parse.hs`.

### 5.2 Taskbook P0 vs upstream

| Taskbook group | Needed | Upstream 3.11 | Gap |
| --- | --- | --- | --- |
| rid / part / XML path | yes | no | **missing** |
| font ascii / hAnsi / eastAsia / cs | yes | not stored (ascii/hAnsi only for symbols) | **missing** |
| font theme / hint / lang | yes | no | **missing** |
| `sz` / `szCs` half-points | yes | no | **missing** |
| color val / themeColor / tint / shade / auto | yes | no | **missing** |
| highlight value / none / missing | partial | `rHighlight :: Maybe Text` (`Nothing` vs `"none"` is distinguishable if `"none"` is stored) | **partial** — no theme highlight |
| shading val/fill/color/theme | yes | no | **missing** |
| char style id | partial | `rParentStyle` → `cStyleId` / `cStyleName` | **partial** — present on parent CharStyle, not as a raw rStyle id when unresolved |
| paragraph / table / numbering context ids | yes | paragraph styles exist separately; table conditional rPr not on run | **missing** on run |
| bold/italic/strike/underline/vertAlign/RTL | already mapped to AST | present | keep; not the capture goal |
| theme.xml / docDefaults | document Meta | **not parsed** | **missing** |

### 5.3 `ParStyle` / `CharStyle` / `basedOn`

```haskell
data CharStyle = CharStyle { cStyleId   :: CharStyleId
                           , cStyleName :: CharStyleName
                           , cStyleData :: RunStyle
                           }

data ParStyle = ParStyle { headingLev    :: Maybe (ParaStyleName, Int)
                         , indent        :: Maybe ParIndentation
                         , numInfo       :: Maybe (T.Text, T.Text)
                         , psParentStyle :: Maybe ParStyle
                         , pStyleName    :: ParaStyleName
                         , pStyleId      :: ParaStyleId
                         }
```

- **CharStyle** carries a `RunStyle` (same incomplete fields).
- **ParStyle does not store rPr** (no paragraph-mark fonts/size/color). Taskbook wants style-definition rPr in document context; that is new.
- **basedOn**: `buildBasedOnList` walks `w:basedOn/@w:val` and attaches `parentStyle` (`rParentStyle` / `psParentStyle`). Root styles are those with no `basedOn`.
- **linked** styles: not modeled.
- **docDefaults**: not parsed (`archiveToStyles'` only maps `w:style` elements).
- Names are case-insensitive (`CIString`).

`HasParentStyle`:

```haskell
instance HasParentStyle CharStyle where
  getParentStyle = rParentStyle . cStyleData
instance HasParentStyle ParStyle where
  getParentStyle = psParentStyle
```

`leftBiasedMergeRunStyle` ORs each `Maybe` from child then parent; `rParentStyle` stays the child's. Any new fields **must** be added here or inheritance flattening under `Ext_styles` off will drop them.

---

## 6. WASM make target recipe and caveats

### 6.1 `make pandoc.wasm`

https://raw.githubusercontent.com/jgm/pandoc/3.11/Makefile

```make
OPTIMIZE_WASM?=1

pandoc.wasm: ## build pandoc.wasm
	-rm $@
	wasm32-wasi-cabal update
	wasm32-wasi-cabal build pandoc-cli
ifeq ($(OPTIMIZE_WASM),1)
	echo "Optimizing (this may take a long time, to avoid, set OPTIMIZE_WASM=0)..."
	wasm-opt -Oz $$(wasm32-wasi-cabal list-bin pandoc-cli | tail -1) -o $@
else
	echo "Copying unoptimized pandoc.wasm..."
	cp "$$(wasm32-wasi-cabal list-bin pandoc-cli | tail -1)" "$@"
endif
```

Caveats:

- Default `OPTIMIZE_WASM=1` runs `wasm-opt -Oz` (slow; can change EH/sections). For bisecting Wasmtime vs JS, build once with `OPTIMIZE_WASM=0` and compare.
- `wasm32-wasi-cabal list-bin pandoc-cli | tail -1` is the binary path.
- Root `CABALOPTS` is for native (`-fhttp`); wasm uses `cabal.project` `if arch(wasm32)`.

### 6.2 `cabal.project` wasm32 block

https://raw.githubusercontent.com/jgm/pandoc/3.11/cabal.project

Native (top):

```cabal
package pandoc
  flags: +embed_data_files +http
```

Wasm:

```cabal
if arch(wasm32)
  tests: False
  package pandoc
    flags: +embed_data_files -http
  package pandoc-cli
    flags: +lua -repl -server
    ld-options: -lwasi-emulated-process-clocks -lwasi-emulated-signal -lsetjmp
  package lua
    flags: +cross-compile
    ghc-options: -optc-mllvm
                 -optc-wasm-enable-sjlj
                 -optc-mllvm
                 -optc-wasm-use-legacy-eh=false
                 -optc-D_WASI_EMULATED_PROCESS_CLOCKS
                 …
```

`source-repository-package` pins (wasm only):

| Package | Git tag |
| --- | --- |
| conduit-extra | `6b98f070fea09a3bf0a5d0897a2e27e3aa91c8fe` |
| ram (memory) | `6e49475ae7b4b3545923407388690234d838dc45` |
| streaming-commons | `v0.2.3.1` |
| xml-conduit | `xml-conduit/1.10.1.0` |
| splitmix | `v0.1.3.2` |
| lua (hslua) | **`lua-2.3.4`** |

### 6.3 Native CLI vs WASM Lua

| | Native CLI | WASM (`arch(wasm32)`) |
| --- | --- | --- |
| Lua | `pandoc-cli` `flag lua` **default True** | **`flags: +lua`** explicit |
| HTTP | `+http` | **`-http`** |
| server / repl | default True | **`-server -repl`** |
| Lua in 3.11 wasm | **enabled in cabal.project** | same source, Lua compiled in |

**Lua is enabled in the 3.11 wasm build.** Do not drop `+lua` when reproducing.

Unverified until we actually run a 3.11 `pandoc.wasm --version` (issue #11787’s 3.10.1 snippet printed `Features: -lua` while also saying `Scripting engine: Lua 5.4`; treat that as a 3.10.1 artifact quirk, not 3.11 cabal intent).

---

## 7. GitHub issue #11787 — Wasmtime vs JS exception handling

https://github.com/jgm/pandoc/issues/11787  
State: **closed** (completed) 2026-08-05. Label: `bug`.  
3.11 tag is **after** the close date (2026-08-29), so the restored cabal flags above are the 3.11 surface.

### Symptom

Released `pandoc.wasm` ran in **Bun/JS**, failed in **Wasmtime**:

```text
Invalid input WebAssembly code at offset 21608869: legacy_exceptions feature required for try instruction
```

Cause: commit `9c20cebb6df8eab7a745ea0a6353076bc5ea2d79` removed Lua’s `-optc-wasm-use-legacy-eh=false`, so Lua was compiled with **legacy** EH. JS engines accept legacy EH; current Wasmtime does not (or only with extra flags).

### What landed / version pins mentioned

| Pin / flag | Where |
| --- | --- |
| Restore **both** `-optc-mllvm` **and** `-optc-wasm-use-legacy-eh=false` (order: `-mllvm` then the LLVM option) | Reporter CI; now in 3.11 `cabal.project` |
| `-optc-mllvm` / `-optc-wasm-enable-sjlj` as a **separate** pair (sjlj is a Clang frontend option; must not be swallowed as an `-mllvm` argument) | 3.11 `cabal.project` uses two `-optc-mllvm` lines |
| `lua-2.3.4` | `cabal.project` source-repository-package |
| `wasm32-wasi-clang` **21.1.8-wasi-sdk** (llvm-project `abacb164…`) | jgm comment while probing `clang --help` |
| **Wasmtime 47.0.3** | reporter: works **without** extra flags after the non-legacy build |
| **Wasmtime 46.0.1** | needs `wasmtime -W exceptions=y` |
| Older Wasmtime + standardized EH | `exceptions proposal not enabled` — use `-W exceptions=y` |
| `wasmtime compile` → ~450 MB `.cwasm`; run with `--allow-precompiled` | reporter |
| WASI FS | `--dir / --env PWD` or `--dir .` |

jgm closed with: “All seems to work now with `-W exceptions=y`.”

### Project implication

Local WASI tests must pin **GHC/WASI SDK + lua 2.3.4 flags + wasm-opt + Wasmtime (or equivalent)**. Do not assume “it runs in the browser ⇒ it runs in Wasmtime”. Keep the 3.11 `package lua` `ghc-options` block intact.

---

## 8. Risks for wrapping runs (heading / caption / merge)

| Risk | Severity | Why | Mitigation |
| --- | --- | --- | --- |
| Heading not detected | **low** | `pHeading` uses style name in Parse, before inlines | Keep capture in Docx.hs / StyleData; do not retag BodyPart |
| Header auto-id drift | **low–med** | `uniqueIdent` stringifies inlines | Regression on Heading samples; keep Span wrappers around text, not extra visible text |
| Bookmark / header id map | **med** | `isAnchorSpan` requires `classes == ["anchor"]` and empty kvs | Put source Attr on text runs, never on the empty bookmark Span |
| Caption **pairing** | **low** | `addCaptioned` is BodyPart | Do not wrap at Parse BodyPart list |
| Caption **figure** promotion | **high** | `toCaptioned` matches `[Para [Image{}]]` only | Do not wrap a lone Image; or extend the pattern to `Para [Span _ [Image{}]]` if tests fail |
| `smushInlines` split | **expected** | unique Span Attr blocks merge | Accept; `erase_source_annotations` + re-smush in tests |
| Shared Emph/Strong nesting | **expected** | same Combine intersect | Same |
| Code / math / notes | **med** | different `Run` constructors | Do not paint MathML internals; optional wrap of code |
| Volume | **med** | every run including default rPr | Dedup context in Meta; measure Span count |

---

## 9. Unlocked / still-unknown

- Actual `pandoc.wasm --version` feature string for **this** SHA (Lua `+`/`-`) — not executed here.
- Exact GHC / wasi-sdk / `wasm-opt` versions used for the **3.11 GitHub release asset** (issue mentions clang 21.1.8-wasi-sdk during development; release CI may differ).
- Whether `wasm-opt -Oz` on 3.11 reintroduces Wasmtime-incompatible sections.
- `hasCaptionStyle` / caption style name list (not fully quoted; pairing itself is BodyPart-level).
- How `w:pPr/rPr` (paragraph mark) is currently ignored — confirmed unused on `ParStyle`, but full pPr dump not inventoried.
- Theme part relationship (`theme/theme1.xml` vs others) — **zero** `theme` hits in `Parse.hs`; OOXML Shared not fully audited.
- Table conditional formatting / numbering lvl rPr — not on `RunStyle`; table look only `firstRowFormatting :: Bool`.
- Whether `Ext_styles` + `Ext_docx_style_data` together double-wrap `custom-style` and source Spans (likely yes; tests must cover).
- `pandoc-types` version bundled with 3.11 (unused if we only use Attr/Meta).
- Browser `wasm/index.js` runner vs WASI argv — out of scope for local WASI harness, but the same `.wasm` file is the release artifact.

---

## 10. Sources (URLs)

- Tag ref: https://api.github.com/repos/jgm/pandoc/git/refs/tags/3.11
- Commit: https://api.github.com/repos/jgm/pandoc/git/commits/b913622e1ff87c69ab8b1a606577122e220925cd
- Extensions.hs: https://raw.githubusercontent.com/jgm/pandoc/3.11/src/Text/Pandoc/Extensions.hs
- Docx.hs: https://raw.githubusercontent.com/jgm/pandoc/3.11/src/Text/Pandoc/Readers/Docx.hs
- Parse.hs: https://raw.githubusercontent.com/jgm/pandoc/3.11/src/Text/Pandoc/Readers/Docx/Parse.hs
- Styles.hs: https://raw.githubusercontent.com/jgm/pandoc/3.11/src/Text/Pandoc/Readers/Docx/Parse/Styles.hs
- Combine.hs: https://raw.githubusercontent.com/jgm/pandoc/3.11/src/Text/Pandoc/Readers/Docx/Combine.hs
- Docx directory API: https://api.github.com/repos/jgm/pandoc/contents/src/Text/Pandoc/Readers/Docx?ref=3.11
- Makefile: https://raw.githubusercontent.com/jgm/pandoc/3.11/Makefile
- cabal.project: https://raw.githubusercontent.com/jgm/pandoc/3.11/cabal.project
- pandoc-cli.cabal: https://raw.githubusercontent.com/jgm/pandoc/3.11/pandoc-cli/pandoc-cli.cabal
- Issue 11787: https://github.com/jgm/pandoc/issues/11787
- Taskbook (local): `pandoc_style_taskbook_v2.md`
