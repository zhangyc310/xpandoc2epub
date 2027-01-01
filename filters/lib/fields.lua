-- pandoc-plus · filters/lib/fields.lua
-- Generic DOCX field & cross-reference normalization for reflowable EPUB/HTML.
-- Supports two modes via --field-page-mode (default: "reflow"; alternative: "preserve"):
--   - reflow: honor TOC \z (w:webHidden) by hiding dot leaders & page numbers;
--             replace INDEX paper page numbers with clickable [1], [2] -> #docx-xe-N links;
--             style MERGEFIELD placeholders and PAGE/NUMPAGES snapshots semantically.
--   - preserve: retain TOC/INDEX dot leaders & original page numbers while fixing
--               Link-wrapped tab leaders and making INDEX page numbers clickable.

local M = {}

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

local function add_class(el, cls)
  if not el or not cls or cls == "" then
    return
  end
  if not el.classes then
    el.classes = pandoc.List()
  end
  if not has_class(el, cls) then
    el.classes:insert(cls)
  end
end

local function trim(s)
  if type(s) ~= "string" then
    return ""
  end
  return (s:gsub("^%s+", ""):gsub("%s+$", ""))
end

local function stringify(v)
  if v == nil then
    return ""
  end
  if pandoc and pandoc.utils and pandoc.utils.stringify then
    local ok, s = pcall(pandoc.utils.stringify, v)
    if ok and type(s) == "string" then
      return s
    end
  end
  return ""
end

local function contains_class(inlines, cls)
  if type(inlines) ~= "table" then
    return false
  end
  for i = 1, #inlines do
    local el = inlines[i]
    if el.t == "Span" or el.t == "Link" then
      if has_class(el, cls) then
        return true
      end
      if el.content and contains_class(el.content, cls) then
        return true
      end
    end
  end
  return false
end

local function contains_web_hidden(inlines)
  if type(inlines) ~= "table" then
    return false
  end
  for i = 1, #inlines do
    local el = inlines[i]
    if el.t == "Span" or el.t == "Link" then
      local wh = el.attributes and el.attributes["data-docx-web-hidden"]
      if wh == "true" then
        return true
      end
      if el.content and contains_web_hidden(el.content) then
        return true
      end
    end
  end
  return false
end

local function index_xe_inlines(inlines, state)
  if type(inlines) ~= "table" then
    return
  end
  for i = 1, #inlines do
    local el = inlines[i]
    if el.t == "Span" and has_class(el, "indexref") then
      state.xe_counter = state.xe_counter + 1
      local id = el.identifier
      if not id or id == "" then
        id = "docx-xe-" .. tostring(state.xe_counter)
        el.identifier = id
      end
      local entry = el.attributes and el.attributes.entry or ""
      local key = trim(entry)
      if key ~= "" then
        if not state.xe_map[key] then
          state.xe_map[key] = {}
        end
        local list = state.xe_map[key]
        list[#list + 1] = { id = id, entry = entry }
      end
    elseif el.t == "Note" and el.content then
      M.index_xe_blocks(el.content, state)
    elseif el.content and type(el.content) == "table" then
      index_xe_inlines(el.content, state)
    end
  end
end

function M.index_xe_blocks(blocks, state)
  if type(blocks) ~= "table" then
    return
  end
  for i = 1, #blocks do
    local b = blocks[i]
    local t = b.t
    if t == "Para" or t == "Plain" or t == "Header" then
      index_xe_inlines(b.content, state)
    elseif t == "Div" or t == "BlockQuote" then
      M.index_xe_blocks(b.content, state)
    elseif t == "BulletList" or t == "OrderedList" then
      for j = 1, #b.content do
        M.index_xe_blocks(b.content[j], state)
      end
    elseif t == "DefinitionList" then
      for j = 1, #b.content do
        index_xe_inlines(b.content[j][1], state)
        for k = 1, #b.content[j][2] do
          M.index_xe_blocks(b.content[j][2][k], state)
        end
      end
    elseif t == "LineBlock" then
      for j = 1, #b.content do
        index_xe_inlines(b.content[j], state)
      end
    elseif t == "Figure" then
      if b.caption then
        if b.caption.long then M.index_xe_blocks(b.caption.long, state) end
        if b.caption.short then index_xe_inlines(b.caption.short, state) end
      end
      if b.content then M.index_xe_blocks(b.content, state) end
    elseif t == "Table" then
      local function walk_rows(rows)
        if not rows then return end
        for r = 1, #rows do
          local row = rows[r]
          if row.cells then
            for c = 1, #row.cells do
              M.index_xe_blocks(row.cells[c].contents, state)
            end
          end
        end
      end
      if b.caption and b.caption.long then M.index_xe_blocks(b.caption.long, state) end
      if b.head and b.head.rows then walk_rows(b.head.rows) end
      if b.bodies then
        for j = 1, #b.bodies do
          walk_rows(b.bodies[j].head)
          walk_rows(b.bodies[j].body)
        end
      end
      if b.foot and b.foot.rows then walk_rows(b.foot.rows) end
    end
  end
end

function M.resolve_hyperlink_color(protocol, theme_mod)
  if type(protocol) == "table" and type(protocol.theme) == "table" and theme_mod and theme_mod.resolve_color then
    local res = theme_mod.resolve_color({ themeColor = "hyperlink" }, protocol.theme)
    if res and type(res.effective) == "string" and res.effective:match("^%x%x%x%x%x%x$") then
      return "#" .. res.effective:upper()
    end
  end
  return "#467886"
end

function M.new_state(blocks, protocol, config, theme_mod, css_mod)
  local state = {
    xe_counter = 0,
    xe_map = {},
    index_l1 = nil,
    hyperlink_color = M.resolve_hyperlink_color(protocol, theme_mod),
    css_mod = css_mod,
    link_cls = nil,
  }
  M.index_xe_blocks(blocks, state)
  return state
end

local function get_link_cls(state)
  if not state then
    return nil
  end
  if state.link_cls == nil and state.css_mod and state.css_mod.register and state.hyperlink_color then
    state.link_cls = state.css_mod.register({
      { property = "color", value = state.hyperlink_color },
      { property = "text-decoration-line", value = "underline" },
    }) or false
  end
  return state.link_cls or nil
end

function M.apply_doc_props_meta(doc, protocol)
  local dp = type(protocol) == "table" and (protocol.docProps or protocol["doc-props"]) or nil
  if type(dp) ~= "table" or type(doc.meta) ~= "table" then
    return
  end
  local function is_empty_meta(v)
    if v == nil then return true end
    return trim(stringify(v)) == ""
  end
  if is_empty_meta(doc.meta.title) and type(dp.title) == "string" and trim(dp.title) ~= "" then
    doc.meta.title = pandoc.MetaInlines({ pandoc.Str(trim(dp.title)) })
  end
  if is_empty_meta(doc.meta.author) and type(dp.creator) == "string" and trim(dp.creator) ~= "" then
    doc.meta.author = pandoc.MetaList({ pandoc.MetaInlines({ pandoc.Str(trim(dp.creator)) }) })
  end
  if is_empty_meta(doc.meta.subject) and type(dp.subject) == "string" and trim(dp.subject) ~= "" then
    doc.meta.subject = pandoc.MetaString(trim(dp.subject))
  end
  if is_empty_meta(doc.meta.keywords) and type(dp.keywords) == "string" and trim(dp.keywords) ~= "" then
    local parts = pandoc.List()
    for token in dp.keywords:gmatch("[^;；,，]+") do
      local t = trim(token)
      if t ~= "" then
        parts:insert(pandoc.MetaInlines({ pandoc.Str(t) }))
      end
    end
    if #parts > 0 then
      doc.meta.keywords = pandoc.MetaList(parts)
    end
  end
end

local function parse_docvariable_name(instr)
  local rest = trim(instr):gsub("^[Dd][Oo][Cc][Vv][Aa][Rr][Ii][Aa][Bb][Ll][Ee]%s+", "")
  local q = rest:match('^"([^"]+)"')
  if q then return q end
  return rest:match("^([^%s\\]+)")
end

local function parse_docproperty_name(instr)
  local rest = trim(instr):gsub("^[Dd][Oo][Cc][Pp][Rr][Oo][Pp][Ee][Rr][Tt][Yy]%s+", "")
  local q = rest:match('^"([^"]+)"')
  if q then return q end
  return rest:match("^([^%s\\]+)")
end

local function eval_dirty_field(kind, instr, protocol, config)
  local dp = type(protocol) == "table" and (protocol.docProps or protocol["doc-props"]) or {}
  local settings = type(protocol) == "table" and protocol.settings or {}
  local dvars = type(settings) == "table" and settings.docVars or {}
  if kind == "TITLE" and type(dp.title) == "string" and dp.title ~= "" then
    return dp.title
  elseif kind == "SUBJECT" and type(dp.subject) == "string" and dp.subject ~= "" then
    return dp.subject
  elseif kind == "AUTHOR" and type(dp.creator) == "string" and dp.creator ~= "" then
    return dp.creator
  elseif kind == "KEYWORDS" and type(dp.keywords) == "string" and dp.keywords ~= "" then
    return dp.keywords
  elseif kind == "FILENAME" and type(config.input_filename) == "string" and config.input_filename ~= "" then
    return config.input_filename
  elseif kind == "CREATEDATE" and type(dp.created) == "string" and dp.created ~= "" then
    local ymd = dp.created:match("^(%d%d%d%d%-%d%d%-%d%d)")
    return ymd or dp.created
  elseif kind == "DOCVARIABLE" then
    local name = parse_docvariable_name(instr)
    if name and type(dvars[name]) == "string" and dvars[name] ~= "" then
      return dvars[name]
    end
  elseif kind == "DOCPROPERTY" then
    local name = parse_docproperty_name(instr)
    if name then
      local lk = name:lower()
      if lk == "title" and dp.title then return dp.title end
      if lk == "subject" and dp.subject then return dp.subject end
      if lk == "author" and dp.creator then return dp.creator end
      if lk == "keywords" and dp.keywords then return dp.keywords end
      if type(dvars[name]) == "string" and dvars[name] ~= "" then return dvars[name] end
    end
  end
  return nil
end

function M.decorate_inline(el, protocol, config, field_state)
  if not el then
    return el
  end
  local mode = (config and config.field_page_mode) or "reflow"
  if el.t == "Span" and has_class(el, "docx-field") then
    local kind = el.attributes and el.attributes["data-docx-field"] or ""
    local instr = el.attributes and el.attributes["data-docx-field-instr"] or ""
    if trim(stringify(el.content)) == "" then
      local fallback = eval_dirty_field(kind, instr, protocol, config)
      if fallback and fallback ~= "" then
        el.content = pandoc.List({ pandoc.Str(fallback) })
      end
    end
    if kind == "MERGEFIELD" then
      el.attributes["title"] = "邮件合并占位符：" .. instr
      if mode == "reflow" then
        add_class(el, "docx-field-mergefield")
      end
    elseif kind == "PAGE" or kind == "NUMPAGES" or kind == "SECTIONPAGES" then
      if mode == "reflow" then
        add_class(el, "docx-field-print-snapshot")
        el.attributes["data-docx-field-note"] = "print-snapshot"
        el.attributes["title"] = "Word 原稿页码快照（流式 EPUB 无固定页码）"
      end
    elseif kind == "=" or kind == "IF" or kind == "DOCVARIABLE" or kind == "DOCPROPERTY" then
      if instr ~= "" then
        el.attributes["title"] = "域指令：" .. instr
      end
    end
    -- Upgrade REF/PAGEREF without \h to clickable Link when target anchor exists
    if has_class(el, "docx-field-ref") or has_class(el, "docx-field-pageref") then
      local tgt = el.attributes and el.attributes["data-docx-ref-target"]
      if tgt and tgt ~= "" then
        local title = has_class(el, "docx-field-pageref")
          and ("跳转至目标位置（Word 原稿第 " .. trim(stringify(el.content)) .. " 页）")
          or "跳转至交叉引用目标"
        local attr = el.attr:clone()
        local lcls = get_link_cls(field_state)
        if lcls then
          attr.classes:insert(lcls)
        end
        return pandoc.Link(el.content, "#" .. tgt, title, attr)
      end
    end
    return el
  elseif el.t == "Link" and (has_class(el, "docx-field-ref") or has_class(el, "docx-field-pageref")) then
    if not el.title or el.title == "" then
      if has_class(el, "docx-field-pageref") then
        el.title = "跳转至目标位置（Word 原稿第 " .. trim(stringify(el.content)) .. " 页）"
      else
        el.title = "跳转至交叉引用目标"
      end
    end
    local lcls = get_link_cls(field_state)
    if lcls then
      add_class(el, lcls)
    end
    return el
  end
  return el
end

local function unwrap_toc_inner(inlines, strip_web_hidden)
  local out = pandoc.List()
  local function walk(list, inside_hidden, page_ref)
    for i = 1, #list do
      local el = list[i]
      if el.t == "Span" and has_class(el, "docx-field-toc") then
        walk(el.content or {}, inside_hidden)
      elseif el.t == "Link" and has_class(el, "docx-field-pageref") then
        if not strip_web_hidden then
          -- Unwrap inner PAGEREF Link so HTML5 never nests <a> inside <a>
          walk(el.content or {}, inside_hidden, true)
        end
      elseif el.t == "Link" then
        local cloned = el:clone()
        cloned.content = unwrap_toc_inner(el.content or {}, strip_web_hidden)
        out:insert(cloned)
      elseif el.t == "Span" then
        local wh = el.attributes and el.attributes["data-docx-web-hidden"] == "true"
        -- Only the cached page and its empty tab may opt back in.
        local tab = #el.content == 1 and el.content[1].t == "Span"
          and has_class(el.content[1], "docx-tab") and #el.content[1].content == 0
        if (page_ref or tab) and wh and not strip_web_hidden then
          el.attributes["data-docx-web-hidden"] = "false"
        end
        local hidden_now = inside_hidden or wh
        if strip_web_hidden and (hidden_now or has_class(el, "docx-tab")) then
          -- omit webHidden tab / page number in reflow mode
        elseif strip_web_hidden and el.content and contains_web_hidden(el.content) then
          local sub = unwrap_toc_inner(el.content, true)
          if #sub > 0 then
            local cloned = el:clone()
            cloned.content = sub
            out:insert(cloned)
          end
        else
          out:insert(el)
        end
      else
        if not (strip_web_hidden and inside_hidden) then
          out:insert(el)
        end
      end
    end
  end
  walk(inlines, false)
  if strip_web_hidden then
    while #out > 0 and (out[#out].t == "Space" or out[#out].t == "SoftBreak") do
      out:remove(#out)
    end
  end
  return out
end

local function unwrap_field_span(inlines, span_cls)
  local out = pandoc.List()
  for i = 1, #inlines do
    local el = inlines[i]
    if el.t == "Span" and has_class(el, span_cls) then
      local sub = unwrap_field_span(el.content or {}, span_cls)
      for j = 1, #sub do
        out:insert(sub[j])
      end
    else
      out:insert(el)
    end
  end
  return out
end

local function extract_toc_instr(inlines)
  for i = 1, #inlines do
    local el = inlines[i]
    if el.t == "Span" and has_class(el, "docx-field-toc") then
      return el.attributes and el.attributes["data-docx-field-instr"] or ""
    end
  end
  return nil
end

local function parse_index_level(para_style_id, para_style_name)
  local nm = type(para_style_name) == "string" and para_style_name:lower() or ""
  local lvl = nm:match("^index%s+(%d+)$")
  if lvl then return tonumber(lvl) end
  local sid = type(para_style_id) == "string" and para_style_id or ""
  if sid == "10" then return 1 end
  if sid == "20" then return 2 end
  if sid == "30" then return 3 end
  return nil
end

local function build_index_ref_link(label, target_id, title_text, field_state)
  local attr = pandoc.Attr("", { "docx-index-ref" }, {})
  local lcls = get_link_cls(field_state)
  if lcls then
    attr.classes:insert(lcls)
  end
  return pandoc.Link({ pandoc.Str(label) }, "#" .. target_id, title_text, attr)
end

function M.preprocess_para(para_el, info, config, field_state, para_mod)
  if not para_el or para_el.t ~= "Para" then
    return nil
  end
  local mode = (config and config.field_page_mode) or "reflow"
  local pstyle_name = info and info.paraStyleName or nil
  local pstyle_id = info and info.paraStyleId or nil
  local lname = type(pstyle_name) == "string" and pstyle_name:lower() or ""

  -- 1. TOC field / toc N paragraph
  local toc_instr = extract_toc_instr(para_el.content)
  local is_toc = toc_instr ~= nil or lname:match("^toc%s+%d+$") ~= nil
  if is_toc then
    if trim(stringify(para_el.content)) == "" then
      return { drop = true }
    end
    local has_z = toc_instr and toc_instr:find("\\z", 1, true) ~= nil
    local has_wh = contains_web_hidden(para_el.content)
    local strip_wh = (mode == "reflow") and (has_z or has_wh)
    para_el.content = unwrap_toc_inner(para_el.content, strip_wh)
    return {
      suppress_tabs = strip_wh,
      extra_para_cls = "docx-toc-entry",
    }
  end

  -- 2. INDEX field / index N paragraph
  local has_idx_span = contains_class(para_el.content, "docx-field-index")
  local idx_lvl = parse_index_level(pstyle_id, pstyle_name)
  if has_idx_span or idx_lvl then
    if trim(stringify(para_el.content)) == "" then
      return { drop = true }
    end
    para_el.content = unwrap_field_span(para_el.content, "docx-field-index")
    local segs = para_mod and para_mod.split_on_tabs and para_mod.split_on_tabs(para_el.content) or nil
    if segs and #segs >= 2 and field_state then
      local left_ils = segs[1]
      local right_ils = segs[#segs]
      local term = trim(stringify(left_ils))
      local lvl = idx_lvl or 1
      if lvl == 1 then
        field_state.index_l1 = term
      end
      local full_key = (lvl >= 2 and field_state.index_l1 and field_state.index_l1 ~= "")
        and (field_state.index_l1 .. ":" .. term)
        or term
      local hits = field_state.xe_map[full_key] or field_state.xe_map[term]
      local new_right = pandoc.List()
      if hits and #hits > 0 then
        if mode == "reflow" then
          for k = 1, #hits do
            if k > 1 then
              new_right:insert(pandoc.Str(","))
              new_right:insert(pandoc.Space())
            end
            new_right:insert(build_index_ref_link(
              "[" .. tostring(k) .. "]",
              hits[k].id,
              "跳转至索引位置 " .. tostring(k),
              field_state
            ))
          end
        else
          local raw_right = trim(stringify(right_ils))
          local toks = {}
          for tok in raw_right:gmatch("[^,，]+") do
            local tt = trim(tok)
            if tt ~= "" then toks[#toks + 1] = tt end
          end
          if #toks > 0 then
            for k = 1, #toks do
              if k > 1 then
                new_right:insert(pandoc.Str(","))
                new_right:insert(pandoc.Space())
              end
              if hits[k] then
                new_right:insert(build_index_ref_link(
                  toks[k],
                  hits[k].id,
                  "跳转至索引位置（原稿第 " .. toks[k] .. " 页）",
                  field_state
                ))
              else
                new_right:insert(pandoc.Str(toks[k]))
              end
            end
          else
            new_right = right_ils
          end
        end
      else
        new_right = right_ils
      end
      local rebuilt = pandoc.List()
      for j = 1, #left_ils do
        rebuilt:insert(left_ils[j])
      end
      rebuilt:insert(pandoc.Span({}, pandoc.Attr("", { "docx-tab" }, {})))
      for j = 1, #new_right do
        rebuilt:insert(new_right[j])
      end
      para_el.content = rebuilt
      return {
        extra_para_cls = "docx-index-entry",
      }
    end
  end

  return nil
end

return M
