-- pandoc-plus · filters/lib/section.lua
-- Document background, multi-column sections, page/section borders, and watermarks.

local M = {}

local VML_NAMED_COLORS = {
  black = "000000",
  silver = "C0C0C0",
  gray = "808080",
  grey = "808080",
  white = "FFFFFF",
  maroon = "800000",
  red = "FF0000",
  purple = "800080",
  fuchsia = "FF00FF",
  green = "008000",
  lime = "00FF00",
  olive = "808000",
  yellow = "FFFF00",
  navy = "000080",
  blue = "0000FF",
  teal = "008080",
  aqua = "00FFFF",
}

local function fmt_num(n)
  local s = string.format("%.3f", n):gsub("0+$", ""):gsub("%.$", "")
  if s == "-0" or s == "" then
    return "0"
  end
  return s
end

local function resolve_vml_color(raw, theme_mod)
  if type(raw) ~= "string" or raw == "" then
    return nil
  end
  local lower = raw:lower():gsub("%s+", "")
  if VML_NAMED_COLORS[lower] then
    return "#" .. VML_NAMED_COLORS[lower]
  end
  local hx = theme_mod and theme_mod.normalize_hex(raw) or nil
  if hx then
    return "#" .. hx
  end
  return nil
end

function M.apply_document_background(protocol, config, deps)
  if not config.preserve_color or config.color_mode == "reader" then
    return false
  end
  if type(protocol) ~= "table" or type(protocol.background) ~= "table" then
    return false
  end
  local bg = protocol.background
  local theme_mod = deps and deps.theme
  local resolve_mod = deps and deps.resolve
  local css = deps and deps.css
  if not css or not theme_mod then
    return false
  end
  local rgb = nil
  if bg.themeColor and resolve_mod and resolve_mod.resolve_color_value then
    local th = protocol.theme
    local c = resolve_mod.resolve_color_value({
      val = bg.color,
      themeColor = bg.themeColor,
      themeTint = bg.themeTint,
      themeShade = bg.themeShade,
    }, theme_mod, th, {})
    if type(c) == "table" and c.kind == "rgb" and c.rgb then
      rgb = c.rgb
    end
  end
  if not rgb and bg.color then
    rgb = theme_mod.normalize_hex(bg.color)
  end
  if rgb and rgb:upper() ~= "FFFFFF" then
    return css.add_document_rule("body", {
      { property = "background-color", value = "#" .. rgb:upper() },
    })
  end
  return false
end

local function find_context_id_in_inlines(inlines)
  if not inlines then
    return nil
  end
  for i = 1, #inlines do
    local el = inlines[i]
    if (el.t == "Span" or el.t == "Image") and el.attributes and el.attributes["data-docx-context"] then
      return el.attributes["data-docx-context"]
    end
    if el.content then
      local cid = find_context_id_in_inlines(el.content)
      if cid then
        return cid
      end
    end
  end
  return nil
end

local function find_context_id_in_block(block)
  if not block then
    return nil
  end
  local t = block.t
  if t == "Para" or t == "Plain" or t == "Header" then
    return find_context_id_in_inlines(block.content)
  elseif t == "Div" or t == "BlockQuote" then
    for i = 1, #(block.content or {}) do
      local cid = find_context_id_in_block(block.content[i])
      if cid then
        return cid
      end
    end
  elseif t == "BulletList" or t == "OrderedList" then
    for i = 1, #(block.content or {}) do
      local item = block.content[i]
      for j = 1, #item do
        local cid = find_context_id_in_block(item[j])
        if cid then
          return cid
        end
      end
    end
  elseif t == "Table" then
    local function scan_rows(rows)
      for i = 1, #(rows or {}) do
        local cells = rows[i].cells or rows[i]
        for j = 1, #(cells or {}) do
          for k = 1, #(cells[j].contents or {}) do
            local cid = find_context_id_in_block(cells[j].contents[k])
            if cid then
              return cid
            end
          end
        end
      end
      return nil
    end
    if block.head and block.head.rows then
      local cid = scan_rows(block.head.rows)
      if cid then return cid end
    end
    for i = 1, #(block.bodies or {}) do
      local cid = scan_rows(block.bodies[i].body)
      if cid then return cid end
    end
  end
  return nil
end

local function block_section_id(block, protocol)
  local cid = find_context_id_in_block(block)
  if not cid or type(protocol.contexts) ~= "table" then
    return nil
  end
  local ctx = protocol.contexts[cid]
  return ctx and ctx.sectionId or nil
end

local function has_active_border(pb)
  if type(pb) ~= "table" then
    return false
  end
  for _, side in ipairs({ "top", "left", "bottom", "right" }) do
    local b = pb[side]
    if type(b) == "table" and b.val and tostring(b.val):lower() ~= "none" and tostring(b.val):lower() ~= "nil" then
      return true
    end
  end
  return false
end

local function is_active_section(sec)
  if type(sec) ~= "table" then
    return false
  end
  if type(sec.cols) == "table" and (tonumber(sec.cols.num) or 1) >= 2 then
    return true
  end
  if sec.textDirection == "tbRl" or has_active_border(sec.pgBorders) then
    return true
  end
  if type(sec.watermark) == "table" then
    return true
  end
  return false
end

local function has_class(el, cls)
  if not el or not el.classes then
    return false
  end
  for i = 1, #el.classes do
    if el.classes[i] == cls then
      return true
    end
  end
  return false
end

local function is_col_break_span(el)
  return el and el.t == "Span" and has_class(el, "docx-col-break")
end

local function inlines_have_content(list)
  for i = 1, #(list or {}) do
    local el = list[i]
    if el.t == "Str" and el.text ~= "" then
      return true
    elseif el.t == "Span" and not is_col_break_span(el) and not has_class(el, "docx-page-break") then
      if inlines_have_content(el.content) then
        return true
      end
    elseif el.t ~= "Space" and el.t ~= "SoftBreak" and el.t ~= "LineBreak" and el.t ~= "Span" then
      return true
    end
  end
  return false
end

-- Split an inline list into 1+ inline lists wherever docx-col-break appears (including nested inside normalized spans).
local function split_inlines_on_col_break(inlines)
  local buckets = { pandoc.List() }
  local function cur()
    return buckets[#buckets]
  end
  local function walk_list(list, wrapper_fn)
    for i = 1, #(list or {}) do
      local el = list[i]
      if is_col_break_span(el) then
        buckets[#buckets + 1] = pandoc.List()
      elseif el.t == "Span" and el.content then
        -- Check if this span contains a docx-col-break
        local has_cb = false
        local function check(sub)
          for j = 1, #(sub or {}) do
            if is_col_break_span(sub[j]) then
              has_cb = true
              return
            elseif sub[j].t == "Span" and sub[j].content then
              check(sub[j].content)
              if has_cb then return end
            end
          end
        end
        check(el.content)
        if has_cb then
          -- Distribute chunks across current and new buckets preserving this span's Attr
          local attr = el.attr
          local inner_segs = split_inlines_on_col_break(el.content)
          for si = 1, #inner_segs do
            if si > 1 then
              buckets[#buckets + 1] = pandoc.List()
            end
            if inlines_have_content(inner_segs[si]) then
              local wrapped = pandoc.Span(inner_segs[si], attr)
              if wrapper_fn then
                cur():insert(wrapper_fn(wrapped))
              else
                cur():insert(wrapped)
              end
            end
          end
        else
          cur():insert(wrapper_fn and wrapper_fn(el) or el)
        end
      else
        cur():insert(wrapper_fn and wrapper_fn(el) or el)
      end
    end
  end
  walk_list(inlines, nil)
  return buckets
end

local function split_block_on_col_breaks(block)
  if block.t == "Para" or block.t == "Plain" then
    local segs = split_inlines_on_col_break(block.content)
    if #segs <= 1 then
      return { block }, false
    end
    local out = {}
    for i = 1, #segs do
      if inlines_have_content(segs[i]) then
        local ctor = block.t == "Para" and pandoc.Para or pandoc.Plain
        out[#out + 1] = { block = ctor(segs[i]), break_after = (i < #segs) }
      else
        -- Break occurred at start/end of paragraph; mark previous item to break after
        if #out > 0 then
          out[#out].break_after = true
        end
      end
    end
    return out, true
  elseif block.t == "Div" and has_class(block, "docx-p") and #(block.content or {}) == 1 then
    local inner = block.content[1]
    if inner.t == "Para" or inner.t == "Plain" then
      local segs = split_inlines_on_col_break(inner.content)
      if #segs <= 1 then
        return { block }, false
      end
      local out = {}
      for i = 1, #segs do
        if inlines_have_content(segs[i]) then
          local ctor = inner.t == "Para" and pandoc.Para or pandoc.Plain
          out[#out + 1] = { block = pandoc.Div({ ctor(segs[i]) }, block.attr), break_after = (i < #segs) }
        elseif #out > 0 then
          out[#out].break_after = true
        end
      end
      return out, true
    end
  end
  return { block }, false
end

local function build_cols_blocks(cols, grp_blocks, css)
  local num = tonumber(cols.num) or 1
  if num < 2 then
    return grp_blocks, {}
  end
  local space_pt = (tonumber(cols.space) or 420) / 20
  local sep = cols.sep == true
  local cdefs = type(cols.colDefs) == "table" and cols.colDefs or {}

  -- Unequal-width columns with explicit colDefs -> CSS Grid with symmetric gap+rule
  if cols.equalWidth == false and #cdefs >= num then
    local col_buckets = { pandoc.List() }
    for i = 1, #grp_blocks do
      local parts, did_split = split_block_on_col_breaks(grp_blocks[i])
      if not did_split then
        col_buckets[#col_buckets]:insert(grp_blocks[i])
      else
        for pi = 1, #parts do
          local item = parts[pi]
          col_buckets[#col_buckets]:insert(item.block)
          if item.break_after then
            col_buckets[#col_buckets + 1] = pandoc.List()
          end
        end
      end
    end
    -- Remove trailing empty bucket if break was at the very end without following content
    while #col_buckets > 1 and #col_buckets[#col_buckets] == 0 do
      col_buckets[#col_buckets] = nil
    end
    -- Distribute blocks into remaining columns if fewer buckets than target columns
    while #col_buckets < num do
      local best_idx = nil
      local best_len = 1
      for bi = 1, #col_buckets do
        if #col_buckets[bi] > best_len then
          best_len = #col_buckets[bi]
          best_idx = bi
        end
      end
      if not best_idx then
        break
      end
      local src = col_buckets[best_idx]
      local split_at = math.ceil(#src / 2)
      local left_b = pandoc.List()
      local right_b = pandoc.List()
      for k = 1, #src do
        if k <= split_at then
          left_b:insert(src[k])
        else
          right_b:insert(src[k])
        end
      end
      col_buckets[best_idx] = left_b
      table.insert(col_buckets, best_idx + 1, right_b)
    end

    local tracks = {}
    for ci = 1, num do
      local w = tonumber(cdefs[ci] and cdefs[ci].w)
      if w and w > 0 then
        tracks[#tracks + 1] = tostring(math.floor(w)) .. "fr"
      else
        tracks[#tracks + 1] = "1fr"
      end
    end
    local grid_cls = css.register({
      { property = "display", value = "grid" },
      { property = "grid-template-columns", value = table.concat(tracks, " ") },
      { property = "column-gap", value = "0" },
      { property = "margin-top", value = "8pt" },
      { property = "margin-bottom", value = "10pt" },
    })

    local cells = pandoc.List()
    local half_pt = fmt_num(space_pt / 2) .. "pt"
    for ci = 1, num do
      local cell_decls = {
        { property = "box-sizing", value = "border-box" },
      }
      if ci > 1 then
        cell_decls[#cell_decls + 1] = { property = "padding-left", value = half_pt }
        if sep then
          cell_decls[#cell_decls + 1] = { property = "border-left", value = "0.75pt solid #808080" }
        end
      end
      if ci < num then
        cell_decls[#cell_decls + 1] = { property = "padding-right", value = half_pt }
      end
      local cell_cls = css.register(cell_decls)
      local cclasses = { "docx-col-cell" }
      if cell_cls then cclasses[#cclasses + 1] = cell_cls end
      cells:insert(pandoc.Div(col_buckets[ci] or pandoc.List(), pandoc.Attr("", cclasses, {})))
    end
    local classes = { "docx-cols-grid" }
    if grid_cls then classes[#classes + 1] = grid_cls end
    return { pandoc.Div(cells, pandoc.Attr("", classes, {})) }, {}
  end

  -- Equal-width columns -> CSS3 multi-column
  local col_decls = {
    { property = "column-count", value = tostring(num) },
    { property = "column-gap", value = fmt_num(space_pt) .. "pt" },
    { property = "margin-top", value = "8pt" },
    { property = "margin-bottom", value = "10pt" },
  }
  if sep then
    col_decls[#col_decls + 1] = { property = "column-rule", value = "0.75pt solid #808080" }
  end
  local col_cls = css.register(col_decls)
  return grp_blocks, col_cls and { "docx-cols-equal", col_cls } or { "docx-cols-equal" }
end

local function side_double_widths(b, side)
  local val = tostring(b.val or ""):lower()
  -- Word renders thinThickSmallGap as outer-thick / inner-thin on top & left,
  -- and thickThinSmallGap as outer-thin / inner-thick on bottom & right.
  if val == "thinthicksmallgap" or val == "thinthickmediumgap" or val == "thinthicklargegap" then
    return "2.5pt", "0.85pt"
  elseif val == "thickthinsmallgap" or val == "thickthinmediumgap" or val == "thickthinlargegap" then
    return "0.85pt", "2.5pt"
  elseif val == "double" then
    return "1.5pt", "1.5pt"
  end
  local w = fmt_num(math.max(0.5, (tonumber(b.sz) or 4) / 8)) .. "pt"
  return w, nil
end

local function wrap_pg_borders(pgBorders, content_blocks, css, theme_mod)
  if not has_active_border(pgBorders) then
    return content_blocks
  end
  local outer_decls = {
    { property = "box-sizing", value = "border-box" },
    { property = "margin-top", value = "10pt" },
    { property = "margin-bottom", value = "10pt" },
  }
  local inner_decls = {
    { property = "box-sizing", value = "border-box" },
    { property = "padding", value = "14pt 18pt" },
  }
  local has_inner = false
  for _, side in ipairs({ "top", "left", "bottom", "right" }) do
    local b = pgBorders[side]
    if type(b) == "table" and b.val and tostring(b.val):lower() ~= "none" and tostring(b.val):lower() ~= "nil" then
      local col = resolve_vml_color(b.color, theme_mod) or "currentColor"
      local ow, iw = side_double_widths(b, side)
      local bstyle = "solid"
      local bval = tostring(b.val):lower()
      if bval == "dotted" then
        bstyle = "dotted"
      elseif bval == "dashed" or bval == "dash" then
        bstyle = "dashed"
      end
      outer_decls[#outer_decls + 1] = { property = "border-" .. side, value = ow .. " " .. bstyle .. " " .. col }
      if iw then
        has_inner = true
        inner_decls[#inner_decls + 1] = { property = "border-" .. side, value = iw .. " solid " .. col }
      end
    end
  end
  if has_inner then
    outer_decls[#outer_decls + 1] = { property = "padding", value = "2pt" }
    local o_cls = css.register(outer_decls)
    local i_cls = css.register(inner_decls)
    local inner_classes = { "docx-section-border-inner" }
    if i_cls then inner_classes[#inner_classes + 1] = i_cls end
    local outer_classes = { "docx-section-border-outer" }
    if o_cls then outer_classes[#outer_classes + 1] = o_cls end
    local inner_div = pandoc.Div(content_blocks, pandoc.Attr("", inner_classes, {}))
    return { pandoc.Div({ inner_div }, pandoc.Attr("", outer_classes, {})) }
  else
    outer_decls[#outer_decls + 1] = { property = "padding", value = "14pt 18pt" }
    local o_cls = css.register(outer_decls)
    local outer_classes = { "docx-section-border-outer" }
    if o_cls then outer_classes[#outer_classes + 1] = o_cls end
    return { pandoc.Div(content_blocks, pandoc.Attr("", outer_classes, {})) }
  end
end

local function wrap_watermark(wm, content_blocks, config, css, font_mod, theme_mod)
  if type(wm) ~= "table" then
    return content_blocks
  end
  local wm_node = nil
  if wm.kind == "text" and type(wm.text) == "string" and wm.text ~= "" then
    local lbl_decls = {
      { property = "display", value = "inline-block" },
      { property = "font-size", value = "4.4em" },
      { property = "line-height", value = "1.1" },
      { property = "white-space", value = "nowrap" },
      { property = "font-weight", value = "normal" },
    }
    local col = resolve_vml_color(wm.color, theme_mod) or "#C0C0C0"
    lbl_decls[#lbl_decls + 1] = { property = "color", value = col }
    local op = tonumber(wm.opacity)
    if op and op > 0 and op <= 1 then
      lbl_decls[#lbl_decls + 1] = { property = "opacity", value = fmt_num(op) }
    else
      lbl_decls[#lbl_decls + 1] = { property = "opacity", value = "0.5" }
    end
    local rot = tonumber(wm.rotation)
    if rot then
      lbl_decls[#lbl_decls + 1] = { property = "transform", value = "rotate(" .. fmt_num(rot) .. "deg)" }
    end
    if config.preserve_font and type(wm.font) == "string" and wm.font ~= "" then
      local safe_f = wm.font:gsub('"', '\\"')
      lbl_decls[#lbl_decls + 1] = { property = "font-family", value = '"' .. safe_f .. '"' }
    end
    local lbl_cls = css.register(lbl_decls)
    local span_classes = { "docx-watermark-label" }
    if lbl_cls then span_classes[#span_classes + 1] = lbl_cls end
    local sp = pandoc.Span({ pandoc.Str(wm.text) }, pandoc.Attr("", span_classes, {}))
    wm_node = pandoc.Div({ pandoc.Plain({ sp }) }, pandoc.Attr("", { "docx-watermark", "docx-watermark-text" }, {}))
  elseif wm.kind == "picture" and (wm.target or wm.mediaPath) then
    local src = "assets/" .. tostring(wm.target or wm.mediaPath)
    local img_decls = {
      { property = "max-width", value = "65%" },
      { property = "max-height", value = "80%" },
      { property = "width", value = "220pt" },
      { property = "height", value = "auto" },
      { property = "object-fit", value = "contain" },
    }
    -- Word washout (gain/blacklevel) lifts brightness and softens contrast into pale pastel
    if wm.gain or wm.blacklevel then
      img_decls[#img_decls + 1] = { property = "opacity", value = "0.42" }
      img_decls[#img_decls + 1] = { property = "filter", value = "brightness(1.35) contrast(0.72)" }
    elseif wm.opacity then
      local op = tonumber(wm.opacity)
      if op and op > 0 and op <= 1 then
        img_decls[#img_decls + 1] = { property = "opacity", value = fmt_num(op) }
      end
    end
    local img_cls = css.register(img_decls)
    local img_classes = { "docx-watermark-img" }
    if img_cls then img_classes[#img_classes + 1] = img_cls end
    local img = pandoc.Image({}, src, "", pandoc.Attr("", img_classes, {}))
    wm_node = pandoc.Div({ pandoc.Plain({ img }) }, pandoc.Attr("", { "docx-watermark", "docx-watermark-pic" }, {}))
  end

  if not wm_node then
    return content_blocks
  end
  local body_div = pandoc.Div(content_blocks, pandoc.Attr("", { "docx-watermark-body" }, {}))
  return { pandoc.Div({ wm_node, body_div }, pandoc.Attr("", { "docx-section-watermark" }, {})) }
end

-- Only the reader can distinguish an empty break from a table/image-only
-- section. Older protocols and unknown directions must not trigger book RTL.
function M.all_vertical(protocol)
  local found = false
  for _, s in ipairs(protocol.sections or {}) do
    if type(s.hasBody) ~= "boolean" then return false end
    if s.hasBody then
      if s.textDirection ~= "tbRl" then return false end
      found = true
    end
  end
  return found
end

function M.apply_sections(blocks, protocol, config, deps)
  if not blocks or type(protocol) ~= "table" or type(protocol.sections) ~= "table" then
    return blocks
  end
  local css = deps and deps.css
  local theme_mod = deps and deps.theme
  local font_mod = deps and deps.font
  if not css then
    return blocks
  end

  local sec_map = {}
  local full_section
  for i = 1, #protocol.sections do
    local s = protocol.sections[i]
    if type(s) == "table" and s.id then
      sec_map[tostring(s.id)] = s
      if config.book_vertical and s.hasBody then full_section = s end
    end
  end

  local any_active = false
  for _, s in pairs(sec_map) do
    if is_active_section(s) then
      any_active = true
      break
    end
  end
  if not any_active then
    return blocks
  end

  local out = pandoc.List()
  local i = 1
  while i <= #blocks do
    local b = blocks[i]
    local sid = block_section_id(b, protocol)
    -- A standalone graphic may lack a text context. Only infer its
    -- orientation in a uniformly vertical book, never borders or columns.
    local sec = sid and sec_map[sid] or (full_section and {textDirection = "tbRl"})
    if sec and is_active_section(sec) then
      local grp = pandoc.List()
      local j = i
      while j <= #blocks do
        local nsid = block_section_id(blocks[j], protocol)
        if nsid == sid then
          grp:insert(blocks[j])
          j = j + 1
        else
          break
        end
      end

      local inner_blocks = grp
      local extra_sec_classes = { "docx-section" }
      if sec.textDirection == "tbRl" then
        extra_sec_classes[#extra_sec_classes + 1] = "docx-vertical"
        if config.book_vertical then
          extra_sec_classes[#extra_sec_classes + 1] = "docx-book-vertical"
        end
        config.has_east_asian = true
      end
      if type(sec.cols) == "table" and (tonumber(sec.cols.num) or 1) >= 2 then
        local cblocks, cclasses = build_cols_blocks(sec.cols, inner_blocks, css)
        inner_blocks = cblocks
        for _, cc in ipairs(cclasses) do
          extra_sec_classes[#extra_sec_classes + 1] = cc
        end
      end
      if has_active_border(sec.pgBorders) then
        inner_blocks = wrap_pg_borders(sec.pgBorders, inner_blocks, css, theme_mod)
      end
      if type(sec.watermark) == "table" then
        inner_blocks = wrap_watermark(sec.watermark, inner_blocks, config, css, font_mod, theme_mod)
      end
      out:insert(pandoc.Div(inner_blocks, pandoc.Attr("", extra_sec_classes, {})))
      i = j
    else
      out:insert(b)
      i = i + 1
    end
  end
  return out
end

local function clean_inlines_markers(inlines)
  if not inlines then
    return inlines
  end
  local out = pandoc.List()
  for i = 1, #inlines do
    local el = inlines[i]
    if el.t == "Span" and (has_class(el, "docx-col-break") or has_class(el, "docx-page-break")) then
      -- drop empty break marker span
    elseif el.t == "Span" and el.content then
      el.content = clean_inlines_markers(el.content)
      if #el.content > 0 or not has_class(el, "docx-normalized-run") then
        out:insert(el)
      end
    elseif el.content and (el.t == "Emph" or el.t == "Strong" or el.t == "Link"
      or el.t == "Underline" or el.t == "Strikeout" or el.t == "Superscript" or el.t == "Subscript"
      or el.t == "SmallCaps" or el.t == "Quoted" or el.t == "Cite") then
      el.content = clean_inlines_markers(el.content)
      out:insert(el)
    else
      out:insert(el)
    end
  end
  return out
end

function M.strip_break_markers(blocks)
  if not blocks then
    return blocks
  end
  for i = 1, #blocks do
    local b = blocks[i]
    if b.t == "Para" or b.t == "Plain" or b.t == "Header" then
      b.content = clean_inlines_markers(b.content)
    elseif b.t == "Div" or b.t == "BlockQuote" then
      b.content = M.strip_break_markers(b.content)
    elseif b.t == "BulletList" or b.t == "OrderedList" then
      for j = 1, #b.content do
        b.content[j] = M.strip_break_markers(b.content[j])
      end
    end
  end
  return blocks
end

return M
