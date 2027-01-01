const { chromium } = require("playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  { pathToFileURL } = require("node:url");
const root = path.resolve(process.argv[2]);
const jobs = JSON.parse(fs.readFileSync(path.join(root, "jobs.json")));
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const results = [];
  try {
    const page = await browser.newPage({ javaScriptEnabled: false });
    await page.route(/^https?:/, (r) => r.abort());
    page.setDefaultTimeout(4000);
    for (const [key, refs] of Object.entries(jobs)) {
      for (const scale of [100, 125, 150, 200, 0]) {
        if (scale !== 100 && !key.startsWith("Nav")) continue;
        const dir = path.join(root, key),
          copy = path.join(root, "reader", key);
        fs.cpSync(dir, copy, { recursive: true });
        for (const f of fs
          .readdirSync(copy, { recursive: true })
          .filter((f) => f.endsWith(".xhtml"))) {
          const file = path.join(copy, f);
          if (scale === 0) {
            const href = refs[0].href,
              [part, frag] = href.split("#");
            const encoded = Buffer.from(frag)
              .toString("hex")
              .replace(/../g, (m) => "%" + m.toUpperCase());
            fs.writeFileSync(
              file,
              fs.readFileSync(file, "utf8").replace(href, part + "#" + encoded),
            );
          } else if (scale !== 100)
            fs.writeFileSync(
              file,
              fs
                .readFileSync(file, "utf8")
                .replace(
                  "</head>",
                  "<style>html{font-size:" +
                    scale +
                    "% !important}</style></head>",
                ),
            );
        }
        for (const width of key.startsWith("Nav") && scale
          ? [390, 320, 768]
          : [390]) {
          await page.setViewportSize({ width, height: 620 });
          for (const [i, r] of refs.entries()) {
            if (
              r.state === "external" ||
              ((width !== 390 || scale !== 100) && i !== 0)
            )
              continue;
            await page.goto(pathToFileURL(path.join(copy, r.file)).href);
            const a = page.locator("a[href]").nth(r.idx);
            const url = await a.evaluate((e) => e.href);
            await a.click();
            await page.waitForURL(url);
            await page.waitForLoadState("load");
            await page.waitForTimeout(80);
            const hit = await page.evaluate(async () => {
              const id = decodeURIComponent(location.hash.slice(1)),
                el = document.getElementById(id);
              const block = el.matches("section")
                ? el.firstElementChild
                : el.closest("p,h1,h2,h3,h4");
              const walk = document.createTreeWalker(
                block,
                NodeFilter.SHOW_TEXT,
              );
              const rects = [];
              while (walk.nextNode()) {
                if (!walk.currentNode.textContent.trim()) continue;
                const range = document.createRange();
                range.selectNodeContents(walk.currentNode);
                for (const b of range.getClientRects())
                  if (b.width) rects.push(b);
              }
              const visible = rects.filter(
                (b) => b.bottom > 0 && b.top < innerHeight,
              );
              const overlap = rects.some((a, i) =>
                rects
                  .slice(i + 1)
                  .some(
                    (b) =>
                      Math.min(a.right, b.right) - Math.max(a.left, b.left) >
                        1 &&
                      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1,
                  ),
              );
              const covered = visible.some(
                (b) =>
                  !block.contains(
                    document.elementFromPoint(
                      b.x + b.width / 2,
                      Math.max(
                        0,
                        Math.min(innerHeight - 1, b.y + b.height / 2),
                      ),
                    ),
                  ),
              );
              return {
                id,
                y: el.getBoundingClientRect().top,
                scroll: scrollY,
                text: block.textContent,
                next: block.nextElementSibling?.textContent.slice(0, 16),
                left: Math.min(...rects.map((b) => b.left)),
                right: Math.max(...rects.map((b) => b.right)),
                visible: visible.length,
                covered,
                overlap,
                font: getComputedStyle(
                  block.querySelector("span:last-child") || block,
                ).fontSize,
              };
            });
            const norm = (s) => s.replace(/\s/g, "");
            const ok =
              norm(hit.text + (r.name === "同名章" ? hit.next : "")).includes(
                norm(r.expected),
              ) &&
              hit.visible > 0 &&
              hit.y >= -1 &&
              hit.y < 620 &&
              hit.left >= -1 &&
              hit.right <= width + 1 &&
              !hit.covered &&
              !hit.overlap;
            results.push({
              key,
              i,
              width,
              scale: scale || 100,
              fragment: new URL(url).hash,
              escaped: !scale,
              ...hit,
              ok,
            });
            if (!ok) console.log(key, i, width, scale, hit);
            if (scale && i === 0 && key.startsWith("Nav"))
              await page.screenshot({
                path: path.join(root, key + "-" + width + "-" + scale + ".png"),
              });
          }
        }
      }
    }
  } finally {
    fs.writeFileSync(
      path.join(root, "clicks.json"),
      JSON.stringify(results, null, 2),
    );
    await browser.close();
  }
  if (results.some((r) => !r.ok)) process.exitCode = 1;
})();
