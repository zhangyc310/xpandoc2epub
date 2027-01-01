// Package the existing conversion sources. Refuse drift at integration points.
import { build } from "../../../sites-docx/node_modules/esbuild/lib/main.js";
import fs from "node:fs";
import { createHash } from "node:crypto";
const root = "../../../",
  site = root + "sites-docx/public/";
// Only refresh this program's generated staging tree.
if (fs.existsSync("assets") && !fs.existsSync("assets/dist/manifest.json"))
  throw Error("unexpected assets directory");
fs.rmSync("assets", { recursive: true, force: true });
const copy = (src, dest) =>
  fs.cpSync(src, "assets/" + dest, {
    recursive: true,
    filter: (p) => !p.endsWith(".DS_Store"),
  });
const sha = (p) =>
  createHash("sha256").update(fs.readFileSync(p)).digest("hex");
const manifest = JSON.parse(fs.readFileSync(root + "dist/manifest.json"));
if (
  sha(root + "dist/pandoc.wasm") !== manifest.sha256 ||
  !fs
    .readFileSync(site + "runtime/engine-info.mjs", "utf8")
    .includes(manifest.sha256)
)
  throw Error("engine mismatch");
const emf = site + "runtime/vendor/legacy-math/emf2svg.wasm";
if (
  !fs
    .readFileSync(site + "runtime/metafile-core.mjs", "utf8")
    .includes(sha(emf))
)
  throw Error("EMF hash mismatch");
for (const p of [
  "filters",
  "profiles",
  "dist/pandoc.wasm",
  "dist/manifest.json",
])
  copy(root + p, p);
for (const p of ["default.csl", "translations"]) copy(site + "engine/" + p, p);
copy(emf, "emf.wasm");
copy(site + "runtime/vendor/licenses", "licenses/vendor");
copy(site + "licenses", "licenses/site");
function patch(s, a, b) {
  const r = s.replace(a, b);
  if (s === r) throw Error("source changed: " + a);
  return r;
}
// Only the standalone adapter supplies the custom attribute. Keep the
// shared filter unchanged and fail the build if the integration point moves.
const notesPath = "assets/filters/lib/notes.lua";
fs.writeFileSync(notesPath,patch(fs.readFileSync(notesPath,"utf8"),
  "counter.sid, counter.next = current, counter.next + 1",
  `local custom = a["data-xp-custom-mark"]
    if custom and custom ~= "" then
      label = custom
      local first = note.content[1]
      if first and (first.t == "Para" or first.t == "Plain") then
        local item = first.content[1]
        if item and (item.t == "Span" or item.t == "Str") and pandoc.utils.stringify(item) == label then
          first.content:remove(1)
        end
      end
    else
      counter.next = counter.next + 1
    end
    counter.sid = current`));
// Carry bounded plain text for document endnotes whose destination may
// move to a different chapter. Do not fetch another file at reading time.
let luaNotes = patch(fs.readFileSync(notesPath,"utf8"),
  "group[kind]:insert(make_entry",
  `local preview
    if group == book and a["data-xp-preview-request"] then
      local text = pandoc.utils.stringify(note.content)
      if #text <= 4096 then preview = text end
    end
    group[kind]:insert(make_entry`);
fs.writeFileSync(notesPath,patch(luaNotes,'local classes = {"xp-note-ref"}',
  'if preview then attrs["data-xp-preview"] = preview end\n    local classes = {"xp-note-ref"}'));
const jsNotes = "assets/filters/notes.js";
fs.writeFileSync(jsNotes,patch(fs.readFileSync(jsNotes,"utf8"),
  "const note = document.getElementById(decodeURIComponent(ref.hash.slice(1)));",
  `let note = document.getElementById(decodeURIComponent(ref.hash.slice(1)));
    if (!note && ref.dataset.xpPreview) {
      note = element('div','xp-note');
      note.append(element('p','',ref.dataset.xpPreview));
    }`));
const cli = fs.readFileSync(root + "packages/cli/pandoc-plus.mjs", "utf8");
fs.writeFileSync(
  "assets/help.txt",
  cli
    .split("const HELP = `")[1]
    .split("`;")[0]
    .slice(2)
    .replaceAll("$" + "{EXTENSION_NAME}", "docx_style_data")
    .replace("$" + "{DEFAULT_PROFILE_NAME}", "academic") +
    "\nGo: --compress-images --embed-fonts --citeproc --bibliography FILE --csl FILE --user-lua FILE (repeatable) --cover PNG_OR_JPEG",
);
await build({
  entryPoints: ["entry.js"],
  bundle: true,
  format: "iife",
  target: "es2017",
  outfile: "assets/runtime.js",
  plugins: [
    {
      name: "go-host",
      setup(b) {
        b.onResolve({ filter: /^node:/ }, (args) => ({
          path: args.path,
          namespace: "host",
        }));
        b.onLoad({ filter: /.*/, namespace: "host" }, ({ path }) => ({
          contents:
            'export default host["' +
            path +
            '"]; export const {spawnSync,fileURLToPath,createHash}=host;',
        }));
        b.onLoad({ filter: /\.mjs$/ }, ({ path }) => {
          let s = fs.readFileSync(path, "utf8");
          if (path.endsWith("/legacy-math.mjs"))
            s = patch(
              s,
              "import {renderPreview} from './metafile.mjs';",
              "const renderPreview=undefined;",
            );
          if (path.endsWith("/pipeline.mjs")) {
            s = patch(s, "const from = enhanced", "let from = enhanced");
            s = patch(
              s,
              "const events = parseJsonDiagnostics(result.stderr);",
              `const events = parseJsonDiagnostics(result.stderr);
 for(const line of String(result.stderr||'').split('\\n'))if(line.startsWith('[WARNING]'))events.push({stage,code:'ENGINE_WARNING',severity:'warning',message:line});`,
            );
            s = patch(s, "const normalizedJson =", "restoreNoteMarks(sourceJson,marks,options.notePreview===true); if(enhanced) keepRunLanguage(sourceJson); const normalizedJson =");
            s = patch(s, "const stageA = runStage({",
              "const marks = enhanced && prepareForms(path.join(jobDir,guestIn),events); const stageA = runStage({");
            s = patch(
              s,
              "const stages = [];",
              "if(extra.cite&&!from.includes('+citations'))from+='+citations'; const stages = [];",
            );
            s = patch(
              s,
              "let ast = mathResult.ast;",
              `let ast = extendAST(mathResult.ast,jobDir,events);
 if (epub) loadPublication(ast.meta,inputPath);
 events.push({code:'FORMULA_STATISTICS',severity:'info',stage:'math-resources',...counts(ast)});
 `,
            );
            // Include the reconstructed diagram's visible text in the existing
            // language heuristic, inside its explicit-language guard.
            s = patch(s, "walkText(ast && ast.blocks);",
              "walkText(ast && ast.blocks); if (typeof diagramLabels === 'function') textParts.push(diagramLabels());");
            s = patch(
              s,
              "guestArgs.push(...(options.passthrough || []));",
              `if(extra.cover)guestArgs.push("--epub-cover-image="+extra.cover);
 guestArgs.push(...(options.passthrough || []));`,
            );
            s = patch(s, "epub-base.css'), epubBaseCss);",
              "epub-base.css'), epubBaseCss + globalThis.mathReflowCss + globalThis.proseReflowCss);");
            s = patch(
              s,
              "inspectEpubPackage(produced);",
              "if (!pandocMetaHasTitle(ast) && !(options.passthrough || []).some(a => /^(?:(?:-M|--metadata=)?title[:=]|--metadata-file)/.test(a))) removeFilenameHeading(produced,ast.blocks); if (enhanced) restoreNativeMath(produced,inputPath,events); embedFonts(produced,inputPath,events); reviewMetadata(produced); inspectEpubPackage(produced); validateBook(readBytes(produced),config.retainSourceDebugData,extra.cover);",
            );
            s = patch(
              s,
              "const strictMathFailure =",
              "let strictMathFailure =",
            );
            s = patch(
              s,
              "writeConversionBundle({",
              `const otherFailure = config.strict && events.some(e=>e.severity==='error'||['IMAGE_COMPRESSION_FAILED','FONT_INVALID','FONT_RESTRICTED','FONT_NO_SUBSETTING','FONT_PERMISSION_UNKNOWN'].includes(e.code));
 if(otherFailure)strictMathFailure=true;
 writeConversionBundle({`,
            );
            s = patch(
              s,
              "if (strictMathFailure) throw conversionError",
              "if (otherFailure) throw conversionError(EXIT.CONVERT,{code:'STRICT_FAILURE',message:'Strict mode rejected a resource failure'}); if (strictMathFailure) throw conversionError",
            );
            s = patch(
              s,
              "code: 'MATH_STRICT_FAILURE'",
              "code: mathResult.events.some(e=>e.severity==='warning')?'MATH_STRICT_FAILURE':'STRICT_FAILURE'",
            );
          }
          if (path.endsWith("/resources.mjs"))
            s = patch(
              s,
              /const worker = fileURLToPath.*;/,
              "const worker='preview';",
            );
          if (
            path.endsWith("/index.mjs") &&
            path.includes("conversion-contract")
          ) {
            s = patch(
              s,
              /export function runPandocWasm\([\s\S]*?\n\}\n/,
              "export function runPandocWasm({guestArgs}){return runStageGo(guestArgs)}",
            );
            s = patch(
              s,
              /export function wasmtimeVersionLine\([\s\S]*?\n\}/,
              "export function wasmtimeVersionLine(){return 'wazero v1.12.0'}",
            );
            s = s.replaceAll("import.meta.url", "'/'");
          }
          if (path.endsWith("/metafile-core.mjs")) {
            s = patch(
              s,
              /const EMF_SHA[\s\S]*?export async function renderMetafile/,
              "export function renderMetafile",
            );
            s = patch(
              s,
              "const {createWMF}=await import('./vendor/legacy-math/wmf.mjs');",
              "const {createWMF}=hostWMF;",
            );
            s = patch(
              s,
              /    const \{default:createModule\}[\s\S]*?\n  \}/,
              `    svg=emfSVG(bytes).replace(/"(?=xmlns:)/g,'" ');
  }`,
            );
          }
          // Synchronous, bounded in-process adapters replace browser streaming and Blob promises.
          if (path.endsWith("/zip.mjs"))
            s = patch(
              s,
              /  const reader=new Blob[\s\S]*?return out;\n\}/,
              "  return inflate(raw,entry.size);\n}",
            );
          if (/\/(fonts|zip|zip-write|chapter-title)\.mjs$/.test(path))
            s = s.replace(/\b(async|await) /g, "");
          return { contents: s, loader: "js" };
        });
      },
    },
  ],
});
