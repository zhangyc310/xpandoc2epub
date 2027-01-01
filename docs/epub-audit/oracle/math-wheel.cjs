// Exercise horizontal scrolling with browser input, independently of scrollLeft probes.
const { chromium } = require("playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  { pathToFileURL } = require("node:url");
const [dir, out] = process.argv.slice(2);
const index = JSON.parse(fs.readFileSync(path.join(dir, "index.json")));
const [header, ...lines] = fs
  .readFileSync(path.join(out, "results.csv"), "utf8")
  .trim()
  .split("\n");
const keys = header.split(",");
const jobs = lines.map((line) =>
  Object.fromEntries(line.split(",").map((v, i) => [keys[i], v])),
);
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const report = [];
  try {
    const page = await browser.newPage({ javaScriptEnabled: false });
    await page.route(/^https?:/, (r) => r.abort());
    let prev = "";
    for (const r of jobs) {
      const { book, engine, story } = r,
        width = +r.width,
        percent = +r.percent;
      const shot =
        width === 320 &&
        percent === 200 &&
        story === "body" &&
        ((book === "Wide" && [1, 2, 3, 4].includes(+r.index)) ||
          (book === "public-samples" && +r.index === 31) ||
          (book === "Complex" && +r.index === 5) ||
          (book.startsWith("C13") && +r.index === 8));
      if (!shot && !+r.travel) continue;
      const key = engine + "_file";
      const row = index.find(
        (x) => x.book === book && x.index === +r.index && x.story === story,
      );
      const file = path.resolve(dir, book + "-" + engine, row[key]);
      if (file !== prev) {
        await page.goto(pathToFileURL(file).href);
        prev = file;
      }
      await page.setViewportSize({ width, height: 720 });
      const n = index
        .filter((x) => x.book === book && x[key] === row[key])
        .indexOf(row);
      const m = page.locator("math").nth(n);
      const point = await m.evaluate(
        async (math, size) => {
          let style = document.querySelector("#reader-font");
          if (!style) {
            style = document.createElementNS(
              "http://www.w3.org/1999/xhtml",
              "style",
            );
            style.id = "reader-font";
            document.head.append(style);
          }
          style.textContent =
            "html,body,p,span,math{font-size:" + size + "px!important}";
          await document.fonts.ready;
          let sc = math;
          while (
            sc !== document.body &&
            !(
              sc.scrollWidth > sc.clientWidth + 1 &&
              /auto|scroll/.test(getComputedStyle(sc).overflowX)
            )
          )
            sc = sc.parentElement;
          const focus = sc === document.body ? math : sc;
          window.scrollTo(0, scrollY + focus.getBoundingClientRect().top - 110);
          window.targetScroll = sc;
          sc.scrollLeft = 0;
          const b = focus.getBoundingClientRect();
          return [
            Math.max(5, Math.min(innerWidth - 5, b.left + b.width / 2)),
            b.top + Math.min(24, b.height / 2),
          ];
        },
        (16 * percent) / 100,
      );
      const name = path.join(out, book + "-" + engine + "-" + r.index);
      if (shot) await page.screenshot({ path: name + ".png" });
      if (!+r.travel) continue;
      await page.mouse.move(...point);
      async function wheel(dx, goal) {
        await page.mouse.wheel(dx, 0);
        let actual;
        for (let j = 0; j < 10; j++) {
          await page.waitForTimeout(25);
          actual = await page.evaluate(() => window.targetScroll.scrollLeft);
          if (Math.abs(actual - goal) <= 1) break;
        }
        return actual;
      }
      const end = await wheel(10000, +r.travel);
      if (shot) await page.screenshot({ path: name + "-end.png" });
      const start = await wheel(-10000, 0);
      report.push([
        engine,
        book,
        story,
        r.index,
        width,
        percent,
        r.travel,
        end,
        start,
        Math.abs(end - r.travel) <= 1 && start <= 1 ? "ok" : "fail",
      ]);
    }
    fs.writeFileSync(
      path.join(out, "wheel.csv"),
      [
        "engine,book,story,index,width,percent,expected,end,start,status",
        ...report.map((r) => r.join(",")),
      ].join("\n") + "\n",
    );
    console.log(
      report.length,
      report.filter((r) => r.at(-1) === "fail").length,
    );
  } finally {
    await browser.close();
  }
})();
