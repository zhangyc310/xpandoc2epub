// Assemble a srcdoc preview for pandoc HTML (MathML).
// Conversion output stays MathML; this layer only typesets it for the iframe.

import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

export function inlinePreviewImages(html, outputDir) {
  const dom = new JSDOM(html);
  const types = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
  for (const img of dom.window.document.querySelectorAll('img[src]')) {
    const src = img.getAttribute('src');
    if (!src.startsWith('assets/')) continue;
    const file = path.resolve(outputDir, src), type = types[path.extname(file).toLowerCase()];
    if (!file.startsWith(path.resolve(outputDir,'assets') + path.sep) || !type || !fs.existsSync(file)) continue;
    img.setAttribute('src', `data:${type};base64,${fs.readFileSync(file).toString('base64')}`);
  }
  const result = dom.serialize(); dom.window.close(); return result;
}

export function findKatexDir(root) {
  const candidates = [
    path.join(root, 'web-demo', 'vendor', 'katex'),
    path.join(root, '..', 'vendor', 'markdown', 'katex'),
  ];
  return candidates.find((dir) => fs.existsSync(path.join(dir, 'katex.min.js'))) || null;
}

function inner(html, tag) {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i');
  const m = String(html || '').match(re);
  return m ? m[1] : null;
}

export function buildPreviewHtml({ html, css = '', katex = false }) {
  const raw = String(html || '');
  const head = inner(raw, 'head') || '';
  const body = inner(raw, 'body') || raw;
  const mathCss = `
annotation, annotation-xml { display: none !important; }
math[display="block"] { margin: 1em 0; }
.katex-display-host { margin: 1em 0; overflow-x: auto; text-align: center; }
`.trim();
  const extra = css ? `<style>\n${css}\n</style>` : '';
  const katexHead = katex
    ? '<link rel="stylesheet" href="/vendor/katex/katex.min.css">'
    : '';
  const katexScripts = katex
    ? '<script src="/vendor/katex/katex.min.js"></script>\n<script src="/math-preview.js"></script>'
    : '';
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${katexHead}
<style>${mathCss}</style>
${head}
${extra}
</head>
<body>
${body}
${katexScripts}
</body>
</html>
`;
}
