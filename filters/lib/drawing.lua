-- pandoc-plus · filters/lib/drawing.lua
-- DrawingML images (crop/rotate/flip/wrap/border), shapes, connectors,
-- groups, canvases, SmartArt, WordArt, textboxes (incl. linked), and VML.

local M = {}

local EMU_PER_PT = 12700

local VML_COLORS = {
  black = "000000", silver = "C0C0C0", gray = "808080", grey = "808080",
  white = "FFFFFF", maroon = "800000", red = "FF0000", purple = "800080",
  fuchsia = "FF00FF", green = "008000", lime = "00FF00", olive = "808000",
  yellow = "FFFF00", navy = "000080", blue = "0000FF", teal = "008080",
  aqua = "00FFFF", orange = "FFA500",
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

local function has_class(el, cls)
  if not el or not el.classes then return false end
  for i = 1, #el.classes do
    if el.classes[i] == cls then return true end
  end
  return false
end

local function page_text_width_pt(protocol)
  local pl = type(protocol) == "table" and (protocol["page-layout"] or protocol.pageLayout)
  if type(pl) == "table" then
    local w = tonumber(pl.pgW)
    local ml = tonumber(pl.marLeft) or 1440
    local mr = tonumber(pl.marRight) or 1440
    if w and w > (ml + mr) then
      return (w - ml - mr) / 20
    end
  end
  return 451.3
end

local function parse_pt_css(s)
  if type(s) ~= "string" then return nil end
  s = s:lower():gsub("%s+", "")
  local n = s:match("^([%-%.%d]+)pt$")
  if n then return tonumber(n) end
  n = s:match("^([%-%.%d]+)in$")
  if n then return tonumber(n) * 72 end
  n = s:match("^([%-%.%d]+)cm$")
  if n then return tonumber(n) * 28.3464567 end
  n = s:match("^([%-%.%d]+)mm$")
  if n then return tonumber(n) * 2.83464567 end
  n = s:match("^([%-%.%d]+)px$")
  if n then return tonumber(n) * 0.75 end
  n = s:match("^([%-%.%d]+)$")
  if n then return tonumber(n) end
  return nil
end

local function resolve_vml_color(raw, theme_mod)
  if type(raw) ~= "string" or raw == "" then return nil end
  local low = raw:lower():gsub("%s+", "")
  if VML_COLORS[low] then return VML_COLORS[low] end
  if theme_mod and theme_mod.normalize_hex then
    return theme_mod.normalize_hex(raw)
  end
  return nil
end

local function resolve_dml_color(c, protocol, deps)
  if type(c) ~= "table" then return nil end
  local theme_mod = deps and deps.theme
  local hex = nil
  local kind = c.kind
  if kind == "srgb" or kind == "sys" then
    hex = theme_mod and theme_mod.normalize_hex(c.val)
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
    -- Fallback lookup directly in color-scheme if resolve_theme_color missed alias
    if not hex and type(th) == "table" and type(th["color-scheme"]) == "table" then
      local alias = { tx1 = "dk1", bg1 = "lt1", tx2 = "dk2", bg2 = "lt2" }
      local want = alias[slot] or slot
      for _, entry in ipairs(th["color-scheme"]) do
        if entry.slot == want then
          hex = theme_mod.normalize_hex(entry.srgb or entry.lastClr)
          break
        end
      end
    end
  end
  if not hex then return nil end
  local op = 1.0
  if c.alpha and tonumber(c.alpha) then
    op = math.max(0, math.min(1, tonumber(c.alpha) / 100000))
  end
  return { hex = hex:upper(), css = "#" .. hex:upper(), opacity = op }
end

local function make_svg_ctx(prefix)
  local ctx = { prefix = prefix, defs = {}, n = 0 }
  function ctx:next_id(kind)
    self.n = self.n + 1
    return self.prefix .. "-" .. kind .. "-" .. self.n
  end
  function ctx:add_grad(grad, protocol, deps)
    local id = self:next_id("grad")
    local ang = tonumber(grad.ang)
    local deg = ang and (ang / 60000) or 90
    local rad = math.rad(deg)
    local dx = math.cos(rad)
    local dy = math.sin(rad)
    local x1 = 50 - 50 * dx
    local y1 = 50 - 50 * dy
    local x2 = 50 + 50 * dx
    local y2 = 50 + 50 * dy
    local stops_svg = {}
    for _, st in ipairs(grad.stops or {}) do
      local pos = (tonumber(st.pos) or 0) / 1000
      local clr = resolve_dml_color(st.color, protocol, deps) or { css = "#000000", opacity = 1 }
      local op_attr = clr.opacity < 0.999 and string.format(' stop-opacity="%s"', fmt(clr.opacity)) or ""
      stops_svg[#stops_svg + 1] = string.format('<stop offset="%s%%" stop-color="%s"%s/>', fmt(pos), clr.css, op_attr)
    end
    self.defs[#self.defs + 1] = string.format(
      '<linearGradient id="%s" x1="%s%%" y1="%s%%" x2="%s%%" y2="%s%%">%s</linearGradient>',
      id, fmt(x1), fmt(y1), fmt(x2), fmt(y2), table.concat(stops_svg)
    )
    return id
  end
  function ctx:add_pattern(patt, protocol, deps)
    local id = self:next_id("pat")
    local fg = resolve_dml_color(patt.fgColor, protocol, deps) or { css = "#C00000", opacity = 1 }
    local bg = resolve_dml_color(patt.bgColor, protocol, deps)
    local bg_rect = bg and string.format('<rect width="8" height="8" fill="%s"/>', bg.css) or ""
    local prst = tostring(patt.prst or "dkDnDiag"):lower()
    local line_d
    if prst:find("updiag") then
      line_d = "M-2,2 l4,-4 M0,8 l8,-8 M6,10 l4,-4"
    elseif prst:find("horz") then
      line_d = "M0,4 L8,4"
    elseif prst:find("vert") then
      line_d = "M4,0 L4,8"
    else
      -- dkDnDiag / ltDnDiag / dnDiag
      line_d = "M-2,6 l4,4 M0,0 l8,8 M6,-2 l4,4"
    end
    self.defs[#self.defs + 1] = string.format(
      '<pattern id="%s" width="8" height="8" patternUnits="userSpaceOnUse">%s<path d="%s" stroke="%s" stroke-width="2.4"/></pattern>',
      id, bg_rect, line_d, fg.css
    )
    return id
  end
  function ctx:add_shadow(shdw, protocol, deps)
    if type(shdw) ~= "table" then return nil end
    local id = self:next_id("shdw")
    local blur = (emu_pt(shdw.blurRad) or 3) * 0.5
    local dist = emu_pt(shdw.dist) or 2
    local dir_deg = (tonumber(shdw.dir) or 2700000) / 60000
    local dx = dist * math.cos(math.rad(dir_deg))
    local dy = dist * math.sin(math.rad(dir_deg))
    local clr = resolve_dml_color(shdw.color, protocol, deps) or { css = "#000000", opacity = 0.4 }
    self.defs[#self.defs + 1] = string.format(
      '<filter id="%s" x="-35%%" y="-35%%" width="170%%" height="170%%"><feDropShadow dx="%s" dy="%s" stdDeviation="%s" flood-color="%s" flood-opacity="%s"/></filter>',
      id, fmt(dx), fmt(dy), fmt(blur), clr.css, fmt(clr.opacity)
    )
    return id
  end
  function ctx:add_marker(end_tbl, is_head, color_css, stroke_w)
    if type(end_tbl) ~= "table" then return nil end
    local etype = tostring(end_tbl["type"] or "none"):lower()
    if etype == "none" or etype == "" then return nil end
    local id = self:next_id(is_head and "mh" or "mt")
    local mw = 5.5
    local mh = 5.5
    local body, refx, refy
    if etype == "oval" then
      refx, refy = 5, 5
      body = string.format('<circle cx="5" cy="5" r="3.4" fill="%s"/>', color_css)
      mw, mh = 5, 5
      self.defs[#self.defs + 1] = string.format(
        '<marker id="%s" viewBox="0 0 10 10" refX="%s" refY="%s" markerWidth="%s" markerHeight="%s" orient="auto" markerUnits="strokeWidth">%s</marker>',
        id, refx, refy, mw, mh, body
      )
      return id
    elseif etype == "stealth" then
      refx, refy = is_head and 1.5 or 8.5, 4
      if is_head then
        body = string.format('<polygon points="0,4 10,0 7.5,4 10,8" fill="%s"/>', color_css)
      else
        body = string.format('<polygon points="10,4 0,0 2.5,4 0,8" fill="%s"/>', color_css)
      end
    elseif etype == "diamond" then
      refx, refy = 5, 4
      body = string.format('<polygon points="5,0 10,4 5,8 0,4" fill="%s"/>', color_css)
    else
      -- triangle / arrow
      refx, refy = is_head and 1 or 9, 4
      if is_head then
        body = string.format('<polygon points="0,4 10,0 10,8" fill="%s"/>', color_css)
      else
        body = string.format('<polygon points="10,4 0,0 0,8" fill="%s"/>', color_css)
      end
    end
    self.defs[#self.defs + 1] = string.format(
      '<marker id="%s" viewBox="0 0 10 8" refX="%s" refY="%s" markerWidth="%s" markerHeight="%s" orient="auto" markerUnits="strokeWidth">%s</marker>',
      id, refx, refy, mw, mh, body
    )
    return id
  end
  return ctx
end

local function fill_attr(fill_tbl, svg_ctx, protocol, deps, default_fill)
  if type(fill_tbl) ~= "table" then
    return default_fill or "none", nil
  end
  local ftype = fill_tbl["type"]
  if ftype == "none" then
    return "none", nil
  elseif ftype == "solid" then
    local c = resolve_dml_color(fill_tbl.color, protocol, deps)
    if not c then return default_fill or "none", nil end
    return c.css, (c.opacity < 0.999 and fmt(c.opacity) or nil)
  elseif ftype == "gradient" then
    local gid = svg_ctx:add_grad(fill_tbl, protocol, deps)
    return "url(#" .. gid .. ")", nil
  elseif ftype == "pattern" then
    local pid = svg_ctx:add_pattern(fill_tbl, protocol, deps)
    return "url(#" .. pid .. ")", nil
  end
  return default_fill or "none", nil
end

local function dash_array_for(prst_dash, sw)
  if not prst_dash then return nil end
  local d = tostring(prst_dash):lower()
  if d == "solid" then return nil end
  if d == "sysdot" or d == "dot" then
    return fmt(sw * 1.1) .. " " .. fmt(sw * 1.8)
  elseif d == "dash" or d == "lgdash" or d == "sysdash" then
    return fmt(sw * 4.0) .. " " .. fmt(sw * 2.5)
  elseif d == "dashdot" or d == "sysdashdot" then
    return fmt(sw * 4.0) .. " " .. fmt(sw * 2.0) .. " " .. fmt(sw * 1.1) .. " " .. fmt(sw * 2.0)
  end
  return fmt(sw * 3.5) .. " " .. fmt(sw * 2.5)
end

local function stroke_info(ln_tbl, svg_ctx, protocol, deps, default_w)
  if type(ln_tbl) ~= "table" then
    return { none = true }
  end
  if type(ln_tbl.fill) == "table" and ln_tbl.fill["type"] == "none" then
    return { none = true }
  end
  local sw = emu_pt(ln_tbl.w) or default_w or 1.0
  local col = "#404040"
  local op = nil
  if type(ln_tbl.fill) == "table" and ln_tbl.fill["type"] == "solid" then
    local c = resolve_dml_color(ln_tbl.fill.color, protocol, deps)
    if c then
      col = c.css
      if c.opacity < 0.999 then op = fmt(c.opacity) end
    end
  end
  local dash = dash_array_for(ln_tbl.prstDash, sw)
  local mh = svg_ctx:add_marker(ln_tbl.headEnd, true, col, sw)
  local mt = svg_ctx:add_marker(ln_tbl.tailEnd, false, col, sw)
  return {
    none = false,
    w = sw,
    color = col,
    opacity = op,
    dash = dash,
    cmpd = ln_tbl.cmpd,
    head = mh,
    tail = mt,
  }
end

local function preset_geom_svg(prst, w, h, xfrm)
  local p = tostring(prst or "rect")
  local flip_h = xfrm and (xfrm.flipH == "1" or xfrm.flipH == "true")
  local flip_v = xfrm and (xfrm.flipV == "1" or xfrm.flipV == "true")
  local function pt(x, y)
    if flip_h then x = w - x end
    if flip_v then y = h - y end
    return fmt(x) .. "," .. fmt(y)
  end

  if p == "ellipse" then
    return string.format('<ellipse cx="%s" cy="%s" rx="%s" ry="%s"', fmt(w / 2), fmt(h / 2), fmt(w / 2), fmt(h / 2)), true
  elseif p == "roundRect" then
    local r = math.min(w, h) * 0.16667
    return string.format('<rect x="0" y="0" width="%s" height="%s" rx="%s" ry="%s"', fmt(w), fmt(h), fmt(r), fmt(r)), true
  elseif p == "flowChartTerminator" then
    local rx = math.min(w * 0.22, h * 0.5)
    local ry = h * 0.5
    local d = string.format("M %s,%s L %s,%s A %s,%s 0 0 1 %s,%s L %s,%s A %s,%s 0 0 1 %s,%s Z",
      fmt(rx), "0", fmt(w - rx), "0", fmt(rx), fmt(ry), fmt(w - rx), fmt(h),
      fmt(rx), fmt(h), fmt(rx), fmt(ry), fmt(rx), "0")
    return string.format('<path d="%s"', d), true
  elseif p == "triangle" then
    local d = string.format("M %s L %s L %s Z", pt(w / 2, 0), pt(w, h), pt(0, h))
    return string.format('<path d="%s"', d), true
  elseif p == "star5" then
    local cx, cy = w / 2, h / 2
    local rx, ry = w / 2, h / 2
    local ir = 0.381966
    local pts = {}
    for k = 0, 9 do
      local ang = math.rad(-90 + k * 36)
      local rad_f = (k % 2 == 0) and 1.0 or ir
      pts[#pts + 1] = fmt(cx + rx * rad_f * math.cos(ang)) .. "," .. fmt(cy + ry * rad_f * math.sin(ang))
    end
    return string.format('<polygon points="%s"', table.concat(pts, " ")), true
  elseif p == "rightArrow" then
    local hw = math.min(w * 0.42, h * 0.52)
    local d = string.format("M %s L %s L %s L %s L %s L %s L %s Z",
      pt(0, h * 0.25), pt(w - hw, h * 0.25), pt(w - hw, 0),
      pt(w, h * 0.5), pt(w - hw, h), pt(w - hw, h * 0.75), pt(0, h * 0.75))
    return string.format('<path d="%s"', d), true
  elseif p == "leftRightArrow" then
    local hw = math.min(w * 0.28, h * 0.55)
    local d = string.format("M %s L %s L %s L %s L %s L %s L %s L %s L %s L %s Z",
      pt(0, h * 0.5), pt(hw, 0), pt(hw, h * 0.25), pt(w - hw, h * 0.25),
      pt(w - hw, 0), pt(w, h * 0.5), pt(w - hw, h), pt(w - hw, h * 0.75),
      pt(hw, h * 0.75), pt(hw, h))
    return string.format('<path d="%s"', d), true
  elseif p == "curvedRightArrow" then
    local aw = w * 0.28
    local ah = h * 0.22
    local d = string.format(
      "M %s C %s %s %s L %s L %s L %s L %s C %s %s %s Z",
      pt(w, 0), pt(0, 0), pt(0, h * 0.74), pt(w - aw, h * 0.74),
      pt(w - aw, h * 0.56), pt(w, h * 0.80), pt(w - aw, h), pt(w - aw, h * 0.87),
      pt(w * 0.08, h * 0.87), pt(w * 0.08, h * 0.16), pt(w, h * 0.16)
    )
    return string.format('<path d="%s"', d), true
  elseif p == "heart" then
    local d = string.format(
      "M %s C %s %s %s C %s %s %s C %s %s %s C %s %s %s Z",
      pt(w * 0.5, h * 0.24),
      pt(w * 0.35, 0), pt(0, 0), pt(0, h * 0.32),
      pt(0, h * 0.62), pt(w * 0.28, h * 0.80), pt(w * 0.5, h),
      pt(w * 0.72, h * 0.80), pt(w, h * 0.62), pt(w, h * 0.32),
      pt(w, 0), pt(w * 0.65, 0), pt(w * 0.5, h * 0.24)
    )
    return string.format('<path d="%s"', d), true
  elseif p == "cloud" then
    local d = string.format(
      "M %s C %s %s %s C %s %s %s C %s %s %s C %s %s %s C %s %s %s C %s %s %s C %s %s %s Z",
      pt(w * 0.18, h * 0.36),
      pt(w * 0.16, h * 0.14), pt(w * 0.36, h * 0.06), pt(w * 0.44, h * 0.18),
      pt(w * 0.50, h * 0.02), pt(w * 0.72, h * 0.02), pt(w * 0.76, h * 0.20),
      pt(w * 0.94, h * 0.20), pt(w * 1.02, h * 0.42), pt(w * 0.92, h * 0.56),
      pt(w * 0.98, h * 0.74), pt(w * 0.82, h * 0.92), pt(w * 0.68, h * 0.84),
      pt(w * 0.60, h * 0.98), pt(w * 0.38, h * 0.98), pt(w * 0.32, h * 0.84),
      pt(w * 0.16, h * 0.92), pt(w * 0.04, h * 0.74), pt(w * 0.10, h * 0.58),
      pt(0, h * 0.46), pt(w * 0.05, h * 0.32), pt(w * 0.18, h * 0.36)
    )
    return string.format('<path d="%s"', d), true
  elseif p == "straightConnector1" then
    local y1, y2 = 0, h
    if h < 0.5 then y1, y2 = h / 2, h / 2 end
    local x1, x2 = 0, w
    if flip_h then x1, x2 = w, 0 end
    if flip_v and h >= 0.5 then y1, y2 = h, 0 end
    return string.format('<line x1="%s" y1="%s" x2="%s" y2="%s"', fmt(x1), fmt(y1), fmt(x2), fmt(y2)), false
  elseif p == "bentConnector2" then
    return string.format('<path d="M %s L %s L %s"', pt(0, 0), pt(w, 0), pt(w, h)), false
  elseif p == "curvedConnector2" then
    return string.format('<path d="M %s C %s %s %s"', pt(0, 0), pt(w / 2, 0), pt(w, h / 2), pt(w, h)), false
  elseif p == "bentConnector3" then
    local d = string.format("M %s L %s L %s L %s", pt(0, 0), pt(w * 0.5, 0), pt(w * 0.5, h), pt(w, h))
    return string.format('<path d="%s"', d), false
  elseif p == "curvedConnector3" then
    local d = string.format("M %s C %s %s %s", pt(0, 0), pt(w * 0.5, 0), pt(w * 0.5, h), pt(w, h))
    return string.format('<path d="%s"', d), false
  else
    return string.format('<rect x="0" y="0" width="%s" height="%s"', fmt(w), fmt(h)), true
  end
end

local function cust_geom_svg(cg_list, w, h)
  if type(cg_list) ~= "table" or #cg_list == 0 then return nil end
  local parts = {}
  for _, p in ipairs(cg_list) do
    local pw = tonumber(p.w) or 100
    local ph = tonumber(p.h) or 100
    if pw <= 0 then pw = 100 end
    if ph <= 0 then ph = 100 end
    local sx, sy = w / pw, h / ph
    local segs = {}
    for _, cmd in ipairs(p.cmds or {}) do
      local c = cmd.cmd
      local pts = cmd.pts or {}
      if c == "M" and pts[1] then
        segs[#segs + 1] = string.format("M %s,%s", fmt((tonumber(pts[1].x) or 0) * sx), fmt((tonumber(pts[1].y) or 0) * sy))
      elseif c == "L" and pts[1] then
        segs[#segs + 1] = string.format("L %s,%s", fmt((tonumber(pts[1].x) or 0) * sx), fmt((tonumber(pts[1].y) or 0) * sy))
      elseif c == "C" and pts[1] and pts[2] and pts[3] then
        segs[#segs + 1] = string.format("C %s,%s %s,%s %s,%s",
          fmt((tonumber(pts[1].x) or 0) * sx), fmt((tonumber(pts[1].y) or 0) * sy),
          fmt((tonumber(pts[2].x) or 0) * sx), fmt((tonumber(pts[2].y) or 0) * sy),
          fmt((tonumber(pts[3].x) or 0) * sx), fmt((tonumber(pts[3].y) or 0) * sy))
      elseif c == "Q" and pts[1] and pts[2] then
        segs[#segs + 1] = string.format("Q %s,%s %s,%s",
          fmt((tonumber(pts[1].x) or 0) * sx), fmt((tonumber(pts[1].y) or 0) * sy),
          fmt((tonumber(pts[2].x) or 0) * sx), fmt((tonumber(pts[2].y) or 0) * sy))
      elseif c == "Z" then
        segs[#segs + 1] = "Z"
      end
    end
    if #segs > 0 then
      parts[#parts + 1] = table.concat(segs, " ")
    end
  end
  if #parts == 0 then return nil end
  return string.format('<path d="%s"', table.concat(parts, " "))
end

local function shape_font(text, fallback, protocol, deps, direct)
  if not (deps and deps.use_source_fonts and deps.resolve) or text == "" then return fallback end
  local dd = protocol.docDefaults or protocol.doc_defaults or protocol["doc-defaults"] or {}
  local rp = deps.resolve.parse_rpr(dd.rPr or dd)
  local fonts = rp and rp.fonts
  local family = direct or (fonts and fonts.eastAsia)
  if not family or (not direct and fonts.eastAsiaTheme) or family:find("[^%w _%-\128-\255]") then return fallback end
  for _, cp in utf8.codes(text) do
    if cp < 0x4e00 or cp > 0x9fff then return fallback end
  end
  return "'" .. family .. "', " .. fallback
end

local function render_shape_svg_elem(sh, w, h, svg_ctx, protocol, deps, ox, oy)
  ox = ox or 0
  oy = oy or 0
  local tag_prefix, is_closed
  if type(sh.custGeom) == "table" and #sh.custGeom > 0 then
    tag_prefix = cust_geom_svg(sh.custGeom, w, h)
    is_closed = true
  else
    tag_prefix, is_closed = preset_geom_svg(sh.prstGeom, w, h, sh.xfrm)
  end
  if not tag_prefix then return "" end

  local fill_val, fill_op = "none", nil
  if is_closed then
    fill_val, fill_op = fill_attr(sh.fill, svg_ctx, protocol, deps, "none")
  end
  local st = stroke_info(sh.ln, svg_ctx, protocol, deps, 1.0)
  local shdw_id = sh.outerShdw and svg_ctx:add_shadow(sh.outerShdw, protocol, deps) or nil

  local pieces = {}
  local xform_attr = (ox ~= 0 or oy ~= 0) and string.format(' transform="translate(%s,%s)"', fmt(ox), fmt(oy)) or ""
  local filter_attr = shdw_id and string.format(' filter="url(#%s)"', shdw_id) or ""

  if not st.none and st.cmpd == "dbl" then
    -- Fill first, then outer thick stroke, then inner white hairline gap
    pieces[#pieces + 1] = string.format('%s fill="%s"%s%s/>',
      tag_prefix, fill_val,
      fill_op and (' fill-opacity="' .. fill_op .. '"') or "",
      filter_attr)
    pieces[#pieces + 1] = string.format('%s fill="none" stroke="%s" stroke-width="%s" stroke-linejoin="miter"/>',
      tag_prefix, st.color, fmt(st.w))
    pieces[#pieces + 1] = string.format('%s fill="none" stroke="#FFFFFF" stroke-width="%s" stroke-linejoin="miter"/>',
      tag_prefix, fmt(math.max(0.8, st.w * 0.36)))
  else
    local attrs = {
      string.format('fill="%s"', fill_val),
    }
    if fill_op then attrs[#attrs + 1] = string.format('fill-opacity="%s"', fill_op) end
    if st.none then
      attrs[#attrs + 1] = 'stroke="none"'
    else
      attrs[#attrs + 1] = string.format('stroke="%s"', st.color)
      attrs[#attrs + 1] = string.format('stroke-width="%s"', fmt(st.w))
      if st.opacity then attrs[#attrs + 1] = string.format('stroke-opacity="%s"', st.opacity) end
      if st.dash then attrs[#attrs + 1] = string.format('stroke-dasharray="%s"', st.dash) end
      if st.head then attrs[#attrs + 1] = string.format('marker-start="url(#%s)"', st.head) end
      if st.tail then attrs[#attrs + 1] = string.format('marker-end="url(#%s)"', st.tail) end
      if is_closed then attrs[#attrs + 1] = 'stroke-linejoin="round"' else attrs[#attrs + 1] = 'stroke-linecap="round"' end
    end
    if filter_attr ~= "" then attrs[#attrs + 1] = filter_attr:sub(2) end
    pieces[#pieces + 1] = tag_prefix .. " " .. table.concat(attrs, " ") .. "/>"
  end

  -- Text inside shape
  if type(sh.textParas) == "table" and #sh.textParas > 0 then
    local lines = {}
    for _, p in ipairs(sh.textParas) do
      local run_texts = {}
      local font_pt = 9.0
      local txt_color = (fill_val == "none") and "#202020" or "#FFFFFF"
      local bold = false
      for _, r in ipairs(p.runs or {}) do
        if r.text and r.text ~= "" then
          run_texts[#run_texts + 1] = r.text
          if r.sz and tonumber(r.sz) then font_pt = tonumber(r.sz) / 2 end
          if r.sz100 and tonumber(r.sz100) then font_pt = tonumber(r.sz100) / 100 end
          if r.bold == "true" then bold = true end
          if type(r.fill) == "table" then
            local c = resolve_dml_color(r.fill.color, protocol, deps)
            if c then txt_color = c.css end
          elseif r.color and deps and deps.theme and deps.theme.normalize_hex then
            local hx = deps.theme.normalize_hex(r.color)
            if hx then txt_color = "#" .. hx end
          elseif r.color then
            local hx = resolve_vml_color(r.color, deps and deps.theme)
            if hx then txt_color = "#" .. hx end
          end
        end
      end
      if #run_texts > 0 then
        lines[#lines + 1] = {
          fontEA = #p.runs == 1 and p.runs[1].fontEA or nil,
          text = table.concat(run_texts),
          font_pt = font_pt,
          color = txt_color,
          bold = bold,
          jc = p.jc,
        }
      end
    end
    if #lines > 0 then
      local total_h = #lines * lines[1].font_pt * 1.25
      local anchor_mode = (type(sh.bodyPr) == "table" and sh.bodyPr.anchor) or "ctr"
      local start_y
      if anchor_mode == "t" then
        start_y = 6 + lines[1].font_pt * 0.9
      elseif anchor_mode == "b" then
        start_y = h - 4 - total_h + lines[1].font_pt * 0.9
      else
        start_y = (h - total_h) / 2 + lines[1].font_pt * 0.88
      end
      for idx, ln in ipairs(lines) do
        local ty = start_y + (idx - 1) * ln.font_pt * 1.25
        local tx = w / 2
        local ta = "middle"
        if ln.jc == "left" or ln.jc == "l" then tx = 6; ta = "start"
        elseif ln.jc == "right" or ln.jc == "r" then tx = w - 6; ta = "end" end
        pieces[#pieces + 1] = string.format(
          '<text x="%s" y="%s" text-anchor="%s" font-size="%spt" fill="%s"%s font-family="%s">%s</text>',
          fmt(tx), fmt(ty), ta, fmt(ln.font_pt), ln.color,
          ln.bold and ' font-weight="bold"' or '',
          esc(shape_font(ln.text, "sans-serif", protocol, deps, ln.fontEA)), esc(ln.text)
        )
      end
    end
  end

  if xform_attr ~= "" then
    return string.format('<g%s>%s</g>', xform_attr, table.concat(pieces))
  end
  return table.concat(pieces)
end

local function render_wordart_svg(dId, d, protocol, deps)
  local w = emu_pt(d.cx) or 260
  local h = emu_pt(d.cy) or 60
  local svg_ctx = make_svg_ctx(dId)
  local warp = (type(d.bodyPr) == "table" and d.bodyPr.prstTxWarp) or "textNoShape"

  local txt = ""
  local font_pt = 32
  local direct_font
  local font_fam = "'Arial Black', 'PingFang SC', 'Heiti SC', sans-serif"
  local fill_val = "#2E75B6"
  local out_stroke = nil
  local out_w = 0.75
  local shdw_id = nil

  for _, p in ipairs(d.textParas or {}) do
    for _, r in ipairs(p.runs or {}) do
      if r.text and r.text ~= "" then
        if txt == "" then direct_font = r.fontEA elseif direct_font ~= r.fontEA then direct_font = nil end
        txt = txt .. r.text
        if r.sz and tonumber(r.sz) then font_pt = tonumber(r.sz) / 2 end
        if type(r.textFill) == "table" then
          local fv = fill_attr(r.textFill, svg_ctx, protocol, deps, fill_val)
          if fv and fv ~= "none" then fill_val = fv end
        elseif r.color and deps.theme and deps.theme.normalize_hex then
          local hx = deps.theme.normalize_hex(r.color)
          if hx then fill_val = "#" .. hx end
        end
        if type(r.textOutline) == "table" then
          local st = stroke_info(r.textOutline, svg_ctx, protocol, deps, 0.75)
          if not st.none then
            out_stroke = st.color
            out_w = st.w
          end
        end
        if type(r.textShadow) == "table" and not shdw_id then
          shdw_id = svg_ctx:add_shadow(r.textShadow, protocol, deps)
        end
      end
    end
  end

  -- Arch crest is 22% down the canvas. Allow for pt-to-SVG scaling and ink.
  local pad = warp == "textArchUp" and math.max(12, math.ceil(font_pt * 1.5 - h * 0.22 + 4)) or 12
  local vb_w = w + pad * 2
  local vb_h = h + pad * 2
  local common_attrs = string.format(
    'font-size="%spt" font-weight="900" font-family="%s" fill="%s"%s%s',
    fmt(font_pt), esc(shape_font(txt, font_fam, protocol, deps, direct_font)), fill_val,
    out_stroke and string.format(' stroke="%s" stroke-width="%s" paint-order="stroke fill" stroke-linejoin="round"', out_stroke, fmt(out_w * 2)) or '',
    shdw_id and string.format(' filter="url(#%s)"', shdw_id) or ''
  )

  local body
  if warp == "textArchUp" then
    local pid = svg_ctx:next_id("arch")
    local rx = w * 0.44
    local ry = h * 0.56
    local x0 = w * 0.5 - rx
    local x1 = w * 0.5 + rx
    local y0 = h * 0.78
    svg_ctx.defs[#svg_ctx.defs + 1] = string.format(
      '<path id="%s" d="M %s,%s A %s,%s 0 0 1 %s,%s"/>',
      pid, fmt(x0), fmt(y0), fmt(rx), fmt(ry), fmt(x1), fmt(y0)
    )
    body = string.format('<text %s><textPath href="#%s" startOffset="50%%" text-anchor="middle">%s</textPath></text>',
      common_attrs, pid, esc(txt))
  elseif warp == "textWave1" then
    local pid = svg_ctx:next_id("wave")
    local y_mid = h * 0.64
    local amp = h * 0.24
    svg_ctx.defs[#svg_ctx.defs + 1] = string.format(
      '<path id="%s" d="M %s,%s Q %s,%s %s,%s T %s,%s"/>',
      pid, fmt(w * 0.04), fmt(y_mid + amp * 0.35),
      fmt(w * 0.27), fmt(y_mid - amp),
      fmt(w * 0.50), fmt(y_mid),
      fmt(w * 0.96), fmt(y_mid - amp * 0.25)
    )
    body = string.format('<text %s><textPath href="#%s" startOffset="50%%" text-anchor="middle">%s</textPath></text>',
      common_attrs, pid, esc(txt))
  else
    body = string.format('<text x="%s" y="%s" text-anchor="middle" dominant-baseline="central" %s>%s</text>',
      fmt(w / 2), fmt(h / 2), common_attrs, esc(txt))
  end

  local defs_xml = #svg_ctx.defs > 0 and ("<defs>" .. table.concat(svg_ctx.defs) .. "</defs>") or ""
  return string.format(
    '<svg xmlns="http://www.w3.org/2000/svg" class="docx-drawing-svg" viewBox="%s %s %s %s" style="width:%spt;height:auto;max-width:100%%;display:block;margin:4pt auto;">%s%s</svg>',
    fmt(-pad), fmt(-pad), fmt(vb_w), fmt(vb_h), fmt(vb_w), defs_xml, body
  )
end

local function render_smartart_svg(dId, d, protocol, deps)
  local w = emu_pt(d.cx) or 425
  local h = emu_pt(d.cy) or 113
  local svg_ctx = make_svg_ctx(dId)
  local shapes = d.shapes or {}
  local node_fill, node_line, node_tx
  for _, lbl in ipairs(d.colorLabels or {}) do
    if lbl.name == "node1" or not node_fill then
      node_fill = lbl.fill
      node_line = lbl.line
      node_tx = lbl.txFill
      if lbl.name == "node1" then break end
    end
  end

  local items = {}
  if #shapes > 0 then
    local min_x, min_y, max_x, max_y = 1e12, 1e12, -1e12, -1e12
    for _, sp in ipairs(shapes) do
      local x = sp.xfrm and emu_pt(sp.xfrm.offX) or 0
      local y = sp.xfrm and emu_pt(sp.xfrm.offY) or 0
      local sw = sp.xfrm and emu_pt(sp.xfrm.extCx) or 100
      local sh = sp.xfrm and emu_pt(sp.xfrm.extCy) or 60
      if x < min_x then min_x = x end
      if y < min_y then min_y = y end
      if x + sw > max_x then max_x = x + sw end
      if y + sh > max_y then max_y = y + sh end
    end
    local span_w = math.max(1, max_x - min_x)
    local span_h = math.max(1, max_y - min_y)
    local sx = w / math.max(w, span_w)
    local sy = sx
    if span_h * sy > h then sy = h / span_h; sx = sy end
    local off_x = (w - span_w * sx) / 2
    local off_y = (h - span_h * sy) / 2

    for _, sp in ipairs(shapes) do
      local x = ((sp.xfrm and emu_pt(sp.xfrm.offX) or 0) - min_x) * sx + off_x
      local y = ((sp.xfrm and emu_pt(sp.xfrm.offY) or 0) - min_y) * sy + off_y
      local sw = (sp.xfrm and emu_pt(sp.xfrm.extCx) or 100) * sx
      local sh = (sp.xfrm and emu_pt(sp.xfrm.extCy) or 60) * sy
      local eff_sp = {
        prstGeom = sp.prstGeom or "rect",
        xfrm = sp.xfrm,
        fill = sp.fill or (node_fill and { type = "solid", color = node_fill }) or { type = "solid", color = { kind = "srgb", val = "156082" } },
        ln = sp.ln or (node_line and { w = "12700", fill = { type = "solid", color = node_line } }),
        textParas = sp.textParas,
      }
      -- Word omits the local path viewport on organization chart links.
      if sp.custGeom and sp.xfrm then
        eff_sp.custGeom = {}
        for _, path in ipairs(sp.custGeom) do
          table.insert(eff_sp.custGeom, {w=path.w or sp.xfrm.extCx,
            h=path.h or sp.xfrm.extCy, cmds=path.cmds})
        end
      end
      -- Scale font size proportionally if needed
      if type(eff_sp.textParas) == "table" then
        local scaled = {}
        for _, p in ipairs(eff_sp.textParas) do
          local runs = {}
          for _, r in ipairs(p.runs or {}) do
            local rc = {}
            for k, v in pairs(r) do rc[k] = v end
            if rc.sz100 and tonumber(rc.sz100) then
              rc.sz100 = tostring(math.min(tonumber(rc.sz100) * sx * 0.8, sh * 40 / #eff_sp.textParas))
            end
            if not rc.fill and node_tx then
              rc.fill = { type = "solid", color = node_tx }
            end
            runs[#runs + 1] = rc
          end
          scaled[#scaled + 1] = { jc = p.jc, runs = runs }
        end
        eff_sp.textParas = scaled
      end
      items[#items + 1] = render_shape_svg_elem(eff_sp, sw, sh, svg_ctx, protocol, deps, x, y)
    end
  elseif type(d.items) == "table" and #d.items > 0 then
    local n = #d.items
    local gap = 10
    local bw = (w - gap * (n - 1)) / n
    local bh = h * 0.72
    local by = (h - bh) / 2
    for i, label in ipairs(d.items) do
      local bx = (i - 1) * (bw + gap)
      local eff_sp = {
        prstGeom = "rect",
        fill = (node_fill and { type = "solid", color = node_fill }) or { type = "solid", color = { kind = "srgb", val = "156082" } },
        textParas = { { jc = "ctr", runs = { { text = tostring(label), sz = "36", color = "FFFFFF" } } } },
      }
      items[#items + 1] = render_shape_svg_elem(eff_sp, bw, bh, svg_ctx, protocol, deps, bx, by)
    end
  end

  local defs_xml = #svg_ctx.defs > 0 and ("<defs>" .. table.concat(svg_ctx.defs) .. "</defs>") or ""
  return string.format(
    '<svg xmlns="http://www.w3.org/2000/svg" class="docx-drawing-svg%s" viewBox="0 0 %s %s" style="width:%spt;height:auto;max-width:100%%;display:block;margin:6pt auto;">%s%s</svg>',
    #shapes == 0 and " docx-uncached-diagram" or "", fmt(w), fmt(h), fmt(w), defs_xml, table.concat(items)
  )
end

-- Word scales each frame before rotation. Never shear a rotated child
-- by applying the group's unequal scale factors in page coordinates.
local function drawing_map(t, parent, group)
  t = t or {}
  local w, h = emu_pt(t.extCx) or 0, emu_pt(t.extCy) or 0
  local sx, sy = parent and parent.sx or 1, parent and parent.sy or 1
  local cx = ((emu_pt(t.offX) or 0) + w/2 - (parent and parent.ox or 0))*sx
  local cy = ((emu_pt(t.offY) or 0) + h/2 - (parent and parent.oy or 0))*sy
  local angle = math.rad((tonumber(t.rot) or 0)/60000)
  local co, si = math.cos(angle), math.sin(angle)
  local fx = (t.flipH == "1" or t.flipH == "true") and -1 or 1
  local fy = (t.flipV == "1" or t.flipV == "true") and -1 or 1
  local function project(x, y)
    x, y = cx+co*fx*x-si*fy*y, cy+si*fx*x+co*fy*y
    if parent then return parent.project(x,y) end
    return x,y
  end
  if not group then
    return function(x,y) return project((x-w/2)*sx,(y-h/2)*sy) end
  end
  local cw, ch = emu_pt(t.chExtCx) or w, emu_pt(t.chExtCy) or h
  return {project=project, ox=(emu_pt(t.chOffX) or 0)+cw/2,
    oy=(emu_pt(t.chOffY) or 0)+ch/2, sx=sx*(cw>0 and w/cw or 1),
    sy=sy*(ch>0 and h/ch or 1)}
end

local function collect_composite_items(children, svg_ctx, protocol, deps, parent_xform, out_svg, out_pics, project)
  if not project and parent_xform then project = drawing_map(parent_xform, nil, true) end
  for _, ch in ipairs(children or {}) do
    local ck = ch.childKind
    if ck == "shape" then
      local w = emu_pt(ch.xfrm and ch.xfrm.extCx) or 0
      local h = emu_pt(ch.xfrm and ch.xfrm.extCy) or 0
      local point = drawing_map(ch.xfrm, project, false)
      local x, y = point(0, 0)
      local a, b = point(1, 0)
      local c, d = point(0, 1)
      local cx, cy = point(w/2, h/2)
      local pad = math.max(6, (emu_pt(ch.ln and ch.ln.w) or 1)*6)
      local rx = (math.abs(a-x)*w + math.abs(c-x)*h)/2 + pad
      local ry = (math.abs(b-y)*w + math.abs(d-y)*h)/2 + pad
      if #out_pics > 0 and (ch.outerShdw or (cx+rx >= out_pics.left and cx-rx <= out_pics.right
          and cy+ry >= out_pics.top and cy-ry <= out_pics.bottom)) then out_pics.split = true end
      -- Preserve source paint order, including vectors between two images.
      local ctx, items = svg_ctx, out_svg
      local last = out_pics[#out_pics]
      if last and out_pics.split then
        last.following = last.following or {
          ctx = make_svg_ctx(svg_ctx.prefix .. "-layer-" .. #out_pics), items = {}
        }
        ctx, items = last.following.ctx, last.following.items
      end
      -- Flips are already in the matrix, including for connector endpoints.
      local shape = {}
      for key, value in pairs(ch) do if key ~= "xfrm" then shape[key] = value end end
      if a > x and d > y and math.abs(b-y) < 1e-9 and math.abs(c-x) < 1e-9 then
        items[#items+1] = render_shape_svg_elem(shape,w*(a-x),h*(d-y),ctx,protocol,deps,x,y)
      else
        local inner = render_shape_svg_elem(shape, w, h, ctx, protocol, deps, 0, 0)
        items[#items+1] = string.format(
          '<g transform="matrix(%.7f %.7f %.7f %.7f %.7f %.7f)">%s</g>',
          a-x, b-y, c-x, d-y, x, y, inner)
      end
    elseif ck == "pic" then
      local w = emu_pt(ch.xfrm and ch.xfrm.extCx) or 0
      local h = emu_pt(ch.xfrm and ch.xfrm.extCy) or 0
      local point = drawing_map(ch.xfrm, project, false)
      local cx, cy = point(w/2,h/2)
      local ux, uy = point(w/2+1,h/2)
      local vx, vy = point(w/2,h/2+1)
      local rx = (math.abs(ux-cx)*w + math.abs(vx-cx)*h)/2
      local ry = (math.abs(uy-cy)*w + math.abs(vy-cy)*h)/2
      out_pics.left = math.min(out_pics.left or math.huge, cx-rx)
      out_pics.right = math.max(out_pics.right or -math.huge, cx+rx)
      out_pics.top = math.min(out_pics.top or math.huge, cy-ry)
      out_pics.bottom = math.max(out_pics.bottom or -math.huge, cy+ry)
      out_pics[#out_pics + 1] = {
        picIdx = tostring(ch.picIdx or "0"),
        x = cx-w/2, y = cy-h/2, w = w, h = h, crop = ch.srcRect,
        matrix = string.format("matrix(%.7f,%.7f,%.7f,%.7f,0,0)",ux-cx,uy-cy,vx-cx,vy-cy),
      }
    elseif ck == "group" then
      collect_composite_items(ch.children, svg_ctx, protocol, deps, nil, out_svg, out_pics,
        drawing_map(ch.xfrm, project, true))
    end
  end
end

local function render_composite(dId, d, span_el, protocol, deps)
  local w = emu_pt(d.cx) or 340
  local h = emu_pt(d.cy) or 140
  local svg_ctx = make_svg_ctx(dId)
  local svg_items = {}
  local pics = {}

  if d.kind == "canvas" then
    local bg_fill = fill_attr(d.bg, svg_ctx, protocol, deps, "none")
    local st = stroke_info(d.wholeLn, svg_ctx, protocol, deps, 0.75)
    local st_attrs = st.none and 'stroke="none"' or string.format('stroke="%s" stroke-width="%s"', st.color, fmt(st.w))
    svg_items[#svg_items + 1] = string.format('<rect x="0.5" y="0.5" width="%s" height="%s" fill="%s" %s/>',
      fmt(w - 1), fmt(h - 1), bg_fill, st_attrs)
    collect_composite_items(d.children, svg_ctx, protocol, deps, nil, svg_items, pics)
  else
    collect_composite_items(d.children, svg_ctx, protocol, deps, d.xfrm, svg_items, pics)
  end

  local defs_xml = #svg_ctx.defs > 0 and ("<defs>" .. table.concat(svg_ctx.defs) .. "</defs>") or ""
  local svg_str = string.format(
    '<svg xmlns="http://www.w3.org/2000/svg" class="docx-drawing-svg docx-composite-svg" viewBox="0 0 %s %s" style="width:100%%;height:100%%;display:block;">%s%s</svg>',
    fmt(w), fmt(h), defs_xml, table.concat(svg_items)
  )

  -- Match real Pandoc Image nodes by data-docx-pic-idx
  local img_by_idx = {}
  local function scan_imgs(inls)
    for _, x in ipairs(inls or {}) do
      if x.t == "Image" and x.attributes and x.attributes["data-docx-pic-idx"] then
        img_by_idx[x.attributes["data-docx-pic-idx"]] = x
      elseif x.content then
        scan_imgs(x.content)
      end
    end
  end
  scan_imgs(span_el.content)

  local out_inlines = pandoc.List()
  out_inlines:insert(pandoc.RawInline("html", svg_str))
  for _, p in ipairs(pics) do
    local im = img_by_idx[p.picIdx]
    if im then
      local lp = (p.x / w) * 100
      local tp = (p.y / h) * 100
      local wp = (p.w / w) * 100
      local hp = (p.h / h) * 100
      local frame = string.format(
        "position:absolute;left:%s%%;top:%s%%;width:%s%%;height:%s%%;display:block;overflow:hidden;transform:%s;",
        fmt(lp), fmt(tp), fmt(wp), fmt(hp), p.matrix)
      local crop = p.crop or {}
      local l, t = (tonumber(crop.l) or 0)/100000, (tonumber(crop.t) or 0)/100000
      local fw = 1-l-(tonumber(crop.r) or 0)/100000
      local fh = 1-t-(tonumber(crop.b) or 0)/100000
      if fw <= 0 then l, fw = 0, 1 end
      if fh <= 0 then t, fh = 0, 1 end
      im.attributes["style"] = string.format(
        "position:absolute;left:%s%%;top:%s%%;width:%s%%;height:%s%%;max-width:none;margin:0;display:block;",
        fmt(-100*l/fw), fmt(-100*t/fh), fmt(100/fw), fmt(100/fh))
      out_inlines:insert(pandoc.Span({im},pandoc.Attr("",{"docx-composite-frame"},{style=frame})))
    end
    if p.following then
      local layer = p.following
      local defs = #layer.ctx.defs > 0 and ("<defs>" .. table.concat(layer.ctx.defs) .. "</defs>") or ""
      local svg = string.format(
        '<svg xmlns="http://www.w3.org/2000/svg" class="docx-composite-overlay" viewBox="0 0 %s %s" style="position:absolute;left:0;top:0;width:100%%;height:100%%;pointer-events:none;">%s<g pointer-events="visiblePainted">%s</g></svg>',
        fmt(w), fmt(h), defs, table.concat(layer.items))
      out_inlines:insert(pandoc.RawInline("html", svg))
    end
  end

  local wrap_type = type(d.wrap) == "table" and d.wrap["type"] or nil
  local h_align = type(d.positionH) == "table" and d.positionH.align or nil
  local cls = { "docx-drawing-composite" }
  local wrap_style = string.format("position:relative;width:%spt;max-width:100%%;aspect-ratio:%s/%s;", fmt(w), fmt(w), fmt(h))
  if d.placement == "anchor" and wrap_type == "topAndBottom" then
    cls[#cls + 1] = "docx-wrap-block"
    if h_align == "center" then
      wrap_style = wrap_style .. "display:block;margin:6pt auto;"
    elseif h_align == "right" then
      wrap_style = wrap_style .. "display:block;margin:6pt 0 6pt auto;"
    else
      wrap_style = wrap_style .. "display:block;margin:6pt 0;"
    end
  else
    wrap_style = wrap_style .. "display:inline-block;vertical-align:middle;"
  end
  return pandoc.Span(out_inlines, pandoc.Attr("", cls, { style = wrap_style }))
end

local function parse_vml_path(path_str)
  if type(path_str) ~= "string" or path_str == "" then return nil end
  local out = {}
  local i = 1
  local len = #path_str

  local function read_coord_tokens()
    local start_i = i
    while i <= len and not path_str:sub(i, i):match("[a-zA-Z]") do
      i = i + 1
    end
    local seg = path_str:sub(start_i, i - 1)
    -- Replace whitespace between tokens with single separator, preserve commas for omitted 0s
    seg = seg:gsub("^%s+", ""):gsub("%s+$", "")
    if seg == "" then return {} end
    local nums = {}
    -- Split by comma (and whitespace if mixed)
    for part in (seg .. ","):gmatch("([^,]*),") do
      local trimmed = part:match("^%s*(.-)%s*$")
      if trimmed == "" then
        nums[#nums + 1] = 0
      else
        for tok in trimmed:gmatch("%S+") do
          nums[#nums + 1] = tonumber(tok) or 0
        end
      end
    end
    -- Strip trailing empty slot caused by trailing comma when odd count isn't intended,
    -- wait: in VML "10800," has 1 trailing comma to omit y=0, so even-pair slicing already keeps it.
    if (#nums % 2) == 1 then
      table.remove(nums)
    end
    return nums
  end

  while i <= len do
    local ch = path_str:sub(i, i)
    if ch == "m" or ch == "l" then
      i = i + 1
      local cmd = ch:upper()
      local nums = read_coord_tokens()
      for k = 1, #nums - 1, 2 do
        local op = (k == 1) and cmd or "L"
        out[#out + 1] = op .. " " .. nums[k] .. "," .. nums[k + 1]
      end
    elseif ch == "x" then
      i = i + 1
      out[#out + 1] = "Z"
    elseif ch == "e" then
      i = i + 1
      break
    else
      i = i + 1
    end
  end
  return table.concat(out, " ")
end

local function render_vml_object(dId, d, span_el, protocol, deps)
  local tag = d.vmlTag
  local st_map = type(d.style) == "table" and d.style or {}
  local w = parse_pt_css(st_map.width) or 90
  local h = parse_pt_css(st_map.height) or 54
  local sw = parse_pt_css(d.strokeweight) or 1.0
  local fill_hx = resolve_vml_color(d.fillcolor, deps.theme)
  local stroke_hx = resolve_vml_color(d.strokecolor, deps.theme)
  local fill_css = fill_hx and ("#" .. fill_hx) or "#FFFFFF"
  local stroke_css = stroke_hx and ("#" .. stroke_hx) or "none"

  -- Collect inner normalized paragraphs if textbox, applying per-para jc
  local function collect_txbx_spans()
    local spans = pandoc.List()
    local p_idx = 0
    for _, x in ipairs(span_el.content or {}) do
      if x.t == "Span" and has_class(x, "docx-txbx-p") then
        p_idx = p_idx + 1
        local tp = type(d.textParas) == "table" and d.textParas[p_idx]
        if tp and tp.jc then
          local jc = tostring(tp.jc):lower()
          local align = (jc == "both" and "justify") or jc
          x.attributes["style"] = "text-align:" .. align .. ";"
        end
        spans:insert(x)
      end
    end
    return spans
  end

  local vertical = d.textboxStyle and d.textboxStyle["layout-flow"] == "vertical-ideographic"
  if tag == "rect" or tag == "roundrect" or (tag == "shape" and vertical and d.textParas) then
    local rad_css = ""
    if tag == "roundrect" then
      local arc_s = tostring(d.arcsize or "0.2")
      local arc = tonumber((arc_s:gsub("f$", "")))
      if arc and arc > 1 then arc = arc / 65536 end
      local r = math.min(w, h) * (arc or 0.2)
      rad_css = string.format("border-radius:%spt;", fmt(r))
    end
    local shdw_css = ""
    if type(d.vShadow) == "table" and d.vShadow.on == "t" then
      local sc = resolve_vml_color(d.vShadow.color, deps.theme)
      local sc_css = sc and ("#" .. sc) or "#7F7F7F"
      shdw_css = string.format("box-shadow:3pt 3pt 0 %s;", sc_css)
    end
    local is_float = type(d.w10Wrap) == "table" and d.w10Wrap["type"] == "square"
    local pos_css
    local cls = { "docx-textbox", "docx-vml-box" }
    if is_float then
      cls[#cls + 1] = "docx-wrap-right"
      pos_css = "float:right;margin:4pt 0 6pt 12pt;"
    else
      pos_css = "display:inline-block;vertical-align:middle;margin:2pt 4pt 2pt 0;"
    end
    local box_style = string.format(
      "%swidth:%spt;min-height:%spt;max-width:100%%;box-sizing:border-box;padding:4pt 6pt;background-color:%s;border:%spt solid %s;%s%s",
      pos_css, fmt(w), fmt(h), fill_css, fmt(sw), stroke_hx and stroke_css or "transparent", rad_css, shdw_css
    )
    if vertical then
      cls[#cls + 1] = "docx-vertical"
      box_style = box_style .. "writing-mode:vertical-rl;text-orientation:mixed;overflow:auto;height:" .. fmt(h) .. "pt;"
      if not stroke_hx and d.strokeweight then box_style = box_style .. "border-color:currentColor;" end
    end
    local txbx = collect_txbx_spans()
    return pandoc.Span(txbx, pandoc.Attr("", cls, { style = box_style })), is_float and "float" or nil
  elseif tag == "oval" or tag == "shape" then
    local svg_ctx = make_svg_ctx(dId)
    local fill_attr_val = fill_css
    if type(d.vFill) == "table" and d.vFill["type"] == "gradient" then
      local c2 = resolve_vml_color(d.vFill.color2, deps.theme)
      local gid = svg_ctx:next_id("vgrad")
      -- Verified on Word p-12.png: angle=-90 gradients color2 (light) left -> fillcolor (dark) right
      svg_ctx.defs[#svg_ctx.defs + 1] = string.format(
        '<linearGradient id="%s" x1="0%%" y1="0%%" x2="100%%" y2="0%%"><stop offset="0%%" stop-color="%s"/><stop offset="100%%" stop-color="%s"/></linearGradient>',
        gid, c2 and ("#" .. c2) or fill_css, fill_css
      )
      fill_attr_val = "url(#" .. gid .. ")"
    end
    local pad = sw + 2
    local shape_xml
    local vb
    if tag == "oval" then
      vb = string.format("%s %s %s %s", fmt(-pad), fmt(-pad), fmt(w + pad * 2), fmt(h + pad * 2))
      shape_xml = string.format('<ellipse cx="%s" cy="%s" rx="%s" ry="%s" fill="%s" stroke="%s" stroke-width="%s"/>',
        fmt(w / 2), fmt(h / 2), fmt(w / 2), fmt(h / 2), fill_attr_val, stroke_css, fmt(sw))
    else
      local cw, ch = 21600, 21600
      if type(d.coordsize) == "string" then
        local a, b = d.coordsize:match("^(%d+)%s*,%s*(%d+)$")
        if a and b then cw, ch = tonumber(a), tonumber(b) end
      end
      local pd = parse_vml_path(d.path) or "M 0,0 L 21600,0 L 21600,21600 L 0,21600 Z"
      -- Scale path coordinates to pt
      local scale_x, scale_y = w / cw, h / ch
      local scaled_d = pd:gsub("(%d+),(%d+)", function(xs, ys)
        return fmt(tonumber(xs) * scale_x) .. "," .. fmt(tonumber(ys) * scale_y)
      end)
      vb = string.format("%s %s %s %s", fmt(-pad), fmt(-pad), fmt(w + pad * 2), fmt(h + pad * 2))
      shape_xml = string.format('<path d="%s" fill="%s" stroke="%s" stroke-width="%s" stroke-linejoin="round"/>',
        scaled_d, fill_attr_val, stroke_css, fmt(sw))
    end
    local defs_xml = #svg_ctx.defs > 0 and ("<defs>" .. table.concat(svg_ctx.defs) .. "</defs>") or ""
    local svg = string.format(
      '<svg xmlns="http://www.w3.org/2000/svg" class="docx-drawing-svg" viewBox="%s" style="width:%spt;height:auto;max-width:100%%;display:inline-block;vertical-align:middle;margin:2pt 4pt;">%s%s</svg>',
      vb, fmt(w + pad * 2), defs_xml, shape_xml
    )
    return pandoc.RawInline("html", svg), nil
  elseif tag == "line" then
    local x1, y1 = 0, 0
    local x2, y2 = 100, 30
    if type(d.from) == "string" then
      local a, b = d.from:match("^([^,]+),([^,]+)$")
      if a and b then x1 = parse_pt_css(a) or 0; y1 = parse_pt_css(b) or 0 end
    end
    if type(d.to) == "string" then
      local a, b = d.to:match("^([^,]+),([^,]+)$")
      if a and b then x2 = parse_pt_css(a) or 100; y2 = parse_pt_css(b) or 30 end
    end
    local svg_ctx = make_svg_ctx(dId)
    local dash = (type(d.vStroke) == "table" and d.vStroke.dashstyle) and dash_array_for(d.vStroke.dashstyle, sw) or nil
    local mt = nil
    if type(d.vStroke) == "table" and d.vStroke.endarrow and d.vStroke.endarrow ~= "none" then
      mt = svg_ctx:add_marker({ ["type"] = "triangle" }, false, stroke_css, sw)
    end
    local minx = math.min(x1, x2) - 4
    local miny = math.min(y1, y2) - 4
    local vbw = math.max(10, math.abs(x2 - x1) + 12)
    local vbh = math.max(10, math.abs(y2 - y1) + 12)
    local defs_xml = #svg_ctx.defs > 0 and ("<defs>" .. table.concat(svg_ctx.defs) .. "</defs>") or ""
    local line_xml = string.format('<line x1="%s" y1="%s" x2="%s" y2="%s" stroke="%s" stroke-width="%s"%s%s stroke-linecap="round"/>',
      fmt(x1), fmt(y1), fmt(x2), fmt(y2), stroke_css, fmt(sw),
      dash and string.format(' stroke-dasharray="%s"', dash) or '',
      mt and string.format(' marker-end="url(#%s)"', mt) or '')
    local svg = string.format(
      '<svg xmlns="http://www.w3.org/2000/svg" class="docx-drawing-svg docx-vml-line" viewBox="%s %s %s %s" style="position:absolute;left:0;top:2pt;width:%spt;height:%spt;pointer-events:none;z-index:2;">%s%s</svg>',
      fmt(minx), fmt(miny), fmt(vbw), fmt(vbh), fmt(vbw), fmt(vbh), defs_xml, line_xml
    )
    return pandoc.RawInline("html", svg), "overlay"
  end
  return span_el, nil
end

local function render_textbox_span(dId, d, span_el, protocol, deps)
  local w = emu_pt(d.cx) or 140
  local h = emu_pt(d.cy) or 40
  local bp = type(d.bodyPr) == "table" and d.bodyPr or {}
  local lins = emu_pt(bp.lIns) or 7.2
  local tins = emu_pt(bp.tIns) or 3.6
  local rins = emu_pt(bp.rIns) or 7.2
  local bins = emu_pt(bp.bIns) or 3.6

  local bg_css = "transparent"
  if type(d.fill) == "table" then
    if d.fill["type"] == "solid" then
      local c = resolve_dml_color(d.fill.color, protocol, deps)
      if c then bg_css = c.css end
    elseif d.fill["type"] == "none" then
      bg_css = "transparent"
    end
  end

  local bdr_css = "none"
  if type(d.ln) == "table" and not (type(d.ln.fill) == "table" and d.ln.fill["type"] == "none") then
    local bw = emu_pt(d.ln.w) or 0.75
    local bc = "#404040"
    if type(d.ln.fill) == "table" and d.ln.fill["type"] == "solid" then
      local c = resolve_dml_color(d.ln.fill.color, protocol, deps)
      if c then bc = c.css end
    end
    bdr_css = string.format("%spt solid %s", fmt(bw), bc)
  end

  local cls = { "docx-textbox" }
  local pos_css = ""
  local host_mode = nil
  local wrap_type = type(d.wrap) == "table" and d.wrap["type"] or nil
  local h_rel = type(d.positionH) == "table" and d.positionH.relativeFrom or nil
  local h_align = type(d.positionH) == "table" and d.positionH.align or nil
  local v_rel = type(d.positionV) == "table" and d.positionV.relativeFrom or nil
  local v_align = type(d.positionV) == "table" and d.positionV.align or nil

  if d.placement == "anchor" and wrap_type and wrap_type ~= "topAndBottom" then
    if h_align == "right" or (v_rel == "page" and h_rel == "margin") then
      cls[#cls + 1] = "docx-wrap-right"
      pos_css = "float:right;margin:4pt 0 6pt 12pt;"
      host_mode = "float"
    elseif h_align == "left" or h_rel == "page" or h_rel == "margin" then
      cls[#cls + 1] = "docx-wrap-left"
      pos_css = "float:left;margin:4pt 12pt 6pt 0;"
      host_mode = "float"
    elseif h_align == "center" then
      cls[#cls + 1] = "docx-wrap-center"
      pos_css = "display:block;margin:6pt auto;"
    else
      -- character / line anchor inline box
      pos_css = "display:inline-block;vertical-align:middle;margin:2pt 6pt;"
    end
  else
    pos_css = "display:inline-block;vertical-align:top;margin:2pt 4pt;"
  end

  -- Apply per-paragraph jc from d.textParas onto docx-txbx-p spans
  local txbx_spans = pandoc.List()
  local p_idx = 0
  for _, x in ipairs(span_el.content or {}) do
    if x.t == "Span" and has_class(x, "docx-txbx-p") then
      p_idx = p_idx + 1
      local tp = type(d.textParas) == "table" and d.textParas[p_idx]
      if tp and tp.jc then
        local jc = tostring(tp.jc):lower()
        local align = (jc == "both" and "justify") or jc
        x.attributes["style"] = "text-align:" .. align .. ";"
      end
      txbx_spans:insert(x)
    end
  end

  local style = string.format(
    "%swidth:%spt;min-height:%spt;max-width:100%%;box-sizing:border-box;padding:%spt %spt %spt %spt;background-color:%s;border:%s;",
    pos_css, fmt(w), fmt(h), fmt(tins), fmt(rins), fmt(bins), fmt(lins), bg_css, bdr_css
  )
  if bp.vert == "eaVert" then
    cls[#cls + 1] = "docx-vertical"
    -- Give the column an inline extent so the text can wrap to its left.
    style = style .. "writing-mode:vertical-rl;text-orientation:mixed;overflow:auto;height:" .. fmt(h) .. "pt;"
  end
  return pandoc.Span(txbx_spans, pandoc.Attr("", cls, { style = style })), host_mode
end

local function render_picture_image(dId, d, img_el, protocol, deps)
  local w_in = parse_pt_css(img_el.attributes and img_el.attributes.width)
  local h_in = parse_pt_css(img_el.attributes and img_el.attributes.height)
  local w = emu_pt(d.cx) or w_in or 100
  local h = emu_pt(d.cy) or h_in or 75

  -- Strip pandoc default width/height so our CSS controls dimensions cleanly
  img_el.attributes["width"] = nil
  img_el.attributes["height"] = nil

  local img_styles = {}
  -- Border from pic:spPr/a:ln
  if type(d.ln) == "table" and not (type(d.ln.fill) == "table" and d.ln.fill["type"] == "none") then
    local bw = emu_pt(d.ln.w) or 1.0
    local bc = "#404040"
    if type(d.ln.fill) == "table" and d.ln.fill["type"] == "solid" then
      local c = resolve_dml_color(d.ln.fill.color, protocol, deps)
      if c then bc = c.css end
    end
    img_styles[#img_styles + 1] = string.format("border:%spt solid %s;box-sizing:border-box;", fmt(bw), bc)
  end

  local node = img_el
  -- Crop via a:srcRect (100000 = 100%)
  if type(d.srcRect) == "table" then
    local l = (tonumber(d.srcRect.l) or 0) / 100000
    local t = (tonumber(d.srcRect.t) or 0) / 100000
    local r = (tonumber(d.srcRect.r) or 0) / 100000
    local b = (tonumber(d.srcRect.b) or 0) / 100000
    local vis_w = math.max(0.05, 1 - l - r)
    local vis_h = math.max(0.05, 1 - t - b)
    img_styles[#img_styles + 1] = string.format(
      "position:absolute;left:%s%%;top:%s%%;width:%s%%;height:%s%%;max-width:none;margin:0;",
      fmt(-l / vis_w * 100), fmt(-t / vis_h * 100), fmt(100 / vis_w), fmt(100 / vis_h)
    )
    img_el.attributes["style"] = table.concat(img_styles)
    local crop_style = string.format(
      "position:relative;display:inline-block;overflow:hidden;width:%spt;aspect-ratio:%s / %s;max-width:100%%;vertical-align:bottom;",
      fmt(w), fmt(w), fmt(h)
    )
    node = pandoc.Span({ img_el }, pandoc.Attr("", { "docx-img-crop" }, { style = crop_style }))
  else
    img_styles[#img_styles + 1] = string.format("width:%spt;height:auto;aspect-ratio:%s / %s;max-width:100%%;", fmt(w), fmt(w), fmt(h))
    img_el.attributes["style"] = table.concat(img_styles)
  end

  -- Rotation & flip via a:xfrm (verified on Word p-04.png: flip happens BEFORE rotate)
  if type(d.xfrm) == "table" then
    local rot_deg = (tonumber(d.xfrm.rot) or 0) / 60000
    local sx = (d.xfrm.flipH == "1" or d.xfrm.flipH == "true") and -1 or 1
    local sy = (d.xfrm.flipV == "1" or d.xfrm.flipV == "true") and -1 or 1
    if math.abs(rot_deg) > 0.01 or sx < 0 or sy < 0 then
      local ops = {}
      if math.abs(rot_deg) > 0.01 then ops[#ops + 1] = string.format("rotate(%sdeg)", fmt(rot_deg)) end
      if sx < 0 or sy < 0 then ops[#ops + 1] = string.format("scale(%d,%d)", sx, sy) end
      local rad = math.rad(rot_deg)
      local bb_w = math.abs(w * math.cos(rad)) + math.abs(h * math.sin(rad))
      local bb_h = math.abs(w * math.sin(rad)) + math.abs(h * math.cos(rad))
      -- Scale the rotated envelope and its contents together in narrow cells.
      -- For cropped images transform the clipping window, not the source pixels.
      local target = string.format("width:%s%%;height:%s%%;flex-shrink:0;max-width:none;transform:%s;transform-origin:center center;",
        fmt(100 * w / math.max(bb_w, 0.001)), fmt(100 * h / math.max(bb_h, 0.001)), table.concat(ops, " "))
      node.attributes["style"] = (node.attributes["style"] or "") .. target
      local box_style = string.format(
        "display:inline-flex;align-items:center;justify-content:center;width:%spt;aspect-ratio:%s / %s;max-width:100%%;overflow:visible;vertical-align:middle;",
        fmt(bb_w), fmt(bb_w), fmt(bb_h)
      )
      node = pandoc.Span({ node }, pandoc.Attr("", { "docx-img-xfrm" }, { style = box_style }))
    end
  end

  -- Anchor wrapping & positioning
  local host_mode = nil
  local overlay_z = nil
  if d.placement == "anchor" and type(d.wrap) == "table" then
    local wt = d.wrap["type"]
    local h_align = type(d.positionH) == "table" and d.positionH.align or nil
    local h_off = type(d.positionH) == "table" and emu_pt(d.positionH.posOffset) or nil
    local v_off = type(d.positionV) == "table" and emu_pt(d.positionV.posOffset) or 0
    local dl = emu_pt(d.distL) or 6
    local dr = emu_pt(d.distR) or 6
    local dt = emu_pt(d.distT) or 2
    local db = emu_pt(d.distB) or 4

    local extra_style = nil
    local wcls = {}
    if wt == "square" or wt == "tight" or wt == "through" then
      local side = (h_align == "right") and "right" or "left"
      wcls[#wcls + 1] = "docx-wrap-" .. side
      local m_css = side == "left"
        and string.format("margin:%spt %spt %spt 0;", fmt(dt), fmt(dr), fmt(db))
        or string.format("margin:%spt 0 %spt %spt;", fmt(dt), fmt(db), fmt(dl))
      local shape_css = ""
      if (wt == "tight" or wt == "through") and type(d.wrap.polygon) == "table" and #d.wrap.polygon >= 3 then
        local pts = {}
        for _, pt in ipairs(d.wrap.polygon) do
          local px = math.max(0, math.min(100, (tonumber(pt.x) or 0) / 216))
          local py = math.max(0, math.min(100, (tonumber(pt.y) or 0) / 216))
          pts[#pts + 1] = fmt(px) .. "% " .. fmt(py) .. "%"
        end
        shape_css = "shape-outside:polygon(" .. table.concat(pts, ",") .. ");shape-margin:6pt;"
      end
      extra_style = string.format("float:%s;%s%s", side, m_css, shape_css)
      host_mode = "float"
    elseif wt == "topAndBottom" then
      wcls[#wcls + 1] = "docx-wrap-block"
      if h_align == "center" then
        extra_style = string.format("display:block;margin:%spt auto %spt;", fmt(dt), fmt(db))
      elseif h_align == "right" then
        extra_style = string.format("display:block;margin:%spt 0 %spt auto;", fmt(dt), fmt(db))
      else
        extra_style = string.format("display:block;margin:%spt 0 %spt;", fmt(dt), fmt(db))
      end
      local alignment = (h_align == "right" or h_align == "center") and h_align or "left"
      extra_style = extra_style .. "clear:both;text-align:" .. alignment .. ";"
    elseif wt == "none" then
      local behind = d.behindDoc == "1" or d.behindDoc == "true"
      overlay_z = behind and 0 or 2
      local pw = page_text_width_pt(protocol)
      local left_pct = 35
      if h_off then
        left_pct = math.max(0, math.min(100 - (w / pw) * 100, (h_off / pw) * 100))
      end
      extra_style = string.format(
        "position:absolute;left:%s%%;top:%spt;z-index:%d;margin:0;pointer-events:none;",
        fmt(left_pct), fmt(v_off or 0), overlay_z
      )
      host_mode = "overlay:" .. fmt(h + (v_off or 0))
    end

    if extra_style then
      if node.t == "Image" then
        node.attributes["style"] = (node.attributes["style"] or "") .. extra_style
        for _, c in ipairs(wcls) do node.classes:insert(c) end
      else
        node = pandoc.Span({ node }, pandoc.Attr("", wcls, { style = extra_style }))
      end
    end
  end

  return node, host_mode
end

-- Split UTF-8 text cleanly around half character count
local function split_utf8_at(s, target_chars)
  local n = utf8.len(s) or #s
  if n <= target_chars or target_chars <= 0 then
    return s, ""
  end
  local off = utf8.offset(s, target_chars + 1)
  if not off then return s, "" end
  return s:sub(1, off - 1), s:sub(off)
end

local function make_linked_pair(d1, d2, span1, protocol, deps)
  local w1 = emu_pt(d1.cx) or 198
  local h1 = emu_pt(d1.cy) or 85
  local w2 = emu_pt(d2.cx) or 198
  local h2 = emu_pt(d2.cy) or 85
  local full_txt = pandoc.utils.stringify(span1.content or {})
  local total_len = utf8.len(full_txt) or #full_txt
  local ratio = w1 / math.max(1, w1 + w2)
  local split_at = math.floor(total_len * ratio + 0.5)
  local left_txt, right_txt = split_utf8_at(full_txt, split_at)

  local function box_style(d, w, h)
    local bg = "transparent"
    if type(d.fill) == "table" and d.fill["type"] == "solid" then
      local c = resolve_dml_color(d.fill.color, protocol, deps)
      if c then bg = c.css end
    end
    local bdr = "0.75pt solid #2E75B6"
    if type(d.ln) == "table" and not (type(d.ln.fill) == "table" and d.ln.fill["type"] == "none") then
      local bw = emu_pt(d.ln.w) or 0.75
      local bc = "#2E75B6"
      if type(d.ln.fill) == "table" and d.ln.fill["type"] == "solid" then
        local c = resolve_dml_color(d.ln.fill.color, protocol, deps)
        if c then bc = c.css end
      end
      bdr = string.format("%spt solid %s", fmt(bw), bc)
    end
    return string.format(
      "flex:1 1 %spt;min-width:0;min-height:%spt;box-sizing:border-box;padding:4pt 7pt;background-color:%s;border:%s;font-size:9pt;line-height:1.35;",
      fmt(w), fmt(h), bg, bdr
    )
  end

  local left_box = pandoc.Span(
    { pandoc.Span({ pandoc.Str(left_txt) }, pandoc.Attr("", { "docx-txbx-p" }, {})) },
    pandoc.Attr("", { "docx-textbox", "docx-txbx-linked-cell" }, { style = box_style(d1, w1, h1) })
  )
  local right_box = pandoc.Span(
    { pandoc.Span({ pandoc.Str(right_txt) }, pandoc.Attr("", { "docx-txbx-p" }, {})) },
    pandoc.Attr("", { "docx-textbox", "docx-txbx-linked-cell" }, { style = box_style(d2, w2, h2) })
  )
  return pandoc.Span(
    { left_box, right_box },
    pandoc.Attr("", { "docx-txbx-linked" }, { style = "display:flex;gap:10pt;align-items:stretch;width:100%;margin:4pt 0;" })
  )
end

function M.process_para(para_el, protocol, config, deps)
  if not para_el or not para_el.content then return para_el, nil end
  local drawings = type(protocol) == "table" and protocol.drawings
  if type(drawings) ~= "table" then return para_el, nil end

  local inls = para_el.content
  -- Pre-scan for linked textbox pairs (txbxId == linkedTxbx.id) in this paragraph
  local linked_skip = {}
  local linked_pair_for = {}
  for i = 1, #inls do
    local el = inls[i]
    if el.t == "Span" and has_class(el, "docx-drawing-obj") then
      local did = el.attributes and el.attributes["data-docx-drawing-id"]
      local d = did and drawings[did]
      if d and d.txbxId then
        for j = i + 1, #inls do
          local el2 = inls[j]
          if el2.t == "Span" and has_class(el2, "docx-drawing-obj") then
            local did2 = el2.attributes and el2.attributes["data-docx-drawing-id"]
            local d2 = did2 and drawings[did2]
            if d2 and type(d2.linkedTxbx) == "table" and d2.linkedTxbx.id == d.txbxId then
              linked_pair_for[i] = { idx2 = j, d1 = d, d2 = d2, span1 = el }
              linked_skip[j] = true
              break
            end
          end
        end
      end
    end
  end

  local out = pandoc.List()
  local has_float = false
  local overlay_min_h = 0
  local has_overlay = false
  local overlay_nodes = pandoc.List()
  local text_nodes = pandoc.List()

  for i = 1, #inls do
    local el = inls[i]
    if linked_skip[i] then
      -- merged into source box
    elseif linked_pair_for[i] then
      local pair = linked_pair_for[i]
      local merged = make_linked_pair(pair.d1, pair.d2, pair.span1, protocol, deps)
      out:insert(merged)
      text_nodes:insert(merged)
    elseif el.t == "Link" then
      -- Keep one link around all of its text and pictures, in the original order.
      for j, child in ipairs(el.content) do
        if child.t == "Image" then
          local did = child.attributes["data-docx-drawing-id"]
          local d = did and drawings[did]
          if d then
            local picture, mode = render_picture_image(did, d, child, protocol, deps)
            el.content[j] = picture
            if mode == "float" then
              has_float = true
            elseif type(mode) == "string" and mode:sub(1, 8) == "overlay:" then
              has_overlay = true
              overlay_min_h = math.max(overlay_min_h, tonumber(mode:sub(9)) or 60)
            end
          end
        end
      end
      out:insert(el)
      text_nodes:insert(el)
    elseif el.t == "Image" and el.attributes and el.attributes["data-docx-drawing-id"] then
      local did = el.attributes["data-docx-drawing-id"]
      local d = drawings[did]
      if d then
        local node, hmode = render_picture_image(did, d, el, protocol, deps)
        out:insert(node)
        if hmode == "float" then
          has_float = true
          text_nodes:insert(node)
        elseif type(hmode) == "string" and hmode:sub(1, 8) == "overlay:" then
          has_overlay = true
          local mh = tonumber(hmode:sub(9)) or 60
          if mh > overlay_min_h then overlay_min_h = mh end
          overlay_nodes:insert(node)
        else
          text_nodes:insert(node)
        end
      else
        out:insert(el)
        text_nodes:insert(el)
      end
    elseif el.t == "Span" and has_class(el, "docx-drawing-obj") then
      local did = el.attributes and el.attributes["data-docx-drawing-id"]
      local d = did and drawings[did]
      if d then
        local k = d.kind
        local ctx_id = el.attributes["data-docx-context"]
        local node, hmode = el, nil
        if k == "shape" then
          local w = emu_pt(d.cx) or 80
          local h = emu_pt(d.cy) or 50
          local svg_ctx = make_svg_ctx(did)
          local inner = render_shape_svg_elem(d, w, h, svg_ctx, protocol, deps, 0, 0)
          local sw = (type(d.ln) == "table" and emu_pt(d.ln.w)) or 1
          local pad = math.max(6, sw * 3.2)
          if d.outerShdw then
            pad = math.max(pad, (emu_pt(d.outerShdw.dist) or 3) + (emu_pt(d.outerShdw.blurRad) or 4) + 4)
          end
          local defs_xml = #svg_ctx.defs > 0 and ("<defs>" .. table.concat(svg_ctx.defs) .. "</defs>") or ""
          local svg = string.format(
            '<svg xmlns="http://www.w3.org/2000/svg" class="docx-drawing-svg" viewBox="%s %s %s %s" style="width:%spt;height:auto;max-width:100%%;display:inline-block;vertical-align:middle;margin:2pt 4pt;">%s%s</svg>',
            fmt(-pad), fmt(-pad), fmt(w + pad * 2), fmt(h + pad * 2), fmt(w + pad * 2), defs_xml, inner
          )
          node = pandoc.RawInline("html", svg)
        elseif k == "wordart" then
          node = pandoc.RawInline("html", render_wordart_svg(did, d, protocol, deps))
        elseif k == "smartart" then
          node = pandoc.RawInline("html", render_smartart_svg(did, d, protocol, deps))
        elseif k == "chart" and deps and deps.chart then
          local svg_html = deps.chart.render_chart_svg(did, d, protocol, deps)
          local wrap_t = d.placement == "anchor" and type(d.wrap) == "table" and d.wrap.type or nil
          if wrap_t == "square" or wrap_t == "tight" or wrap_t == "through" then
            local h_align = type(d.positionH) == "table" and d.positionH.align or nil
            local side = (h_align == "right") and "right" or "left"
            local w_pt = emu_pt(d.cx) or 320
            local decls = {
              { property = "display", value = "block" },
              { property = "float", value = side },
              { property = "width", value = fmt(w_pt) .. "pt" },
              { property = "max-width", value = "100%" },
              { property = "margin", value = side == "left" and "2pt 8pt 4pt 0" or "2pt 0 4pt 8pt" },
            }
            local wcls = deps.css.register(decls)
            node = pandoc.Span({ pandoc.RawInline("html", svg_html) }, pandoc.Attr("", { "docx-drawing-wrap", "docx-chart-float", wcls }, {}))
            hmode = "float"
          else
            node = pandoc.RawInline("html", svg_html)
          end
        elseif k == "group" or k == "canvas" then
          node = render_composite(did, d, el, protocol, deps)
          -- Keep a short inline prefix on the bottom line, as in Word.
          if d.placement == "inline" and #inls == 2 and i == 2 and
              (inls[1].t == "Str" or inls[1].t == "Span") then
            local label = pandoc.utils.stringify(inls[1])
            if label:match("^%S+$") and (utf8.len(label) or 13) <= 12 then
              node.attributes.style = node.attributes.style .. "min-width:0;"
              node = pandoc.Span({out[1], node}, pandoc.Attr("", {"docx-inline-scene"},
                {style="display:grid;grid-template-columns:fit-content(45%) minmax(0,1fr);align-items:end;overflow-wrap:anywhere;"}))
              out:remove(1)
              text_nodes:remove(1)
            end
          end
        elseif k == "textbox" then
          -- Nested pictures are not paragraph siblings. Resolve their own IDs.
          el = el:walk({Image = function(img)
            local id = img.attributes["data-docx-drawing-id"]
            local meta = id and drawings[id]
            if meta then
              local picture = render_picture_image(id, meta, img, protocol, deps)
              return picture
            end
          end})
          node, hmode = render_textbox_span(did, d, el, protocol, deps)
        elseif k == "vml" then
          node, hmode = render_vml_object(did, d, el, protocol, deps)
        end
        -- Preserve data-docx-context if paragraph had no other runs
        if ctx_id and node.t == "RawInline" then
          node = pandoc.Span({ node }, pandoc.Attr("", { "docx-drawing-wrap" }, { ["data-docx-context"] = ctx_id }))
        elseif ctx_id and node.attributes and not node.attributes["data-docx-context"] then
          node.attributes["data-docx-context"] = ctx_id
        end
        out:insert(node)
        if hmode == "float" then
          has_float = true
          text_nodes:insert(node)
        elseif hmode == "overlay" then
          has_overlay = true
          overlay_nodes:insert(node)
        else
          text_nodes:insert(node)
        end
      else
        out:insert(el)
        text_nodes:insert(el)
      end
    else
      out:insert(el)
      text_nodes:insert(el)
    end
  end

  if has_overlay then
    local combined = pandoc.List()
    for _, ov in ipairs(overlay_nodes) do
      combined:insert(ov)
    end
    combined:insert(pandoc.Span(text_nodes, pandoc.Attr("", { "docx-wrap-none-text" }, {})))
    para_el.content = combined
    return para_el, {
      host_class = "docx-wrap-none-host",
      min_height_pt = overlay_min_h > 0 and fmt(overlay_min_h) .. "pt" or nil,
    }
  end

  para_el.content = out
  if has_float then
    return para_el, { host_class = "docx-wrap-host" }
  end
  return para_el, nil
end

return M
