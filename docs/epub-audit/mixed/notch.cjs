const { chromium } = require("playwright"),
  fs = require("fs");
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    for (const right of [false, true]) {
      const data = await page.evaluate((right) => {
        const canvas = document.createElement("canvas");
        canvas.width = 360;
        canvas.height = 600;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = right ? "#ce5528" : "#167482";
        ctx.fillRect(0, 0, 360, 120);
        ctx.fillRect(right ? 240 : 0, 120, 120, 360);
        ctx.fillRect(0, 480, 360, 120);
        return canvas.toDataURL().split(",")[1];
      }, right);
      fs.writeFileSync(
        process.argv[2] + "/" + Number(right) + ".png",
        Buffer.from(data, "base64"),
        { flag: "wx" },
      );
    }
  } finally {
    await browser.close();
  }
})();
