-- pandoc-plus · filters/lib/schema.lua
-- Validate docx-style-source protocol/version. Decode Meta into plain tables.
-- Unknown major is not parsed as 1.0.

local M = {}

M.PROTOCOL_NAME = "docx-style-source"
M.SUPPORTED_MAJOR = 1
M.SUPPORTED_MINOR = 0
M.BASE_SIZE_FALLBACK_PT = 12

local META_KEYS = { "docx-style-source", "docx_style_source" }

local SKIP_PLAIN = {
  t = true,
  c = true,
  clone = true,
  tag = true,
  show = true,
  walk = true,
}

local function stringify(v)
  if v == nil then
    return nil
  end
  local tv = type(v)
  if tv == "string" then
    return v
  end
  if tv == "number" or tv == "boolean" then
    return tostring(v)
  end
  if tv == "table" then
    if type(v[1]) == "string" and #v == 1 then
      return v[1]
    end
    if pandoc and pandoc.utils and pandoc.utils.stringify then
      local ok, s = pcall(pandoc.utils.stringify, v)
      if ok and type(s) == "string" and s ~= "" then
        return s
      end
    end
    if type(v.text) == "string" then
      return v.text
    end
  end
  return nil
end

local function meta_type(v)
  if pandoc and pandoc.utils and pandoc.utils.type then
    local ok, t = pcall(pandoc.utils.type, v)
    if ok then
      return t
    end
  end
  if type(v) == "table" and type(v.t) == "string" then
    return v.t
  end
  return type(v)
end

local function lookup(map, key)
  if type(map) ~= "table" then
    return nil
  end
  if map[key] ~= nil then
    return map[key]
  end
  local alt = key:gsub("-", "_")
  if map[alt] ~= nil then
    return map[alt]
  end
  local alt2 = key:gsub("_", "-")
  if map[alt2] ~= nil then
    return map[alt2]
  end
  return nil
end

local function as_map(v)
  if v == nil then
    return nil
  end
  local t = meta_type(v)
  if t == "table" or t == "MetaMap" or t == "map" then
    return v.map or v
  end
  return nil
end

local function is_array(t)
  if type(t) ~= "table" then
    return false
  end
  local n = #t
  if n == 0 then
    return false
  end
  for i = 1, n do
    if t[i] == nil then
      return false
    end
  end
  return true
end

function M.stringify(v)
  return stringify(v)
end

function M.meta_type(v)
  return meta_type(v)
end

function M.lookup(map, key)
  return lookup(map, key)
end

function M.truthy(v)
  if v == true then
    return true
  end
  if v == false or v == nil then
    return false
  end
  local s = stringify(v)
  if not s then
    return false
  end
  s = s:lower()
  return s == "true" or s == "yes" or s == "1" or s == "on"
end

function M.falsey(v)
  if v == false then
    return true
  end
  local s = stringify(v)
  if not s then
    return false
  end
  s = s:lower()
  return s == "false" or s == "no" or s == "0" or s == "off"
end

function M.to_plain(v, field)
  if v == nil then
    return nil
  end
  local tv = type(v)
  if tv == "string" or tv == "number" or tv == "boolean" then
    return v
  end
  if tv ~= "table" then
    local s = stringify(v)
    return s
  end
  local mt = meta_type(v)
  if mt == "boolean" then
    if v == true or v == false then
      return v
    end
    return M.truthy(v)
  end
  if mt == "string" or mt == "MetaString" then
    return stringify(v) or v
  end
  if mt == "Inlines" or mt == "MetaInlines" or mt == "Blocks" or mt == "MetaBlocks" then
    return stringify(v)
  end
  if mt == "List" or mt == "MetaList" then
    local arr = {}
    for i = 1, #v do
      arr[i] = M.to_plain(v[i])
    end
    return arr
  end
  if is_array(v) and mt ~= "MetaMap" and mt ~= "table" then
    local arr = {}
    for i = 1, #v do
      arr[i] = M.to_plain(v[i])
    end
    return arr
  end
  -- A crop rectangle has a numeric top edge named t, distinct from an AST type tag.
  local top = field == "srcRect" and v.t ~= nil and M.to_plain(v.t) or nil
  if top ~= nil and tonumber(top) ~= nil then
    local rect = { t = top }
    for _, edge in ipairs({ "l", "r", "b" }) do
      if v[edge] ~= nil then rect[edge] = M.to_plain(v[edge]) end
    end
    return rect
  end
  if is_array(v) then
    local has_string_key = false
    for k, _ in pairs(v) do
      if type(k) == "string" and not SKIP_PLAIN[k] then
        has_string_key = true
        break
      end
    end
    if not has_string_key then
      local arr = {}
      for i = 1, #v do
        arr[i] = M.to_plain(v[i])
      end
      return arr
    end
  end
  local obj = {}
  for k, val in pairs(v) do
    if type(k) == "string" and not SKIP_PLAIN[k] and type(val) ~= "function" then
      obj[k] = M.to_plain(val, k)
    end
  end
  return obj
end

function M.parse_version(s)
  if type(s) ~= "string" then
    return nil
  end
  local maj, min = s:match("^(%d+)%.(%d+)")
  if not maj then
    maj = s:match("^(%d+)$")
    if not maj then
      return nil
    end
    min = "0"
  end
  return {
    major = tonumber(maj),
    minor = tonumber(min),
    raw = s,
  }
end

function M.lookup_protocol_node(meta)
  if type(meta) ~= "table" then
    return nil, nil
  end
  for i = 1, #META_KEYS do
    local key = META_KEYS[i]
    if meta[key] ~= nil then
      return meta[key], key
    end
  end
  return nil, nil
end

function M.wants_preserve(meta)
  if type(meta) ~= "table" then
    return false
  end
  local keys = {
    "docx-preserve-font",
    "docx-preserve-color",
    "docx-preserve-size",
    "docx-preserve-font-size",
    "docx-preserve-highlight",
  }
  for i = 1, #keys do
    local v = lookup(meta, keys[i])
    if v == true then
      return true
    end
    local s = stringify(v)
    if s == "true" or s == "TRUE" or s == "yes" then
      return true
    end
  end
  return false
end

local function flag(meta, key, default)
  local v = lookup(meta, key)
  if v == nil then
    return default
  end
  if M.falsey(v) then
    return false
  end
  if M.truthy(v) then
    return true
  end
  return default
end

local function str_opt(meta, key)
  local v = lookup(meta, key)
  local s = stringify(v)
  if s and s ~= "" then
    return s
  end
  return nil
end

function M.parse_config(meta)
  local preserve_font = flag(meta, "docx-preserve-font", false)
  local preserve_color = flag(meta, "docx-preserve-color", false)
  local preserve_size = flag(meta, "docx-preserve-size", false)
    or flag(meta, "docx-preserve-font-size", false)
  local preserve_highlight = flag(meta, "docx-preserve-highlight", false)
  local scale = str_opt(meta, "docx-scale-profile") or "root-rem"
  scale = scale:lower()
  if scale ~= "root-rem" and scale ~= "container-em" then
    scale = "root-rem"
  end
  local size_mode = str_opt(meta, "docx-size-mode")
  if size_mode then
    size_mode = size_mode:lower()
  end
  if size_mode ~= "relative" and size_mode ~= "absolute" and size_mode ~= "off" then
    size_mode = preserve_size and "relative" or "off"
  end
  local font_mode = str_opt(meta, "docx-font-mode")
  if font_mode then
    font_mode = font_mode:lower()
  end
  if font_mode ~= "source" and font_mode ~= "reader" then
    font_mode = preserve_font and "source" or "reader"
  end
  local color_mode = str_opt(meta, "docx-color-mode")
  if color_mode then
    color_mode = color_mode:lower()
  end
  if color_mode ~= "source" and color_mode ~= "reader" then
    color_mode = preserve_color and "source" or "reader"
  end
  local base_raw = str_opt(meta, "docx-base-size") or "auto"
  local field_page_mode = str_opt(meta, "docx-field-page-mode")
  if field_page_mode then
    field_page_mode = field_page_mode:lower()
  end
  if field_page_mode ~= "reflow" and field_page_mode ~= "preserve" then
    field_page_mode = "reflow"
  end
  local input_filename = str_opt(meta, "docx-input-filename")
  local css_path = str_opt(meta, "docx-style-css")
  if css_path and (css_path:find("{", 1, true) or (css_path:find(":", 1, true) and not css_path:match("^[%w._%-/]+%.css$"))) then
    -- Already a stylesheet body from a previous pass, not a filename.
    css_path = nil
  elseif css_path and not css_path:match("%.css$") and css_path:find(":", 1, true) then
    css_path = nil
  end
  return {
    preserve_font = preserve_font,
    preserve_color = preserve_color,
    preserve_size = preserve_size,
    preserve_highlight = preserve_highlight,
    scale_profile = scale,
    size_mode = size_mode,
    font_mode = font_mode,
    color_mode = color_mode,
    base_size_raw = base_raw,
    field_page_mode = field_page_mode,
    input_filename = input_filename,
    strict = flag(meta, "docx-strict", false),
    css_path = css_path,
    existing_css = (function()
      local s = str_opt(meta, "docx-style-css")
      if s and s:find("{", 1, true) then
        return s
      end
      return nil
    end)(),
  }
end

function M.decode_protocol(meta, key)
  local node
  if key then
    node = meta and meta[key]
  else
    node = select(1, M.lookup_protocol_node(meta))
  end
  if node == nil then
    return nil
  end
  local plain = M.to_plain(node)
  if type(plain) ~= "table" then
    return { protocol = M.PROTOCOL_NAME, version = "1.0" }
  end
  if type(plain.styles) == "table" and is_array(plain.styles) then
    local mapped = {}
    for i = 1, #plain.styles do
      local st = plain.styles[i]
      if type(st) == "table" then
        local id = st.id or st.styleId or st.style_id
        if id then
          mapped[tostring(id)] = st
        end
      end
    end
    plain.styles = mapped
  end
  if type(plain.contexts) == "table" and is_array(plain.contexts) then
    local mapped = {}
    for i = 1, #plain.contexts do
      local ctx = plain.contexts[i]
      if type(ctx) == "table" then
        local id = ctx.id or ctx.ctxId or ctx.contextId
        if id then
          mapped[tostring(id)] = ctx
        end
      end
    end
    plain.contexts = mapped
  end
  -- Reader Meta keys are kebab-case (doc-defaults, page-layout). Resolver looks up camelCase.
  if plain.docDefaults == nil then
    local dd = plain.doc_defaults or plain["doc-defaults"]
    if dd ~= nil then
      plain.docDefaults = dd
    end
  end
  if plain.pageLayout == nil then
    local pl = plain.page_layout or plain["page-layout"]
    if pl ~= nil then
      plain.pageLayout = pl
    end
  end
  if plain.docProps == nil then
    local dp = plain.doc_props or plain["doc-props"]
    if dp ~= nil then
      plain.docProps = dp
    end
  end
  if type(plain.theme) == "table" then
    local th = plain.theme
    if th.fonts == nil and type(th["font-scheme"]) == "table" then
      th.fonts = th["font-scheme"]
    end
    if th.colors == nil and type(th["color-scheme"]) == "table" and is_array(th["color-scheme"]) then
      local cmap = {}
      for i = 1, #th["color-scheme"] do
        local item = th["color-scheme"][i]
        if type(item) == "table" and item.slot then
          cmap[tostring(item.slot)] = item
        end
      end
      th.colors = cmap
    end
  end
  return plain
end

function M.validate_meta(meta)
  local node, key = M.lookup_protocol_node(meta)
  if node == nil then
    local preserve = M.wants_preserve(meta)
    return {
      ok = false,
      status = "missing",
      diagnostic = {
        code = "PROTOCOL_MISSING",
        severity = preserve and "error" or "warning",
        stage = "schema",
        property = "docx-style-source",
        action = "skipped-css",
        message = "docx-style-source protocol/schema is missing; filter will not invent CSS",
      },
    }
  end

  local map = as_map(node)
  local protocol_name = M.PROTOCOL_NAME
  local version_str = nil

  if map then
    local p = stringify(lookup(map, "protocol") or lookup(map, "name") or lookup(map, "schema"))
    if p then
      protocol_name = p
    end
    version_str = stringify(lookup(map, "version") or lookup(map, "schema_version"))
  else
    local s = stringify(node)
    local parsed = s and M.parse_version(s)
    if parsed then
      version_str = s
    elseif s and s ~= "" then
      protocol_name = s
    end
  end

  if protocol_name ~= M.PROTOCOL_NAME then
    return {
      ok = false,
      status = "unknown-protocol",
      protocol = protocol_name,
      metaKey = key,
      diagnostic = {
        code = "PROTOCOL_UNKNOWN",
        severity = "error",
        stage = "schema",
        property = key,
        action = "skipped-css",
        message = "unknown style protocol " .. tostring(protocol_name) .. "; refusing to invent CSS",
      },
    }
  end

  if not version_str or version_str == "" then
    return {
      ok = false,
      status = "missing-version",
      protocol = protocol_name,
      metaKey = key,
      diagnostic = {
        code = "PROTOCOL_VERSION_MISSING",
        severity = "error",
        stage = "schema",
        property = "version",
        action = "skipped-css",
        message = "docx-style-source version is missing; unknown documents are not parsed as 1.0",
      },
    }
  end

  local ver = M.parse_version(version_str)
  if not ver then
    return {
      ok = false,
      status = "invalid-version",
      protocol = protocol_name,
      version = version_str,
      metaKey = key,
      diagnostic = {
        code = "PROTOCOL_VERSION_INVALID",
        severity = "error",
        stage = "schema",
        property = "version",
        action = "skipped-css",
        message = "unparseable docx-style-source version " .. version_str,
      },
    }
  end

  if ver.major ~= M.SUPPORTED_MAJOR then
    return {
      ok = false,
      status = "unknown-major",
      protocol = protocol_name,
      version = ver,
      metaKey = key,
      diagnostic = {
        code = "PROTOCOL_UNSUPPORTED_MAJOR",
        severity = "error",
        stage = "schema",
        property = "version",
        action = "skipped-css",
        message = "unsupported docx-style-source major " .. tostring(ver.major)
          .. " (this plugin implements " .. M.SUPPORTED_MAJOR .. ".x only); not parsed as 1.0",
      },
    }
  end

  return {
    ok = true,
    status = "ok",
    protocol = protocol_name,
    version = ver,
    metaKey = key,
  }
end

return M
