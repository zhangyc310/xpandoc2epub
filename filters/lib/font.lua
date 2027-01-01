-- pandoc-plus · filters/lib/font.lua
-- Four rFonts slots, script split without breaking graphemes / emoji ZWJ.
-- Never @font-face or url(). Escape quotes, backslash, semicolon.

local M = {}

local function cp_list(s)
  local cps = {}
  if type(s) ~= "string" or s == "" then
    return cps
  end
  for _, cp in utf8.codes(s) do
    cps[#cps + 1] = cp
  end
  return cps
end

local function is_combining(cp)
  return (cp >= 0x0300 and cp <= 0x036F)
    or (cp >= 0x1AB0 and cp <= 0x1AFF)
    or (cp >= 0x1DC0 and cp <= 0x1DFF)
    or (cp >= 0x20D0 and cp <= 0x20FF)
    or (cp >= 0xFE20 and cp <= 0xFE2F)
    or (cp >= 0x0483 and cp <= 0x0489)
    or (cp >= 0x07EB and cp <= 0x07F3)
    or (cp >= 0x135D and cp <= 0x135F)
    or (cp >= 0x1A7F and cp <= 0x1A7F)
    or (cp >= 0xA66F and cp <= 0xA672)
    or cp == 0x3099 or cp == 0x309A or cp == 0xFF9E or cp == 0xFF9F
end

local function is_vs(cp)
  return (cp >= 0xFE00 and cp <= 0xFE0F)
    or (cp >= 0xE0100 and cp <= 0xE01EF)
end

local function is_zwj(cp)
  return cp == 0x200D
end

local function is_zwnj(cp)
  return cp == 0x200C
end

local function is_ri(cp)
  return cp >= 0x1F1E6 and cp <= 0x1F1FF
end

local function is_skin(cp)
  return cp >= 0x1F3FB and cp <= 0x1F3FF
end

local function is_hangul_jamo(cp)
  return (cp >= 0x1100 and cp <= 0x11FF)
    or (cp >= 0xA960 and cp <= 0xA97F)
    or (cp >= 0xD7B0 and cp <= 0xD7FF)
end

local function is_grapheme_extend(cp)
  return is_combining(cp) or is_vs(cp) or is_zwj(cp) or is_zwnj(cp) or is_skin(cp)
    or cp == 0x20E3 -- combining enclosing keycap
    or is_hangul_jamo(cp)
end

function M.grapheme_clusters(s)
  local cps = cp_list(s)
  local n = #cps
  local clusters = {}
  local i = 1
  while i <= n do
    local start = i
    local cp = cps[i]
    i = i + 1
    if cp == 0x0D and i <= n and cps[i] == 0x0A then
      i = i + 1
    elseif is_ri(cp) and i <= n and is_ri(cps[i]) then
      i = i + 1
    end
    while i <= n do
      local nxt = cps[i]
      if is_zwj(cps[i - 1]) then
        i = i + 1
      elseif is_grapheme_extend(nxt) then
        i = i + 1
      else
        break
      end
    end
    local chars = {}
    for j = start, i - 1 do
      chars[#chars + 1] = utf8.char(cps[j])
    end
    local slice = {}
    for j = start, i - 1 do
      slice[#slice + 1] = cps[j]
    end
    clusters[#clusters + 1] = {
      text = table.concat(chars),
      first = cps[start],
      cps = slice,
    }
  end
  return clusters
end

local function is_ascii(cp)
  return cp <= 0x7F
end

local function is_cjk(cp)
  return (cp >= 0x2E80 and cp <= 0x2EFF)
    or (cp >= 0x2F00 and cp <= 0x2FDF)
    or (cp >= 0x2FF0 and cp <= 0x2FFF)
    or (cp >= 0x3000 and cp <= 0x303F)
    or (cp >= 0x3040 and cp <= 0x30FF)
    or (cp >= 0x3100 and cp <= 0x312F)
    or (cp >= 0x3130 and cp <= 0x318F)
    or (cp >= 0x31C0 and cp <= 0x31EF)
    or (cp >= 0x31F0 and cp <= 0x31FF)
    or (cp >= 0x3200 and cp <= 0x32FF)
    or (cp >= 0x3300 and cp <= 0x33FF)
    or (cp >= 0x3400 and cp <= 0x4DBF)
    or (cp >= 0x4E00 and cp <= 0x9FFF)
    or (cp >= 0xA960 and cp <= 0xA97F)
    or (cp >= 0xAC00 and cp <= 0xD7AF)
    or (cp >= 0xD7B0 and cp <= 0xD7FF)
    or (cp >= 0xF900 and cp <= 0xFAFF)
    or (cp >= 0xFE10 and cp <= 0xFE1F)
    or (cp >= 0xFE30 and cp <= 0xFE4F)
    or (cp >= 0xFF00 and cp <= 0xFFEF)
    or (cp >= 0x1AFF0 and cp <= 0x1AFFF)
    or (cp >= 0x1B000 and cp <= 0x1B16F)
    or (cp >= 0x1F200 and cp <= 0x1F2FF)
    or (cp >= 0x20000 and cp <= 0x2A6DF)
    or (cp >= 0x2A700 and cp <= 0x2B73F)
    or (cp >= 0x2B740 and cp <= 0x2B81F)
    or (cp >= 0x2B820 and cp <= 0x2CEAF)
    or (cp >= 0x2CEB0 and cp <= 0x2EBEF)
    or (cp >= 0x2EBF0 and cp <= 0x2EE5D) -- CJK Unified Ideographs Extension I
    or (cp >= 0x2F800 and cp <= 0x2FA1F)
    or (cp >= 0x30000 and cp <= 0x323AF)
    or (cp >= 0x1100 and cp <= 0x11FF)
end

local function is_complex(cp)
  return (cp >= 0x0590 and cp <= 0x08FF)
    or (cp >= 0x0900 and cp <= 0x0DFF)
    or (cp >= 0x0E00 and cp <= 0x0EFF)
    or (cp >= 0x0F00 and cp <= 0x0FFF)
    or (cp >= 0x1000 and cp <= 0x109F)
    or (cp >= 0x1780 and cp <= 0x17FF)
    or (cp >= 0x18B0 and cp <= 0x18FF)
    or (cp >= 0x1980 and cp <= 0x19DF)
    or (cp >= 0x1A00 and cp <= 0x1A9F)
    or (cp >= 0xA980 and cp <= 0xA9DF)
    or (cp >= 0xAA00 and cp <= 0xAA5F)
    or (cp >= 0xABC0 and cp <= 0xABFF)
    or (cp >= 0xFB1D and cp <= 0xFB4F)
    or (cp >= 0xFB50 and cp <= 0xFDFF)
    or (cp >= 0xFE70 and cp <= 0xFEFF)
    or (cp >= 0x10800 and cp <= 0x10FFF)
    or (cp >= 0x1E800 and cp <= 0x1E8DF)
end

function M.slot_for_codepoint(cp, hint, cs_or_rtl)
  if cs_or_rtl and is_complex(cp) then
    return "cs"
  end
  if is_complex(cp) then
    return "cs"
  end
  if is_cjk(cp) then
    return "eastAsia"
  end
  if is_ascii(cp) then
    return "ascii"
  end
  if hint == "eastAsia" and cp >= 0x80 and cp <= 0xFF then
    return "eastAsia"
  end
  if hint == "cs" then
    return "cs"
  end
  return "hAnsi"
end

function M.slot_for_cluster(cluster, hint, cs_or_rtl)
  local cp = cluster.first
  if cluster.cps then
    for i = 1, #cluster.cps do
      local c = cluster.cps[i]
      if not is_grapheme_extend(c) and c ~= 0x0D and c ~= 0x0A then
        cp = c
        break
      end
    end
  end
  return M.slot_for_codepoint(cp, hint, cs_or_rtl)
end

local seen_unverified = {}

function M.reset()
  seen_unverified = {}
end

-- Name-only CSS: we never load or embed a font file, and do not claim rendering.
function M.unverified_file_warning(face)
  if type(face) ~= "string" or face == "" then
    return nil
  end
  if seen_unverified[face] then
    return nil
  end
  seen_unverified[face] = true
  return {
    code = "FONT_FILE_UNVERIFIED",
    severity = "warning",
    stage = "policy",
    property = "font",
    action = "name-only",
    message = "font family emitted by name only; file not provided and rendering not verified",
  }
end

function M.css_escape_name(name)
  if type(name) ~= "string" then
    return nil
  end
  local s = name:gsub("[\r\n\0]", " ")
  s = s:gsub("\\", "\\\\")
  s = s:gsub("\"", "\\\"")
  s = s:gsub(";", "\\;")
  s = s:gsub("{", "\\{")
  s = s:gsub("}", "\\}")
  return "\"" .. s .. "\""
end

local function face_of(slot_info)
  if type(slot_info) ~= "table" then
    return nil
  end
  if slot_info.unresolved then
    return nil
  end
  if type(slot_info.name) == "string" and slot_info.name ~= "" then
    return slot_info.name
  end
  if type(slot_info.effective) == "string" and slot_info.effective ~= "" then
    return slot_info.effective
  end
  return nil
end

function M.policy_css(slots, mode)
  if mode == "reader" then
    return { css = nil, unresolved = false }
  end
  slots = slots or {}
  local names = {}
  local seen = {}
  local order = { "ascii", "hAnsi", "eastAsia", "cs" }
  for i = 1, #order do
    local key = order[i]
    local face = face_of(slots[key] or slots)
    if not face and key == "ascii" then
      face = face_of(slots)
    end
    if face and not seen[face] then
      local esc = M.css_escape_name(face)
      if esc then
        names[#names + 1] = esc
        seen[face] = true
      end
    end
  end
  if #names == 0 then
    return {
      css = nil,
      unresolved = true,
      warning = {
        code = "FONT_UNRESOLVED",
        severity = "warning",
        stage = "policy",
        property = "font",
        action = "left-unresolved",
        message = "no resolvable font name; not inventing a family",
      },
    }
  end
  return {
    css = { property = "font-family", value = table.concat(names, ", ") },
    unresolved = false,
  }
end

function M.family_for_slot(slots, slot, mode)
  if mode == "reader" then
    return nil
  end
  slots = slots or {}
  local info = slots[slot] or slots.ascii or slots.hAnsi
  local face = face_of(info)
  if not face then
    -- fall back through other slots only as last resort? No: keep slot-specific.
    return nil, {
      code = "FONT_UNRESOLVED",
      severity = "warning",
      stage = "policy",
      property = "font",
      action = "left-unresolved",
      message = "font slot " .. tostring(slot) .. " unresolved",
    }
  end
  local esc = M.css_escape_name(face)
  if not esc then
    return nil
  end
  return esc
end

function M.split_text(s, hint, cs_or_rtl)
  local clusters = M.grapheme_clusters(s)
  local segs = {}
  for i = 1, #clusters do
    local cl = clusters[i]
    local slot = M.slot_for_cluster(cl, hint, cs_or_rtl)
    local last = segs[#segs]
    if last and last.slot == slot then
      last.text = last.text .. cl.text
    else
      segs[#segs + 1] = { slot = slot, text = cl.text }
    end
  end
  return segs
end

return M
