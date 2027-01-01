import { inspectZip,zipText } from "../../../sites-docx/public/runtime/zip.mjs";
import { parseXML } from "../../../sites-docx/public/runtime/document.mjs";

globalThis.publicationDefaults = (meta, source) => {
  const root = parseXML(source,"core properties").documentElement;
  if (root.namespaceURI !== "http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ||
      root.localName !== "coreProperties") return;
  for (const el of Array.from(root.childNodes)) {
    if (el.namespaceURI !== "http://purl.org/dc/elements/1.1/") continue;
    const key = el.localName === "language" ? "lang" : el.localName;
    if (!["lang","identifier","description"].includes(key) || meta[key] != null) continue;
    const value = el.textContent.trim();
    if (!value || (key === "lang" && !/^[a-z]{2,8}(-[a-z0-9]{1,8})*$/i.test(value))) continue;
    meta[key] = {t:"MetaString",c:value};
  }
};
globalThis.loadPublication = (meta,input) => {
  const zip = inspectZip(readBytes(input),{docx:true});
  const rels = zipText(zip,"_rels/.rels");
  if (!rels) return;
  const rel = Array.from(parseXML(rels,"root relationships").getElementsByTagName("Relationship"))
    .find(r => r.getAttribute("Type")==="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" &&
          (r.getAttribute("TargetMode") || "Internal")==="Internal");
  const path = rel?.getAttribute("Target")?.replace(/^\//,"");
  if (!path || /[:?#\\]|(^|\/)\.\.(\/|$)/.test(path)) return;
  const source = zipText(zip,path);
  if (source) publicationDefaults(meta,source);
};
