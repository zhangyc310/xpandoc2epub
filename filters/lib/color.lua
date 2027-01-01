-- pandoc-plus · filters/lib/color.lua
-- Foreground / highlight / solid shading policy. No invert/filter. No auto→black.

local M = {}

M.HIGHLIGHT_RGB = {
  black = "000000",
  blue = "0000FF",
  cyan = "00FFFF",
  green = "00FF00",
  magenta = "FF00FF",
  red = "FF0000",
  yellow = "FFFF00",
  white = "FFFFFF",
  darkblue = "000080",
  darkcyan = "008080",
  darkgreen = "008000",
  darkmagenta = "800080",
  darkred = "800000",
  darkyellow = "808000",
  darkgray = "808080",
  darkgrey = "808080",
  lightgray = "C0C0C0",
  lightgrey = "C0C0C0",
}

local SOLID_SHD = {
  clear = true,
  solid = true,
  nilval = true,
}

function M.highlight_rgb(name)
  if name == nil then
    return nil
  end
  local s = tostring(name):gsub("%s+", "")
  if s == "" then
    return nil
  end
  local lower = s:lower()
  if lower == "none" then
    return "none"
  end
  return M.HIGHLIGHT_RGB[lower]
end

function M.is_solid_shd(val)
  if val == nil or val == "" then
    return true
  end
  local s = tostring(val):lower()
  return SOLID_SHD[s] == true or s == "nil"
end

function M.parse_pct_shd(val)
  if type(val) ~= "string" then
    return nil
  end
  local n = val:lower():match("^pct(%d+)$")
  if not n then
    return nil
  end
  local pct = tonumber(n)
  if pct and pct >= 1 and pct <= 99 then
    return pct / 100
  end
  return nil
end

function M.blend_pct_rgb(fill_hex, fg_hex, p)
  local bg = (type(fill_hex) == "string" and fill_hex:match("^%x%x%x%x%x%x$")) and fill_hex:upper() or "FFFFFF"
  local fg = (type(fg_hex) == "string" and fg_hex:match("^%x%x%x%x%x%x$")) and fg_hex:upper() or "000000"
  local br, bgc, bb = tonumber(bg:sub(1, 2), 16), tonumber(bg:sub(3, 4), 16), tonumber(bg:sub(5, 6), 16)
  local fr, fgc, fb = tonumber(fg:sub(1, 2), 16), tonumber(fg:sub(3, 4), 16), tonumber(fg:sub(5, 6), 16)
  local r = math.floor(br * (1 - p) + fr * p + 0.5)
  local g = math.floor(bgc * (1 - p) + fgc * p + 0.5)
  local b = math.floor(bb * (1 - p) + fb * p + 0.5)
  return string.format("%02X%02X%02X", math.max(0, math.min(255, r)), math.max(0, math.min(255, g)), math.max(0, math.min(255, b)))
end

local function css_hex(rgb)
  if type(rgb) ~= "string" or not rgb:match("^%x%x%x%x%x%x$") then
    return nil
  end
  return "#" .. rgb:upper()
end

function M.policy_css(source, mode)
  source = source or {}
  mode = mode or "source"
  local decls = {}
  local warnings = {}

  local color = source.color
  local emit_color = false
  if type(color) == "table" then
    if color.kind == "rgb" and color.rgb then
      if mode == "reader" then
        -- Explicit non-auto RGB still applied when preserve-color.
        emit_color = true
      else
        emit_color = true
      end
      if emit_color then
        local hx = css_hex(color.rgb)
        if hx then
          decls[#decls + 1] = { property = "color", value = hx }
        end
      end
    elseif color.kind == "auto" then
      -- Explicit auto: do not force black; omit color CSS (reader theme / inherit).
    elseif color.kind == "unresolved" then
      warnings[#warnings + 1] = {
        code = "COLOR_UNRESOLVED",
        severity = "warning",
        stage = "policy",
        property = "color",
        action = "left-unresolved",
        message = "foreground color unresolved; not substituting black",
      }
    end
  end

  -- Highlight wins over run shading for background.
  local bg
  local hl = source.highlight
  if type(hl) == "table" then
    if hl.kind == "none" then
      bg = "none"
    elseif hl.kind == "named" and hl.rgb then
      bg = css_hex(hl.rgb)
    end
  end
  if bg == nil then
    local shd = source.shd
    if type(shd) == "table" then
      if shd.kind == "unsupported" then
        warnings[#warnings + 1] = {
          code = "SHADING_UNSUPPORTED",
          severity = "warning",
          stage = "policy",
          property = "shd",
          action = "left-unresolved",
          message = "patterned run shading is unsupported in P0; source kept",
        }
      elseif shd.kind == "solid" and shd.rgb then
        bg = css_hex(shd.rgb)
      elseif shd.kind == "clear" or shd.kind == "none" then
        bg = "none"
      end
    end
  end
  if bg and bg ~= "none" then
    decls[#decls + 1] = { property = "background-color", value = bg }
  end

  return {
    css = decls,
    unresolved = false,
    warnings = warnings,
  }
end

return M
