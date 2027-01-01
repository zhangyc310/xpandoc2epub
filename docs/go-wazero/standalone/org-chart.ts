// Word's simple hierarchy layout, in units of one node height.
// Keep the text fallback for ambiguous, cyclic or excessively large models.
type Edge = { from:string; to:string; order:number };
export function orgChart(names:Map<string,string>, assistants:Set<string>, edges:Edge[]) {
  if (names.size > 64 || edges.length !== names.size - 1) return;
  const children = new Map<string,string[]>();
  const incoming = new Set<string>();
  for (const {from,to} of edges) {
    if (incoming.has(to) || !names.has(from) || !names.has(to)) return;
    incoming.add(to);
    children.set(from, [...(children.get(from) || []), to]);
  }
  const roots = [...names.keys()].filter(id => !incoming.has(id));
  if (roots.length !== 1 || assistants.has(roots[0]!)) return;
  const gap = 0.42, pitch = 1 + gap;
  const nodes: {id:string;x:number;y:number}[] = [];
  const paths: number[][][] = [];
  function place(id:string, left:number, y:number): {width:number;x:number} {
    const list = children.get(id) || [];
    const aides = list.filter(c => assistants.has(c));
    const reports = list.filter(c => !assistants.has(c));
    const top = y + pitch * (1 + aides.length);
    let width = 0;
    const branches = reports.map(child => {
      const branch = place(child, left + width, top);
      width += branch.width + gap;
      return branch.x;
    });
    width = Math.max(2, width - gap);
    if (aides.length) width = Math.max(width, 4 + gap);
    const x = left + width/2;
    nodes.push({id,x,y});
    aides.forEach((child,i) => {
      const ay = y + (i+1)*pitch;
      nodes.push({id:child,x:x-1-gap/2,y:ay});
      paths.push([[x,y+1],[x,ay+0.5],[x-gap/2,ay+0.5]]);
    });
    if (branches.length === 1 && !aides.length && !children.has(reports[0]!)) {
      // Word hangs a sole leaf off the side of its manager.
      const leaf = nodes.find(n => n.id === reports[0])!;
      leaf.x = x + 0.5;
      paths.push([[x-0.8,y+1],[x-0.8,top+0.5],[leaf.x-1,top+0.5]]);

    } else {
      for (const bx of branches) {
        paths.push([[x,y+1],[x,top-gap/2],[bx,top-gap/2],[bx,top]]);
      }
    }
    return {width,x};
  }
  if ([...assistants].some(id => children.has(id))) return;
  place(roots[0]!,0,0);
  if (nodes.length !== names.size) return;
  // Reject irregular trees if hanging leaves would overlap another box.
  for (const [i, node] of nodes.entries()) {
    if (nodes.slice(i+1).some(other => Math.abs(other.y-node.y) < 1 &&
        Math.abs(other.x-node.x) < 2)) return;
  }
  const min = Math.min(...nodes.map(n=>n.x))-1;
  const max = Math.max(...nodes.map(n=>n.x))+1;
  const height = Math.max(...nodes.map(n=>n.y))+1;
  return { nodes, paths, min, max, height, names };
}

export function orgSvg(tree:NonNullable<ReturnType<typeof orgChart>>, w:number, h:number, color:string) {
  const scale = Math.min(w/(tree.max-tree.min), h/tree.height);
  const ax = (v:number) => (w/2+(v-(tree.max+tree.min)/2)*scale).toFixed(3);
  const ay = (v:number) => (h/2+(v-tree.height/2)*scale).toFixed(3);
  const fill = /^#[0-9a-f]{6}$/i.test(color) ? color : '#156082';
  const items = tree.paths.map(points => {
    const d = points.map(([x,y],i) => (i?'L':'M')+ax(x!)+','+ay(y!)).join(' ');
    return '<path d="'+d+'" fill="none" stroke="#0E4B66" stroke-width="1"/>';
  });
  for (const {id,x,y} of tree.nodes) {
    const label = tree.names.get(id)!;
    const size = (scale * Math.min(0.64, 1.78/Array.from(label).length)).toFixed(3);
    const text = label.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    items.push(`<g><rect x="${ax(x-1)}" y="${ay(y)}" width="${(2*scale).toFixed(3)}" height="${scale.toFixed(3)}" fill="${fill}" stroke="white"/><text x="${ax(x)}" y="${ay(y+0.5)}" dy="0.37em" text-anchor="middle" font-family="sans-serif" font-size="${size}" fill="#FFFFFF">${text}</text></g>`);
  }
  return items.join('');
}
