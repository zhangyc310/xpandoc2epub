import { zipText } from "../../../sites-docx/public/runtime/zip.mjs";
import { XMLSerializer } from "../../../sites-docx/public/runtime/vendor/xml.mjs";
import { parseXML } from "../../../sites-docx/public/runtime/document.mjs";

// Pandoc's DOCX reader only indexes word/media. Alias compressed entries in
// the disposable copy, sharing one alias per part across relationship files.
export function aliasPictures(zip, replacements) {
  const entries = new Map(zip.entries.map(e => [e.name,e]));
  const aliases = new Map(), extra = [];
  let next = 0;
  for (const {name} of zip.entries) {
    if (!/^word\/_rels\/(document|footnotes|endnotes)\.xml\.rels$/.test(name)) continue;
    const doc = parseXML(zipText(zip,name),name);
    let changed = false;
    for (const rel of Array.from(doc.getElementsByTagName("Relationship"))) {
      if (!/^https?:\/\/(schemas.openxmlformats.org\/officeDocument\/2006|purl.oclc.org\/ooxml)\/relationships\/image$/.test(rel.getAttribute("Type")) ||
          (rel.getAttribute("TargetMode") || "Internal") !== "Internal") continue;
      const target = rel.getAttribute("Target") || "";
      if (/^(media\/|\/|.*[:?#\\])/.test(target) || target.split("/").some(s=>!s || s==="." || s==="..")) continue;
      const ext = target.match(/\.(png|jpe?g|gif)$/i);
      const e = entries.get("word/"+target);
      if (!ext || !e) continue;
      if (!aliases.has(target)) {
        let path;
        do path = "media/xp-picture-"+(next++)+ext[0]; while(entries.has("word/"+path));
        aliases.set(target,path);
        extra.push({name:"word/"+path,raw:{bytes:zip.bytes.subarray(e.start,e.start+e.compressed),method:e.method,size:e.size,crc:e.crc}});
      }
      rel.setAttribute("Target",aliases.get(target));
      changed = true;
    }
    if (changed) replacements.set(name,encode(new XMLSerializer().serializeToString(doc)));
  }
  return extra;
}
