-- pandoc-plus · filters/lib/numbering.lua
-- Stateful Word numbering engine: multi-level templates, Chinese & circled counters,
-- isLgl legal numbering, heading-linked numbering, Symbol/Wingdings bullets, picture bullets,
-- and suff (tab/space/nothing) + hanging/num-tab indentation.

local M = {}

-- Symbol & Wingdings Private-Use Area (PUA) -> standard Unicode glyph map
local PUA_GLYPH_MAP = {
  [0xF0B7] = "•", -- Symbol bullet
  [0xF0A7] = "▪", -- Symbol/Wingdings square
  [0xF02D] = "–", -- Symbol en-dash
  [0xF0E0] = "◊", -- Symbol lozenge
  [0xF0D8] = "➢", -- Wingdings 3D right arrowhead
  [0xF0FC] = "✓", -- Wingdings checkmark
  [0xF0FE] = "☑", -- Wingdings checked box
  [0xF076] = "❖", -- Wingdings diamond cluster
  [0xF06E] = "■", -- Wingdings black square
  [0xF0A8] = "□", -- Wingdings white square
  [0xF0D2] = "➢", -- Wingdings arrowhead
  [0xF0E8] = "➔", -- Wingdings heavy arrow
  [0xF070] = "□", -- Wingdings box
  [0xF06F] = "□", -- Wingdings drop-shadow box
}

local CN_DIGITS = { "零", "一", "二", "三", "四", "五", "六", "七", "八", "九" }
local CIRCLED_NUMS = {
  "①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩",
  "⑪", "⑫", "⑬", "⑭", "⑮", "⑯", "⑰", "⑱", "⑲", "⑳",
}

local function fmt_chinese(n)
  n = math.floor(tonumber(n) or 0)
  if n <= 0 then return tostring(n) end
  if n < 10 then return CN_DIGITS[n + 1] end
  if n < 20 then
    return "十" .. (n == 10 and "" or CN_DIGITS[(n % 10) + 1])
  end
  if n < 100 then
    local tens = math.floor(n / 10)
    local ones = n % 10
    return CN_DIGITS[tens + 1] .. "十" .. (ones == 0 and "" or CN_DIGITS[ones + 1])
  end
  if n < 1000 then
    local h = math.floor(n / 100)
    local rem = n % 100
    if rem == 0 then return CN_DIGITS[h + 1] .. "百" end
    if rem < 10 then return CN_DIGITS[h + 1] .. "百零" .. CN_DIGITS[rem + 1] end
    if rem < 20 then return CN_DIGITS[h + 1] .. "百一" .. fmt_chinese(rem) end
    return CN_DIGITS[h + 1] .. "百" .. fmt_chinese(rem)
  end
  return tostring(n)
end

local function fmt_alpha(n, upper)
  n = math.floor(tonumber(n) or 0)
  if n <= 0 then return tostring(n) end
  local base = upper and 64 or 96
  local out = ""
  while n > 0 do
    local rem = ((n - 1) % 26) + 1
    out = string.char(base + rem) .. out
    n = math.floor((n - 1) / 26)
  end
  return out
end

local function fmt_roman(n, upper)
  n = math.floor(tonumber(n) or 0)
  if n <= 0 or n > 3999 then return tostring(n) end
  local vals = {
    { 1000, "m" }, { 900, "cm" }, { 500, "d" }, { 400, "cd" },
    { 100, "c" }, { 90, "xc" }, { 50, "l" }, { 40, "xl" },
    { 10, "x" }, { 9, "ix" }, { 5, "v" }, { 4, "iv" }, { 1, "i" },
  }
  local out = ""
  for i = 1, #vals do
    while n >= vals[i][1] do
      out = out .. vals[i][2]
      n = n - vals[i][1]
    end
  end
  return upper and out:upper() or out
end

function M.format_number(n, numFmt)
  local f = tostring(numFmt or "decimal")
  if f == "decimal" then
    return tostring(n)
  elseif f == "decimalZero" then
    return (n < 10) and ("0" .. tostring(n)) or tostring(n)
  elseif f == "chineseCounting" or f == "chineseCountingThousand" or f == "japaneseCounting" or f == "ideographTraditional" then
    return fmt_chinese(n)
  elseif f == "decimalEnclosedCircleChinese" or f == "decimalEnclosedCircle" then
    return CIRCLED_NUMS[n] or ("(" .. tostring(n) .. ")")
  elseif f == "lowerLetter" then
    return fmt_alpha(n, false)
  elseif f == "upperLetter" then
    return fmt_alpha(n, true)
  elseif f == "lowerRoman" then
    return fmt_roman(n, false)
  elseif f == "upperRoman" then
    return fmt_roman(n, true)
  elseif f == "none" then
    return ""
  else
    return tostring(n)
  end
end

function M.map_bullet_text(txt)
  if type(txt) ~= "string" then return "•" end
  local out = {}
  for _, cp in utf8.codes(txt) do
    if PUA_GLYPH_MAP[cp] then
      out[#out + 1] = PUA_GLYPH_MAP[cp]
    elseif cp >= 0xF000 and cp <= 0xF0FF then
      local mapped = PUA_GLYPH_MAP[cp]
      out[#out + 1] = mapped or "•"
    else
      out[#out + 1] = utf8.char(cp)
    end
  end
  return table.concat(out)
end

local function build_index(protocol)
  local num_src = type(protocol) == "table" and protocol.numbering or nil
  if type(num_src) ~= "table" then
    return nil
  end
  local abs_map = {}
  if type(num_src.abstractNums) == "table" then
    for i = 1, #num_src.abstractNums do
      local a = num_src.abstractNums[i]
      if type(a) == "table" and a.abstractNumId ~= nil then
        local lvls = {}
        if type(a.levels) == "table" then
          for j = 1, #a.levels do
            local lv = a.levels[j]
            if type(lv) == "table" and lv.ilvl ~= nil then
              lvls[tostring(lv.ilvl)] = lv
            end
          end
        end
        abs_map[tostring(a.abstractNumId)] = {
          id = tostring(a.abstractNumId),
          multiLevelType = a.multiLevelType,
          levels = lvls,
        }
      end
    end
  end
  local num_map = {}
  if type(num_src.nums) == "table" then
    for i = 1, #num_src.nums do
      local nm = num_src.nums[i]
      if type(nm) == "table" and nm.numId ~= nil then
        local ovs = {}
        if type(nm.lvlOverrides) == "table" then
          for j = 1, #nm.lvlOverrides do
            local ov = nm.lvlOverrides[j]
            if type(ov) == "table" and ov.ilvl ~= nil then
              ovs[tostring(ov.ilvl)] = ov
            end
          end
        end
        num_map[tostring(nm.numId)] = {
          numId = tostring(nm.numId),
          abstractNumId = tostring(nm.abstractNumId or ""),
          overrides = ovs,
        }
      end
    end
  end
  local pic_map = {}
  if type(num_src.picBullets) == "table" then
    for i = 1, #num_src.picBullets do
      local pb = num_src.picBullets[i]
      if type(pb) == "table" and pb.id ~= nil then
        pic_map[tostring(pb.id)] = pb
      end
    end
  end
  -- Build pStyle -> (numId, ilvl) lookup if needed
  return {
    abs_map = abs_map,
    num_map = num_map,
    pic_map = pic_map,
  }
end

local function effective_level_def(idx, numId, ilvl)
  if not idx then return nil, nil end
  local nm = idx.num_map[tostring(numId)]
  local abs_id = nm and nm.abstractNumId or nil
  local ab = abs_id and idx.abs_map[tostring(abs_id)] or nil
  local base_lv = ab and ab.levels[tostring(ilvl)] or nil
  local ov = nm and nm.overrides[tostring(ilvl)] or nil
  if ov and type(ov.lvl) == "table" then
    return ov.lvl, ov
  end
  return base_lv, ov, ab
end

function M.new_tracker(protocol)
  local idx = build_index(protocol)
  if not idx then return nil end
  -- Each concrete list owns its counters even when templates are shared.
  local counters = {}
  local function initial(level, override)
    return tonumber(override and override.startOverride) or tonumber(level and level.start) or 1
  end

  local function advance(numId, ilvl_str)
    numId = tostring(numId or "")
    local ilvl = tonumber(ilvl_str)
    if numId == "" or numId == "0" or not ilvl then return nil end
    local nm = idx.num_map[numId]
    if not nm then return nil end
    local abs_id = nm.abstractNumId
    local ab = idx.abs_map[abs_id]
    if not ab then return nil end

    counters[numId] = counters[numId] or {}
    local cnts = counters[numId]

    local lv, ov = effective_level_def(idx, numId, ilvl)
    if not lv then return nil end

    local cur = cnts[ilvl]
    cnts[ilvl] = cur and (cur + 1) or initial(lv, ov)
    for d = ilvl + 1, 8 do
      local child = effective_level_def(idx, numId, d)
      local restart = tonumber(child and child.lvlRestart) or d
      if restart ~= 0 and ilvl < restart then cnts[d] = nil end
    end

    -- Ensure ancestor levels exist (if item starts at deeper level without parent)
    for anc = 0, ilvl - 1 do
      if cnts[anc] == nil then
        cnts[anc] = initial(effective_level_def(idx, numId, anc))
      end
    end

    -- Format marker text or picture bullet
    local numFmt = tostring(lv.numFmt or "decimal")
    local pic_bullet = nil
    if lv.lvlPicBulletId and idx.pic_map[tostring(lv.lvlPicBulletId)] then
      pic_bullet = idx.pic_map[tostring(lv.lvlPicBulletId)]
    end

    local marker_text = ""
    if not pic_bullet then
      if numFmt == "bullet" then
        marker_text = M.map_bullet_text(lv.lvlText or "•")
      else
        local tmpl = lv.lvlText or ("%" .. tostring(ilvl + 1) .. ".")
        local is_lgl = lv.isLgl == true
        marker_text = tmpl:gsub("%%([1-9])", function(d_str)
          local k = tonumber(d_str) - 1
          local val = cnts[k] or 1
          local klv = effective_level_def(idx, numId, k)
          local kfmt = is_lgl and "decimal" or (klv and klv.numFmt or "decimal")
          return M.format_number(val, kfmt)
        end)
      end
    end

    -- Compute effective indents and num tab stop from lvl.pPr
    local ppr = type(lv.pPr) == "table" and lv.pPr or {}
    local ind = type(ppr.ind) == "table" and ppr.ind or {}
    local left_tw = tonumber(ind.left or ind.start) or 0
    local hanging_tw = tonumber(ind.hanging) or 0
    local first_tw = tonumber(ind.firstLine) or 0
    local tab_tw = nil
    if type(ppr.tabs) == "table" then
      for ti = 1, #ppr.tabs do
        local tb = ppr.tabs[ti]
        if type(tb) == "table" and (tb.val == "num" or tb.val == "left") and tb.pos then
          tab_tw = tonumber(tb.pos)
          break
        end
      end
    end
    if not tab_tw then
      tab_tw = left_tw
    end

    return {
      numId = numId,
      abstractNumId = abs_id,
      ilvl = ilvl,
      numFmt = numFmt,
      counter = cnts[ilvl],
      text = marker_text,
      picBullet = pic_bullet,
      suff = tostring(lv.suff or "tab"):lower(),
      leftTwips = left_tw,
      hangingTwips = hanging_tw,
      firstLineTwips = first_tw,
      tabTwips = tab_tw,
      rPr = lv.rPr,
    }
  end

  return {
    advance = advance,
    index = idx,
  }
end

local function fmt_pt(tw)
  local pt = (tonumber(tw) or 0) / 20
  local s = string.format("%.3f", pt):gsub("0+$", ""):gsub("%.$", "")
  return (s == "-0" or s == "") and "0pt" or (s .. "pt")
end

local function find_first_context_id(blocks)
  if type(blocks) ~= "table" then return nil end
  for i = 1, #blocks do
    local b = blocks[i]
    if b.t == "Para" or b.t == "Plain" then
      local inl = b.content or {}
      for j = 1, #inl do
        if inl[j].t == "Span" and inl[j].attributes and inl[j].attributes["data-docx-context"] then
          return inl[j].attributes["data-docx-context"]
        end
      end
    end
  end
  return nil
end

local function build_marker_inlines(info, css, item_left_tw, item_hang_tw, marker_color)
  local out = pandoc.List()
  local marker_node
  if info.picBullet then
    local src = "assets/" .. tostring(info.picBullet.target or info.picBullet.mediaPath)
    local st = tostring(info.picBullet.style or "")
    local w = st:match("width%s*:%s*([%d%.]+%a+)") or "9pt"
    local h = st:match("height%s*:%s*([%d%.]+%a+)") or "9pt"
    local pb_cls = css.register({
      { property = "width", value = w },
      { property = "height", value = h },
      { property = "vertical-align", value = "-1pt" },
      { property = "display", value = "inline-block" },
    })
    local img = pandoc.Image({}, src, "", pandoc.Attr("", pb_cls and { "docx-pic-bullet", pb_cls } or { "docx-pic-bullet" }, {}))
    marker_node = img
  else
    marker_node = pandoc.Str(info.text)
  end

  local left_tw = item_left_tw or info.leftTwips or 0
  local hang_tw = item_hang_tw or info.hangingTwips or 0
  local tab_tw = info.tabTwips or left_tw

  local m_decls = {}
  if info.suff == "tab" then
    local start_tw = left_tw - hang_tw
    local span_tw = math.max(tab_tw - start_tw, 0)
    m_decls = {
      { property = "display", value = "inline-block" },
      { property = "text-indent", value = "0" },
      { property = "white-space", value = "nowrap" },
    }
    if span_tw > 0 then
      m_decls[#m_decls + 1] = { property = "min-width", value = fmt_pt(span_tw) }
      m_decls[#m_decls + 1] = { property = "padding-right", value = "0.3em" }
      m_decls[#m_decls + 1] = { property = "box-sizing", value = "border-box" }
    else
      m_decls[#m_decls + 1] = { property = "margin-right", value = "0.5em" }
    end
  end
  if marker_color and not info.picBullet and type(info.rPr) == "table" and type(info.rPr.color) == "table" then
    local decl = marker_color(info.rPr.color)
    if decl then m_decls[#m_decls + 1] = decl end
  end
  local classes = { "docx-list-marker" }
  if #m_decls > 0 then
    local cls = css.register(m_decls)
    if cls then classes[#classes + 1] = cls end
  end
  out:insert(pandoc.Span({ marker_node }, pandoc.Attr("", classes, {})))
  if info.suff == "space" then out:insert(pandoc.Space()) end
  return out
end

local function prepend_inlines_to_first_para(blocks, prefix_inlines, css, pad_left_pt, text_indent_pt)
  for i = 1, #blocks do
    local b = blocks[i]
    if b.t == "Para" or b.t == "Plain" then
      local merged = pandoc.List()
      for k = 1, #prefix_inlines do merged:insert(prefix_inlines[k]) end
      for k = 1, #b.content do merged:insert(b.content[k]) end
      b.content = merged
      local decls = {
        { property = "padding-left", value = pad_left_pt },
        { property = "text-indent", value = text_indent_pt },
        { property = "margin-top", value = "0" },
        { property = "margin-bottom", value = "0" },
      }
      local pcls = css.register(decls)
      blocks[i] = pandoc.Div({ b }, pandoc.Attr("", pcls and { "docx-list-item", pcls } or { "docx-list-item" }, {}))
      return true
    elseif b.t == "Div" and b.content then
      if prepend_inlines_to_first_para(b.content, prefix_inlines, css, pad_left_pt, text_indent_pt) then
        return true
      end
    end
  end
  return false
end

function M.process_list_block(list_el, tracker, protocol, css, process_blocks_fn, walk_ctx, config, marker_color)
  if not tracker or (list_el.t ~= "OrderedList" and list_el.t ~= "BulletList") then
    return nil
  end
  local any_matched = false

  local function walk_items(list_node)
    local litems = list_node.content or {}
    local group_start
    local output, group, prior = pandoc.List(), nil, nil
    local function flush()
      if not group then return end
      if list_node.t == "OrderedList" then
        local ordered = pandoc.OrderedList(group, list_node.listAttributes)
        if group_start then ordered.start = group_start end
        output:insert(ordered)
      else
        output:insert(pandoc.BulletList(group))
      end
      group, prior = nil, nil
    end
    for idx = 1, #litems do
      local item_blocks = litems[idx]
      -- Find first context for the item's leading paragraph (before nested lists)
      local cid = nil
      for bi = 1, #item_blocks do
        local blk = item_blocks[bi]
        if blk.t == "Para" or blk.t == "Plain" then
          cid = find_first_context_id({ blk })
          break
        elseif blk.t == "Div" then
          cid = find_first_context_id(blk.content)
          if cid then break end
        elseif blk.t == "OrderedList" or blk.t == "BulletList" then
          break
        end
      end
      local ctx = cid and protocol.contexts and protocol.contexts[cid] or nil
      local info = (ctx and ctx.numId and ctx.ilvl ~= nil) and tracker.advance(ctx.numId, ctx.ilvl) or nil

      -- Normalize item blocks first (but preserve nested lists recursively via process_blocks_fn or inner walk)
      local new_blocks, detached = pandoc.List(), pandoc.List()
      local target = new_blocks
      for bi = 1, #item_blocks do
        local blk = item_blocks[bi]
        if blk.t == "OrderedList" or blk.t == "BulletList" then
          for _, sub in ipairs(walk_items(blk)) do target:insert(sub) end
        else
          local next_id = bi > 1 and find_first_context_id({blk})
          local next_ctx = next_id and protocol.contexts[next_id]
          if next_ctx and tostring(next_ctx.numId) == "0" then target = detached end
          local processed = process_blocks_fn({ blk }, walk_ctx, protocol, config)
          for pi = 1, #processed do target:insert(processed[pi]) end
        end
      end

      if info then
        any_matched = true
        -- Effective indent: paragraph direct ind overrides lvl ind
        local p_ind = (ctx and type(ctx.pPr) == "table" and type(ctx.pPr.ind) == "table") and ctx.pPr.ind or {}
        local eff_left = tonumber(p_ind.left or p_ind.start) or info.leftTwips or 420
        local eff_hang = tonumber(p_ind.hanging) or info.hangingTwips or 420
        local pad_left_pt = fmt_pt(eff_left)
        local text_indent_pt = eff_hang > 0 and ("-" .. fmt_pt(eff_hang)) or "0pt"
        local marker_ils = build_marker_inlines(info, css, eff_left, eff_hang, marker_color)
        prepend_inlines_to_first_para(new_blocks, marker_ils, css, pad_left_pt, text_indent_pt)
      end
      if prior and info and (info.numId ~= prior.numId or info.ilvl ~= prior.ilvl or info.counter ~= prior.counter + 1) then flush() end
      if not group then
        group = pandoc.List()
        group_start = info and info.counter
      end
      group:insert(new_blocks)
      prior = info
      if #detached > 0 then
        flush()
        for _, block in ipairs(detached) do output:insert(block) end
      end
    end
    flush()
    return output
  end

  local result = walk_items(list_el)
  if not any_matched then
    return nil
  end
  return pandoc.Div(result, pandoc.Attr("", { "docx-list" }, {}))
end

function M.process_header_numbering(header_el, tracker, protocol)
  if not tracker or header_el.t ~= "Header" then
    return
  end
  local cid = nil
  local function find_cid(ils)
    if not ils then return nil end
    for i = 1, #ils do
      local el = ils[i]
      if el.t == "Span" and el.attributes and el.attributes["data-docx-context"] then
        return el.attributes["data-docx-context"]
      elseif el.content then
        local c = find_cid(el.content)
        if c then return c end
      end
    end
    return nil
  end
  cid = find_cid(header_el.content)
  local ctx = cid and protocol.contexts and protocol.contexts[cid] or nil
  if not ctx or not ctx.numId or ctx.ilvl == nil then
    return
  end
  local info = tracker.advance(ctx.numId, ctx.ilvl)
  if not info or info.text == "" then
    return
  end
  local prefix = pandoc.List()
  prefix:insert(pandoc.Str(info.text))
  if info.suff == "space" or info.suff == "tab" then
    prefix:insert(pandoc.Space())
  end
  for i = 1, #header_el.content do
    prefix:insert(header_el.content[i])
  end
  header_el.content = prefix
end

return M
