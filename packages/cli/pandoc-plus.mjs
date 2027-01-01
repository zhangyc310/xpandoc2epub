#!/usr/bin/env node
// pandoc-plus · packages/cli/pandoc-plus.mjs
// Wrapper: shared math resource pipeline; optional style preservation after handshake.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  EXIT,
  EXTENSION_NAME,
  DEFAULT_PROFILE_NAME,
  findWasmtime,
  handshakeDocxStyleData,
  loadProfile,
  locateWasmEngine,
  mergeCliAndProfile,
  parseWrapperArgs,
  readDistManifest,
  repoRoot,
  runPandocWasm,
  sha256File,
  writeStderrJson,
} from '../conversion-contract/index.mjs';
import { preflightDocx } from './preflight.mjs';
import { runEnhancedPipeline } from './pipeline.mjs';

const HELP = `\
pandoc-plus — DOCX 源样式与旧二进制公式转换

用法:
  pandoc-plus [选项] <输入.docx> -o <输出.html|输出.epub>
  pandoc-plus --help

选项:
  --engine=wasm|native       转换引擎。默认 wasm。
                             native 仅供调试，不能冒充 WASM 验收。
  --preserve-font            保留字体（默认开启；可用 =false 关闭，内部字段 preserveFont）
  --preserve-color           保留颜色（默认开启；可用 =false 关闭，内部字段 preserveColor）
  --preserve-font-size       保留字号（默认开启；可用 =false 关闭，内部字段 preserveFontSize）
  --preserve-highlight       保留高亮（默认开启；可用 =false 关闭，内部字段 preserveHighlight）
  --note-preview             启用悬浮与点按预览脚本，默认使用阅读器原生注释
  --no-note-preview          EPUB 保留节末注释和双向链接，关闭悬浮与点按预览脚本
  --no-preserve              关闭全部样式保留，仅运行未增强基础转换
  --docx-font                --preserve-font 的别名，写入同一字段
  --docx-color               --preserve-color 的别名，写入同一字段
  --docx-size                --preserve-font-size 的别名，写入同一字段
  --docx-size-mode=MODE      relative | absolute | off（传给 Filter 的 -M）
  --docx-scale-profile=NAME  root-rem | container-em（传给 Filter 的 -M）
  --docx-base-size=SIZE      例如 12pt 或 auto（传给 Filter 的 -M）
  --field-page-mode=MODE     域与引用页码展示：reflow（默认，流式去页码+索引序号跳转）
                             或 preserve（保留 TOC/INDEX 原稿页码与点状前导符）
  --profile=NAME             academic | web | epub；也可给 YAML 路径。
                             省略时 EPUB 默认 epub，其他目标默认 ${DEFAULT_PROFILE_NAME}
  --report=PATH              诊断/bundle 目录（source.json、normalized.json、
                             styles.css、diagnostics.json、manifest）
  --wasm=PATH                显式 pandoc.wasm；否则用 dist/manifest.json
  --strict                   样式处理失败或公式/图片发生降级时失败
  -o, --output PATH          输出路径
  -f, --from FORMAT          输入格式，默认 docx
  -t, --to FORMAT            输出格式；缺省时由 -o 后缀推断
  --                         其后参数原样作为 pandoc 程序参数
  -h, --help                 显示本帮助
  -V, --version              显示包装器版本

退出码:
  0  成功、帮助或版本
  2  未知参数或配置错误
  3  引擎/协议/hash 不兼容；preserve* 无法握手 ${EXTENSION_NAME}
  4  输入不可读、非 ZIP、加密/OLE、路径穿越等安全预检失败
  5  转换失败
  6  输出写入失败
  7  输入体积/解压预算超限

说明:
  二进制公式导入默认开启，普通和样式保留模式共用公式及图片处理。
  增强全部关闭时跳过样式插件；始终使用 dist/ 中锁定的 WASM。
  任一 preserve* 为真且引擎不能握手 ${EXTENSION_NAME} 时退出 3，
  以免生成丢失样式却看起来成功的 HTML/EPUB。
  握手成功后按三阶段执行：DOCX→source.json → Lua 规范化 → HTML/EPUB，
  并写出 Source/Normalized bundle（见 docs/pipeline.md）。
`;

function fail(code, payload) {
  if (typeof payload === 'string') {
    process.stderr.write(`${payload}\n`);
  } else {
    if (payload.message) {
      process.stderr.write(`${payload.message}\n`);
    }
    writeStderrJson(payload);
  }
  process.exit(code);
}

function writerFromOutput(output, explicitTo) {
  if (explicitTo) return explicitTo;
  const ext = path.extname(output).toLowerCase();
  if (ext === '.html' || ext === '.htm' || ext === '.xhtml') return 'html5';
  if (ext === '.epub') return 'epub3';
  if (ext === '.json') return 'json';
  const err = new Error(`无法从输出后缀推断格式: ${output}（请使用 -t）`);
  err.exitCode = EXIT.USAGE;
  throw err;
}

function assertLockedEngine(located, manifest) {
  if (!located.wasmPath || !fs.existsSync(located.wasmPath)) {
    fail(EXIT.ENGINE, {
      code: 'ENGINE_WASM_MISSING',
      severity: 'error',
      stage: 'wrapper',
      action: 'refused',
      message: 'dist/pandoc.wasm 不存在。不会在 PATH 上寻找 pandoc。',
      wasmPath: located.wasmPath,
    });
  }
  if (!manifest || !manifest.sha256) {
    fail(EXIT.ENGINE, {
      code: 'ENGINE_MANIFEST_INCOMPLETE',
      severity: 'error',
      stage: 'wrapper',
      action: 'refused',
      message: 'dist/manifest.json 没有 SHA-256；拒绝运行未锁定引擎。',
    });
  }
  const actual = sha256File(located.wasmPath);
  if (actual !== manifest.sha256) {
    fail(EXIT.ENGINE, {
      code: 'ENGINE_HASH_MISMATCH',
      severity: 'error',
      stage: 'wrapper',
      action: 'refused',
      message: `WASM SHA-256 ${actual} 与 manifest ${manifest.sha256} 不一致`,
    });
  }
  return actual;
}

function requireIo(options) {
  if (!options.input) {
    fail(EXIT.USAGE, {
      code: 'USAGE',
      severity: 'error',
      stage: 'wrapper',
      action: 'refused',
      message: '缺少输入文件',
    });
  }
  if (!options.output) {
    fail(EXIT.USAGE, {
      code: 'USAGE',
      severity: 'error',
      stage: 'wrapper',
      action: 'refused',
      message: '缺少 -o 输出路径',
    });
  }
}

function resolveIo(options) {
  const inputPath = path.resolve(options.input);
  const outputPath = path.resolve(options.output);
  if (!fs.existsSync(inputPath) || !fs.statSync(inputPath).isFile()) {
    fail(EXIT.INPUT, {
      code: 'INPUT_MISSING',
      severity: 'error',
      stage: 'wrapper',
      action: 'refused',
      message: `输入不可读: ${options.input}`,
    });
  }
  if (inputPath === outputPath) {
    fail(EXIT.USAGE, {
      code: 'USAGE',
      severity: 'error',
      stage: 'wrapper',
      action: 'refused',
      message: '拒绝覆盖输入文件',
    });
  }
  return { inputPath, outputPath };
}

function runPreflight(inputPath, options) {
  const pre = preflightDocx(inputPath, { from: options.from || 'docx' });
  if (!pre.ok) {
    fail(pre.exitCode || EXIT.INPUT, pre.payload);
  }
  return pre;
}

function convertUnenhanced(options, located, manifest) {
  requireIo(options);
  if (options.engine !== 'wasm') {
    fail(EXIT.ENGINE, {
      code: 'ENGINE_NATIVE_NOT_ACCEPTANCE',
      severity: 'error',
      stage: 'wrapper',
      action: 'refused',
      message: '未增强转换同样只走锁定 WASM；native 不能冒充验收。',
    });
  }

  const wasmSha = assertLockedEngine(located, manifest);
  const wasmtime = findWasmtime();
  if (!wasmtime) {
    fail(EXIT.ENGINE, {
      code: 'ENGINE_RUNTIME_INCOMPATIBLE',
      severity: 'error',
      stage: 'wrapper',
      action: 'refused',
      message: '未找到锁定的 Wasmtime 48.0.1（可用 PANDOC_PLUS_WASMTIME 指定路径）',
    });
  }

  return convertEnhanced(options, located, manifest, { root: repoRoot(), wasmSha, enhanced: false });
}

function convertEnhanced(options, located, manifest, { root, wasmSha, enhanced = true }) {
  requireIo(options);
  if (options.engine !== 'wasm') {
    fail(EXIT.ENGINE, {
      code: 'ENGINE_NATIVE_NOT_HANDSHAKED',
      severity: 'error',
      stage: 'handshake',
      action: 'refused',
      message: 'native pandoc 在 M0 仅供调试，且无法握手 docx_style_data；拒绝静默转换以免丢失样式',
    });
  }
  const wasmtime = findWasmtime();
  if (!wasmtime) {
    fail(EXIT.ENGINE, {
      code: 'ENGINE_RUNTIME_INCOMPATIBLE',
      severity: 'error',
      stage: 'wrapper',
      action: 'refused',
      message: '未找到锁定的 Wasmtime 48.0.1（可用 PANDOC_PLUS_WASMTIME 指定路径）',
    });
  }

  const { inputPath, outputPath } = resolveIo(options);
  const pre = runPreflight(inputPath, options);
  const inputSha256 = pre.inputSha256 || sha256File(inputPath);

  let writer;
  try {
    writer = writerFromOutput(outputPath, options.to);
  } catch (err) {
    fail(err.exitCode || EXIT.USAGE, { code: 'USAGE', message: err.message });
  }

  let profile;
  try {
    const defaultProfile = (writer === 'epub' || writer === 'epub3') ? 'epub' : DEFAULT_PROFILE_NAME;
    profile = loadProfile(root, options.profile || defaultProfile);
  } catch (err) {
    fail(err.exitCode || EXIT.USAGE, err.payload || { code: 'USAGE', message: err.message });
  }
  const config = enhanced ? mergeCliAndProfile(options, profile.data) : { ...mergeCliAndProfile(options, {}), strict: Boolean(options.strict), retainSourceDebugData: true, profileName: 'none' };

  const jobDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pandoc-plus-job-'));
  try {
    runEnhancedPipeline({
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
      inventory: pre.inventory || null,
      enhanced,
    });
  } catch (err) {
    fs.rmSync(jobDir, { recursive: true, force: true });
    fail(err.exitCode || EXIT.CONVERT, err.payload || { code: 'CONVERT_FAILED', message: err.message });
  }
  fs.rmSync(jobDir, { recursive: true, force: true });
}

function main(argv) {
  let options;
  try {
    options = parseWrapperArgs(argv);
  } catch (err) {
    const code = err.exitCode || EXIT.USAGE;
    fail(code, {
      code: 'USAGE',
      severity: 'error',
      stage: 'wrapper',
      action: 'refused',
      message: err.message,
    });
  }

  if (options.help) {
    process.stdout.write(`${HELP}\n`);
    process.exit(EXIT.OK);
  }
  if (options.version) {
    process.stdout.write('pandoc-plus 0.0.0-m0 (unenhanced wasm baseline; enhanced pipeline requires docx_style_data)\n');
    process.exit(EXIT.OK);
  }

  const root = repoRoot();
  const located = locateWasmEngine({ wasm: options.wasm, root });
  const manifest = located.manifest || readDistManifest(root);

  if (options.anyPreserve) {
    const hs = handshakeDocxStyleData({
      engine: options.engine,
      wasmPath: located.wasmPath,
      manifest,
    });
    if (!hs.ok) {
      fail(hs.code, {
        code: hs.reasonCode,
        severity: 'error',
        stage: 'handshake',
        property: EXTENSION_NAME,
        action: 'refused',
        message: hs.message,
        engine: options.engine,
        preserve: {
          preserveFont: options.preserveFont,
          preserveColor: options.preserveColor,
          preserveFontSize: options.preserveFontSize,
          preserveHighlight: options.preserveHighlight,
        },
        aliasesNote:
          '--docx-font / --docx-color / --docx-size 与对应 preserve* 写入同一内部字段',
      });
    }
    convertEnhanced(options, located, manifest, { root, wasmSha: hs.sha256 });
    return;
  }

  convertUnenhanced(options, located, manifest);
}

main(process.argv.slice(2));
