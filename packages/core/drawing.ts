import {
  dist,
  mix,
  type Pt,
  type Item,
  type Project,
  type Layer,
} from "./model.ts";

export const writable = (l: Layer | Item) => !l.hidden && !l.locked;
export function groupLayers(p: Project) {
  const groups = new Map(p.layers.map((l) => [l.id, [] as Item[]]));
  for (const i of p.items) groups.get(i.layerId)!.push(i);
  return p.layers.map((layer) => ({ layer, items: groups.get(layer.id)! }));
}
export function editable(p: Project) {
  return groupLayers(p).flatMap(({ layer, items }) =>
    writable(layer) ? items.filter(writable) : [],
  );
}
export function sheetContent(p: Project) {
  const visible = groupLayers(p).flatMap(({ layer, items }) =>
    layer.hidden ? [] : items.filter((i) => !i.hidden),
  );
  const plans = new Map(p.plans.map((plan) => [plan.junctionId, plan]));
  return {
    roads: visible.some((i) => i.kind === "road" && !i.color),
    junctions: visible.flatMap((i) => {
      const plan = plans.get(i.id);
      return plan ? [{ name: i.name, plan }] : [];
    }),
  };
}
export function reorder(p: Project, id: string, step: 1 | -1) {
  const layers = p.layers.slice(),
    j = layers.findIndex((l) => l.id === id);
  if (j < 0 || !layers[j + step]) return p;
  [layers[j], layers[j + step]] = [layers[j + step], layers[j]];
  return { ...p, layers };
}
export type Batch = Partial<
  Pick<
    Item,
    | "volume"
    | "capacity"
    | "lanes"
    | "direction"
    | "width"
    | "smooth"
    | "color"
    | "layerId"
  >
>;
export function editBatch(p: Project, ids: string[], patch: Batch) {
  if (
    patch.layerId !== undefined &&
    !p.layers.some((l) => l.id === patch.layerId && writable(l))
  )
    throw Error("请选择可编辑图层");
  const selected = new Set(ids);
  const targets = new Set(editable(p).filter((i) => selected.has(i.id)));
  const { layerId, ...road } = patch;
  let changed = 0;
  const items = p.items.map((i) => {
    if (!targets.has(i)) return i;
    const delta: Batch = i.kind === "road" ? { ...road } : {};
    if (layerId !== undefined) delta.layerId = layerId;
    if (!(Object.keys(delta) as (keyof Batch)[]).some((k) => delta[k] !== i[k]))
      return i;
    changed++;
    return { ...i, ...delta };
  });
  return { project: changed ? { ...p, items } : p, changed };
}

export const snapDefaults = {
  node: true,
  mid: true,
  edge: true,
  grid: false,
  spacing: 20,
  radius: 9,
};
export type SnapOptions = typeof snapDefaults;
export type Match = {
  point: Pt;
  kind: "端点" | "节点" | "路口" | "中点" | "线段" | "网格";
};
type Candidate = {
  a: Pt;
  b?: Pt;
  kind: Match["kind"];
  id: string;
  index: number;
};
// Index once in document coordinates. Long diagonals use a bounded overflow list.
export function snapIndex(p: Project) {
  const unit = Math.max(p.w, p.h) / 48;
  const cells = new Map<number, Candidate[]>(),
    overflow: Candidate[] = [];
  const bin = (n: number) => Math.min(48, Math.max(0, Math.floor(n / unit)));
  function insert(c: Candidate) {
    const { a, b = a } = c,
      x = bin(Math.min(a.x, b.x)),
      y = bin(Math.min(a.y, b.y)),
      X = bin(Math.max(a.x, b.x)),
      Y = bin(Math.max(a.y, b.y));
    if ((X - x + 1) * (Y - y + 1) > 80) {
      overflow.push(c);
      return;
    }
    for (let i = x; i <= X; i++)
      for (let j = y; j <= Y; j++) {
        const k = i * 49 + j;
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k)!.push(c);
      }
  }
  for (const { layer, items } of groupLayers(p)) {
    if (layer.hidden) continue;
    for (const i of items) {
      if (i.hidden || i.kind === "label") continue;
      const pts = i.points;
      pts.forEach((a, index) => {
        insert({
          a,
          index,
          id: i.id,
          kind:
            i.kind === "junction"
              ? "路口"
              : index === 0 || index === pts.length - 1
                ? "端点"
                : "节点",
        });
        if (index && (!i.smooth || pts.length === 2))
          insert({ a: pts[index - 1], b: a, index, id: i.id, kind: "线段" });
      });
    }
  }
  return (
    q: Pt,
    scale: number,
    opts: SnapOptions,
    skip?: { id: string; index: number },
  ): Match | undefined => {
    const radius = opts.radius / scale;
    let best: Match | undefined,
      priority = 4,
      distance = Infinity;
    function consider(point: Pt, kind: Match["kind"], rank: number) {
      if (
        rank > priority ||
        point.x < 0 ||
        point.y < 0 ||
        point.x > p.w ||
        point.y > p.h
      )
        return;
      const d = dist(q, point);
      if (d <= radius && (rank < priority || d < distance)) {
        priority = rank;
        distance = d;
        best = { point, kind };
      }
    }
    function inspect(c: Candidate) {
      const { a, b, index, id } = c;
      if (
        skip?.id === id &&
        (skip.index === index || (b && skip.index === index - 1))
      )
        return;
      if (!b) {
        if (opts.node) consider(a, c.kind, 0);
        return;
      }
      if (opts.mid) consider(mix(a, b), "中点", 1);
      if (opts.edge && priority >= 2) {
        const dx = b.x - a.x,
          dy = b.y - a.y,
          den = dx * dx + dy * dy;
        if (!den) return;
        const t = ((q.x - a.x) * dx + (q.y - a.y) * dy) / den;
        if (t > 0 && t < 1) consider(mix(a, b, t), "线段", 2);
      }
    }
    for (let x = bin(q.x - radius); x <= bin(q.x + radius); x++)
      for (let y = bin(q.y - radius); y <= bin(q.y + radius); y++)
        cells.get(x * 49 + y)?.forEach(inspect);
    overflow.forEach(inspect);
    if (opts.grid) {
      const round = (v: number) => Math.round(v / opts.spacing) * opts.spacing;
      consider({ x: round(q.x), y: round(q.y) }, "网格", 3);
    }
    return best;
  };
}
