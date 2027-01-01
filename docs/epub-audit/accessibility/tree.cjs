const { chromium } = require("playwright"),
  fs = require("fs"),
  path = require("path"),
  { pathToFileURL } = require("url");
const root = path.resolve(process.argv[2]),
  read = (f) => JSON.parse(fs.readFileSync(path.join(root, f)));
const selector =
  'img,svg,math,figure,figcaption,a[href],object,.docx-textbox,[role="img"]';
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ javaScriptEnabled: false });
    await page.route(/^https?:/i, (r) => r.abort());
    const cdp = await page.context().newCDPSession(page);
    const send = (op, args) => cdp.send(op, args);
    await send("Accessibility.enable");
    const shots = path.join(root, "screenshots");
    fs.mkdirSync(shots, { recursive: true });
    for (const [book, paths] of Object.entries(read("spine.json"))) {
      const data = [];
      for (const [i, file] of paths.entries()) {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(
          pathToFileURL(path.join(root, "unpacked", book, file)).href,
        );
        await page.evaluate(() => document.fonts.ready);
        const { root: html } = await send("DOM.getDocument", { depth: -1 });
        const ids = new Map();
        function visit(n) {
          ids.set(n.nodeId, n.backendNodeId);
          (n.children || []).forEach(visit);
        }
        visit(html);
        const { nodeIds } = await send("DOM.querySelectorAll", {
          nodeId: html.nodeId,
          selector,
        });
        const { nodes } = await send("Accessibility.getFullAXTree");
        const tree = nodes.map((n) => ({
          id: n.nodeId,
          dom: n.backendDOMNodeId,
          parent: n.parentId,
          children: n.childIds,
          role: n.role?.value,
          name: n.name?.value,
          desc: n.description?.value,
          ignored: n.ignored,
          reasons: n.ignoredReasons?.map((x) => x.name),
        }));
        const objects = await page.locator(selector).evaluateAll((els) =>
          els.map((el) => {
            const p = el.closest("p,figure,td,th,li") || el;
            const css = getComputedStyle(el),
              r = el.getBoundingClientRect();
            return {
              tag: el.localName,
              attrs: Object.fromEntries(
                Array.from(el.attributes, (a) => [a.name, a.value]),
              ),
              text: p.textContent.trim().slice(0, 200),
              lang: el.closest("[lang]")?.getAttribute("lang"),
              css: [css.display, css.visibility, css.opacity],
              box: [r.x, r.y, r.width, r.height],
              hidden: !!el.closest('[aria-hidden="true"]'),
            };
          }),
        );
        if (objects.length !== nodeIds.length) throw Error(file);
        for (const [k, o] of objects.entries()) {
          const dom = ids.get(nodeIds[k]);
          if (!dom) throw Error("DOM association");
          o.ax = tree.find((n) => n.dom === dom) || null;
          if (!o.ax) {
            const small = await send("Accessibility.getPartialAXTree", {
              backendNodeId: dom,
              fetchRelatives: false,
            });
            const n = small.nodes.find((n) => n.backendDOMNodeId === dom);
            if (n)
              o.ax = {
                dom,
                role: n.role?.value,
                ignored: n.ignored,
                name: n.name?.value,
                desc: n.description?.value,
                reasons: n.ignoredReasons,
              };
          }
        }
        const views = [],
          keyboard = [];
        for (const el of await page
          .locator('[tabindex="0"]:has(math),a:has(img)')
          .all()) {
          await el.focus();
          const state = () =>
            el.evaluate((e) => [
              e === document.activeElement,
              e.scrollLeft,
              e.scrollWidth - e.clientWidth,
            ]);
          const start = await state();
          if (start[2] > 1) {
            await page.keyboard.press("ArrowRight");
            await page.waitForTimeout(250);
          }
          keyboard.push({ start, end: await state() });
          await el.evaluate((e) => {
            e.scrollLeft = 0;
            e.blur();
          });
        }
        await page.evaluate(() => scrollTo(0, 0));
        if (objects.some((o) => ["svg", "math", "img"].includes(o.tag))) {
          for (const width of [320, 390, 768])
            for (const zoom of [100, 125, 150, 200]) {
              await page.setViewportSize({ width, height: 844 });
              await page.evaluate((z) => {
                let sheet = document.getElementById("audit-reader-zoom");
                if (!sheet) {
                  sheet = document.createElementNS(
                    "http://www.w3.org/1999/xhtml",
                    "style",
                  );
                  sheet.id = "audit-reader-zoom";
                  document.head.appendChild(sheet);
                  for (const e of document.querySelectorAll(
                    "html,body,body *:not(svg *):not(math *)",
                  ))
                    e.dataset.basePx = parseFloat(getComputedStyle(e).fontSize);
                }
                const sizes = new Set(
                  Array.from(
                    document.querySelectorAll("[data-base-px]"),
                    (e) => e.dataset.basePx,
                  ),
                );
                sheet.textContent = Array.from(
                  sizes,
                  (n) =>
                    '[data-base-px="' +
                    n +
                    '"]{font-size:' +
                    (Number(n) * z) / 100 +
                    "px!important}",
                ).join("\n");
              }, zoom);
              const result = await page.evaluate((sel) => {
                const bounds = (e) => {
                  const r = e.getBoundingClientRect();
                  return [r.x, r.y, r.width, r.height].map(
                    (x) => Math.round(x * 10) / 10,
                  );
                };
                const issues = [],
                  boxes = [];
                for (const e of document.querySelectorAll(sel)) {
                  const b = bounds(e);
                  boxes.push(b);
                  if (b[0] < -1 || b[0] + b[2] > innerWidth + 1) {
                    let reachable = false;
                    for (
                      let p = e.parentElement;
                      p && p !== document.body;
                      p = p.parentElement
                    ) {
                      if (!/auto|scroll/.test(getComputedStyle(p).overflowX))
                        continue;
                      const origin = p.scrollLeft;
                      p.scrollLeft = 0;
                      const start = bounds(e);
                      p.scrollLeft = p.scrollWidth;
                      const end = bounds(e);
                      reachable =
                        p.scrollLeft > 0 &&
                        start[0] >= -1 &&
                        end[0] + end[2] <= innerWidth + 1;
                      p.scrollLeft = origin;
                      if (reachable) break;
                    }
                    issues.push([
                      reachable ? "local-scroll" : "viewport",
                      boxes.length - 1,
                      b,
                    ]);
                  }
                  if (e.localName === "img" && !e.naturalWidth)
                    issues.push(["broken", boxes.length - 1]);
                  if (e.localName === "svg")
                    for (const t of e.querySelectorAll("text")) {
                      const q = bounds(t);
                      if (
                        q[0] < b[0] - 1 ||
                        q[1] < b[1] - 1 ||
                        q[0] + q[2] > b[0] + b[2] + 1 ||
                        q[1] + q[3] > b[1] + b[3] + 1
                      )
                        issues.push(["label", t.textContent, q]);
                    }
                }
                return { issues, boxes, height: document.body.scrollHeight };
              }, selector);
              views.push({ width, zoom, ...result });
              if (
                /^(word|graph|loop|C09|svg|fallbacks|structures)/.test(book) &&
                ((width === 390 && zoom === 100) ||
                  (width === 320 && zoom === 200))
              )
                await page.screenshot({
                  path: path.join(shots, book + "-" + i + "-" + width + ".png"),
                  fullPage: true,
                });
            }
        }
        data.push({ file, tree, objects, views, keyboard });
      }
      fs.writeFileSync(
        path.join(root, book + ".ax.json"),
        JSON.stringify({ chrome: browser.version(), data }),
      );
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
