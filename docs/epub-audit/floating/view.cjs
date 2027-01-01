const fs = require("fs"),
  path = require("path"),
  { pathToFileURL } = require("url"),
  { chromium } = require("playwright");
const folder = path.resolve(process.argv[2]),
  { pictures, pages } = JSON.parse(
    fs.readFileSync(path.join(folder, "source.json")),
  );
(async () => {
  const browser = await chromium.launch({ channel: "chrome" }),
    rows = [];
  try {
    const page = await browser.newPage({ javaScriptEnabled: false });
    await page.route(/^https?:/, (r) => r.abort());
    for (const [engine, file] of Object.entries(pages)) {
      await page.goto(pathToFileURL(path.join(folder, file)).href);
      for (const width of [320, 390, 768])
        for (const zoom of [100, 125, 150, 200]) {
          await page.setViewportSize({ width, height: 900 });
          await page.evaluate((z) => {
            const s = document.createElementNS(
              "http://www.w3.org/1999/xhtml",
              "style",
            );
            s.textContent =
              "html,body,p,span,a{font-size:" +
              (16 * z) / 100 +
              "px!important}";
            document.head.append(s);
          }, zoom);
          await page.evaluate(() => document.fonts.ready);
          const list = await page.locator("img").evaluateAll((images) =>
            images.map((img) => {
              const clip = img.closest(".docx-img-crop"),
                box = clip || img,
                rect = box.getBoundingClientRect(),
                m = new DOMMatrix(getComputedStyle(box).transform);
              box.scrollIntoView({ block: "center" });
              const c = box.getBoundingClientRect(),
                at = document.elementFromPoint(
                  c.left + c.width / 2,
                  c.top + c.height / 2,
                );
              const css = getComputedStyle(img),
                w = parseFloat(css.width),
                h = parseFloat(css.height);
              const left = -parseFloat(css.left) / w,
                top = -parseFloat(css.top) / h;
              const frame = getComputedStyle(box);
              return {
                label: img.getAttribute("alt"),
                context: img
                  .closest(".docx-txbx-p,p,figure")
                  ?.textContent.trim(),
                nested: !!img.closest(".docx-textbox .docx-txbx-p"),
                side:
                  getComputedStyle(
                    img.closest(".docx-wrap-left,.docx-wrap-right") || img,
                  ).float.replace(/^none$/, "") || null,
                adjacent: (() => {
                  const lines = { left: 0, right: 0 };
                  const para = img.closest("p");
                  if (!para) return lines;
                  const walker = document.createTreeWalker(
                    para,
                    NodeFilter.SHOW_TEXT,
                  );
                  const range = document.createRange();
                  while (walker.nextNode()) {
                    const text = walker.currentNode;
                    if (!text.nodeValue.includes("正文")) continue;
                    range.selectNodeContents(text);
                    for (const t of range.getClientRects()) {
                      if (
                        Math.min(c.bottom, t.bottom) - Math.max(c.top, t.top) <
                        1
                      )
                        continue;
                      if (t.right <= c.left + 1) lines.left++;
                      if (t.left >= c.right - 1) lines.right++;
                    }
                  }
                  return lines;
                })(),
                overlap: (() => {
                  const walker = document.createTreeWalker(
                    document.body,
                    NodeFilter.SHOW_TEXT,
                  );
                  const range = document.createRange();
                  const hits = [];
                  while (walker.nextNode()) {
                    const text = walker.currentNode;
                    if (!text.nodeValue.trim()) continue;
                    range.selectNodeContents(text);
                    for (const t of range.getClientRects()) {
                      if (
                        Math.min(t.right, c.right) - Math.max(t.left, c.left) >
                          1 &&
                        Math.min(t.bottom, c.bottom) - Math.max(t.top, c.top) >
                          1
                      ) {
                        hits.push(text.nodeValue.slice(0, 12));
                        break;
                      }
                    }
                  }
                  return hits;
                })(),
                href: img.closest("a")?.getAttribute("href") || null,
                hit: at?.closest("a")?.getAttribute("href") || null,
                crop:
                  clip && frame.overflow === "hidden"
                    ? [
                        left,
                        top,
                        1 - left - parseFloat(frame.width) / w,
                        1 - top - parseFloat(frame.height) / h,
                      ]
                    : null,
                matrix: [m.a, m.b, m.c, m.d],
                size: [parseFloat(frame.width), parseFloat(frame.height)],
                bounds: [
                  rect.left,
                  rect.right,
                  c.top + scrollY,
                  c.bottom + scrollY,
                ],
                loaded: img.naturalWidth > 0,
              };
            }),
          );
          if (list.length !== pictures.length) throw Error("picture count");
          for (const [i, r] of list.entries()) {
            const p = pictures[i],
              rad = (p.angle * Math.PI) / 180,
              x = p.flip ? -1 : 1,
              y = p.vertical ? -1 : 1;
            const expected = [
              x * Math.cos(rad),
              x * Math.sin(rad),
              -y * Math.sin(rad),
              y * Math.cos(rad),
            ];
            const near = (a, b, eps) =>
              a.length === b.length &&
              a.every((v, k) => Math.abs(v - b[k]) <= eps);
            const errors = [];
            if (r.side !== p.side) errors.push("float");
            if (r.nested !== p.nested || r.context !== (p.context ?? p.label))
              errors.push("context");
            if (
              p.side &&
              p.context?.includes("正文") &&
              !r.adjacent[p.side === "left" ? "right" : "left"]
            )
              errors.push("wrap");
            if (r.overlap.length) errors.push("text-overlap");
            if (!near(r.matrix, expected, 0.001)) errors.push("matrix");
            if (!near(r.crop || [], p.crop || [], 0.001)) errors.push("crop");
            if (!near(r.size, p.size, 1)) errors.push("size");
            if (!r.loaded || p.label !== r.label) errors.push("identity");
            if (r.href !== p.href || r.hit !== p.href) errors.push("binding");
            if (
              r.bounds[0] < -1 ||
              r.bounds[1] > width + 1 ||
              (i && r.bounds[2] < list[i - 1].bounds[3] - 1)
            )
              errors.push("bounds");
            rows.push({ engine, width, zoom, id: p.id, ...r, errors });
          }
          if (
            (width === 390 && zoom === 100) ||
            (width === 320 && zoom === 200)
          ) {
            await page.evaluate(() => scrollTo(0, 0));
            await page.screenshot({
              path: path.join(folder, engine + "-" + width + ".png"),
              fullPage: true,
            });
          }
        }
    }
    fs.writeFileSync(
      path.join(folder, "views.json"),
      JSON.stringify({ chrome: browser.version(), rows }, null, 1),
    );
    const bad = rows.filter((r) => r.errors.length);
    console.log(folder, rows.length, bad.length, [
      ...new Set(bad.map((r) => r.label + " " + r.errors)),
    ]);
    if (bad.length && !process.argv.includes("--baseline"))
      process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
