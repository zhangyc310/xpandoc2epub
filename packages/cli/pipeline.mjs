#!/usr/bin/env node
// pandoc-plus · packages/cli/pipeline.mjs
// Three-stage enhanced conversion (A source JSON, B lua filter, C writer).

import fs from 'node:fs';
import path from 'node:path';
import {
  EXIT,
  EXTENSION_NAME,
  FILTER_ENTRY,
  assertPassthroughSafe,
  buildFilterMetadataArgs,
  composeDocxReaderFormat,
  conversionError,
  extractCssFromPandocJson,
  guestSafeBaseName,
  pandocMetaHasTitle,
  runPandocWasm,
  scanDocxInventoryRisks,
  sha256File,
  sha256Tree,
  stripSourceDebugFromPandocJson,
  missingMediaFiles,
  wasmtimeVersionLine,
} from '../conversion-contract/index.mjs';
import { processLegacyMath, prepareDisplayAssets } from '../legacy-math/resources.mjs';
import { collectMediaManifest, inspectEpubPackage, publishAtomicOutput, writeConversionBundle } from './bundle.mjs';

function parseJsonDiagnostics(stderr) {
  const events = [];
  const text = String(stderr || '');
  for (const line of text.split(/\n/)) {
    const t = line.trim();
    if (!t.startsWith('[') && !t.startsWith('{')) continue;
    try {
      const parsed = JSON.parse(t);
      if (Array.isArray(parsed)) events.push(...parsed);
      else if (parsed && typeof parsed === 'object') events.push(parsed);
    } catch {
      /* not a diagnostic line */
    }
  }
  return events;
}

function classifyFailure(result, stage) {
  const err = `${result.stderr || ''}\n${result.stdout || ''}`;
  if (/Unknown extension|docx_style_data/i.test(err)) {
    return {
      exitCode: EXIT.ENGINE,
      payload: {
        code: 'ENGINE_CAPABILITY_MISSING',
        severity: 'error',
        stage,
        property: EXTENSION_NAME,
        action: 'refused',
        message: `引擎无法处理 ${EXTENSION_NAME}`,
        guestStatus: result.status,
      },
    };
  }
  return {
    exitCode: EXIT.CONVERT,
    payload: {
      code: stage === 'B' ? 'FILTER_FAILED' : 'CONVERT_FAILED',
      severity: 'error',
      stage,
      action: 'refused',
      message: `pandoc.wasm 阶段 ${stage} 退出码 ${result.status}`,
      guestStatus: result.status,
    },
  };
}

function runStage({ wasmPath, wasmtime, guestArgs, workDir, stage }) {
  const result = runPandocWasm({
    wasmPath,
    wasmtime,
    guestArgs,
    workDir,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.stdout) process.stderr.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  const events = parseJsonDiagnostics(result.stderr);
  if (result.error) {
    throw conversionError(EXIT.ENGINE, {
      code: 'ENGINE_SPAWN_FAILED',
      severity: 'error',
      stage,
      action: 'refused',
      message: result.error.message,
    });
  }
  if (result.status !== 0) {
    const fail = classifyFailure(result, stage);
    throw conversionError(fail.exitCode, fail.payload);
  }
  return { result, events };
}

function copyFilters(root, jobDir) {
  const src = path.join(root, 'filters');
  const dest = path.join(jobDir, 'filters');
  if (!fs.existsSync(src)) {
    throw conversionError(EXIT.ENGINE, {
      code: 'FILTER_MISSING',
      message: `缺少 ${FILTER_ENTRY}`,
    });
  }
  fs.cpSync(src, dest, { recursive: true });
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function writeJson(filePath, obj) {
  fs.writeFileSync(filePath, `${JSON.stringify(obj)}\n`);
}

function ensureStylesCss(jobDir, ast) {
  const cssPath = path.join(jobDir, 'styles.css');
  let existing = '';
  if (fs.existsSync(cssPath)) {
    existing = fs.readFileSync(cssPath, 'utf8');
  }
  const extracted = extractCssFromPandocJson(ast);
  if (existing.trim()) {
    return { cssPath, ast: extracted.ast, present: true, from: 'file' };
  }
  if (extracted.css && extracted.css.trim()) {
    const body = extracted.css.endsWith('\n') ? extracted.css : `${extracted.css}\n`;
    fs.writeFileSync(cssPath, body);
    return { cssPath, ast: extracted.ast, present: true, from: 'meta' };
  }
  return {
    cssPath: fs.existsSync(cssPath) ? cssPath : null,
    ast: extracted.ast,
    present: false,
    from: 'none',
  };
}

function htmlSidecars(jobDir, writer, ast) {
  if (writer !== 'html5' && writer !== 'html' && writer !== 'html4') return [];
  const sidecars = [];
  const cssPath = path.join(jobDir, 'styles.css');
  if (fs.existsSync(cssPath) && fs.statSync(cssPath).size > 0) {
    sidecars.push({ src: cssPath, destRel: 'styles.css' });
  }
  const assets = prepareDisplayAssets(ast, jobDir);
  if (assets) {
    sidecars.push({ src: assets, destRel: 'assets' });
  }
  return sidecars;
}

/**
 * Run A/B/C in jobDir. Caller creates/destroys the scratch directory.
 */
export function runEnhancedPipeline({
  options,
  located,
  root,
  wasmSha,
  wasmtime,
  jobDir,
  inputPath,
  outputPath,
  writer,
  profile,
  config,
  inputSha256,
  inventory = null,
  enhanced = true,
}) {
  assertPassthroughSafe(options.passthrough, { enhanced: true });

  const guestIn = guestSafeBaseName(inputPath);
  const ext = path.extname(outputPath) || (writer.startsWith('epub') ? '.epub' : '.html');
  const guestOut = `output${ext}`;
  fs.copyFileSync(inputPath, path.join(jobDir, guestIn));
  if (enhanced) copyFilters(root, jobDir);

  const from = enhanced ? composeDocxReaderFormat(options.from || 'docx') : (options.from || 'docx');
  const stages = [];
  const events = [...scanDocxInventoryRisks(inventory)];

  const stageA = runStage({
    wasmPath: located.wasmPath,
    wasmtime,
    workDir: jobDir,
    stage: 'A',
    guestArgs: [
      guestIn,
      '-f', from,
      '-t', 'json',
      '--extract-media=assets',
      '-o', 'source.json',
    ],
  });
  stages.push({ name: 'A', status: 0, events: stageA.events });
  events.push(...stageA.events);
  const sourceJson = path.join(jobDir, 'source.json');
  if (!fs.existsSync(sourceJson)) {
    throw conversionError(EXIT.OUTPUT, {
      code: 'OUTPUT_MISSING',
      message: '阶段 A 未写出 source.json',
    });
  }

  const normalizedJson = path.join(jobDir, 'normalized.json');
  const epub = writer === 'epub3' || writer === 'epub';
  if (enhanced) {
  const metaArgs = buildFilterMetadataArgs({
    ...config,
    inputFilename: path.basename(inputPath),
  });
  const stageB = runStage({
    wasmPath: located.wasmPath,
    wasmtime,
    workDir: jobDir,
    stage: 'B',
    guestArgs: [
      'source.json',
      '-f', 'json',
      '-t', 'json',
      `--lua-filter=${FILTER_ENTRY}`,
      ...metaArgs,
      ...(epub ? ['-M', 'xp-epub-notes=true'] : []),
      '-o', 'normalized.json',
    ],
  });
  stages.push({ name: 'B', status: 0, events: stageB.events });
  events.push(...stageB.events);
  } else {
    fs.copyFileSync(sourceJson, normalizedJson);
    stages.push({ name: 'B', status: 'skipped', reason: 'style preservation disabled' });
  }
  if (!fs.existsSync(normalizedJson)) {
    throw conversionError(EXIT.OUTPUT, {
      code: 'OUTPUT_MISSING',
      message: '阶段 B 未写出 normalized.json',
    });
  }

  const mathResult = processLegacyMath(readJson(normalizedJson), jobDir);
  let ast = mathResult.ast;
  events.push(...mathResult.events);
  for (const event of mathResult.events) if (event.severity !== 'info') process.stderr.write(`${JSON.stringify(event)}\n`);
  stages.push({ name: 'math-resources', status: 0, events: mathResult.events });
  writeJson(normalizedJson, ast);
  const strictMathFailure = config.strict && mathResult.degraded > 0;
  const cssInfo = ensureStylesCss(jobDir, ast);
  ast = cssInfo.ast;
  if (!config.retainSourceDebugData) {
    ast = stripSourceDebugFromPandocJson(ast);
  }
  if (enhanced && ast.meta?.['xp-east-asian']?.c === true) {
    delete ast.meta['xp-east-asian'];
    // Include layout rules in the same sidecar for EPUB, HTML and reports.
    fs.appendFileSync(path.join(jobDir, 'styles.css'), '\n' + fs.readFileSync(path.join(jobDir, 'filters/east-asian.css'), 'utf8'));
    cssInfo.cssPath = path.join(jobDir, 'styles.css');
    cssInfo.present = true;
  }
  const writerInput = path.join(jobDir, 'writer.json');
  writeJson(writerInput, ast);

  const styleReport = path.join(jobDir, 'style-report.json');
  const cssPresent = cssInfo.present && fs.existsSync(cssInfo.cssPath) && fs.statSync(cssInfo.cssPath).size > 0;

  let produced = writer === 'json' ? normalizedJson : path.join(jobDir, guestOut);
  if (writer !== 'json' && !strictMathFailure) {
    const guestArgs = [
      'writer.json',
      '-f', 'json',
      '-t', writer,
      '--math-method=mathml',
      '--resource-path=.',
      '-o', guestOut,
    ];
    if (writer === 'html5' || writer === 'html' || writer === 'html4') {
      guestArgs.push('-s');
    }
    if (epub) {
      if (enhanced && ast.meta?.['xp-note-count']) {
        guestArgs.push('--css=filters/notes.css');
        if (options.notePreview === true) {
          guestArgs.push('--css=filters/notes-preview.css');
          const script = fs.readFileSync(path.join(jobDir, 'filters/notes.js'), 'utf8');
          guestArgs.push('-V', `xp-note-preview=<script type="text/javascript">//<![CDATA[\n${script}\n//]]></script>`);
        }
      }
      if (cssPresent) {
        const epubBaseCss = [
          'html { line-height: 1.4; }',
          'p { margin: 0.8em 0; }',
          'img { max-width: 100%; }',
          'sup { vertical-align: super; font-size: smaller; }',
          'sub { vertical-align: sub; font-size: smaller; }',
          'span.smallcaps { font-variant: small-caps; }',
          'del { text-decoration: line-through; }',
          'h1, h2, h3, h4, h5, h6 { text-align: left; font-weight: bold; }',
          'table { border-collapse: collapse; }',
          '.docx-para-bdr > p { margin-bottom: 0; }',
          '.docx-p > p { margin: 0; text-indent: inherit; text-align: inherit; line-height: inherit; }',
          '.docx-p-box > p, .docx-p-box > .docx-p > p { margin: 0; }',
          '.docx-distribute-line > p { display: flex; justify-content: space-between; width: 100%; }',
          '.docx-tab-row > p { margin: 0; }',
          '.docx-tab-pos-row > p { position: relative; min-height: 1.4em; }',
          '.docx-tab-dec-row > p { position: relative; min-height: 1.4em; }',
          '.docx-tab-dec-int { position: absolute; left: 0; text-align: right; white-space: nowrap; }',
          '.docx-tab-dec-frac { position: absolute; white-space: nowrap; }',
          '.docx-tab-leader-row > p { display: flex; align-items: baseline; width: 100%; }',
          '.docx-tab-left, .docx-tab-right { flex: 0 0 auto; white-space: nowrap; }',
          '.docx-tab-leader { flex: 1 1 auto; margin: 0 0.25em; overflow: hidden; }',
          '.docx-tab-leader-dot { border-bottom: 1.5pt dotted currentColor; height: 0.7em; }',
          '.docx-tab-leader-glyph { border-bottom: none; height: auto; white-space: nowrap; text-overflow: clip; letter-spacing: 0.05em; }',
          '.docx-tab-leader-hyphen { letter-spacing: 0; }',
          '.docx-tab-leader-underscore { letter-spacing: 0; }',
          '.docx-tab-leader-middledot { letter-spacing: 0.1em; }',
          '.docx-has-dropcap-drop > p { display: flow-root; }',
          '.docx-has-dropcap-margin { padding-left: 4.6em; }',
          '.docx-has-dropcap-margin > p { position: relative; }',
          '.docx-dropcap-drop { float: left; line-height: 0.85; padding-right: 0.15em; padding-top: 0.05em; }',
          '.docx-dropcap-margin { position: absolute; left: -1.05em; top: 0; line-height: 0.85; }',
          '.docx-outline-heading { font-weight: normal; font-size: 1em; margin: 0; }',
          'section.docx-outline-heading { margin-left: 0; margin-right: 0; text-indent: 0; }',
          '.docx-list ol, .docx-list ul { list-style: none; margin: 0; padding: 0; }',
          '.docx-list li { margin: 0; padding: 0; }',
          '.docx-list-item > p { margin: 0; text-indent: inherit; }',
          '.docx-pic-bullet { vertical-align: middle; }',
          '.docx-table { border-collapse: collapse; max-width: 100%; box-sizing: border-box; margin: 4pt 0; }',
          '.docx-table thead { display: table-header-group; }',
          ':where(.docx-table) th, :where(.docx-table) td { text-align: start; vertical-align: top; font-weight: normal; padding: 0; box-sizing: border-box; }',
          ':where(.docx-table) td > p, :where(.docx-table) th > p, :where(.docx-table) td > .docx-p > p, :where(.docx-table) th > .docx-p > p { margin: 0; }',
          '.docx-tc-p > p { margin: 0; text-align: inherit; }',
          '.docx-table-fixed { table-layout: fixed; overflow-wrap: break-word; word-break: break-word; }',
          '.docx-table-float { margin-top: 2pt; margin-bottom: 4pt; }',
          '.docx-tc-spacer { border: none !important; background: transparent !important; padding: 0 !important; }',
          '.docx-tc-vdir { display: inline-block; writing-mode: vertical-rl; text-orientation: sideways; transform: rotate(180deg); }',
          '.docx-para-bdr { clear: both; }',
          'h1, h2, h3, h4, h5, h6 { clear: both; }',
          '.docx-section { box-sizing: border-box; max-width: 100%; }',
          '.docx-cols-equal > p:first-child, .docx-cols-equal > .docx-p:first-child > p { margin-top: 0; }',
          '.docx-cols-grid { width: 100%; align-items: start; }',
          '.docx-col-cell { min-width: 0; }',
          '.docx-col-cell > p:first-child, .docx-col-cell > .docx-p:first-child > p { margin-top: 0; }',
          '.docx-col-cell > p:last-child, .docx-col-cell > .docx-p:last-child > p { margin-bottom: 0; }',
          '.docx-section-watermark { position: relative; isolation: isolate; overflow: hidden; min-height: 24em; margin: 8pt 0; padding: 0.5em 0 1.5em; }',
          '.docx-watermark { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; pointer-events: none; user-select: none; z-index: 0; overflow: hidden; }',
          '.docx-watermark > p { margin: 0; text-align: center; }',
          '.docx-watermark-body { position: relative; z-index: 1; }',
          '.docx-wrap-host > p { display: flow-root; }',
          '.docx-wrap-none-host > p { position: relative; isolation: isolate; }',
          '.docx-wrap-none-text { position: relative; z-index: 1; }',
          // Preserve the paragraph anchor without covering prose in reflowable books.
          '.docx-wrap-none-host > p > img, .docx-wrap-none-host .docx-vml-line { position: static !important; display: block; max-width: 100%; margin: 0.5em auto !important; }',
          '.docx-textbox > .docx-txbx-p { display: block; margin: 0 0 3pt 0; }',
          '.docx-textbox > .docx-txbx-p:last-child { margin-bottom: 0; }',
          '.docx-drawing-svg { max-width: 100%; height: auto; }',
          '.docx-chart-svg { max-width: 100%; height: auto; display: inline-block; }',
          '.docx-drawing-composite { max-width: 100%; }',
          '.docx-txbx-linked { max-width: 100%; box-sizing: border-box; }',
          '.docx-toc-entry > p { margin: 0.15em 0; }',
          'a.docx-toc-leader-link { display: flex; align-items: baseline; width: 100%; text-decoration: none; color: inherit; }',
          'a.docx-toc-leader-link .docx-tab-left { text-decoration: underline; }',
          'a.docx-field-ref, a.docx-field-pageref, a.docx-index-ref { color: #467886; text-decoration: underline; }',
          'a.docx-field-ref span, a.docx-field-pageref span, a.docx-index-ref span { color: inherit; }',
          '.docx-field-mergefield { background-color: #f4f6f8; border: 1px dashed #9aa5b1; border-radius: 3px; padding: 0 3px; }',
          '.docx-field-print-snapshot { border-bottom: 1px dotted #888888; color: #555555; }',
          'figure.docx-fig-center { text-align: center; margin: 6pt auto; }',
          'figure.docx-fig-center > img, figure.docx-fig-center > p > img { display: block; margin: 0 auto; }',
          'figure.docx-fig-right { text-align: right; }',
          'figure.docx-fig-right > img, figure.docx-fig-right > p > img { display: block; margin-left: auto; }',
        ].join('\n') + '\n';
        fs.writeFileSync(path.join(jobDir, 'epub-base.css'), epubBaseCss);
        guestArgs.push('--css=epub-base.css', '--css=styles.css');
      }
      if (!pandocMetaHasTitle(ast)) {
        guestArgs.push('-M', `title=${path.basename(inputPath, path.extname(inputPath))}`);
      }
      const hasLangMeta = ast && ast.meta && ast.meta.lang != null;
      const passthroughHasLang = (options.passthrough || []).some((a) => String(a).startsWith('lang='));
      if (!hasLangMeta && !passthroughHasLang) {
        const textParts = [];
        const walkText = (node) => {
          if (!node || typeof node !== 'object') return;
          if (Array.isArray(node)) { for (const x of node) walkText(x); return; }
          if (node.t === 'Str' && typeof node.c === 'string') { textParts.push(node.c); return; }
          if (node.t === 'Span' && Array.isArray(node.c)) { walkText(node.c[1]); return; }
          if (node.c !== undefined) walkText(node.c);
        };
        walkText(ast && ast.blocks);
        const plain = textParts.join('');
        const cjkCount = (plain.match(/[\u4e00-\u9fff]/g) || []).length;
        const latinCount = (plain.match(/[A-Za-z]/g) || []).length;
        if (cjkCount > 0 && cjkCount * 2 >= latinCount) {
          guestArgs.push('-M', 'lang=zh-CN');
        }
      }
    } else if (cssPresent) {
      guestArgs.push('--css=styles.css');
    }
    guestArgs.push(...(options.passthrough || []));

    const missing = missingMediaFiles(ast, jobDir);
    if (missing.length) {
      throw conversionError(EXIT.CONVERT, {
        code: 'MEDIA_MISSING',
        severity: 'error',
        stage: 'C',
        action: 'refused',
        message: `媒体文件缺失，拒绝写出: ${missing.slice(0, 5).join(', ')}`,
        missing,
      });
    }

    const stageC = runStage({
      wasmPath: located.wasmPath,
      wasmtime,
      workDir: jobDir,
      stage: 'C',
      guestArgs,
    });
    stages.push({ name: 'C', status: 0, events: stageC.events });
    events.push(...stageC.events);

    produced = path.join(jobDir, guestOut);
    if (!fs.existsSync(produced)) {
      throw conversionError(EXIT.OUTPUT, {
        code: 'OUTPUT_MISSING',
        message: '阶段 C 未写出输出文件',
      });
    }
    if (writer === 'epub3' || writer === 'epub') {
      inspectEpubPackage(produced);
    }

  }

  const after = sha256File(inputPath);
  if (after !== inputSha256) {
    throw conversionError(EXIT.OUTPUT, {
      code: 'SOURCE_MUTATED',
      severity: 'error',
      stage: 'output',
      action: 'refused',
      message: '源 DOCX 在转换后 hash 发生变化',
    });
  }

  const mediaDir = path.join(jobDir, 'assets');
  writeConversionBundle({
    jobDir,
    reportDir: options.report,
    engine: {
      kind: 'wasm',
      sha256: wasmSha,
      runtime: wasmtime,
      runtimeVersion: wasmtimeVersionLine(wasmtime),
      filterHash: enhanced ? sha256Tree(path.join(jobDir, 'filters')) : null,
    },
    profile: {
      name: config.profileName,
      hash: profile && profile.hash,
      retainSourceDebugData: config.retainSourceDebugData,
    },
    input: {
      name: path.basename(inputPath),
      sha256: inputSha256,
      path: inputPath,
    },
    files: {
      sourceJson,
      normalizedJson,
      stylesCss: cssPresent ? cssInfo.cssPath : null,
      styleReport: fs.existsSync(styleReport) ? styleReport : null,
      mediaDir: fs.existsSync(mediaDir) ? mediaDir : null,
    },
    media: collectMediaManifest(mediaDir),
    diagnostics: { ok: !strictMathFailure, events },
    stages,
  });
  if (strictMathFailure) throw conversionError(EXIT.CONVERT, { code: 'MATH_STRICT_FAILURE', severity: 'error', stage: 'math-resources', action: 'refused', message: `严格模式拒绝 ${mathResult.degraded} 条公式或图片降级`, events: mathResult.events });
  publishAtomicOutput({ producedPath: produced, outputPath, inputPath, sidecars: writer === 'json' ? [] : htmlSidecars(jobDir, writer, ast) });

}
