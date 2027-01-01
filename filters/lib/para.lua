-- pandoc-plus · filters/lib/para.lua
-- Paragraph-level style CSS, tab stops, border boxes, drop caps, CJK layout, and outline levels.

local M = {}

local QUOTE_STYLES = {
  ["Quote"] = true,
  ["Block Text"] = true,
  ["BlockText"] = true,
  ["Block Quote"] = true,
  ["BlockQuote"] = true,
  ["Block Quotation"] = true,
  ["Intense Quote"] = true,
  ["IntenseQuote"] = true,
}

local function fmt_num(n)
  local s = string.format("%.3f", n):gsub("0+$", ""):gsub("%.$", "")
  if s == "-0" or s == "" then
    return "0"
  end
  return s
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

local function find_source_runs(inlines, out)
  out = out or {}
  if not inlines then
    return out
  end
  for i = 1, #inlines do
    local el = inlines[i]
    if el.t == "Span" or el.t == "Image" then
      local attrs = el.attributes
      if attrs and (attrs["data-docx-context"] or attrs["data-docx-rid"]) then
        out[#out + 1] = el
      elseif el.content then
        find_source_runs(el.content, out)
      end
    elseif el.content and type(el.content) == "table" then
      find_source_runs(el.content, out)
    end
  end
  return out
end

local function lookup_context(protocol, ctx_id)
  if not ctx_id or ctx_id == "" or type(protocol) ~= "table" then
    return nil
  end
  local bag = protocol.contexts
  if type(bag) == "table" then
    return bag[ctx_id]
  end
  return nil
end

local function style_name_for(protocol, style_id)
  if not style_id or type(protocol) ~= "table" or type(protocol.styles) ~= "table" then
    return nil
  end
  local st = protocol.styles[tostring(style_id)]
  return st and st.name or nil
end

function M.is_quote_style(protocol, style_id)
  if not style_id then
    return false
  end
  if QUOTE_STYLES[tostring(style_id)] then
    return true
  end
  local nm = style_name_for(protocol, style_id)
  return nm and QUOTE_STYLES[tostring(nm)] or false
end

-- Identify effective context & optional dropcap info for a Para/Plain.
-- If run 1 has framePr.dropCap, run 1 is the dropCap character and run 2+ carries the body para context.
function M.inspect_para(para_el, protocol, deps)
  local runs = find_source_runs(para_el.content)
  if #runs == 0 then
    return nil
  end
  local first_ctx_id = runs[1].attributes and runs[1].attributes["data-docx-context"]
  local first_ctx = lookup_context(protocol, first_ctx_id)
  if not first_ctx then
    return nil
  end
  local dropcap = nil
  local body_ctx = first_ctx
  if type(first_ctx.pPr) == "table" and type(first_ctx.pPr.framePr) == "table" then
    local dc = first_ctx.pPr.framePr.dropCap
    if dc and tostring(dc):lower() ~= "none" then
      dropcap = {
        mode = tostring(dc):lower(),
        lines = tonumber(first_ctx.pPr.framePr.lines) or 3,
        hSpace = tonumber(first_ctx.pPr.framePr.hSpace) or 0,
      }
      for i = 2, #runs do
        local cid = runs[i].attributes and runs[i].attributes["data-docx-context"]
        local c = lookup_context(protocol, cid)
        if c and cid ~= first_ctx_id then
          body_ctx = c
          break
        end
      end
    end
  end
  local res = deps.resolve.resolve_paragraph(body_ctx, protocol, {
    theme = deps.theme,
    color = deps.color,
  })
  return {
    context = body_ctx,
    resolved = res,
    effective = res.effective or {},
    paraStyleId = res.paraStyleId,
    paraStyleName = style_name_for(protocol, res.paraStyleId),
    dropcap = dropcap,
    hasTabs = type((res.effective or {}).tabs) == "table" and #(res.effective.tabs) > 0,
  }
end

local function twips_to_pt(v)
  local n = tonumber(v)
  if not n then
    return nil
  end
  return fmt_num(n / 20) .. "pt"
end

local function chars_to_em(v)
  local n = tonumber(v)
  if not n then
    return nil
  end
  return fmt_num(n / 100) .. "em"
end

local function border_css_val(b)
  local bval = tostring(b.val):lower()
  local bw = fmt_num(math.max(0.5, (tonumber(b.sz) or 4) / 8)) .. "pt"
  local bstyle = "solid"
  if bval == "double" then
    bstyle = "double"
    bw = "2.5pt"
  elseif bval == "dotted" then
    bstyle = "dotted"
  elseif bval == "dashed" or bval == "dash" then
    bstyle = "dashed"
  end
  return bw .. " " .. bstyle .. " " .. (b.color or "currentColor")
end

function M.border_key(eff)
  local pb = eff and eff.pBdrResolved
  if type(pb) ~= "table" then
    return nil
  end
  -- Bottom-only style divider (e.g. ProbeTitle) should not merge multi-paragraph boxes
  if pb.bottom and not pb.top and not pb.left and not pb.right then
    return nil
  end
  local parts = {}
  for _, s in ipairs({ "top", "left", "bottom", "right", "between" }) do
    local b = pb[s]
    if b then
      parts[#parts + 1] = s .. "=" .. b.val .. ":" .. tostring(b.sz) .. ":" .. b.color .. ":" .. tostring(b.space)
    end
  end
  local ind = eff.ind or {}
  parts[#parts + 1] = "ind=" .. tostring(ind.leftChars or ind.left or 0) .. "," .. tostring(ind.rightChars or ind.right or 0)
  local shd = eff.shdResolved
  parts[#parts + 1] = "shd=" .. (shd and shd.kind == "solid" and shd.rgb or "")
  return table.concat(parts, ";")
end

local function is_short_single_line_distribute(para_el, eff)
  if eff.jc ~= "distribute" then
    return false
  end
  local s = pandoc.utils.stringify(para_el.content or {}) or ""
  local len = utf8.len(s) or #s
  return len > 1 and len <= 24 and not s:find("%s")
end

local function split_distribute_chars(inlines)
  local out = pandoc.List()
  for i = 1, #inlines do
    local el = inlines[i]
    if el.t == "Str" then
      for _, cp in utf8.codes(el.text) do
        out:insert(pandoc.Span({ pandoc.Str(utf8.char(cp)) }, pandoc.Attr("", { "docx-dist-ch" }, {})))
      end
    elseif el.t == "Span" and el.content then
      local inner = split_distribute_chars(el.content)
      for j = 1, #inner do
        local ch_span = inner[j]
        if el.classes then
          local cls = pandoc.List()
          for k = 1, #el.classes do
            cls:insert(el.classes[k])
          end
          for k = 1, #ch_span.classes do
            cls:insert(ch_span.classes[k])
          end
          ch_span.classes = cls
        end
        out:insert(ch_span)
      end
    else
      out:insert(el)
    end
  end
  return out
end

function M.build_para_decls(eff, protocol, opts)
  opts = opts or {}
  local decls = {}
  local has_meaningful = false

  local jc = eff.jc and tostring(eff.jc):lower() or nil
  if jc == "left" then
    decls[#decls + 1] = { property = "text-align", value = "left" }
    has_meaningful = true
  elseif jc == "start" then
    decls[#decls + 1] = { property = "text-align", value = "start" }
    has_meaningful = true
  elseif jc == "center" then
    decls[#decls + 1] = { property = "text-align", value = "center" }
    has_meaningful = true
  elseif jc == "right" then
    decls[#decls + 1] = { property = "text-align", value = "right" }
    has_meaningful = true
  elseif jc == "end" then
    decls[#decls + 1] = { property = "text-align", value = "end" }
    has_meaningful = true
  elseif jc == "both" then
    if opts.spaceless_script and eff.jcFromDefaults then
      decls[#decls + 1] = { property = "text-align", value = "start" }
    else
      decls[#decls + 1] = { property = "text-align", value = "justify" }
      if opts.spaceless_script then
        decls[#decls + 1] = { property = "text-justify", value = "inter-character" }
      end
    end
  elseif jc == "distribute" then
    decls[#decls + 1] = { property = "text-align", value = "justify" }
    decls[#decls + 1] = { property = "text-align-last", value = "justify" }
    decls[#decls + 1] = { property = "text-justify", value = "inter-character" }
    has_meaningful = true
  end

  local ind = eff.ind
  if type(ind) == "table" then
    local ml = not opts.in_box and (chars_to_em(ind.leftChars) or twips_to_pt(ind.left or ind.start)) or nil
    local mr = not opts.in_box and (chars_to_em(ind.rightChars) or twips_to_pt(ind.right or ind["end"])) or nil
    if eff.bidi == true then
      ml, mr = mr, ml
    end
    local fl = chars_to_em(ind.firstLineChars) or twips_to_pt(ind.firstLine)
    local hg = chars_to_em(ind.hangingChars) or twips_to_pt(ind.hanging)
    if ml and ml ~= "0pt" and ml ~= "0em" then
      decls[#decls + 1] = { property = "margin-left", value = ml }
      has_meaningful = true
    end
    if mr and mr ~= "0pt" and mr ~= "0em" then
      decls[#decls + 1] = { property = "margin-right", value = mr }
      has_meaningful = true
    end
    if hg and hg ~= "0pt" and hg ~= "0em" then
      decls[#decls + 1] = { property = "text-indent", value = "-" .. hg }
      has_meaningful = true
    elseif fl and fl ~= "0pt" and fl ~= "0em" then
      decls[#decls + 1] = { property = "text-indent", value = fl }
      has_meaningful = true
    end
  end

  local sp = eff.spacing
  local line_pitch_pt = 15.6
  if type(protocol.pageLayout) == "table" and tonumber(protocol.pageLayout.linePitch) then
    line_pitch_pt = tonumber(protocol.pageLayout.linePitch) / 20
  end
  if type(sp) == "table" then
    if sp.line then
      local ln = tonumber(sp.line)
      local rule = sp.lineRule and tostring(sp.lineRule):lower() or "auto"
      if ln and ln > 0 then
        if rule == "auto" then
          local mult = ln / 240
          if math.abs(mult - 1.0) > 0.01 then
            decls[#decls + 1] = { property = "line-height", value = fmt_num(mult) }
            has_meaningful = true
          else
            decls[#decls + 1] = { property = "line-height", value = "1.15" }
          end
        else
          decls[#decls + 1] = { property = "line-height", value = fmt_num(ln / 20) .. "pt" }
          has_meaningful = true
        end
      end
    end

    local mt = twips_to_pt(sp.before)
    if not mt and tonumber(sp.beforeLines) then
      mt = fmt_num((tonumber(sp.beforeLines) / 100) * line_pitch_pt) .. "pt"
    end
    local mb = twips_to_pt(sp.after)
    if not mb and tonumber(sp.afterLines) then
      mb = fmt_num((tonumber(sp.afterLines) / 100) * line_pitch_pt) .. "pt"
    end
    if opts.suppress_before then
      mt = "0"
    end
    if opts.suppress_after then
      mb = "0"
    end
    if mt then
      decls[#decls + 1] = { property = "margin-top", value = mt }
      has_meaningful = true
    end
    if mb then
      decls[#decls + 1] = { property = "margin-bottom", value = mb }
      has_meaningful = true
    end
  elseif opts.suppress_before or opts.suppress_after then
    if opts.suppress_before then
      decls[#decls + 1] = { property = "margin-top", value = "0" }
    end
    if opts.suppress_after then
      decls[#decls + 1] = { property = "margin-bottom", value = "0" }
    end
    has_meaningful = true
  end

  if opts.default_zero_margins then
    local has_mt, has_mb = false, false
    for i = 1, #decls do
      if decls[i].property == "margin-top" then has_mt = true end
      if decls[i].property == "margin-bottom" then has_mb = true end
    end
    if not has_mt then
      decls[#decls + 1] = { property = "margin-top", value = "0" }
    end
    if not has_mb then
      decls[#decls + 1] = { property = "margin-bottom", value = "0" }
    end
  end

  if not opts.skip_borders and type(eff.pBdrResolved) == "table" then
    local pb = eff.pBdrResolved
    local any = false
    for _, side in ipairs({ "top", "left", "bottom", "right" }) do
      if pb[side] then
        decls[#decls + 1] = { property = "border-" .. side, value = border_css_val(pb[side]) }
        decls[#decls + 1] = {
          property = "padding-" .. side,
          value = fmt_num(math.max(1, tonumber(pb[side].space) or 1)) .. "pt",
        }
        any = true
      end
    end
    if any then
      has_meaningful = true
      if pb.bottom and not pb.top and not pb.left and not pb.right then
        decls[#decls + 1] = { property = "padding-bottom", value = "4px" }
      end
    end
  end

  if not opts.skip_shading and type(eff.shdResolved) == "table" and eff.shdResolved.kind == "solid" and eff.shdResolved.rgb then
    local rgb = eff.shdResolved.rgb:upper()
    if rgb ~= "FFFFFF" then
      decls[#decls + 1] = { property = "background-color", value = "#" .. rgb }
      has_meaningful = true
    end
  end

  if eff.pageBreakBefore == true then
    decls[#decls + 1] = { property = "break-before", value = "page" }
    decls[#decls + 1] = { property = "page-break-before", value = "always" }
    has_meaningful = true
  end
  if eff.keepNext == true then
    decls[#decls + 1] = { property = "break-after", value = "avoid" }
    decls[#decls + 1] = { property = "page-break-after", value = "avoid" }
    has_meaningful = true
  end
  if eff.keepLines == true then
    decls[#decls + 1] = { property = "break-inside", value = "avoid" }
    decls[#decls + 1] = { property = "page-break-inside", value = "avoid" }
    has_meaningful = true
  end
  if eff.widowControl == true then
    decls[#decls + 1] = { property = "orphans", value = "2" }
    decls[#decls + 1] = { property = "widows", value = "2" }
    has_meaningful = true
  elseif eff.widowControl == false and opts.explicit_widow then
    decls[#decls + 1] = { property = "orphans", value = "1" }
    decls[#decls + 1] = { property = "widows", value = "1" }
  end

  -- CJK typography
  local csc = type(protocol.settings) == "table" and protocol.settings.characterSpacingControl or nil
  if csc == "compressPunctuation" then
    decls[#decls + 1] = { property = "text-spacing-trim", value = "space-first" }
  end
  if eff.kinsoku == false then
    decls[#decls + 1] = { property = "line-break", value = "anywhere" }
    has_meaningful = true
  elseif eff.kinsoku == true or opts.has_cjk_flags then
    decls[#decls + 1] = { property = "line-break", value = "strict" }
  end
  if eff.overflowPunct == false then
    decls[#decls + 1] = { property = "hanging-punctuation", value = "none" }
    has_meaningful = true
  elseif opts.has_cjk_flags then
    decls[#decls + 1] = { property = "hanging-punctuation", value = "allow-end" }
  end
  if eff.autoSpaceDE == false and eff.autoSpaceDN == false then
    decls[#decls + 1] = { property = "text-autospace", value = "no-autospace" }
    has_meaningful = true
  elseif eff.autoSpaceDE == false then
    decls[#decls + 1] = { property = "text-autospace", value = "ideograph-numeric" }
    has_meaningful = true
  elseif eff.autoSpaceDN == false then
    decls[#decls + 1] = { property = "text-autospace", value = "ideograph-alpha" }
    has_meaningful = true
  elseif opts.has_cjk_flags or eff.autoSpaceDE == true or eff.autoSpaceDN == true then
    decls[#decls + 1] = { property = "text-autospace", value = "normal" }
  end

  if not has_meaningful then
    -- Carry alignment alone without inventing margins for an otherwise plain p.
    if jc == "both" then
      local alignment = {}
      for _, decl in ipairs(decls) do
        if decl.property == "text-align" or decl.property == "text-justify" then
          alignment[#alignment + 1] = decl
        end
      end
      return alignment, true
    end
    return nil
  end
  return decls
end

-- Split processed inlines on Span("docx-tab") markers into array of inline lists.
local function split_on_tabs(inlines)
  local segs = { pandoc.List() }
  local function append_seg(idx, item)
    segs[idx]:insert(item)
  end
  local function walk(list)
    for i = 1, #list do
      local el = list[i]
      if el.t == "Span" and has_class(el, "docx-tab") then
        -- Trim trailing hoisted Space before tab
        local cur = segs[#segs]
        if #cur > 0 and cur[#cur].t == "Space" then
          cur:remove(#cur)
        end
        segs[#segs + 1] = pandoc.List()
      elseif el.t == "Span" and el.content then
        -- Check if this Span contains any docx-tab directly
        local has_inner_tab = false
        for j = 1, #el.content do
          if el.content[j].t == "Span" and has_class(el.content[j], "docx-tab") then
            has_inner_tab = true
            break
          end
        end
        if has_inner_tab then
          local buf = pandoc.List()
          local function flush_buf()
            if #buf > 0 then
              local cloned = el:clone()
              cloned.content = buf
              append_seg(#segs, cloned)
              buf = pandoc.List()
            end
          end
          for j = 1, #el.content do
            local ch = el.content[j]
            if ch.t == "Span" and has_class(ch, "docx-tab") then
              flush_buf()
              local cur = segs[#segs]
              if #cur > 0 and cur[#cur].t == "Space" then
                cur:remove(#cur)
              end
              segs[#segs + 1] = pandoc.List()
            else
              buf:insert(ch)
            end
          end
          flush_buf()
        else
          append_seg(#segs, el)
        end
      elseif el.t == "Space" and #segs[#segs] == 0 and #segs > 1 then
        -- Drop hoisted Space right after tab
      else
        append_seg(#segs, el)
      end
    end
  end
  walk(inlines)
  return segs
end

local function page_content_width_twips(protocol)
  local pl = type(protocol) == "table" and protocol.pageLayout or nil
  if type(pl) == "table" then
    local w = tonumber(pl.pgW)
    local ml = tonumber(pl.marLeft) or 1440
    local mr = tonumber(pl.marRight) or 1440
    if w and w > (ml + mr) then
      return w - ml - mr
    end
  end
  return 9026
end

local function split_decimal_inlines(inlines)
  local txt = pandoc.utils.stringify(inlines or {})
  local dot_pos = txt:find(".", 1, true)
  if not dot_pos then
    return inlines, pandoc.List()
  end
  local int_part = txt:sub(1, dot_pos - 1)
  local frac_part = txt:sub(dot_pos)
  local attr = pandoc.Attr("", {}, {})
  for i = 1, #inlines do
    if inlines[i].t == "Span" then
      attr = inlines[i].attr
      break
    end
  end
  local int_ils = pandoc.List({ pandoc.Span({ pandoc.Str(int_part) }, attr) })
  local frac_ils = pandoc.List({ pandoc.Span({ pandoc.Str(frac_part) }, attr) })
  return int_ils, frac_ils
end

function M.split_on_tabs(inlines)
  return split_on_tabs(inlines)
end

local function unwrap_single_tab_link(inlines)
  if type(inlines) ~= "table" then
    return nil
  end
  local found = nil
  for i = 1, #inlines do
    local el = inlines[i]
    if el.t == "Link" then
      if found then
        return nil
      end
      found = el
    elseif el.t == "Space" or el.t == "SoftBreak" then
      -- ignore boundary whitespace
    elseif el.t == "Span" and (#(el.content or {}) == 0) then
      -- ignore empty anchor/indexref spans
    else
      return nil
    end
  end
  return found
end

function M.render_tab_blocks(para_el, eff, protocol, css_mod, extra_para_cls)
  local tabs = eff.tabs or {}
  local wrapped_link = nil
  local segs = split_on_tabs(para_el.content)
  if #segs <= 1 then
    local lnk = unwrap_single_tab_link(para_el.content)
    if lnk and lnk.content then
      local lsegs = split_on_tabs(lnk.content)
      if #lsegs > 1 then
        segs = lsegs
        wrapped_link = lnk
      end
    end
  end
  if #segs <= 1 or #tabs == 0 then
    return nil
  end
  local content_w = page_content_width_twips(protocol)
  local default_step = tonumber(type(protocol.settings) == "table" and protocol.settings.defaultTabStop) or 420

  -- Match each tab occurrence (segs[2], segs[3], ...) to effective tab stop.
  -- Word advances through implicit defaultTabStop positions (420, 840, ...) until reaching/passing explicit stops.
  -- If leading tabs precede text (like P52/P53 with 4 tabs for 3 stops), align the last #tabs non-empty segments
  -- to the defined explicit stops!
  local non_empty_after = 0
  for k = 2, #segs do
    if #(segs[k]) > 0 or k > (#segs - #tabs) then
      non_empty_after = non_empty_after + 1
    end
  end

  local row_children = pandoc.List()
  local is_single_right_leader = (#tabs == 1 and tostring(tabs[1].val):lower() == "right" and tabs[1].leader and tabs[1].leader ~= "none")
  local is_single_decimal = (#tabs == 1 and tostring(tabs[1].val):lower() == "decimal")

  if is_single_right_leader then
    local left_ils = segs[1]
    local right_ils = segs[#segs]
    local leader = tostring(tabs[1].leader):lower()
    local leader_cls = "docx-tab-leader-" .. leader
    local leader_text = nil
    if leader == "hyphen" then
      leader_text = string.rep("-", 160)
    elseif leader == "underscore" then
      leader_text = string.rep("_", 160)
    elseif leader == "middledot" then
      leader_text = string.rep("·", 160)
    end
    row_children:insert(pandoc.Span(left_ils, pandoc.Attr("", { "docx-tab-left" }, {})))
    if leader_text then
      row_children:insert(pandoc.Span({ pandoc.Str(leader_text) }, pandoc.Attr("", { "docx-tab-leader", "docx-tab-leader-glyph", leader_cls }, {})))
    else
      row_children:insert(pandoc.Span({}, pandoc.Attr("", { "docx-tab-leader", leader_cls }, {})))
    end
    row_children:insert(pandoc.Span(right_ils, pandoc.Attr("", { "docx-tab-right" }, {})))
    local classes = { "docx-p", "docx-tab-row", "docx-tab-leader-row" }
    if extra_para_cls then classes[#classes + 1] = extra_para_cls end
    if wrapped_link then
      local lcls = pandoc.List()
      if wrapped_link.classes then
        for _, c in ipairs(wrapped_link.classes) do
          lcls:insert(c)
        end
      end
      lcls:insert("docx-toc-leader-link")
      local link_el = pandoc.Link(
        row_children,
        wrapped_link.target,
        wrapped_link.title or "",
        pandoc.Attr(wrapped_link.identifier or "", lcls, wrapped_link.attributes or {})
      )
      return pandoc.Div({ pandoc.Para({ link_el }) }, pandoc.Attr("", classes, {}))
    end
    return pandoc.Div({ pandoc.Para(row_children) }, pandoc.Attr("", classes, {}))
  end

  if is_single_decimal then
    local pos_pct = fmt_num((tonumber(tabs[1].pos) or (content_w / 2)) / content_w * 100) .. "%"
    local label_ils = segs[1]
    local num_ils = segs[#segs]
    local int_ils, frac_ils = split_decimal_inlines(num_ils)
    local pos_cls = css_mod.register({ { property = "left", value = pos_pct } })
    local int_cls = css_mod.register({ { property = "width", value = pos_pct } })
    row_children:insert(pandoc.Span(label_ils, pandoc.Attr("", { "docx-tab-dec-label" }, {})))
    row_children:insert(pandoc.Span(int_ils, pandoc.Attr("", { "docx-tab-dec-int", int_cls or "" }, {})))
    row_children:insert(pandoc.Span(frac_ils, pandoc.Attr("", { "docx-tab-dec-frac", pos_cls or "" }, {})))
    local classes = { "docx-p", "docx-tab-row", "docx-tab-dec-row" }
    if extra_para_cls then classes[#classes + 1] = extra_para_cls end
    return pandoc.Div({ pandoc.Para(row_children) }, pandoc.Attr("", classes, {}))
  end

  -- General multi-tab stop row (left / center / right)
  local active_segs = {}
  local start_k = math.max(2, #segs - #tabs + 1)
  for idx_t = 1, #tabs do
    local seg_idx = start_k + idx_t - 1
    if seg_idx <= #segs then
      local stop = tabs[idx_t]
      local pos = tonumber(stop.pos) or (idx_t * default_step)
      local pct = math.min(100, math.max(0, pos / content_w * 100))
      local val = tostring(stop.val):lower()
      local decls = {
        { property = "position", value = "absolute" },
        { property = "white-space", value = "nowrap" },
      }
      if val == "center" then
        decls[#decls + 1] = { property = "left", value = fmt_num(pct) .. "%" }
        decls[#decls + 1] = { property = "transform", value = "translateX(-50%)" }
      elseif val == "right" then
        decls[#decls + 1] = { property = "left", value = fmt_num(pct) .. "%" }
        decls[#decls + 1] = { property = "transform", value = "translateX(-100%)" }
      else
        decls[#decls + 1] = { property = "left", value = fmt_num(pct) .. "%" }
      end
      local cls = css_mod.register(decls)
      active_segs[#active_segs + 1] = pandoc.Span(segs[seg_idx], pandoc.Attr("", { "docx-tab-stop", cls or "" }, {}))
    end
  end
  if #(segs[1]) > 0 then
    row_children:insert(pandoc.Span(segs[1], pandoc.Attr("", { "docx-tab-prefix" }, {})))
  end
  for i = 1, #active_segs do
    row_children:insert(active_segs[i])
  end
  local classes = { "docx-p", "docx-tab-row", "docx-tab-pos-row" }
  if extra_para_cls then classes[#classes + 1] = extra_para_cls end
  return pandoc.Div({ pandoc.Para(row_children) }, pandoc.Attr("", classes, {}))
end

function M.apply_dropcap(para_el, dropcap)
  if not dropcap or not para_el.content or #para_el.content == 0 then
    return nil
  end
  local first = para_el.content[1]
  if first.t ~= "Span" then
    return nil
  end
  local mode_cls = dropcap.mode == "margin" and "docx-dropcap-margin" or "docx-dropcap-drop"
  first.classes:insert("docx-dropcap")
  first.classes:insert(mode_cls)
  if dropcap.mode == "margin" then
    return { "docx-p", "docx-has-dropcap-margin" }
  end
  return { "docx-p", "docx-has-dropcap-drop" }
end

function M.apply_distribute(para_el, eff)
  if is_short_single_line_distribute(para_el, eff) then
    para_el.content = split_distribute_chars(para_el.content)
    return true
  end
  return false
end

return M
