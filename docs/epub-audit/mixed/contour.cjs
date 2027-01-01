// Compare line positions with an otherwise identical rectangle, in memory only.
const { chromium } = require("playwright"),
  fs = require("fs"),
  path = require("path"),
  { pathToFileURL } = require("url");
const root = path.resolve(process.argv[2]),
  rows = [];
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ javaScriptEnabled: false });
    await page.route(/^https?:/, (r) => r.abort());
    const input = JSON.parse(fs.readFileSync(path.join(root, "contour.json")));
    for (const [engine, name] of Object.entries(input.pages)) {
      await page.goto(pathToFileURL(path.join(root, name)).href);
      for (const width of [320, 390, 768])
        for (const zoom of [100, 125, 150, 200]) {
          await page.setViewportSize({ width, height: 1100 });
          const data = await page.evaluate(async (zoom) => {
            const style = document.createElementNS(
              "http://www.w3.org/1999/xhtml",
              "style",
            );
            style.textContent =
              "html,body,p,span,a{font-size:" +
              (16 * zoom) / 100 +
              "px!important}";
            document.head.appendChild(style);
            await document.fonts.ready;
            const hosts = [
              ...document.querySelectorAll(".docx-wrap-left,.docx-wrap-right"),
            ];
            const p = hosts[0].closest("p");
            const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT),
              ranges = [];
            while (walker.nextNode()) {
              const node = walker.currentNode;
              if (!node.textContent.trim()) continue;
              const range = document.createRange();
              range.selectNodeContents(node);
              ranges.push(range);
            }
            const measure = () =>
              ranges.flatMap((r) =>
                [...r.getClientRects()].map((b) => [
                  b.left,
                  b.top,
                  b.right,
                  b.bottom,
                ]),
              );
            const original = measure();
            const controls = hosts.map((h, i) => {
              const old = h.getAttribute("style");
              h.style.setProperty(
                "shape-outside",
                "polygon(0% 0%,0% 100%,100% 100%,100% 0%,0% 0%)",
                "important",
              );
              const rect = measure();
              if (old === null) h.removeAttribute("style");
              else h.setAttribute("style", old);
              const lines = original.filter(
                (line, j) =>
                  !rect[j] ||
                  line.some((v, k) => Math.abs(v - rect[j][k]) > 0.5),
              ).length;
              return {
                side: getComputedStyle(h).float,
                changedLines: lines,
                rect,
              };
            });
            if (JSON.stringify(measure()) !== JSON.stringify(original))
              throw Error("layout did not reset");
            return { original, controls };
          }, zoom);
          if (!data.original.length || data.controls.length !== 2)
            throw Error("incomplete paragraph");
          rows.push({ engine, width, zoom, ...data });
        }
    }
    fs.writeFileSync(
      path.join(root, "contours.json"),
      JSON.stringify(rows, null, 1),
    );
    console.log(
      rows.length,
      rows.flatMap((r) => r.controls).filter((c) => c.changedLines).length,
    );
  } finally {
    await browser.close();
  }
})();
