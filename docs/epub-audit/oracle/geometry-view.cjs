const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const { pathToFileURL } = require("url");
const website = process.argv.includes("--site");
const out = path.resolve(process.argv[2]);
(async () => {
  const browser = await chromium.launch({ channel: "chrome", args: website ? ["--disable-gpu"] : [] });
  const rows = [];
  try {
    const page = await browser.newPage({ javaScriptEnabled: false, viewport: {width:320,height:1200} });
    await page.route(/^https?:/, r => r.abort());
    for (const engine of website ? ["site","js","go"] : ["go", "js"]) {
      for (const sample of website ? ["ports"] : ["ports", "tiles"]) {
        const file = sample === "ports"
          ? fs.readFileSync(path.join(out, engine + ".page"), "utf8")
          : JSON.parse(fs.readFileSync(path.join(out, "tiles.json"))).pages[engine];
        await page.goto(pathToFileURL(path.join(out, file)).href);
        for (const width of [320,390,768]) for (const zoom of [100,125,150,200]) {
          await page.setViewportSize({width, height: 1200});
          await page.evaluate(z => {
            const s = document.createElementNS(document.documentElement.namespaceURI,"style");
            s.textContent = "html,body,p,span,a{font-size:"+16*z/100+"px!important}";
            document.head.append(s);
          },zoom);
          await page.evaluate(() => document.fonts.ready);
          const result = await page.evaluate(() => {
            const rect = e => e.getBoundingClientRect();
            const lines = [], range = document.createRange();
            const walker = document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
            while (walker.nextNode()) {
              const t = walker.currentNode;
              if (!t.nodeValue.trim() || t.parentElement.closest("svg")) continue;
              range.selectNodeContents(t);
              for (const r of range.getClientRects()) lines.push(r.toJSON());
            }
            const scenes = [...document.querySelectorAll(".docx-drawing-composite")].map(e=>rect(e).toJSON());
            const errors = [];
            for (const l of lines) {
              if (l.left < -1 || l.right > innerWidth+1) errors.push("width");
              if (scenes.some(s => Math.min(s.right,l.right)-Math.max(s.left,l.left)>1 &&
                  Math.min(s.bottom,l.bottom)-Math.max(s.top,l.top)>1)) errors.push("overlap");
            }
            for (const svg of document.querySelectorAll("svg")) {
              const r=rect(svg);
              if(!r.width||!r.height||r.left < -1||r.right>innerWidth+1) errors.push("drawing bounds");
            }
            for (const t of document.querySelectorAll("svg text")) {
              const r = rect(t), b = rect(t.parentElement.querySelector("rect"));
              if (r.left < b.left-1 || r.right>b.right+1 || r.top<b.top-1 || r.bottom>b.bottom+1)
                errors.push("label "+t.textContent);
            }
            const prefixes = [];
            for (const scene of document.images.length ? document.querySelectorAll(".docx-drawing-composite") : []) {
              const label = scene.previousElementSibling;
              range.selectNodeContents(label);
              const box = rect(scene), run = range.getBoundingClientRect();
              prefixes.push([label.textContent, run.right, run.bottom, box.left, box.bottom]);
              if (run.right > box.left + 1 || Math.abs(run.bottom - box.bottom) > 18)
                errors.push("prefix alignment");
            }
            const body=rect(document.body);
            return {lines,scenes,errors,prefixes,edges:[body.left,innerWidth-body.right],
              headings:document.querySelectorAll("body h1").length};
          });
          if (sample === "tiles" && result.prefixes.map(p => p[0]).join("/") !== "Layers/Canvas") throw Error("missing inline anchors");
          if (website && result.headings) throw Error(engine+" unexpected heading");
          if (website && result.edges.some(x=>x!==8)) throw Error(engine+" margins "+result.edges);
          rows.push({engine,sample,width,zoom,...result});
          if ((width===320 && zoom===200)||(width===390 && zoom===100))
            await page.screenshot({path:path.join(out,[sample,engine,width].join("-")+".png"),fullPage:!website});
        }
      }
    }
    fs.writeFileSync(path.join(out,"bounds.json"),JSON.stringify(rows));
  } finally { await browser.close(); }
})();
