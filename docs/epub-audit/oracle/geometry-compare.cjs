// Assemble the archived screenshots without resampling the underlying PNG files.
const fs = require("node:fs"),
  path = require("node:path");
const { chromium } = require("playwright");
const root = path.join(__dirname, "../geometry"),
  word = path.join(root, "word");
const current = path.resolve(process.argv[2]);
const image = (file) =>
  "data:image/png;base64," + fs.readFileSync(file).toString("base64");
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({
      viewport: { width: 1260, height: 900 },
    });
    let html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Word 与双引擎 EPUB 图形对照</title>
    <style>
    *{box-sizing:border-box}body{margin:auto;max-width:1260px;font:16px system-ui;color:#1a3147;background:#edf2f6}
    header{padding:24px}h1,h2{margin:0}h2{font-size:21px;margin-bottom:15px}section{padding:20px;min-width:920px}
    main{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}article{background:white;overflow:hidden;border:1px solid #d5dfe6}
    h3{background:#314960;color:white;margin:0;text-align:center;font-size:16px;padding:10px}
    article:last-child h3{background:#11665c}img{display:block;width:100%;height:auto;cursor:zoom-in}img.zoom{width:auto;max-width:none;cursor:zoom-out}article:has(.zoom){overflow:auto}
    </style><header><h1>第 10 阶段 · Word 与 EPUB</h1><p>左列为 Word 16.118.1 导出的纸页。中、右两列为同设置 Chrome 阅读截图。点击图片切换原始尺寸。窄屏可左右滚动。</p></header>`;
    for (const width of [390, 320])
      for (const sample of ["ports", "tiles"])
        for (const engine of ["js", "go"]) {
          const file = [sample, engine, width].join("-") + ".png";
          const title =
            (sample === "ports" ? "组织结构与流程连接" : "图片变换与行内文字") +
            "　·　" +
            (engine === "js" ? "docx-js" : "Go + wazero") +
            "　·　" +
            width +
            " px / " +
            (width === 390 ? 100 : 200) +
            "%";
          html +=
            '<section id="' +
            file.slice(0, -4) +
            '"><h2>' +
            title +
            "</h2><main>";
          for (const [label, src] of [
            ["Word 原稿", path.join(word, sample + "-1.png")],
            ["本轮修复前", path.join(root, "after", file)],
            ["本轮修复后", path.join(current, file)],
          ])
            html +=
              "<article><h3>" +
              label +
              '</h3><img alt="' +
              label +
              '" onclick="this.classList.toggle(\'zoom\')" src="' +
              image(src) +
              '"></article>';
          html += "</main></section>";
        }
    html += "</html>";
    fs.writeFileSync(path.join(current, "compare.html"), html);
    await page.setContent(html);
    await page.evaluate(async () => {
      if (document.images.length !== 24) throw Error("count");
      await Promise.all([...document.images].map((i) => i.decode()));
    });
    for (const section of await page.locator("section").all()) {
      const id = await section.getAttribute("id");
      // Omit only the empty tail of the 1200px browser viewport in compact previews.
      if (id.endsWith("390"))
        await section.evaluate(
          (e) =>
            (e.querySelector("main").style.height =
              (e.id.startsWith("ports") ? 650 : 900) + "px"),
        );
      await section.screenshot({
        path: path.join(current, "compare-" + id + ".png"),
      });
    }
  } finally {
    await browser.close();
  }
})();
