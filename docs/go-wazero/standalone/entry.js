import "./run-language.js";
import "./publication.js";
import { omitFilenameHeading } from "../../../sites-docx/public/runtime/chapter-title.mjs";
globalThis.removeFilenameHeading = (output, blocks) => {
  const book = new Blob([readBytes(output)]);
  const cleaned = omitFilenameHeading(book, blocks);
  if (cleaned !== book) writeBytes(output, cleaned.data);
};
import "./accessibility.js";
import "./native-math.js";
import "./forms.js";
import { validateBook } from "./validate.js";
globalThis.validateBook = validateBook;
import { cleanNode } from "./clean.js";
import {
  parseWrapperArgs,
  loadProfile,
  mergeCliAndProfile,
  buildFilterMetadataArgs,
  conversionError,
  EXIT,
} from "../../../packages/conversion-contract/index.mjs";
import { preflightDocx } from "../../../packages/cli/preflight.mjs";
import { runEnhancedPipeline } from "../../../packages/cli/pipeline.mjs";
import { renderMetafile } from "../../../sites-docx/public/runtime/metafile-core.mjs";
import { createWMF } from "../../../sites-docx/public/runtime/vendor/legacy-math/wmf.mjs";
import {
  extractFonts,
  attachFonts,
} from "../../../sites-docx/public/runtime/fonts.mjs";
import { inspectZip } from "../../../sites-docx/public/runtime/zip.mjs";
import {
  citationIds,
  plainMeta,
} from "../../../sites-docx/public/runtime/contract.mjs";
import { formulaStatistics } from "../../../sites-docx/public/runtime/legacy-math.mjs";
globalThis.counts = formulaStatistics;
import { validateCSL } from "../../../sites-docx/public/runtime/document.mjs";
globalThis.hostWMF = { createWMF };
globalThis.render = renderMetafile;
globalThis.embedFonts = (output, input, events) => {
  if (!extra.fonts) return;
  const warnings = [],
    fonts = extractFonts(
      inspectZip(readBytes(input), { docx: true }),
      true,
      warnings,
    );
  events.push(
    ...warnings.map((w) => ({ ...w, stage: "fonts", severity: "warning" })),
  );
  if (fonts.length) {
    const embedded = new Set(fonts.map((f) => f.path));
    for (let i = events.length - 1; i >= 0; i--)
      if (
        events[i].code === "FONT_EMBED_SKIPPED" &&
        embedded.has(events[i].sourcePart)
      )
        events.splice(i, 1);
    const blob = attachFonts(new Blob([readBytes(output)]), fonts);
    writeBytes(output, blob.data);
    events.push({
      code: "FONTS_EMBEDDED",
      stage: "fonts",
      severity: "info",
      count: fonts.length,
    });
  }
};
globalThis.extendAST = (ast, dir, events) => {
  ast = cite(ast, events);
  if (extra.lua?.length) {
    ast = JSON.parse(userLua(extra.lua, JSON.stringify(ast)));
    events.push({
      code: "USER_LUA_APPLIED",
      stage: "lua",
      severity: "info",
      count: extra.lua.length,
    });
  }
  const cache = new Map(),
    seenSVG = new Set(),
    ids = new Set(),
    references = [];

  function walk(n) {
    if (!n || typeof n !== "object") return;
    if (/^epub/i.test(extra.writer)) {
      cleanNode(n, dir, events, seenSVG);
      // Pandoc Attr is [id, classes, key-value pairs], including header/table attributes.
      if (Array.isArray(n) && n.length === 3 && typeof n[0] === "string" &&
          n[0] && Array.isArray(n[1]) && Array.isArray(n[2])) ids.add(n[0]);
      if (n.t === "Link" && n.c[2][0].startsWith("#") &&
          n.c[0][1].some(c => c === "docx-field-ref" || c === "docx-field-pageref")) {
        references.push(n);
      }
    }
    if (n.t === "Image") {
      const src = n.c[2][0];
      if (extra.compress && /^assets\/.*\.(png|jpe?g)$/i.test(src)) {
        if (!cache.has(src)) {
          const result = JSON.parse(compress(src));
          cache.set(src, result.path);
          if (result.code) events.push({ ...result, stage: "images" });
        }
        n.c[2][0] = cache.get(src);
      }
    }
    Object.values(n).forEach(walk);
    // Wrap after visiting descendants so sanitization still reaches every cell.
    if (n.t === "Table" && /^epub/i.test(extra.writer)) {
      const table = { t: n.t, c: n.c };
      n.t = "Div";
      n.c = [["", ["docx-table-scroll"], [["style", "max-width:100%;overflow-x:auto"]]], [table]];
    }
  }
  if (/^epub/i.test(extra.writer)) walk(ast);
  else walk(ast.blocks);
  // Resolve after the full pass: forward references are common in Word.
  for (const link of references) {
    const target = link.c[2][0].slice(1);
    if (ids.has(target)) continue;
    link.t = "Span";
    link.c = link.c.slice(0, 2);
    events.push({ code: "FIELD_TARGET_MISSING", severity: "warning", stage: "fields",
      message: "Missing Word bookmark; preserved cached field text: " + target });
  }
  return ast;
};
function cite(ast, events) {
  if (!extra.cite) return ast;
  const ids = citationIds(ast);
  if (!ids.length) throw Error("CITATIONS_NONE");
  const seen = new Set(),
    refs = ast.meta.references?.c || [];
  function add(r) {
    const id = String(plainMeta(r)?.id || "");
    if (!id || seen.has(id)) throw Error("REFERENCE_CONFLICT: " + id);
    seen.add(id);
  }
  refs.forEach(add);
  const meta = (v) =>
    Array.isArray(v)
      ? { t: "MetaList", c: v.map(meta) }
      : v && typeof v === "object"
        ? {
            t: "MetaMap",
            c: Object.fromEntries(
              Object.entries(v).map(([k, x]) => [k, meta(x)]),
            ),
          }
        : typeof v === "boolean"
          ? { t: "MetaBool", c: v }
          : { t: "MetaString", c: String(v ?? "") };
  const call = (args) => {
    const r = runStageGo(args);
    if (r.status || /CitationNotFound|CouldNotFetchResource/.test(r.stderr))
      throw Error("CITATIONS_FAILED " + r.stderr);
  };
  for (const name of extra.bibs) {
    let file = name;
    if (!name.endsWith(".json")) {
      file = "refs.json";
      call([
        name,
        "-f",
        name.endsWith(".bibtex") ? "bibtex" : "biblatex",
        "-t",
        "csljson",
        "-o",
        file,
      ]);
    }
    const records = JSON.parse(decode(readBytes("/job/" + file)));
    if (!Array.isArray(records)) throw Error("REFERENCES_INVALID");
    for (const r of records) {
      const item = meta(r);
      add(item);
      refs.push(item);
    }
  }
  const missing = ids.filter((id) => !seen.has(id));
  if (missing.length) throw Error("REFERENCE_MISSING: " + missing.join(","));
  ast.meta.references = { t: "MetaList", c: refs };
  validateCSL(decode(readBytes("/job/style.csl")));
  writeBytes("/job/cite.json", encode(JSON.stringify(ast)));
  call([
    "cite.json",
    "-f",
    "json",
    "-t",
    "json",
    "--citeproc",
    "--csl=style.csl",
    "-o",
    "cited.json",
  ]);
  events.push({
    code: "CITATIONS_FORMATTED",
    stage: "citations",
    count: ids.length,
    severity: "info",
  });
  return JSON.parse(decode(readBytes("/job/cited.json")));
}
globalThis.parseCLI = (args) =>
  JSON.stringify(parseWrapperArgs(JSON.parse(args)));
globalThis.convert = (opts, settings, hash) => {
  const options = JSON.parse(opts);
  globalThis.extra = JSON.parse(settings);
  extra.writer = options.to;
  const inputPath = options.input,
    outputPath = options.output;
  const pre = preflightDocx(inputPath, { from: options.from || "docx" });
  if (!pre.ok) throw conversionError(pre.exitCode, pre.payload);
  inspectZip(readBytes(inputPath), { docx: true });
  verifyInput();
  const enhanced = options.anyPreserve,
    writer = options.to;
  const profile = loadProfile(
    "/",
    options.profile || (/^epub/.test(writer) ? "epub" : "academic"),
  );
  const config = enhanced
    ? mergeCliAndProfile(options, profile.data)
    : {
        ...mergeCliAndProfile(options, {}),
        strict: options.strict,
        retainSourceDebugData: true,
        profileName: "none",
      };
  runEnhancedPipeline({
    options,
    located: { wasmPath: "embedded" },
    root: "/",
    wasmSha: hash,
    wasmtime: "wazero",
    jobDir: "/job",
    inputPath,
    outputPath,
    writer,
    profile,
    config,
    inputSha256: pre.inputSha256,
    inventory: pre.inventory,
    enhanced,
  });
};

// Emergency breaks for long tokens in prose, without changing white-space.
globalThis.proseReflowCss = "\np { overflow-wrap: break-word; }\n";
