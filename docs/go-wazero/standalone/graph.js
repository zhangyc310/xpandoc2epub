import { orgSvg } from "./org-chart.ts";
import { XMLSerializer } from "../../../sites-docx/public/runtime/vendor/xml.mjs";
import { describeGraph } from "./relations.ts";
import { parseXML } from "../../../sites-docx/public/runtime/document.mjs";
import { zipText } from "../../../sites-docx/public/runtime/zip.mjs";

const all = (n, k) => Array.from(n.getElementsByTagNameNS("*", k));
const key = (labels) => JSON.stringify([...labels].sort());
const graphs = new Map(), layouts = new Map();
let visibleLabels = "";
globalThis.diagramLabels = () => visibleLabels;
export function collectGraphs(zip, source, events) {
  graphs.clear();
  layouts.clear();
  visibleLabels = "";
  if (!source.includes("relIds") && !source.includes("wpc")) return;
  const store = (node, canvas) => {
    const graph = describeGraph(
      node,
      canvas,
      all,
      (e, k) => e.getAttribute(k) || undefined,
      (e) => e.textContent,
    );
    if (!graph) return;
    const id = key(graph.labels);
    graphs.set(id, graphs.has(id) ? null : graph);
    return graph;
  };
  try {
    const doc = parseXML(source, "drawing alternatives");
    for (const canvas of all(doc, "wpc")) store(canvas, true);
    const links = all(doc, "relIds");
    if (!links.length) return;
    const rels = parseXML(
      zipText(zip, "word/_rels/document.xml.rels"),
      "diagram links",
    );
    const relationships = all(rels, "Relationship");
    const cached = relationships.some(r => r.getAttribute("Type")?.endsWith("/diagramDrawing"));
    const seen = new Set();
    let changed = false;
    for (const link of links) {
      const id = link.getAttributeNS(
        "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
        "dm",
      );
      const rel = all(rels, "Relationship").find(
        (r) => r.getAttribute("Id") === id,
      );
      const part = rel?.getAttribute("Target");
      if (
        !part ||
        !/^diagrams\/data[0-9]+\.xml$/.test(part) ||
        rel.getAttribute("TargetMode") === "External" ||
        seen.has(part)
      )
        continue;
      seen.add(part);
      const model = parseXML(zipText(zip, "word/" + part), "diagram model");
      const graph = store(model, false);
      // Only replace the exact inline diagram in the temporary reader copy.
      if (!graph || cached || all(model, "dataModelExt").length ||
          !rel.getAttribute("Type")?.endsWith("/diagramData") ||
          link.namespaceURI !== "http://schemas.openxmlformats.org/drawingml/2006/diagram") continue;
      const w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
      const drawing = link.parentNode?.parentNode?.parentNode?.parentNode;
      if (drawing?.localName !== "drawing" || drawing.namespaceURI !== w ||
          drawing.parentNode?.localName !== "r" || all(drawing, "relIds").length !== 1) continue;
      if (graph.org && graph.ordinary.length && links.length === 1) {
        layouts.set(key(graph.ordinary),graph.org);
        continue;
      }
      const text = doc.createElementNS(w, "w:t");
      text.appendChild(doc.createTextNode(graph.description));
      drawing.parentNode.replaceChild(text, drawing);
      changed = true;
      events.push({stage:"pictures", severity:"warning", code:"SMARTART_TEXT_FALLBACK",
        message:"Uncached diagram rendered as model relationships"});
    }
    if (changed) return new XMLSerializer().serializeToString(doc);
  } catch {
    events.push({
      stage: "pictures",
      severity: "warning",
      code: "GRAPH_DESCRIPTION_UNAVAILABLE",
      message: "Cannot resolve diagram model",
    });
  }
}

// Match the exact multiset of visible labels. Refuse ambiguous source models.
export function describeSVG(root) {
  if (
    !graphs.size ||
    !/\bdocx-drawing-svg\b/.test(root.getAttribute("class") || "") ||
    all(root, "desc").length ||
    all(root, "title").length
  )
    return false;
  const graph = graphs.get(
    key(all(root, "text").map((n) => n.textContent.trim())),
  );
  if (!graph) return false;
  for (const [tag, value] of [
    ["desc", graph.description],
    ["title", graph.title],
  ]) {
    const el = root.ownerDocument.createElementNS(root.namespaceURI, tag);
    el.appendChild(root.ownerDocument.createTextNode(value));
    root.insertBefore(el, root.firstChild);
  }
  root.setAttribute("role", "img");
  return true;
}

// Only synthesize geometry for the uncached Lua fallback and an unambiguous
// data model. The result still passes through the normal SVG sanitizer.
export function layoutSVG(root) {
  if (!layouts.size || !/\bdocx-uncached-diagram\b/.test(root.getAttribute("class") || "")) return;
  const tree = layouts.get(key(all(root, "text").map(t => t.textContent.trim())));
  if (!tree) return;
  const [, , w, h] = root.getAttribute("viewBox").split(/\s+/).map(Number);
  if (!(w > 0 && h > 0 && Number.isFinite(w+h))) return;
  visibleLabels = [...tree.names.values()].join("");
  const body = orgSvg(tree, w, h, all(root, "rect")[0]?.getAttribute("fill"));
  const svg = parseXML('<svg xmlns="http://www.w3.org/2000/svg">'+body+'</svg>', "organization layout");
  while (root.firstChild) root.removeChild(root.firstChild);
  for (const node of Array.from(svg.documentElement.childNodes)) {
    root.appendChild(root.ownerDocument.importNode(node, true));
  }
  return true;
}
