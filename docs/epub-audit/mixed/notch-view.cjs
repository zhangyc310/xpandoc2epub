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
    const { pages, items } = JSON.parse(
      fs.readFileSync(path.join(root, "source.json")),
    );
    for (const [engine, name] of Object.entries(pages)) {
      await page.goto(pathToFileURL(path.join(root, name)).href);
      for (const width of [320, 390, 768])
        for (const zoom of [100, 125, 150, 200]) {
          await page.setViewportSize({ width, height: 1000 });
          const data = await page.evaluate(
            async ({ items, zoom }) => {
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
              return Array.from(document.images).map((img, i) => {
                const source = items[i],
                  css = getComputedStyle(img),
                  shape = css.shapeOutside,
                  b = img.getBoundingClientRect();
                const poly = (shape.match(/[\d.]+(?=%)/g) || []).map(Number);
                const errors = [];
                if (
                  css.float !== source.side ||
                  poly.length !== source.polygon.length * 2 ||
                  source.polygon
                    .flat()
                    .some((v, j) => Math.abs(v - poly[j]) > 0.01)
                )
                  errors.push("polygon");
                const walker = document.createTreeWalker(
                    img.closest("p"),
                    NodeFilter.SHOW_TEXT,
                  ),
                  ranges = [];
                while (walker.nextNode()) {
                  const node = walker.currentNode;
                  if (!node.textContent.trim()) continue;
                  const range = document.createRange();
                  range.selectNodeContents(node);
                  ranges.push(range);
                }
                function measure() {
                  const box = img.getBoundingClientRect();
                  const lines = ranges
                    .flatMap((range) => [...range.getClientRects()])
                    .map((r) => [
                      r.left - box.left,
                      r.right - box.left,
                      r.top - box.top,
                      r.bottom - box.top,
                    ]);
                  const intersects = ([l, r, t, b], [x0, x1, y0, y1]) =>
                    Math.min(r, x1 * box.width) - Math.max(l, x0 * box.width) >
                      1 &&
                    Math.min(b, y1 * box.height) -
                      Math.max(t, y0 * box.height) >
                      1;
                  const entered = lines.filter((line) =>
                    intersects(line, [0, 1, 0, 1]),
                  );
                  const opaque = entered.filter((line) =>
                    source.bands.some((band) => intersects(line, band)),
                  );
                  return { entered, opaque };
                }
                const original = measure(),
                  old = img.getAttribute("style");
                img.style.setProperty(
                  "shape-outside",
                  "polygon(0% 0%,0% 100%,100% 100%,100% 0%,0% 0%)",
                  "important",
                );
                const control = measure();
                if (old === null) img.removeAttribute("style");
                else img.setAttribute("style", old);
                if (!original.entered.length || control.entered.length)
                  errors.push("notch");
                if (original.opaque.length) errors.push("overlap");
                if (
                  !img.naturalWidth ||
                  b.left < -1 ||
                  b.right > innerWidth + 1
                )
                  errors.push("bounds");
                return { side: source.side, original, control, errors };
              });
            },
            { items, zoom },
          );
          if (data.length !== 2) throw Error("sample count");
          rows.push(...data.map((r) => ({ engine, width, zoom, ...r })));
          if (
            (width === 390 && zoom === 100) ||
            (width === 320 && zoom === 200)
          )
            await page.screenshot({
              path: path.join(root, engine + "-" + width + ".png"),
              fullPage: true,
            });
        }
    }
    fs.writeFileSync(
      path.join(root, "views.json"),
      JSON.stringify(rows, null, 1),
    );
    const bad = rows.filter((r) => r.errors.length);
    console.log(rows.length, bad.length, [
      ...new Set(bad.map((r) => r.errors.join(","))),
    ]);
    if (bad.length || rows.length !== 48) process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
