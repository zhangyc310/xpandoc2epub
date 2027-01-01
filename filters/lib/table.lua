-- pandoc-plus · filters/lib/table.lua
-- Conditional table styling (C03) and full OOXML table formatting (C07).

local M = {}

local COND_ORDER = {
  "band1Vert", "band2Vert",
  "band1Horz", "band2Horz",
  "firstCol", "lastCol",
  "firstRow", "lastRow",
  "neCell", "nwCell", "seCell", "swCell",
}

local CNF_INDEX = {
  firstRow = 1,
  lastRow = 2,
  firstCol = 3,
  lastCol = 4,
  band1Vert = 5,
  band2Vert = 6,
  band1Horz = 7,
  band2Horz = 8,
  nwCell = 9,
  neCell = 10,
  swCell = 11,
  seCell = 12,
}

local ATTR_NAME_FOR_COND = {
  firstRow = "firstRow",
  lastRow = "lastRow",
  firstCol = "firstColumn",
  lastCol = "lastColumn",
  band1Vert = "oddVBand",
  band2Vert = "evenVBand",
  band1Horz = "oddHBand",
  band2Horz = "evenHBand",
  nwCell = "firstRowFirstColumn",
  neCell = "firstRowLastColumn",
  swCell = "lastRowFirstColumn",
  seCell = "lastRowLastColumn",
}

local DEFAULT_CELL_MAR = {
  top = "0",
  left = "108",
  bottom = "0",
  right = "108",
}

local function trim_str(v)
  if v == nil then
    return nil
  end
  local s = tostring(v):match("^%s*(.-)%s*$")
  return s ~= "" and s or nil
end

local function fmt_num(n, suffix)
  local rounded = math.floor(n * 100 + 0.5) / 100
  local s
  if math.abs(rounded - math.floor(rounded)) < 0.005 then
    s = tostring(math.floor(rounded + 0.5))
  else
    s = string.format("%.2f", rounded):gsub("0+$", ""):gsub("%.$", "")
  end
  return s .. (suffix or "")
end

local function dxa_to_pt(v)
  local n = tonumber(v)
  if not n then
    return nil
  end
  return n / 20
end

local function parse_raw_bdr(b)
  if type(b) ~= "table" then
    return nil
  end
  local val = trim_str(b.val or b.style)
  local sz = trim_str(b.sz)
  local clr = trim_str(b.color)
  local tc = trim_str(b.themeColor)
  local tt = trim_str(b.themeTint)
  local ts = trim_str(b.themeShade)
  if not (val or sz or clr or tc) then
    return nil
  end
  return {
    val = val,
    sz = sz,
    color = clr,
    themeColor = tc,
    themeTint = tt,
    themeShade = ts,
  }
end

local function is_explicit_none_bdr(b)
  if not b or not b.val then
    return false
  end
  local v = tostring(b.val):lower()
  return v == "nil" or v == "none"
end

local border_numbers = {}
for i, name in ipairs({"single","thick","double","dotted","dashed","unused6","unused7",
  "dotdash","dotdotdash","triple","thinthicksmallgap","thickthinsmallgap","thinthickthinsmallgap",
  "thinthickmediumgap","thickthinmediumgap","thinthickthinmediumgap","thinthicklargegap",
  "thickthinlargegap","thinthickthinlargegap","wave","doublewave","dashsmallgap","dashdotstroked",
  "threedemboss","threedengrave","outset","inset"}) do border_numbers[name] = i end

local function border_rank(b)
  if not b or is_explicit_none_bdr(b) then return 0 end
  local v = tostring(b.val or "single"):lower()
  local n = border_numbers[v] or 1
  local weight = (v == "dotted" or v == "dashed") and 1 or n * (tonumber(b.sz) or 4)
  return weight * 32 + 32 - n
end

local function map_border_style(val)
  local v = tostring(val or "single"):lower()
  if v == "nil" or v == "none" then
    return "none"
  elseif v == "double" or v == "triple" then
    return "double"
  elseif v == "dotted" then
    return "dotted"
  elseif v == "dashed" or v == "dashsmallgap" or v == "dotdash" or v == "dotdotdash" or v == "dashdotstroked" then
    return "dashed"
  elseif v == "inset" then
    return "inset"
  elseif v == "outset" then
    return "outset"
  elseif v == "ridge" or v == "threedemboss" then
    return "ridge"
  elseif v == "groove" or v == "threedengrave" then
    return "groove"
  end
  return "solid"
end

local function resolve_bdr_color(b, protocol, theme_mod)
  if not b then
    return "#000000"
  end
  if b.themeColor and b.themeColor ~= "" and theme_mod and protocol and protocol.theme then
    local r = theme_mod.resolve_color({
      val = b.color,
      themeColor = b.themeColor,
      themeTint = b.themeTint,
      themeShade = b.themeShade,
    }, protocol.theme)
    if r and not r.unresolved and r.effective then
      return "#" .. r.effective
    end
  end
  local c = b.color
  if not c or c == "" or tostring(c):lower() == "auto" then
    return "#000000"
  end
  local norm = theme_mod and theme_mod.normalize_hex and theme_mod.normalize_hex(c) or nil
  if norm then
    return "#" .. norm
  end
  c = tostring(c):gsub("^#", "")
  if c:match("^%x%x%x%x%x%x$") then
    return "#" .. c:upper()
  end
  return "#000000"
end

local function border_css(b, protocol, theme_mod)
  if not b or is_explicit_none_bdr(b) then
    return nil
  end
  local st = map_border_style(b.val)
  if st == "none" then
    return nil
  end
  local sz = tonumber(b.sz) or 4
  if sz <= 0 then
    sz = 4
  end
  local pt = sz / 8
  if st == "double" then
    pt = math.max(pt * 3, 2.25)
  elseif pt < 0.5 then
    pt = 0.5
  end
  local clr = resolve_bdr_color(b, protocol, theme_mod)
  return fmt_num(pt, "pt") .. " " .. st .. " " .. clr
end

local function find_first_context(blocks, protocol)
  if not blocks then
    return nil
  end
  for i = 1, #blocks do
    local b = blocks[i]
    if b.t == "Para" or b.t == "Plain" then
      local inl = b.content
      if inl then
        for j = 1, #inl do
          if inl[j].t == "Span" and inl[j].attributes and inl[j].attributes["data-docx-context"] then
            local cid = inl[j].attributes["data-docx-context"]
            return protocol.contexts and protocol.contexts[cid] or nil
          end
        end
      end
    elseif b.t ~= "Table" and b.content then
      local found = find_first_context(b.content, protocol)
      if found then
        return found
      end
    end
  end
  return nil
end

local function active_conds_from_cnf(cnf_val, cnf_attrs)
  local active = {}
  if type(cnf_attrs) == "table" then
    for _, cond in ipairs(COND_ORDER) do
      local key = ATTR_NAME_FOR_COND[cond]
      local v = cnf_attrs[key]
      if v == "1" or v == "true" or v == true then
        active[cond] = true
      end
    end
  end
  if type(cnf_val) == "string" and #cnf_val >= 4 then
    for _, cond in ipairs(COND_ORDER) do
      local idx = CNF_INDEX[cond]
      if idx and idx <= #cnf_val and cnf_val:sub(idx, idx) == "1" then
        active[cond] = true
      end
    end
  end
  return active
end

local function cell_flags(ctx, resolve)
  local active = {}
  local tbl_ctx = ctx and ctx.table
  if type(tbl_ctx) ~= "table" then
    return active
  end
  if resolve and resolve.context_flags then
    return resolve.context_flags(tbl_ctx)
  end
  return active_conds_from_cnf(tbl_ctx.cellCnfStyle or tbl_ctx.rowCnfStyle or tbl_ctx.cnfStyle, tbl_ctx.cnfAttrs)
end

local function merge_borders_layer(dst, src)
  if type(src) ~= "table" then
    return dst
  end
  dst = dst or {}
  for _, k in ipairs({ "top", "left", "bottom", "right", "insideH", "insideV", "tl2br", "tr2bl" }) do
    local b = parse_raw_bdr(src[k])
    if b then
      dst[k] = b
    end
  end
  return dst
end

local function merge_margins(dst, src)
  if type(src) ~= "table" then
    return dst
  end
  dst = dst or {}
  for _, k in ipairs({ "top", "left", "bottom", "right" }) do
    if src[k] ~= nil and tostring(src[k]) ~= "" then
      dst[k] = tostring(src[k])
    end
  end
  return dst
end

local function copy_map(t)
  local out = {}
  if type(t) ~= "table" then
    return out
  end
  for k, v in pairs(t) do
    out[k] = v
  end
  return out
end

local function resolve_tbl_props(styles, tbl_style_id, cond_mod)
  local chain = {}
  if tbl_style_id and tbl_style_id ~= "" and cond_mod and cond_mod.style_chain then
    chain = cond_mod.style_chain(styles or {}, tbl_style_id, "table", {})
  end
  local tbl_borders = {}
  local tbl_mar = copy_map(DEFAULT_CELL_MAR)
  local tbl_shd = nil
  local tbl_bidi_visual = nil
  local conds = {}
  for i = 1, #chain do
    local st = chain[i]
    local tp = type(st.tblPr) == "table" and st.tblPr or nil
    if tp then
      if tp.tblBorders then
        merge_borders_layer(tbl_borders, tp.tblBorders)
      end
      if tp.tblCellMar then
        merge_margins(tbl_mar, tp.tblCellMar)
      end
      if tp.shd then
        tbl_shd = tp.shd
      end
      if tp.bidiVisual ~= nil then
        tbl_bidi_visual = tp.bidiVisual
      end
    end
    local cmap = cond_mod and cond_mod.cond_map and cond_mod.cond_map(st) or {}
    for _, cname in ipairs(COND_ORDER) do
      local cdef = cmap[cname]
      if type(cdef) == "table" then
        conds[cname] = conds[cname] or { shd = nil, tcBorders = {}, rPr = {}, pPr = {} }
        local acc = conds[cname]
        if type(cdef.rPr) == "table" then
          for k, v in pairs(cdef.rPr) do
            acc.rPr[k] = v
          end
        end
        if type(cdef.pPr) == "table" then
          for k, v in pairs(cdef.pPr) do
            acc.pPr[k] = v
          end
        end
        local shd_spec = cdef.shd
        if type(cdef.tcPr) == "table" and cdef.tcPr.shd then
          shd_spec = cdef.tcPr.shd
        end
        if shd_spec and (shd_spec.fill or shd_spec.themeFill or shd_spec.val or shd_spec["shd-val"]) then
          acc.shd = shd_spec
        end
        local tb = cdef.tcBorders
        if type(cdef.tcPr) == "table" and cdef.tcPr.tcBorders then
          tb = cdef.tcPr.tcBorders
        end
        if tb then
          merge_borders_layer(acc.tcBorders, tb)
        end
      end
    end
  end
  return {
    tblBorders = tbl_borders,
    tblCellMar = tbl_mar,
    tblShd = tbl_shd,
    bidiVisual = tbl_bidi_visual,
    conds = conds,
  }
end

local function normalize_shd_spec(src)
  if type(src) ~= "table" then
    return nil
  end
  local fill = src.fill or src["shd-fill"]
  local val = src.val or src["shd-val"]
  local color = src.color or src["shd-color"]
  local tf = src.themeFill or src["shd-themeFill"]
  local tft = src.themeFillTint or src["shd-themeFillTint"]
  local tfs = src.themeFillShade or src["shd-themeFillShade"]
  local tc = src.themeColor or src["shd-themeColor"]
  local tt = src.themeTint or src["shd-themeTint"]
  local ts = src.themeShade or src["shd-themeShade"]
  if not (fill or val or color or tf or tc) then
    return nil
  end
  return {
    val = val,
    fill = fill,
    color = color,
    themeFill = tf,
    themeFillTint = tft,
    themeFillShade = tfs,
    themeColor = tc,
    themeTint = tt,
    themeShade = ts,
  }
end

local function resolve_color_hex(val, theme_clr, tint, shade, fallback, protocol, theme_mod)
  if theme_clr and theme_clr ~= "" and theme_mod and protocol and protocol.theme then
    local r = theme_mod.resolve_color({
      val = val,
      themeColor = theme_clr,
      themeTint = tint,
      themeShade = shade,
    }, protocol.theme)
    if r and not r.unresolved and r.effective then
      return "#" .. r.effective
    end
  end
  if val and tostring(val):lower() ~= "auto" and theme_mod and theme_mod.normalize_hex then
    local h = theme_mod.normalize_hex(val)
    if h then
      return "#" .. h
    end
  end
  return fallback
end

local function resolve_shd_css(shd_spec, protocol, deps)
  if type(shd_spec) ~= "table" then
    return nil, nil
  end
  local val = shd_spec.val and tostring(shd_spec.val):lower() or ""
  if val == "nil" or val == "none" then
    return nil, nil
  end
  local fg_pat = resolve_color_hex(shd_spec.color, shd_spec.themeColor, shd_spec.themeTint, shd_spec.themeShade, "#000000", protocol, deps.theme)
  local bg_pat = resolve_color_hex(shd_spec.fill, shd_spec.themeFill, shd_spec.themeFillTint, shd_spec.themeFillShade, "#FFFFFF", protocol, deps.theme)
  if val == "horzstripe" or val == "thinhorzstripe" then
    return bg_pat, string.format("repeating-linear-gradient(180deg, %s 0, %s 1pt, transparent 1pt, transparent 4pt)", fg_pat, fg_pat)
  elseif val == "vertstripe" or val == "thinvertstripe" then
    return bg_pat, string.format("repeating-linear-gradient(90deg, %s 0, %s 1pt, transparent 1pt, transparent 4pt)", fg_pat, fg_pat)
  elseif val == "diagstripe" or val == "thindiagstripe" then
    return bg_pat, string.format("repeating-linear-gradient(45deg, %s 0, %s 1pt, transparent 1pt, transparent 4pt)", fg_pat, fg_pat)
  elseif val == "reversediagstripe" or val == "thinreversediagstripe" then
    return bg_pat, string.format("repeating-linear-gradient(-45deg, %s 0, %s 1pt, transparent 1pt, transparent 4pt)", fg_pat, fg_pat)
  elseif val == "horzcross" or val == "diagcross" then
    return bg_pat, string.format("repeating-linear-gradient(45deg, %s 0, %s 1pt, transparent 1pt, transparent 4pt)", fg_pat, fg_pat)
  end
  local res = deps.resolve.resolve_shd(shd_spec, deps.theme, protocol.theme, {}, deps.color)
  if res and res.kind == "solid" and res.rgb then
    return "#" .. res.rgb, nil
  end
  return nil, nil
end

local function inject_style_span(blocks, decls, css_mod, protocol, flags)
  if not decls or #decls == 0 or not blocks then
    return
  end
  local cls = css_mod.register(decls)
  if not cls then
    return
  end
  for i = 1, #blocks do
    local b = blocks[i]
    if (b.t == "Para" or b.t == "Plain") and b.content then
      -- Structural conditions may be absent from cnfStyle. Supply them
      -- before run normalization, where defaults would mask the wrapper.
      b:walk({ Span = function(span)
        local id = span.attributes["data-docx-context"]
        local ctx = id and protocol.contexts and protocol.contexts[id]
        if ctx and type(ctx.table) == "table" then ctx.cellConditions = flags end
      end })
      local wrapped = pandoc.Span(b.content, pandoc.Attr("", { "docx-cond-run", cls }, {}))
      b.content = pandoc.List({ wrapped })
    elseif b.t == "Div" and b.content then
      inject_style_span(b.content, decls, css_mod, protocol, flags)
    end
  end
end

local function parse_hex_look_flag(hex_str, mask)
  if not hex_str or hex_str == "" then
    return nil
  end
  local n = tonumber(tostring(hex_str):gsub("^0[xX]", ""), 16)
  if not n then
    return nil
  end
  return (math.floor(n / mask) % 2) == 1
end

local function look_flag(tbl_src, attr_key, mask)
  local v = tbl_src[attr_key]
  if v ~= nil then
    local s = tostring(v):lower()
    return s == "1" or s == "true" or s == "on"
  end
  local b = parse_hex_look_flag(tbl_src["tblLook-val"], mask)
  if b ~= nil then
    return b
  end
  return false
end

local function find_default_table_style(styles)
  if type(styles) ~= "table" then
    return nil
  end
  for i = 1, #styles do
    local s = styles[i]
    if type(s) == "table" and s.type == "table" and (s.default == true or s.default == "1") then
      return s.id or s.styleId
    end
  end
  return nil
end

local function parse_color_hex(spec_clr, protocol, theme_mod)
  if type(spec_clr) ~= "table" then
    return nil
  end
  if spec_clr.themeColor and spec_clr.themeColor ~= "" and theme_mod and protocol and protocol.theme then
    local r = theme_mod.resolve_color(spec_clr, protocol.theme)
    if r and not r.unresolved and r.effective then
      return "#" .. r.effective
    end
  elseif spec_clr.val and tostring(spec_clr.val):lower() ~= "auto" and theme_mod and theme_mod.normalize_hex then
    local h = theme_mod.normalize_hex(spec_clr.val)
    if h then
      return "#" .. h
    end
  end
  return nil
end

local function cond_text_decls(active_conds, conds, protocol, theme_mod)
  local c_bold, c_italic, c_clr = nil, nil, nil
  for _, cname in ipairs(COND_ORDER) do
    if active_conds[cname] then
      local cdef = conds[cname]
      if cdef and type(cdef.rPr) == "table" then
        if cdef.rPr.bold ~= nil then c_bold = cdef.rPr.bold end
        if cdef.rPr.italic ~= nil then c_italic = cdef.rPr.italic end
        if type(cdef.rPr.color) == "table" then
          local hx = parse_color_hex(cdef.rPr.color, protocol, theme_mod)
          if hx then c_clr = hx end
        end
      end
    end
  end
  local run_decls = {}
  if c_bold == true then
    run_decls[#run_decls + 1] = { property = "font-weight", value = "bold" }
  elseif c_bold == false then
    run_decls[#run_decls + 1] = { property = "font-weight", value = "normal" }
  end
  if c_italic == true then
    run_decls[#run_decls + 1] = { property = "font-style", value = "italic" }
  elseif c_italic == false then
    run_decls[#run_decls + 1] = { property = "font-style", value = "normal" }
  end
  if c_clr then
    run_decls[#run_decls + 1] = { property = "color", value = c_clr }
  end
  return run_decls
end

local function collect_flat_rows(tbl_el)
  local rows = {}
  if tbl_el.head and tbl_el.head.rows then
    for i = 1, #tbl_el.head.rows do
      rows[#rows + 1] = tbl_el.head.rows[i]
    end
  end
  if tbl_el.bodies then
    for bi = 1, #tbl_el.bodies do
      local body = tbl_el.bodies[bi]
      if body.head then
        for i = 1, #body.head do
          rows[#rows + 1] = body.head[i]
        end
      end
      if body.body then
        for i = 1, #body.body do
          rows[#rows + 1] = body.body[i]
        end
      end
    end
  end
  if tbl_el.foot and tbl_el.foot.rows then
    for i = 1, #tbl_el.foot.rows do
      rows[#rows + 1] = tbl_el.foot.rows[i]
    end
  end
  return rows
end

local function content_width_dxa(protocol)
  local pl = protocol and protocol.pageLayout
  if type(pl) == "table" then
    local pg_w = tonumber(pl.pgW)
    local mar_l = tonumber(pl.marLeft) or 0
    local mar_r = tonumber(pl.marRight) or 0
    if pg_w and pg_w > mar_l + mar_r then
      return pg_w - mar_l - mar_r
    end
  end
  return 9026
end

local function diag_gradient(b, dir_css, protocol, theme_mod)
  if not b or is_explicit_none_bdr(b) then
    return nil
  end
  local clr = resolve_bdr_color(b, protocol, theme_mod)
  local sz = tonumber(b.sz) or 4
  local half = math.max(0.4, (sz / 8) * 0.6)
  return string.format(
    "linear-gradient(%s, transparent calc(50%% - %.2fpx), %s 50%%, transparent calc(50%% + %.2fpx))",
    dir_css, half, clr, half
  )
end

local function compute_legacy_table(tbl_el, protocol, deps)
  local first_ctx = nil
  local rows = collect_flat_rows(tbl_el)
  for r = 1, #rows do
    local pcells = rows[r].cells
    if pcells then
      for c = 1, #pcells do
        first_ctx = find_first_context(pcells[c].contents, protocol)
        if first_ctx then break end
      end
    end
    if first_ctx then break end
  end
  local tbl_style_id = first_ctx and type(first_ctx.table) == "table" and first_ctx.table.style or nil
  if not tbl_style_id then
    return tbl_el
  end
  local props = resolve_tbl_props(protocol.styles or {}, tbl_style_id, deps.resolve)
  local cls_list = { "docx-table" }
  if tbl_el.classes then
    for i = 1, #tbl_el.classes do
      if tbl_el.classes[i] ~= "docx-table" then
        cls_list[#cls_list + 1] = tbl_el.classes[i]
      end
    end
  end
  tbl_el.classes = cls_list

  local cell_info = {}
  local has_last_row = false
  for r = 1, #rows do
    cell_info[r] = {}
    local pcells = rows[r].cells
    for c = 1, #pcells do
      local cctx = find_first_context(pcells[c].contents, protocol)
      local flags = cell_flags(cctx, deps.resolve)
      if flags.lastRow then has_last_row = true end
      cell_info[r][c] = { flags = flags, is_last = flags.lastRow == true, ctx = cctx }
    end
  end

  for r = 1, #rows do
    local pcells = rows[r].cells
    local row_below_is_last = (r < #rows) and (function()
      for _, ci in ipairs(cell_info[r + 1]) do
        if ci.is_last then return true end
      end
      return false
    end)()
    for c = 1, #pcells do
      local cell = pcells[c]
      local info = cell_info[r][c]
      local flags = info.flags
      local decls = {}
      local fill_spec = props.tblShd
      local bot_b
      if r == #rows then
        bot_b = props.tblBorders.bottom
      elseif has_last_row and row_below_is_last then
        bot_b = nil
      else
        bot_b = props.tblBorders.insideH
      end
      local cbdr = {
        top = (r == 1) and props.tblBorders.top or props.tblBorders.insideH,
        bottom = bot_b,
        left = (c == 1) and props.tblBorders.left or props.tblBorders.insideV,
        right = (c == #pcells) and props.tblBorders.right or props.tblBorders.insideV,
      }
      for _, cname in ipairs(COND_ORDER) do
        if flags[cname] then
          local cdef = props.conds[cname]
          if cdef then
            if cdef.shd then fill_spec = cdef.shd end
            if type(cdef.tcBorders) == "table" then
              for _, side in ipairs({ "top", "left", "bottom", "right" }) do
                if cdef.tcBorders[side] then
                  cbdr[side] = cdef.tcBorders[side]
                end
              end
            end
          end
        end
      end
      local cell_ctx_tbl = info.ctx and type(info.ctx.table) == "table" and info.ctx.table or nil
      if cell_ctx_tbl and type(cell_ctx_tbl.cellShd) == "table" then
        fill_spec = cell_ctx_tbl.cellShd
      end
      if cell_ctx_tbl and type(cell_ctx_tbl.cellBorders) == "table" then
        for _, side in ipairs({ "top", "left", "bottom", "right" }) do
          local rb = parse_raw_bdr(cell_ctx_tbl.cellBorders[side])
          if rb then cbdr[side] = rb end
        end
      end
      local shd_css = select(1, resolve_shd_css(normalize_shd_spec(fill_spec), protocol, deps))
      if shd_css then
        decls[#decls + 1] = { property = "background-color", value = shd_css }
      end
      for _, side in ipairs({ "top", "left", "bottom", "right" }) do
        local bcss = border_css(cbdr[side], protocol, deps.theme)
        if bcss then
          decls[#decls + 1] = { property = "border-" .. side, value = bcss }
        end
      end
      local mar = props.tblCellMar
      if mar then
        decls[#decls + 1] = {
          property = "padding",
          value = string.format("%s %s %s %s",
            fmt_num(dxa_to_pt(mar.top) or 0, "pt"),
            fmt_num(dxa_to_pt(mar.right) or 5.4, "pt"),
            fmt_num(dxa_to_pt(mar.bottom) or 0, "pt"),
            fmt_num(dxa_to_pt(mar.left) or 5.4, "pt")),
        }
      end
      if #decls > 0 then
        local ccls = deps.css.register(decls)
        if ccls then
          local cclasses = {}
          if cell.classes then
            for k = 1, #cell.classes do cclasses[#cclasses + 1] = cell.classes[k] end
          end
          cclasses[#cclasses + 1] = ccls
          cell.classes = cclasses
        end
      end
      local run_decls = cond_text_decls(flags, props.conds, protocol, deps.theme)
      if #run_decls > 0 and cell.contents then
        inject_style_span(cell.contents, run_decls, deps.css, protocol, flags)
      end
    end
  end
  return tbl_el, false
end

local function effective_cell_border(rec, row_idx, side, outer, resolved_tbl_borders, props)
  local b = resolved_tbl_borders[side]
  if not outer then
    local inner = (side == "top" or side == "bottom") and "insideH" or "insideV"
    b = resolved_tbl_borders[inner]
  end
  if rec.conds_active then
    for _, cname in ipairs(COND_ORDER) do
      if rec.conds_active[cname] then
        local cdef = props.conds[cname]
        if cdef and type(cdef.tcBorders) == "table" then
          local cb = parse_raw_bdr(cdef.tcBorders[side])
          if not cb then
            local inner_k = (side == "top" or side == "bottom") and "insideH" or "insideV"
            if not outer and cdef.tcBorders[inner_k] then
              cb = parse_raw_bdr(cdef.tcBorders[inner_k])
            end
          end
          if cb then
            b = cb
          end
        end
      end
    end
  end
  local slice_bdr = rec.per_row_bdr and rec.per_row_bdr[row_idx]
  if type(slice_bdr) == "table" then
    local sb = parse_raw_bdr(slice_bdr[side])
    if sb then
      b = sb
    end
  elseif type(rec.tc_src and rec.tc_src.tcBorders) == "table" then
    local tb = parse_raw_bdr(rec.tc_src.tcBorders[side])
    if tb then
      b = tb
    end
  end
  return b
end

local function resolve_shared_edge(b_me, b_opp, prefer_me_on_tie)
  if (b_me and b_me.val == "nil") or (b_opp and b_opp.val == "nil") then return nil end
  local r_me = border_rank(b_me)
  local r_opp = border_rank(b_opp)
  if r_me == 0 and r_opp == 0 then
    return nil
  end
  if r_me > r_opp then
    return b_me
  elseif r_opp > r_me then
    return nil
  else
    return prefer_me_on_tie and b_me or nil
  end
end

local function resolve_span_edge(rec, edge_r, side, opp_r, opp_side, prefer_tie, fixed_c_or_nil, span_from, span_to, grid_cells, resolved_tbl_borders, props, is_outer_table_edge)
  if is_outer_table_edge then
    return effective_cell_border(rec, edge_r, side, true, resolved_tbl_borders, props)
  end
  local any_outer = false
  local opps = {}
  for idx = span_from, span_to do
    local rr = fixed_c_or_nil and idx or opp_r
    local cc = fixed_c_or_nil or idx
    local opp = grid_cells[rr] and grid_cells[rr][cc] or nil
    if opp == nil or opp.spacer == true then
      any_outer = true
    else
      opps[#opps + 1] = { opp = opp, opp_row = fixed_c_or_nil and idx or opp_r }
    end
  end
  local my_b = effective_cell_border(rec, edge_r, side, any_outer, resolved_tbl_borders, props)
  if any_outer or #opps == 0 then
    return my_b
  end
  local best = nil
  for i = 1, #opps do
    local opp_b = effective_cell_border(opps[i].opp, opps[i].opp_row, opp_side, false, resolved_tbl_borders, props)
    local w = resolve_shared_edge(my_b, opp_b, prefer_tie)
    if w and (best == nil or border_rank(w) > border_rank(best)) then
      best = w
    end
  end
  return best
end

local function slices_equal(arr, n)
  for i = 1, n do
    if tonumber(arr[i]) ~= tonumber(arr[n + i]) then
      return false
    end
  end
  return true
end

function M.process_table(tbl_el, protocol, _config, deps)
  if not tbl_el or not protocol then
    return tbl_el
  end
  local tbl_id = tbl_el.attributes and tbl_el.attributes["data-docx-table-id"] or nil
  local tbl_src = (tbl_id and type(protocol.tables) == "table") and protocol.tables[tbl_id] or nil
  if not tbl_src then
    return compute_legacy_table(tbl_el, protocol, deps)
  end

  local tbl_style_id = trim_str(tbl_src.style) or find_default_table_style(protocol.styles)
  local props = resolve_tbl_props(protocol.styles or {}, tbl_style_id, deps.resolve)

  local is_bidi_visual = props.bidiVisual
  if tbl_src.bidiVisual ~= nil then
    is_bidi_visual = tbl_src.bidiVisual
  end
  is_bidi_visual = (is_bidi_visual == true or is_bidi_visual == "true" or is_bidi_visual == "1")
  if is_bidi_visual then
    if not tbl_el.attributes then
      tbl_el.attributes = {}
    end
    tbl_el.attributes["dir"] = "rtl"
  end

  local resolved_tbl_borders = {}
  merge_borders_layer(resolved_tbl_borders, props.tblBorders)
  if type(tbl_src.tblBorders) == "table" then
    merge_borders_layer(resolved_tbl_borders, tbl_src.tblBorders)
  end

  local resolved_tbl_mar = copy_map(props.tblCellMar)
  if type(tbl_src.tblCellMar) == "table" then
    merge_margins(resolved_tbl_mar, tbl_src.tblCellMar)
  end

  local base_shd = props.tblShd
  local tbl_direct_shd = normalize_shd_spec(tbl_src.shd or tbl_src)
  if tbl_direct_shd then
    base_shd = tbl_direct_shd
  end

  local is_fixed = (trim_str(tbl_src.tblLayout) or ""):lower() == "fixed"
  local content_w = content_width_dxa(protocol)
  local grid_cols = {}
  local grid_sum = 0
  if type(tbl_src.grid) == "table" then
    local raw_n = #tbl_src.grid
    local num_cols = tbl_el.colspecs and #tbl_el.colspecs or 0
    local take_n = raw_n
    if num_cols > 0 and raw_n == 2 * num_cols and slices_equal(tbl_src.grid, num_cols) then
      take_n = num_cols
    end
    for i = 1, take_n do
      local w = tonumber(tbl_src.grid[i]) or 0
      grid_cols[i] = w
      grid_sum = grid_sum + w
    end
  end

  -- Clear Pandoc Writer column widths/alignments so Writer does not emit conflicting <table style="width:...%">.
  if tbl_el.colspecs then
    for i = 1, #tbl_el.colspecs do
      tbl_el.colspecs[i] = { pandoc.AlignDefault, nil }
    end
  end

  local tbl_decls = {}
  local tw_val = tonumber(tbl_src.w)
  local tw_type = (trim_str(tbl_src.wType) or ""):lower()
  local has_explicit_tbl_w = false
  if tw_type == "pct" and tw_val and tw_val > 0 then
    local pct = math.min(100, math.max(1, tw_val / 50))
    tbl_decls[#tbl_decls + 1] = { property = "width", value = fmt_num(pct, "%") }
    has_explicit_tbl_w = true
  elseif tw_type == "dxa" and tw_val and tw_val > 0 then
    if tw_val >= content_w * 0.92 and not tbl_src.tblpPr then
      tbl_decls[#tbl_decls + 1] = { property = "width", value = "100%" }
    else
      tbl_decls[#tbl_decls + 1] = { property = "width", value = fmt_num(tw_val / 20, "pt") }
    end
    has_explicit_tbl_w = true
  elseif (is_fixed or tbl_src.tblpPr) and grid_sum > 0 then
    if grid_sum >= content_w * 0.92 and not tbl_src.tblpPr then
      tbl_decls[#tbl_decls + 1] = { property = "width", value = "100%" }
    else
      tbl_decls[#tbl_decls + 1] = { property = "width", value = fmt_num(grid_sum / 20, "pt") }
    end
    has_explicit_tbl_w = true
  elseif tw_type == "auto" then
    tbl_decls[#tbl_decls + 1] = { property = "width", value = "auto" }
  else
    tbl_decls[#tbl_decls + 1] = { property = "width", value = "100%" }
    has_explicit_tbl_w = true
  end

  local cls_list = { "docx-table" }
  if is_fixed then
    cls_list[#cls_list + 1] = "docx-table-fixed"
  end

  if type(tbl_src.tblpPr) == "table" then
    cls_list[#cls_list + 1] = "docx-table-float"
    local xspec = (trim_str(tbl_src.tblpPr.tblpXSpec) or ""):lower()
    if xspec == "right" then
      tbl_decls[#tbl_decls + 1] = { property = "float", value = "right" }
      local lft = dxa_to_pt(tbl_src.tblpPr.leftFromText) or 9
      tbl_decls[#tbl_decls + 1] = { property = "margin-left", value = fmt_num(lft, "pt") }
      tbl_decls[#tbl_decls + 1] = { property = "margin-right", value = "0" }
    else
      tbl_decls[#tbl_decls + 1] = { property = "float", value = "left" }
      local rft = dxa_to_pt(tbl_src.tblpPr.rightFromText) or 9
      tbl_decls[#tbl_decls + 1] = { property = "margin-right", value = fmt_num(rft, "pt") }
      tbl_decls[#tbl_decls + 1] = { property = "margin-left", value = "0" }
    end
  else
    local jc = (trim_str(tbl_src.jc) or ""):lower()
    if jc == "center" then
      tbl_decls[#tbl_decls + 1] = { property = "margin-left", value = "auto" }
      tbl_decls[#tbl_decls + 1] = { property = "margin-right", value = "auto" }
    elseif jc == "right" then
      tbl_decls[#tbl_decls + 1] = { property = "margin-left", value = "auto" }
      tbl_decls[#tbl_decls + 1] = { property = "margin-right", value = "0" }
    elseif tbl_src.tblInd ~= nil then
      local ind = tonumber(tbl_src.tblInd) or 0
      local ind_prop = is_bidi_visual and "margin-right" or "margin-left"
      if ind > 0 then
        tbl_decls[#tbl_decls + 1] = { property = ind_prop, value = fmt_num(ind / 20, "pt") }
      else
        tbl_decls[#tbl_decls + 1] = { property = ind_prop, value = "0" }
      end
    end
  end

  local tbl_cls = deps.css.register(tbl_decls)
  if tbl_cls then
    cls_list[#cls_list + 1] = tbl_cls
  end
  if tbl_el.classes then
    for i = 1, #tbl_el.classes do
      local c = tbl_el.classes[i]
      if c ~= "docx-table" and c ~= "docx-table-fixed" and c ~= "docx-table-float" then
        cls_list[#cls_list + 1] = c
      end
    end
  end
  tbl_el.classes = cls_list

  -- Determine whether grid column proportions should be applied to cells.
  local use_grid_pct = false
  if grid_sum > 0 and #grid_cols > 1 and (has_explicit_tbl_w or is_fixed) then
    if is_fixed then
      use_grid_pct = true
    else
      local min_w, max_w = grid_cols[1], grid_cols[1]
      for i = 2, #grid_cols do
        if grid_cols[i] > 0 then
          if grid_cols[i] < min_w then min_w = grid_cols[i] end
          if grid_cols[i] > max_w then max_w = grid_cols[i] end
        end
      end
      if min_w > 0 and (max_w / min_w) > 1.05 then
        use_grid_pct = true
      end
    end
  end

  local p_rows = collect_flat_rows(tbl_el)
  local src_rows = type(tbl_src.rows) == "table" and tbl_src.rows or {}
  local num_rows = math.min(#p_rows, #src_rows)

  local lk_first_row = look_flag(tbl_src, "firstRow", 0x0020)
  local lk_last_row = look_flag(tbl_src, "lastRow", 0x0040)
  local lk_first_col = look_flag(tbl_src, "firstColumn", 0x0080)
  local lk_last_col = look_flag(tbl_src, "lastColumn", 0x0100)
  local lk_no_h = look_flag(tbl_src, "noHBand", 0x0200)
  local lk_no_v = look_flag(tbl_src, "noVBand", 0x0400)

  local grid_cells = {}
  local recs = {}
  local max_c = #grid_cols

  for r = 1, num_rows do
    grid_cells[r] = grid_cells[r] or {}
    local p_row = p_rows[r]
    local tr_src = src_rows[r]
    local r_decls = {}
    if tr_src.cantSplit then
      r_decls[#r_decls + 1] = { property = "break-inside", value = "avoid" }
      r_decls[#r_decls + 1] = { property = "page-break-inside", value = "avoid" }
    end
    local tr_h = tonumber(tr_src.height or tr_src.trHeight)
    if tr_h and tr_h > 0 then
      r_decls[#r_decls + 1] = { property = "height", value = fmt_num(tr_h / 20, "pt") }
    end
    if #r_decls > 0 then
      local rcls = deps.css.register(r_decls)
      if rcls then
        local rc = {}
        if p_row.classes then
          for i = 1, #p_row.classes do rc[#rc + 1] = p_row.classes[i] end
        end
        rc[#rc + 1] = rcls
        p_row.classes = rc
      end
    end

    local pcells = p_row.cells
    local p_idx = 1
    local col = 1
    local gb = tonumber(tr_src.gridBefore) or 0
    for _ = 1, gb do
      if pcells and p_idx <= #pcells and not grid_cells[r][col] then
        local sp_cell = pcells[p_idx]
        sp_cell.classes = { "docx-tc-spacer" }
        grid_cells[r][col] = { spacer = true }
        p_idx = p_idx + 1
      end
      col = col + 1
    end

    local tcells = type(tr_src.cells) == "table" and tr_src.cells or {}
    for _, tc_src in ipairs(tcells) do
      local cspan = tonumber(tc_src.gridSpan) or 1
      if cspan < 1 then cspan = 1 end
      local is_cont = (tc_src.vMerge == "continue")
      if is_cont and grid_cells[r][col] and not grid_cells[r][col].spacer then
        local owner = grid_cells[r][col]
        if type(tc_src.tcBorders) == "table" then
          owner.per_row_bdr[r] = tc_src.tcBorders
        end
        col = col + cspan
      elseif pcells and p_idx <= #pcells then
        local p_cell = pcells[p_idx]
        p_idx = p_idx + 1
        local rspan = tonumber(p_cell.row_span) or 1
        local cctx = find_first_context(p_cell.contents, protocol)
        local conds_active = {}
        if tc_src.cnfVal or tc_src.cnfAttrs or tr_src.cnfVal or tr_src.cnfAttrs then
          conds_active = active_conds_from_cnf(tc_src.cnfVal or tr_src.cnfVal, tc_src.cnfAttrs or tr_src.cnfAttrs)
        elseif cctx then
          conds_active = cell_flags(cctx, deps.resolve)
        else
          -- Synthesize structural conditional flags when cell has no runs.
          if lk_first_row and r == 1 then conds_active.firstRow = true end
          if lk_last_row and r == num_rows then conds_active.lastRow = true end
          if lk_first_col and col == 1 then conds_active.firstCol = true end
        end
        if lk_first_row and r == 1 then conds_active.firstRow = true end
        if lk_last_row and r == num_rows then conds_active.lastRow = true end
        if lk_first_col and col == 1 then conds_active.firstCol = true end
        if lk_last_col and col + cspan - 1 == max_c then conds_active.lastCol = true end
        -- Suppress bands if look disables them.
        if lk_no_h then
          conds_active.band1Horz = nil
          conds_active.band2Horz = nil
        end
        if lk_no_v then
          conds_active.band1Vert = nil
          conds_active.band2Vert = nil
        end
        local rec = {
          r = r,
          r2 = math.min(num_rows, r + rspan - 1),
          c = col,
          c2 = col + cspan - 1,
          row_span = rspan,
          col_span = cspan,
          p_cell = p_cell,
          tc_src = tc_src,
          tr_src = tr_src,
          conds_active = conds_active,
          per_row_bdr = {},
        }
        if type(tc_src.tcBorders) == "table" then
          rec.per_row_bdr[r] = tc_src.tcBorders
        end
        recs[#recs + 1] = rec
        for dr = 0, rspan - 1 do
          local rr = r + dr
          grid_cells[rr] = grid_cells[rr] or {}
          for dc = 0, cspan - 1 do
            grid_cells[rr][col + dc] = rec
          end
        end
        if col + cspan - 1 > max_c then
          max_c = col + cspan - 1
        end
        col = col + cspan
      else
        col = col + cspan
      end
    end

    if pcells then
      while p_idx <= #pcells do
        local sp_cell = pcells[p_idx]
        sp_cell.classes = { "docx-tc-spacer" }
        grid_cells[r][col] = { spacer = true }
        p_idx = p_idx + 1
        col = col + 1
      end
      if col - 1 > max_c then max_c = col - 1 end
    end
  end

  local row_height_pt = {}
  for r = 1, num_rows do
    local tr_src = src_rows[r]
    local h = tonumber(tr_src.height or tr_src.trHeight)
    if h and h > 0 then
      row_height_pt[r] = h / 20
    end
  end

  for _, rec in ipairs(recs) do
    local p_cell = rec.p_cell
    local tc_src = rec.tc_src
    local decls = {}

    -- Borders with 2D multi-cell neighbor & Word conflict resolution.
    local win_top = resolve_span_edge(rec, rec.r, "top", rec.r - 1, "bottom", false, nil, rec.c, rec.c2, grid_cells, resolved_tbl_borders, props, rec.r == 1)
    local top_css = border_css(win_top, protocol, deps.theme)
    if top_css then
      decls[#decls + 1] = { property = "border-top", value = top_css }
    end

    local win_bot = resolve_span_edge(rec, rec.r2, "bottom", rec.r2 + 1, "top", true, nil, rec.c, rec.c2, grid_cells, resolved_tbl_borders, props, rec.r2 == num_rows)
    local bot_css = border_css(win_bot, protocol, deps.theme)
    if bot_css then
      decls[#decls + 1] = { property = "border-bottom", value = bot_css }
    end

    if is_bidi_visual then
      local win_start = resolve_span_edge(rec, rec.r, "right", 0, "left", false, rec.c - 1, rec.r, rec.r2, grid_cells, resolved_tbl_borders, props, rec.c == 1)
      local start_css = border_css(win_start, protocol, deps.theme)
      if start_css then
        decls[#decls + 1] = { property = "border-right", value = start_css }
      end

      local win_end = resolve_span_edge(rec, rec.r, "left", 0, "right", true, rec.c2 + 1, rec.r, rec.r2, grid_cells, resolved_tbl_borders, props, rec.c2 == max_c)
      local end_css = border_css(win_end, protocol, deps.theme)
      if end_css then
        decls[#decls + 1] = { property = "border-left", value = end_css }
      end
    else
      local win_left = resolve_span_edge(rec, rec.r, "left", 0, "right", false, rec.c - 1, rec.r, rec.r2, grid_cells, resolved_tbl_borders, props, rec.c == 1)
      local left_css = border_css(win_left, protocol, deps.theme)
      if left_css then
        decls[#decls + 1] = { property = "border-left", value = left_css }
      end

      local win_right = resolve_span_edge(rec, rec.r, "right", 0, "left", true, rec.c2 + 1, rec.r, rec.r2, grid_cells, resolved_tbl_borders, props, rec.c2 == max_c)
      local right_css = border_css(win_right, protocol, deps.theme)
      if right_css then
        decls[#decls + 1] = { property = "border-right", value = right_css }
      end
    end

    -- Cell shading + stripe patterns + diagonals (tl2br / tr2bl)
    local shd_spec = base_shd
    for _, cname in ipairs(COND_ORDER) do
      if rec.conds_active[cname] then
        local cdef = props.conds[cname]
        if cdef and cdef.shd then
          shd_spec = cdef.shd
        end
      end
    end
    local tc_shd = normalize_shd_spec(tc_src.shd or tc_src)
    if tc_shd then
      shd_spec = tc_shd
    end
    local bg_clr, bg_pat = resolve_shd_css(normalize_shd_spec(shd_spec), protocol, deps)
    if bg_clr then
      decls[#decls + 1] = { property = "background-color", value = bg_clr }
    end

    local bg_layers = {}
    local tl2br = parse_raw_bdr(tc_src.tcBorders and tc_src.tcBorders.tl2br)
    local tr2bl = parse_raw_bdr(tc_src.tcBorders and tc_src.tcBorders.tr2bl)
    local g1 = diag_gradient(tl2br, "to top right", protocol, deps.theme)
    local g2 = diag_gradient(tr2bl, "to bottom right", protocol, deps.theme)
    if g1 then bg_layers[#bg_layers + 1] = g1 end
    if g2 then bg_layers[#bg_layers + 1] = g2 end
    if bg_pat then bg_layers[#bg_layers + 1] = bg_pat end
    if #bg_layers > 0 then
      decls[#decls + 1] = { property = "background-image", value = table.concat(bg_layers, ", ") }
    end

    -- Cell padding (margins)
    local cmar = copy_map(resolved_tbl_mar)
    if type(tc_src.tcMar) == "table" then
      merge_margins(cmar, tc_src.tcMar)
    end
    local pad_right = is_bidi_visual and (dxa_to_pt(cmar.left) or 5.4) or (dxa_to_pt(cmar.right) or 5.4)
    local pad_left = is_bidi_visual and (dxa_to_pt(cmar.right) or 5.4) or (dxa_to_pt(cmar.left) or 5.4)
    decls[#decls + 1] = {
      property = "padding",
      value = string.format("%s %s %s %s",
        fmt_num(dxa_to_pt(cmar.top) or 0, "pt"),
        fmt_num(pad_right, "pt"),
        fmt_num(dxa_to_pt(cmar.bottom) or 0, "pt"),
        fmt_num(pad_left, "pt")),
    }

    -- Cell width from grid proportions or explicit tcW
    if use_grid_pct and (rec.r == 1 or rec.col_span == 1) then
      local sum_c = 0
      for cc = rec.c, math.min(rec.c2, #grid_cols) do
        sum_c = sum_c + (grid_cols[cc] or 0)
      end
      if sum_c > 0 and grid_sum > 0 then
        decls[#decls + 1] = { property = "width", value = fmt_num((sum_c / grid_sum) * 100, "%") }
      end
    elseif not has_explicit_tbl_w and tc_src.w and (trim_str(tc_src.wType) or ""):lower() == "dxa" then
      local pt = dxa_to_pt(tc_src.w)
      if pt and pt > 0 then
        decls[#decls + 1] = { property = "width", value = fmt_num(pt, "pt") }
      end
    end

    -- Vertical alignment & textDirection
    local tdir = trim_str(tc_src.textDirection)
    local va = trim_str(tc_src.vAlign)
    local va_l = va and va:lower() or nil
    if tdir == "tbRlV" then
      decls[#decls + 1] = { property = "writing-mode", value = "vertical-rl" }
      decls[#decls + 1] = { property = "text-orientation", value = "upright" }
      decls[#decls + 1] = { property = "text-align", value = "left" }
    elseif tdir == "tbRl" then
      decls[#decls + 1] = { property = "writing-mode", value = "vertical-rl" }
      decls[#decls + 1] = { property = "text-orientation", value = "sideways" }
      decls[#decls + 1] = { property = "text-align", value = "left" }
    elseif tdir == "btLr" then
      decls[#decls + 1] = { property = "text-align", value = "left" }
      if not va_l then
        decls[#decls + 1] = { property = "vertical-align", value = "bottom" }
      end
      if p_cell.contents then
        p_cell.contents = pandoc.List({ pandoc.Div(p_cell.contents, pandoc.Attr("", { "docx-tc-vdir" }, {})) })
      end
    end

    if va_l == "center" then
      decls[#decls + 1] = { property = "vertical-align", value = "middle" }
    elseif va_l == "bottom" then
      decls[#decls + 1] = { property = "vertical-align", value = "bottom" }
    elseif va_l == "top" then
      decls[#decls + 1] = { property = "vertical-align", value = "top" }
    end

    if rec.row_span == 1 and row_height_pt[rec.r] then
      decls[#decls + 1] = { property = "height", value = fmt_num(row_height_pt[rec.r], "pt") }
    end

    if #decls > 0 then
      local ccls = deps.css.register(decls)
      if ccls then
        local cclasses = {}
        if p_cell.classes then
          for k = 1, #p_cell.classes do cclasses[#cclasses + 1] = p_cell.classes[k] end
        end
        cclasses[#cclasses + 1] = ccls
        p_cell.classes = cclasses
      end
    end

    local run_decls = cond_text_decls(rec.conds_active, props.conds, protocol, deps.theme)
    if #run_decls > 0 and p_cell.contents then
      inject_style_span(p_cell.contents, run_decls, deps.css, protocol, rec.conds_active)
    end
  end

  return tbl_el, is_bidi_visual
end

return M
