-- pandoc-plus · filters/lib/size.lua
-- Half-points → pt; relative rem/em; auto body base; never NaN/Infinity.

local M = {}

M.BASE_SIZE_FALLBACK_PT = 12
M.HEADER_PARENT_RATIO = 1.5
M.BODY_PARENT_RATIO = 1

local function round4(x)
  return math.floor(x * 10000 + 0.5) / 10000
end

function M.is_finite(x)
  return type(x) == "number" and x == x and x ~= math.huge and x ~= -math.huge
end

function M.format_css_number(x)
  if not M.is_finite(x) then
    return nil
  end
  local r = round4(x)
  if r == math.floor(r) then
    return string.format("%.0f", r)
  end
  local s = string.format("%.4f", r)
  s = s:gsub("0+$", ""):gsub("%.$", "")
  return s
end

function M.half_points_to_pt(raw)
  if raw == nil then
    return nil, "missing"
  end
  if type(raw) == "number" then
    if not M.is_finite(raw) then
      return nil, "illegal"
    end
    if raw <= 0 then
      return nil, "illegal"
    end
    return raw / 2, nil
  end
  if type(raw) == "table" and raw.val ~= nil then
    return M.half_points_to_pt(raw.val)
  end
  if type(raw) ~= "string" then
    return nil, "illegal"
  end
  local s = raw:match("^%s*(.-)%s*$")
  if s == "" then
    return nil, "missing"
  end
  local pt = s:match("^([%+%-]?%d+%.?%d*)%s*[pP][tT]$")
  if pt then
    local n = tonumber(pt)
    if not n or not M.is_finite(n) or n <= 0 then
      return nil, "illegal"
    end
    return n, nil
  end
  local hp = s:match("^([%+%-]?%d+%.?%d*)$")
  if not hp then
    return nil, "illegal"
  end
  local n = tonumber(hp)
  if not n or not M.is_finite(n) or n <= 0 then
    return nil, "illegal"
  end
  return n / 2, nil
end

function M.parse_base_size(raw)
  if raw == nil or raw == "" then
    return { mode = "auto" }
  end
  if type(raw) == "number" then
    if M.is_finite(raw) and raw > 0 then
      return { mode = "explicit", pt = raw }
    end
    return { mode = "auto", illegal = true }
  end
  local s = tostring(raw):match("^%s*(.-)%s*$"):lower()
  if s == "auto" then
    return { mode = "auto" }
  end
  local pt = s:match("^([%+%-]?%d+%.?%d*)%s*pt$")
  if pt then
    local n = tonumber(pt)
    if n and M.is_finite(n) and n > 0 then
      return { mode = "explicit", pt = n }
    end
    return { mode = "auto", illegal = true }
  end
  local n = tonumber(s)
  if n and M.is_finite(n) and n > 0 then
    return { mode = "explicit", pt = n }
  end
  return { mode = "auto", illegal = true }
end

function M.parent_ratio(ctx)
  if type(ctx) == "table" and ctx.in_header then
    return M.HEADER_PARENT_RATIO
  end
  return M.BODY_PARENT_RATIO
end

function M.relative_css(effective_pt, base_pt, profile, ctx)
  if not M.is_finite(effective_pt) or not M.is_finite(base_pt) then
    return nil, "non-finite"
  end
  if effective_pt <= 0 or base_pt <= 0 then
    return nil, "illegal"
  end
  profile = profile or "root-rem"
  if profile == "container-em" then
    local parent = type(ctx) == "table" and tonumber(ctx.parent_pt) or nil
    if not (parent and M.is_finite(parent) and parent > 0) then
      parent = base_pt * M.parent_ratio(ctx)
    end
    if not M.is_finite(parent) or parent <= 0 then
      return nil, "illegal"
    end
    local em = effective_pt / parent
    local n = M.format_css_number(em)
    if not n then
      return nil, "illegal"
    end
    return n .. "em", em
  end
  local rem = effective_pt / base_pt
  local n = M.format_css_number(rem)
  if not n then
    return nil, "illegal"
  end
  return n .. "rem", rem
end

function M.plan(source, profile)
  profile = profile or {}
  local raw = source
  local hp_raw
  if type(source) == "table" then
    hp_raw = source.sz_hp or source.sz or source.hp
  else
    hp_raw = source
  end
  local pt, err = M.half_points_to_pt(hp_raw)
  if not pt then
    return {
      source = raw,
      effectivePt = nil,
      ratio = nil,
      cssFontSize = nil,
      unresolved = true,
      warning = err == "illegal" and {
        code = "SIZE_ILLEGAL",
        severity = "warning",
        stage = "policy",
        property = "size",
        action = "left-unresolved",
        message = "illegal font size (0/negative/non-numeric); no NaN/Infinity CSS",
      } or nil,
    }
  end
  local mode = profile.size_mode or "relative"
  if mode == "off" then
    return {
      source = raw,
      effectivePt = pt,
      ratio = nil,
      cssFontSize = nil,
      unresolved = false,
    }
  end
  if profile.in_script then
    return {
      source = raw,
      effectivePt = pt,
      ratio = nil,
      cssFontSize = nil,
      skipBecauseScript = true,
      unresolved = false,
    }
  end
  local base = profile.base_pt or M.BASE_SIZE_FALLBACK_PT
  if not M.is_finite(base) or base <= 0 then
    base = M.BASE_SIZE_FALLBACK_PT
  end
  local css, ratio
  if mode == "absolute" then
    local n = M.format_css_number(pt)
    if not n then
      return {
        source = raw,
        effectivePt = pt,
        unresolved = true,
        warning = {
          code = "SIZE_ILLEGAL",
          severity = "warning",
          stage = "policy",
          property = "size",
          action = "left-unresolved",
          message = "non-finite pt; refusing font-size CSS",
        },
      }
    end
    css = n .. "pt"
    ratio = pt / base
  else
    css, ratio = M.relative_css(pt, base, profile.scale_profile, profile)
    if not css then
      return {
        source = raw,
        effectivePt = pt,
        unresolved = true,
        warning = {
          code = "SIZE_ILLEGAL",
          severity = "warning",
          stage = "policy",
          property = "size",
          action = "left-unresolved",
          message = "could not form relative font-size; no NaN/Infinity CSS",
        },
      }
    end
  end
  return {
    source = raw,
    effectivePt = pt,
    ratio = ratio,
    cssFontSize = css,
    unresolved = false,
  }
end

function M.pick_majority(counts)
  local best_key, best_n, best_pt
  for key, n in pairs(counts) do
    local pt = tonumber(key)
    if pt and n and (not best_n or n > best_n or (n == best_n and pt < best_pt)) then
      best_key, best_n, best_pt = key, n, pt
    end
  end
  return best_pt, best_n
end

return M
