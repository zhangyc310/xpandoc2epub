-- pandoc-plus · filters/lib/css.lua
-- Safe CSS serialization, class dedup, stylesheet emit. No url()/ @font-face.

local M = {}

local canon_to_class = {}
local class_to_canon = {}
local document_rules = {}
local heading_classes = {}

local ALLOWED_DOC_SELECTORS = {
  body = true,
}

local function sha1_hex(s)
  if pandoc and pandoc.sha1 then
    return pandoc.sha1(s)
  end
  if pandoc and pandoc.utils and pandoc.utils.sha1 then
    return pandoc.utils.sha1(s)
  end
  return nil
end

local function looks_unsafe(val)
  if type(val) ~= "string" then
    return true
  end
  -- Quoted identifiers are escaped payloads (FONT-09); not CSS functions.
  local quoted = val:match("^\"") and val:match("\"$")
  if quoted then
    local l = val:lower()
    if l:find("<") or l:find("javascript:") then
      return true
    end
    return false
  end
  local l = val:lower()
  if l:find("url%(") or l:find("@import") or l:find("@font%-face") or l:find("<") then
    return true
  end
  if l:find("expression%(") or l:find("javascript:") then
    return true
  end
  return false
end

local ALLOWED = {
  ["font-family"] = true,
  ["font-size"] = true,
  ["font-weight"] = true,
  ["font-style"] = true,
  ["color"] = true,
  ["background-color"] = true,
  ["text-decoration-line"] = true,
  ["text-decoration-style"] = true,
  ["text-decoration-color"] = true,
  ["text-decoration-thickness"] = true,
  ["text-transform"] = true,
  ["letter-spacing"] = true,
  ["vertical-align"] = true,
  ["position"] = true,
  ["top"] = true,
  ["display"] = true,
  ["transform"] = true,
  ["transform-origin"] = true,
  ["border"] = true,
  ["border-bottom"] = true,
  ["padding"] = true,
  ["padding-bottom"] = true,
  ["margin-bottom"] = true,
  ["margin-right"] = true,
  ["text-emphasis"] = true,
  ["text-emphasis-position"] = true,
  ["-webkit-text-emphasis"] = true,
  ["-webkit-text-emphasis-position"] = true,
  ["text-shadow"] = true,
  ["-webkit-text-stroke"] = true,
  ["text-align"] = true,
  ["text-align-last"] = true,
  ["text-justify"] = true,
  ["text-indent"] = true,
  ["line-height"] = true,
  ["margin-top"] = true,
  ["margin-left"] = true,
  ["padding-top"] = true,
  ["padding-left"] = true,
  ["padding-right"] = true,
  ["border-top"] = true,
  ["border-left"] = true,
  ["border-right"] = true,
  ["break-before"] = true,
  ["break-after"] = true,
  ["break-inside"] = true,
  ["page-break-before"] = true,
  ["page-break-after"] = true,
  ["page-break-inside"] = true,
  ["orphans"] = true,
  ["widows"] = true,
  ["line-break"] = true,
  ["hanging-punctuation"] = true,
  ["text-autospace"] = true,
  ["text-spacing-trim"] = true,
  ["float"] = true,
  ["width"] = true,
  ["left"] = true,
  ["box-sizing"] = true,
  ["justify-content"] = true,
  ["align-items"] = true,
  ["flex-grow"] = true,
  ["white-space"] = true,
  ["overflow-wrap"] = true,
  ["column-count"] = true,
  ["column-gap"] = true,
  ["column-rule"] = true,
  ["grid-template-columns"] = true,
  ["gap"] = true,
  ["column-gap"] = true,
  ["overflow"] = true,
  ["min-height"] = true,
  ["height"] = true,
  ["max-width"] = true,
  ["max-height"] = true,
  ["z-index"] = true,
  ["opacity"] = true,
  ["filter"] = true,
  ["pointer-events"] = true,
  ["isolation"] = true,
  ["inset"] = true,
  ["right"] = true,
  ["bottom"] = true,
  ["object-fit"] = true,
  ["user-select"] = true,
  ["margin"] = true,
  ["background-image"] = true,
  ["writing-mode"] = true,
  ["text-orientation"] = true,
  ["table-layout"] = true,
  ["word-break"] = true,
  ["border-collapse"] = true,
  ["clear"] = true,
  ["min-width"] = true,
  ["border-spacing"] = true,
  ["overflow-wrap"] = true,
  ["position"] = true,
  ["shape-outside"] = true,
  ["shape-margin"] = true,
  ["border-radius"] = true,
  ["box-shadow"] = true,
  ["aspect-ratio"] = true,
  ["flex-direction"] = true,
  ["align-content"] = true,
}

function M.reset()
  canon_to_class = {}
  class_to_canon = {}
  document_rules = {}
  heading_classes = {}
end

function M.serialize_declarations(decls)
  decls = decls or {}
  local items = {}
  for i = 1, #decls do
    local d = decls[i]
    local prop, val
    if type(d) == "table" then
      prop = d.property or d[1]
      val = d.value or d[2]
    end
    if type(prop) == "string" and type(val) == "string" then
      prop = prop:lower():gsub("%s+", "")
      val = val:gsub("[\r\n]", " "):gsub("^%s+", ""):gsub("%s+$", "")
      if ALLOWED[prop] and val ~= "" and not looks_unsafe(val) then
        items[#items + 1] = { prop = prop, val = val }
      end
    end
  end
  table.sort(items, function(a, b)
    return a.prop < b.prop
  end)
  local parts = {}
  local seen = {}
  for i = 1, #items do
    local it = items[i]
    if not seen[it.prop] then
      seen[it.prop] = true
      parts[#parts + 1] = it.prop .. ":" .. it.val
    end
  end
  if #parts == 0 then
    return ""
  end
  return table.concat(parts, ";") .. ";"
end

function M.class_for(canonical)
  if type(canonical) ~= "string" or canonical == "" then
    return nil
  end
  local existing = canon_to_class[canonical]
  if existing then
    return existing
  end
  local digest = sha1_hex(canonical)
  if not digest or #digest < 8 then
    return nil
  end
  local n = 8
  local class
  while n <= #digest do
    class = "docx-s-" .. digest:sub(1, n)
    local prev = class_to_canon[class]
    if not prev or prev == canonical then
      break
    end
    n = n + 4
    if n > #digest then
      class = "docx-s-" .. digest
      break
    end
  end
  canon_to_class[canonical] = class
  class_to_canon[class] = canonical
  return class
end

function M.register(decls)
  local canonical = M.serialize_declarations(decls)
  if canonical == "" then
    return nil, ""
  end
  local class = M.class_for(canonical)
  return class, canonical
end

-- EPUB section wrappers inherit the Header classes from Pandoc. Applying
-- relative sizes or paragraph margins there would also style all descendants.
function M.register_heading(decls)
  local class = M.register(decls)
  if class then heading_classes[class] = true end
  return class
end

function M.add_document_rule(selector, decls)
  if type(selector) ~= "string" or not ALLOWED_DOC_SELECTORS[selector] then
    return false
  end
  local canonical = M.serialize_declarations(decls)
  if canonical == "" then
    return false
  end
  document_rules[selector] = canonical
  return true
end

function M.import_stylesheet(css_text)
  if type(css_text) ~= "string" or css_text == "" then
    return
  end
  for class in css_text:gmatch(":not%(section%)%.(docx%-s%-[%w%-]+)") do
    heading_classes[class] = true
  end
  for class, body in css_text:gmatch("%.([%w%-]+)%s*%{([^}]*)%}") do
    if class:match("^docx%-s%-") then
      local decls = {}
      for prop, val in body:gmatch("([%a%-]+)%s*:%s*([^;]+);") do
        decls[#decls + 1] = { property = prop, value = val }
      end
      local canonical = M.serialize_declarations(decls)
      if canonical ~= "" then
        canon_to_class[canonical] = class
        class_to_canon[class] = canonical
      end
    end
  end
end

function M.stylesheet(_classes)
  local parts = {}
  local doc_sels = {}
  for sel, _ in pairs(document_rules) do
    doc_sels[#doc_sels + 1] = sel
  end
  table.sort(doc_sels)
  for i = 1, #doc_sels do
    local sel = doc_sels[i]
    local body = document_rules[sel]
    if body and body ~= "" then
      parts[#parts + 1] = sel .. "{" .. body:gsub(";$", "") .. "}"
    end
  end
  local classes = {}
  for class, _ in pairs(class_to_canon) do
    classes[#classes + 1] = class
  end
  table.sort(classes)
  for i = 1, #classes do
    local class = classes[i]
    local body = class_to_canon[class]
    if body and body ~= "" then
      local prefix = heading_classes[class] and ":not(section)" or ""
      local block = prefix .. "." .. class .. "{" .. body:gsub(";$", "") .. "}"
      parts[#parts + 1] = block
    end
  end
  return {
    css = table.concat(parts, "\n"),
    unresolved = false,
    classes = classes,
  }
end

function M.write_file(path, css_text)
  if type(path) ~= "string" or path == "" then
    return false, "empty-path"
  end
  if path:find("%.%.") then
    return false, "refused-dotdot"
  end
  local ok, err
  if pandoc and pandoc.system and pandoc.system.write_file then
    ok, err = pcall(pandoc.system.write_file, path, css_text or "")
    if ok then
      return true
    end
  end
  local f
  f, err = io.open(path, "w")
  if not f then
    return false, tostring(err)
  end
  f:write(css_text or "")
  f:close()
  return true
end

return M
