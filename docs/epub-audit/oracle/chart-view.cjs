const { chromium } = require("playwright"),
  fs = require("node:fs"),
  path = require("node:path"),
  { pathToFileURL } = require("node:url");
const [root, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ javaScriptEnabled: false });
    await page.route(/^https?:/, (r) => r.abort());
    const data = [];
    for (const engine of ["js", "go"]) {
      const file = path.resolve(
        root,
        engine,
        "EPUB",
        engine === "js" ? "Text" : "text",
        "ch001.xhtml",
      );
      await page.goto(pathToFileURL(file).href);
      for (const width of [320, 390, 768]) {
        await page.setViewportSize({ width, height: 720 });
        await page.evaluate(() => document.fonts.ready);
        const charts = page.locator("svg.docx-chart-svg");
        if ((await charts.count()) !== 7) throw Error(file);
        for (let i = 0; i < 7; i++) {
          const chart = charts.nth(i);
          await chart.evaluate((e) => e.scrollIntoView({ block: "center" }));
          const info = await chart.evaluate((e) => {
            const b = e.getBoundingClientRect(),
              errors = [];
            const text = [...e.querySelectorAll("text")].map((t) => {
              const r = t.getBoundingClientRect();
              return {
                s: t.textContent,
                x: r.left - b.left,
                y: r.top - b.top,
                w: r.width,
                h: r.height,
              };
            });
            if (b.left < -1 || b.right > innerWidth + 1)
              errors.push("viewport");
            for (const [i, t] of text.entries()) {
              if (
                t.x < -1 ||
                t.y < -1 ||
                t.x + t.w > b.width + 1 ||
                t.y + t.h > b.height + 1 ||
                !t.h
              )
                errors.push("clip:" + t.s);
              for (const u of text.slice(i + 1)) {
                if (
                  Math.min(t.x + t.w, u.x + u.w) - Math.max(t.x, u.x) > 1 &&
                  Math.min(t.y + t.h, u.y + u.h) - Math.max(t.y, u.y) > 1
                )
                  errors.push(t.s + "~" + u.s);
              }
            }
            for (const shape of e.querySelectorAll(
              "path,line,circle,rect,polygon",
            )) {
              const r = shape.getBoundingClientRect();
              if (
                r.left < b.left - 1 ||
                r.top < b.top - 1 ||
                r.right > b.right + 1 ||
                r.bottom > b.bottom + 1
              )
                errors.push("shape-clip:" + shape.localName);
            }
            const slices = [...e.querySelectorAll("path")].filter((p) =>
              p.getAttribute("d").includes(" A "),
            );
            const leaders = [...e.querySelectorAll("line")];
            if (
              slices.length &&
              leaders.length &&
              leaders.length !== slices.length
            )
              errors.push("leader-count");
            const labels = [...e.querySelectorAll("text")].slice(
              1,
              1 + slices.length,
            );
            labels.forEach((t, j) => {
              const slice = slices[j],
                leader = leaders[j];
              if (leader) {
                const x = leader.x1.baseVal.value,
                  y = leader.y1.baseVal.value;
                const box = t.getBBox();
                if (
                  !slice.isPointInFill(new DOMPoint(x, y)) ||
                  Math.abs(leader.y2.baseVal.value - t.y.baseVal[0].value) >
                    1 ||
                  Math.min(
                    Math.abs(leader.x2.baseVal.value - box.x),
                    Math.abs(leader.x2.baseVal.value - box.x - box.width),
                  ) > 5
                )
                  errors.push("leader:" + t.textContent);
              } else {
                for (let k = 0; k < t.getNumberOfChars(); k++) {
                  const b = t.getExtentOfChar(k);
                  if (
                    !slice.isPointInFill(
                      new DOMPoint(b.x + b.width / 2, b.y + b.height / 2),
                    )
                  ) {
                    errors.push("slice:" + t.textContent);
                    break;
                  }
                }
              }
            });
            return { w: b.width, h: b.height, text, errors };
          });
          data.push({ engine, width, id: i + 1, ...info });
          if (info.errors.length)
            console.log(engine, width, i + 1, info.errors.slice(0, 4));
          if (width !== 390)
            await chart.screenshot({
              path: path.join(out, [engine, width, i + 1].join("-") + ".png"),
            });
        }
      }
    }
    fs.writeFileSync(path.join(out, "boxes.json"), JSON.stringify(data) + "\n");
  } finally {
    await browser.close();
  }
})();
