const { chromium } = require("playwright"),
  fs = require("fs"),
  path = require("path"),
  { pathToFileURL } = require("url");
const out = path.resolve(process.argv[2]),
  rows = [],
  tiles = process.argv.includes("--tiles"),
  mixed = process.argv.includes("--mixed"),
  baseline = process.argv.includes("--baseline");
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ javaScriptEnabled: false });
    await page.route(/^https?:/, (r) => r.abort());
    const cdp = await page.context().newCDPSession(page);
    for (const sample of tiles ? ["tiles"] : mixed
      ? ["mix", "gap", "contour"]
      : ["layers", "flow"]) {
      const file = path.join(out, sample + ".json");
      if (baseline && !fs.existsSync(file)) continue;
      const { pages, pics, prose, vectors } = JSON.parse(fs.readFileSync(file));
      for (const [engine, name] of Object.entries(pages)) {
        await page.goto(pathToFileURL(path.join(out, name)).href);
        if (prose) {
          const actual = await page.locator("p").allTextContents();
          const body = actual.map((s) => s.trim()).filter(Boolean);
          if (!baseline && !body.join("").endsWith(prose.join("")))
            throw Error("paragraph text/order " + engine + sample);
        }
        for (const width of [320, 390, 768])
          for (const zoom of [100, 125, 150, 200]) {
            await page.setViewportSize({ width, height: 1100 });
            await page.evaluate((z) => {
              const style = document.createElementNS(
                "http://www.w3.org/1999/xhtml",
                "style",
              );
              style.textContent =
                "html,body,p,span,a{font-size:" +
                (16 * z) / 100 +
                "px!important}";
              document.head.append(style);
            }, zoom);
            await page.evaluate(() => document.fonts.ready);
            const data = await page.evaluate(() => {
              const rect = (e) => e.getBoundingClientRect(),
                lines = [];
              const walk = document.createTreeWalker(
                  document.body,
                  NodeFilter.SHOW_TEXT,
                ),
                range = document.createRange();
              while (walk.nextNode()) {
                const t = walk.currentNode;
                if (!t.nodeValue.trim()) continue;
                range.selectNodeContents(t);
                lines.push(...range.getClientRects());
              }
              const overlap = (a, b) =>
                Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
                Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
              const images = [...document.images],
                frames = images.map(
                  (im) =>
                    im.closest(".docx-composite-frame,.docx-img-crop") || im,
                );
              return frames.map((frame, i) => {
                const img = images[i],
                  scene = img.closest(".docx-drawing-composite"),
                  host = img.closest(
                    ".docx-wrap-left,.docx-wrap-right,.docx-wrap-block",
                  );
                const b = rect(frame),
                  css = getComputedStyle(img),
                  w = parseFloat(css.width),
                  h = parseFloat(css.height),
                  style = getComputedStyle(frame),
                  wr = host && getComputedStyle(host);
                const l = -parseFloat(css.left) / w,
                  t = -parseFloat(css.top) / h;
                const errors = [];
                if (!img.naturalWidth) errors.push("media");
                if (lines.some((line) => overlap(line, b)))
                  errors.push("prose");
                if (frames.slice(0, i).some((x) => overlap(rect(x), b)))
                  errors.push("collision");
                if (b.left < -1 || b.right > innerWidth + 1)
                  errors.push("viewport");
                return {
                  errors,
                  scene: scene && rect(scene).toJSON(),
                  owner: scene?.closest("p")?.textContent.trim(),
                  bounds: b.toJSON(),
                  crop:
                    style.overflow === "hidden"
                      ? [
                          l,
                          t,
                          1 - l - parseFloat(style.width) / w,
                          1 - t - parseFloat(style.height) / h,
                        ]
                      : [],
                  side: wr?.float,
                  display: wr?.display,
                  shape: wr?.shapeOutside,
                  href: img.closest("a")?.getAttribute("href"),
                  below: lines.filter((line) => line.top >= b.bottom - 1)
                    .length,
                  center: (b.left + b.right) / 2,
                };
              });
            });
            if (sample === "flow" || sample === "contour") {
              const hits = await page
                .locator(".docx-img-crop")
                .evaluateAll((boxes) =>
                  boxes.map((box) => {
                    box.scrollIntoView({ block: "center" });
                    const r = box.getBoundingClientRect();
                    return document
                      .elementFromPoint(
                        r.left + r.width / 2,
                        r.top + r.height / 2,
                      )
                      ?.closest("a")
                      ?.getAttribute("href");
                  }),
                );
              data.forEach((row, i) => (row.hit = hits[i]));
              await page.evaluate(() => scrollTo(0, 0));
            }
            const root = (await cdp.send("DOM.getDocument")).root;
            const { nodeIds } = await cdp.send("DOM.querySelectorAll", {
              nodeId: root.nodeId,
              selector: "img",
            });
            if (!baseline && data.length !== pics.length)
              throw Error("missing image");
            for (const [i, p] of pics.entries()) {
              const row = data[i] || { errors: ["missing"] };
              if (["layers", "mix", "gap", "tiles"].includes(sample) && row.scene) {
                if (row.owner !== (p.path[0] === "wgp" ? "Layers" : "Canvas"))
                  row.errors.push("owner");
                const { node } = await cdp.send("DOM.describeNode", {
                  nodeId: nodeIds[i],
                });
                const id = row.crop.length
                  ? (
                      await cdp.send("DOM.querySelectorAll", {
                        nodeId: root.nodeId,
                        selector: ".docx-composite-frame",
                      })
                    ).nodeIds[i]
                  : node.nodeId;
                const q = (await cdp.send("DOM.getBoxModel", { nodeId: id }))
                  .model.border;
                const s = row.scene;
                row.quad = q;
                row.maxError = Math.max(
                  ...p.corners.flatMap(([x, y], k) => [
                    Math.abs(s.left + x * s.width - q[2 * k]),
                    Math.abs(s.top + y * s.height - q[2 * k + 1]),
                  ]),
                );
                if (row.maxError > 1) row.errors.push("corners");
                if (
                  p.crop.some(
                    (v, k) =>
                      !Number.isFinite(row.crop[k]) ||
                      Math.abs(row.crop[k] - v) > 0.002,
                  )
                )
                  row.errors.push("crop");
              } else if (["layers", "mix", "gap", "tiles"].includes(sample))
                row.errors.push("scene");
              else {
                if (row.href !== p.href || row.hit !== p.href)
                  row.errors.push("link");
                if (p.side === "center") {
                  if (
                    row.display !== "block" ||
                    !row.below ||
                    Math.abs(row.center - width / 2) > 3
                  )
                    row.errors.push("block");
                } else if (
                  row.side !== p.side ||
                  !row.shape?.startsWith("polygon")
                )
                  row.errors.push("wrap");
              }
              if (sample === "contour" && p.polygon.length) {
                const pts =
                  (row.shape || "").match(/[\d.]+(?=%)/g)?.map(Number) || [];
                if (
                  pts.length !== p.polygon.length * 2 ||
                  p.polygon.flat().some((x, j) => Math.abs(x - pts[j]) > 0.01)
                )
                  row.errors.push("polygon");
              }
              rows.push({ engine, sample, i, width, zoom, ...row });
            }
            if ((tiles || mixed) && vectors.length) {
              const results = await require("../mixed/vector.cjs")(
                page,
                vectors,
              );
              results.forEach((row, i) =>
                rows.push({ engine, sample, i: "v" + i, width, zoom, ...row }),
              );
            }
            if (
              (width === 390 && zoom === 100) ||
              (width === 320 && zoom === 200)
            )
              await page.screenshot({
                path: path.join(
                  out,
                  sample + "-" + engine + "-" + width + ".png",
                ),
                fullPage: true,
              });
          }
      }
    }
    const bad = rows.filter((r) => r.errors.length);
    fs.writeFileSync(
      path.join(out, "views.json"),
      JSON.stringify({ chrome: browser.version(), rows }, null, 1),
    );
    console.log(rows.length, bad.length, [
      ...new Set(bad.map((r) => r.engine + r.i + " " + r.errors)),
    ]);
    if (!baseline && (bad.length || rows.length !== (tiles ? 288 : mixed ? 624 : 216)))
      process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
