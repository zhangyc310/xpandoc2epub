// Browser coordinates are independent of the DOCX matrix oracle.
module.exports = async (page, expected) => {
  const actual = await page.evaluate((expected) => {
    const scenes = [...document.querySelectorAll(".docx-drawing-composite")];
    return expected.map((item, i) => {
      const scene = scenes[item.path[0] === "wgp" ? 0 : 1];
      scene.scrollIntoView({ block: "center" });
      const box = scene.getBoundingClientRect();
      const el = scene.querySelector(
        item.kind === "line" ? "line" : 'rect[fill="' + item.fill + '"]',
      );
      if (!el) return { errors: ["missing"] };
      const m = el.getScreenCTM(),
        v = (k) => parseFloat(el.getAttribute(k)),
        w = v("width"),
        h = v("height");
      const points =
        item.kind === "line"
          ? [
              [v("x1"), v("y1")],
              [v("x2"), v("y2")],
            ]
          : [
              [0, 0],
              [w, 0],
              [w, h],
              [0, h],
            ];
      const quad = points
        .map(([x, y]) => new DOMPoint(x, y).matrixTransform(m))
        .map((p) => [p.x - box.left, p.y - box.top]);
      const errors = [];
      const maxError = Math.max(
        ...quad.flatMap(([x, y], k) => [
          Math.abs(x - box.width * item.corners[k][0]),
          Math.abs(y - box.height * item.corners[k][1]),
        ]),
      );
      if (!Number.isFinite(maxError) || maxError > 1) errors.push("geometry");
      let hit;
      if (item.kind === "line") {
        const token = el.getAttribute("marker-end")?.match(/#([^)]+)/)?.[1];
        if (!token || !document.getElementById(token)) errors.push("arrow");
      } else {
        const x = (item.corners[0][0] + item.corners[2][0]) / 2;
        const y = (item.corners[0][1] + item.corners[2][1]) / 2;
        const stack = document.elementsFromPoint(
          box.left + x * box.width,
          box.top + y * box.height,
        );
        hit = stack
          .filter((e) => e === el || e.localName === "img")
          .map((e) => e.localName);
        if (
          hit[0] !== item.front ||
          !hit.includes("rect") ||
          hit.includes("img") !== item.hasPhoto
        )
          errors.push("stack");
      }
      return { errors, quad, maxError, hit };
    });
  }, expected);
  await page.evaluate(() => scrollTo(0, 0));
  return actual;
};
