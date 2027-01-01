import { orgChart } from './org-chart';
// Also vendored in the standalone host. XML adapters supply only local document nodes.
export function describeGraph<T>(
  root: T,
  canvas: boolean,
  all: (e: T, k: string) => T[],
  attr: (e: T, k: string) => string | undefined,
  text: (e: T) => string,
) {
  const get = (e: T, k: string, a: string) => {
    const child = all(e, k)[0];
    return child && attr(child, a);
  };
  const names = new Map<string, string>(),
    assistants = new Set<string>();
  const edges: { from: string; to: string; order: number }[] = [];
  const nodes = all(root, canvas ? "wsp" : "pt");
  if (nodes.length > 2048) return;
  let docId: string | undefined;
  for (const n of nodes) {
    const type = attr(n, "type");
    const id = canvas ? get(n, "cNvPr", "id") : attr(n, "modelId");
    if (!id) return;
    if (canvas && all(n, "cNvCnPr").length) {
      let from = get(n, "stCxn", "id"),
        to = get(n, "endCxn", "id");
      const arrow = (k: string) =>
        ["triangle", "arrow", "stealth"].includes(get(n, k, "type") || "");
      if (!from || !to || arrow("headEnd") === arrow("tailEnd")) return;
      if (arrow("headEnd")) [from, to] = [to, from];
      edges.push({ from, to, order: edges.length });
      continue;
    }
    if (!canvas && type === "doc") {
      docId = id;
      continue;
    }
    if (!canvas && type && type !== "node" && type !== "asst") continue;
    const label = all(n, "t")
      .filter((t) => !all(t, "t").length)
      .map(text)
      .join("")
      .trim();
    if (!label || names.has(id)) return;
    names.set(id, label);
    if (type === "asst") assistants.add(id);
  }
  if (!canvas) {
    for (const c of all(root, "cxn")) {
      if ((attr(c, "type") || "parOf") !== "parOf") continue;
      const from = attr(c, "srcId"),
        to = attr(c, "destId");
      if (!from || !to) return;
      if (from !== docId)
        edges.push({ from, to, order: Number(attr(c, "srcOrd") || 0) });
    }
    const parents = new Map(edges.map((e) => [e.to, e.from]));
    const depth = (id: string) => {
      let i = 0;
      while (parents.has(id) && i < 64) {
        id = parents.get(id)!;
        i++;
      }
      return i;
    };
    edges.sort((a, b) => depth(a.from) - depth(b.from) || a.order - b.order);
  }
  if (!edges.length || edges.length > 4096) return;
  const labels = [...names.values()];
  if (new Set(labels).size !== labels.length) return;
  const used = new Set<string>(),
    lines: string[] = [];
  let length = 0;
  for (const { from, to } of edges) {
    if (!names.has(from) || !names.has(to)) return;
    used.add(from);
    used.add(to);
    const verb = canvas ? "指向" : assistants.has(to) ? "的助理是" : "下设";
    const line = names.get(from) + " " + verb + " " + names.get(to);
    length += line.length;
    if (length > 32000) return;
    lines.push(line);
  }
  if (used.size !== names.size) return;
  const org = !canvas && all(root,'prSet').some(p => attr(p,'loTypeId')?.endsWith('/orgChart1'))
    ? orgChart(names, assistants, edges) : undefined;
  const ordinary = [...names].filter(([id]) => !assistants.has(id)).map(([,label]) => label);
  return { org, ordinary,
    labels,
    title: canvas ? "流程连接" : "节点层级",
    description: lines.join("；"),
  };
}
