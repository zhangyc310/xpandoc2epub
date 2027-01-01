import { describeSVG, layoutSVG } from "./graph.js";
import { parseXML } from "../../../sites-docx/public/runtime/document.mjs";
import { XMLSerializer } from "../../../sites-docx/public/runtime/vendor/xml.mjs";
import { sanitizeMathML } from "../../../sites-docx/public/runtime/mathml.mjs";

const svgNS = "http://www.w3.org/2000/svg";
const allowed = new Set(
  "svg g defs path rect circle ellipse line polyline polygon text tspan title desc linearGradient radialGradient stop clipPath mask pattern use symbol marker textPath filter feDropShadow feGaussianBlur feOffset feMerge feMergeNode feFlood feComposite feColorMatrix feBlend".split(
    " ",
  ),
);
export function cleanSVG(source, warn, inline = false) {
  const doc = parseXML(source, "SVG"),
    root = doc.documentElement;
  if (root.localName !== "svg" || root.namespaceURI !== svgNS)
    throw Error("SVG_INVALID");
  const laidOut = inline && layoutSVG(root);
  let changed = false;
  function walk(el) {
    for (const a of Array.from(el.attributes)) {
      const name = a.localName.toLowerCase(),
        v = a.value;
      if (
        /^on|^base$|^src$/.test(name) ||
        (name === "href" && !/^#[\w:.-]+$/.test(v)) ||
        (name === "style" &&
          !/^(?:(?:position|left|top|pointer-events|z-index|width|height|max-width|display|vertical-align|margin|white-space|fill|stroke|font-size|font-weight|font-family|text-anchor|opacity)\s*:[\w .%,#-]+;?\s*)+$/i.test(
            v,
          )) ||
        (/url\s*\(/i.test(v) && !/^url\(#[\w:.-]+\)$/.test(v)) ||
        /[\\\x00-\x1f]|\/\*|@import|expression\s*\(/i.test(v)
      ) {
        el.removeAttributeNode(a);
        changed = true;
      }
    }
    for (const c of Array.from(el.childNodes)) {
      if (
        c.nodeType === 1 &&
        c.namespaceURI === svgNS &&
        allowed.has(c.localName)
      )
        walk(c);
      else if (c.nodeType !== 3 && c.nodeType !== 4) {
        el.removeChild(c);
        changed = true;
      }
    }
  }
  walk(root);
  if (changed) warn("SVG_SANITIZED");
  return (inline && describeSVG(root)) || laidOut || changed || !source.trim().startsWith("<svg")
    ? new XMLSerializer().serializeToString(root)
    : source;
}

export function cleanNode(n, dir, events, seen) {
  const warn = (code) =>
    events.push({
      code,
      stage: "sanitize",
      severity: "warning",
      message: code,
    });
  if (n.t === "RawInline" || n.t === "RawBlock") {
    const [format, text] = n.c;
    if (format === "html" && /^\s*<math[\s>]/.test(text)) {
      const math = sanitizeMathML(text);
      if (/<mtable\b/.test(math)) {
        const display = /<math\b[^>]*display="block"/.test(math) ? "block" : "inline-block";
        n.c[1] = '<span tabindex="0" style="display:' + display +
          ';max-width:100%;overflow-x:auto;vertical-align:middle">' + math + '</span>';
      } else n.c[1] = math;
    } else if (format === "html" && /^\s*<svg[\s>]/.test(text))
      n.c[1] = cleanSVG(text, warn, true);
    else {
      warn("RAW_REMOVED");
      if (n.t === "RawInline") {
        n.t = "Str";
        n.c = "";
      } else {
        n.t = "Para";
        n.c = [];
      }
    }
  } else if (n.t === "Link" && !/^(https?:\/\/|mailto:|#)/i.test(n.c[2][0])) {
    n.t = "Span";
    n.c = n.c.slice(0, 2);
    warn("LINK_REMOVED");
  } else if (n.t === "Image") {
    const src = n.c[2][0],
      file = dir + "/" + src;
    if (
      !/^assets\/[^\\:?#]+\.(png|gif|jpe?g|svg|webp)$/i.test(src) ||
      src.split("/").includes("..") ||
      stat(file) < 0
    ) {
      n.t = "Span";
      n.c = [
        n.c[0],
        n.c[1].length ? n.c[1] : [{ t: "Str", c: "[图片无法保留]" }],
      ];
      warn("IMAGE_UNAVAILABLE");
    } else if (/\.svg$/i.test(src) && !seen.has(src)) {
      seen.add(src);
      writeBytes(file, encode(cleanSVG(decode(readBytes(file)), warn)));
    }
  }
}
