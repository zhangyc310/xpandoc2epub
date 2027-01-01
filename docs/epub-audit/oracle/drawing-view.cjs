const { chromium } = require("playwright"),
  fs = require("node:fs"),
  path = require("node:path"),
  { pathToFileURL } = require("node:url");
const [root, out, mode] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ javaScriptEnabled: false });
    await page.route(/^https?:/, (r) => r.abort());
    const data = [];
    for (const engine of ["js", "go"]) {
      for (const zoom of mode ? [100, 125, 150, 200] : [100]) {
        await page.goto(
          pathToFileURL(
            path.resolve(
              root,
              engine,
              "EPUB",
              engine === "js" ? "Text" : "text",
              "ch001.xhtml",
            ),
          ).href,
        );
        await page.reload();
        await page.evaluate((scale) => {
          // Snapshot computed sizes before mutating ancestors. SVG uses fixed diagram coordinates.
          const targets = [...document.querySelectorAll("body,body *")].filter(
            (e) =>
              !e.closest("svg") &&
              [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()),
          );
          const sizes = targets.map((e) =>
            parseFloat(getComputedStyle(e).fontSize),
          );
          if (scale !== 100)
            targets.forEach((e, i) =>
              e.style.setProperty(
                "font-size",
                (sizes[i] * scale) / 100 + "px",
                "important",
              ),
            );
          if (
            targets.some(
              (e, i) =>
                Math.abs(
                  parseFloat(getComputedStyle(e).fontSize) -
                    (sizes[i] * scale) / 100,
                ) > 0.05,
            )
          )
            throw Error("text size");
        }, zoom);
        for (const width of [320, 390, 768]) {
          await page.setViewportSize({ width, height: 650 });
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.evaluate(() => document.fonts.ready);
          const sel = "svg,img,.docx-textbox";
          const nodes = page.locator(sel);
          const b = await nodes.evaluateAll((list) =>
            list.map((e) => {
              const rect = (n) => {
                const b = n.getBoundingClientRect();
                return [b.left, b.top, b.width, b.height];
              };
              const s = getComputedStyle(e),
                p = e.parentElement;
              const bounds = (
                e.closest(".docx-img-crop") || e
              ).getBoundingClientRect();
              const range = document.createRange();
              const prose = [];
              const walker = document.createTreeWalker(
                document.body,
                NodeFilter.SHOW_TEXT,
              );
              while (walker.nextNode()) {
                const node = walker.currentNode;
                if (
                  !node.data.trim() ||
                  node.parentElement.closest("svg,.docx-textbox,script,style")
                )
                  continue;
                range.selectNodeContents(node);
                for (const t of range.getClientRects())
                  if (t.bottom >= bounds.top && t.top <= bounds.bottom)
                    prose.push([t.left, t.top, t.width, t.height]);
              }
              const box = e.closest(".docx-img-crop") || e;
              const cell = e.closest("td");
              const actual = rect(box);
              return {
                textLines: e.matches(".docx-textbox")
                  ? (() => {
                      const lines = [],
                        texts = document.createTreeWalker(
                          e,
                          NodeFilter.SHOW_TEXT,
                        );
                      while (texts.nextNode()) {
                        if (!texts.currentNode.data.trim()) continue;
                        range.selectNodeContents(texts.currentNode);
                        for (const r of range.getClientRects())
                          lines.push([r.left, r.top, r.width, r.height]);
                      }
                      return lines;
                    })()
                  : [],
                prose,
                cell: cell && rect(cell),
                actual,
                inner: [e.offsetWidth, e.offsetHeight],
                overflow: e.scrollWidth - e.clientWidth,
                kind: e.localName,
                box: rect(e),
                parent: rect(p),
                style: s.transform,
                alt: e.getAttribute("alt"),
                natural: e.naturalWidth,
                text: [...e.querySelectorAll("text")].map((t) => [
                  t.textContent,
                  ...rect(t),
                ]),
                labels: [...e.querySelectorAll("g > text")].flatMap((t) => {
                  const frame = t.parentElement.querySelector(":scope > rect");
                  return frame ? [[t.textContent, rect(t), rect(frame)]] : [];
                }),
                clip: getComputedStyle(p).overflowX,
              };
            }),
          );
          console.log(
            engine,
            width,
            b.length,
            b
              .map(({ box: [x, y, w, h] }, i) =>
                x < -1 || x + w > width + 1 || !h ? i : null,
              )
              .filter((n) => n !== null),
          );
          data.push({ engine, width, zoom, b });
          if (mode) {
            if (width === 320 && (zoom === 100 || zoom === 200)) {
              if (mode === "loop") {
                for (let i = 0; i < b.length; i++) {
                  await nodes
                    .nth(i)
                    .screenshot({
                      path: path.join(out, engine + zoom + "-" + i + ".png"),
                    });
                }
              } else if (mode !== "C08")
                await page.screenshot({
                  clip: {
                    x: 0,
                    y: 0,
                    width: 320,
                    height:
                      Math.ceil(
                        Math.max(...b.map((v) => v.actual[1] + v.actual[3])),
                      ) + 8,
                  },
                  path: path.join(out, engine + zoom + ".png"),
                });
              else {
                await nodes
                  .nth(40)
                  .evaluate((e) =>
                    window.scrollTo(
                      0,
                      e.getBoundingClientRect().top + scrollY - 35,
                    ),
                  );
                await page.screenshot({
                  path: path.join(out, engine + zoom + ".png"),
                });
              }
            }
            continue;
          }
          if (width === 390) {
            await nodes
              .nth(9)
              .evaluate((e) =>
                window.scrollTo(
                  0,
                  e.getBoundingClientRect().top + scrollY - 155,
                ),
              );
            await page.screenshot({ path: path.join(out, engine + "9.png") });
          }
          if (width === 320)
            for (const i of [8, 15, 30, 35, 40, 43, 47, 53]) {
              await nodes
                .nth(i)
                .evaluate((e) =>
                  window.scrollTo(
                    0,
                    e.getBoundingClientRect().top + scrollY - 55,
                  ),
                );
              await page.screenshot({
                path: path.join(out, engine + i + ".png"),
              });
            }
        }
      }
    }
    fs.writeFileSync(path.join(out, "boxes.json"), JSON.stringify(data) + "\n");
  } finally {
    await browser.close();
  }
})();
