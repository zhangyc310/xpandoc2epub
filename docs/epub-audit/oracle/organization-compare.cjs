const fs = require("node:fs"),
  path = require("node:path");
const { chromium } = require("playwright");
const out = path.resolve(process.argv[2]);
const png = (file) =>
  "data:image/png;base64," + fs.readFileSync(file).toString("base64");
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({
      viewport: { width: 1680, height: 1080 },
    });
    let html = `<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>组织结构图 · 四栏对照</title><style>
 body{font:16px system-ui;background:#edf2f7;color:#1f3851;margin:0}
 section{padding:24px;min-width:1150px}h2{margin:0 0 18px;font-size:23px}main{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}article{background:white;overflow:hidden;border:1px solid #d2dce5}h3{margin:0;padding:12px;color:white;background:#27465f;text-align:center}article:nth-child(2) h3{background:#006e67}
 img{display:block;width:100%;cursor:zoom-in}article:has(.zoom){overflow:auto}img.zoom{width:auto;cursor:zoom-out}p{margin:14px 0 0;color:#415971}
 </style>`;
    for (const [w, z] of [
      [390, 100],
      [320, 200],
    ]) {
      html +=
        '<section id="w' +
        w +
        '"><h2>组织结构图与流程图　·　EPUB ' +
        w +
        " px / " +
        z +
        "%</h2><main>";
      for (const [k, label] of [
        ["word", "Microsoft Word 16.118.1"],
        ["site", "sites-docx 网站"],
        ["js", "docx-js"],
        ["go", "Go + wazero"],
      ]) {
        const file =
          k === "word"
            ? path.join(__dirname, "../geometry/word/ports-1.png")
            : path.join(out, "ports-" + k + "-" + w + ".png");
        html +=
          "<article><h3>" +
          label +
          '</h3><img alt="' +
          label +
          '" onclick="this.classList.toggle(\'zoom\')" src="' +
          png(file) +
          '"></article>';
      }
      html +=
        "</main><p>同一份 ports.docx　｜　左侧为 Word 整页，右侧三栏为 Chrome 阅读实际 EPUB，保留各自的标题、字号和页面留白。</p></section>";
    }
    fs.writeFileSync(path.join(out, "compare.html"), html + "</html>");
    await page.setContent(html);
    await page.evaluate(async () => {
      await Promise.all([...document.images].map((i) => i.decode()));
    });
    for (const width of [390, 320]) {
      const section = page.locator("#w" + width);
      await section
        .locator("main")
        .evaluate(
          (m, h) => (m.style.height = h + "px"),
          width === 390 ? 660 : 820,
        );
      await section.screenshot({
        path: path.join(out, "compare-" + width + ".png"),
      });
    }
  } finally {
    await browser.close();
  }
})();
