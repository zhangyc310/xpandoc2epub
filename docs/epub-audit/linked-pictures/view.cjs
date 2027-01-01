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
                label: img.closest("p").textContent.trim(),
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
              x = p.flip ? -1 : 1;
            const expected = [
              x * Math.cos(rad),
              x * Math.sin(rad),
              -Math.sin(rad),
              Math.cos(rad),
            ];
            const near = (a, b, eps) =>
              a.length === b.length &&
              a.every((v, k) => Math.abs(v - b[k]) <= eps);
            const errors = [];
            if (!near(r.matrix, expected, 0.001)) errors.push("matrix");
            if (!near(r.crop || [], p.crop || [], 0.001)) errors.push("crop");
            if (!near(r.size, p.size, 1)) errors.push("size");
            if (
              !r.loaded ||
              p.label !== r.label ||
              r.href !== p.href ||
              r.hit !== p.href
            )
              errors.push("binding");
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
