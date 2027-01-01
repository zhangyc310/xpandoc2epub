// Exercise Chromium's visual viewport, preserving SVG text/geometry proportions.
const { chromium } = require("playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  { pathToFileURL } = require("node:url");
const [books, mode, out] = process.argv.slice(2);
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const rows = [
    "engine,width,percent,diagram,label,baseHeight,screenHeight,reachable",
  ];
  try {
    for (const engine of ["js", "go"]) {
      const page = await browser.newPage({
        javaScriptEnabled: false,
        isMobile: true,
        hasTouch: true,
      });
      const cdp = await page.context().newCDPSession(page);
      await page.route(/^https?:/, (r) => r.abort());
      await page.goto(
        pathToFileURL(
          path.resolve(
            books,
            mode,
            engine,
            "EPUB",
            engine === "js" ? "Text" : "text",
            "ch001.xhtml",
          ),
        ).href,
      );
      // Set a device-width viewport as an EPUB reader does.
      await page.evaluate(() => {
        const m = document.createElementNS(
          "http://www.w3.org/1999/xhtml",
          "meta",
        );
        m.setAttribute("name", "viewport");
        m.setAttribute("content", "width=device-width, initial-scale=1");
        document.head.append(m);
      });
      for (const width of [320, 390, 768]) {
        await page.setViewportSize({ width, height: 650 });
        await page.evaluate(() => document.fonts.ready);
        for (const percent of [125, 150, 200]) {
          const scale = percent / 100;
          await cdp.send("Emulation.setPageScaleFactor", {
            pageScaleFactor: scale,
          });
          const labels = await page.evaluate(() =>
            [...document.querySelectorAll("svg")].flatMap((svg, i) =>
              [...svg.querySelectorAll("text")].map((t) => {
                const b = t.getBoundingClientRect();
                return {
                  i,
                  text: t.textContent,
                  x: b.x + scrollX,
                  y: b.y + scrollY,
                  w: b.width,
                  h: b.height,
                };
              }),
            ),
          );
          if (labels.length !== (mode === "loop" ? 12 : 9))
            throw Error("label count");
          for (const label of labels) {
            const read = () =>
              cdp
                .send("Page.getLayoutMetrics")
                .then((r) => r.cssVisualViewport);
            const v = await read();
            if (
              Math.abs(v.scale - scale) > 0.01 ||
              Math.abs(v.clientWidth * scale - width) > 2
            )
              throw Error(JSON.stringify(v));
            const clamp = (n) => Math.min(0.85, Math.max(-0.85, n));
            const fits = (q) =>
              label.x >= q.pageX - 1 &&
              label.y >= q.pageY - 1 &&
              label.x + label.w <= q.pageX + q.clientWidth + 1 &&
              label.y + label.h <= q.pageY + q.clientHeight + 1;
            let q = v;
            for (let n = 0; n < 4 && !fits(q); n++) {
              const dx =
                clamp(
                  (label.x + label.w / 2 - q.pageX - q.clientWidth / 2) /
                    q.clientWidth,
                ) * q.clientWidth;
              const dy =
                clamp(
                  (label.y + label.h / 2 - q.pageY - q.clientHeight / 2) /
                    q.clientHeight,
                ) * q.clientHeight;
              await cdp.send("Input.synthesizeScrollGesture", {
                x: q.clientWidth / 2,
                y: q.clientHeight / 2,
                xDistance: -dx,
                yDistance: -dy,
                speed: 2000,
                gestureSourceType: "touch",
                preventFling: true,
              });
              q = await read();
            }
            rows.push(
              [
                engine,
                width,
                percent,
                label.i,
                label.text,
                label.h.toFixed(2),
                (label.h * q.scale).toFixed(2),
                fits(q),
              ].join(","),
            );
            if (!fits(q))
              console.log(
                label.text,
                width,
                percent,
                label.x,
                label.y,
                q.pageX,
                q.pageY,
                q.clientWidth,
                q.clientHeight,
              );
          }
        }
      }
      await page.close();
    }
    fs.writeFileSync(path.join(out, "magnify.csv"), rows.join("\n") + "\n");
    console.log(rows.length - 1, "labels");
    if (rows.some((r) => r.endsWith("false"))) throw Error("unreachable");
  } finally {
    await browser.close();
  }
})();
