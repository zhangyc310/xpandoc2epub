# OOXML rules for the xpandoc Lua resolver

Status: research notes for Lua inheritance, **not** a CSS mapping spec.  
Scope: WordprocessingML run character properties that the Reader captures and the Lua resolver interprets.  
Primary text: ISO/IEC 29500-1 (Office Open XML Part 1; same family as ECMA-376). Microsoft Learn SDK pages quote ISO/IEC 29500-1 1st Edition. Word-specific deviations are cited from [MS-OI29500] / [MS-OE376] and marked as such.

**Architecture split (taskbook):** the Reader stores source nodes and context (`docDefaults`, style graph, `basedOn`/`link`, theme, table condition flags, numbering ids). The Lua resolver walks inheritance. The Reader must not emit CSS or effective `em`/`rem`.

Legend used below:

| Tag | Meaning |
| --- | --- |
| **VERIFIED** | Stated in ISO/IEC 29500-1 / ECMA-376 (or an SDK page that quotes that text). |
| **WORD** | Microsoft Office implementation note ([MS-OI29500], [MS-OE376], or a Microsoft article). Not a substitute for the ISO rule. |
| **UNVERIFIED** | Not enough primary text, contradictory clauses, or HTML of the spec dropped the actual formula. Do **not** implement as “always X wins”. |

---

## 0. Shared cascade (all character properties)

ISO/IEC 29500-1 §17.7.2 *Style Hierarchy* (ECMA-376 1st ed. Part 4 §2.7.2) requires a **deterministic order**. Later layers override earlier ones when the **same property** is specified; unspecified properties leave earlier values unchanged (§17.7.1).

**VERIFIED application order for a run:**

1. Document defaults (`styles.xml` `docDefaults` / `rPrDefault`) — applied to all runs and paragraphs.
2. Table style properties, including **conditional** formats selected for that table.
3. Numbered-item **paragraph** properties for a paragraph that uses a numbering style.
4. Paragraph style `pPr` **and** paragraph-style `rPr` (character properties defined **on the paragraph style**).
5. Character style `rPr` (via `w:rStyle`).
6. Direct formatting (`w:r/w:rPr`, and direct `w:p/w:pPr` for paragraph properties). If that direct formatting includes numbering, that numbering plus its associated paragraph properties are applied.

Toggle properties (bold/italic, etc.) have extra on/off semantics in §17.7.3. Font, size, color, highlight, and shading are **not** toggles: a later specified value replaces an earlier one.

### 0.1 What is *not* a cascade layer for paragraph body text

| Source node | Applies to | Must not be treated as |
| --- | --- | --- |
| `w:p/w:pPr/w:rPr` (paragraph-mark run properties, §17.3.1.29) | The paragraph-mark glyph only | Automatic formatting of every `w:t` in the paragraph |
| `w:lvl/w:rPr` (numbering-symbol run properties, §17.9.25 / ECMA 2.9.26) | `lvlText` numbering symbol only | Font/size/color of the numbered paragraph body |
| `w:link` | UI pairing of a paragraph style with a character style | `basedOn` inheritance |

**VERIFIED — paragraph mark is not the paragraph body** (§17.3.1.29, SDK `ParagraphMarkRunProperties`): `pPr/rPr` “specifies the set of run properties applied to the glyph used to represent the physical location of the paragraph mark”. There is no run stored for that glyph. Absence means the mark is unformatted like any other run.

**WORD (not body text):** some implementations also use paragraph-mark `rPr` for list *markers*. That still does not authorize copying `pPr/rPr` onto paragraph body runs.

**VERIFIED — numbering `lvl/rPr` must not pollute the body** (ECMA-376 1st ed. Part 4 §2.9.26 / ISO §17.9.25):

> These run properties are applied to all numbering level text … run properties specified on a numbered paragraph itself, or on text runs within a numbered paragraph, are separate … the latter affects only the numbering text itself, not the remainder of runs in the numbered paragraph.

Numbering **level `pPr`** (indent, tabs, associated paragraph style) *does* apply to the paragraph. That is layer 3 / the “direct numbering” step in §17.7.2, not a license to copy `lvl/rPr`.

### 0.2 `basedOn` vs `link`

**VERIFIED — `basedOn` is the inheritance parent** (§17.7.1, §17.7.4.3):

- Trace `basedOn` until a style with no parent (or a missing `styleId`, which **shall be ignored** — that style becomes a root).
- Same type only: paragraph→paragraph, character→character, table→table; otherwise ignore. Numbering styles **shall ignore** `basedOn`.
- When properties conflict, the child overrides the parent, including turning a property **off**. Unspecified properties do not change earlier ones.
- `w:name` is a display name; `w:styleId` is the stable reference. Do not resolve `basedOn`/`pStyle`/`rStyle` by name.
- Cycles: ISO does not define a cycle algorithm. Resolver **must** detect loops and stop (taskbook); missing parent is already specified as “treat as root”.

**VERIFIED — `link` is not `basedOn`** (ECMA primer *Linked Styles* / ISO §17.7.4.6):

- A linked style is a **pair**: one `w:type="paragraph"` and one `w:type="character"`, each with `w:link` pointing at the other `styleId`.
- They “should be treated as one style at runtime” in the UI, but markup applies them separately:
  - Paragraph instance: `pPr/pStyle` → **paragraph** half (`pPr` + that style’s `rPr`).
  - Run instance: `rPr/rStyle` → **character** half only.
- Applying the paragraph half does **not** pull the character style through `link`. Applying the character half does **not** pull paragraph `pPr`.

### 0.3 How to read the per-property tables

Each table lists **cascade layers that can contribute that property**. “Wins if specified” means: if this layer contains the element, it replaces the previous effective value for that property. Absence means “leave previous” (§17.7.1 and each property’s “if this element is not present…” clause).

`pPr/rPr` on the paragraph instance is **not** a body-text layer. Paragraph-**style** `rPr` **is**.

---

## 1. Per-property priority tables

### 1.1 Font (`w:rFonts`)

Slots on **one** run (§17.3.2.26): `ascii`, `hAnsi`, `eastAsia`, `cs`, plus optional `asciiTheme` / `hAnsiTheme` / `eastAsiaTheme` / `cstheme` (`ST_Theme`) and `hint`.

| Layer | Body-text role | If this layer specifies the slot |
| --- | --- | --- |
| `docDefaults` `rPrDefault/rPr/rFonts` | Yes | Becomes the starting face for that slot |
| Table style `rPr` + matching `tblStylePr/rPr` | Yes, for cells in that region | Overrides previous slot value |
| Numbering style / `lvl/pPr` | Paragraph properties only | **Not** `lvl/rPr` fonts on body |
| Paragraph style chain `rPr/rFonts` (`basedOn` then self) | Yes | Overrides previous slot |
| Character style chain `rPr/rFonts` | Yes | Overrides previous slot |
| Direct `w:r/w:rPr/rFonts` | Yes | Final override |
| Direct `w:p/w:pPr/rPr/rFonts` | Paragraph mark only | Do not apply to `w:t` |

**VERIFIED:**

- Up to four unique fonts in one run (ASCII / High ANSI / East Asian / Complex Script).
- Missing `rFonts` → leave previous hierarchy level. Never applied → consumer may use any default that supports the charset.
- `hint` and Unicode-block tables in §17.3.2.26 select **which slot** a code point uses. Resolver must keep four slots, not one `font-family` string.
- Theme slot vs explicit name **inside the same element**: ISO says if `eastAsiaTheme` is present, `eastAsia` **shall be ignored** (same pattern for other slots). See §3 for the ISO self-contradiction on the reverse sentence, and the Word note.
- `w:sym` does **not** use `rFonts` (§17.3.3.30); out of P0 body-font resolution.

**UNVERIFIED / WORD:**

- [MS-OI29500] §17.3.2.26: the “ignore ascii vs asciiTheme” sentences apply **only inside the current `rFonts` element**. A later hierarchy layer that sets `ascii` replaces **both** earlier `ascii` and `asciiTheme` for that slot (same for the other three pairs). ISO does not state the cross-layer rule this clearly.
- [MS-OI29500] extra East-Asian substitution when `eastAsia` is `"Times New Roman"`: Word-specific; do not treat as ISO.
- Exact Unicode classification table (especially Latin-1 exceptions when `hint="eastAsia"` and `lang/@eastAsia` is `zh`) is in §17.3.2.26; P0 must preserve slots + `hint` + `lang`, not invent a CSS mixed-font list.

### 1.2 Size (`w:sz` / `w:szCs`)

| Layer | `sz` (non-complex script) | `szCs` (complex script) |
| --- | --- | --- |
| `docDefaults` | If present | If present |
| Table conditional `rPr` | If present | If present |
| Numbering `lvl/rPr` | Numbering symbol only | Numbering symbol only |
| Paragraph style `rPr` | If present | If present |
| Character style `rPr` | If present | If present |
| Direct run `rPr` | If present | If present |
| Paragraph-mark `pPr/rPr` | Mark only | Mark only |

**VERIFIED** (SDK `FontSize` / `FontSizeComplexScript`, ISO §17.3.2.38 / §17.3.2.39):

- `w:val` is **half-points** (`ST_HpsMeasure`). 1 half-point = 1/144 inch. Points = `val / 2`.
- Example: `<w:sz w:val="27"/>` → **13.5 pt**.
- Example: `<w:szCs w:val="20"/>` → **10 pt** for complex-script characters.
- Missing element → previous hierarchy value. Never applied → “any appropriate” size (consumer-defined; **not** a frozen default).
- `sz` and `szCs` are independent properties. Do not copy `sz` onto `szCs` unless a source says so (none found).

**WORD:** [MS-OI29500] on `sz`: Word applies `sz` vs `szCs` using the run’s `cs` and `rtl` flags, not a full script-detection algorithm. ISO does not specify that test.

**UNVERIFIED:** whether Word uses `sz` for East Asian when `cs`/`rtl` are off. Keep both source values.

### 1.3 Color (`w:color`)

| Layer | Body-text role |
| --- | --- |
| `docDefaults` `rPr/color` | Starting color (may be RGB, theme*, or `auto`) |
| Table style / `tblStylePr` `rPr/color` | Overrides if specified |
| Numbering `lvl/rPr/color` | Symbol only |
| Paragraph style `rPr/color` | Overrides if specified |
| Character style `rPr/color` | Overrides if specified |
| Direct run `rPr/color` | Final override |
| Paragraph-mark `pPr/rPr/color` | Mark only |

**VERIFIED** (ISO §17.3.2.6 / SDK `Color` / ECMA `color`):

- Schema: `val` required (`ST_HexColor` = RRGGBB **or** `auto`); optional `themeColor`, `themeTint`, `themeShade`.
- Missing `color` → previous hierarchy. **Never applied** → consumer auto color from background (same *semantics* as `auto`, but it is **absence**, not an explicit `val="auto"`).
- Explicit `w:val="auto"` is a specified color. It **occupies** this layer and can override an inherited RGB. It is not “missing”.
- If `themeColor` is specified, `val` **shall be ignored** for resolving the run (it is often a cached RGB Word writes on save).
- `themeTint` / `themeShade` are `ST_UcharHexNumber` (00–FF), encoding 0–255, applied to the **theme** RGB. See §2.

**UNVERIFIED:** ISO does not say what happens if both `themeTint` and `themeShade` are present. **WORD** ([MS-OI29500] 2.1.72.b): Word applies **themeTint** and ignores themeShade in that case.

### 1.4 Highlight (`w:highlight`)

| Layer | Body-text role |
| --- | --- |
| `docDefaults` | If present |
| Table conditional `rPr` | If present |
| Numbering `lvl/rPr` | Symbol only |
| Paragraph style `rPr` | If present |
| Character style `rPr` | If present |
| Direct run `rPr` | Final |
| Paragraph-mark `pPr/rPr` | Mark only |

**VERIFIED** (ISO §17.3.2.15 / SDK `Highlight` / `ST_HighlightColor`):

- Named palette only (`black`, `blue`, `cyan`, `green`, `magenta`, `red`, `yellow`, `white`, `darkBlue`, `darkCyan`, `darkGreen`, `darkMagenta`, `darkRed`, `darkYellow`, `darkGray`, `lightGray`, **`none`**). Each named color has a fixed RGB in the simple type (e.g. yellow = `FFFF00`).
- Missing element → previous hierarchy. Never applied → **no highlighting**.
- **`val="none"` is an explicit clear**, not missing. It shall apply “no text highlighting” at this layer and therefore stops inherited highlight.
- If both `highlight` and `shd` are present on the run, **highlight supersedes shading** for display of that run’s contents.

### 1.5 Shading (`w:shd` on `rPr`)

P0: common **solid** run fills (`val="clear"` / solid fill). Patterned `val` values remain source data + `unsupported` (taskbook).

| Layer | Body-text role |
| --- | --- |
| `docDefaults` | If present |
| Table **cell** `tcPr/shd` vs run `rPr/shd` | Different objects; see uncertainty |
| Table style / `tblStylePr` `rPr/shd` | Run shading of matching cells |
| Numbering `lvl/rPr` | Symbol only |
| Paragraph style `rPr/shd` | If present |
| Character style `rPr/shd` | If present |
| Direct run `rPr/shd` | Final for run shading |
| Paragraph `pPr/shd` | Paragraph shading, not run shading |

**VERIFIED** (ISO §17.3.2.32 / SDK `Shading`):

- Three components: background (`fill` / `themeFill` + tint/shade), optional pattern (`val`), optional pattern color (`color` / `themeColor` + tint/shade).
- Missing `shd` → previous hierarchy. Never applied → **no run shading**.
- Omitted `fill` or pattern `color` **shall be assumed `auto`**.
- `themeFill` supersedes `fill`; `themeColor` supersedes pattern `color`.
- Highlight, if present, wins over run shading for the glyphs (§1.4).

**UNVERIFIED:**

- Whether paragraph `pPr/shd` participates in the **run** shading cascade or is a separate painted band behind the paragraph. Treat as a different property unless tests prove otherwise.
- Table cell `tcPr/shd` vs run `shd` compositing for “text background”. P0 records both; do not merge with an invented CSS rule.
- `val="nil"` / `clear` vs “no shading”: ISO table-style notes exist in [MS-DOC] for binary `ShdNil`; WordprocessingML equivalence is **UNVERIFIED**. Capture the source `val`.

---

## 2. Theme color: `themeColor`, `themeTint`, `themeShade`, `val`

### 2.1 Interaction (VERIFIED unless noted)

1. Resolve `themeColor` (`ST_ThemeColor`) against the document **Theme** part color scheme (`a:clrScheme`: `dk1`/`lt1`/`dk2`/`lt2`/`accent1`–`6`/`hlink`/`folHlink`). WordprocessingML aliases include `dark1`/`light1`/`text1`/`background1` / `text2`/`background2` mapping onto those slots.
2. If `themeColor` is present, **ignore `val`** for the computed color. `val` is still useful as a producer cache and as a fallback when the theme part is missing (**fallback policy is product-level, not ISO**).
3. If `themeTint` is present, apply it to the theme RGB.
4. Else if `themeShade` is present, apply it to the theme RGB.
5. **WORD:** if both tint and shade are present, Word uses tint only ([MS-OI29500] 2.1.72.b). ISO is silent → do not invent a blend.
6. Hex encoding: `themeTint`/`themeShade` are 00–FF. Percentage used in examples is `byte/255`. Microsoft article: `themeTint="66"` is 40% because `0.4 * 255 = 102 = 0x66`.

`themeColor="none"` exists on `ST_ThemeColor`. **UNVERIFIED** whether that means “no theme, use `val`” or “no color”. Capture and diagnose; do not guess.

System colors (`a:sysClr` with `lastClr`) in the theme: ISO allows them; resolving `window`/`windowText` to a reader theme is a **policy** decision (taskbook `color(auto)` / reader profile), not an OOXML RGB.

### 2.2 Tint / shade formula

**Do not use naive per-channel RGB lerp as the Word-compatible rule.**

ISO/ECMA `w:color` text (ECMA-376 1st ed. Part 4 `color`) describes a **per-channel** transform with worked channel arithmetic (tint toward white, shade toward black). [MS-OI29500] 2.1.72.a/c states that **the standard’s algorithm for this clause differs from other subclauses**, and that **Word converts RGB → HSL (components 0..1), modifies luminance, then converts back to RGB**.

A Microsoft 2007 article (same HSL idea, shared across Word/Excel/PowerPoint) gives:

- Shade: \(L' = L \times t\)
- Tint: \(L' = L \times t + (1-t)\)  
  where \(t\) is the tint/shade fraction in \(0..1\), and \(1-t\) matches DrawingML `lumOff` when `lumMod` is \(t\).

**UNVERIFIED (do not freeze a general calculator):**

- Which RGB↔HSL variant (hexcone vs cylindrical; sRGB vs linear light).
- Rounding of each channel after conversion.
- Whether WordprocessingML `themeTint` uses the ISO per-channel formula, the HSL formula, or DrawingML `lumMod`/`lumOff` exactly.
- The HTML of [MS-OI29500] drops the luminance equations (blank lines after “Modify the luminance factor as follows”).

**Resolver rule:** keep `themeColor` + tint/shade bytes + theme RGB as source. Compute a display RGB only with a **cited** implementation path, or leave `unresolved` until goldens exist. Never substitute `lerp(theme, white, t)` / `lerp(theme, black, t)` as if it were ISO.

### 2.3 Cited numeric examples (freeze these triples only)

These pairs include **both** input RGB and output RGB in Microsoft/ISO examples. They may be used as goldens. They do **not** validate an arbitrary formula.

| Base RGB (given in the example) | Modifier | Result `val` | Source |
| --- | --- | --- | --- |
| `4F81BD` (example’s `accent2`) | `themeTint="99"` (60%) | `95B3D7` | [MS-OI29500] 2.1.72.c; also ISO background example with the same numbers |
| `C0504D` (example’s `accent2`) | `themeShade="BF"` (75%) | `943634` | [MS-OI29500] 2.1.72.a |

**Not freezeable without an authored file** (example gives result and modifier but **not** the theme slot RGB):

- `<w:color w:val="D99694" w:themeColor="accent1" w:themeTint="99"/>` (ECMA `color` tint example).
- `<w:color w:val="7B4B23" w:themeColor="accent6" w:themeShade="80"/>` (ECMA `color` shade example).
- `<w:color w:val="548DD4" w:themeColor="text2" w:themeTint="66"/>` (Microsoft 2007 article).

“Office” theme accent RGB values that appear in blog posts are **not** cited here as normative.

---

## 3. Theme fonts (major/minor) vs explicit `rFonts`

**VERIFIED:**

- `asciiTheme` / `hAnsiTheme` / `eastAsiaTheme` / `cstheme` hold `ST_Theme`: `majorAscii`, `majorHAnsi`, `majorEastAsia`, `majorBidi`, `minorAscii`, `minorHAnsi`, `minorEastAsia`, `minorBidi`.
- These are **references**, not font names. There is no typeface named `minorHAnsi`.
- Resolution (ISO §17.15.1.88 `themeFontLang` + DrawingML font scheme):
  - `major*` → `a:fontScheme/a:majorFont`
  - `minor*` → `a:fontScheme/a:minorFont`
  - Latin / East Asian / complex script come from `a:latin`, `a:ea`, `a:cs` (and optional per-script `a:font`).
  - `settings.xml` `themeFontLang` selects language-specific supplemental fonts (`val` → latin/hAnsi, `eastAsia` → EA, `bidi` → CS). If omitted, use the default `latin`/`ea`/`cs` faces.
- Inside **one** `rFonts` element, a theme attribute for a slot supersedes the explicit name for that slot (ISO on `eastAsia` / `eastAsiaTheme`; same pattern documented for other slots).

**WORD / ISO contradiction:** ISO also contains the reverse sentence (“if `ascii` is specified, ignore `asciiTheme`”). [MS-OI29500] says both sentences apply only **within the same element**, and that a later layer’s `ascii` **or** `asciiTheme` replaces the previous layer’s entire slot. Resolver should:

1. Resolve each hierarchy layer to **one face per slot** (theme reference xor explicit name according to that layer’s attributes).
2. Let later layers replace the slot completely.
3. Record provenance: `explicit:Consolas` vs `theme:minorAscii→Calibri`.

Missing theme part: **UNVERIFIED** ISO fallback. Product rule: keep the theme token, emit `unresolved`, do not silently invent Calibri.

---

## 4. Table conditional formatting (`tblLook` / `cnfStyle`)

P0 uses this **only** to resolve cell **text** font, size, and color. Borders, cell margins, and full visual table look are P1.

### 4.1 What exists

Table styles (`w:style/@type="table"`) may contain:

- Whole-table `tblPr` / `trPr` / `tcPr` / `pPr` / `rPr`.
- Zero or more `tblStylePr/@type` regions.

`ST_TblStyleOverrideType` values (ISO §17.7.6 / §17.18.89):

| `type` | Region | P0 text fonts/colors |
| --- | --- | --- |
| *(none — style root `rPr`)* | Whole table | **P0** |
| `band1Horz` / `band2Horz` | Odd / even row bands | **P0** |
| `band1Vert` / `band2Vert` | Odd / even column bands | **P0** |
| `firstRow` / `lastRow` | Header / last row | **P0** |
| `firstCol` / `lastCol` | First / last column | **P0** |
| `nwCell` / `neCell` / `swCell` / `seCell` | Four corners | **P0** (source + apply if flags on) |

Band size: `tblStyleRowBandSize` / `tblStyleColBandSize` (default **UNVERIFIED** if omitted; capture the source). Nested tables and merged cells must use table-grid coordinates from the Reader, not CSS `nth-child`.

### 4.2 `tblLook` — which conditionals are **enabled**

ECMA-376 1st ed. bitmask on `w:tblLook/@val`:

| Bit | Meaning |
| --- | --- |
| `0x0020` | Apply first-row formatting |
| `0x0040` | Apply last-row formatting |
| `0x0080` | Apply first-column formatting |
| `0x0100` | Apply last-column formatting |
| `0x0200` | **Do not** apply row banding |
| `0x0400` | **Do not** apply column banding |

ISO later editions / SDK also use attributes: `firstRow`, `lastRow`, `firstColumn`, `lastColumn`, `noHBand`, `noVBand` (`true`/`false`). Prefer attributes when present; they are equivalent to the bits.

**UNVERIFIED default when `tblLook` is omitted:**

- ECMA-376 1st ed.: assume `0000`.
- [MS-OE376]: Word assumes `0x04A0`.
- ISO/SDK `tblLook` (exception / later text): default described as banding on, first/last row/col off.

Resolver must **capture** whatever `tblLook` the Reader saw. Do not invent Word’s `0x04A0` as ISO. If omitted, emit a diagnostic and follow a **profile** (strict fail vs Word-like).

[MS-OE376] extra intersection bits (`0x00A0` NE, `0x0120` NW, `0x00C0` SE, `0x0140` SW): **WORD**. ISO already has dedicated corner `tblStylePr` types; enabling corners via those bit combinations is Word-specific.

### 4.3 `cnfStyle` — optimization, not the style definition

ISO note on `cnfStyle`: it is an **optimization** so consumers can tell conditional table-style properties from direct formatting, and so conditional formatting can be applied without overriding the style hierarchy incorrectly.

- 12-bit `ST_Cnf` string (first character = first row, then last row, first col, last col, band1 vert, band2 vert, band1 horz, band2 horz, NE, NW, SE, SW). `1` = true.
- Later markup uses attributes (`firstRow="true"`, `firstRowLastColumn="true"`, …).
- Omitted → all zeros.

**UNVERIFIED:** whether a stale `cnfStyle` or a conflict with `tblLook` + cell position should win. P0: **recompute** applicable regions from table geometry + `tblLook` + `tblStylePr`. Use `cnfStyle` as a hint / diagnostic, not as the only source.

### 4.4 Precedence when several regions match one cell

**VERIFIED ISO §17.7.6** (later overrides earlier):

1. Whole table  
2. Banded columns, even column banding  
3. Banded rows, even row banding  
4. First row, last row  
5. First column, last column  
6. Top-left, top-right, bottom-left, bottom-right  

Then the **document** style hierarchy continues: numbering → paragraph style → character style → direct run formatting. Table conditionals sit **below** paragraph/character/direct (§17.7.2). Direct cell/run properties still win over table style.

**WORD ([MS-OI29500] 17.7.6.6) — different order:** odd/even row banding, then odd/even column banding, then **first/last column**, then **first/last row**, then corners. Do not silently mix ISO and Word. Pick a profile; record it in provenance.

Same-rank pairs (“first row” vs “last row” on a one-row table) are **UNVERIFIED**. Capture both; do not invent a winner.

---

## 5. Independent expected values (for later goldens)

Freeze only what a cited source fully specifies.

| ID | Input | Expected | Status |
| --- | --- | --- | --- |
| SZ-27 | `<w:sz w:val="27"/>` | 13.5 pt | **VERIFIED** ISO example |
| SZCS-20 | `<w:szCs w:val="20"/>` | 10 pt (complex script) | **VERIFIED** ISO example |
| TINT-ENC-66 | `themeTint="66"` | 40% encoded (`0.4*255=102=0x66`) | **VERIFIED** Microsoft article (encoding only) |
| TINT-4F81BD-99 | theme RGB `4F81BD` + `themeTint="99"` | `95B3D7` | **VERIFIED** cited I/O pair ([MS-OI29500] / ISO background) |
| SHADE-C0504D-BF | theme RGB `C0504D` + `themeShade="BF"` | `943634` | **VERIFIED** cited I/O pair ([MS-OI29500]) |
| HL-YELLOW | `highlight val="yellow"` | RGB `FFFF00`, supersedes run `shd` | **VERIFIED** `ST_HighlightColor` + highlight/shd example |
| HL-NONE | `highlight val="none"` | explicit no highlight (not missing) | **VERIFIED** |
| COLOR-AUTO | `color val="auto"` | explicit auto, not missing | **VERIFIED** |
| NUM-RPR | `lvl/rPr sz=32` + `b` | numbering glyph 16 pt bold; body uses paragraph/run cascade | **VERIFIED** ECMA numbering `rPr` example |
| PMARK | `p/pPr/rPr color=FF0000 sz=144` | paragraph mark 72 pt red; **not** specified as body text | **VERIFIED** §17.3.1.29 |

Needs an **authored golden DOCX** (do not compute with an unverified formula):

- `accent1` + `themeTint="99"` → file’s `val="D99694"` (ECMA example; base RGB not given).
- `accent6` + `themeShade="80"` → file’s `val="7B4B23"`.
- `text2` + `themeTint="66"` → file’s `val="548DD4"`.
- Any new theme RGB × tint/shade combination.
- ISO vs Word table-conditional order on a cell that is first-row **and** first-column **and** banded.
- Omitted `tblLook`.
- Linked style applied as `pStyle` vs as `rStyle` on a substring.
- `basedOn` across three character styles (ISO Strong/Underline/Emphasis example: bold+underline+italic).

---

## 6. Source URL list

### ISO / ECMA

- https://ecma-international.org/publications-and-standards/standards/ecma-376/ — ECMA-376 (Part 1 = ISO/IEC 29500-1 family).
- https://hellowac.github.io/ecma-376-zh-cn/ecma-part1/chapter17/07styles/ — ISO/IEC 29500-1 §17.7 Styles (inheritance, hierarchy, table styles, `tblStylePr` order).
- https://hellowac.github.io/ecma-376-zh-cn/ecma-part1/chapter17/03paragraphs/ — §17.3 including `rFonts` four slots and theme attributes.
- https://c-rex.net/samples/ooxml/e1/Part4/OOXML_P4_DOCX_Style_topic_ID0ECYKT.html — Style Hierarchy (ECMA-376 1st ed.).
- https://c-rex.net/samples/ooxml/e1/part4/OOXML_P4_DOCX_basedOn_topic_ID0EMRLT.html — `basedOn`.
- https://c-rex.net/samples/ooxml/e1/Part3/OOXML_P3_Primer_Linked_topic_ID0EDFBI.html — Linked styles (`link` ≠ `basedOn`).
- https://c-rex.net/samples/ooxml/e1/part4/OOXML_P4_DOCX_color_topic_ID0EYTHO.html — `w:color` (`val`, `themeColor`, tint/shade; `auto`).
- https://c-rex.net/samples/ooxml/e1/Part4/OOXML_P4_DOCX_rPr_topic_ID0ECDUU.html — Numbering symbol `rPr`.
- https://c-rex.net/samples/ooxml/e1/Part4/OOXML_P4_DOCX_ST_HighlightColor_topic_ID0E4PY2.html — `ST_HighlightColor` including `none`.
- https://c-rex.net/samples/ooxml/e1/part4/OOXML_P4_DOCX_shd_topic_ID0EAOXO.html — Run shading.
- https://c-rex.net/samples/ooxml/e1/Part4/OOXML_P4_DOCX_tblLook_topic_ID0E2NJR.html — `tblLook` bits.
- https://c-rex.net/samples/ooxml/e1/Part4/OOXML_P4_DOCX_ST_Cnf_topic_ID0EUHK2.html — `ST_Cnf`.
- https://c-rex.net/samples/ooxml/e1/Part3/OOXML_P3_Primer_Theme_topic_ID0EEVCI.html — Theme fonts.
- https://c-rex.net/samples/ooxml/e1/Part4/OOXML_P4_DOCX_ST_Theme_topic_ID0EIQX3.html — `ST_Theme` major/minor slots.
- https://c-rex.net/samples/ooxml/e1/Part4/OOXML_P4_DOCX_ST_ThemeColor_topic_ID0EG3X3.html — `ST_ThemeColor`.

### Microsoft SDK (ISO quotations)

- https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.fontsize?view=openxml-3.0.1 — `sz`, half-points, example `val="27"` → 13.5 pt.
- https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.fontsizecomplexscript?view=openxml-3.0.1 — `szCs`.
- https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.runfonts?view=openxml-3.0.1 — `rFonts`.
- https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.runproperties?view=openxml-3.0.1 — Direct `rPr` and the six-layer hierarchy list.
- https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.paragraphmarkrunproperties?view=openxml-3.0.1 — Paragraph-mark `rPr`.
- https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.color?view=openxml-3.0.1 — Run color.
- https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.highlight?view=openxml-3.0.1 — Highlight vs shading; missing vs never-applied.
- https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.shading?view=openxml-3.0.1 — Run shading.
- https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.tablelook?view=openxml-3.0.1 — `tblLook` attributes.
- https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.conditionalformatstyle?view=openxml-3.0.1 — `cnfStyle` as optimization.

### Microsoft implementation notes

- https://learn.microsoft.com/en-us/openspecs/office_standards/ms-oi29500/8229a077-7fc8-4fba-96cc-c77b6a4fc768 — [MS-OI29500] `color`: Word HSL tint/shade; both attributes → tint; cited RGB triples.
- https://learn.microsoft.com/en-us/openspecs/office_standards/ms-oi29500/aef3c9a6-5d6c-434b-90b7-85e761fd8e62 — [MS-OI29500] `rFonts` same-element vs cross-layer ascii/theme.
- https://learn.microsoft.com/en-us/openspecs/office_standards/ms-oi29500/2ac331d4-cf1e-4fa0-8bca-6da74411e284 — [MS-OI29500] `tblStylePr` Word conditional order.
- https://learn.microsoft.com/en-us/openspecs/office_standards/ms-oi29500/4f2762ad-03f6-4430-be6e-2a85480268ee — [MS-OI29500] `sz` vs `cs`/`rtl`.
- https://learn.microsoft.com/en-us/openspecs/office_standards/ms-oe376/14b3f20d-4017-43c8-909c-d70620034b95 — [MS-OE376] omitted `tblLook` = `0x04A0` in Word.
- https://learn.microsoft.com/en-us/previous-versions/office/developer/office-2007/dd560821(v=office.12) — Theme-aware colors; HSL luminance tint/shade; `themeTint="66"` = 40%; Word `sz` is twice the point size.

### Secondary (primer / non-normative)

- http://www.officeopenxml.com/WPstyleTableStylesCond.php — Table conditional types and ISO order (points at ECMA-376 3rd ed. §17.7.6).
- https://stackoverflow.com/questions/49059600/purpose-of-wrpr-versus-wppr-in-ooxml-docx — Community confirmation that `pPr/rPr` is the pilcrow (not a spec).
