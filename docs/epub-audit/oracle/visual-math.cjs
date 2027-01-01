// Read the actual spine XHTML with package styles, no injected layout corrections.
const { chromium } = require("playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  { pathToFileURL } = require("node:url");
const [dir, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const index = JSON.parse(fs.readFileSync(path.join(dir, "index.json")));
async function measure({ rows, percent }) {
  const formulas = [...document.querySelectorAll("math")];
  if (formulas.length !== rows.length)
    throw Error("unexpected count " + location.href);
  // Reader simulation: enlarge prose and math uniformly, keeping script sizing relative.
  const style = document.createElementNS(
    "http://www.w3.org/1999/xhtml",
    "style",
  );
  style.textContent =
    "html,body,p,span,math{font-size:" + (16 * percent) / 100 + "px!important}";
  document.head.append(style);
  await document.fonts.ready;
  const rect = (n) => n.getBoundingClientRect();
  const round = (n) => Math.round(n * 10) / 10;
  const overlap = (a, b) =>
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2 &&
    Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2;
  const result = formulas.map((m, i) => {
    const { book, index, story, difference } = rows[i];
    const p = m.closest("p,li,div") || m.parentElement;
    const tokens = [...m.querySelectorAll("mi,mo,mn,mtext")].filter((t) =>
      t.textContent.trim(),
    );
    const boxes = tokens.map(rect);
    const issues = [];
    // U+2061 is the deliberately invisible function application operator.
    if (boxes.some((b, j) => !b.height && tokens[j].textContent !== "\u2061"))
      issues.push("hidden-token");
    if (!boxes.length) boxes.push(rect(m));
    const left = Math.min(...boxes.map((b) => b.left)),
      right = Math.max(...boxes.map((b) => b.right));
    let lo = 0,
      hi = innerWidth,
      scroll = null,
      vertical = false;
    for (let a = m; a !== document.body; a = a.parentElement) {
      const s = getComputedStyle(a),
        b = rect(a);
      if (s.display === "inline") continue;
      if (s.overflowX !== "visible") {
        lo = Math.max(lo, b.left);
        hi = Math.min(hi, b.right);
        if (
          !scroll &&
          /auto|scroll/.test(s.overflowX) &&
          a.scrollWidth > a.clientWidth + 1
        )
          scroll = a;
      }
      if (
        s.overflowY !== "visible" &&
        boxes.some((t) => t.top < b.top - 2 || t.bottom > b.bottom + 2)
      )
        vertical = true;
    }
    let travel = 0;
    if (scroll) {
      scroll.scrollLeft = 1e6;
      travel = scroll.scrollLeft;
      scroll.scrollLeft = 0;
    }
    if (!rect(m).height) issues.push("hidden");
    if (left < lo - 1.5) issues.push("left");
    if (right - travel > hi + 1.5) issues.push("right");
    if (vertical) issues.push("vertical");
    const label =
      book === "Wide" && index === 1
        ? "(123)"
        : book.startsWith("C13") && [8, 9].includes(index)
          ? "(" + (index - 7) + ")"
          : "";
    const visible = boxes.map((t) => ({
      left: Math.max(lo, t.left),
      right: Math.min(hi, t.right),
      top: t.top,
      bottom: t.bottom,
    }));
    const intersects = (b) => visible.some((t) => overlap(t, b));
    let number = null;
    const neighbors = [p.previousElementSibling, p.nextElementSibling].filter(
      (n) => n && intersects(rect(n)),
    );
    for (const block of [p, ...neighbors]) {
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const n = walker.currentNode;
        if (n.parentElement.closest("math") || !n.data.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        for (const b of range.getClientRects()) {
          if (block === p && label && n.data.includes(label)) number = b;
          if (intersects(b)) issues.push(block === p ? "prose" : "neighbor");
        }
      }
    }
    for (const other of p.querySelectorAll("math")) {
      if (
        other !== m &&
        [...other.querySelectorAll("mi,mo,mn,mtext")].some((n) =>
          intersects(rect(n)),
        )
      )
        issues.push("adjacent-math");
    }
    if (
      label &&
      (!number ||
        number.left < 0 ||
        number.right > innerWidth + 1 ||
        Math.abs(
          (number.top + number.bottom - rect(m).top - rect(m).bottom) / 2,
        ) >
          (16 * percent) / 100)
    )
      issues.push("number");
    for (const row of m.querySelectorAll("mtr")) {
      const cells = [...row.children].map(rect);
      if (cells.some((b, j) => j && overlap(b, cells[j - 1])))
        issues.push("cells");
    }
    for (const table of m.querySelectorAll("mtable")) {
      const lines = [...table.children].map(rect);
      if (lines.some((b, j) => j && overlap(b, lines[j - 1])))
        issues.push("rows");
    }
    for (const s of m.querySelectorAll("msubsup,mmultiscripts")) {
      const parts = [...s.children];
      for (let j = 1; j < parts.length - 1; ) {
        if (parts[j].localName === "mprescripts") {
          j++;
          continue;
        }
        if (overlap(rect(parts[j]), rect(parts[j + 1]))) issues.push("scripts");
        j += 2;
      }
    }
    return {
      book,
      index,
      story,
      difference,
      width: innerWidth,
      percent,
      px: getComputedStyle(m).fontSize,
      height: round(rect(m).height),
      tokens: tokens.length,
      left: round(left),
      right: round(right),
      lo: round(lo),
      hi: round(hi),
      travel,
      label,
      numberX: number ? round(number.left) : "",
      issues: [...new Set(issues)].join("|") || "ok",
    };
  });
  style.remove();
  return result;
}
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const all = [];
  try {
    const page = await browser.newPage({ javaScriptEnabled: false });
    await page.route(/^https?:/, (r) => r.abort());
    for (const engine of ["js", "go"]) {
      const files = new Map();
      for (const r of index) {
        const key = path.join(dir, r.book + "-" + engine, r[engine + "_file"]);
        if (!files.has(key)) files.set(key, []);
        files.get(key).push(r);
      }
      for (const [file, rows] of files) {
        await page.goto(pathToFileURL(path.resolve(file)).href);
        for (const width of [320, 390, 768]) {
          await page.setViewportSize({ width, height: 720 });
          for (const percent of [100, 150, 200]) {
            const values = await page.evaluate(measure, { rows, percent });
            all.push(...values.map((v) => ({ engine, ...v })));
          }
        }
      }
    }
    const columns = Object.keys(all[0]);
    fs.writeFileSync(
      path.join(out, "results.csv"),
      [columns, ...all.map((r) => columns.map((c) => r[c]))]
        .map((a) => a.join(","))
        .join("\n") + "\n",
    );
    console.log(
      all.length,
      all.filter((r) => r.difference).length,
      all.filter((r) => r.issues !== "ok").length,
    );
  } finally {
    await browser.close();
  }
})();
