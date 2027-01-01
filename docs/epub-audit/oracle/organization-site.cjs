const { chromium } = require("playwright"),
  path = require("path"),
  fs = require("fs");
const out = path.resolve(process.argv[2]);
(async () => {
  const b = await chromium.launch({ channel: "chrome" });
  try {
    const p = await b.newPage({ acceptDownloads: true });
    p.on("pageerror", (e) => console.log(e.message));
    await p.goto("http://127.0.0.1:43127/");
    await p.locator('input[accept=".docx"]').waitFor({ state: "attached" });
    await p.waitForTimeout(1300);
    const [f] = await Promise.all([
      p.waitForEvent("filechooser"),
      p.locator('input[accept=".docx"]').click({ force: true, timeout: 4000 }),
    ]);
    await f.setFiles(path.join(__dirname, "../geometry/ports.docx"));
    await p.locator(".convert-button").click({ timeout: 6000 });
    const link = p.locator("a[data-epub-download]");
    try {
      await link.waitFor({ timeout: 75000 });
    } catch (e) {
      console.log((await p.locator("body").innerText()).slice(-1300));
      throw e;
    }
    const [dl] = await Promise.all([p.waitForEvent("download"), link.click()]);
    await dl.saveAs(path.join(out, "ports-site.epub"));
    const frame = p.frameLocator("iframe.document-preview");
    await frame.locator("svg text").first().waitFor();
    require("node:assert/strict").equal(await frame.locator("h1").count(), 0);
    const labels = await frame.locator("svg text").allTextContents();
    require("node:assert/strict").deepEqual(
      labels.sort(),
      [
        "测试",
        "研发",
        "运营",
        "总部",
        "助理",
        "申请",
        "复核",
        "复核",
        "归档",
      ].sort(),
    );
    fs.writeFileSync(
      path.join(out, "browser.json"),
      JSON.stringify(
        {
          url: p.url(),
          chrome: b.version(),
          labels,
          download: dl.suggestedFilename(),
        },
        null,
        2,
      ),
    );
    await p.screenshot({ path: path.join(out, "website.png"), fullPage: true });
    console.log(b.version());
  } finally {
    await b.close();
  }
})();
