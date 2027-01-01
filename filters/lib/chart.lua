-- pandoc-plus · filters/lib/chart.lua
-- General-purpose OOXML DrawingML Chart (c:chartSpace) to EPUB3 inline SVG renderer.
-- Supports clustered/stacked/100%-stacked bar & column charts, line & area charts
-- (solid/dashed/smooth + markers), dual-axis combo charts, pie & doughnut charts
-- (custom start angle, holeSize, slice styling, data labels), and XY scatter/bubble charts.

local M = {}

local EMU_PER_PT = 12700

local DEFAULT_PALETTE = {
  "4472C4", "ED7D31", "A5A5A5", "FFC000", "5B9BD5", "70AD47",
  "264478", "9E480E", "636363", "997300", "255E91", "43682B",
}

local function fmt(n)
  if n == nil or n ~= n then return "0" end
  local s = string.format("%.3f", n):gsub("0+$", ""):gsub("%.$", "")
  if s == "-0" or s == "" then return "0" end
  return s
end

local function emu_pt(v)
  local n = tonumber(v)
  if not n then return nil end
  return n / EMU_PER_PT
end

local function esc(s)
  return tostring(s or "")
    :gsub("&", "&amp;")
    :gsub("<", "&lt;")
    :gsub(">", "&gt;")
    :gsub('"', "&quot;")
end

local function bool_flag(v, default)
  if v == nil then return default end
  if type(v) == "boolean" then return v end
  local s = tostring(v):lower()
  if s == "1" or s == "true" or s == "on" then return true end
  if s == "0" or s == "false" or s == "off" then return false end
  return default
end

-- Estimate rendered text width in pt for layout & centering
local function est_text_width(s, fs)
  s = tostring(s or "")
  fs = fs or 9
  local w = 0
  local i = 1
  local len = #s
  while i <= len do
    local b = s:byte(i)
    if b < 0x80 then
      -- Narrow punctuation / digits / letters
      if b == 32 or b == 46 or b == 44 or b == 58 then
        w = w + 0.34
      elseif b >= 48 and b <= 57 then
        w = w + 0.56
      else
        w = w + 0.55
      end
      i = i + 1
    elseif b < 0xE0 then
      w = w + 0.65
      i = i + 2
    elseif b < 0xF0 then
      w = w + 1.0
      i = i + 3
    else
      w = w + 1.0
      i = i + 4
    end
  end
  return w * fs
end

local function resolve_dml_color(c, protocol, deps)
  if type(c) ~= "table" then return nil end
  local theme_mod = deps and deps.theme
  local hex = nil
  local kind = c.kind
  if kind == "srgb" or kind == "sys" then
    hex = theme_mod and theme_mod.normalize_hex(c.val) or (type(c.val) == "string" and c.val:upper():gsub("^#", ""))
  elseif kind == "scheme" then
    local th = type(protocol) == "table" and protocol.theme
    local slot = c.val
    local clr_map = type(protocol) == "table" and type(protocol.settings) == "table" and protocol.settings.clrSchemeMapping
    if type(clr_map) == "table" and slot and clr_map[slot] then
      slot = clr_map[slot]
    end
    if theme_mod and theme_mod.resolve_theme_color and th and slot then
      local r = theme_mod.resolve_theme_color(th, slot, c.tint, c.shade)
      if type(r) == "table" and r.rgb then
        hex = r.rgb
      elseif type(r) == "string" then
        hex = theme_mod.normalize_hex(r)
      end
    end
    if not hex and type(th) == "table" and type(th["color-scheme"]) == "table" then
      local alias = { tx1 = "dk1", bg1 = "lt1", tx2 = "dk2", bg2 = "lt2" }
      local want = alias[slot] or slot
      for _, entry in ipairs(th["color-scheme"]) do
        if entry.slot == want then
          hex = (theme_mod and theme_mod.normalize_hex(entry.srgb or entry.lastClr)) or entry.srgb or entry.lastClr
          break
        end
      end
    end
  end
  if not hex then return nil end
  hex = hex:gsub("^#", ""):upper()
  if not hex:match("^[0-9A-F][0-9A-F][0-9A-F][0-9A-F][0-9A-F][0-9A-F]$") then return nil end
  if c.lumMod or c.lumOff or (kind ~= "scheme" and (c.tint or c.shade)) then
    local r = tonumber(hex:sub(1, 2), 16)
    local g = tonumber(hex:sub(3, 4), 16)
    local b = tonumber(hex:sub(5, 6), 16)
    local lm = tonumber(c.lumMod)
    local lo = tonumber(c.lumOff)
    if lm then
      local f = lm / 100000
      r, g, b = r * f, g * f, b * f
    end
    if lo then
      local add = (lo / 100000) * 255
      r, g, b = r + add, g + add, b + add
    end
    local function clamp(x) return math.max(0, math.min(255, math.floor(x + 0.5))) end
    hex = string.format("%02X%02X%02X", clamp(r), clamp(g), clamp(b))
  end
  return "#" .. hex
end

local function palette_color(idx, protocol, deps)
  local th = type(protocol) == "table" and protocol.theme
  if type(th) == "table" and type(th["color-scheme"]) == "table" and idx >= 1 and idx <= 6 then
    local slot = "accent" .. tostring(idx)
    for _, entry in ipairs(th["color-scheme"]) do
      if entry.slot == slot then
        local c = entry.srgb or entry.lastClr
        if type(c) == "string" and c:match("^#?[0-9A-Fa-f]+$") then
          return "#" .. c:gsub("^#", ""):upper()
        end
      end
    end
  end
  local p = DEFAULT_PALETTE[((idx - 1) % #DEFAULT_PALETTE) + 1]
  return "#" .. p
end

local function resolve_fill_hex(fill, protocol, deps)
  if type(fill) ~= "table" then return nil, false end
  if fill.type == "none" then return nil, true end
  if fill.type == "solid" then
    return resolve_dml_color(fill.color, protocol, deps), false
  end
  if fill.type == "gradient" and type(fill.stops) == "table" and #fill.stops > 0 then
    return resolve_dml_color(fill.stops[1].color, protocol, deps), false
  end
  return nil, false
end

local function dash_array_for(prst, sw)
  if not prst or prst == "solid" then return nil end
  sw = math.max(0.75, sw or 1.5)
  if prst == "dash" then
    return fmt(sw * 3.4) .. " " .. fmt(sw * 2.4)
  elseif prst == "sysDash" then
    return fmt(sw * 3.0) .. " " .. fmt(sw * 1.5)
  elseif prst == "dot" or prst == "sysDot" then
    return fmt(sw * 1.2) .. " " .. fmt(sw * 1.8)
  elseif prst == "dashDot" or prst == "sysDashDot" then
    return fmt(sw * 3.4) .. " " .. fmt(sw * 1.8) .. " " .. fmt(sw * 1.2) .. " " .. fmt(sw * 1.8)
  elseif prst == "lgDash" then
    return fmt(sw * 6.0) .. " " .. fmt(sw * 2.5)
  elseif prst == "lgDashDot" then
    return fmt(sw * 6.0) .. " " .. fmt(sw * 2.0) .. " " .. fmt(sw * 1.2) .. " " .. fmt(sw * 2.0)
  end
  return fmt(sw * 3.4) .. " " .. fmt(sw * 2.4)
end

local function resolve_line_style(ln, fallback_color, default_w, protocol, deps)
  if type(ln) ~= "table" then
    return { none = false, color = fallback_color, width = default_w or 1.5, dash = nil }
  end
  local col, is_none = resolve_fill_hex(ln.fill, protocol, deps)
  if is_none then
    return { none = true, color = nil, width = 0, dash = nil }
  end
  local w = emu_pt(ln.w) or default_w or 1.5
  return {
    none = false,
    color = col or fallback_color,
    width = w,
    dash = dash_array_for(ln.prstDash, w),
  }
end

-- Number formatter supporting General, percentages (0%, 0.0%, 0.00%), decimals, thousands
local function format_num(v, fmt_code)
  if v == nil or v ~= v then return "" end
  -- Clean tiny floating-point noise near zero
  if math.abs(v) < 1e-11 then v = 0 end
  local code = type(fmt_code) == "string" and fmt_code or "General"
  -- Handle multi-section Excel format codes (positive;negative;zero;text)
  local first_sec = code:match("^([^;]+)") or code
  if first_sec:find("%%") then
    local pct = v * 100
    local decs = first_sec:match("%.([0#]+)")
    local n_dec = decs and #decs or 0
    if n_dec == 0 then
      return string.format("%.0f%%", pct)
    else
      return string.format("%." .. n_dec .. "f%%", pct)
    end
  end
  local has_comma = first_sec:find(",") ~= nil
  local decs = first_sec:match("%.([0#]+)")
  local out
  if decs and first_sec ~= "General" then
    out = string.format("%." .. #decs .. "f", v)
  else
    -- Clean general representation without IEEE 754 noise (e.g., 4.5999999999999996 -> 4.6)
    local rounded = tonumber(string.format("%.8g", v)) or v
    if math.abs(rounded - math.floor(rounded + 0.5)) < 1e-9 then
      out = string.format("%.0f", rounded)
    else
      out = string.format("%.6f", rounded):gsub("0+$", ""):gsub("%.$", "")
    end
  end
  if has_comma then
    local sign, intp, frac = out:match("^(%-?)(%d+)(%.?%d*)$")
    if intp then
      local rev = intp:reverse():gsub("(%d%d%d)", "%1,"):reverse():gsub("^,", "")
      out = sign .. rev .. frac
    end
  end
  if out == "-0" then out = "0" end
  return out
end

-- Excel-like nice axis scale algorithm (with ~5% headroom and 5..9 clean intervals)
local function compute_axis_scale(data_min, data_max, ax)
  ax = ax or {}
  local expl_min = tonumber(ax.min)
  local expl_max = tonumber(ax.max)
  local expl_unit = tonumber(ax.majorUnit)

  local dmin = data_min or 0
  local dmax = data_max or 1
  if dmin > dmax then dmin, dmax = dmax, dmin end
  if dmin == dmax then
    if dmax == 0 then dmax = 1 else dmax = dmax * 1.2 end
    if dmin > 0 then dmin = 0 end
  end

  local min_v = expl_min
  if not min_v then
    if dmin >= 0 then
      min_v = 0
    else
      min_v = dmin
    end
  end

  local range = math.max(1e-9, dmax - min_v)
  local padded_max = expl_max or (dmax + range * 0.05)
  local padded_min = expl_min or (dmin < 0 and (dmin - range * 0.05) or min_v)
  if padded_min >= 0 and not expl_min then padded_min = 0 end

  local span = math.max(1e-9, padded_max - padded_min)

  local step = expl_unit
  if not step or step <= 0 then
    local raw = span / 7.0
    local exp = math.floor(math.log(raw) / math.log(10))
    local pow10 = 10 ^ exp
    local candidates = {
      1 * pow10, 2 * pow10, 2.5 * pow10, 5 * pow10, 10 * pow10, 20 * pow10
    }
    -- Prefer standard {1, 2, 5, 10} steps yielding 5..9 intervals
    local best_step = candidates[1]
    local best_score = 1e9
    for _, s in ipairs(candidates) do
      local is_half = (math.abs(s / pow10 - 2.5) < 1e-6)
      local lo = expl_min or (math.floor(padded_min / s + 1e-9) * s)
      local hi = expl_max or (math.ceil(padded_max / s - 1e-9) * s)
      local cnt = math.floor((hi - lo) / s + 0.5)
      if cnt >= 4 and cnt <= 10 then
        local penalty = math.abs(cnt - 7.5) + (is_half and 2.5 or 0)
        if cnt < 5 or cnt > 9 then penalty = penalty + 3 end
        if penalty < best_score then
          best_score = penalty
          best_step = s
        end
      end
    end
    step = best_step
  end

  local final_min = expl_min or (math.floor(padded_min / step + 1e-9) * step)
  local final_max = expl_max or (math.ceil(padded_max / step - 1e-9) * step)
  if final_max <= final_min then final_max = final_min + step end

  local ticks = {}
  local n_ticks = math.min(24, math.floor((final_max - final_min) / step + 0.5))
  for i = 0, n_ticks do
    local tv = final_min + i * step
    if math.abs(tv) < step * 1e-6 then tv = 0 end
    ticks[#ticks + 1] = tv
  end
  return {
    min = final_min,
    max = final_max,
    step = step,
    ticks = ticks,
  }
end

-- Catmull-Rom to cubic Bezier SVG path for smooth curves (c:smooth val="1")
local function build_smooth_path(pts)
  local n = #pts
  if n == 0 then return "" end
  if n == 1 then return "M " .. fmt(pts[1].x) .. " " .. fmt(pts[1].y) end
  if n == 2 then
    return "M " .. fmt(pts[1].x) .. " " .. fmt(pts[1].y) ..
           " L " .. fmt(pts[2].x) .. " " .. fmt(pts[2].y)
  end
  local parts = { "M " .. fmt(pts[1].x) .. " " .. fmt(pts[1].y) }
  local tension = 0.25
  for i = 1, n - 1 do
    local p0 = pts[math.max(1, i - 1)]
    local p1 = pts[i]
    local p2 = pts[i + 1]
    local p3 = pts[math.min(n, i + 2)]
    local cp1x = p1.x + (p2.x - p0.x) * tension
    local cp1y = p1.y + (p2.y - p0.y) * tension
    local cp2x = p2.x - (p3.x - p1.x) * tension
    local cp2y = p2.y - (p3.y - p1.y) * tension
    parts[#parts + 1] = string.format("C %s %s %s %s %s %s",
      fmt(cp1x), fmt(cp1y), fmt(cp2x), fmt(cp2y), fmt(p2.x), fmt(p2.y))
  end
  return table.concat(parts, " ")
end

local function build_linear_path(pts)
  local parts = {}
  for i, p in ipairs(pts) do
    parts[#parts + 1] = (i == 1 and "M " or "L ") .. fmt(p.x) .. " " .. fmt(p.y)
  end
  return table.concat(parts, " ")
end

local function render_marker_svg(cx, cy, symbol, size_pt, fill_col, stroke_col, stroke_w)
  if not symbol or symbol == "none" then return "" end
  local r = math.max(2.0, (tonumber(size_pt) or 6) * 0.52)
  local fc = fill_col or "#4472C4"
  local sc = stroke_col or fc
  local sw = stroke_w or 0.75
  if symbol == "circle" or symbol == "dot" or symbol == "auto" then
    return string.format('<circle cx="%s" cy="%s" r="%s" fill="%s" stroke="%s" stroke-width="%s"/>',
      fmt(cx), fmt(cy), fmt(r), esc(fc), esc(sc), fmt(sw))
  elseif symbol == "square" then
    local d = r * 1.85
    return string.format('<rect x="%s" y="%s" width="%s" height="%s" fill="%s" stroke="%s" stroke-width="%s"/>',
      fmt(cx - d / 2), fmt(cy - d / 2), fmt(d), fmt(d), esc(fc), esc(sc), fmt(sw))
  elseif symbol == "diamond" then
    local rd = r * 1.15
    return string.format('<polygon points="%s,%s %s,%s %s,%s %s,%s" fill="%s" stroke="%s" stroke-width="%s"/>',
      fmt(cx), fmt(cy - rd), fmt(cx + rd), fmt(cy), fmt(cx), fmt(cy + rd), fmt(cx - rd), fmt(cy),
      esc(fc), esc(sc), fmt(sw))
  elseif symbol == "triangle" then
    local rd = r * 1.15
    return string.format('<polygon points="%s,%s %s,%s %s,%s" fill="%s" stroke="%s" stroke-width="%s"/>',
      fmt(cx), fmt(cy - rd), fmt(cx + rd), fmt(cy + rd * 0.85), fmt(cx - rd), fmt(cy + rd * 0.85),
      esc(fc), esc(sc), fmt(sw))
  elseif symbol == "x" then
    return string.format('<path d="M %s %s L %s %s M %s %s L %s %s" fill="none" stroke="%s" stroke-width="%s"/>',
      fmt(cx - r), fmt(cy - r), fmt(cx + r), fmt(cy + r),
      fmt(cx + r), fmt(cy - r), fmt(cx - r), fmt(cy + r), esc(sc), fmt(math.max(1.2, sw)))
  elseif symbol == "plus" then
    return string.format('<path d="M %s %s L %s %s M %s %s L %s %s" fill="none" stroke="%s" stroke-width="%s"/>',
      fmt(cx - r), fmt(cy), fmt(cx + r), fmt(cy),
      fmt(cx), fmt(cy - r), fmt(cx), fmt(cy + r), esc(sc), fmt(math.max(1.2, sw)))
  elseif symbol == "dash" then
    return string.format('<line x1="%s" y1="%s" x2="%s" y2="%s" stroke="%s" stroke-width="%s"/>',
      fmt(cx - r), fmt(cy), fmt(cx + r), fmt(cy), esc(sc), fmt(math.max(1.5, sw)))
  else
    return string.format('<circle cx="%s" cy="%s" r="%s" fill="%s" stroke="%s" stroke-width="%s"/>',
      fmt(cx), fmt(cy), fmt(r), esc(fc), esc(sc), fmt(sw))
  end
end

local function merge_dlbls(plot_dl, ser_dl)
  local out = {}
  if type(plot_dl) == "table" then
    for k, v in pairs(plot_dl) do out[k] = v end
  end
  if type(ser_dl) == "table" then
    for k, v in pairs(ser_dl) do out[k] = v end
  end
  return out
end

local function is_circular_plot(pt)
  return pt == "pieChart" or pt == "pie3DChart" or pt == "doughnutChart" or pt == "ofPieChart"
end

local function is_bar_plot(pt)
  return pt == "barChart" or pt == "bar3DChart"
end

local function is_line_plot(pt)
  return pt == "lineChart" or pt == "line3DChart"
end

local function is_area_plot(pt)
  return pt == "areaChart" or pt == "area3DChart"
end

local function is_scatter_plot(pt)
  return pt == "scatterChart" or pt == "bubbleChart"
end

-- Build legend descriptor items across all plots
local function collect_legend_items(d, protocol, deps)
  local items = {}
  local plots = type(d.plots) == "table" and d.plots or {}
  local global_ser_idx = 0

  -- Check if pure pie/doughnut chart (legend lists categories)
  if #plots == 1 and is_circular_plot(plots[1].plotType) then
    local plot = plots[1]
    local sers = type(plot.series) == "table" and plot.series or {}
    local ser = sers[1]
    if ser then
      local cats = type(ser.cats) == "table" and ser.cats or {}
      local vals = type(ser.vals) == "table" and ser.vals or {}
      local dpt_map = {}
      if type(ser.dPts) == "table" then
        for _, dp in ipairs(ser.dPts) do
          local di = tonumber(dp.idx)
          if di then dpt_map[di] = dp end
        end
      end
      local n = math.max(#cats, #vals)
      for i = 1, n do
        local dp = dpt_map[i - 1]
        local col = dp and dp.spPr and resolve_fill_hex(dp.spPr.fill, protocol, deps)
        if not col then col = palette_color(i, protocol, deps) end
        items[#items + 1] = {
          kind = "swatch",
          label = cats[i] and cats[i] ~= "" and cats[i] or tostring(i),
          color = col,
        }
      end
    end
    return items
  end

  for _, plot in ipairs(plots) do
    local pt = plot.plotType or ""
    local sers = type(plot.series) == "table" and plot.series or {}
    for _, ser in ipairs(sers) do
      global_ser_idx = global_ser_idx + 1
      local sidx = (tonumber(ser.idx) or (global_ser_idx - 1)) + 1
      local fallback_col = palette_color(sidx, protocol, deps)
      local label = ser.name and ser.name ~= "" and ser.name or ("Series " .. tostring(global_ser_idx))

      if is_bar_plot(pt) or is_area_plot(pt) then
        local fill_col = ser.spPr and resolve_fill_hex(ser.spPr.fill, protocol, deps) or fallback_col
        local is_combo = (#plots > 1)
        items[#items + 1] = {
          kind = is_combo and "bar" or "swatch",
          label = label,
          color = fill_col,
        }
      elseif is_line_plot(pt) then
        local ln = resolve_line_style(ser.spPr and ser.spPr.ln, fallback_col, 2.0, protocol, deps)
        local mk = type(ser.marker) == "table" and ser.marker or {}
        local mk_sym = mk.symbol or (bool_flag(plot.marker, false) and "circle" or "none")
        local mk_col = (mk.spPr and resolve_fill_hex(mk.spPr.fill, protocol, deps)) or ln.color or fallback_col
        items[#items + 1] = {
          kind = "line",
          label = label,
          line = ln,
          marker_sym = mk_sym,
          marker_col = mk_col,
          marker_size = tonumber(mk.size) or 5,
        }
      elseif is_scatter_plot(pt) then
        local ss = plot.scatterStyle or "lineMarker"
        local ln = resolve_line_style(ser.spPr and ser.spPr.ln, fallback_col, 1.8, protocol, deps)
        if ss == "marker" or ss == "none" then ln.none = true end
        local mk = type(ser.marker) == "table" and ser.marker or {}
        local mk_sym = mk.symbol
        if not mk_sym then
          if ss == "line" or ss == "smooth" then mk_sym = "none" else mk_sym = "circle" end
        end
        local mk_col = (mk.spPr and resolve_fill_hex(mk.spPr.fill, protocol, deps)) or ln.color or fallback_col
        items[#items + 1] = {
          kind = "scatter",
          label = label,
          line = ln,
          marker_sym = mk_sym,
          marker_col = mk_col,
          marker_size = tonumber(mk.size) or 5,
        }
      else
        local fill_col = ser.spPr and resolve_fill_hex(ser.spPr.fill, protocol, deps) or fallback_col
        items[#items + 1] = {
          kind = "swatch",
          label = label,
          color = fill_col,
        }
      end
    end
  end
  return items
end

local function render_legend_svg(items, pos, box, fs, text_col, font_family)
  if #items == 0 then return "" end
  local out = {}
  local is_vert = (pos == "r" or pos == "l")

  local function icon_width(it)
    if it.kind == "line" then return 20 end
    if it.kind == "scatter" then
      if it.line and not it.line.none then return 20 else return 9 end
    end
    if it.kind == "bar" then return 11 end
    return 7
  end

  local function draw_icon(it, x, cy)
    if it.kind == "swatch" then
      local s = 5.5
      return string.format('<rect x="%s" y="%s" width="%s" height="%s" fill="%s"/>',
        fmt(x), fmt(cy - s / 2), fmt(s), fmt(s), esc(it.color))
    elseif it.kind == "bar" then
      local w, h = 10, 5.5
      return string.format('<rect x="%s" y="%s" width="%s" height="%s" fill="%s"/>',
        fmt(x), fmt(cy - h / 2), fmt(w), fmt(h), esc(it.color))
    elseif it.kind == "line" or it.kind == "scatter" then
      local parts = {}
      local iw = icon_width(it)
      if it.line and not it.line.none then
        local da = it.line.dash and (' stroke-dasharray="' .. it.line.dash .. '"') or ""
        parts[#parts + 1] = string.format(
          '<line x1="%s" y1="%s" x2="%s" y2="%s" stroke="%s" stroke-width="%s" stroke-linecap="round"%s/>',
          fmt(x), fmt(cy), fmt(x + iw), fmt(cy),
          esc(it.line.color), fmt(math.min(2.4, it.line.width)), da
        )
      end
      if it.marker_sym and it.marker_sym ~= "none" then
        parts[#parts + 1] = render_marker_svg(x + iw / 2, cy, it.marker_sym, math.min(5, it.marker_size or 5), it.marker_col, it.marker_col, 0.7)
      end
      return table.concat(parts)
    end
    return ""
  end

  if is_vert then
    local row_h = fs * 1.65
    local total_h = #items * row_h
    local start_y = box.y + (box.h - total_h) / 2 + row_h / 2
    for i, it in ipairs(items) do
      local cy = start_y + (i - 1) * row_h
      local iw = icon_width(it)
      out[#out + 1] = draw_icon(it, box.x, cy)
      out[#out + 1] = string.format(
        '<text x="%s" y="%s" font-family="%s" font-size="%s" fill="%s" dominant-baseline="central">%s</text>',
        fmt(box.x + iw + 4), fmt(cy), esc(font_family), fmt(fs), esc(text_col), esc(it.label)
      )
    end
  else
    -- Horizontal centered row(s)
    local item_gap = 12
    local widths = {}
    local total_w = 0
    for i, it in ipairs(items) do
      local iw = icon_width(it)
      local tw = est_text_width(it.label, fs)
      local w = iw + 3.5 + tw
      widths[i] = { iw = iw, w = w }
      total_w = total_w + w + (i > 1 and item_gap or 0)
    end
    local cur_x = box.x + math.max(0, (box.w - total_w) / 2)
    local cy = box.y + box.h / 2
    for i, it in ipairs(items) do
      out[#out + 1] = draw_icon(it, cur_x, cy)
      out[#out + 1] = string.format(
        '<text x="%s" y="%s" font-family="%s" font-size="%s" fill="%s" dominant-baseline="central">%s</text>',
        fmt(cur_x + widths[i].iw + 3.5), fmt(cy), esc(font_family), fmt(fs), esc(text_col), esc(it.label)
      )
      cur_x = cur_x + widths[i].w + item_gap
    end
  end

  return table.concat(out)
end

-- Render circular charts: pieChart / doughnutChart
local function render_circular_chart(plot, pbox, fs, text_col, font_family, protocol, deps)
  local out = {}
  local sers = type(plot.series) == "table" and plot.series or {}
  local ser = sers[1]
  if not ser then return "" end

  local cats = type(ser.cats) == "table" and ser.cats or {}
  local raw_vals = type(ser.vals) == "table" and ser.vals or {}
  local vals = {}
  local total = 0
  for i = 1, #raw_vals do
    local v = math.abs(tonumber(raw_vals[i]) or 0)
    vals[i] = v
    total = total + v
  end
  if total <= 0 then return "" end

  local dpt_map = {}
  if type(ser.dPts) == "table" then
    for _, dp in ipairs(ser.dPts) do
      local di = tonumber(dp.idx)
      if di then dpt_map[di] = dp end
    end
  end

  local is_doughnut = (plot.plotType == "doughnutChart")
  local hole_pct = is_doughnut and (tonumber(plot.holeSize) or 50) or 0
  hole_pct = math.max(0, math.min(90, hole_pct))

  local cx = pbox.x + pbox.w * 0.5
  local cy = pbox.y + pbox.h * 0.5
  local R = math.max(18, math.min(pbox.w, pbox.h) * 0.44)
  local r_in = R * (hole_pct / 100)

  local first_ang = tonumber(plot.firstSliceAng) or 0
  local cur_deg = first_ang - 90 -- 0 => 12 o'clock (-90 deg in SVG)
  local slices = {}

  for i = 1, #vals do
    local v = vals[i]
    local frac = v / total
    local sweep = frac * 360
    local dp = dpt_map[i - 1]
    local fill_col = dp and dp.spPr and resolve_fill_hex(dp.spPr.fill, protocol, deps)
    if not fill_col then fill_col = palette_color(i, protocol, deps) end
    local stroke_ln = dp and dp.spPr and dp.spPr.ln
    local stroke_col, stroke_w = "#FFFFFF", 1.5
    if type(stroke_ln) == "table" then
      local ls = resolve_line_style(stroke_ln, "#FFFFFF", 1.5, protocol, deps)
      if ls.none then
        stroke_col, stroke_w = "none", 0
      else
        stroke_col, stroke_w = ls.color, ls.width
      end
    end
    local expl = tonumber(dp and dp.explosion) or tonumber(ser.explosion) or 0
    local mid_deg = cur_deg + sweep / 2
    local mid_rad = math.rad(mid_deg)
    local dx = expl > 0 and (R * (expl / 100) * math.cos(mid_rad)) or 0
    local dy = expl > 0 and (R * (expl / 100) * math.sin(mid_rad)) or 0
    local scx, scy = cx + dx, cy + dy

    if sweep > 0.01 then
      local d_str
      if sweep >= 359.99 then
        if r_in > 0.5 then
          d_str = string.format(
            "M %s %s A %s %s 0 1 1 %s %s A %s %s 0 1 1 %s %s Z M %s %s A %s %s 0 1 0 %s %s A %s %s 0 1 0 %s %s Z",
            fmt(scx), fmt(scy - R), fmt(R), fmt(R), fmt(scx), fmt(scy + R), fmt(R), fmt(R), fmt(scx), fmt(scy - R),
            fmt(scx), fmt(scy - r_in), fmt(r_in), fmt(r_in), fmt(scx), fmt(scy + r_in), fmt(r_in), fmt(r_in), fmt(scx), fmt(scy - r_in)
          )
        else
          d_str = string.format(
            "M %s %s A %s %s 0 1 1 %s %s A %s %s 0 1 1 %s %s Z",
            fmt(scx), fmt(scy - R), fmt(R), fmt(R), fmt(scx), fmt(scy + R), fmt(R), fmt(R), fmt(scx), fmt(scy - R)
          )
        end
      else
        local a1 = math.rad(cur_deg)
        local a2 = math.rad(cur_deg + sweep)
        local large = sweep > 180 and 1 or 0
        local x1, y1 = scx + R * math.cos(a1), scy + R * math.sin(a1)
        local x2, y2 = scx + R * math.cos(a2), scy + R * math.sin(a2)
        if r_in > 0.5 then
          local ix1, iy1 = scx + r_in * math.cos(a2), scy + r_in * math.sin(a2)
          local ix2, iy2 = scx + r_in * math.cos(a1), scy + r_in * math.sin(a1)
          d_str = string.format(
            "M %s %s A %s %s 0 %d 1 %s %s L %s %s A %s %s 0 %d 0 %s %s Z",
            fmt(x1), fmt(y1), fmt(R), fmt(R), large, fmt(x2), fmt(y2),
            fmt(ix1), fmt(iy1), fmt(r_in), fmt(r_in), large, fmt(ix2), fmt(iy2)
          )
        else
          d_str = string.format(
            "M %s %s L %s %s A %s %s 0 %d 1 %s %s Z",
            fmt(scx), fmt(scy), fmt(x1), fmt(y1), fmt(R), fmt(R), large, fmt(x2), fmt(y2)
          )
        end
      end
      out[#out + 1] = string.format(
        '<path d="%s" fill="%s" stroke="%s" stroke-width="%s" stroke-linejoin="round"/>',
        d_str, esc(fill_col), esc(stroke_col), fmt(stroke_w)
      )
    end

    slices[#slices + 1] = {
      idx = i,
      cat = cats[i] or tostring(i),
      val = v,
      frac = frac,
      sweep = sweep,
      mid_rad = mid_rad,
      scx = scx,
      scy = scy,
    }
    cur_deg = cur_deg + sweep
  end

  -- Data Labels (merged plot + series dLbls)
  local dl = merge_dlbls(plot.dLbls, ser.dLbls)
  local show_cat = bool_flag(dl.showCatName, false)
  local show_val = bool_flag(dl.showVal, false)
  local show_pct = bool_flag(dl.showPercent, false)
  local show_ser = bool_flag(dl.showSerName, false)
  if show_cat or show_val or show_pct or show_ser then
    local sep = (type(dl.separator) == "string" and dl.separator ~= "") and dl.separator or ", "
    local pct_fmt = (type(dl.numFmt) == "string" and dl.numFmt:find("%%")) and dl.numFmt or "0%"
    local lbl_fs = math.max(7.5, fs - 0.5)
    local lbl_col = (dl.txPr and dl.txPr.fill and resolve_fill_hex(dl.txPr.fill, protocol, deps)) or "#262626"
    local pos_mode = dl.dLblPos or "bestFit"
    local show_leaders = bool_flag(dl.showLeaderLines, false)

    for _, sl in ipairs(slices) do
      local parts = {}
      if show_ser and ser.name and ser.name ~= "" then parts[#parts + 1] = ser.name end
      if show_cat then parts[#parts + 1] = sl.cat end
      if show_val then parts[#parts + 1] = format_num(sl.val, ser.valFormat or dl.numFmt) end
      if show_pct then parts[#parts + 1] = format_num(sl.frac, pct_fmt) end
      local txt = table.concat(parts, sep)
      if txt ~= "" then
        local lr
        if pos_mode == "outEnd" then
          lr = R + 12
        elseif is_doughnut then
          lr = (R + r_in) * 0.5
        else
          lr = R * 0.62
        end
        local lx = sl.scx + lr * math.cos(sl.mid_rad)
        local ly = sl.scy + lr * math.sin(sl.mid_rad)
        local anchor = "middle"
        -- Best-fit ring labels need space outside the hole and clear of the legend.
        local side = math.cos(sl.mid_rad) >= 0 and 1 or -1
        local edge = sl.scx + side * (R + 10)
        local row = sl.scy + (R - 1) * math.sin(sl.mid_rad)
        local room = side > 0 and (pbox.x + pbox.w - edge) or (edge - pbox.x)
        local label_width = est_text_width(txt, lbl_fs)
        local outside = is_doughnut and pos_mode == "bestFit" and show_leaders
          and R - r_in < label_width and room >= label_width + 3
        if outside then
          for _, other in ipairs(slices) do
            if other ~= sl and math.cos(other.mid_rad) * side >= 0
              and math.abs(other.scy + (R - 1) * math.sin(other.mid_rad) - row) < lbl_fs * 1.5 then
              outside = false
              break
            end
          end
        end
        if outside then
          lx, ly = edge, row
          anchor = side > 0 and "start" or "end"
          local start = sl.scx + (R - 1) * math.cos(sl.mid_rad)
          out[#out + 1] = string.format('<line x1="%s" y1="%s" x2="%s" y2="%s" stroke="#767676" stroke-width="0.75"/>',
            fmt(start), fmt(ly), fmt(lx - side * 3), fmt(ly))
        elseif pos_mode == "outEnd" then
          local c = math.cos(sl.mid_rad)
          if c > 0.25 then anchor = "start" elseif c < -0.25 then anchor = "end" end
          if show_leaders then
            local x0 = sl.scx + (R + 2) * math.cos(sl.mid_rad)
            local y0 = sl.scy + (R + 2) * math.sin(sl.mid_rad)
            out[#out + 1] = string.format('<line x1="%s" y1="%s" x2="%s" y2="%s" stroke="#A6A6A6" stroke-width="0.6"/>',
              fmt(x0), fmt(y0), fmt(lx), fmt(ly))
          end
        end

        -- For narrow pie slices (e.g. 14%), wrap at separator onto 2 lines like Word
        local tw = est_text_width(txt, lbl_fs)
        local avail_w = 2 * lr * math.sin(math.min(math.pi / 3, math.rad(sl.sweep) / 2))
        if not is_doughnut and pos_mode ~= "outEnd" and #parts >= 2 and tw > avail_w * 1.22 then
          local line1 = parts[1] .. sep
          local line2 = table.concat(parts, sep, 2)
          out[#out + 1] = string.format(
            '<text x="%s" y="%s" text-anchor="%s" font-family="%s" font-size="%s" fill="%s">' ..
            '<tspan x="%s" dy="%s">%s</tspan><tspan x="%s" dy="%s">%s</tspan></text>',
            fmt(lx), fmt(ly), anchor, esc(font_family), fmt(lbl_fs), esc(lbl_col),
            fmt(lx), fmt(-lbl_fs * 0.25), esc(line1),
            fmt(lx), fmt(lbl_fs * 1.15), esc(line2)
          )
        else
          out[#out + 1] = string.format(
            '<text x="%s" y="%s" text-anchor="%s" dominant-baseline="central" font-family="%s" font-size="%s" fill="%s">%s</text>',
            fmt(lx), fmt(ly), anchor, esc(font_family), fmt(lbl_fs), esc(lbl_col), esc(txt)
          )
        end
      end
    end
  end

  return table.concat(out)
end

-- Render Cartesian charts (bar/col, line, area, scatter, and dual-axis combos)
local function render_cartesian_charts(d, pbox, axes_by_id, ax_scales, fs, text_col, font_family, protocol, deps)
  local out = {}
  local plots = type(d.plots) == "table" and d.plots or {}
  local axes = type(d.axes) == "table" and d.axes or {}

  -- Map helpers for an axis
  local function val_to_y(ax_id, v)
    local sc = ax_scales[ax_id]
    local ax = axes_by_id[ax_id] or {}
    local span = math.max(1e-9, sc.max - sc.min)
    local t = (v - sc.min) / span
    if ax.orientation == "maxMin" then
      return pbox.y + t * pbox.h
    else
      return pbox.y + pbox.h - t * pbox.h
    end
  end

  local function val_to_x(ax_id, v)
    local sc = ax_scales[ax_id]
    local ax = axes_by_id[ax_id] or {}
    local span = math.max(1e-9, sc.max - sc.min)
    local t = (v - sc.min) / span
    if ax.orientation == "maxMin" then
      return pbox.x + pbox.w - t * pbox.w
    else
      return pbox.x + t * pbox.w
    end
  end

  -- 1) Draw plotArea background/border if specified
  if type(d.plotAreaSpPr) == "table" then
    local pf, pnone = resolve_fill_hex(d.plotAreaSpPr.fill, protocol, deps)
    local pl = d.plotAreaSpPr.ln and resolve_line_style(d.plotAreaSpPr.ln, "none", 0.75, protocol, deps)
    if (pf and not pnone) or (pl and not pl.none and pl.color ~= "none") then
      out[#out + 1] = string.format(
        '<rect x="%s" y="%s" width="%s" height="%s" fill="%s" stroke="%s" stroke-width="%s"/>',
        fmt(pbox.x), fmt(pbox.y), fmt(pbox.w), fmt(pbox.h),
        esc((pf and not pnone) and pf or "none"),
        esc((pl and not pl.none) and pl.color or "none"),
        fmt((pl and not pl.none) and pl.width or 0)
      )
    end
  end

  -- 2) Draw major gridlines first (behind series)
  for _, ax in ipairs(axes) do
    if not bool_flag(ax.delete, false) and type(ax.majorGridlines) == "table" and bool_flag(ax.majorGridlines.show, true) then
      local gl_ln = resolve_line_style(ax.majorGridlines.ln, "#D9D9D9", 0.75, protocol, deps)
      if not gl_ln.none then
        local pos = ax.axPos or "l"
        local sc = ax_scales[ax.axId]
        if sc and sc.ticks then
          for _, tv in ipairs(sc.ticks) do
            if pos == "l" or pos == "r" then
              local gy = val_to_y(ax.axId, tv)
              out[#out + 1] = string.format(
                '<line x1="%s" y1="%s" x2="%s" y2="%s" stroke="%s" stroke-width="%s"/>',
                fmt(pbox.x), fmt(gy), fmt(pbox.x + pbox.w), fmt(gy),
                esc(gl_ln.color), fmt(gl_ln.width)
              )
            elseif pos == "b" or pos == "t" then
              local gx = val_to_x(ax.axId, tv)
              out[#out + 1] = string.format(
                '<line x1="%s" y1="%s" x2="%s" y2="%s" stroke="%s" stroke-width="%s"/>',
                fmt(gx), fmt(pbox.y), fmt(gx), fmt(pbox.y + pbox.h),
                esc(gl_ln.color), fmt(gl_ln.width)
              )
            end
          end
        end
      end
    end
  end

  -- 3) Render each plot's data series in document order (bars before lines in combo charts)
  local global_ser_idx = 0
  for _, plot in ipairs(plots) do
    local pt = plot.plotType or ""
    local sers = type(plot.series) == "table" and plot.series or {}
    local ax_ids = type(plot.axIds) == "table" and plot.axIds or {}

    -- Identify plot's horizontal and vertical axes
    local horiz_ax, vert_ax = nil, nil
    for _, aid in ipairs(ax_ids) do
      local ax = axes_by_id[aid]
      if ax then
        local p = ax.axPos
        if p == "b" or p == "t" then horiz_ax = ax
        elseif p == "l" or p == "r" then vert_ax = ax end
      end
    end

    if is_bar_plot(pt) then
      local is_horiz = (plot.barDir == "bar")
      local grouping = plot.grouping or "clustered"
      local is_stacked = (grouping == "stacked" or grouping == "percentStacked")
      local is_pct_stacked = (grouping == "percentStacked")
      local val_ax = is_horiz and horiz_ax or vert_ax
      local cat_ax = is_horiz and vert_ax or horiz_ax
      if val_ax and ax_scales[val_ax.axId] then
        local n_cat = 0
        for _, s in ipairs(sers) do
          local cn = math.max(type(s.cats) == "table" and #s.cats or 0, type(s.vals) == "table" and #s.vals or 0)
          if cn > n_cat then n_cat = cn end
        end
        if n_cat > 0 then
          local n_ser = #sers
          local gap = (tonumber(plot.gapWidth) or 150) / 100
          local ov = (tonumber(plot.overlap) or (is_stacked and 100 or 0)) / 100
          local cat_rev = (cat_ax and cat_ax.orientation == "maxMin")

          -- Category totals for 100% stacked
          local cat_totals = {}
          if is_pct_stacked then
            for c = 1, n_cat do
              local sum = 0
              for _, s in ipairs(sers) do
                sum = sum + math.abs(tonumber(s.vals and s.vals[c]) or 0)
              end
              cat_totals[c] = sum > 0 and sum or 1
            end
          end

          local pos_acc = {}
          local neg_acc = {}
          for c = 1, n_cat do pos_acc[c] = 0; neg_acc[c] = 0 end

          for si, ser in ipairs(sers) do
            global_ser_idx = global_ser_idx + 1
            local sidx = (tonumber(ser.idx) or (global_ser_idx - 1)) + 1
            local fill_col = (ser.spPr and resolve_fill_hex(ser.spPr.fill, protocol, deps)) or palette_color(sidx, protocol, deps)
            local stroke_ln = ser.spPr and ser.spPr.ln and resolve_line_style(ser.spPr.ln, "none", 0.75, protocol, deps)
            local stroke_attr = ""
            if stroke_ln and not stroke_ln.none and stroke_ln.color ~= "none" then
              stroke_attr = string.format(' stroke="%s" stroke-width="%s"', esc(stroke_ln.color), fmt(stroke_ln.width))
            end

            for c = 1, n_cat do
              local raw_v = tonumber(ser.vals and ser.vals[c])
              if raw_v ~= nil then
                local v = is_pct_stacked and (raw_v / cat_totals[c]) or raw_v
                local v0, v1
                if is_stacked then
                  if v >= 0 then
                    v0 = pos_acc[c]
                    v1 = v0 + v
                    pos_acc[c] = v1
                  else
                    v0 = neg_acc[c]
                    v1 = v0 + v
                    neg_acc[c] = v1
                  end
                else
                  v0 = 0
                  v1 = v
                end

                if not is_horiz then
                  -- Vertical columns (barDir="col")
                  local slot = pbox.w / n_cat
                  local c_idx = cat_rev and (n_cat - c) or (c - 1)
                  local slot_x = pbox.x + c_idx * slot
                  local bx, bw
                  if is_stacked then
                    bw = slot / (1 + gap)
                    bx = slot_x + (slot - bw) / 2
                  else
                    local denom = n_ser - (n_ser - 1) * ov + gap
                    bw = slot / math.max(0.5, denom)
                    local step_x = bw * (1 - ov)
                    local cluster_w = (n_ser - 1) * step_x + bw
                    bx = slot_x + (slot - cluster_w) / 2 + (si - 1) * step_x
                  end
                  local y0 = val_to_y(val_ax.axId, v0)
                  local y1 = val_to_y(val_ax.axId, v1)
                  local ry = math.min(y0, y1)
                  local rh = math.abs(y1 - y0)
                  if rh > 0.05 then
                    out[#out + 1] = string.format(
                      '<rect x="%s" y="%s" width="%s" height="%s" fill="%s"%s/>',
                      fmt(bx), fmt(ry), fmt(bw), fmt(rh), esc(fill_col), stroke_attr
                    )
                  end
                else
                  -- Horizontal bars (barDir="bar"): minMax puts category 1 at BOTTOM
                  local slot = pbox.h / n_cat
                  local c_idx = cat_rev and (c - 1) or (n_cat - c)
                  local slot_y = pbox.y + c_idx * slot
                  local by, bh
                  if is_stacked then
                    bh = slot / (1 + gap)
                    by = slot_y + (slot - bh) / 2
                  else
                    local denom = n_ser - (n_ser - 1) * ov + gap
                    bh = slot / math.max(0.5, denom)
                    local step_y = bh * (1 - ov)
                    local cluster_h = (n_ser - 1) * step_y + bh
                    -- First series at bottom of cluster in minMax
                    local s_ord = cat_rev and (si - 1) or (n_ser - si)
                    by = slot_y + (slot - cluster_h) / 2 + s_ord * step_y
                  end
                  local x0 = val_to_x(val_ax.axId, v0)
                  local x1 = val_to_x(val_ax.axId, v1)
                  local rx = math.min(x0, x1)
                  local rw = math.abs(x1 - x0)
                  if rw > 0.05 then
                    out[#out + 1] = string.format(
                      '<rect x="%s" y="%s" width="%s" height="%s" fill="%s"%s/>',
                      fmt(rx), fmt(by), fmt(rw), fmt(bh), esc(fill_col), stroke_attr
                    )
                  end
                end
              end
            end
          end
        end
      end

    elseif is_line_plot(pt) or is_area_plot(pt) then
      local val_ax = vert_ax
      local cat_ax = horiz_ax
      if val_ax and ax_scales[val_ax.axId] then
        local n_cat = 0
        for _, s in ipairs(sers) do
          local cn = math.max(type(s.cats) == "table" and #s.cats or 0, type(s.vals) == "table" and #s.vals or 0)
          if cn > n_cat then n_cat = cn end
        end
        if n_cat > 0 then
          local grouping = plot.grouping or "standard"
          local is_stacked = (grouping == "stacked" or grouping == "percentStacked")
          local is_pct = (grouping == "percentStacked")
          local cat_rev = (cat_ax and cat_ax.orientation == "maxMin")
          local mid_cat = (val_ax.crossBetween == "midCat") and (n_cat > 1)
          local cat_totals = {}
          if is_pct then
            for c = 1, n_cat do
              local sum = 0
              for _, s in ipairs(sers) do sum = sum + math.abs(tonumber(s.vals and s.vals[c]) or 0) end
              cat_totals[c] = sum > 0 and sum or 1
            end
          end
          local acc = {}
          for c = 1, n_cat do acc[c] = 0 end

          for _, ser in ipairs(sers) do
            global_ser_idx = global_ser_idx + 1
            local sidx = (tonumber(ser.idx) or (global_ser_idx - 1)) + 1
            local fallback_col = palette_color(sidx, protocol, deps)
            local ln = resolve_line_style(ser.spPr and ser.spPr.ln, fallback_col, 2.25, protocol, deps)
            local is_smooth = bool_flag(ser.smooth, bool_flag(plot.smooth, false))
            local pts = {}
            local base_pts = {}

            for c = 1, n_cat do
              local raw_v = tonumber(ser.vals and ser.vals[c])
              if raw_v ~= nil then
                local v = is_pct and (raw_v / cat_totals[c]) or raw_v
                local prev = is_stacked and acc[c] or 0
                local cur = prev + v
                if is_stacked then acc[c] = cur end
                local c_idx = cat_rev and (n_cat - c) or (c - 1)
                local px
                if mid_cat then
                  px = pbox.x + (c_idx / (n_cat - 1)) * pbox.w
                else
                  px = pbox.x + (c_idx + 0.5) * (pbox.w / n_cat)
                end
                local py = val_to_y(val_ax.axId, cur)
                pts[#pts + 1] = { x = px, y = py, val = cur }
                base_pts[#base_pts + 1] = { x = px, y = val_to_y(val_ax.axId, prev) }
              end
            end

            if is_area_plot(pt) and #pts >= 2 then
              local fill_col = (ser.spPr and resolve_fill_hex(ser.spPr.fill, protocol, deps)) or fallback_col
              local ap = { build_linear_path(pts) }
              for k = #base_pts, 1, -1 do
                ap[#ap + 1] = "L " .. fmt(base_pts[k].x) .. " " .. fmt(base_pts[k].y)
              end
              ap[#ap + 1] = "Z"
              out[#out + 1] = string.format('<path d="%s" fill="%s" fill-opacity="0.78" stroke="none"/>',
                table.concat(ap, " "), esc(fill_col))
            end

            if is_line_plot(pt) and #pts >= 2 and not ln.none then
              local path_d = is_smooth and build_smooth_path(pts) or build_linear_path(pts)
              local da = ln.dash and (' stroke-dasharray="' .. ln.dash .. '"') or ""
              out[#out + 1] = string.format(
                '<path d="%s" fill="none" stroke="%s" stroke-width="%s" stroke-linecap="round" stroke-linejoin="round"%s/>',
                path_d, esc(ln.color), fmt(ln.width), da
              )
            end

            if is_line_plot(pt) then
              local mk = type(ser.marker) == "table" and ser.marker or {}
              local mk_sym = mk.symbol or (bool_flag(plot.marker, false) and "circle" or "none")
              if mk_sym ~= "none" then
                local mk_fill = (mk.spPr and resolve_fill_hex(mk.spPr.fill, protocol, deps)) or ln.color or fallback_col
                local mk_stroke = (mk.spPr and mk.spPr.ln and resolve_line_style(mk.spPr.ln, mk_fill, 0.75, protocol, deps))
                local sc = (mk_stroke and not mk_stroke.none) and mk_stroke.color or mk_fill
                local sw = (mk_stroke and not mk_stroke.none) and mk_stroke.width or 0.75
                local msz = tonumber(mk.size) or 6
                for _, p in ipairs(pts) do
                  out[#out + 1] = render_marker_svg(p.x, p.y, mk_sym, msz, mk_fill, sc, sw)
                end
              end
            end
          end
        end
      end

    elseif is_scatter_plot(pt) then
      local x_ax = horiz_ax
      local y_ax = vert_ax
      if x_ax and y_ax and ax_scales[x_ax.axId] and ax_scales[y_ax.axId] then
        local ss = plot.scatterStyle or "lineMarker"
        for _, ser in ipairs(sers) do
          global_ser_idx = global_ser_idx + 1
          local sidx = (tonumber(ser.idx) or (global_ser_idx - 1)) + 1
          local fallback_col = palette_color(sidx, protocol, deps)
          local ln = resolve_line_style(ser.spPr and ser.spPr.ln, fallback_col, 1.8, protocol, deps)
          if ss == "marker" or ss == "none" then ln.none = true end
          local is_smooth = bool_flag(ser.smooth, (ss == "smooth" or ss == "smoothMarker"))
          local xvs = type(ser.xVals) == "table" and ser.xVals or {}
          local yvs = type(ser.yVals) == "table" and ser.yVals or {}
          local bszs = type(ser.bubbleSizes) == "table" and ser.bubbleSizes or {}
          local n = math.min(#xvs, #yvs)
          local pts = {}
          for i = 1, n do
            local xv = tonumber(xvs[i])
            local yv = tonumber(yvs[i])
            if xv and yv then
              pts[#pts + 1] = {
                x = val_to_x(x_ax.axId, xv),
                y = val_to_y(y_ax.axId, yv),
                bsz = tonumber(bszs[i]),
              }
            end
          end
          if #pts >= 2 and not ln.none and pt == "scatterChart" then
            local path_d = is_smooth and build_smooth_path(pts) or build_linear_path(pts)
            local da = ln.dash and (' stroke-dasharray="' .. ln.dash .. '"') or ""
            out[#out + 1] = string.format(
              '<path d="%s" fill="none" stroke="%s" stroke-width="%s" stroke-linecap="round" stroke-linejoin="round"%s/>',
              path_d, esc(ln.color), fmt(ln.width), da
            )
          end
          local mk = type(ser.marker) == "table" and ser.marker or {}
          local mk_sym = mk.symbol
          if not mk_sym then
            if ss == "line" or ss == "smooth" then mk_sym = "none" else mk_sym = "circle" end
          end
          if mk_sym ~= "none" then
            local mk_fill = (mk.spPr and resolve_fill_hex(mk.spPr.fill, protocol, deps))
              or (ser.spPr and resolve_fill_hex(ser.spPr.fill, protocol, deps))
              or ln.color or fallback_col
            local mk_stroke = mk.spPr and mk.spPr.ln and resolve_line_style(mk.spPr.ln, mk_fill, 0.75, protocol, deps)
            local sc = (mk_stroke and not mk_stroke.none) and mk_stroke.color or mk_fill
            local sw = (mk_stroke and not mk_stroke.none) and mk_stroke.width or 0.75
            local msz = tonumber(mk.size) or 6
            for _, p in ipairs(pts) do
              local sz = (pt == "bubbleChart" and p.bsz) and math.max(4, math.min(28, math.sqrt(math.abs(p.bsz)) * 3)) or msz
              out[#out + 1] = render_marker_svg(p.x, p.y, mk_sym, sz, mk_fill, sc, sw)
            end
          end
        end
      end
    end
  end

  -- 4) Draw Axis Spines, Tick Labels & Axis Titles (above series)
  for _, ax in ipairs(axes) do
    if not bool_flag(ax.delete, false) then
      local pos = ax.axPos or "l"
      local sc = ax_scales[ax.axId]
      local is_cat = (ax.axisType == "catAx" or ax.axisType == "dateAx")
      local ax_ln = ax.spPr and ax.spPr.ln
      local draw_spine = false
      local spine_col, spine_w = "#BFBFBF", 0.75
      if type(ax_ln) == "table" then
        local ls = resolve_line_style(ax_ln, "#BFBFBF", 0.75, protocol, deps)
        if not ls.none then
          draw_spine = true
          spine_col, spine_w = ls.color, ls.width
        end
      elseif is_cat then
        draw_spine = true
      end

      if draw_spine then
        if pos == "b" then
          out[#out + 1] = string.format('<line x1="%s" y1="%s" x2="%s" y2="%s" stroke="%s" stroke-width="%s"/>',
            fmt(pbox.x), fmt(pbox.y + pbox.h), fmt(pbox.x + pbox.w), fmt(pbox.y + pbox.h), esc(spine_col), fmt(spine_w))
        elseif pos == "t" then
          out[#out + 1] = string.format('<line x1="%s" y1="%s" x2="%s" y2="%s" stroke="%s" stroke-width="%s"/>',
            fmt(pbox.x), fmt(pbox.y), fmt(pbox.x + pbox.w), fmt(pbox.y), esc(spine_col), fmt(spine_w))
        elseif pos == "l" then
          out[#out + 1] = string.format('<line x1="%s" y1="%s" x2="%s" y2="%s" stroke="%s" stroke-width="%s"/>',
            fmt(pbox.x), fmt(pbox.y), fmt(pbox.x), fmt(pbox.y + pbox.h), esc(spine_col), fmt(spine_w))
        elseif pos == "r" then
          out[#out + 1] = string.format('<line x1="%s" y1="%s" x2="%s" y2="%s" stroke="%s" stroke-width="%s"/>',
            fmt(pbox.x + pbox.w), fmt(pbox.y), fmt(pbox.x + pbox.w), fmt(pbox.y + pbox.h), esc(spine_col), fmt(spine_w))
        end
      end

      local lbl_fs = (ax.txPr and tonumber(ax.txPr.sz100)) and (tonumber(ax.txPr.sz100) / 100) or fs
      local lbl_col = (ax.txPr and ax.txPr.fill and resolve_fill_hex(ax.txPr.fill, protocol, deps)) or text_col

      if ax.tickLblPos ~= "none" and sc then
        if is_cat and sc.cats then
          local n_cat = #sc.cats
          local rev = (ax.orientation == "maxMin")
          for i = 1, n_cat do
            local label = sc.cats[i] or tostring(i)
            if pos == "b" or pos == "t" then
              local c_idx = rev and (n_cat - i) or (i - 1)
              local tx = pbox.x + (c_idx + 0.5) * (pbox.w / n_cat)
              local ty = (pos == "b") and (pbox.y + pbox.h + lbl_fs * 1.35) or (pbox.y - 5)
              out[#out + 1] = string.format(
                '<text x="%s" y="%s" text-anchor="middle" font-family="%s" font-size="%s" fill="%s">%s</text>',
                fmt(tx), fmt(ty), esc(font_family), fmt(lbl_fs), esc(lbl_col), esc(label)
              )
            elseif pos == "l" or pos == "r" then
              -- Horizontal bar chart: minMax places category 1 at BOTTOM
              local c_idx = rev and (i - 1) or (n_cat - i)
              local ty = pbox.y + (c_idx + 0.5) * (pbox.h / n_cat)
              local tx = (pos == "l") and (pbox.x - 6) or (pbox.x + pbox.w + 6)
              local anchor = (pos == "l") and "end" or "start"
              out[#out + 1] = string.format(
                '<text x="%s" y="%s" text-anchor="%s" dominant-baseline="central" font-family="%s" font-size="%s" fill="%s">%s</text>',
                fmt(tx), fmt(ty), anchor, esc(font_family), fmt(lbl_fs), esc(lbl_col), esc(label)
              )
            end
          end
        elseif sc.ticks then
          for _, tv in ipairs(sc.ticks) do
            local label = format_num(tv, ax.numFmt)
            if pos == "l" or pos == "r" then
              local ty = val_to_y(ax.axId, tv)
              local tx = (pos == "l") and (pbox.x - 8) or (pbox.x + pbox.w + 8)
              local anchor = (pos == "l") and "end" or "start"
              out[#out + 1] = string.format(
                '<text x="%s" y="%s" text-anchor="%s" dominant-baseline="central" font-family="%s" font-size="%s" fill="%s">%s</text>',
                fmt(tx), fmt(ty), anchor, esc(font_family), fmt(lbl_fs), esc(lbl_col), esc(label)
              )
            elseif pos == "b" or pos == "t" then
              local tx = val_to_x(ax.axId, tv)
              local ty = (pos == "b") and (pbox.y + pbox.h + lbl_fs * 1.5) or (pbox.y - 5)
              out[#out + 1] = string.format(
                '<text x="%s" y="%s" text-anchor="middle" font-family="%s" font-size="%s" fill="%s">%s</text>',
                fmt(tx), fmt(ty), esc(font_family), fmt(lbl_fs), esc(lbl_col), esc(label)
              )
            end
          end
        end
      end

      -- Axis title (with rotation support, e.g. rot="-5400000" => -90deg)
      if type(ax.title) == "table" and type(ax.title.text) == "string" and ax.title.text ~= "" then
        local tfs = (tonumber(ax.title.sz100) and tonumber(ax.title.sz100) / 100) or fs
        local tcol = (ax.title.fill and resolve_fill_hex(ax.title.fill, protocol, deps)) or text_col
        local twt = bool_flag(ax.title.bold, false) and "700" or "400"
        local rot_deg = tonumber(ax.title.rot) and (tonumber(ax.title.rot) / 60000) or nil
        if pos == "l" then
          local tx = (pbox.left_title_x or 14)
          local ty = pbox.y + pbox.h / 2
          local deg = rot_deg or -90
          out[#out + 1] = string.format(
            '<text x="%s" y="%s" text-anchor="middle" dominant-baseline="central" font-family="%s" font-size="%s" font-weight="%s" fill="%s" transform="rotate(%s %s %s)">%s</text>',
            fmt(tx), fmt(ty), esc(font_family), fmt(tfs), twt, esc(tcol), fmt(deg), fmt(tx), fmt(ty), esc(ax.title.text)
          )
        elseif pos == "r" then
          local tx = (pbox.right_title_x or (pbox.x + pbox.w + 34))
          local ty = pbox.y + pbox.h / 2
          local deg = rot_deg or -90
          out[#out + 1] = string.format(
            '<text x="%s" y="%s" text-anchor="middle" dominant-baseline="central" font-family="%s" font-size="%s" font-weight="%s" fill="%s" transform="rotate(%s %s %s)">%s</text>',
            fmt(tx), fmt(ty), esc(font_family), fmt(tfs), twt, esc(tcol), fmt(deg), fmt(tx), fmt(ty), esc(ax.title.text)
          )
        elseif pos == "b" then
          local tx = pbox.x + pbox.w / 2
          local ty = pbox.y + pbox.h + lbl_fs * 2.5
          out[#out + 1] = string.format(
            '<text x="%s" y="%s" text-anchor="middle" font-family="%s" font-size="%s" font-weight="%s" fill="%s">%s</text>',
            fmt(tx), fmt(ty), esc(font_family), fmt(tfs), twt, esc(tcol), esc(ax.title.text)
          )
        end
      end
    end
  end

  return table.concat(out)
end

-- Main entry: render a single captured chart DrawingSource (kind == "chart") as EPUB3 inline SVG
function M.render_chart_svg(did, d, protocol, deps)
  local W = emu_pt(d.cx) or 425.2
  local H = emu_pt(d.cy) or 204.1
  if W < 60 then W = 320 end
  if H < 50 then H = 180 end

  local base_fs = (d.chartTxPr and tonumber(d.chartTxPr.sz100)) and (tonumber(d.chartTxPr.sz100) / 100) or 9.0
  local text_col = (d.chartTxPr and d.chartTxPr.fill and resolve_fill_hex(d.chartTxPr.fill, protocol, deps)) or "#595959"
  local font_family = "'PingFang SC','Microsoft YaHei','Segoe UI','Helvetica Neue',Arial,sans-serif"

  local out = {}

  -- 1) Outer chartSpace background & border
  local bg_col, bg_none = "#FFFFFF", false
  local bdr_col, bdr_w, bdr_none = "#D9D9D9", 0.75, false
  if type(d.chartSpPr) == "table" then
    local fc, fn = resolve_fill_hex(d.chartSpPr.fill, protocol, deps)
    if fn then bg_none = true elseif fc then bg_col = fc end
    if type(d.chartSpPr.ln) == "table" then
      local ls = resolve_line_style(d.chartSpPr.ln, "#D9D9D9", 0.75, protocol, deps)
      bdr_none = ls.none
      if not ls.none then bdr_col, bdr_w = ls.color, ls.width end
    end
  end
  local rx_attr = bool_flag(d.roundedCorners, false) and ' rx="6" ry="6"' or ""
  out[#out + 1] = string.format(
    '<rect x="0.5" y="0.5" width="%s" height="%s" fill="%s" stroke="%s" stroke-width="%s"%s/>',
    fmt(W - 1), fmt(H - 1),
    esc(bg_none and "none" or bg_col),
    esc(bdr_none and "none" or bdr_col),
    fmt(bdr_none and 0 or bdr_w),
    rx_attr
  )

  -- 2) Chart title
  local top_y = 10
  local title_txt = type(d.title) == "table" and type(d.title.text) == "string" and d.title.text or ""
  if title_txt ~= "" and not bool_flag(d.autoTitleDeleted, false) then
    local tfs = (tonumber(d.title.sz100) and tonumber(d.title.sz100) / 100) or 14.0
    local tcol = (d.title.fill and resolve_fill_hex(d.title.fill, protocol, deps)) or "#262626"
    local twt = bool_flag(d.title.bold, false) and "700" or "400"
    local ty = top_y + tfs * 0.95
    out[#out + 1] = string.format(
      '<text x="%s" y="%s" text-anchor="middle" font-family="%s" font-size="%s" font-weight="%s" fill="%s">%s</text>',
      fmt(W / 2), fmt(ty), esc(font_family), fmt(tfs), twt, esc(tcol), esc(title_txt)
    )
    if not bool_flag(d.title.overlay, false) then
      top_y = ty + 12
    end
  end

  local plots = type(d.plots) == "table" and d.plots or {}
  local axes = type(d.axes) == "table" and d.axes or {}

  -- Fallback placeholder if no plots were parsed
  if #plots == 0 then
    out[#out + 1] = string.format(
      '<text x="%s" y="%s" text-anchor="middle" font-family="%s" font-size="10" fill="#777777">[CHART]</text>',
      fmt(W / 2), fmt(H / 2), esc(font_family)
    )
    return string.format(
      '<svg xmlns="http://www.w3.org/2000/svg" class="docx-drawing-svg docx-chart-svg" viewBox="0 0 %s %s" style="width:%spt;height:auto;max-width:100%%;display:inline-block;vertical-align:middle;">%s</svg>',
      fmt(W), fmt(H), fmt(W), table.concat(out)
    )
  end

  -- 3) Legend metrics
  local legend_items = {}
  local legend_pos = nil
  local legend_fs = base_fs
  if type(d.legend) == "table" then
    legend_pos = d.legend.pos or "b"
    if legend_pos == "tr" then legend_pos = "r" end
    legend_fs = (d.legend.txPr and tonumber(d.legend.txPr.sz100)) and (tonumber(d.legend.txPr.sz100) / 100) or base_fs
    legend_items = collect_legend_items(d, protocol, deps)
  end

  local bot_y = H - 8
  local left_x = 12
  local right_x = W - 12
  local legend_box = nil

  if #legend_items > 0 and legend_pos then
    if legend_pos == "b" then
      local lh = legend_fs + 10
      legend_box = { x = 12, y = H - lh - 4, w = W - 24, h = lh }
      bot_y = legend_box.y - 4
    elseif legend_pos == "t" then
      local lh = legend_fs + 8
      legend_box = { x = 12, y = top_y, w = W - 24, h = lh }
      top_y = top_y + lh + 4
    elseif legend_pos == "r" then
      local max_lw = 0
      for _, it in ipairs(legend_items) do
        local tw = est_text_width(it.label, legend_fs) + 18
        if tw > max_lw then max_lw = tw end
      end
      local lw = math.min(W * 0.28, math.max(54, max_lw + 10))
      legend_box = { x = W - lw - 6, y = top_y, w = lw, h = math.max(20, bot_y - top_y) }
      right_x = legend_box.x - 8
    elseif legend_pos == "l" then
      local max_lw = 0
      for _, it in ipairs(legend_items) do
        local tw = est_text_width(it.label, legend_fs) + 18
        if tw > max_lw then max_lw = tw end
      end
      local lw = math.min(W * 0.28, math.max(54, max_lw + 10))
      legend_box = { x = 10, y = top_y, w = lw, h = math.max(20, bot_y - top_y) }
      left_x = legend_box.x + lw + 8
    end
  end

  -- 4) Dispatch circular vs cartesian layout
  if #plots == 1 and is_circular_plot(plots[1].plotType) then
    local pbox = {
      x = left_x,
      y = top_y,
      w = math.max(40, right_x - left_x),
      h = math.max(40, bot_y - top_y),
    }
    -- Center pie slightly nicely within available area
    out[#out + 1] = render_circular_chart(plots[1], pbox, base_fs, text_col, font_family, protocol, deps)
  else
    -- Index axes & compute data ranges per axisId
    local axes_by_id = {}
    for _, ax in ipairs(axes) do
      if ax.axId then axes_by_id[ax.axId] = ax end
    end

    local ax_mins = {}
    local ax_maxs = {}
    local ax_cats = {}

    local function push_val(aid, v)
      if not aid or v == nil or v ~= v then return end
      if ax_mins[aid] == nil or v < ax_mins[aid] then ax_mins[aid] = v end
      if ax_maxs[aid] == nil or v > ax_maxs[aid] then ax_maxs[aid] = v end
    end

    for _, plot in ipairs(plots) do
      local pt = plot.plotType or ""
      local sers = type(plot.series) == "table" and plot.series or {}
      local ax_ids = type(plot.axIds) == "table" and plot.axIds or {}
      local horiz_ax, vert_ax = nil, nil
      for _, aid in ipairs(ax_ids) do
        local ax = axes_by_id[aid]
        if ax then
          if ax.axPos == "b" or ax.axPos == "t" then horiz_ax = ax
          elseif ax.axPos == "l" or ax.axPos == "r" then vert_ax = ax end
        end
      end

      if is_scatter_plot(pt) then
        local xid = horiz_ax and horiz_ax.axId
        local yid = vert_ax and vert_ax.axId
        for _, ser in ipairs(sers) do
          for _, xv in ipairs(type(ser.xVals) == "table" and ser.xVals or {}) do push_val(xid, tonumber(xv)) end
          for _, yv in ipairs(type(ser.yVals) == "table" and ser.yVals or {}) do push_val(yid, tonumber(yv)) end
        end
      else
        local is_horiz = (is_bar_plot(pt) and plot.barDir == "bar")
        local val_ax = is_horiz and horiz_ax or vert_ax
        local cat_ax = is_horiz and vert_ax or horiz_ax
        local vid = val_ax and val_ax.axId
        local cid = cat_ax and cat_ax.axId

        -- Collect categories (first non-empty series cats)
        if cid and not ax_cats[cid] then
          for _, ser in ipairs(sers) do
            if type(ser.cats) == "table" and #ser.cats > 0 then
              ax_cats[cid] = ser.cats
              break
            end
          end
        end

        local grouping = plot.grouping or "clustered"
        if grouping == "percentStacked" then
          push_val(vid, 0)
          push_val(vid, 1)
        elseif grouping == "stacked" then
          local n_cat = 0
          for _, s in ipairs(sers) do
            local n = type(s.vals) == "table" and #s.vals or 0
            if n > n_cat then n_cat = n end
          end
          for c = 1, n_cat do
            local psum, nsum = 0, 0
            for _, s in ipairs(sers) do
              local v = tonumber(s.vals and s.vals[c]) or 0
              if v >= 0 then psum = psum + v else nsum = nsum + v end
            end
            push_val(vid, psum)
            push_val(vid, nsum)
          end
        else
          for _, ser in ipairs(sers) do
            for _, rv in ipairs(type(ser.vals) == "table" and ser.vals or {}) do
              push_val(vid, tonumber(rv))
            end
          end
        end
      end
    end

    -- Build scales for every axis
    local ax_scales = {}
    for _, ax in ipairs(axes) do
      if ax.axisType == "catAx" or ax.axisType == "dateAx" then
        local cats = ax_cats[ax.axId] or {}
        if #cats == 0 then
          -- Fallback from any other catAx
          for _, c in pairs(ax_cats) do cats = c; break end
        end
        ax_scales[ax.axId] = { cats = cats }
      else
        ax_scales[ax.axId] = compute_axis_scale(ax_mins[ax.axId], ax_maxs[ax.axId], ax)
      end
    end

    -- Measure axis margins around plotBox
    local pad_l, pad_r, pad_t, pad_b = 10, 14, 4, 8
    local left_title_x, right_title_x = nil, nil

    for _, ax in ipairs(axes) do
      if not bool_flag(ax.delete, false) then
        local pos = ax.axPos or "l"
        local sc = ax_scales[ax.axId]
        local lbl_fs = (ax.txPr and tonumber(ax.txPr.sz100)) and (tonumber(ax.txPr.sz100) / 100) or base_fs
        local has_title = type(ax.title) == "table" and type(ax.title.text) == "string" and ax.title.text ~= ""
        local tfs = has_title and (tonumber(ax.title.sz100) and tonumber(ax.title.sz100) / 100 or base_fs) or 0

        local max_lw = 0
        if ax.tickLblPos ~= "none" and sc then
          if sc.cats then
            for _, c in ipairs(sc.cats) do
              local w = est_text_width(c, lbl_fs)
              if w > max_lw then max_lw = w end
            end
          elseif sc.ticks then
            for _, tv in ipairs(sc.ticks) do
              local w = est_text_width(format_num(tv, ax.numFmt), lbl_fs)
              if w > max_lw then max_lw = w end
            end
          end
        end

        if pos == "l" then
          local need = max_lw + 10
          if has_title then
            left_title_x = left_x + tfs * 0.65
            need = need + tfs + 8
          end
          if need > pad_l then pad_l = need end
        elseif pos == "r" then
          local need = max_lw + 10
          if has_title then
            need = need + tfs + 8
            right_title_x = right_x - tfs * 0.65
          end
          if need > pad_r then pad_r = need end
        elseif pos == "b" then
          local need = lbl_fs * 1.85 + (has_title and (tfs + 6) or 0)
          if need > pad_b then pad_b = need end
        elseif pos == "t" then
          local need = lbl_fs * 1.6 + (has_title and (tfs + 6) or 0)
          if need > pad_t then pad_t = need end
        end
      end
    end

    local pbox = {
      x = left_x + pad_l,
      y = top_y + pad_t,
      w = math.max(40, (right_x - pad_r) - (left_x + pad_l)),
      h = math.max(30, (bot_y - pad_b) - (top_y + pad_t)),
      left_title_x = left_title_x,
      right_title_x = right_title_x,
    }

    out[#out + 1] = render_cartesian_charts(d, pbox, axes_by_id, ax_scales, base_fs, text_col, font_family, protocol, deps)
  end

  -- 5) Render Legend
  if legend_box and #legend_items > 0 then
    local lcol = (d.legend and d.legend.txPr and d.legend.txPr.fill and resolve_fill_hex(d.legend.txPr.fill, protocol, deps)) or text_col
    out[#out + 1] = render_legend_svg(legend_items, legend_pos, legend_box, legend_fs, lcol, font_family)
  end

  -- Describe cached series without adding visible labels or guessing trends.
  local details, kinds = {}, {}
  for _, plot in ipairs(plots) do
    local kind = plot.plotType or ""
    kinds[#kinds+1] = kind
    for _, ser in ipairs(plot.series or {}) do
      local parts = { kind }
      for _, aid in ipairs(plot.axIds or {}) do
        for _, ax in ipairs(axes) do
          if ax.axId == aid then
            local name = type(ax.title) == "table" and ax.title.text or ""
            parts[#parts+1] = (ax.axPos or "") .. (name ~= "" and " " .. name or "")
          end
        end
      end
      if ser.name and ser.name ~= "" then parts[#parts+1] = ser.name end
      local xs, ys = ser.cats, ser.vals
      if is_scatter_plot(kind) then xs, ys = ser.xVals, ser.yVals end
      for index, value in ipairs(ys or {}) do
        parts[#parts+1] = tostring((xs or {})[index] or "") .. " = " .. tostring(value)
      end
      details[#details+1] = table.concat(parts, ", ")
    end
  end
  local label = title_txt ~= "" and title_txt or table.concat(kinds, ", ")
  local alternative = "<title>" .. esc(label) .. "</title><desc>" .. esc(table.concat(details, "; ")) .. "</desc>"
  local svg = string.format(
    '<svg role="img" xmlns="http://www.w3.org/2000/svg" class="docx-drawing-svg docx-chart-svg" viewBox="0 0 %s %s" style="width:%spt;height:auto;max-width:100%%;display:inline-block;vertical-align:middle;">%s</svg>',
    fmt(W), fmt(H), fmt(W), alternative .. table.concat(out)
  )
  return svg
end

return M
