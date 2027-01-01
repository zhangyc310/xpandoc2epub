import { aliasPictures } from "./publication-media.js";
import { isolateObjects } from "./objects.js";
import { cleanSVG } from "./clean.js";
import { collectGraphs } from "./graph.js";
// Restore only missing cached legacy form results in the temporary reader input.
import { inspectZip, zipText } from "../../../sites-docx/public/runtime/zip.mjs";
import { originalEntries, createZip } from "../../../sites-docx/public/runtime/zip-write.mjs";
import { parseXML } from "../../../sites-docx/public/runtime/document.mjs";
import { XMLSerializer } from "../../../sites-docx/public/runtime/vendor/xml.mjs";

function fillFormCaches(source, events) {
  if (!source.includes("ffData")) return source;
  const doc = parseXML(source, "Word form fields");
  const ns = doc.documentElement.namespaceURI;
  const find = (el, name) => el.getElementsByTagNameNS(ns, name)[0];
  const value = el => el?.getAttributeNS(ns, "val");
  function result(field) {
    const box = find(field, "checkBox");
    if (box) {
      const mark = find(box, "checked") || find(box, "default");
      const flag = mark ? value(mark) ?? "1" : "0";
      if (/^(1|true|on)$/i.test(flag)) return "☒";
      if (/^(0|false|off)$/i.test(flag)) return "☐";
    }
    const menu = find(field, "ddList");
    if (menu) {
      const index = value(find(menu, "result")) ?? value(find(menu, "default")) ?? "0";
      if (/^\d+$/.test(index)) return value(menu.getElementsByTagNameNS(ns, "listEntry")[Number(index)]);
    }
    const text = find(field, "textInput");
    if (text) return value(find(text, "default"));
  }
  const stack = [];
  let changed = 0;
  for (const el of Array.from(doc.getElementsByTagNameNS(ns, "*"))) {
    const current = stack[stack.length-1];
    if (el.localName !== "fldChar") {
      if (current?.separator && ["t","drawing","pict","sym","object"].includes(el.localName)
          && (el.localName !== "t" || el.textContent.length)) current.cached = true;
      continue;
    }
    const type = el.getAttributeNS(ns, "fldCharType");
    if (type === "begin") {
      if (current?.separator) current.cached = true;
      stack.push({ field:find(el,"ffData") });
    } else if (type === "separate" && current) current.separator = el;
    else if (type === "end" && current) {
      stack.pop();
      if (!current.field || current.cached) continue;
      const text = result(current.field);
      const sep = current.separator;
      if (text == null || !sep || sep.parentNode.localName !== "r") {
        events.push({stage:"fields",severity:"warning",code:"FORM_RESULT_UNRESOLVED",message:"No reliable form field result"});
        continue;
      }
      const t = doc.createElementNS(ns, sep.prefix ? sep.prefix+":t" : "t");
      t.setAttributeNS("http://www.w3.org/XML/1998/namespace","xml:space","preserve");
      t.appendChild(doc.createTextNode(text));
      // Pandoc reads field markers as whole runs. Keep the result in its own run.
      const run = doc.createElementNS(ns, sep.prefix ? sep.prefix+":r" : "r");
      const marker = sep.parentNode;
      const props = find(marker, "rPr");
      if (props) run.appendChild(props.cloneNode(true));
      run.appendChild(t);
      marker.parentNode.insertBefore(run,marker.nextSibling);
      changed++;
    }
  }
  if (!changed) return source;
  events.push({stage:"fields",severity:"info",code:"FORM_RESULT_RESTORED",count:changed});
  return new XMLSerializer().serializeToString(doc);
}
globalThis.fillFormCaches = fillFormCaches;
// Stage A reads accepted revisions. Discard deleted rows before Pandoc can
// turn them into empty cells. Only live direct trPr children are authoritative.
function acceptRows(source, events) {
  if (!source.includes("trPr") || !source.includes("del")) return source;
  const doc = parseXML(source, "Word row revisions");
  const ns = doc.documentElement.namespaceURI;
  const direct = (el, name) => el && Array.from(el.childNodes).find(
    child => child.namespaceURI === ns && child.localName === name);
  let count = 0;
  for (const row of Array.from(doc.getElementsByTagNameNS(ns, "tr"))) {
    if (!direct(direct(row, "trPr"), "del")) continue;
    row.parentNode.removeChild(row);
    count++;
  }
  if (!count) return source;
  events.push({stage:"revisions",severity:"info",code:"DELETED_ROWS_REMOVED",count});
  return new XMLSerializer().serializeToString(doc);
}
globalThis.acceptRows = acceptRows;
// Preserve visible writing lines before the DOCX reader collapses spaces.
function preserveUnderlinedBlanks(source) {
  if (!/ +<\//.test(source)) return source;
  const doc = parseXML(source, "Word writing lines");
  const ns = doc.documentElement.namespaceURI;
  const direct = (el,name) => el && Array.from(el.childNodes).find(
    c => c.namespaceURI === ns && c.localName === name);
  let changed = false;
  for (const t of Array.from(doc.getElementsByTagNameNS(ns,"t"))) {
    if (!/^ +$/.test(t.textContent) || t.getAttributeNS("http://www.w3.org/XML/1998/namespace","space") !== "preserve") continue;
    const u = direct(direct(t.parentNode,"rPr"),"u");
    if (!u || ["none","words"].includes(u.getAttributeNS(ns,"val"))) continue;
    t.textContent = t.textContent.replace(/ /g, "\u00a0");
    changed = true;
  }
  return changed ? new XMLSerializer().serializeToString(doc) : source;
}
globalThis.preserveUnderlinedBlanks = preserveUnderlinedBlanks;
// The embedded OMML reader expects m:. Rename only nodes in the math namespace.
function canonicalMath(source) {
  const ns="http://schemas.openxmlformats.org/officeDocument/2006/math";
  if (!source.includes(ns) || !/<(?!m:)(?:[\w.-]+:)?oMath(?:Para)?[\s/>]/.test(source)) return source;
  const doc=parseXML(source,"Word math");
  const nodes=Array.from(doc.getElementsByTagNameNS(ns,"*"));
  if (!nodes.length || nodes.some(n=>n.lookupNamespaceURI("m") && n.lookupNamespaceURI("m")!==ns)) return source;
  doc.documentElement.setAttributeNS("http://www.w3.org/2000/xmlns/","xmlns:m",ns);
  for (const n of nodes) {
    n.nodeName=n.tagName="m:"+n.localName;
    n.prefix="m";
    for (const a of Array.from(n.attributes)) if (a.namespaceURI===ns) {
      a.nodeName=a.name="m:"+a.localName;
      a.prefix="m";
    }
  }
  return new XMLSerializer().serializeToString(doc);
}
globalThis.canonicalMath=canonicalMath;
// The WASM style protocol carries conditional fills but omits conditional tcMar.
// Materialize missing sides in the temporary input, leaving direct zeroes intact.
function tableMargins(source, styles) {
  if (!styles || !styles.includes("tcMar") || !source.includes("tblStyle")) return source;
  const doc=parseXML(source,"Word tables"), ns=doc.documentElement.namespaceURI;
  const children=(n,k)=>Array.from(n?.childNodes||[]).filter(c=>c.namespaceURI===ns && c.localName===k);
  const child=(n,k)=>children(n,k)[0], attr=(n,k)=>n?.getAttributeNS(ns,k);
  const defs=new Map(children(parseXML(styles,"Table styles").documentElement,"style").map(s=>[attr(s,"styleId"),s]));
  let changed=false;
  for (const table of Array.from(doc.getElementsByTagNameNS(ns,"tbl"))) {
    const pr=child(table,"tblPr"), look=child(pr,"tblLook"), rows=children(table,"tr");
    const enabled=(key,bit)=>look?.hasAttributeNS(ns,key) ? /^(1|true|on)$/.test(attr(look,key)) : !!(parseInt(attr(look,"val"),16)&bit);
    const chain=[];
    for(let s=defs.get(attr(child(pr,"tblStyle"),"val"));s && !chain.includes(s);s=defs.get(attr(child(s,"basedOn"),"val"))) chain.unshift(s);
    rows.forEach((row,r)=>{
      const cells=children(row,"tc");
      cells.forEach((cell,c)=>{
        const keys=["wholeTable"];
        if(c===0 && enabled("firstColumn",128)) keys.push("firstCol");
        if(c===cells.length-1 && enabled("lastColumn",256)) keys.push("lastCol");
        if(!r && enabled("firstRow",32)) keys.push("firstRow");
        if(r===rows.length-1 && enabled("lastRow",64)) keys.push("lastRow");
        const layers=chain.concat(keys.flatMap(key=>chain.flatMap(s=>children(s,"tblStylePr").filter(t=>attr(t,"type")===key))));
        let cp=child(cell,"tcPr"), mar=child(cp,"tcMar");
        for(const side of ["top","left","bottom","right"]) {
          if(child(mar,side)) continue;
          const edge=layers.map(s=>child(child(child(s,"tcPr"),"tcMar"),side)).filter(Boolean).pop();
          if(!edge) continue;
          const create=k=>doc.createElementNS(ns,(cell.prefix?cell.prefix+":":"")+k);
          if(!cp) cell.insertBefore(cp=create("tcPr"),cell.firstChild);
          if(!mar) cp.appendChild(mar=create("tcMar"));
          mar.appendChild(doc.importNode(edge,true));
          changed=true;
        }
      });
    });
  }
  return changed ? new XMLSerializer().serializeToString(doc) : source;
}
globalThis.tableMargins=tableMargins;
globalThis.prepareForms = (path,events) => {
  const zip=inspectZip(readBytes(path),{docx:true});
  const replacements = new Map();
  const marks = noteMarks(zipText(zip,"word/document.xml"));
  for(const {name} of zip.entries) {
    if(!/^word\/(document|footnotes|endnotes)\.xml$/i.test(name)) continue;
    const source=zipText(zip,name);
    const flowed=name==="word/document.xml" ? flowNoteBoxes(source) : source;
    const tables=flowed.includes("tblStyle") ? tableMargins(flowed,zipText(zip,"word/styles.xml")) : flowed;
    const drawings = compositeMedia(visiblePictures(selectCanvas(tables)),zip,name,events);
    const labelled = pictureLabels(pictureClicks(drawings,zip,name),events,zip,name);
    let fixed=preserveUnderlinedBlanks(fillFormCaches(acceptRows(canonicalMath(isolateObjects(labelled,events)),events),events));
    if (name==="word/document.xml") fixed=collectGraphs(zip,fixed,events) ?? fixed;
    if(fixed!==source) replacements.set(name,encode(fixed));
  }
  const pictures = aliasPictures(zip,replacements);
  if(replacements.size) writeBytes(path,createZip(originalEntries(zip,replacements).concat(pictures)).data);
  return {marks, lists:noteLists(zip)};
};

// Word wraps canvases in a Choice with a legacy VML group as Fallback.
// Expose only the supported single-drawing choice to the enhanced reader.
function selectCanvas(source) {
  if (!source.includes("AlternateContent")) return source;
  const mc = "http://schemas.openxmlformats.org/markup-compatibility/2006";
  const w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const canvas = "http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas";
  const doc = parseXML(source, "Word drawing choices");
  let changed = false;
  for (const alt of Array.from(doc.getElementsByTagNameNS(mc, "AlternateContent"))) {
    if (alt.parentNode.namespaceURI !== w || alt.parentNode.localName !== "r") continue;
    const choice = alt.getElementsByTagNameNS(mc, "Choice")[0];
    if (!choice || choice.parentNode !== alt) continue;
    const prefix = choice.getAttribute("Requires")?.trim();
    if (!prefix) continue;
    const shape = "http://schemas.microsoft.com/office/word/2010/wordprocessingShape";
    const ns = choice.lookupNamespaceURI(prefix);
    const group = "http://schemas.microsoft.com/office/word/2010/wordprocessingGroup";
    if (ns !== canvas && ns !== shape && ns !== group) continue;
    const children = Array.from(choice.childNodes).filter(n => n.nodeType === 1);
    const drawing = children[0];
    if (children.length !== 1 || drawing.namespaceURI !== w || drawing.localName !== "drawing") continue;
    if (ns === group) {
      const root = drawing.getElementsByTagNameNS(group, "wgp")[0];
      if (!root || !root.getElementsByTagNameNS(
        "http://schemas.openxmlformats.org/drawingml/2006/picture", "pic").length) continue;
    } else if (ns === shape) {
      // Keep a picture in its WPS textbox instead of promoting the VML preview to a figure.
      const boxes = drawing.getElementsByTagNameNS(w, "txbxContent");
      if (boxes.length !== 1 || !boxes[0].getElementsByTagNameNS(
        "http://schemas.openxmlformats.org/drawingml/2006/picture", "pic").length) continue;
    } else if (drawing.getElementsByTagNameNS(canvas, "wpc").length !== 1) continue;
    alt.parentNode.replaceChild(drawing.cloneNode(true), alt);
    changed = true;
  }
  return changed ? new XMLSerializer().serializeToString(doc) : source;
}
globalThis.selectCanvas = selectCanvas;

// Only remove explicitly hidden drawings. Preserve adjacent field boundaries.
function visiblePictures(source) {
  if (!source.includes("vanish") || !source.includes("drawing")) return source;
  const doc = parseXML(source, "Word drawing visibility");
  const w = doc.documentElement.namespaceURI;
  const child = (el, key) => Array.from(el.childNodes).find(n => n.namespaceURI === w && n.localName === key);
  let changed = false;
  for (const drawing of Array.from(doc.getElementsByTagNameNS(w, "drawing"))) {
    const run = drawing.parentNode;
    if (run.namespaceURI !== w || run.localName !== "r") continue;
    const props = child(run, "rPr");
    const hide = props && child(props, "vanish");
    if (!hide || /^(0|off|false)$/i.test(hide.getAttributeNS(w, "val"))) continue;
    run.removeChild(drawing);
    changed = true;
  }
  return changed ? new XMLSerializer().serializeToString(doc) : source;
}
globalThis.visiblePictures = visiblePictures;

// Normalize individual picture properties before Pandoc reads the package.
// Never use a shared media path as a key for author-provided text.
function svgLabels(zip, part) {
  const cache = new Map();
  let targets;
  return picture => {
    const vector=picture.getElementsByTagNameNS("http://schemas.microsoft.com/office/drawing/2016/SVG/main","svgBlip")[0];
    const id=vector?.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships","embed");
    if(!id || !zip)return "";
    if(cache.has(id))return cache.get(id);
    cache.set(id,"");
    try {
      if (!targets) {
        const rels=parseXML(zipText(zip,part.replace("word/","word/_rels/")+".rels"),"image relationships");
        targets=new Map(Array.from(rels.getElementsByTagNameNS("*","Relationship"))
          .filter(r=>r.getAttribute("TargetMode")!=="External").map(r=>[r.getAttribute("Id"),r.getAttribute("Target")]));
      }
      const path=targets.get(id);
      if(!path || !/^media\/[\w.-]+\.svg$/i.test(path))return "";
      const root=parseXML(cleanSVG(zipText(zip,"word/"+path),()=>{}),"SVG alternative").documentElement;
      const read=(tag,ref)=>{
        const nodes=Array.from(root.childNodes).filter(n=>n.localName===tag);
        if(nodes.length!==1 || root.hasAttribute(ref) && root.getAttribute(ref)!==nodes[0].getAttribute("id"))return "";
        return nodes[0].textContent.trim();
      };
      const label=(!root.hasAttribute("aria-labelledby") && root.getAttribute("aria-label")?.trim()) || read("title","aria-labelledby");
      const desc=read("desc","aria-describedby");
      cache.set(id,[label,desc!==label && desc].filter(Boolean).join(" — "));
    } catch { /* Missing or unsafe media is handled by the existing resource pipeline. */ }
    return cache.get(id);
  };
}
function pictureLabels(source, events, zip, part) {
  const fallback=svgLabels(zip,part);
  if (!source.includes("docPr")) return source;
  const doc = parseXML(source, "Word picture alternatives");
  const wp = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";
  const pic = "http://schemas.openxmlformats.org/drawingml/2006/picture";
  const adec = "http://schemas.microsoft.com/office/drawing/2017/decorative";
  let changed = false;
  for (const prop of Array.from(doc.getElementsByTagNameNS(wp, "docPr"))) {
    const holder = prop.parentNode;
    const pictures = holder.getElementsByTagNameNS(pic, "pic");
    if (pictures.length !== 1 || pictures[0].parentNode.localName !== "graphicData") continue;
    const inner = pictures[0].getElementsByTagNameNS(pic, "cNvPr")[0];
    const read = k => prop.getAttribute(k)?.trim() || inner?.getAttribute(k)?.trim() || "";
    const title = read("title");
    const decorative = Array.from(prop.getElementsByTagNameNS(adec, "decorative"))
      .some(n => /^(1|true|on)$/i.test(n.getAttribute("val")));
    const description = read("descr") || title || (!decorative && fallback(pictures[0]));
    if (decorative ? description : !description) events.push({
      stage:"pictures", severity:"warning",
      code:decorative ? "PICTURE_DECORATIVE_CONFLICT" : "PICTURE_ALT_UNKNOWN",
      message:decorative ? "Decorative picture also carries a label" : "No reliable picture description"
    });
    for (const [key, value] of [["descr", decorative ? "" : description || "图片（原稿未提供替代文字）"],
        ["title", decorative || title === description ? "" : title]]) {
      if ((prop.getAttribute(key) || "") === value) continue;
      if (value) prop.setAttribute(key, value);
      else prop.removeAttribute(key);
      changed = true;
    }
  }
  return changed ? new XMLSerializer().serializeToString(doc) : source;
}
globalThis.pictureLabels = pictureLabels;
// Normalize picture clicks to Word hyperlinks in the temporary input only.
// Reuse Pandoc's relationship reader and keep the drawing ID for Lua layout.
function pictureClicks(source, zip, part) {
  if (!source.includes("hlinkClick")) return source;
  const path = part.replace("word/", "word/_rels/") + ".rels";
  if (!zip.entries.some(e => e.name === path)) return source;
  const rels = parseXML(zipText(zip,path), "picture hyperlinks");
  const allowed = new Set(Array.from(rels.getElementsByTagNameNS("*","Relationship"))
    .filter(r => r.getAttribute("TargetMode") === "External" &&
      /\/hyperlink$/.test(r.getAttribute("Type")) &&
      /^(https?:\/\/|mailto:)/i.test(r.getAttribute("Target")))
    .map(r => r.getAttribute("Id")));
  return wrapPictureClicks(source, allowed);
}

function wrapPictureClicks(source, allowed) {
  const doc = parseXML(source, "drawing click targets");
  const w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const r = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const a = "http://schemas.openxmlformats.org/drawingml/2006/main";
  const wp = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";
  const pic = "http://schemas.openxmlformats.org/drawingml/2006/picture";
  const is = (e, ns, name) => e?.namespaceURI === ns && e.localName === name;
  let changed = false;
  for (const click of Array.from(doc.getElementsByTagNameNS(a, "hlinkClick"))) {
    const id = click.getAttributeNS(r,"id");
    if (!id || !allowed.has(id) || !is(click.parentNode,wp,"docPr")) continue;
    const holder = click.parentNode.parentNode;
    const drawing = holder.parentNode;
    const run = drawing?.parentNode;
    if (!is(drawing,w,"drawing") || !is(run,w,"r") || !is(run.parentNode,w,"p")) continue;
    const image = holder.getElementsByTagNameNS(pic,"pic")[0];
    if (image?.parentNode?.parentNode?.parentNode !== holder) continue;
    // A mixed run must not extend the click area to neighbouring text.
    const para = run.parentNode;
    const shell = () => {
      const copy = run.cloneNode(false);
      const props = Array.from(run.childNodes).find(n => is(n,w,"rPr"));
      if (props) copy.appendChild(props.cloneNode(true));
      return copy;
    };
    const prefix = shell();
    const target = shell();
    let hasPrefix = false;
    for (const n of Array.from(run.childNodes)) {
      if (n === drawing) break;
      if (n.nodeType === 1 && !is(n,w,"rPr")) {
        prefix.appendChild(n);
        hasPrefix = true;
      }
    }
    if (hasPrefix) para.insertBefore(prefix,run);
    target.appendChild(drawing);
    const link = doc.createElementNS(w,"w:hyperlink");
    link.setAttributeNS(r,"r:id",id);
    link.appendChild(target);
    para.insertBefore(link,run);
    if (!Array.from(run.childNodes).some(n => n.nodeType === 1 && !is(n,w,"rPr"))) para.removeChild(run);
    changed = true;
  }
  return changed ? new XMLSerializer().serializeToString(doc) : source;
}
globalThis.wrapPictureClicks = wrapPictureClicks;

// Reader metadata counts every pic; its media collector compacts unresolved
// embeds. Exclude broken slots from both passes in the temporary input.
function compositeMedia(source, zip, part, events) {
  if (!source.includes("pic") || !/(?:wgp|wpc|grpSp)/.test(source)) return source;
  const file = part.replace("word/", "word/_rels/") + ".rels";
  if (!zip.entries.some(e => e.name === file)) return source;
  const rels = parseXML(zipText(zip, file), "composite media relationships");
  const targets = new Map(Array.from(rels.getElementsByTagNameNS("*","Relationship"))
    .map(r => [r.getAttribute("Id"), r.getAttribute("Target")]));
  const names = new Set(zip.entries.map(e=>e.name));
  const doc = parseXML(source,"composite picture slots");
  const pic = "http://schemas.openxmlformats.org/drawingml/2006/picture";
  const a = "http://schemas.openxmlformats.org/drawingml/2006/main";
  const r = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  let changed = false;
  for (const child of Array.from(doc.getElementsByTagNameNS(pic,"pic"))) {
    if (!["wgp","wpc","grpSp"].includes(child.parentNode.localName)) continue;
    const id = child.getElementsByTagNameNS(a,"blip")[0]?.getAttributeNS(r,"embed");
    if (!id) continue;
    const target = targets.get(id);
    if (target && (!/^media\/[\w.-]+$/.test(target) || names.has("word/"+target))) continue;
    events.push({stage:"pictures", severity:"warning", code:"COMPOSITE_MEDIA_MISSING",
      message:"Unresolved picture in a drawing group or canvas"});
    child.parentNode.removeChild(child);
    changed = true;
  }
  return changed ? new XMLSerializer().serializeToString(doc) : source;
}

// The WASM VML reader skips legacy text boxes. Move a standalone box's
// paragraphs to its anchor in the temporary copy, preserving the note runs.
function flowNoteBoxes(source) {
  if (!source.includes("txbxContent") || !source.includes("noteReference")) return source;
  const w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const doc = parseXML(source, "note boxes");
  let changed = false;
  const children = n => Array.from(n.childNodes).filter(e => e.nodeType === 1);
  for (const box of Array.from(doc.getElementsByTagNameNS(w,"txbxContent"))) {
    if (!["footnoteReference","endnoteReference"].some(k => box.getElementsByTagNameNS(w,k).length)) continue;
    const pict = box.parentNode.parentNode.parentNode;
    if (pict.namespaceURI !== w || pict.localName !== "pict") continue;
    const run = pict.parentNode, p = run.parentNode;
    if (run.localName !== "r" || p.localName !== "p" ||
        children(run).some(n => n !== pict && n.localName !== "rPr") ||
        children(p).some(n => n !== run && n.localName !== "pPr") ||
        p.getElementsByTagNameNS(w,"sectPr").length ||
        children(pict).length !== 1 || pict.getElementsByTagNameNS(w,"txbxContent").length !== 1) continue;
    for (const b of children(box)) p.parentNode.insertBefore(b,p);
    p.parentNode.removeChild(p);
    changed = true;
  }
  return changed ? new XMLSerializer().serializeToString(doc) : source;
}
globalThis.flowNoteBoxes = flowNoteBoxes;

// Preserve same-run custom labels by typed source id across the WASM reader.
function noteMarks(source) {
  const marks = new Map();
  if (!source.includes("customMarkFollows")) return marks;
  const w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const doc = parseXML(source, "custom note marks");
  for (const kind of ["footnote","endnote"]) {
    for (const ref of Array.from(doc.getElementsByTagNameNS(w,kind+"Reference"))) {
      let next = ref.nextSibling;
      while (next && next.nodeType !== 1) next = next.nextSibling;
      if (/^(1|true|on)$/i.test(ref.getAttributeNS(w,"customMarkFollows")) &&
          next?.namespaceURI === w && next.localName === "t" && next.textContent.trim()) {
        marks.set(kind+":"+ref.getAttributeNS(w,"id"),next.textContent.trim());
      }
    }
  }
  return marks;
}
globalThis.noteMarks = noteMarks;
globalThis.restoreNoteMarks = (path,info,preview) => {
  if (!info || (!preview && !info.marks.size && !info.lists.size)) return;
  const {marks,lists}=info;
  const ast = JSON.parse(decode(readBytes(path)));
  const stack = [ast.blocks];
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== "object") continue;
    if (node.t === "Span" && node.c[0][1].includes("docx-source-note")) {
      const attrs = node.c[0][2], a = Object.fromEntries(attrs);
      if (preview && a["data-docx-note-kind"]==="endnote") attrs.push(["data-xp-preview-request","1"]);
      const key=a["data-docx-note-kind"]+":"+a["data-docx-note-id"];
      const note=node.c[1][0];
      if (note?.t==="Note") restoreNoteList(note.c,lists.get(key));
      const mark = marks.get(key);
      if (mark) attrs.push(["data-xp-custom-mark",mark]);
    }
    for (const child of Object.values(node)) if (typeof child === "object") stack.push(child);
  }
  writeBytes(path,encode(JSON.stringify(ast)));
};

// Only reconstruct simple top-level decimal lists with an unambiguous block
// alignment. Never replace a native list, override or nested numbering scheme.
function noteLists(zip) {
  const result = new Map();
  const has = path => zip.entries.some(e => e.name === path);
  if (!has("word/numbering.xml")) return result;
  const w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const all = (el,k) => Array.from(el.getElementsByTagNameNS(w,k));
  const val = (el,k) => all(el,k)[0]?.getAttributeNS(w,"val");
  const nums = parseXML(zipText(zip,"word/numbering.xml"),"note numbering");
  const simple = new Set(), ids = new Set();
  for (const a of all(nums,"abstractNum")) {
    const l = all(a,"lvl").find(n=>n.getAttributeNS(w,"ilvl")==="0");
    if (l && val(l,"numFmt")==="decimal" && val(l,"lvlText")==="%1." && val(l,"start")==="1")
      simple.add(a.getAttributeNS(w,"abstractNumId"));
  }
  for (const n of all(nums,"num")) if (!all(n,"lvlOverride").length && simple.has(val(n,"abstractNumId")))
    ids.add(n.getAttributeNS(w,"numId"));
  for (const k of ["footnote","endnote"]) {
    const file = "word/"+k+"s.xml";
    if (!has(file)) continue;
    const xml = zipText(zip,file);
    if (!xml.includes("numPr")) continue;
    for (const n of all(parseXML(xml,file),k)) {
      const blocks = Array.from(n.childNodes).filter(x=>x.nodeType===1);
      if (!blocks.every(p=>p.localName==="p")) continue;
      const plan = blocks.map(p=>{
        const pr=all(p,"numPr")[0], id=pr && val(pr,"numId");
        return pr && ids.has(id) && val(pr,"ilvl")==="0" ? id : null;
      });
      if (plan.some(Boolean)) result.set(k+":"+n.getAttributeNS(w,"id"),plan);
    }
  }
  return result;
}
function restoreNoteList(blocks,plan) {
  if (!plan || blocks.length!==plan.length || blocks.some(b=>!["Para","Plain"].includes(b.t))) return;
  for (let i=plan.length-1;i>=0;i--) {
    if (!plan[i]) continue;
    let start=i;
    while (start>0 && plan[start-1]===plan[i]) start--;
    const items=blocks.slice(start,i+1).map(b=>[b]);
    blocks.splice(start,items.length,{t:"OrderedList",c:[[1,{t:"Decimal"},{t:"Period"}],items]});
    i=start;
  }
}
globalThis.restoreNoteList = restoreNoteList;
