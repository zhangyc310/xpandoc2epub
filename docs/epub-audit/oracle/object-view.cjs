const { chromium } = require("playwright"),
  fs = require("fs"),
  path = require("path");
const { pathToFileURL } = require("url");
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ javaScriptEnabled: false });
    await page.route(/^https?:/, (r) => r.abort());
    for (const dir of process.argv.slice(2)) {
      const results = [];
      fs.mkdirSync(dir + "/views", { recursive: true });
      for (const e of ["js", "go"])
        for (const width of [320, 390, 768])
          for (const scale of [100, 125, 150, 200]) {
            await page.setViewportSize({ width, height: 720 });
            await page.goto(
              pathToFileURL(
                path.resolve(
                  dir,
                  e,
                  "EPUB",
                  e === "js" ? "Text" : "text",
                  "ch001.xhtml",
                ),
              ).href,
            );
            const info = await page.evaluate(async (scale) => {
              const items = [...document.querySelectorAll("p,p span")];
              const sizes = items.map((p) =>
                parseFloat(getComputedStyle(p).fontSize),
              );
              items.forEach((p, i) =>
                p.style.setProperty(
                  "font-size",
                  (sizes[i] * scale) / 100 + "px",
                  "important",
                ),
              );
              await document.fonts.ready;
              const boxes = [],
                errors = [];
              for (const p of document.querySelectorAll("p")) {
                const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
                while (walk.nextNode()) {
                  if (walk.currentNode.parentElement.closest("svg")) continue;
                  const r = document.createRange();
                  r.selectNodeContents(walk.currentNode);
                  for (const b of r.getClientRects())
                    if (b.width)
                      boxes.push({
                        text: walk.currentNode.textContent,
                        x: b.left,
                        y: b.top,
                        r: b.right,
                        b: b.bottom,
                      });
                }
                for (const im of p.querySelectorAll("img,svg")) {
                  const b = im.getBoundingClientRect();
                  const svg = im.localName === "svg";
                  const ratio = svg
                    ? im.viewBox.baseVal.width / im.viewBox.baseVal.height
                    : im.naturalWidth / im.naturalHeight;
                  if (
                    !ratio ||
                    b.width < 40 ||
                    b.height < 40 ||
                    Math.abs(b.width / b.height - ratio) > 0.03
                  )
                    errors.push("ratio/size");
                  boxes.push({
                    image: svg ? "svg" : im.src.split("/").pop(),
                    x: b.left,
                    y: b.top,
                    r: b.right,
                    b: b.bottom,
                  });
                }
              }
              for (const a of boxes) {
                if (a.x < -0.5 || a.r > innerWidth + 0.5) errors.push("clip");
                if (
                  a.image &&
                  boxes.some(
                    (b) =>
                      b !== a &&
                      Math.min(a.r, b.r) - Math.max(a.x, b.x) > 1 &&
                      Math.min(a.b, b.b) - Math.max(a.y, b.y) > 1,
                  )
                )
                  errors.push("overlap");
              }
              return { boxes, errors };
            }, scale);
            results.push({ e, width, scale, ...info });
            await page.screenshot({
              fullPage: true,
              path: dir + "/views/" + [e, width, scale].join("-") + ".png",
            });
          }
      console.log(
        dir,
        results
          .filter((x) => x.errors.length)
          .map((x) => [x.e, x.width, x.scale, x.errors]),
      );
      fs.writeFileSync(
        dir + "/views/layout.json",
        JSON.stringify({ chrome: browser.version(), results }, null, 2),
      );
    }
  } finally {
    await browser.close();
  }
})();
