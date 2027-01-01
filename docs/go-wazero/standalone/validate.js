import {
  inspectZip,
  zipText,
} from "../../../sites-docx/public/runtime/zip.mjs";
import { parseXML } from "../../../sites-docx/public/runtime/document.mjs";

export function validateBook(bytes, debug, cover) {
  const zip = inspectZip(bytes),
    first = zip.entries[0];
  const names = new Set(zip.entries.map((e) => e.name)),
    ids = new Map(),
    refs = [],
    manifest = new Map(),
    resources = new Set();
  function check(ok, msg) {
    if (!ok) throw Error("EPUB_INVALID " + msg);
  }
  check(
    first.name === "mimetype" &&
      !first.local &&
      !first.method &&
      zipText(zip, "mimetype") === "application/epub+zip",
    "mimetype",
  );
  const xml = (name) =>
    parseXML(zipText(zip, name).replace(/<!DOCTYPE[^>]*>/gi, ""), name);
  const opf = xml("META-INF/container.xml")
    .getElementsByTagName("rootfile")[0]
    ?.getAttribute("full-path");
  check(names.has(opf), "rootfile");
  function link(name, raw, anchor = false) {
    raw = raw.trim();
    if (anchor && /^(https?:\/\/|mailto:)/i.test(raw)) return;
    check(
      raw && !/^(?:[a-z][\w+.-]*:|\/)|[\\\x00-\x1f]/i.test(raw),
      name + " unsafe " + raw,
    );
    const path = decodeURIComponent(
      uriPath(raw, "https://epub.invalid/" + name).slice(1),
    );
    check(names.has(path), name + " missing " + path);
    const hash = raw.indexOf("#");
    if (hash >= 0)
      refs.push([name, path, decodeURIComponent(raw.slice(hash + 1))]);
    return path;
  }
  function css(name, text) {
    text = text.replace(/\/\*[\s\S]*?\*\//g, "");
    check(!/@import/i.test(text), name + " import");
    text.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (_, q, url) => {
      link(name, url);
      return "";
    });
  }
  let covers = 0;
  let spine = 0,
    nav = 0;
  for (const name of names) {
    if (/\.css$/i.test(name)) {
      css(name, zipText(zip, name));
      continue;
    }
    if (!/\.(opf|xhtml|ncx|svg)$/i.test(name)) continue;
    const seen = new Set();
    ids.set(name, seen);
    for (const el of Array.from(xml(name).getElementsByTagName("*"))) {
      const get = (k) => el.getAttribute(k),
        tag = el.localName,
        id = get("id") || get("xml:id");
      if (id) {
        check(!seen.has(id), name + " duplicate " + id);
        seen.add(id);
      }
      if (!debug)
        for (const a of Array.from(el.attributes))
          check(!a.name.startsWith("data-docx-"), name + " debug");
      for (const key of ["src", "href", "xlink:href", "poster", "data"]) {
        if (!el.hasAttribute(key) || (key === "data" && tag !== "object"))
          continue;
        const target = link(
          name,
          get(key),
          key === "href" && ["a", "reference"].includes(tag),
        );
        if (name === opf && tag === "item" && key === "href") {
          check(
            id && get("media-type") && !resources.has(target),
            "manifest " + target,
          );
          if (
            (get("properties") || "").split(/\s+/).includes("cover-image") ||
            id === "cover-image"
          )
            covers++;
          manifest.set(id, target);
          resources.add(target);
          if (/\bnav\b/.test(get("properties"))) nav++;
        }
      }
      if (name === opf && tag === "itemref") {
        spine++;
        check(manifest.has(get("idref")), "spine " + get("idref"));
      }
      if (name === opf && tag === "spine" && get("toc"))
        check(manifest.has(get("toc")), "toc");
      if (tag === "style") css(name, el.textContent);
      if (get("style")) css(name, get("style"));
      for (const attr of [
        "fill",
        "stroke",
        "filter",
        "clip-path",
        "mask",
        "marker-end",
        "marker-start",
      ])
        if (get(attr)) css(name, get(attr));
    }
  }
  check(
    spine &&
      (!/^3/.test(xml(opf).documentElement.getAttribute("version")) ||
        nav === 1),
    "navigation",
  );
  if (cover) check(covers === 1, "cover");
  for (const name of names)
    if (
      name !== "mimetype" &&
      name !== opf &&
      !name.startsWith("META-INF/") &&
      !name.endsWith("/")
    )
      check(resources.has(name), "unlisted " + name);
  for (const [from, path, id] of refs)
    check(ids.get(path)?.has(id), from + " missing " + path + "#" + id);
}
