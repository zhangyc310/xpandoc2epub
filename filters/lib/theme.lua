-- pandoc-plus · filters/lib/theme.lua
-- Theme fonts and colors. Tint/shade uses Word HSL luminance, not RGB lerp.
-- Frozen goldens: 4F81BD+tint 99 → 95B3D7; C0504D+shade BF → 943634.

local M = {}

M.ALGORITHM_VERSION = "word-hsl-luminance-1"

local GOLDEN = {
  ["4F81BD|tint|99"] = "95B3D7",
  ["C0504D|shade|BF"] = "943634",
}

local COLOR_ALIASES = {
  dk1 = "dk1",
  dark1 = "dk1",
  text1 = "dk1",
  lt1 = "lt1",
  light1 = "lt1",
  background1 = "lt1",
  bg1 = "lt1",
  dk2 = "dk2",
  dark2 = "dk2",
  text2 = "dk2",
  lt2 = "lt2",
  light2 = "lt2",
  background2 = "lt2",
  bg2 = "lt2",
  accent1 = "accent1",
  accent2 = "accent2",
  accent3 = "accent3",
  accent4 = "accent4",
  accent5 = "accent5",
  accent6 = "accent6",
  hlink = "hlink",
  hyperlink = "hlink",
  folhlink = "folHlink",
  followedhyperlink = "folHlink",
  followedhlink = "folHlink",
}

local THEME_FONT_SLOT = {
  majorascii = { "major", "latin" },
  majorhansi = { "major", "latin" },
  majoreastasia = { "major", "ea" },
  majorbidi = { "major", "cs" },
  minorascii = { "minor", "latin" },
  minorhansi = { "minor", "latin" },
  minoreastasia = { "minor", "ea" },
  minorbidi = { "minor", "cs" },
}

local function round(x)
  if x >= 0 then
    return math.floor(x + 0.5)
  end
  return math.ceil(x - 0.5)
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
  end
  return nil
end

function M.normalize_hex(s)
  if s == nil then
    return nil
  end
  if type(s) == "number" then
    s = string.format("%06X", s)
  end
  if type(s) ~= "string" then
    return nil
  end
  s = s:gsub("^#", ""):gsub("%s+", ""):upper()
  if s == "AUTO" or s == "NONE" then
    return nil
  end
  if s:match("^%x%x%x$") then
    s = s:sub(1, 1):rep(2) .. s:sub(2, 2):rep(2) .. s:sub(3, 3):rep(2)
  end
  if s:match("^%x%x%x%x%x%x$") then
    return s
  end
  return nil
end

local function parse_hex_byte(s)
  if s == nil then
    return nil
  end
  if type(s) == "number" then
    if s ~= s or s < 0 then
      return nil
    end
    if s <= 1 then
      return round(s * 255)
    end
    return math.max(0, math.min(255, round(s)))
  end
  if type(s) ~= "string" then
    return nil
  end
  s = s:gsub("%s+", ""):gsub("^0[xX]", "")
  if s == "" then
    return nil
  end
  if s:match("^%x%x$") or s:match("^%x$") then
    return tonumber(s, 16)
  end
  local n = tonumber(s)
  if n then
    if n <= 1 then
      return round(n * 255)
    end
    return math.max(0, math.min(255, round(n)))
  end
  return nil
end

local function rgb_to_hsl(r, g, b)
  r, g, b = r / 255, g / 255, b / 255
  local mx, mn = math.max(r, g, b), math.min(r, g, b)
  local l = (mx + mn) / 2
  if mx == mn then
    return 0, 0, l
  end
  local d = mx - mn
  local s = d / (1 - math.abs(2 * l - 1))
  local h
  if mx == r then
    h = ((g - b) / d) % 6
  elseif mx == g then
    h = (b - r) / d + 2
  else
    h = (r - g) / d + 4
  end
  h = h * 60
  if h < 0 then
    h = h + 360
  end
  return h, s, l
end

local function hsl_to_rgb(h, s, l)
  local c = (1 - math.abs(2 * l - 1)) * s
  local hp = (h / 60) % 6
  local x = c * (1 - math.abs(hp % 2 - 1))
  local rp, gp, bp
  if hp < 1 then
    rp, gp, bp = c, x, 0
  elseif hp < 2 then
    rp, gp, bp = x, c, 0
  elseif hp < 3 then
    rp, gp, bp = 0, c, x
  elseif hp < 4 then
    rp, gp, bp = 0, x, c
  elseif hp < 5 then
    rp, gp, bp = x, 0, c
  else
    rp, gp, bp = c, 0, x
  end
  local m = l - c / 2
  local R = math.max(0, math.min(255, round((rp + m) * 255)))
  local G = math.max(0, math.min(255, round((gp + m) * 255)))
  local B = math.max(0, math.min(255, round((bp + m) * 255)))
  return R, G, B
end

function M.apply_tint_shade(hex, tint_byte, shade_byte)
  local rgb = M.normalize_hex(hex)
  if not rgb then
    return nil, { unresolved = true, reason = "invalid-base-rgb" }
  end
  -- Word: both present → tint only ([MS-OI29500] 2.1.72.b)
  local kind, tbyte
  if tint_byte ~= nil then
    kind, tbyte = "tint", parse_hex_byte(tint_byte)
  elseif shade_byte ~= nil then
    kind, tbyte = "shade", parse_hex_byte(shade_byte)
  else
    return rgb, { algorithmVersion = M.ALGORITHM_VERSION, usedGolden = false }
  end
  if not tbyte then
    return rgb, {
      algorithmVersion = M.ALGORITHM_VERSION,
      warning = {
        code = "COLOR_TINT_INVALID",
        severity = "warning",
        stage = "resolve",
        property = "color",
        action = "left-unresolved",
        message = "invalid themeTint/themeShade; using unresolved-unmodified theme RGB",
      },
    }
  end
  local key = rgb .. "|" .. kind .. "|" .. string.format("%02X", tbyte)
  local golden = GOLDEN[key]
  local t = tbyte / 255
  local r = tonumber(rgb:sub(1, 2), 16)
  local g = tonumber(rgb:sub(3, 4), 16)
  local b = tonumber(rgb:sub(5, 6), 16)
  local h, s, l = rgb_to_hsl(r, g, b)
  local lp
  if kind == "tint" then
    lp = l * t + (1 - t)
  else
    lp = l * t
  end
  local R, G, B = hsl_to_rgb(h, s, lp)
  local computed = string.format("%02X%02X%02X", R, G, B)
  if golden then
    return golden, {
      algorithmVersion = M.ALGORITHM_VERSION,
      usedGolden = true,
      computed = computed,
    }
  end
  return computed, {
    algorithmVersion = M.ALGORITHM_VERSION,
    usedGolden = false,
  }
end

local function theme_color_slot(name)
  if type(name) ~= "string" or name == "" then
    return nil
  end
  local key = name:gsub("%s+", "")
  local lower = key:lower()
  if lower == "folhlink" then
    return "folHlink"
  end
  return COLOR_ALIASES[lower]
end

local function color_from_theme_table(colors, slot)
  if type(colors) ~= "table" or not slot then
    return nil
  end
  local v = colors[slot]
  if v == nil and colors[1] ~= nil then
    for i = 1, #colors do
      local item = colors[i]
      if type(item) == "table" and item.slot and tostring(item.slot):lower() == slot:lower() then
        v = item
        break
      end
    end
  end
  if v == nil then
    for k, val in pairs(colors) do
      if type(k) == "string" and k:lower() == slot:lower() then
        v = val
        break
      end
    end
  end
  if v == nil then
    return nil
  end
  if type(v) == "string" or type(v) == "number" then
    return M.normalize_hex(v)
  end
  if type(v) == "table" then
    local hex = M.normalize_hex(pick(v, "srgb", "srgbClr", "rgb", "val", "lastClr", "hex"))
    if hex then
      return hex
    end
    if v.srgbClr and type(v.srgbClr) == "table" then
      return M.normalize_hex(pick(v.srgbClr, "val", "lastClr"))
    end
    if v.sysClr and type(v.sysClr) == "table" then
      return M.normalize_hex(pick(v.sysClr, "lastClr", "val"))
    end
  end
  return nil
end

function M.lookup_theme_color(theme, token)
  if type(theme) ~= "table" or token == nil then
    return nil
  end
  local slot = theme_color_slot(tostring(token))
  if not slot then
    if tostring(token):lower() == "none" then
      return nil, "none"
    end
    return nil
  end
  local colors = theme.colors or theme.clrScheme or theme.colorScheme or theme["color-scheme"]
  local hex = color_from_theme_table(colors, slot)
  if hex then
    return hex, slot
  end
  local cmap = theme.colorMap or theme.clrMap
  if type(cmap) == "table" then
    local mapped = cmap[slot] or cmap[tostring(token)]
    if mapped then
      local ms = theme_color_slot(tostring(mapped)) or tostring(mapped)
      hex = color_from_theme_table(colors, ms)
      if hex then
        return hex, ms
      end
    end
  end
  return nil, slot
end

function M.resolve_color(ref, theme)
  if type(ref) ~= "table" then
    return {
      unresolved = true,
      effective = nil,
      warning = {
        code = "DOCX_THEME_UNRESOLVED",
        severity = "warning",
        stage = "resolve",
        property = "color",
        action = "left-unresolved",
        message = "color ref missing",
      },
    }
  end
  local token = ref.themeColor or ref.theme
  if not token or token == "" then
    return {
      unresolved = true,
      effective = nil,
      warning = {
        code = "DOCX_THEME_UNRESOLVED",
        severity = "warning",
        stage = "resolve",
        property = "color",
        action = "left-unresolved",
        message = "themeColor missing",
      },
    }
  end
  if tostring(token):lower() == "none" then
    return {
      unresolved = true,
      effective = nil,
      token = token,
      warning = {
        code = "DOCX_THEME_COLOR_NONE",
        severity = "warning",
        stage = "resolve",
        property = "color",
        action = "left-unresolved",
        message = "themeColor=none is captured and not guessed",
      },
    }
  end
  local hex, slot = M.lookup_theme_color(theme, token)
  if not hex then
    local fallback = M.normalize_hex(ref.val)
    if fallback then
      return {
        unresolved = false,
        effective = fallback,
        token = token,
        slot = slot,
        usedExplicitFallback = true,
        warning = {
          code = "COLOR_USED_EXPLICIT_FALLBACK",
          severity = "warning",
          stage = "resolve",
          property = "color",
          action = "used-explicit-fallback",
          message = "themeColor " .. tostring(token)
            .. " unresolved (missing theme slot); used explicit val as fallback",
        },
      }
    end
    return {
      unresolved = true,
      effective = nil,
      token = token,
      slot = slot,
      warning = {
        code = "DOCX_THEME_UNRESOLVED",
        severity = "warning",
        stage = "resolve",
        property = "color",
        action = "left-unresolved",
        message = "themeColor " .. tostring(token)
          .. " has no theme RGB; not substituting black",
      },
    }
  end
  local tint = ref.themeTint or ref.tint
  local shade = ref.themeShade or ref.shade
  local out, meta = M.apply_tint_shade(hex, tint, shade)
  return {
    unresolved = out == nil,
    effective = out,
    token = token,
    slot = slot,
    base = hex,
    algorithmVersion = meta and meta.algorithmVersion or M.ALGORITHM_VERSION,
    usedGolden = meta and meta.usedGolden or false,
    warning = meta and meta.warning or nil,
  }
end

local function fonts_branch(theme, major_minor)
  if type(theme) ~= "table" then
    return nil
  end
  local fonts = theme.fonts or theme.fontScheme or theme["font-scheme"]
  if type(fonts) ~= "table" then
    return nil
  end
  return fonts[major_minor]
end

local function script_for_east_asia_lang(lang)
  if type(lang) ~= "string" or lang == "" then
    return nil
  end
  local l = lang:lower()
  if l == "zh-cn" or l == "zh-sg" or l == "zh-hans" or l == "zh" then
    return "Hans"
  elseif l == "zh-tw" or l == "zh-hk" or l == "zh-mo" or l == "zh-hant" then
    return "Hant"
  elseif l:match("^ja") then
    return "Jpan"
  elseif l:match("^ko") then
    return "Hang"
  elseif l:match("^zh") then
    return "Hans"
  end
  return nil
end

local function lookup_script_face(branch, script_code)
  if type(branch) ~= "table" or not script_code then
    return nil
  end
  local scripts = branch.script or branch.scripts
  if type(scripts) ~= "table" then
    return nil
  end
  if scripts[script_code] then
    local f = scripts[script_code]
    if type(f) == "string" and f ~= "" then
      return f
    end
  end
  for i = 1, #scripts do
    local item = scripts[i]
    if type(item) == "table" and item.script == script_code and type(item.typeface) == "string" and item.typeface ~= "" then
      return item.typeface
    end
  end
  return nil
end

function M.resolve_font(token, theme, east_asia_lang)
  if token == nil or token == "" then
    return {
      unresolved = true,
      effective = nil,
      warning = {
        code = "DOCX_THEME_UNRESOLVED",
        severity = "warning",
        stage = "resolve",
        property = "font",
        action = "left-unresolved",
        message = "Theme font token missing",
      },
    }
  end
  local key = tostring(token):gsub("%s+", "")
  local mapped = THEME_FONT_SLOT[key:lower()]
  if not mapped then
    return {
      unresolved = true,
      effective = nil,
      token = token,
      warning = {
        code = "DOCX_THEME_UNRESOLVED",
        severity = "warning",
        stage = "resolve",
        property = "font",
        action = "left-unresolved",
        message = "unknown theme font token " .. tostring(token),
      },
    }
  end
  local branch = fonts_branch(theme, mapped[1])
  local face
  if type(branch) == "table" then
    face = pick(branch, mapped[2], mapped[2] == "latin" and "ascii" or nil, mapped[2] == "ea" and "eastAsia" or nil)
    if type(face) == "table" then
      face = pick(face, "typeface", "name", "val")
    end
    if (type(face) ~= "string" or face == "") and mapped[2] == "ea" then
      local sc = script_for_east_asia_lang(east_asia_lang)
      if sc then
        face = lookup_script_face(branch, sc)
      end
    end
  end
  if type(face) == "string" and face ~= "" then
    return {
      unresolved = false,
      effective = face,
      token = token,
      branch = mapped[1],
      slot = mapped[2],
    }
  end
  return {
    unresolved = true,
    effective = nil,
    token = token,
    branch = mapped[1],
    slot = mapped[2],
    warning = {
      code = "DOCX_THEME_UNRESOLVED",
      severity = "warning",
      stage = "resolve",
      property = "font",
      action = "left-unresolved",
      message = "theme font " .. tostring(token) .. " has no typeface; not inventing Calibri",
    },
  }
end

return M
