-- pandoc-plus · filters/lib/diagnostics.lua
-- Structured diagnostics (taskbook §12.2). No network, no cwd plugin discovery.

local M = {}
local bag = {}

local function json_escape(s)
  s = tostring(s)
  s = s:gsub("\\", "\\\\")
  s = s:gsub("\"", "\\\"")
  s = s:gsub("\n", "\\n")
  s = s:gsub("\r", "\\r")
  s = s:gsub("\t", "\\t")
  return s
end

local encode

local function encode_array(t)
  local parts = {}
  for i = 1, #t do
    parts[i] = encode(t[i])
  end
  return "[" .. table.concat(parts, ",") .. "]"
end

local function encode_object(t)
  local keys = {}
  for k, _ in pairs(t) do
    if type(k) == "string" then
      keys[#keys + 1] = k
    end
  end
  table.sort(keys)
  local parts = {}
  for i = 1, #keys do
    local k = keys[i]
    parts[#parts + 1] = "\"" .. json_escape(k) .. "\":" .. encode(t[k])
  end
  return "{" .. table.concat(parts, ",") .. "}"
end

encode = function(v)
  if v == nil then
    return "null"
  end
  local tv = type(v)
  if tv == "boolean" then
    return v and "true" or "false"
  end
  if tv == "number" then
    if v ~= v or v == math.huge or v == -math.huge then
      return "null"
    end
    return tostring(v)
  end
  if tv == "string" then
    return "\"" .. json_escape(v) .. "\""
  end
  if tv == "table" then
    local n = #v
    if n > 0 then
      return encode_array(v)
    end
    return encode_object(v)
  end
  return "\"" .. json_escape(tostring(v)) .. "\""
end

M.encode = encode

function M.event(fields)
  local diag = {
    code = fields.code or "UNKNOWN",
    severity = fields.severity or "warning",
    stage = fields.stage or "filter",
    sourcePart = fields.sourcePart,
    sourceRef = fields.sourceRef,
    property = fields.property,
    action = fields.action or "reported",
    message = fields.message or "",
  }
  return diag
end

function M.emit(fields)
  if not fields then
    return nil
  end
  local diag = M.event(fields)
  bag[#bag + 1] = diag
  return diag
end

function M.emit_all(list)
  if type(list) ~= "table" then
    return
  end
  for i = 1, #list do
    M.emit(list[i])
  end
end

function M.all()
  return bag
end

function M.reset()
  bag = {}
end

function M.flush()
  if #bag == 0 then
    return
  end
  io.stderr:write(encode(bag))
  io.stderr:write("\n")
end

return M
