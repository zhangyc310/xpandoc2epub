-- Preserve run boundaries for style resolution. Join only adjacent runs with
-- the same eastAsianLayout id, and only after hidden runs have been removed.
local M = {}
local prefix = "data-docx-ea-"
local brackets = { round = {"(", ")"}, square = {"[", "]"}, curly = {"{", "}"}, angle = {"<", ">"} }

local function span(cls, children)
  return pandoc.Span(children, pandoc.Attr("", {cls}, {}))
end

local function stack(top, bottom)
  return span("docx-ea-stack", {span("docx-ea-row", top), span("docx-ea-row", bottom)})
end

local function clamp(n, lo, hi)
  return math.max(lo, math.min(n, hi))
end

-- Count wide/fullwidth bases and emoji presentation clusters in half-cells.
-- This is a line-break heuristic, not a measurement of a proportional font.
local function cells(cluster)
  if M.is_wide(cluster.first) then return 2 end
  for _, cp in ipairs(cluster.cps) do
    if cp == 0xFE0F or cp == 0x20E3 or (cp >= 0x1F1E6 and cp <= 0x1F1FF) then return 2 end
  end
  return 1
end

local function bracketed(body, pair, scale)
  if not pair then return {body} end
  local function mark(s)
    if scale <= 1.25 then return pandoc.Str(s) end
    local el = span("docx-ea-bracket", {pandoc.Str(s)})
    el.attributes.style = string.format("transform:scaleY(%.3f)", math.min(1.65, scale))
    return el
  end
  return {mark(pair[1]), body, mark(pair[2])}
end

-- Only split transparent formatting wrappers. Links, notes, explicit line
-- breaks and other structured content keep their original object boundaries.
local formats = {
  Strong=true, Emph=true, SmallCaps=true, Superscript=true,
  Subscript=true, Underline=true, Strikeout=true,
}

local function collect(items, pieces)
  for _, item in ipairs(items) do
    if formats[item.t] then
      if not collect(item.content, pieces) then return false end
    elseif item.t == "Str" or item.t == "Space" then
      pieces[#pieces + 1] = item.text or " "
    else
      return false
    end
  end
  return true
end

local function split(items, remaining)
  local a, b = pandoc.List(), pandoc.List()
  for _, item in ipairs(items) do
    if formats[item.t] then
      local x, y
      x, y, remaining = split(item.content, remaining)
      if #x > 0 then a:insert(pandoc[item.t](x)) end
      if #y > 0 then b:insert(pandoc[item.t](y)) end
    else
      local text = item.text or " "
      if remaining <= 0 then b:insert(item)
      elseif #text <= remaining then a:insert(item)
      else
        a:insert(pandoc.Str(text:sub(1, remaining)))
        b:insert(pandoc.Str(text:sub(remaining + 1)))
      end
      remaining = remaining - #text
    end
  end
  return a, b, remaining
end

local function combine(runs, kind, font, config, diagnostics)
  local pair = brackets[kind]
  local function fallback()
    diagnostics.emit({code="DOCX_COMBINE_FALLBACK", property="eastAsianLayout",
      action="keep-inline", message="Cannot split this group safely. Kept inline content."})
    local body = span("docx-ea-fallback", runs):walk({
      LineBreak = function() return pandoc.Space() end
    })
    return span("docx-ea-combine", bracketed(body, pair, 1))
  end
  local pieces, scale = {}, 1
  for _, run in ipairs(runs) do
    local hp = tonumber(run.attributes["data-docx-size-hp"])
    if config.preserve_size and hp then scale = math.max(scale, hp / (config.base_pt * 2)) end
    if not collect(run.content, pieces) then return fallback() end
  end
  -- Cluster across run boundaries first. The UTF-8 cut then maps back
  -- onto the original styled pieces, including a separately styled mark.
  local clusters = font.grapheme_clusters(table.concat(pieces))
  if #clusters < 2 then return fallback() end
  local total, bytes, cut, best = 0, 0, 0, math.huge
  for _, c in ipairs(clusters) do
    total, bytes = total + cells(c), bytes + #c.text
    c.width, c.stop = total, bytes
  end
  for i = 1, #clusters - 1 do
    local distance = math.abs(clusters[i].width * 2 - total)
    if distance <= best then cut, best = clusters[i].stop, distance end
  end
  local top, bottom = pandoc.List(), pandoc.List()
  for _, run in ipairs(runs) do
    local a, b
    a, b, cut = split(run.content, cut)
    if #a > 0 then top:insert(pandoc.Span(a, run.attr)) end
    if #b > 0 then
      local tail = pandoc.Span(b, run.attr)
      if #a > 0 then tail.identifier = "" end
      bottom:insert(tail)
    end
  end
  return span("docx-ea-combine", bracketed(stack(top, bottom), pair, scale))
end

local shapes = {["○"]="circle", ["□"]="square", ["△"]="triangle", ["◇"]="diamond"}

-- Only consume the structured reader result. Never evaluate field instructions
-- or interpolate document text in a selector, declaration or raw HTML node.
function M.equation(el, config, diagnostics, font)
  local function get(key) return el.attributes["data-docx-eq-" .. key] end
  local kind = get("kind")
  if get("source") == "cache" then
    if kind ~= "enclosure" and kind ~= "stack" then
      diagnostics.emit({code="DOCX_EQ_CACHED", property="EQ", action="keep-cache",
        message="Unsupported EQ layout. Preserved its cached content."})
    end
    return span("docx-eq-cache", el.content)
  end
  local base = config.base_pt * 2
  local function size(key, default)
    local hp = tonumber(get(key .. "-sz"))
    return hp and hp > 0 and hp / base or default
  end
  local function label(key, ratio)
    local text = get(key)
    local node = span("docx-eq-" .. key, pandoc.Inlines(text))
    local style = string.format("font-size:%.4fem", ratio)
    if config.preserve_font and config.font_mode == "source" then
      local face = (text:find("[\128-\255]") and get(key .. "-font-eastAsia"))
        or get(key .. "-font-ascii") or get(key .. "-font-hAnsi")
      if face then style = style .. ";font-family:" .. font.css_escape_name(face) end
    end
    node.attributes.style = style
    return node
  end
  local shape = shapes[get("frame")]
  if kind == "enclosure" and shape and get("inner") then
    local fp, ip = tonumber(get("frame-position")) or 0, tonumber(get("inner-position")) or 0
    local frame = clamp(size("frame", 1 + math.max(0, -2 * fp / base)), 0.75, 2)
    local large = frame > 1.05 or (fp < 0 and ip <= 0)
    local inner = size("inner", large and 1 or math.max(0.5, 1 - 2 * ip / base))
    local fit = shape == "triangle" and 0.46 or shape == "diamond" and 0.54 or 0.70
    local box = span("docx-eq-enclosure", {label("inner", clamp(inner, 0.32, frame * fit))})
    box.classes:insert("docx-eq-" .. shape)
    box.classes:insert(large and "docx-eq-large" or "docx-eq-shrink")
    box.attributes.style = string.format("width:%.4fem;height:%.4fem", frame, frame)
    config.has_east_asian = true
    return box
  elseif kind == "stack" and get("top") and get("bottom") then
    local top, bottom = clamp(size("top", 0.5), 0.35, 0.8), clamp(size("bottom", 0.5), 0.35, 0.8)
    local offset = (tonumber(get("top-offset")) or 0) + (tonumber(get("bottom-offset")) or 0)
    local gap = clamp(2 * offset / base - (top + bottom) / 2, 0, 0.25)
    local function row(key, ratio)
      local node = label(key, ratio)
      node.attributes.style = node.attributes.style .. string.format(";line-height:%.4f", 1 + gap / ratio)
      return node
    end
    local box = span("docx-eq-stack", {row("top", top), row("bottom", bottom)})
    config.has_east_asian = true
    return box
  end
  diagnostics.emit({code="DOCX_EQ_UNSUPPORTED", property="EQ", action="plain-text",
    message="Unsupported, nested or out-of-bounds EQ without a cached result."})
  return span("docx-eq-fallback", {pandoc.Str("[未识别的 EQ 域]")})
end


-- Ruby is a child of the outer source run. Keep one rt for the whole
-- reading (e.g. a two-character word) even if Word split its spelling.
function M.ruby(run, font, hint)
  local slot
  for _, el in ipairs(run.content) do
    if el.t == "Span" and el.classes:includes("docx-ruby") then
      local attrs, rt = el.attributes, el.content[#el.content]
      -- A ruby span is not plain text. Choose the font of its base instead
      -- of falling back to the default ASCII slot for a non-plain run.
      local first = el.content[1]
      if #run.content == 1 and first and first.t == "Str" then
        local cluster = font.grapheme_clusters(first.text)[1]
        if cluster then slot = font.slot_for_cluster(cluster, hint, false) end
      end
      local hp = tonumber(attrs["data-docx-ruby-hps"])
      local base = tonumber(attrs["data-docx-ruby-hpsBaseText"])
      if rt and rt.t == "Span" and rt.classes:includes("docx-rt")
          and hp and base and hp > 0 and base >= hp and base <= 3276 then
        rt.attributes.style = string.format("font-size:%.4fem", hp / base)
      end
      if attrs["data-docx-ruby-rubyAlign"] == "center" then
        attrs.style = "ruby-align:center"
      end
      local lang = attrs["data-docx-ruby-lid"]
      if lang and lang:match("^%a%a%a?%-%a%a$") then attrs.lang = lang end
    end
  end
  return slot
end

local function layout(el, schema)
  if el and el.t == "Span" and el.classes:includes("docx-normalized-run") then
    local a = el.attributes
    if schema.truthy(a[prefix .. "combine"]) then return "combine", a end
    if schema.truthy(a[prefix .. "vert"]) then return "vert", a end
  end
end

function M.apply(inlines, config, font, schema, diagnostics)
  local i = 1
  while i <= #inlines and not layout(inlines[i], schema) do i = i + 1 end
  if i > #inlines then return inlines end
  local out = pandoc.List()
  for k = 1, i - 1 do out:insert(inlines[k]) end
  while i <= #inlines do
    local mode, attrs = layout(inlines[i], schema)
    if not mode then
      out:insert(inlines[i])
      i = i + 1
    else
      local id = attrs[prefix .. "id"]
      local group = pandoc.List()
      repeat
        group:insert(inlines[i])
        i = i + 1
        local next_mode, other = layout(inlines[i], schema)
      until not id or id == "" or next_mode ~= mode or other[prefix .. "id"] ~= id
        or (mode == "combine" and (attrs[prefix .. "combineBrackets"] or "none")
            ~= (other[prefix .. "combineBrackets"] or "none"))
      local result
      local kind = attrs[prefix .. "combineBrackets"]
      local compress = schema.truthy(attrs[prefix .. "vertCompress"])
      -- Consume these flags once. On a second filter pass the nested runs
      -- must not acquire a second rotation or another pair of brackets.
      for _, run in ipairs(group) do
        run.attributes[prefix .. "combine"] = nil
        run.attributes[prefix .. "vert"] = nil
      end
      if mode == "combine" then
        result = combine(group, kind, font, config, diagnostics)
      else
        result = span("docx-ea-vert", group)
        if compress then result.classes:insert("docx-ea-fit") end
      end
      if result then
        out:insert(result)
        config.has_east_asian = true
      else
        out:extend(group)
      end
    end
  end
  return out
end

return M
