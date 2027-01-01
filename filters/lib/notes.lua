-- Typed DOCX notes -> native Pandoc links and blocks. Let the EPUB chunker
-- resolve fragments across XHTML files. Never use a visible label as an id.
local M = {}

local names = { footnote = "脚注", endnote = "尾注" }
local function plain_label(text, class)
  return pandoc.Span({pandoc.Str(text)}, pandoc.Attr("", {class}))
end

local function make_entry(blocks, kind, label, target, ref)
  local mark = plain_label(label, "xp-note-label")
  local back = pandoc.Link({pandoc.Str("返回正文")}, "#" .. ref, "",
    pandoc.Attr("", {"xp-note-back"}, {role="doc-backlink", ["aria-label"]="返回正文 " .. names[kind] .. label}))
  local first = blocks[1]
  if first and (first.t == "Para" or first.t == "Plain") then
    first.content:insert(1, mark)
    blocks[1] = first
  else
    blocks:insert(1, pandoc.Plain({mark}))
  end
  local last = blocks[#blocks]
  if last.t == "Para" or last.t == "Plain" then
    last.content:insert(pandoc.Space())
    last.content:insert(back)
    blocks[#blocks] = last
  else
    blocks:insert(pandoc.Plain({back}))
  end
  -- EPUB 3.3 deprecates singular endnote. Its parent carries endnotes.
  local attrs = {role="listitem", ["aria-label"]=names[kind] .. label}
  if kind == "footnote" then
    attrs.role, attrs["epub:type"] = "doc-footnote", kind
  end
  return pandoc.Div(blocks, pandoc.Attr(target, {"xp-note", "xp-" .. kind}, attrs))
end

function M.apply(blocks, protocol, numbering)
  local sections, contexts = {}, protocol.contexts or {}
  for _, section in ipairs(protocol.sections or {}) do sections[section.id] = section end
  local used, count = {}, 0
  local function reserve(el)
    if el.identifier and el.identifier ~= "" then used[el.identifier] = true end
  end
  local function fresh(base)
    local id, suffix = base, 1
    while used[id] do
      suffix = suffix + 1
      id = base .. "-" .. suffix
    end
    used[id] = true
    return id
  end
  pandoc.Div(blocks):walk({Inline=reserve, Block=reserve})
  local out, pending, book = pandoc.List(), {}, {}
  local counters, current = {}, nil
  local function flush(group)
    for _, kind in ipairs({"footnote","endnote"}) do
      local list = group[kind]
      if list then
        if kind == "endnote" then
          list = pandoc.List({pandoc.Div(list, pandoc.Attr("", {}, {role="list"}))})
        end
        list:insert(1, pandoc.Plain({plain_label(names[kind], "xp-note-heading")}))
        local attrs = {["epub:type"]=kind .. "s", ["aria-label"]=names[kind]}
        attrs.role = kind == "endnote" and "doc-endnotes" or "group"
        out:insert(pandoc.Div(list, pandoc.Attr("", {"xp-notes"}, attrs)))
      end
    end
  end
  local function enter(sid)
    if sid and sid ~= current then
      flush(pending)
      current, pending = sid, {}
    end
  end
  local function visit(span)
    local a = span.attributes
    local ctx = contexts[a["data-docx-context"]]
    if ctx and ctx.part == "document" then enter(ctx.sectionId) end
    local kind = a["data-docx-note-kind"]
    if not names[kind] or not span.classes:includes("docx-source-note") then return end
    local note = span.content[1]
    if #span.content ~= 1 or not note or note.t ~= "Note" then return end
    enter(a["data-docx-note-section"])
    local key = kind .. "Pr"
    local defaults = (protocol.settings or {})[key] or {}
    local pr = (sections[current] or {})[key] or defaults
    local fmt = pr.numFmt or (kind == "footnote" and "decimal" or "lowerRoman")
    local counter = counters[kind]
    -- A+2: eachPage restarts only at a real section boundary, never on a page break.
    if not counter or (counter.sid ~= current and
        (pr.numRestart == "eachSect" or pr.numRestart == "eachPage")) then
      counter = {next=math.tointeger(tonumber(pr.numStart) or 1) or 1}
      counters[kind] = counter
    end
    local label = numbering.format_number(counter.next, fmt)
    if label == "" then label = tostring(counter.next) end
    counter.sid, counter.next = current, counter.next + 1
    count = count + 1
    local target = fresh("xp-" .. kind .. "-" .. count)
    local ref = fresh("xp-ref-" .. count)
    local group = pending
    if kind == "endnote" and (pr.pos or defaults.pos) ~= "sectEnd" then group = book end
    group[kind] = group[kind] or pandoc.List()
    group[kind]:insert(make_entry(note.content, kind, label, target, ref))
    local sec = tonumber((current or ""):match("^sec(%d+)$")) or 0
    local attrs = {["epub:type"]="noteref", role="doc-noteref", ["aria-label"]=names[kind] .. label,
                   ["data-xp-kind"]=kind, ["data-xp-section"]=tostring(sec + 1)}
    local classes = {"xp-note-ref"}
    if fmt == "lowerRoman" or fmt == "upperRoman" then classes[2] = "xp-roman" end
    return pandoc.Link({pandoc.Str(label)}, "#" .. target, "", pandoc.Attr(ref, classes, attrs)), false
  end
  for _, block in ipairs(blocks) do
    out:insert(block:walk({traverse="topdown", Span=visit}))
  end
  flush(pending)
  flush(book)
  return out, count
end

return M
