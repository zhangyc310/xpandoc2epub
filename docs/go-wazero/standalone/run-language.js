// Preserve explicit run language before normalization strips reader attributes.
globalThis.runLanguage = function visit(root) {
  let changed = false;
  const stack = [root];
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== "object") continue;
    if (node.t === "Span") {
      const pairs = node.c[0][2];
      const language = pairs.find(([key]) => key === "data-docx-lang")?.[1];
      if (language && /^[a-z]{2,8}(-[a-z0-9]{1,8})*$/i.test(language) &&
          !pairs.some(([key]) => key === "lang")) {
        pairs.push(["lang",language]);
        changed = true;
      }
    }
    for (const child of Object.values(node)) if (child && typeof child === "object") stack.push(child);
  }
  return changed;
};

globalThis.keepRunLanguage = path => {
  const source = decode(readBytes(path));
  if (!source.includes('"data-docx-lang"')) return;
  const doc = JSON.parse(source);
  if (runLanguage(doc.blocks)) writeBytes(path,encode(JSON.stringify(doc)));
};
