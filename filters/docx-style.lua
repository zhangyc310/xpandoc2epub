-- pandoc-plus · filters/docx-style.lua
-- Single entry. Loads lib/ relative to this script (PANDOC_SCRIPT_FILE), never cwd.
-- Reads Meta inside Pandoc(); does not assume a Meta callback runs before Span.
-- Missing/unknown-major schema: structured diagnostic, identity AST, no invented CSS.
-- normalize(normalize(A)) is identity on already-normalized runs.

local schema, resolve, theme, font, size, color, css, diagnostics, para_mod, table_mod, numbering_mod, section_mod, drawing_mod, chart_mod, fields_mod, east_asian

local function join_path(dir, a, b)
  if pandoc and pandoc.path and pandoc.path.join then
    local parts = { dir, a }
    if b then
      parts[#parts + 1] = b
    end
    return pandoc.path.join(parts)
  end
  local sep = package.config:sub(1, 1)
  if b then
    return dir .. sep .. a .. sep .. b
  end
  return dir .. sep .. a
end

local function script_path()
  if type(PANDOC_SCRIPT_FILE) == "string" and PANDOC_SCRIPT_FILE ~= "" then
    return PANDOC_SCRIPT_FILE
  end
  local info = debug.getinfo(1, "S")
  local src = info and info.source
  if type(src) == "string" and src:sub(1, 1) == "@" then
    local p = src:sub(2)
    if p:match("docx%-style%.lua$") then
      return p
    end
  end
  return nil
end

local function script_directory()
  local p = script_path()
  if not p then
    return nil, "PANDOC_SCRIPT_FILE unset; refusing to load lib/ from cwd"
  end
  if pandoc and pandoc.path and pandoc.path.directory then
    return pandoc.path.directory(p)
  end
  local dir = p:match("^(.*)[/\\][^/\\]+$")
  if not dir or dir == "" then
    return nil, "cannot derive directory from " .. p
  end
  return dir
end

local function load_lib(dir, name)
  local path = join_path(dir, "lib", name .. ".lua")
  local chunk, err = loadfile(path)
  if not chunk then
    error("docx-style.lua: cannot load " .. path .. " (" .. tostring(err) .. "); no cwd fallback")
  end
  return chunk()
end

local function init_libs()
  if schema then
    return true
  end
  local dir, err = script_directory()
  if not dir then
    return false, err
  end
  schema = load_lib(dir, "schema")
  resolve = load_lib(dir, "resolve")
  theme = load_lib(dir, "theme")
  font = load_lib(dir, "font")
  size = load_lib(dir, "size")
  color = load_lib(dir, "color")
  css = load_lib(dir, "css")
  diagnostics = load_lib(dir, "diagnostics")
  para_mod = load_lib(dir, "para")
  table_mod = load_lib(dir, "table")
  numbering_mod = load_lib(dir, "numbering")
  section_mod = load_lib(dir, "section")
  drawing_mod = load_lib(dir, "drawing")
  chart_mod = load_lib(dir, "chart")
  fields_mod = load_lib(dir, "fields")
  east_asian = load_lib(dir, "east-asian")
  east_asian.is_wide = load_lib(dir, "east-asian-width")
  return true
end

local function copy_attr_map(el)
  local attrs = {}
  if el == nil then
    return attrs
  end
  local ok, src = pcall(function()
    return el.attributes
  end)
  if not ok or src == nil then
    return attrs
  end
  for k, v in pairs(src) do
    if type(k) == "string" then
      attrs[k] = v
    end
  end
  return attrs
end

local function extra_classes(el)
  local extra = {}
  if el == nil then
    return extra
  end
  local ok, classes = pcall(function()
    return el.classes
  end)
  if not ok or classes == nil then
    return extra
  end
  for i = 1, #classes do
    local c = classes[i]
    if c ~= "docx-source-run" and c ~= "docx-normalized-run" and not tostring(c):match("^docx%-s%-")
      and c ~= "docx-size-absolute" then
      extra[#extra + 1] = c
    end
  end
  return extra
end

local function valid_bcp47(tag)
  return type(tag) == "string" and #tag >= 2 and #tag <= 35 and tag:match("^[A-Za-z][A-Za-z0-9%-]*$") ~= nil
end

local function content_has_letters(inlines, slot)
  local s = pandoc.utils.stringify(inlines or {}) or ""
  if s == "" then
    return false
  end
  if slot == "ascii" or slot == "hAnsi" then
    return s:match("[A-Za-z]") ~= nil
  end
  for _, cp in utf8.codes(s) do
    if cp > 0x7F then
      -- Exclude general punctuation / CJK punctuation / symbols only spans
      local is_punct = (cp >= 0x2000 and cp <= 0x206F) or (cp >= 0x3000 and cp <= 0x303F) or (cp >= 0xFF01 and cp <= 0xFF0F) or (cp >= 0xFF1A and cp <= 0xFF20)
      if not is_punct then
        return true
      end
    end
  end
  return false
end

local function is_spaceless_script_para(inlines)
  local s = pandoc.utils.stringify(inlines or {}) or ""
  if s == "" then
    return false
  end
  local sea, total = 0, 0
  for _, cp in utf8.codes(s) do
    if cp > 0x20 then
      total = total + 1
      if (cp >= 0x0E00 and cp <= 0x0EFF) -- Thai, Lao
        or (cp >= 0x1780 and cp <= 0x17FF) -- Khmer
        or (cp >= 0x1000 and cp <= 0x109F) -- Myanmar
      then
        sea = sea + 1
      end
    end
  end
  return sea >= 6 and sea * 2 >= total
end

local function choose_run_lang(content, effective, slot, walk_ctx)
  if type(effective) ~= "table" or type(effective.lang) ~= "table" then
    return nil
  end
  local tag
  if slot == "eastAsia" then
    tag = effective.lang.eastAsia
  elseif slot == "cs" then
    tag = effective.lang.bidi
  else
    tag = effective.lang.val
  end
  if not valid_bcp47(tag) then
    return nil
  end
  local doc_lang = walk_ctx and walk_ctx.doc_lang or nil
  if doc_lang and tag:lower() == doc_lang:lower() then
    return nil
  end
  if not content_has_letters(content, slot) then
    return nil
  end
  if slot == "ascii" or slot == "hAnsi" then
    local prov = effective.provenance and effective.provenance.lang_val or nil
    if prov == "docDefaults" then
      -- Only emit inherited docDefaults Latin lang when document root is a different primary language
      local doc_prim = doc_lang and doc_lang:match("^([A-Za-z]+)")
      local tag_prim = tag:match("^([A-Za-z]+)")
      if not doc_prim or not tag_prim or doc_prim:lower() == tag_prim:lower() then
        return nil
      end
    end
  end
  return tag
end

local function make_span(content, el, style_class, abs_flag, run_lang)
  local classes = pandoc.List()
  classes:insert("docx-normalized-run")
  if style_class then
    classes:insert(style_class)
  end
  if abs_flag then
    classes:insert("docx-size-absolute")
  end
  local extra = extra_classes(el)
  for i = 1, #extra do
    classes:insert(extra[i])
  end
  local attrs = copy_attr_map(el)
  if run_lang and not attrs.lang then
    attrs.lang = run_lang
  end
  return pandoc.Span(content, pandoc.Attr(el.identifier or "", classes, attrs))
end

local function char_count(inlines)
  local n = 0
  if inlines == nil then
    return 0
  end
  for i = 1, #inlines do
    local el = inlines[i]
    local t = el.t
    if t == "Str" then
      n = n + (utf8.len(el.text) or #el.text)
    elseif t == "Space" or t == "SoftBreak" then
      n = n + 1
    elseif t == "Note" or t == "Code" or t == "Math" or t == "RawInline" then
      -- excluded
    elseif t == "Image" then
      n = n + char_count(el.caption)
    elseif t == "Link" or t == "Span" or t == "Emph" or t == "Strong" or t == "Strikeout"
      or t == "Underline" or t == "SmallCaps" or t == "Superscript" or t == "Subscript"
      or t == "Quoted" or t == "Cite" then
      n = n + char_count(el.content)
    end
  end
  return n
end

local function is_plain_text(inlines)
  if inlines == nil then
    return true
  end
  for i = 1, #inlines do
    local t = inlines[i].t
    if t ~= "Str" and t ~= "Space" and t ~= "SoftBreak" and t ~= "LineBreak" then
      return false
    end
  end
  return true
end

local function lookup_context(protocol, ctx_id)
  if not ctx_id or ctx_id == "" or type(protocol) ~= "table" then
    return {}
  end
  local bag = protocol.contexts
  if type(bag) ~= "table" then
    return {}
  end
  return bag[ctx_id] or bag[tostring(ctx_id)] or {}
end

local function promote_strict(warnings, config, effective)
  if not config.strict or type(warnings) ~= "table" then
    return
  end
  for i = 1, #warnings do
    local w = warnings[i]
    local prop = w.property
    local requested = (prop == "font" and config.preserve_font)
      or (prop == "color" and config.preserve_color)
      or (prop == "size" and config.preserve_size)
      or (prop == "highlight" and config.preserve_highlight)
      or (prop == "shd" and config.preserve_highlight)
    if requested and w.severity ~= "error" then
      w.severity = "error"
      w.message = (w.message or "") .. " (docx-strict)"
    end
  end
  if effective and effective.color and effective.color.kind == "unresolved" and config.preserve_color then
    diagnostics.emit({
      code = "STRICT_UNRESOLVED",
      severity = "error",
      stage = "resolve",
      property = "color",
      action = "left-unresolved",
      message = "unresolved color under docx-strict; not invented",
    })
  end
end

local function decls_for(effective, slot, config, walk_ctx)
  local decls = {}
  slot = slot or "ascii"
  if config.preserve_font and config.font_mode == "source" then
    local fam, warn = font.family_for_slot(effective.fonts, slot, "source")
    if fam then
      decls[#decls + 1] = { property = "font-family", value = fam }
      local unverified = font.unverified_file_warning(fam)
      if unverified then
        diagnostics.emit(unverified)
      end
    elseif warn then
      diagnostics.emit(warn)
    end
  end
  if config.preserve_size and config.size_mode ~= "off" then
    local pt
    if slot == "cs" then
      pt = effective.sz_cs_pt or effective.sz_pt
    else
      pt = effective.sz_pt
    end
    local hp = (slot == "cs") and (effective.sz_cs_hp or effective.sz_hp) or effective.sz_hp
    local plan = size.plan({ sz_hp = hp }, {
      base_pt = config.base_pt,
      scale_profile = config.scale_profile,
      size_mode = config.size_mode,
      in_header = walk_ctx.in_header,
      in_script = walk_ctx.in_script,
      parent_pt = walk_ctx.parent_pt,
    })
    if plan.warning then
      diagnostics.emit(plan.warning)
    end
    if plan.cssFontSize then
      decls[#decls + 1] = { property = "font-size", value = plan.cssFontSize }
    end
    if not pt and hp then
      -- already diagnosed
    end
  end
  if config.preserve_color then
    local pol = color.policy_css({ color = effective.color }, config.color_mode)
    if pol.warnings then
      diagnostics.emit_all(pol.warnings)
    end
    if type(pol.css) == "table" then
      for i = 1, #pol.css do
        if pol.css[i].property == "color" then
          decls[#decls + 1] = pol.css[i]
        end
      end
    end
  end
  if config.preserve_highlight then
    local pol = color.policy_css({ highlight = effective.highlight, shd = effective.shd }, "source")
    if pol.warnings then
      diagnostics.emit_all(pol.warnings)
    end
    if type(pol.css) == "table" then
      for i = 1, #pol.css do
        if pol.css[i].property == "background-color" then
          decls[#decls + 1] = pol.css[i]
        end
      end
    end
  end
  if effective.bold ~= nil and (effective.provenance and effective.provenance.bold ~= "direct" or effective.bold == false) then
    decls[#decls + 1] = { property = "font-weight", value = effective.bold and "bold" or "normal" }
  end
  if effective.italic ~= nil and (effective.provenance and effective.provenance.italic ~= "direct" or effective.italic == false) then
    decls[#decls + 1] = { property = "font-style", value = effective.italic and "italic" or "normal" }
  end
  if effective.caps == true then
    decls[#decls + 1] = { property = "text-transform", value = "uppercase" }
  elseif effective.caps == false then
    decls[#decls + 1] = { property = "text-transform", value = "none" }
  end
  local deco_lines = {}
  local u_val = effective.u and tostring(effective.u):lower() or nil
  if u_val and u_val ~= "none" then
    deco_lines[#deco_lines + 1] = "underline"
    local u_style
    if u_val == "double" then
      u_style = "double"
    elseif u_val == "dotted" then
      u_style = "dotted"
    elseif u_val == "wave" then
      u_style = "wavy"
    elseif u_val == "dash" or u_val == "dotdash" then
      u_style = "dashed"
    elseif u_val == "thick" then
      u_style = "solid"
      decls[#decls + 1] = { property = "text-decoration-thickness", value = "2px" }
    elseif u_val == "single" or u_val == "words" then
      u_style = "solid"
    end
    if u_style and (u_val ~= "single" or effective.uColor) then
      decls[#decls + 1] = { property = "text-decoration-style", value = u_style }
    end
    if effective.uColor then
      local hx = theme.normalize_hex(effective.uColor)
      if hx then
        decls[#decls + 1] = { property = "text-decoration-color", value = "#" .. hx }
      end
    end
  end
  if effective.dstrike == true then
    deco_lines[#deco_lines + 1] = "line-through"
    decls[#decls + 1] = { property = "text-decoration-style", value = "double" }
  end
  if #deco_lines > 0 then
    decls[#decls + 1] = { property = "text-decoration-line", value = table.concat(deco_lines, " ") }
  end
  if effective.position then
    local hp = tonumber(effective.position)
    if hp and hp ~= 0 then
      local pt = -hp / 2
      decls[#decls + 1] = { property = "position", value = "relative" }
      decls[#decls + 1] = { property = "top", value = string.format("%.2f", pt):gsub("%.?0+$", "") .. "pt" }
    end
  end
  if effective.spacing then
    local tw = tonumber(effective.spacing)
    if tw and tw ~= 0 then
      local pt = tw / 20
      decls[#decls + 1] = { property = "letter-spacing", value = string.format("%.2f", pt):gsub("%.?0+$", "") .. "pt" }
    end
  end
  if effective.w then
    local pct = tonumber(effective.w)
    if pct and pct > 0 and pct ~= 100 then
      local sc = pct / 100
      decls[#decls + 1] = { property = "display", value = "inline-block" }
      decls[#decls + 1] = { property = "transform", value = "scaleX(" .. string.format("%.3f", sc):gsub("%.?0+$", "") .. ")" }
      decls[#decls + 1] = { property = "transform-origin", value = "left center" }
    end
  end
  if type(effective.bdr) == "table" and effective.bdr.val and tostring(effective.bdr.val):lower() ~= "none" then
    local bval = tostring(effective.bdr.val):lower()
    local bcol = (effective.bdr.color and theme.normalize_hex(effective.bdr.color)) and ("#" .. theme.normalize_hex(effective.bdr.color)) or "currentColor"
    local bsz = tonumber(effective.bdr.sz) or 4
    local bw = string.format("%.2f", math.max(0.5, bsz / 8)):gsub("%.?0+$", "") .. "pt"
    local bstyle = "solid"
    if bval == "double" then
      bstyle = "double"
      bw = "2.5pt"
    elseif bval == "dotted" then
      bstyle = "dotted"
    elseif bval == "dashed" or bval == "dash" then
      bstyle = "dashed"
    end
    decls[#decls + 1] = { property = "border", value = bw .. " " .. bstyle .. " " .. bcol }
    decls[#decls + 1] = { property = "padding", value = "0 1px" }
  end
  if effective.em then
    local emv = tostring(effective.em):lower()
    if emv == "dot" then
      decls[#decls + 1] = { property = "text-emphasis", value = "filled dot" }
      decls[#decls + 1] = { property = "text-emphasis-position", value = "under right" }
      decls[#decls + 1] = { property = "-webkit-text-emphasis", value = "filled dot" }
      decls[#decls + 1] = { property = "-webkit-text-emphasis-position", value = "under right" }
    elseif emv == "comma" then
      decls[#decls + 1] = { property = "text-emphasis", value = "'\\3001'" }
      decls[#decls + 1] = { property = "text-emphasis-position", value = "over right" }
      decls[#decls + 1] = { property = "-webkit-text-emphasis", value = "'\\3001'" }
      decls[#decls + 1] = { property = "-webkit-text-emphasis-position", value = "over right" }
    elseif emv == "circle" then
      decls[#decls + 1] = { property = "text-emphasis", value = "open circle" }
      decls[#decls + 1] = { property = "text-emphasis-position", value = "under right" }
      decls[#decls + 1] = { property = "-webkit-text-emphasis", value = "open circle" }
      decls[#decls + 1] = { property = "-webkit-text-emphasis-position", value = "under right" }
    end
  end
  if effective.outline == true then
    decls[#decls + 1] = { property = "color", value = "#FFFFFF" }
    decls[#decls + 1] = { property = "-webkit-text-stroke", value = "0.6px #000000" }
  elseif effective.imprint == true then
    decls[#decls + 1] = { property = "text-shadow", value = "-0.6px -0.6px 0 #555555, 0.6px 0.6px 0 #CCCCCC" }
  elseif effective.emboss == true then
    decls[#decls + 1] = { property = "text-shadow", value = "0.6px 0.6px 0 #555555, -0.6px -0.6px 0 #CCCCCC" }
  elseif effective.shadow == true then
    decls[#decls + 1] = { property = "text-shadow", value = "1.2px 1.2px 1.5px rgba(0,0,0,0.45)" }
  end
  return decls
end

local function unwrap_semantic_inlines(inlines, strip_bold, strip_italic)
  if type(inlines) ~= "table" or (not strip_bold and not strip_italic) then
    return inlines
  end
  local out = pandoc.List()
  for i = 1, #inlines do
    local x = inlines[i]
    if x.t == "Strong" and strip_bold then
      local inner = unwrap_semantic_inlines(x.content, strip_bold, strip_italic)
      for j = 1, #inner do out:insert(inner[j]) end
    elseif x.t == "Emph" and strip_italic then
      local inner = unwrap_semantic_inlines(x.content, strip_bold, strip_italic)
      for j = 1, #inner do out:insert(inner[j]) end
    elseif x.content and type(x.content) == "table" then
      x.content = unwrap_semantic_inlines(x.content, strip_bold, strip_italic)
      out:insert(x)
    else
      out:insert(x)
    end
  end
  return out
end

local function register_span(content, el, decls, config, effective, slot, walk_ctx)
  local strip_bold = effective and effective.bold == false
  local strip_italic = effective and effective.italic == false
  if strip_bold or strip_italic then
    content = unwrap_semantic_inlines(content, strip_bold, strip_italic)
  end
  local class, _canon = css.register(decls)
  local abs = config.size_mode == "absolute" and config.preserve_size or false
  -- only mark absolute when a font-size was emitted
  local has_size = false
  for i = 1, #decls do
    if decls[i].property == "font-size" then
      has_size = true
      break
    end
  end
  local run_lang = choose_run_lang(content, effective, slot, walk_ctx)
  return make_span(content, el, class, abs and has_size, run_lang)
end

local function split_plain_inlines(inlines, hint, cs_or_rtl)
  local segs = {}
  local function push(slot, inline)
    local last = segs[#segs]
    if last and last.slot == slot then
      last.inlines:insert(inline)
    else
      local lst = pandoc.List()
      lst:insert(inline)
      segs[#segs + 1] = { slot = slot, inlines = lst }
    end
  end
  for i = 1, #inlines do
    local el = inlines[i]
    if el.t == "Str" then
      if cs_or_rtl then
        push("cs", el)
      else
        local pieces = font.split_text(el.text, hint, false)
        for j = 1, #pieces do
          push(pieces[j].slot, pandoc.Str(pieces[j].text))
        end
      end
    elseif el.t == "Space" or el.t == "SoftBreak" or el.t == "LineBreak" then
      if #segs > 0 then
        segs[#segs].inlines:insert(el)
      else
        push(cs_or_rtl and "cs" or "ascii", el)
      end
    else
      push(cs_or_rtl and "cs" or "ascii", el)
    end
  end
  return segs
end

local function estimate_em_width(inlines)
  local w = 0
  if not inlines then
    return 0
  end
  for i = 1, #inlines do
    local x = inlines[i]
    if x.t == "Str" then
      for _, cp in utf8.codes(x.text) do
        if cp > 0x7F then
          w = w + 1.0
        else
          w = w + 0.55
        end
      end
    elseif x.t == "Space" then
      w = w + 0.3
    elseif x.content then
      w = w + estimate_em_width(x.content)
    end
  end
  return w
end

local function append_scale_margin(decls, content, effective)
  if not effective or not effective.w then
    return decls
  end
  local pct = tonumber(effective.w)
  if not pct or pct <= 0 or pct == 100 then
    return decls
  end
  local sc = pct / 100
  local em_w = estimate_em_width(content)
  if em_w > 0 then
    local delta = (sc - 1) * em_w
    decls[#decls + 1] = {
      property = "margin-right",
      value = string.format("%.2f", delta):gsub("%.?0+$", "") .. "em",
    }
  end
  return decls
end

local function normalize_run(el, protocol, config, walk_ctx)
  local attrs = copy_attr_map(el)
  local ctx_id = attrs["data-docx-context"]
  local context = lookup_context(protocol, ctx_id)
  local result = resolve.resolve(attrs, context, protocol, {
    theme = theme,
    color = color,
    size = size,
  })
  if result.warnings then
    diagnostics.emit_all(result.warnings)
  end
  local effective = result.effective or {}
  promote_strict(result.warnings, config, effective)
  if effective.vanish == true or effective.webHidden == true then
    return {}
  end
  local ruby_slot = east_asian.ruby(el, font, effective.hint)
  local u_val = effective.u and tostring(effective.u):lower() or nil
  -- The reader sometimes preserves an entire run as Strong(Underline(...)).
  -- Keep its semantic underline without painting a second line on the span.
  if u_val == "single" and not effective.uColor then
    local content = el.content
    while #content == 1 and (content[1].t == "Strong" or content[1].t == "Emph") do
      content = content[1].content
    end
    if #content == 1 and content[1].t == "Underline" then effective.u = nil end
  end
  if u_val == "words" and is_plain_text(el.content) then
    local out = {}
    for i = 1, #el.content do
      local item = el.content[i]
      if item.t == "Space" then
        local no_u = {}
        for k, v in pairs(effective) do no_u[k] = v end
        no_u.u = nil
        no_u.uColor = nil
        local decls = decls_for(no_u, "ascii", config, walk_ctx)
        out[#out + 1] = register_span(pandoc.List({ item }), el, decls, config, no_u, "ascii", walk_ctx)
      elseif item.t == "Str" then
        local hint = effective.hint
        local cs_or_rtl = effective.cs or effective.rtl
        local segs = split_plain_inlines(pandoc.List({ item }), hint, cs_or_rtl)
        for j = 1, #segs do
          local decls = decls_for(effective, segs[j].slot, config, walk_ctx)
          out[#out + 1] = register_span(segs[j].inlines, el, decls, config, effective, segs[j].slot, walk_ctx)
        end
      end
    end
    return out
  end
  local hint = effective.hint
  local has_inner_rtl = (#el.content == 1 and el.content[1].t == "Span" and el.content[1].attributes and el.content[1].attributes.dir == "rtl")
  local cs_or_rtl = effective.cs or effective.rtl or (effective.provenance and effective.provenance.rtl == nil and has_inner_rtl)
  local size_split = config.preserve_size and effective.sz_pt and effective.sz_cs_pt
    and effective.sz_pt ~= effective.sz_cs_pt
  local font_split = config.preserve_font and config.font_mode == "source"
  local should_split = is_plain_text(el.content) and not cs_or_rtl and (font_split or size_split)
  if should_split then
    local segs = split_plain_inlines(el.content, hint, false)
    if #segs == 0 then
      if walk_ctx and walk_ctx.is_dropcap_run then
        -- Remove position offset for drop cap so float aligns flush with top
        effective = (function()
          local cp = {}
          for k, v in pairs(effective) do cp[k] = v end
          cp.position = nil
          return cp
        end)()
      end
      local decls = append_scale_margin(decls_for(effective, "ascii", config, walk_ctx), el.content, effective)
      return { register_span(el.content, el, decls, config, effective, "ascii", walk_ctx) }
    end
    if #segs == 1 then
      if walk_ctx and walk_ctx.is_dropcap_run then
        local cp = {}
        for k, v in pairs(effective) do cp[k] = v end
        cp.position = nil
        effective = cp
      end
      local decls = append_scale_margin(decls_for(effective, segs[1].slot, config, walk_ctx), segs[1].inlines, effective)
      return { register_span(segs[1].inlines, el, decls, config, effective, segs[1].slot, walk_ctx) }
    end
    local out = {}
    for i = 1, #segs do
      local decls = append_scale_margin(decls_for(effective, segs[i].slot, config, walk_ctx), segs[i].inlines, effective)
      out[#out + 1] = register_span(segs[i].inlines, el, decls, config, effective, segs[i].slot, walk_ctx)
    end
    return out
  end
  local slot = cs_or_rtl and "cs" or ruby_slot or "ascii"
  -- Strong, Emph and Link can wrap a complete CJK run. Inspect the
  -- visible script without replacing any of the original inline nodes.
  if font_split and not cs_or_rtl and not ruby_slot and effective.fonts.eastAsia then
    local text = pandoc.utils.stringify(el.content):gsub("%s+", "")
    local pieces = font.split_text(text, hint, false)
    if #pieces == 1 and pieces[1].slot == "eastAsia" then slot = "eastAsia" end
  end
  if walk_ctx and walk_ctx.is_dropcap_run then
    local cp = {}
    for k, v in pairs(effective) do cp[k] = v end
    cp.position = nil
    effective = cp
  end
  local decls = append_scale_margin(decls_for(effective, slot, config, walk_ctx), el.content, effective)
  return { register_span(el.content, el, decls, config, effective, slot, walk_ctx) }
end

local function with_flag(ctx, key, value, fn)
  local prev = ctx[key]
  ctx[key] = value
  local r = fn()
  ctx[key] = prev
  return r
end

local process_inlines, process_blocks, process_block

process_inlines = function(inlines, ctx, protocol, config)
  local out = pandoc.List()
  if inlines == nil then
    return out
  end
  local newly_normalized = {}
  for i = 1, #inlines do
    local el = inlines[i]
    local t = el.t
    if t == "Span" then
      local is_tab = false
      if el.classes then
        for _, c in ipairs(el.classes) do
          if c == "docx-tab" then
            is_tab = true
            break
          end
        end
      end
      if el.classes:includes("docx-source-note") then
        local content = process_inlines(el.content, ctx, protocol, config)
        if config.epub_notes then
          config.has_source_notes = true
          el.content = content
          out:insert(el)
        else
          out:extend(content)
        end
      elseif el.classes:includes("docx-field") and el.attributes["data-docx-field"] == "EQ" then
        el.content = process_inlines(el.content, ctx, protocol, config)
        out:insert(east_asian.equation(el, config, diagnostics, font))
      elseif is_tab then
        if ctx.keep_tabs then
          out:insert(el)
        else
          out:insert(pandoc.Space())
        end
      elseif resolve.is_normalized_run(el) then
        out:insert(el)
      elseif resolve.is_source_run(el) then
        local run_ctx = ctx
        if i == 1 and ctx.dropcap_first_run then
          run_ctx = (function()
            local c = {}
            for k, v in pairs(ctx) do c[k] = v end
            c.is_dropcap_run = true
            return c
          end)()
        end
        local okp, pieces = pcall(normalize_run, el, protocol, config, run_ctx)
        if not okp then
          diagnostics.emit({
            code = "RUN_NORMALIZE_ERROR",
            severity = "error",
            stage = "filter",
            sourceRef = el.attributes and el.attributes["data-docx-rid"] or nil,
            action = "identity",
            message = tostring(pieces),
          })
          out:insert(el)
        else
          for j = 1, #pieces do
            if ctx.keep_tabs and pieces[j].t == "Span" and pieces[j].content then
              pieces[j].content = process_inlines(pieces[j].content, ctx, protocol, config)
            elseif not ctx.keep_tabs and pieces[j].t == "Span" and pieces[j].content then
              -- Unwrap any nested docx-tab inside a plain paragraph run
              local changed = false
              for _, ch in ipairs(pieces[j].content) do
                if ch.t == "Span" and ch.classes then
                  for _, c in ipairs(ch.classes) do
                    if c == "docx-tab" then changed = true; break end
                  end
                end
                if changed then break end
              end
              if changed then
                pieces[j].content = process_inlines(pieces[j].content, ctx, protocol, config)
              end
            end
            out:insert(pieces[j])
            newly_normalized[pieces[j]] = true
          end
        end
      else
        el.content = process_inlines(el.content, ctx, protocol, config)
        if fields_mod and ctx.field_state then
          el = fields_mod.decorate_inline(el, protocol, config, ctx.field_state)
        end
        out:insert(el)
      end
    elseif t == "Superscript" or t == "Subscript" then
      el.content = with_flag(ctx, "in_script", t, function()
        return process_inlines(el.content, ctx, protocol, config)
      end)
      out:insert(el)
    elseif t == "Note" then
      el.content = with_flag(ctx, "in_note", true, function()
        return process_blocks(el.content, ctx, protocol, config)
      end)
      out:insert(el)
    elseif t == "Link" or t == "Emph" or t == "Strong" or t == "Strikeout" or t == "Underline"
      or t == "SmallCaps" or t == "Quoted" or t == "Cite" then
      el.content = process_inlines(el.content, ctx, protocol, config)
      if t == "Link" and fields_mod and ctx.field_state then
        el = fields_mod.decorate_inline(el, protocol, config, ctx.field_state)
      end
      out:insert(el)
    elseif t == "Image" then
      el.caption = process_inlines(el.caption, ctx, protocol, config)
      out:insert(el)
    elseif t == "Math" or t == "Code" or t == "RawInline" then
      out:insert(el)
    else
      out:insert(el)
    end
  end
  -- Absorb hoisted Space between newly-normalized runs that share the same source size-hp
  local merged = pandoc.List()
  local k = 1
  while k <= #out do
    local cur = out[k]
    if cur.t == "Space" and #merged > 0 and k < #out then
      local prev = merged[#merged]
      local nxt = out[k + 1]
      if prev.t == "Span" and newly_normalized[prev] and nxt.t == "Span" and newly_normalized[nxt] then
        local psz = prev.attributes and prev.attributes["data-docx-size-hp"]
        local nsz = nxt.attributes and nxt.attributes["data-docx-size-hp"]
        if psz and psz == nsz then
          prev.content:insert(cur)
          if #nxt.content == 0 and (nxt.identifier == nil or nxt.identifier == "") then
            k = k + 2
          else
            k = k + 1
          end
        else
          merged:insert(cur)
          k = k + 1
        end
      else
        merged:insert(cur)
        k = k + 1
      end
    else
      merged:insert(cur)
      k = k + 1
    end
  end
  return east_asian.apply(merged, config, font, schema, diagnostics)
end

local function process_caption(cap, ctx, protocol, config)
  if cap == nil then
    return cap
  end
  if cap.long then
    cap.long = process_blocks(cap.long, ctx, protocol, config)
  end
  if cap.short then
    cap.short = process_inlines(cap.short, ctx, protocol, config)
  end
  return cap
end

local function process_cells(rows, ctx, protocol, config)
  if rows == nil then
    return
  end
  for i = 1, #rows do
    local row = rows[i]
    local cells = row.cells or row
    if cells then
      for j = 1, #cells do
        local cell = cells[j]
        if cell and cell.contents then
          cell.contents = process_blocks(cell.contents, ctx, protocol, config)
        end
      end
    end
  end
end

local function first_source_run(inlines)
  if inlines == nil then
    return nil
  end
  for i = 1, #inlines do
    local el = inlines[i]
    if el.t == "Span" and resolve.is_source_run(el) then
      return el
    end
    if el.content then
      local found = first_source_run(el.content)
      if found then
        return found
      end
    end
  end
  return nil
end

local function heading_parent_pt(el, protocol, config, ctx)
  local run = first_source_run(el.content)
  if run then
    local attrs = copy_attr_map(run)
    local context = lookup_context(protocol, attrs["data-docx-context"])
    local result = resolve.resolve(attrs, context, protocol, {
      theme = theme,
      color = color,
      size = size,
    })
    local pt = result.effective and result.effective.sz_pt
    if pt and size.is_finite(pt) and pt > 0 then
      return pt
    end
  end
  return (config.base_pt or size.BASE_SIZE_FALLBACK_PT) * size.HEADER_PARENT_RATIO
end

local function add_block_size_class(el, pt, config, parent_pt)
  if not (config.preserve_size and config.size_mode ~= "off" and pt) then
    return
  end
  local hp = pt * 2
  local plan = size.plan({ sz_hp = hp }, {
    base_pt = config.base_pt,
    scale_profile = config.scale_profile,
    size_mode = config.size_mode,
    parent_pt = parent_pt or config.base_pt,
    in_header = false,
  })
  if plan.cssFontSize then
    local class = css.register_heading({ { property = "font-size", value = plan.cssFontSize } })
    if class then
      local classes = el.classes or (el.attr and el.attr.classes)
      if classes then
        classes:insert(class)
      end
    end
  end
end

local function para_bottom_border_class(para_el, protocol)
  local run = first_source_run(para_el.content)
  if not run then
    return nil
  end
  local attrs = copy_attr_map(run)
  local context = lookup_context(protocol, attrs["data-docx-context"])
  local pstyle = context and (context.paraStyle or context.pStyle)
  if not pstyle or pstyle == "" then
    return nil
  end
  local res = resolve.resolve(attrs, context, protocol, { theme = theme, color = color, size = size })
  local bdr = res and res.effective and res.effective.pBdrBottom
  if type(bdr) ~= "table" or not bdr.val or tostring(bdr.val):lower() == "none" then
    return nil
  end
  local bcol = (bdr.color and theme.normalize_hex(bdr.color)) and ("#" .. theme.normalize_hex(bdr.color)) or "currentColor"
  local bsz = tonumber(bdr.sz) or 4
  local bw = string.format("%.2f", math.max(0.5, bsz / 8)):gsub("%.?0+$", "") .. "pt"
  local bstyle = tostring(bdr.val):lower() == "double" and "double" or "solid"
  local decls = {
    { property = "border-bottom", value = bw .. " " .. bstyle .. " " .. bcol },
    { property = "padding-bottom", value = "4px" },
    { property = "margin-bottom", value = "6pt" },
  }
  return css.register(decls)
end

local function has_cjk_flags_in_doc(protocol)
  local ctxs = type(protocol) == "table" and protocol.contexts or nil
  if type(ctxs) ~= "table" then
    return false
  end
  for _, c in pairs(ctxs) do
    if type(c) == "table" and type(c.pPr) == "table" then
      local p = c.pPr
      if p.kinsoku ~= nil or p.overflowPunct ~= nil or p.autoSpaceDE ~= nil or p.autoSpaceDN ~= nil then
        return true
      end
    end
  end
  return false
end

local function unwrap_non_quote_blockquote(el, protocol)
  if el.t ~= "BlockQuote" or type(el.content) ~= "table" or #el.content == 0 then
    return nil
  end
  local out = pandoc.List()
  for i = 1, #el.content do
    local inner = el.content[i]
    if inner.t == "BlockQuote" then
      local sub = unwrap_non_quote_blockquote(inner, protocol)
      if not sub then
        return nil
      end
      for j = 1, #sub do
        out:insert(sub[j])
      end
    elseif inner.t == "Para" then
      local info = para_mod.inspect_para(inner, protocol, { resolve = resolve, theme = theme, color = color })
      if not info or not info.context or type(info.context.pPr) ~= "table" then
        return nil
      end
      local ppr = info.context.pPr
      if type(ppr.ind) ~= "table" then
        return nil
      end
      if para_mod.is_quote_style(protocol, info.paraStyleId) then
        return nil
      end
      out:insert(inner)
    else
      return nil
    end
  end
  return out
end

local function border_box_decls(eff)
  local decls = {}
  local pb = eff and eff.pBdrResolved
  if type(pb) == "table" then
    local bw_map = { double = "2.5pt" }
    for _, side in ipairs({ "top", "left", "bottom", "right" }) do
      local b = pb[side]
      if b then
        local bval = tostring(b.val):lower()
        local bw = bw_map[bval] or (string.format("%.3f", math.max(0.5, (tonumber(b.sz) or 4) / 8)):gsub("0+$", ""):gsub("%.$", "") .. "pt")
        local bstyle = (bval == "double" and "double") or (bval == "dotted" and "dotted") or ((bval == "dashed" or bval == "dash") and "dashed") or "solid"
        decls[#decls + 1] = { property = "border-" .. side, value = bw .. " " .. bstyle .. " " .. (b.color or "currentColor") }
      end
    end
    decls[#decls + 1] = { property = "padding-top", value = "2pt" }
    decls[#decls + 1] = { property = "padding-bottom", value = "2pt" }
    decls[#decls + 1] = { property = "padding-left", value = "4pt" }
    decls[#decls + 1] = { property = "padding-right", value = "4pt" }
  end
  local ind = eff and eff.ind
  if type(ind) == "table" then
    local ml = ind.leftChars and (string.format("%.3f", tonumber(ind.leftChars) / 100):gsub("0+$", ""):gsub("%.$", "") .. "em")
      or (ind.left and (string.format("%.3f", tonumber(ind.left) / 20):gsub("0+$", ""):gsub("%.$", "") .. "pt"))
    local mr = ind.rightChars and (string.format("%.3f", tonumber(ind.rightChars) / 100):gsub("0+$", ""):gsub("%.$", "") .. "em")
      or (ind.right and (string.format("%.3f", tonumber(ind.right) / 20):gsub("0+$", ""):gsub("%.$", "") .. "pt"))
    if ml and ml ~= "0pt" and ml ~= "0em" then
      decls[#decls + 1] = { property = "margin-left", value = ml }
    end
    if mr and mr ~= "0pt" and mr ~= "0em" then
      decls[#decls + 1] = { property = "margin-right", value = mr }
    end
  end
  local shd = eff and eff.shdResolved
  if type(shd) == "table" and shd.kind == "solid" and shd.rgb and shd.rgb:upper() ~= "FFFFFF" then
    decls[#decls + 1] = { property = "background-color", value = "#" .. shd.rgb:upper() }
  end
  decls[#decls + 1] = { property = "margin-top", value = "6pt" }
  decls[#decls + 1] = { property = "margin-bottom", value = "6pt" }
  return css.register(decls)
end

local function border_between_decls(eff)
  local pb = eff and eff.pBdrResolved
  if type(pb) ~= "table" or not pb.between then
    return nil
  end
  local b = pb.between
  local bval = tostring(b.val):lower()
  local bw = (bval == "double") and "2.5pt" or (string.format("%.3f", math.max(0.5, (tonumber(b.sz) or 4) / 8)):gsub("0+$", ""):gsub("%.$", "") .. "pt")
  local bstyle = (bval == "double" and "double") or (bval == "dotted" and "dotted") or ((bval == "dashed" or bval == "dash") and "dashed") or "solid"
  return css.register({
    { property = "border-top", value = bw .. " " .. bstyle .. " " .. (b.color or "currentColor") },
    { property = "padding-top", value = "2pt" },
    { property = "margin-top", value = "2pt" },
  })
end

local function inline_has_rtl(el)
  if not el or el.t ~= "Span" then
    return false
  end
  if el.attributes and el.attributes["dir"] == "rtl" then
    return true
  end
  if type(el.content) == "table" then
    for i = 1, #el.content do
      local c = el.content[i]
      if c and c.t == "Span" and c.attributes and c.attributes["dir"] == "rtl" then
        return true
      end
    end
  end
  return false
end

local function group_ltr_runs_in_bidi(inlines)
  if type(inlines) ~= "table" or #inlines == 0 then
    return inlines
  end
  local out = pandoc.List()
  local buf = pandoc.List()
  local function flush_buf()
    if #buf == 0 then
      return
    end
    local lead = pandoc.List()
    while #buf > 0 and (buf[1].t == "Space" or buf[1].t == "SoftBreak") do
      lead:insert(buf:remove(1))
    end
    local trail = pandoc.List()
    while #buf > 0 and (buf[#buf].t == "Space" or buf[#buf].t == "SoftBreak") do
      trail:insert(1, buf:remove(#buf))
    end
    for i = 1, #lead do out:insert(lead[i]) end
    if #buf > 0 then
      local already_ltr = (#buf == 1 and buf[1].t == "Span" and buf[1].attributes and buf[1].attributes["dir"] == "ltr")
      if already_ltr then
        out:insert(buf[1])
      else
        out:insert(pandoc.Span(buf, pandoc.Attr("", {}, { dir = "ltr" })))
      end
    end
    for i = 1, #trail do out:insert(trail[i]) end
    buf = pandoc.List()
  end
  for i = 1, #inlines do
    local el = inlines[i]
    if el.t == "LineBreak" or inline_has_rtl(el) then
      flush_buf()
      out:insert(el)
    else
      buf:insert(el)
    end
  end
  flush_buf()
  return out
end

local function apply_block_dir(blk, bidi, in_table, in_bidi_table)
  local target_dir = nil
  if bidi == true then
    target_dir = "rtl"
  elseif bidi == false then
    target_dir = "ltr"
  elseif in_bidi_table then
    target_dir = "ltr"
  end
  if not target_dir or not blk then
    return blk
  end
  if blk.t == "Div" or blk.t == "Header" then
    if not blk.attributes then
      blk.attributes = {}
    end
    if not blk.attributes["dir"] then
      blk.attributes["dir"] = target_dir
    end
    return blk
  end
  local cls = in_table and "docx-tc-p" or "docx-p"
  return pandoc.Div({ blk }, pandoc.Attr("", { cls }, { dir = target_dir }))
end

process_block = function(el, ctx, protocol, config, p_opts)
  p_opts = p_opts or {}
  local t = el.t
  if t == "Para" or t == "Plain" then
    local inspect_eligible = (t == "Para" or ctx.in_table) and not ctx.in_para_bdr and not ctx.in_note
    local info = inspect_eligible
      and para_mod.inspect_para(el, protocol, { resolve = resolve, theme = theme, color = color })
      or nil
    local eff = info and info.effective or nil
    local dropcap = (t == "Para") and info and info.dropcap or nil
    local has_tabs = (t == "Para") and info and info.hasTabs or false
    local field_para_meta = (t == "Para" and fields_mod and ctx.field_state and not ctx.in_note)
      and fields_mod.preprocess_para(el, info, config, ctx.field_state, para_mod)
      or nil
    if field_para_meta and field_para_meta.drop then
      return nil
    end
    if field_para_meta and field_para_meta.suppress_tabs then
      has_tabs = false
    end

    if dropcap then
      el.content = with_flag(ctx, "dropcap_first_run", true, function()
        return with_flag(ctx, "keep_tabs", has_tabs, function()
          return process_inlines(el.content, ctx, protocol, config)
        end)
      end)
    else
      el.content = with_flag(ctx, "keep_tabs", has_tabs, function()
        return process_inlines(el.content, ctx, protocol, config)
      end)
    end

    local draw_meta
    el, draw_meta = drawing_mod.process_para(el, protocol, config, {
      css = css,
      theme = theme,
      resolve = resolve,
      color = color,
      chart = chart_mod,
      use_source_fonts = config.preserve_font and config.font_mode == "source",
    })

    local function attach_draw_host(blk)
      if not draw_meta or not draw_meta.host_class then
        return blk
      end
      local mh_cls = draw_meta.min_height_pt and css.register({ { property = "min-height", value = draw_meta.min_height_pt } }) or nil
      if blk.t == "Div" and blk.classes then
        blk.classes:insert(draw_meta.host_class)
        if mh_cls then blk.classes:insert(mh_cls) end
        return blk
      end
      local dcls = { "docx-p", draw_meta.host_class }
      if mh_cls then dcls[#dcls + 1] = mh_cls end
      return pandoc.Div({ blk }, pandoc.Attr("", dcls, {}))
    end

    local para_bidi = eff and eff.bidi
    if para_bidi == true then
      el.content = group_ltr_runs_in_bidi(el.content)
    end
    -- A compact table cell often contains Plain, with no p to carry alignment.
    if t == "Plain" and ctx.in_table and eff and eff.jc then
      local decls = para_mod.build_para_decls({ jc = eff.jc, jcFromDefaults = eff.jcFromDefaults },
        protocol, { spaceless_script = is_spaceless_script_para(el.content) })
      local cls = decls and css.register(decls)
      if cls then
        local cell_block = pandoc.Div({ el }, pandoc.Attr("", { "docx-tc-p", cls }, {}))
        return apply_block_dir(attach_draw_host(cell_block), para_bidi, true, ctx.in_bidi_table)
      end
    end
    if t ~= "Para" or ctx.in_para_bdr or ctx.in_note or not eff then
      return apply_block_dir(attach_draw_host(el), para_bidi, ctx.in_table, ctx.in_bidi_table)
    end

    local spaceless_script = is_spaceless_script_para(el.content)

    -- Outline level promotion (C02-10): promote Para with outlineLvl 0..5 to Header
    local ol = eff.outlineLvl ~= nil and tonumber(eff.outlineLvl) or nil
    if ol and ol >= 0 and ol <= 5 and not ctx.in_table and not ctx.in_header then
      local decls = para_mod.build_para_decls(eff, protocol, {
        default_zero_margins = true,
        suppress_before = p_opts.suppress_before,
        suppress_after = p_opts.suppress_after,
        spaceless_script = spaceless_script,
      }) or {}
      decls[#decls + 1] = { property = "font-weight", value = "normal" }
      decls[#decls + 1] = { property = "font-size", value = "1em" }
      local hcls = css.register(decls)
      local classes = { "docx-outline-heading" }
      if hcls then classes[#classes + 1] = hcls end
      return apply_block_dir(pandoc.Header(ol + 1, el.content, pandoc.Attr("", classes, {})), para_bidi, false, false)
    end

    -- Tab stops rendering (C02-05)
    if has_tabs then
      local p_decls = para_mod.build_para_decls(eff, protocol, {
        default_zero_margins = false,
        suppress_before = p_opts.suppress_before,
        suppress_after = p_opts.suppress_after,
        spaceless_script = spaceless_script,
      })
      local p_cls = p_decls and css.register(p_decls) or nil
      local tab_div = para_mod.render_tab_blocks(el, eff, protocol, css, p_cls)
      if tab_div then
        if field_para_meta and field_para_meta.extra_para_cls and tab_div.classes then
          tab_div.classes:insert(field_para_meta.extra_para_cls)
        end
        return apply_block_dir(tab_div, para_bidi, ctx.in_table, ctx.in_bidi_table)
      end
    end

    -- Drop cap rendering (C02-08)
    local drop_classes = dropcap and para_mod.apply_dropcap(el, dropcap) or nil

    -- Distribute single-line short paragraph (C02-01)
    local is_dist_short = para_mod.apply_distribute(el, eff)

    local skip_bdr = p_opts.in_box or false
    local p_decls, align_only = para_mod.build_para_decls(eff, protocol, {
      default_zero_margins = p_opts.has_spacing_peers or p_opts.in_box or false,
      suppress_before = p_opts.suppress_before,
      suppress_after = p_opts.suppress_after,
      skip_borders = skip_bdr,
      skip_shading = skip_bdr,
      in_box = skip_bdr,
      explicit_widow = p_opts.explicit_widow,
      has_cjk_flags = ctx.has_cjk_flags,
      spaceless_script = spaceless_script,
    })

    if p_opts.between_cls then
      local div_classes = { "docx-p", p_opts.between_cls }
      if p_decls then
        local c = css.register(p_decls)
        if c then div_classes[#div_classes + 1] = c end
      end
      return apply_block_dir(pandoc.Div({ el }, pandoc.Attr("", div_classes, {})), para_bidi, ctx.in_table, ctx.in_bidi_table)
    end

    if drop_classes then
      if p_decls then
        local c = css.register(p_decls)
        if c then drop_classes[#drop_classes + 1] = c end
      end
      return apply_block_dir(pandoc.Div({ el }, pandoc.Attr("", drop_classes, {})), para_bidi, ctx.in_table, ctx.in_bidi_table)
    end

    if is_dist_short then
      local dcls = { "docx-p", "docx-distribute-line" }
      if p_decls then
        local c = css.register(p_decls)
        if c then dcls[#dcls + 1] = c end
      end
      return apply_block_dir(pandoc.Div({ el }, pandoc.Attr("", dcls, {})), para_bidi, ctx.in_table, ctx.in_bidi_table)
    end

    if p_decls then
      local p_cls = css.register(p_decls)
      if p_cls then
        local pb = eff.pBdrResolved
        local is_bottom_only = type(pb) == "table" and pb.bottom and not pb.top and not pb.left and not pb.right
        local base_cls = is_bottom_only and "docx-para-bdr" or "docx-p"
        local div_classes = { align_only and "docx-alignment" or base_cls, p_cls }
        if field_para_meta and field_para_meta.extra_para_cls then
          div_classes[#div_classes + 1] = field_para_meta.extra_para_cls
        end
        return apply_block_dir(attach_draw_host(pandoc.Div({ el }, pandoc.Attr("", div_classes, {}))), para_bidi, ctx.in_table, ctx.in_bidi_table)
      end
    end
    if field_para_meta and field_para_meta.extra_para_cls then
      return apply_block_dir(attach_draw_host(pandoc.Div({ el }, pandoc.Attr("", { "docx-p", field_para_meta.extra_para_cls }, {}))), para_bidi, ctx.in_table, ctx.in_bidi_table)
    end
    return apply_block_dir(attach_draw_host(el), para_bidi, ctx.in_table, ctx.in_bidi_table)
  elseif t == "Header" then
    local heading_pt = heading_parent_pt(el, protocol, config, ctx)
    add_block_size_class(el, heading_pt, config, config.base_pt)
    -- Apply header pPr (spacing, line-height, alignment, breaks)
    local run = first_source_run(el.content)
    if run and run.attributes and run.attributes["data-docx-context"] then
      local hctx = lookup_context(protocol, run.attributes["data-docx-context"])
      if hctx then
        local hres = resolve.resolve_paragraph(hctx, protocol, { theme = theme, color = color })
        local heff = hres and hres.effective
        if heff then
          local h_decls = para_mod.build_para_decls(heff, protocol, {
            default_zero_margins = false,
            has_cjk_flags = ctx.has_cjk_flags,
          })
          if h_decls then
            local hc = css.register_heading(h_decls)
            if hc and el.classes then
              el.classes:insert(hc)
            end
          end
          if heff.bidi == true or heff.bidi == false then
            apply_block_dir(el, heff.bidi, false, false)
          end
        end
      end
    end
    el.content = with_flag(ctx, "in_header", true, function()
      return with_flag(ctx, "parent_pt", heading_pt, function()
        return process_inlines(el.content, ctx, protocol, config)
      end)
    end)
    if ctx.num_tracker and not ctx.in_note and not ctx.in_table then
      numbering_mod.process_header_numbering(el, ctx.num_tracker, protocol)
    end
    return el
  elseif t == "Div" or t == "BlockQuote" then
    if t == "Div" and el.classes then
      for i = 1, #el.classes do
        if el.classes[i] == "docx-para-bdr" then
          el.content = with_flag(ctx, "in_para_bdr", true, function()
            return process_blocks(el.content, ctx, protocol, config)
          end)
          return el
        end
      end
    end
    el.content = process_blocks(el.content, ctx, protocol, config)
    return el
  elseif t == "BulletList" or t == "OrderedList" then
    if ctx.num_tracker and not ctx.in_note and not ctx.in_table then
      local wrapped = numbering_mod.process_list_block(el, ctx.num_tracker, protocol, css, process_blocks, ctx, config,
        function(spec)
          if not config.preserve_color then return end
          local warnings = {}
          local resolved = resolve.resolve_color_value(spec, theme, protocol.theme or {}, warnings)
          diagnostics.emit_all(warnings)
          local policy = color.policy_css({color = resolved}, config.color_mode)
          if policy.warnings then diagnostics.emit_all(policy.warnings) end
          for _, decl in ipairs(policy.css or {}) do
            if decl.property == "color" then return decl end
          end
        end)
      if wrapped then
        return wrapped
      end
    end
    for i = 1, #el.content do
      el.content[i] = process_blocks(el.content[i], ctx, protocol, config)
    end
    return el
  elseif t == "DefinitionList" then
    for i = 1, #el.content do
      local item = el.content[i]
      item[1] = process_inlines(item[1], ctx, protocol, config)
      for j = 1, #item[2] do
        item[2][j] = process_blocks(item[2][j], ctx, protocol, config)
      end
    end
    return el
  elseif t == "LineBlock" then
    for i = 1, #el.content do
      el.content[i] = process_inlines(el.content[i], ctx, protocol, config)
    end
    return el
  elseif t == "Table" then
    return with_flag(ctx, "in_table", true, function()
      local _, is_bidi_tbl = table_mod.process_table(el, protocol, config, {
        resolve = resolve,
        theme = theme,
        color = color,
        css = css,
      })
      return with_flag(ctx, "in_bidi_table", is_bidi_tbl == true, function()
        if el.caption then
          process_caption(el.caption, ctx, protocol, config)
        end
        if el.head and el.head.rows then
          process_cells(el.head.rows, ctx, protocol, config)
        end
        if el.bodies then
          for i = 1, #el.bodies do
            local body = el.bodies[i]
            if body.head then
              process_cells(body.head, ctx, protocol, config)
            end
            if body.body then
              process_cells(body.body, ctx, protocol, config)
            end
          end
        end
        if el.foot and el.foot.rows then
          process_cells(el.foot.rows, ctx, protocol, config)
        end
        return el
      end)
    end)
  elseif t == "Figure" then
    local fig_align = nil
    local function find_img_ctx(blocks)
      if type(blocks) ~= "table" then return nil end
      for idx = 1, #blocks do
        local b = blocks[idx]
        if (b.t == "Para" or b.t == "Plain") and b.content then
          for j = 1, #b.content do
            local il = b.content[j]
            if il.t == "Image" and il.attributes and il.attributes["data-docx-context"] then
              return il.attributes["data-docx-context"]
            end
          end
        end
      end
      return nil
    end
    local img_ctx_id = find_img_ctx(el.content)
    if img_ctx_id then
      local ictx = lookup_context(protocol, img_ctx_id)
      if ictx then
        local ires = resolve.resolve_paragraph(ictx, protocol, { theme = theme, color = color })
        local jc = ires and ires.effective and ires.effective.jc and tostring(ires.effective.jc):lower()
        if jc == "center" then
          fig_align = "docx-fig-center"
        elseif jc == "right" or jc == "end" then
          fig_align = "docx-fig-right"
        end
      end
    end
    if el.caption then
      process_caption(el.caption, ctx, protocol, config)
    end
    if el.content then
      el.content = process_blocks(el.content, ctx, protocol, config)
    end
    if fig_align and el.classes then
      el.classes:insert(fig_align)
    end
    return el
  elseif t == "CodeBlock" or t == "RawBlock" or t == "HorizontalRule" then
    return el
  end
  if el.content and type(el.content) == "table" then
    if el.content[1] and el.content[1].t and el.content[1].t:match("^[A-Z]") then
      local first = el.content[1].t
      if first == "Str" or first == "Space" or first == "Span" or first == "Emph" then
        el.content = process_inlines(el.content, ctx, protocol, config)
      else
        el.content = process_blocks(el.content, ctx, protocol, config)
      end
    end
  end
  return el
end

process_blocks = function(blocks, ctx, protocol, config)
  if blocks == nil then
    return blocks
  end
  -- First unwrap non-quote BlockQuotes that only represent direct paragraph indents
  local norm_blocks = pandoc.List()
  for i = 1, #blocks do
    local b = blocks[i]
    local unwrapped = (not ctx.in_note) and unwrap_non_quote_blockquote(b, protocol) or nil
    if unwrapped then
      for j = 1, #unwrapped do
        norm_blocks:insert(unwrapped[j])
      end
    else
      norm_blocks:insert(b)
    end
  end

  -- Pre-inspect Para blocks for contextualSpacing and adjacent border-box merging
  local infos = {}
  local has_explicit_spacing_doc = false
  for i = 1, #norm_blocks do
    local b = norm_blocks[i]
    if b.t == "Para" and not ctx.in_para_bdr and not ctx.in_note then
      local inf = para_mod.inspect_para(b, protocol, { resolve = resolve, theme = theme, color = color })
      infos[i] = inf
      if inf and inf.effective and type(inf.effective.spacing) == "table" then
        local sp = inf.effective.spacing
        if sp.before or sp.after or sp.beforeLines or sp.afterLines then
          has_explicit_spacing_doc = true
        end
      end
    end
  end

  local out = pandoc.List()
  local i = 1
  while i <= #norm_blocks do
    local b = norm_blocks[i]
    local inf = infos[i]
    local bkey = inf and para_mod.border_key(inf.effective) or nil
    if bkey and not ctx.in_table then
      -- Group consecutive paragraphs with identical border+indent+shading key
      local j = i
      while j + 1 <= #norm_blocks and infos[j + 1] and para_mod.border_key(infos[j + 1].effective) == bkey do
        j = j + 1
      end
      local box_cls = border_box_decls(inf.effective)
      local btw_cls = border_between_decls(inf.effective)
        local box_children = pandoc.List()
        for k = i, j do
          local child_opts = {
            in_box = true,
            between_cls = (k > i) and btw_cls or nil,
          }
          local pb = process_block(norm_blocks[k], ctx, protocol, config, child_opts)
          if pb ~= nil then
            box_children:insert(pb)
          end
        end
      local classes = { "docx-p-box" }
      if box_cls then classes[#classes + 1] = box_cls end
      out:insert(pandoc.Div(box_children, pandoc.Attr("", classes, {})))
      i = j + 1
    else
      local p_opts = { has_spacing_peers = has_explicit_spacing_doc }
      if inf and inf.effective then
        local prev_inf = infos[i - 1]
        local next_inf = infos[i + 1]
        if inf.effective.contextualSpacing == true and inf.paraStyleId then
          if prev_inf and prev_inf.paraStyleId == inf.paraStyleId then
            p_opts.suppress_before = true
          end
          if next_inf and next_inf.paraStyleId == inf.paraStyleId then
            p_opts.suppress_after = true
          end
        end
        if inf.context and type(inf.context.pPr) == "table" and inf.context.pPr.widowControl ~= nil then
          p_opts.explicit_widow = true
        end
      end
      local pb = process_block(b, ctx, protocol, config, p_opts)
      if pb ~= nil then
        out:insert(pb)
      end
      i = i + 1
    end
  end
  return out
end

-- Auto base: character-weighted majority of BODY paragraph runs.
local function collect_inlines(inlines, ctx, protocol, counts, config)
  if inlines == nil then
    return
  end
  if ctx.in_header or ctx.in_note or ctx.in_table or ctx.in_code or ctx.in_math then
    return
  end
  for i = 1, #inlines do
    local el = inlines[i]
    local t = el.t
    if t == "Span" and resolve.is_source_run(el) and not resolve.is_normalized_run(el) then
      local n = char_count(el.content)
      if n > 0 then
        local attrs = copy_attr_map(el)
        local context = lookup_context(protocol, attrs["data-docx-context"])
        local result = resolve.resolve(attrs, context, protocol, {
          theme = theme,
          color = color,
          size = size,
        })
        local pt = result.effective and result.effective.sz_pt
        if pt and size.is_finite(pt) and pt > 0 then
          local key = string.format("%.1f", pt)
          counts[key] = (counts[key] or 0) + n
        end
      end
    elseif t == "Note" then
      -- skip notes
    elseif t == "Math" or t == "Code" then
      -- skip
    elseif t == "Superscript" or t == "Subscript" or t == "Emph" or t == "Strong"
      or t == "Strikeout" or t == "Underline" or t == "SmallCaps" or t == "Quoted"
      or t == "Cite" or t == "Link" or t == "Span" then
      collect_inlines(el.content, ctx, protocol, counts, config)
    end
  end
end

local function collect_blocks(blocks, ctx, protocol, counts, config)
  if blocks == nil then
    return
  end
  for i = 1, #blocks do
    local el = blocks[i]
    local t = el.t
    if t == "Para" or t == "Plain" then
      if not (ctx.in_header or ctx.in_note or ctx.in_table) then
        collect_inlines(el.content, ctx, protocol, counts, config)
      end
    elseif t == "Header" or t == "CodeBlock" or t == "Table" or t == "Figure" then
      -- excluded
    elseif t == "Div" or t == "BlockQuote" then
      collect_blocks(el.content, ctx, protocol, counts, config)
    elseif t == "BulletList" or t == "OrderedList" then
      for j = 1, #el.content do
        collect_blocks(el.content[j], ctx, protocol, counts, config)
      end
    elseif t == "DefinitionList" then
      for j = 1, #el.content do
        collect_inlines(el.content[j][1], ctx, protocol, counts, config)
        for k = 1, #el.content[j][2] do
          collect_blocks(el.content[j][2][k], ctx, protocol, counts, config)
        end
      end
    elseif t == "LineBlock" then
      for j = 1, #el.content do
        collect_inlines(el.content[j], ctx, protocol, counts, config)
      end
    end
  end
end

local function choose_base(doc, protocol, config)
  local parsed = size.parse_base_size(config.base_size_raw)
  if parsed.mode == "explicit" then
    return parsed.pt, false
  end
  local counts = {}
  collect_blocks(doc.blocks, {}, protocol, counts, config)
  local pt, n = size.pick_majority(counts)
  if pt and n and n > 0 then
    return pt, false
  end
  -- prefer docDefaults rPr sz (Reader emits kebab-case doc-defaults)
  local dd = protocol.docDefaults or protocol.doc_defaults or protocol["doc-defaults"]
  if type(dd) == "table" then
    local rpr = dd.rPr or dd
    local sz = rpr and (rpr.sz or (rpr.size))
    local def_pt = select(1, size.half_points_to_pt(sz))
    if def_pt then
      diagnostics.emit({
        code = "BASE_SIZE_FALLBACK",
        severity = "warning",
        stage = "policy",
        property = "size",
        action = "reported",
        message = "auto base-size used docDefaults rPr (" .. tostring(def_pt) .. "pt)",
      })
      return def_pt, true
    end
  end
  diagnostics.emit({
    code = "BASE_SIZE_FALLBACK",
    severity = "warning",
    stage = "policy",
    property = "size",
    action = "reported",
    message = "auto base-size fell back to " .. tostring(size.BASE_SIZE_FALLBACK_PT)
      .. "pt; guess not written into source attrs",
  })
  return size.BASE_SIZE_FALLBACK_PT, true
end

function Pandoc(doc)
  local ok, err = init_libs()
  if not ok then
    io.stderr:write(
      "[{\"code\":\"FILTER_LIB_PATH\",\"severity\":\"error\",\"stage\":\"schema\","
        .. "\"action\":\"identity\",\"message\":\""
        .. tostring(err):gsub("\"", "\\\"")
        .. "\"}]\n"
    )
    return doc
  end

  diagnostics.reset()
  css.reset()
  font.reset()
  local validation = schema.validate_meta(doc.meta)
  if not validation.ok then
    diagnostics.emit(validation.diagnostic)
    diagnostics.flush()
    return doc
  end

  local config = schema.parse_config(doc.meta)
  config.epub_notes = doc.meta["xp-epub-notes"] ~= nil
  doc.meta["xp-epub-notes"] = nil
  local protocol = schema.decode_protocol(doc.meta, validation.metaKey) or {}
  if config.existing_css then
    css.import_stylesheet(config.existing_css)
  end

  local base_pt = size.BASE_SIZE_FALLBACK_PT
  if config.preserve_size and config.size_mode ~= "off" then
    base_pt = choose_base(doc, protocol, config)
  else
    local parsed = size.parse_base_size(config.base_size_raw)
    if parsed.mode == "explicit" then
      base_pt = parsed.pt
    end
  end
  config.base_pt = base_pt

  local function detect_doc_lang()
    if doc.meta and doc.meta.lang then
      local s = pandoc.utils.stringify(doc.meta.lang)
      if valid_bcp47(s) then return s end
    end
    local plain = pandoc.utils.stringify(doc.blocks or {}) or ""
    local cjk, lat = 0, 0
    for _, cp in utf8.codes(plain) do
      if cp >= 0x4E00 and cp <= 0x9FFF then
        cjk = cjk + 1
      elseif (cp >= 0x41 and cp <= 0x5A) or (cp >= 0x61 and cp <= 0x7A) then
        lat = lat + 1
      end
    end
    local dd = protocol.docDefaults or protocol.doc_defaults or protocol["doc-defaults"] or {}
    local dd_lang = type(dd.rPr) == "table" and type(dd.rPr.lang) == "table" and dd.rPr.lang or {}
    if cjk > 0 and cjk * 2 >= lat then
      return valid_bcp47(dd_lang.eastAsia) and dd_lang.eastAsia or "zh-CN"
    end
    return valid_bcp47(dd_lang.val) and dd_lang.val or "en-US"
  end

  local walk_ctx = {
    in_header = false,
    in_table = false,
    in_bidi_table = false,
    in_note = false,
    in_script = false,
    doc_lang = detect_doc_lang(),
    has_cjk_flags = has_cjk_flags_in_doc(protocol),
    num_tracker = numbering_mod.new_tracker(protocol),
    field_state = fields_mod.new_state(doc.blocks, protocol, config, theme, css),
  }
  fields_mod.apply_doc_props_meta(doc, protocol)
  section_mod.apply_document_background(protocol, config, {
    resolve = resolve,
    theme = theme,
    css = css,
  })
  doc.blocks = process_blocks(doc.blocks, walk_ctx, protocol, config)
  if config.epub_notes and config.has_source_notes then
    local notes = load_lib(script_directory(), "notes")
    local blocks, n = notes.apply(doc.blocks, protocol, numbering_mod)
    doc.blocks = blocks
    if n > 0 then doc.meta["xp-note-count"] = pandoc.MetaString(tostring(n)) end
  end
  config.book_vertical = section_mod.all_vertical(protocol)
  if config.book_vertical and doc.meta["page-progression-direction"] == nil then
    doc.meta["page-progression-direction"] = pandoc.MetaString("rtl")
  end
  doc.blocks = section_mod.apply_sections(doc.blocks, protocol, config, {
    css = css,
    font = font,
    theme = theme,
  })
  doc.blocks = section_mod.strip_break_markers(doc.blocks)

  if config.has_east_asian then
    doc.meta["xp-east-asian"] = pandoc.MetaBool(true)
  end
  local sheet = css.stylesheet()
  local css_text = sheet.css or ""
  if css_text == "" and config.existing_css then
    css_text = config.existing_css
  end
  if css_text ~= "" then
    doc.meta["docx-style-css"] = pandoc.MetaString(css_text)
    if config.css_path then
      local wrote, werr = css.write_file(config.css_path, css_text)
      if not wrote then
        diagnostics.emit({
          code = "CSS_WRITE_FAILED",
          severity = "warning",
          stage = "css",
          action = "skipped-css",
          message = "could not write " .. tostring(config.css_path) .. " (" .. tostring(werr)
            .. "); CSS kept in Meta docx-style-css",
        })
      end
    end
  end

  diagnostics.flush()
  return doc
end

return { { Pandoc = Pandoc } }
