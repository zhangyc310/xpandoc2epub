-- pandoc-plus · filters/lib/resolve.lua
-- Per-property cascade for BODY text:
-- docDefaults rPr → table conditional rPr → paragraph STYLE rPr → character STYLE rPr → direct run rPr
-- Does not apply pPr/rPr mark or numbering lvl/rPr to body.

local M = {}

M.MAX_STYLE_DEPTH = 128

local ATTR = {
  rid = "data-docx-rid",
  context = "data-docx-context",
  font_ascii = "data-docx-font-ascii",
  font_hansi = "data-docx-font-hAnsi",
  font_eastasia = "data-docx-font-eastAsia",
  font_cs = "data-docx-font-cs",
  font_ascii_theme = "data-docx-font-ascii-theme",
  font_hansi_theme = "data-docx-font-hAnsi-theme",
  font_eastasia_theme = "data-docx-font-eastAsia-theme",
  font_cs_theme = "data-docx-font-cs-theme",
  hint = "data-docx-hint",
  font_hint = "data-docx-font-hint",
  lang = "data-docx-lang",
  lang_eastasia = "data-docx-lang-eastAsia",
  lang_bidi = "data-docx-lang-bidi",
  cs = "data-docx-cs",
  rtl = "data-docx-rtl",
  size_hp = "data-docx-size-hp",
  size_cs_hp = "data-docx-size-cs-hp",
  color = "data-docx-color",
  color_theme = "data-docx-color-theme",
  theme_color = "data-docx-theme-color",
  color_tint = "data-docx-color-tint",
  theme_tint = "data-docx-theme-tint",
  color_shade = "data-docx-color-shade",
  theme_shade = "data-docx-theme-shade",
  color_auto = "data-docx-color-auto",
  highlight = "data-docx-highlight",
  shd_val = "data-docx-shd-val",
  shd_fill = "data-docx-shd-fill",
  shd_color = "data-docx-shd-color",
  shd_theme_fill = "data-docx-shd-theme-fill",
  shd_theme_fill_tint = "data-docx-shd-theme-fill-tint",
  shd_theme_fill_shade = "data-docx-shd-theme-fill-shade",
  shd_theme_color = "data-docx-shd-theme-color",
  shd_theme_tint = "data-docx-shd-theme-tint",
  shd_theme_shade = "data-docx-shd-theme-shade",
  rstyle = "data-docx-rstyle",
  bold = "data-docx-bold",
  italic = "data-docx-italic",
  vanish = "data-docx-vanish",
  webHidden = "data-docx-web-hidden",
  caps = "data-docx-caps",
  dstrike = "data-docx-dstrike",
  u = "data-docx-u",
  u_color = "data-docx-u-color",
  position_hp = "data-docx-position-hp",
  spacing_twips = "data-docx-spacing-twips",
  text_scale = "data-docx-text-scale",
  em = "data-docx-em",
  bdr_val = "data-docx-bdr-val",
  bdr_sz = "data-docx-bdr-sz",
  bdr_color = "data-docx-bdr-color",
  bdr_space = "data-docx-bdr-space",
  shadow = "data-docx-shadow",
  outline = "data-docx-outline",
  imprint = "data-docx-imprint",
  emboss = "data-docx-emboss",
}

local function class_has(el, name)
  if el == nil then
    return false
  end
  local ok, classes = pcall(function()
    return el.classes or (el.attr and el.attr.classes)
  end)
  if not ok or classes == nil then
    return false
  end
  for i = 1, #classes do
    if classes[i] == name then
      return true
    end
  end
  return false
end

function M.is_source_run(el)
  if class_has(el, "docx-field")
    or class_has(el, "docx-field-toc")
    or class_has(el, "docx-field-index")
    or class_has(el, "docx-drawing-obj")
    or class_has(el, "docx-txbx-p") then
    return false
  end
  if class_has(el, "docx-source-run") then
    return true
  end
  if el == nil then
    return false
  end
  local ok, attributes = pcall(function()
    return el.attributes or (el.attr and el.attr.attributes)
  end)
  if not ok or attributes == nil then
    return false
  end
  for k, _ in pairs(attributes) do
    if type(k) == "string" and k:match("^data%-docx%-") then
      return true
    end
  end
  return false
end

function M.is_normalized_run(el)
  return class_has(el, "docx-normalized-run")
end

local function truthy(v)
  return v == true or v == "true" or v == "TRUE" or v == "1" or v == "yes" or v == "on"
end

local function nonempty(v)
  return v ~= nil and v ~= ""
end

local function pick(t, ...)
  if type(t) ~= "table" then
    return nil
  end
  for i = 1, select("#", ...) do
    local k = select(i, ...)
    if t[k] ~= nil then
      return t[k]
    end
    if type(k) == "string" then
      local kebab = k:gsub("_", "-")
      if kebab ~= k and t[kebab] ~= nil then
        return t[kebab]
      end
      local snake = k:gsub("-", "_")
      if snake ~= k and t[snake] ~= nil then
        return t[snake]
      end
    end
  end
  return nil
end

local function scalar(v)
  if v == nil then
    return nil
  end
  if type(v) == "string" or type(v) == "number" or type(v) == "boolean" then
    return v
  end
  if type(v) == "table" then
    if v.val ~= nil then
      return v.val
    end
    if v[1] ~= nil and v[2] == nil then
      return v[1]
    end
  end
  return nil
end

local function str(v)
  local s = scalar(v)
  if s == nil then
    return nil
  end
  s = tostring(s)
  if s == "" then
    return nil
  end
  return s
end

local function attr_of(el)
  if type(el) ~= "table" then
    return {}
  end
  if type(el.attributes) == "table" then
    return el.attributes
  end
  if el.attr and type(el.attr.attributes) == "table" then
    return el.attr.attributes
  end
  return {}
end

local function parse_color_spec(src)
  if src == nil then
    return nil
  end
  if type(src) == "string" then
    local s = src
    if s:lower() == "auto" then
      return { auto = true, val = "auto" }
    end
    return { val = s }
  end
  if type(src) ~= "table" then
    return nil
  end
  local auto = src.auto == true or str(src.val) == "auto" or truthy(src.colorAuto)
  local spec = {
    val = str(src.val),
    themeColor = str(src.themeColor or src.theme),
    themeTint = str(src.themeTint or src.tint),
    themeShade = str(src.themeShade or src.shade),
    auto = auto or nil,
  }
  if not spec.val and not spec.themeColor and not spec.auto then
    return nil
  end
  return spec
end

local function parse_shd(src)
  if src == nil then
    return nil
  end
  if type(src) ~= "table" then
    return { fill = str(src) }
  end
  local spec = {
    val = str(src.val),
    fill = str(src.fill),
    color = str(src.color),
    themeFill = str(src.themeFill),
    themeFillTint = str(src.themeFillTint or src.themeFillTint),
    themeFillShade = str(src.themeFillShade),
    themeColor = str(src.themeColor),
    themeTint = str(src.themeTint),
    themeShade = str(src.themeShade),
  }
  local any = false
  for _, v in pairs(spec) do
    if v ~= nil then
      any = true
      break
    end
  end
  if not any then
    return nil
  end
  return spec
end

local function parse_rfonts(rf)
  if type(rf) ~= "table" then
    return nil
  end
  return {
    ascii = str(pick(rf, "ascii", "asciiName")),
    hAnsi = str(pick(rf, "hAnsi", "hansi", "h-ansi")),
    eastAsia = str(pick(rf, "eastAsia", "eastasia", "ea")),
    cs = str(pick(rf, "cs", "csthemeName")),
    asciiTheme = str(pick(rf, "asciiTheme", "ascii-theme", "ascii_theme")),
    hAnsiTheme = str(pick(rf, "hAnsiTheme", "hAnsi-theme", "hansiTheme")),
    eastAsiaTheme = str(pick(rf, "eastAsiaTheme", "eastAsia-theme", "eastasiaTheme")),
    csTheme = str(pick(rf, "cstheme", "csTheme", "cs-theme")),
    hint = str(pick(rf, "hint")),
  }
end

local function parse_opt_bool(v)
  if v == true or v == "true" or v == "TRUE" or v == "1" or v == "on" or v == "yes" then
    return true
  elseif v == false or v == "false" or v == "FALSE" or v == "0" or v == "off" or v == "no" then
    return false
  end
  return nil
end

local function parse_bdr(b)
  if type(b) ~= "table" then
    return nil
  end
  local val = str(b.val)
  local sz = str(b.sz)
  local color = str(b.color)
  local space = str(b.space)
  if not val and not sz and not color and not space then
    return nil
  end
  return { val = val, sz = sz, color = color, space = space }
end

function M.parse_rpr(rpr)
  if type(rpr) ~= "table" then
    return nil
  end
  local fonts = parse_rfonts(rpr.rFonts or rpr.fonts or rpr)
  local has_font = fonts and (fonts.ascii or fonts.hAnsi or fonts.eastAsia or fonts.cs
    or fonts.asciiTheme or fonts.hAnsiTheme or fonts.eastAsiaTheme or fonts.csTheme)
  if not has_font then
    fonts = nil
  end
  local sz = str(pick(rpr, "sz", "size", "sizeHp", "size_hp"))
  local szCs = str(pick(rpr, "szCs", "szcs", "sizeCs", "size_cs_hp"))
  local color = parse_color_spec(rpr.color)
  local highlight = str(pick(rpr, "highlight"))
  local shd = parse_shd(rpr.shd or rpr.shading)
  local hint = fonts and fonts.hint or str(rpr.hint)
  local bdr = parse_bdr(rpr.bdr)
  local parsed = {
    fonts = fonts,
    sz = sz,
    szCs = szCs,
    color = color,
    highlight = highlight,
    shd = shd,
    hint = hint,
    cs = rpr.cs,
    rtl = rpr.rtl,
    lang = rpr.lang,
    rStyle = str(pick(rpr, "rStyle", "rstyle")),
    bold = parse_opt_bool(rpr.bold),
    italic = parse_opt_bool(rpr.italic),
    vanish = parse_opt_bool(rpr.vanish),
    webHidden = parse_opt_bool(rpr.webHidden),
    caps = parse_opt_bool(rpr.caps),
    dstrike = parse_opt_bool(rpr.dstrike),
    u = str(rpr.u),
    uColor = str(rpr.uColor or rpr.u_color),
    position = str(rpr.position),
    spacing = str(rpr.spacing),
    w = str(rpr.w),
    em = str(rpr.em),
    bdr = bdr,
    shadow = parse_opt_bool(rpr.shadow),
    outline = parse_opt_bool(rpr.outline),
    imprint = parse_opt_bool(rpr.imprint),
    emboss = parse_opt_bool(rpr.emboss),
  }
  local any = parsed.fonts or parsed.sz or parsed.szCs or parsed.color
    or parsed.highlight or parsed.shd or parsed.hint or parsed.rStyle
    or parsed.cs ~= nil or parsed.rtl ~= nil or parsed.lang ~= nil
    or parsed.bold ~= nil or parsed.italic ~= nil or parsed.vanish ~= nil or parsed.webHidden ~= nil
    or parsed.caps ~= nil or parsed.dstrike ~= nil or parsed.u ~= nil
    or parsed.uColor ~= nil or parsed.position ~= nil or parsed.spacing ~= nil
    or parsed.w ~= nil or parsed.em ~= nil or parsed.bdr ~= nil
    or parsed.shadow ~= nil or parsed.outline ~= nil or parsed.imprint ~= nil
    or parsed.emboss ~= nil
  if not any then
    return nil
  end
  return parsed
end

function M.parse_run_attrs(attrs)
  attrs = attrs or {}
  local function a(key)
    local v = attrs[key]
    if v == nil or v == "" then
      return nil
    end
    return v
  end
  local fonts = {
    ascii = a(ATTR.font_ascii),
    hAnsi = a(ATTR.font_hansi) or a("data-docx-font-hansi"),
    eastAsia = a(ATTR.font_eastasia) or a("data-docx-font-eastasia"),
    cs = a(ATTR.font_cs),
    asciiTheme = a(ATTR.font_ascii_theme),
    hAnsiTheme = a(ATTR.font_hansi_theme) or a("data-docx-font-hansi-theme"),
    eastAsiaTheme = a(ATTR.font_eastasia_theme) or a("data-docx-font-eastasia-theme"),
    csTheme = a(ATTR.font_cs_theme),
    hint = a(ATTR.font_hint) or a(ATTR.hint),
  }
  local has_font = fonts.ascii or fonts.hAnsi or fonts.eastAsia or fonts.cs
    or fonts.asciiTheme or fonts.hAnsiTheme or fonts.eastAsiaTheme or fonts.csTheme
  local c_theme = a(ATTR.color_theme) or a(ATTR.theme_color)
  local c_tint = a(ATTR.color_tint) or a(ATTR.theme_tint)
  local c_shade = a(ATTR.color_shade) or a(ATTR.theme_shade)
  local color
  if a(ATTR.color_auto) and truthy(a(ATTR.color_auto)) then
    color = {
      auto = true,
      val = "auto",
      themeColor = c_theme,
      themeTint = c_tint,
      themeShade = c_shade,
    }
  elseif a(ATTR.color) or c_theme then
    color = {
      val = a(ATTR.color),
      themeColor = c_theme,
      themeTint = c_tint,
      themeShade = c_shade,
      auto = a(ATTR.color) and tostring(a(ATTR.color)):lower() == "auto" or nil,
    }
  end
  local shd
  if a(ATTR.shd_val) or a(ATTR.shd_fill) or a(ATTR.shd_theme_fill) or a(ATTR.shd_color) then
    shd = {
      val = a(ATTR.shd_val),
      fill = a(ATTR.shd_fill),
      color = a(ATTR.shd_color),
      themeFill = a(ATTR.shd_theme_fill),
      themeFillTint = a(ATTR.shd_theme_fill_tint),
      themeFillShade = a(ATTR.shd_theme_fill_shade),
      themeColor = a(ATTR.shd_theme_color),
      themeTint = a(ATTR.shd_theme_tint),
      themeShade = a(ATTR.shd_theme_shade),
    }
  end
  local bdr
  if a(ATTR.bdr_val) or a(ATTR.bdr_sz) or a(ATTR.bdr_color) then
    bdr = {
      val = a(ATTR.bdr_val),
      sz = a(ATTR.bdr_sz),
      color = a(ATTR.bdr_color),
      space = a(ATTR.bdr_space),
    }
  end
  local lang_tbl
  if a(ATTR.lang) or a(ATTR.lang_eastasia) or a(ATTR.lang_bidi) then
    lang_tbl = {
      val = a(ATTR.lang),
      eastAsia = a(ATTR.lang_eastasia),
      bidi = a(ATTR.lang_bidi),
    }
  end
  return {
    rid = a(ATTR.rid),
    context = a(ATTR.context),
    rStyle = a(ATTR.rstyle),
    fonts = has_font and fonts or nil,
    hint = fonts.hint,
    sz = a(ATTR.size_hp),
    szCs = a(ATTR.size_cs_hp),
    color = color,
    highlight = a(ATTR.highlight),
    shd = shd,
    cs = parse_opt_bool(a(ATTR.cs)),
    rtl = parse_opt_bool(a(ATTR.rtl)),
    lang = lang_tbl,
    bold = parse_opt_bool(a(ATTR.bold)),
    italic = parse_opt_bool(a(ATTR.italic)),
    vanish = parse_opt_bool(a(ATTR.vanish)),
    webHidden = parse_opt_bool(a(ATTR.webHidden)),
    caps = parse_opt_bool(a(ATTR.caps)),
    dstrike = parse_opt_bool(a(ATTR.dstrike)),
    u = a(ATTR.u),
    uColor = a(ATTR.u_color),
    position = a(ATTR.position_hp),
    spacing = a(ATTR.spacing_twips),
    w = a(ATTR.text_scale),
    em = a(ATTR.em),
    bdr = bdr,
    shadow = parse_opt_bool(a(ATTR.shadow)),
    outline = parse_opt_bool(a(ATTR.outline)),
    imprint = parse_opt_bool(a(ATTR.imprint)),
    emboss = parse_opt_bool(a(ATTR.emboss)),
  }
end

local function overlay_fonts(dst, src, provenance, layer)
  if not src then
    return
  end
  local function one(slot, name_key, theme_key)
    local theme_tok = src[theme_key]
    local name = src[name_key]
    if nonempty(theme_tok) then
      dst[slot] = { kind = "theme", token = theme_tok, name = name, layer = layer }
      provenance[slot] = layer
    elseif nonempty(name) then
      dst[slot] = { kind = "name", name = name, layer = layer }
      provenance[slot] = layer
    end
  end
  one("ascii", "ascii", "asciiTheme")
  one("hAnsi", "hAnsi", "hAnsiTheme")
  one("eastAsia", "eastAsia", "eastAsiaTheme")
  one("cs", "cs", "csTheme")
  if nonempty(src.hint) then
    dst.hint = src.hint
    provenance.hint = layer
  end
end

local function overlay_rpr(state, rpr, layer)
  if not rpr then
    return
  end
  overlay_fonts(state.fonts, rpr.fonts, state.provenance, layer)
  if rpr.sz ~= nil then
    state.sz = rpr.sz
    state.provenance.sz = layer
  end
  if rpr.szCs ~= nil then
    state.szCs = rpr.szCs
    state.provenance.szCs = layer
  end
  if rpr.color ~= nil then
    state.color = rpr.color
    state.provenance.color = layer
  end
  if rpr.highlight ~= nil then
    state.highlight = rpr.highlight
    state.provenance.highlight = layer
  end
  if rpr.shd ~= nil then
    state.shd = rpr.shd
    state.provenance.shd = layer
  end
  if rpr.cs ~= nil then
    state.cs = rpr.cs
    state.provenance.cs = layer
  end
  if rpr.rtl ~= nil then
    state.rtl = rpr.rtl
    state.provenance.rtl = layer
  end
  if type(rpr.lang) == "table" then
    state.lang = type(state.lang) == "table" and state.lang or {}
    if nonempty(rpr.lang.val) then
      state.lang.val = rpr.lang.val
      state.provenance.lang_val = layer
    end
    if nonempty(rpr.lang.eastAsia) then
      state.lang.eastAsia = rpr.lang.eastAsia
      state.provenance.lang_eastAsia = layer
    end
    if nonempty(rpr.lang.bidi) then
      state.lang.bidi = rpr.lang.bidi
      state.provenance.lang_bidi = layer
    end
    state.provenance.lang = layer
  end
  if nonempty(rpr.hint) then
    state.fonts.hint = rpr.hint
    state.provenance.hint = layer
  end
  local extra_keys = {
    "bold", "italic", "vanish", "webHidden", "caps", "dstrike",
    "u", "uColor", "position", "spacing", "w", "em", "bdr",
    "shadow", "outline", "imprint", "emboss",
  }
  for i = 1, #extra_keys do
    local k = extra_keys[i]
    if rpr[k] ~= nil then
      state[k] = rpr[k]
      state.provenance[k] = layer
    end
  end
end

local function index_styles(styles)
  local out = {}
  if type(styles) ~= "table" then
    return out
  end
  for k, st in pairs(styles) do
    if type(st) == "table" then
      out[tostring(k)] = st
      if st.id then
        out[tostring(st.id)] = st
      end
    end
  end
  return out
end

function M.style_chain(styles, id, want_type, warnings)
  local chain = {}
  if not id or id == "" then
    return chain
  end
  styles = index_styles(styles)
  local seen = {}
  local depth = 0
  local ids = {}
  local cur = tostring(id)
  while cur and cur ~= "" do
    if seen[cur] then
      warnings[#warnings + 1] = {
        code = "STYLE_CYCLE",
        severity = "warning",
        stage = "resolve",
        property = "basedOn",
        action = "left-unresolved",
        message = "style basedOn cycle at " .. cur,
      }
      break
    end
    if depth >= M.MAX_STYLE_DEPTH then
      warnings[#warnings + 1] = {
        code = "STYLE_DEPTH",
        severity = "warning",
        stage = "resolve",
        property = "basedOn",
        action = "left-unresolved",
        message = "style basedOn depth exceeded at " .. cur,
      }
      break
    end
    seen[cur] = true
    depth = depth + 1
    local st = styles[cur]
    if not st then
      warnings[#warnings + 1] = {
        code = "DOCX_STYLE_PARENT_MISSING",
        severity = "warning",
        stage = "resolve",
        property = "basedOn",
        action = "left-unresolved",
        message = "missing style " .. cur .. "; treating as root",
      }
      break
    end
    local typ = st.type or st.styleType
    if want_type and typ and typ ~= want_type then
      -- same type only; stop parent walk, still include this node if types match request
      if typ ~= want_type then
        break
      end
    end
    if typ == "numbering" then
      -- numbering styles shall ignore basedOn
      ids[#ids + 1] = cur
      break
    end
    ids[#ids + 1] = cur
    local parent = st.basedOn or st.based_on or st["based-on"]
    if type(parent) == "table" then
      parent = parent.val or parent.id
    end
    -- link is NOT basedOn
    cur = parent and tostring(parent) or nil
  end
  for i = #ids, 1, -1 do
    chain[#chain + 1] = styles[ids[i]]
  end
  return chain
end

local CNF_BITS = {
  "firstRow", "lastRow", "firstCol", "lastCol",
  "band1Vert", "band2Vert", "band1Horz", "band2Horz",
  "neCell", "nwCell", "seCell", "swCell",
}

local function parse_cnf(cnf)
  local flags = {}
  if type(cnf) ~= "string" or cnf == "" then
    return flags
  end
  for i = 1, #CNF_BITS do
    local ch = cnf:sub(i, i)
    if ch == "1" then
      flags[CNF_BITS[i]] = true
    end
  end
  return flags
end

local function context_flags(ctx)
  ctx = ctx or {}
  local is_real_table_ctx = ctx.tableId ~= nil or ctx.row ~= nil or ctx["tblLook-val"] ~= nil
    or ctx.rowCnfStyle ~= nil or ctx.cellCnfStyle ~= nil or ctx.cnfStyle ~= nil
  local flags = {}
  local function merge_cnf(s)
    if type(s) ~= "string" or s == "" then return end
    for i = 1, #CNF_BITS do
      if s:sub(i, i) == "1" then flags[CNF_BITS[i]] = true end
    end
  end
  merge_cnf(ctx.rowCnfStyle)
  merge_cnf(ctx.cellCnfStyle)
  merge_cnf(ctx.cnf or ctx.cnfStyle)
  if is_real_table_ctx then
    -- Gate by tblLook toggles when present (never treat tblLook.firstRow="1" as "this cell is in row 1")
    if ctx.firstRow == "0" then flags.firstRow = nil end
    if ctx.lastRow == "0" then flags.lastRow = nil end
    if ctx.firstColumn == "0" then flags.firstCol = nil end
    if ctx.lastColumn == "0" then flags.lastCol = nil end
    if ctx.noHBand == "1" then flags.band1Horz = nil; flags.band2Horz = nil end
    if ctx.noVBand == "1" then flags.band1Vert = nil; flags.band2Vert = nil end
  else
    local function set(name, ...)
      if flags[name] then return end
      for i = 1, select("#", ...) do
        local k = select(i, ...)
        if truthy(ctx[k]) then
          flags[name] = true
          return
        end
      end
    end
    set("firstRow", "isFirstRow", "firstRow")
    set("lastRow", "isLastRow", "lastRow")
    set("firstCol", "isFirstCol", "firstCol", "isFirstColumn")
    set("lastCol", "isLastCol", "lastCol", "isLastColumn")
    set("band1Horz", "isBand1", "isBand1Horz", "band1Horz")
    set("band2Horz", "isBandN", "isBand2", "isBand2Horz", "band2Horz")
    set("band1Vert", "isBand1Vert", "band1Vert")
    set("band2Vert", "isBand2Vert", "band2Vert")
    set("nwCell", "nwCell", "isNwCell")
    set("neCell", "neCell", "isNeCell")
    set("swCell", "swCell", "isSwCell")
    set("seCell", "seCell", "isSeCell")
  end
  if flags.firstRow and flags.firstCol then flags.nwCell = true end
  if flags.firstRow and flags.lastCol then flags.neCell = true end
  if flags.lastRow and flags.firstCol then flags.swCell = true end
  if flags.lastRow and flags.lastCol then flags.seCell = true end
  return flags
end

local function cond_map(style)
  local raw = style.tblStylePr or style.conditionals or style.tblStylePrs
  local map = {}
  if type(raw) ~= "table" then
    return map
  end
  if raw[1] then
    for i = 1, #raw do
      local item = raw[i]
      if type(item) == "table" then
        local typ = item.type or item["type"]
        if typ then
          map[tostring(typ)] = item
        end
      end
    end
  else
    for k, v in pairs(raw) do
      if type(k) == "string" and type(v) == "table" then
        map[k] = v
      end
    end
  end
  return map
end

local function parse_tbl_borders(tb)
  if type(tb) ~= "table" then
    return nil
  end
  local out = {}
  local any = false
  for _, side in ipairs({ "top", "left", "bottom", "right", "insideH", "insideV" }) do
    local b = parse_bdr(tb[side])
    if b then
      out[side] = b
      any = true
    end
  end
  return any and out or nil
end

local function parse_tbl_cell_mar(m)
  if type(m) ~= "table" then
    return nil
  end
  local out = {
    top = str(m.top),
    left = str(m.left),
    bottom = str(m.bottom),
    right = str(m.right),
  }
  if out.top or out.left or out.bottom or out.right then
    return out
  end
  return nil
end

local function apply_table_style(state, style, ctx, layer_prefix, warnings)
  if not style then
    return
  end
  overlay_rpr(state, M.parse_rpr(style.rPr), layer_prefix .. ":table")
  local tbl_ctx = type(ctx.table) == "table" and ctx.table or ctx
  local flags = ctx.cellConditions or context_flags(tbl_ctx)
  local cond = cond_map(style)
  -- Word precedence verified on C03-04: band < col < row < corner
  local order = {
    { "band1Vert", "band1Vert" },
    { "band2Vert", "band2Vert" },
    { "band1Horz", "band1Horz" },
    { "band2Horz", "band2Horz" },
    { "firstCol", "firstCol" },
    { "lastCol", "lastCol" },
    { "firstRow", "firstRow" },
    { "lastRow", "lastRow" },
    { "nwCell", "nwCell" },
    { "neCell", "neCell" },
    { "swCell", "swCell" },
    { "seCell", "seCell" },
  }
  for i = 1, #order do
    local flag, key = order[i][1], order[i][2]
    if flags[flag] then
      local node = cond[key] or cond[key:lower()]
      if node then
        overlay_rpr(state, M.parse_rpr(node.rPr or node), layer_prefix .. ":" .. key)
      end
    end
  end
  if warnings then
    -- unused; kept for signature stability
  end
end

local function empty_state()
  return {
    fonts = {},
    sz = nil,
    szCs = nil,
    color = nil,
    highlight = nil,
    shd = nil,
    cs = nil,
    rtl = nil,
    lang = nil,
    provenance = {},
  }
end

local function resolve_font_slot(slot, theme_mod, theme, warnings, east_asia_lang)
  if not slot then
    return nil
  end
  if slot.kind == "theme" then
    local r = theme_mod.resolve_font(slot.token, theme, east_asia_lang)
    if r.warning then
      warnings[#warnings + 1] = r.warning
    end
    return {
      kind = "theme",
      token = slot.token,
      name = r.effective,
      unresolved = r.unresolved and true or false,
      layer = slot.layer,
    }
  end
  return {
    kind = "name",
    name = slot.name,
    unresolved = false,
    layer = slot.layer,
  }
end

local function resolve_color_value(spec, theme_mod, theme, warnings)
  if not spec then
    return nil
  end
  if spec.auto or (spec.val and tostring(spec.val):lower() == "auto") then
    -- themeColor present ⇒ ignore val for effective RGB, but auto+theme is unusual
    if nonempty(spec.themeColor) and tostring(spec.themeColor):lower() ~= "none" then
      local r = theme_mod.resolve_color(spec, theme)
      if r.warning then
        warnings[#warnings + 1] = r.warning
      end
      if r.unresolved then
        return { kind = "auto", sourceVal = spec.val, themeColor = spec.themeColor }
      end
      return {
        kind = "rgb",
        rgb = r.effective,
        themeColor = spec.themeColor,
        sourceVal = spec.val,
        algorithmVersion = r.algorithmVersion,
      }
    end
    return { kind = "auto", sourceVal = spec.val }
  end
  if nonempty(spec.themeColor) then
    local r = theme_mod.resolve_color(spec, theme)
    if r.warning then
      warnings[#warnings + 1] = r.warning
    end
    if r.unresolved then
      return {
        kind = "unresolved",
        themeColor = spec.themeColor,
        sourceVal = spec.val,
        token = spec.themeColor,
      }
    end
    return {
      kind = "rgb",
      rgb = r.effective,
      themeColor = spec.themeColor,
      sourceVal = spec.val,
      algorithmVersion = r.algorithmVersion,
      usedGolden = r.usedGolden,
      usedExplicitFallback = r.usedExplicitFallback,
    }
  end
  local hex = theme_mod.normalize_hex(spec.val)
  if hex then
    return { kind = "rgb", rgb = hex, sourceVal = spec.val }
  end
  if spec.val then
    warnings[#warnings + 1] = {
      code = "COLOR_ILLEGAL",
      severity = "warning",
      stage = "resolve",
      property = "color",
      action = "left-unresolved",
      message = "illegal color val " .. tostring(spec.val),
    }
    return { kind = "unresolved", sourceVal = spec.val }
  end
  return nil
end

local function resolve_shd(spec, theme_mod, theme, warnings, color_mod)
  if not spec then
    return nil
  end
  local val = spec.val and tostring(spec.val) or nil
  local pct = color_mod.parse_pct_shd and color_mod.parse_pct_shd(val) or nil
  if pct then
    local fill_hex = "FFFFFF"
    if nonempty(spec.themeFill) then
      local rf = theme_mod.resolve_color({
        val = spec.fill,
        themeColor = spec.themeFill,
        themeTint = spec.themeFillTint,
        themeShade = spec.themeFillShade,
      }, theme)
      if not rf.unresolved and rf.effective then
        fill_hex = rf.effective
      end
    elseif spec.fill and tostring(spec.fill):lower() ~= "auto" then
      fill_hex = theme_mod.normalize_hex(spec.fill) or "FFFFFF"
    end
    local fg_hex = "000000"
    if nonempty(spec.themeColor) then
      local rc = theme_mod.resolve_color({
        val = spec.color,
        themeColor = spec.themeColor,
        themeTint = spec.themeTint,
        themeShade = spec.themeShade,
      }, theme)
      if not rc.unresolved and rc.effective then
        fg_hex = rc.effective
      end
    elseif spec.color and tostring(spec.color):lower() ~= "auto" then
      fg_hex = theme_mod.normalize_hex(spec.color) or "000000"
    end
    return { kind = "solid", rgb = color_mod.blend_pct_rgb(fill_hex, fg_hex, pct), val = val, approximated = true }
  end
  if val and not color_mod.is_solid_shd(val) then
    return { kind = "unsupported", val = val, fill = spec.fill }
  end
  if val and (val:lower() == "nil" or val:lower() == "nilval") then
    return { kind = "clear", val = val }
  end
  local fill_spec = {
    val = spec.fill,
    themeColor = spec.themeFill,
    themeTint = spec.themeFillTint,
    themeShade = spec.themeFillShade,
  }
  if nonempty(spec.themeFill) then
    local r = theme_mod.resolve_color(fill_spec, theme)
    if r.warning then
      warnings[#warnings + 1] = r.warning
    end
    if r.unresolved then
      local fb = theme_mod.normalize_hex(spec.fill)
      if fb then
        warnings[#warnings + 1] = {
          code = "COLOR_USED_EXPLICIT_FALLBACK",
          severity = "warning",
          stage = "resolve",
          property = "shd",
          action = "used-explicit-fallback",
          message = "themeFill unresolved; used explicit fill",
        }
        return { kind = "solid", rgb = fb, val = val }
      end
      return { kind = "unresolved", val = val }
    end
    return { kind = "solid", rgb = r.effective, val = val, algorithmVersion = r.algorithmVersion }
  end
  local fill = spec.fill and tostring(spec.fill) or nil
  if fill and fill:lower() == "auto" then
    return { kind = "clear", val = val }
  end
  local hex = theme_mod.normalize_hex(fill)
  if hex then
    return { kind = "solid", rgb = hex, val = val }
  end
  if val and (val:lower() == "clear" or val:lower() == "solid") and not fill then
    return { kind = "clear", val = val }
  end
  if not fill and not val then
    return nil
  end
  return { kind = "clear", val = val }
end

local function default_para_style_id(styles)
  for k, st in pairs(styles or {}) do
    if type(st) == "table" and (st.type == "paragraph" or st.type == nil) then
      local def = st.default
      if def == "1" or def == true or def == "true" then
        return tostring(st.id or k)
      end
    end
  end
  return nil
end

function M.resolve(source_attrs, context, protocol, deps)
  deps = deps or {}
  local theme_mod = deps.theme
  local color_mod = deps.color
  local size_mod = deps.size
  protocol = protocol or {}
  local warnings = {}
  local direct
  if type(source_attrs) == "table" and source_attrs.sz ~= nil or type(source_attrs) == "table" and source_attrs.fonts then
    -- already parsed rPr-like
    if source_attrs.rid or source_attrs.context or source_attrs.rStyle or source_attrs.fonts or source_attrs.sz then
      direct = source_attrs
    else
      direct = M.parse_run_attrs(source_attrs)
    end
  else
    direct = M.parse_run_attrs(source_attrs)
  end
  if type(source_attrs) == "table" and source_attrs["data-docx-rid"] then
    direct = M.parse_run_attrs(source_attrs)
  end

  local state = empty_state()
  local styles = protocol.styles or {}
  local theme = protocol.theme or {}
  local doc_defaults = protocol.docDefaults or protocol.doc_defaults
    or protocol["doc-defaults"] or {}
  overlay_rpr(state, M.parse_rpr(doc_defaults.rPr or doc_defaults), "docDefaults")

  -- Each basedOn chain contributes only its final declaration. An
  -- omitted toggle leaves the incoming value (including nil) untouched.
  local defaults = { bold = state.bold, italic = state.italic }
  local function apply_chain(chain, prefix)
    local incoming = { bold = state.bold, italic = state.italic }
    local declared = {}
    for _, style in ipairs(chain) do
      local parsed = M.parse_rpr(style.rPr)
      if parsed then
        for _, key in ipairs({ "bold", "italic" }) do
          if parsed[key] ~= nil then declared[key] = parsed[key] end
        end
      end
      overlay_rpr(state, parsed, prefix .. tostring(style.id))
    end
    for key, value in pairs(declared) do
      state[key] = ((incoming[key] == true) ~= value) ~= (defaults[key] == true)
    end
  end

  context = context or {}
  local tbl_ctx = type(context.table) == "table" and context.table or nil
  local tbl_style_id = context.tblStyle or (tbl_ctx and tbl_ctx.style)
  local in_table = truthy(context.inTable) or nonempty(tbl_style_id) or tbl_ctx ~= nil
  if in_table and nonempty(tbl_style_id) then
    local chain = M.style_chain(styles, tbl_style_id, "table", warnings)
    for i = 1, #chain do
      apply_table_style(state, chain[i], context, "table-style", warnings)
    end
  end

  -- numbering lvl/rPr is symbol-only: stored, not applied
  local para_style_id = context.paraStyle or context.pStyle
  if not nonempty(para_style_id) then para_style_id = default_para_style_id(styles) end
  local para_pBdrBottom = nil
  if nonempty(para_style_id) then
    local chain = M.style_chain(styles, para_style_id, "paragraph", warnings)
    apply_chain(chain, "paragraph-style:")
    for _, style in ipairs(chain) do
      if style.pBdrBottom ~= nil then para_pBdrBottom = parse_bdr(style.pBdrBottom) end
    end
  end

  local char_id = (direct and direct.rStyle) or context.charStyle or context.rStyle
  if nonempty(char_id) then
    apply_chain(M.style_chain(styles, char_id, "character", warnings), "character-style:")
  end

  if direct then
    overlay_rpr(state, {
      fonts = direct.fonts,
      sz = direct.sz,
      szCs = direct.szCs,
      color = direct.color,
      highlight = direct.highlight,
      shd = direct.shd,
      cs = direct.cs,
      rtl = direct.rtl,
      lang = direct.lang,
      hint = direct.hint,
      bold = direct.bold,
      italic = direct.italic,
      vanish = direct.vanish,
      webHidden = direct.webHidden,
      caps = direct.caps,
      dstrike = direct.dstrike,
      u = direct.u,
      uColor = direct.uColor,
      position = direct.position,
      spacing = direct.spacing,
      w = direct.w,
      em = direct.em,
      bdr = direct.bdr,
      shadow = direct.shadow,
      outline = direct.outline,
      imprint = direct.imprint,
      emboss = direct.emboss,
    }, "direct")
  end

  -- mark rPr is stored only
  local mark = context.markRpr or context.mark_rPr
  if type(context.pPr) == "table" and context.pPr.rPr then
    mark = mark or context.pPr.rPr
  end

  local east_asia_lang = (type(state.lang) == "table" and state.lang.eastAsia)
    or (type(protocol.settings) == "table" and type(protocol.settings.themeFontLang) == "table" and protocol.settings.themeFontLang.eastAsia)
    or (type(doc_defaults.rPr) == "table" and type(doc_defaults.rPr.lang) == "table" and doc_defaults.rPr.lang.eastAsia)

  local fonts_out = {}
  if theme_mod then
    fonts_out.ascii = resolve_font_slot(state.fonts.ascii, theme_mod, theme, warnings, east_asia_lang)
    fonts_out.hAnsi = resolve_font_slot(state.fonts.hAnsi, theme_mod, theme, warnings, east_asia_lang)
    fonts_out.eastAsia = resolve_font_slot(state.fonts.eastAsia, theme_mod, theme, warnings, east_asia_lang)
    fonts_out.cs = resolve_font_slot(state.fonts.cs, theme_mod, theme, warnings, east_asia_lang)
  else
    fonts_out = state.fonts
  end
  fonts_out.hint = state.fonts.hint or (direct and direct.hint)

  local sz_pt, sz_err, sz_cs_pt, sz_cs_err
  if size_mod then
    if state.sz ~= nil then
      sz_pt, sz_err = size_mod.half_points_to_pt(state.sz)
      if sz_err == "illegal" then
        warnings[#warnings + 1] = {
          code = "SIZE_ILLEGAL",
          severity = "warning",
          stage = "resolve",
          property = "size",
          action = "left-unresolved",
          message = "illegal sz " .. tostring(state.sz),
        }
      end
    end
    if state.szCs ~= nil then
      sz_cs_pt, sz_cs_err = size_mod.half_points_to_pt(state.szCs)
      if sz_cs_err == "illegal" then
        warnings[#warnings + 1] = {
          code = "SIZE_ILLEGAL",
          severity = "warning",
          stage = "resolve",
          property = "size",
          action = "left-unresolved",
          message = "illegal szCs " .. tostring(state.szCs),
        }
      end
    end
  end

  local color_out
  if theme_mod then
    color_out = resolve_color_value(state.color, theme_mod, theme, warnings)
  end

  local highlight_out
  if state.highlight ~= nil then
    local name = tostring(state.highlight)
    if name:lower() == "none" then
      highlight_out = { kind = "none" }
    elseif color_mod then
      local rgb = color_mod.highlight_rgb(name)
      if rgb and rgb ~= "none" then
        highlight_out = { kind = "named", name = name, rgb = rgb }
      elseif rgb == "none" then
        highlight_out = { kind = "none" }
      else
        warnings[#warnings + 1] = {
          code = "HIGHLIGHT_UNKNOWN",
          severity = "warning",
          stage = "resolve",
          property = "highlight",
          action = "left-unresolved",
          message = "unknown highlight " .. name,
        }
      end
    end
  end

  local shd_out
  if state.shd and theme_mod and color_mod then
    shd_out = resolve_shd(state.shd, theme_mod, theme, warnings, color_mod)
  end

  local effective = {
    fonts = fonts_out,
    hint = fonts_out.hint,
    sz_hp = state.sz,
    sz_cs_hp = state.szCs,
    sz_pt = sz_pt,
    sz_cs_pt = sz_cs_pt,
    color = color_out,
    highlight = highlight_out,
    shd = shd_out,
    cs = truthy(state.cs),
    rtl = truthy(state.rtl),
    lang = state.lang,
    provenance = state.provenance,
    markRpr = mark,
    bold = state.bold,
    italic = state.italic,
    vanish = state.vanish,
    webHidden = state.webHidden,
    caps = state.caps,
    dstrike = state.dstrike,
    u = state.u,
    uColor = state.uColor,
    position = state.position,
    spacing = state.spacing,
    w = state.w,
    em = state.em,
    bdr = state.bdr,
    shadow = state.shadow,
    outline = state.outline,
    imprint = state.imprint,
    emboss = state.emboss,
    pBdrBottom = para_pBdrBottom,
  }

  return {
    unresolved = false,
    source = direct,
    effective = effective,
    provenance = state.provenance,
    warnings = warnings,
    context = context,
  }
end

local function overlay_ppr_map(dst, src, key)
  if type(src) ~= "table" then
    return
  end
  dst[key] = dst[key] or {}
  for k, v in pairs(src) do
    dst[key][k] = v
  end
end

local function overlay_ppr(state, ppr)
  if type(ppr) ~= "table" then
    return
  end
  local scalar_keys = {
    "jc", "contextualSpacing", "pageBreakBefore", "keepNext", "keepLines",
    "widowControl", "kinsoku", "overflowPunct", "autoSpaceDE", "autoSpaceDN",
    "textAlignment", "outlineLvl", "bidi",
  }
  for i = 1, #scalar_keys do
    local k = scalar_keys[i]
    if ppr[k] ~= nil then
      state[k] = ppr[k]
    end
  end
  overlay_ppr_map(state, ppr.ind, "ind")
  overlay_ppr_map(state, ppr.spacing, "spacing")
  overlay_ppr_map(state, ppr.framePr, "framePr")
  if type(ppr.tabs) == "table" and #ppr.tabs > 0 then
    state.tabs = ppr.tabs
  end
  if type(ppr.pBdr) == "table" then
    state.pBdr = state.pBdr or {}
    for _, side in ipairs({ "top", "left", "bottom", "right", "between" }) do
      if type(ppr.pBdr[side]) == "table" then
        state.pBdr[side] = ppr.pBdr[side]
      end
    end
  end
  if type(ppr.shd) == "table" then
    state.shd = ppr.shd
  end
end

function M.resolve_paragraph(context, protocol, deps)
  deps = deps or {}
  local theme_mod = deps.theme
  local color_mod = deps.color
  protocol = protocol or {}
  context = context or {}
  local styles = protocol.styles or {}
  local theme = protocol.theme or {}
  local doc_defaults = protocol.docDefaults or protocol.doc_defaults
    or protocol["doc-defaults"] or {}
  local warnings = {}
  local state = {}

  if type(doc_defaults.pPr) == "table" then
    overlay_ppr(state, doc_defaults.pPr)
  end
  local jc_from_defaults = state.jc ~= nil
  local jc_explicit = false

  -- Table paragraph alignment precedes paragraph styles and direct pPr.
  local tbl = type(context.table) == "table" and context.table or nil
  local table_id = context.tblStyle or (tbl and tbl.style)
  if nonempty(table_id) then
    local flags = context_flags(tbl or context)
    local chain = M.style_chain(styles, table_id, "table", warnings)
    local function align(style)
      if style and style.pPr and nonempty(style.pPr.jc) then
        state.jc, jc_explicit = style.pPr.jc, true
      end
    end
    for _, style in ipairs(chain) do align(style) end
    for _, key in ipairs({ "wholeTable", "band1Vert", "band2Vert", "band1Horz", "band2Horz",
        "firstCol", "lastCol", "firstRow", "lastRow", "nwCell", "neCell", "swCell", "seCell" }) do
      if key == "wholeTable" or flags[key] then
        for _, style in ipairs(chain) do
          local cond = cond_map(style)
          align(cond[key] or cond[key:lower()])
        end
      end
    end
  end

  local def_id = default_para_style_id(styles)
  local para_style_id = context.paraStyle or context.pStyle
  if nonempty(para_style_id) then
    local chain = M.style_chain(styles, para_style_id, "paragraph", warnings)
    for i = 1, #chain do
      if type(chain[i].pPr) == "table" then
        if chain[i].pPr.jc ~= nil then jc_explicit = true end
        overlay_ppr(state, chain[i].pPr)
      elseif chain[i].pBdrBottom ~= nil then
        overlay_ppr(state, { pBdr = { bottom = chain[i].pBdrBottom } })
      end
    end
  elseif def_id then
    local chain = M.style_chain(styles, def_id, "paragraph", warnings)
    for i = 1, #chain do
      if type(chain[i].pPr) == "table" then
        if chain[i].pPr.jc ~= nil then jc_explicit = true end
        overlay_ppr(state, chain[i].pPr)
      end
    end
  end

  local direct_ppr = type(context.pPr) == "table" and context.pPr or nil
  if direct_ppr then
    if direct_ppr.jc ~= nil then jc_explicit = true end
    overlay_ppr(state, direct_ppr)
  end
  state.jcFromDefaults = jc_from_defaults and not jc_explicit

  local shd_out = nil
  if state.shd and theme_mod and color_mod then
    shd_out = resolve_shd(state.shd, theme_mod, theme, warnings, color_mod)
  end

  local pBdr_out = nil
  if type(state.pBdr) == "table" then
    pBdr_out = {}
    local any_bdr = false
    for _, side in ipairs({ "top", "left", "bottom", "right", "between" }) do
      local b = state.pBdr[side]
      if type(b) == "table" and b.val and tostring(b.val):lower() ~= "none" then
        local bcol = (b.color and theme_mod and theme_mod.normalize_hex(b.color))
          and ("#" .. theme_mod.normalize_hex(b.color)) or "currentColor"
        pBdr_out[side] = {
          val = tostring(b.val),
          sz = tonumber(b.sz) or 4,
          color = bcol,
          space = tonumber(b.space) or 1,
        }
        any_bdr = true
      end
    end
    if not any_bdr then
      pBdr_out = nil
    end
  end

  state.shdResolved = shd_out
  state.pBdrResolved = pBdr_out

  return {
    effective = state,
    paraStyleId = nonempty(para_style_id) and tostring(para_style_id) or def_id,
    direct = direct_ppr,
    warnings = warnings,
  }
end

M.ATTR = ATTR
M.attr_of = attr_of
M.context_flags = context_flags
M.cond_map = cond_map
M.parse_tbl_borders = parse_tbl_borders
M.parse_tbl_cell_mar = parse_tbl_cell_mar
M.parse_bdr = parse_bdr
M.resolve_shd = resolve_shd
M.resolve_color_value = resolve_color_value

return M
