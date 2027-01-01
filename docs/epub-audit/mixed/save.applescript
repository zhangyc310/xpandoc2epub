on run args
 set targetFile to POSIX file (item 1 of args) as alias
 set docName to name of (info for targetFile)
 if docName is not in {"mix.docx", "contour.docx", "notch.docx"} then error "Unexpected sample name"
 tell application "Microsoft Word"
  if exists document docName then error "Already open"
  open targetFile
  set testDoc to document docName
  if (full name of testDoc as text) is not (targetFile as text) then return full name of testDoc
  set saved of testDoc to false
  save testDoc
  close testDoc saving no
 end tell
end run
