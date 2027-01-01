import { parseXML } from "../../../sites-docx/public/runtime/document.mjs";
import { XMLSerializer } from "../../../sites-docx/public/runtime/vendor/xml.mjs";

// Pandoc treats an object as the whole run. Isolate it in the reader copy.
export function isolateObjects(source, events = []) {
  if (!source.includes("OLEObject")) return source;
  const doc = parseXML(source, "OLE runs");
  const w = doc.documentElement.namespaceURI;
  let changed = false;
  for (const el of Array.from(doc.getElementsByTagNameNS(w, "object"))) {
    const ole = el.getElementsByTagNameNS("urn:schemas-microsoft-com:office:office", "OLEObject")[0];
    if (!ole || /equation|mathtype/i.test(ole.getAttribute("ProgID")) ||
        el.getElementsByTagNameNS("*", "imagedata").length ||
        el.getElementsByTagNameNS(w, "txbxContent").length ||
        el.getElementsByTagNameNS("*", "blip").length) continue;
    const linked = /^link$/i.test(ole.getAttribute("Type"));
    const message = linked ? "[Linked object preview unavailable]" : "[Embedded object preview unavailable]";
    const text = doc.createElementNS(w, el.prefix ? el.prefix + ":t" : "t");
    text.appendChild(doc.createTextNode(message));
    el.parentNode.replaceChild(text, el);
    events.push({stage:"reader", severity:"warning", code:"OLE_PREVIEW_MISSING", message});
    changed = true;
  }
  for (const run of Array.from(doc.getElementsByTagNameNS(w, "r"))) {
    const elems = Array.from(run.childNodes).filter(n => n.nodeType === 1);
    const props = elems.find(n => n.namespaceURI === w && n.localName === "rPr");
    const content = elems.filter(n => n !== props);
    const object = n => n.namespaceURI === w && n.localName === "object" ||
      n.localName === "AlternateContent" && n.getElementsByTagNameNS(w,"object").length;
    if (content.length < 2 || !content.some(object)) continue;
    let group;
    for (const node of content) {
      if (!group || object(node)) {
        group = run.cloneNode(false);
        if (props) group.appendChild(props.cloneNode(true));
        run.parentNode.insertBefore(group,run);
      }
      group.appendChild(node);
      if (object(node)) group = null;
    }
    run.parentNode.removeChild(run);
    changed = true;
  }
  return changed ? new XMLSerializer().serializeToString(doc) : source;
}
globalThis.isolateObjects = isolateObjects;
