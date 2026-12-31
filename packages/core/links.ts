import {
  dist,
  mix,
  uid,
  validate,
  type Item,
  type Project,
  type Pt,
} from "./model.ts";
import { editable } from "./drawing.ts";
import { graph, segments, type Segment } from "./topology.ts";
const stop = (msg: string): never => {
  throw Error(msg);
};
export const touches = (s: Segment, n: string) => s.from === n || s.to === n;
function mutable(p: Project, id: string) {
  const i = editable(p).find((i) => i.id === id && i.kind === "road");
  return i ?? stop("请选择可编辑道路");
}
function store(p: Project, r: Item) {
  let row = p.topology.roads.find((a) => a.roadId === r.id);
  if (!row) {
    row = { roadId: r.id, segments: segments(p, r) };
    p.topology.roads.push(row);
  }
  return row.segments;
}
export function configure(
  p: Project,
  id: string,
  index: number,
  patch: Partial<Pick<Segment, "forward" | "reverse" | "direction">>,
) {
  const q = structuredClone(p),
    r = mutable(q, id),
    ss = store(q, r);
  if (index !== -1 && !ss[index]) stop("路段已变化");
  ss.forEach((s, i) => {
    if (index === -1 || i === index) Object.assign(s, patch);
  });
  return validate(q);
}
export function restrict(p: Project, b: Project["topology"]["bans"][number]) {
  const q = structuredClone(p),
    bs = q.topology.bans;
  for (const s of graph(p))
    if ([b.in, b.out].includes(s.id)) mutable(q, s.road.id);
  const i = bs.findIndex(
    (x) => x.node === b.node && x.in === b.in && x.out === b.out,
  );
  if (i < 0) bs.push(b);
  else bs.splice(i, 1);
  return validate(q);
}
type Hit = { a: number; b: number; point: Pt; gap: number };
const cross = (a: Pt, b: Pt) => a.x * b.y - a.y * b.x;
const sub = (a: Pt, b: Pt) => ({ x: a.x - b.x, y: a.y - b.y });
const eps = 1e-7;
export function meetings(a: Item, b: Item) {
  const hits: Hit[] = [];
  const add = (a: number, b: number, point: Pt, gap = 0) => {
    if (!hits.some((h) => Math.abs(h.a - a) + Math.abs(h.b - b) < eps))
      hits.push({ a, b, point, gap });
  };
  for (let i = 0; i < a.points.length - 1; i++)
    for (let j = 0; j < b.points.length - 1; j++) {
      const x = a.points[i],
        y = b.points[j],
        u = sub(a.points[i + 1], x),
        v = sub(b.points[j + 1], y),
        d = sub(y, x),
        det = cross(u, v);
      if (det) {
        const t = cross(d, v) / det,
          w = cross(d, u) / det;
        if (t >= 0 && t <= 1 && w >= 0 && w <= 1)
          add(i + t, j + w, mix(x, a.points[i + 1], t));
      }
      for (const flip of [false, true]) {
        const [r, s, k, l] = flip
          ? ([b, a, j, i] as const)
          : ([a, b, i, j] as const);
        for (const m of [k, k + 1]) {
          if (m !== 0 && m !== r.points.length - 1) continue;
          const pt = r.points[m],
            start = s.points[l],
            end = s.points[l + 1],
            vec = sub(end, start),
            z = sub(pt, start);
          const f = Math.min(
              1,
              Math.max(
                0,
                (z.x * vec.x + z.y * vec.y) / (vec.x ** 2 + vec.y ** 2 || 1),
              ),
            ),
            foot = mix(start, end, f),
            gap = dist(pt, foot);
          if (gap <= 10) add(flip ? l + f : m, flip ? m : l + f, foot, gap);
        }
      }
    }
  return hits.sort((x, y) => x.gap - y.gap);
}
function anchor(q: Project, r: Item, t: number, pt: Pt) {
  const ss = store(q, r);
  if (Math.abs(t - Math.round(t)) < eps) t = Math.round(t);
  const k = ss.findIndex((s) => s.end >= t),
    s = ss[k];
  if (!s || t < 0) stop("位置已变化");
  if (!t) return s.from;
  if (s.end === t) return s.to;
  if (r.smooth) stop("平滑道路请先核对并关闭平滑再拆分");
  if (!Number.isInteger(t)) {
    t = Math.ceil(t);
    r.points.splice(t, 0, pt);
    ss.slice(k).forEach((x) => x.end++);
  }
  const node = uid(),
    tail = { ...s, id: uid(), from: node };
  for (const b of q.topology.bans)
    if (b.node === s.to) {
      if (b.in === s.id) b.in = tail.id;
      if (b.out === s.id) b.out = tail.id;
    }
  s.to = node;
  s.end = t;
  ss.splice(k + 1, 0, tail);
  return node;
}
export function split(p: Project, id: string, index: number, f = 0.5) {
  const q = structuredClone(p),
    r = mutable(q, id),
    ss = segments(q, r),
    start = ss[index - 1]?.end ?? 0,
    end = ss[index].end;
  if (!(f > 0 && f < 1)) stop("请选择段内位置");
  const t = start + (end - start) * f,
    i = Math.floor(t);
  anchor(q, r, t, mix(r.points[i], r.points[i + 1], t - i));
  return validate(q);
}
export function merge(p: Project, id: string, k: number) {
  const q = structuredClone(p),
    r = mutable(q, id),
    ss = store(q, r),
    s = ss[k],
    b = ss[k + 1];
  if (
    !b ||
    graph(q).filter((x) => touches(x, s.to)).length !== 2 ||
    q.topology.bans.some((x) => x.node === s.to)
  )
    stop("请先解除共用节点或禁转");
  if (tag(q, s.to)) stop("合并前请先清除中间节点名称");
  if (
    s.direction !== b.direction ||
    s.forward !== b.forward ||
    s.reverse !== b.reverse
  )
    stop("相邻段通行属性不同，请先统一");
  for (const x of q.topology.bans) {
    if (x.in === b.id) x.in = s.id;
    if (x.out === b.id) x.out = s.id;
  }
  s.to = b.to;
  s.end = b.end;
  ss.splice(k + 1, 1);
  return validate(q);
}
export function join(
  p: Project,
  id: string,
  other: string,
  kind: "join" | "pending" | "over",
  hit = 0,
) {
  const q = structuredClone(p),
    a = mutable(q, id),
    b = mutable(q, other),
    t = q.topology;
  if (id === other || a.smooth || b.smooth) stop("请选择两条不同的折线道路");
  const candidates = meetings(a, b),
    h = candidates[hit];
  if (!h) stop("没有交点或 10 px 内的端点");
  const pair = (x: string, y: string) =>
    (x === id && y === other) || (x === other && y === id);
  t.crossings = t.crossings.filter((c) => !pair(c.a, c.b));
  if (kind !== "join") {
    if (candidates.filter((x) => x.gap < eps).length > 1)
      stop("多处交叉请先分开绘制");
    const common = segments(q, a)
      .flatMap((s) => [s.from, s.to])
      .find((n) => segments(q, b).some((x) => touches(x, n)));
    if (common) {
      if (
        graph(q).some(
          (s) => touches(s, common) && !editable(q).includes(s.road),
        )
      )
        stop("共用节点涉及受保护道路");
      if (
        graph(q).some(
          (s) => touches(s, common) && ![id, other].includes(s.road.id),
        ) ||
        t.bans.some((x) => x.node === common)
      )
        stop("该节点另有支路或禁转，请先核对");
      const n = uid();
      for (const s of store(q, b)) {
        if (s.from === common) s.from = n;
        if (s.to === common) s.to = n;
      }
    }
    t.crossings.push({ a: id, b: other, kind });
  } else {
    const u = anchor(q, a, h.a, h.point),
      v = anchor(q, b, h.b, h.point);
    if (u === v) stop("此处已连接");
    for (const s of graph(q)) {
      if (!touches(s, u) && !touches(s, v)) continue;
      const r = mutable(q, s.road.id),
        ss = store(q, r),
        k = ss.findIndex((x) => x.id === s.id);
      if ([u, v].includes(s.from)) {
        ss[k].from = u;
        r.points[ss[k - 1]?.end ?? 0] = { ...h.point };
      }
      if ([u, v].includes(s.to)) {
        ss[k].to = u;
        r.points[s.end] = { ...h.point };
      }
    }
    for (const label of t.labels ?? []) if (label.node === v) label.node = u;
    for (const ban of t.bans) if (ban.node === v) ban.node = u;
  }
  return validate(q);
}
export function sharedMove(p: Project, items: Item[]) {
  const changes = new Map<string, Pt>();
  for (const r of items) {
    const old = p.items.find((i) => i.id === r.id)!;
    if (old === r || r.kind !== "road") continue;
    for (const s of segments(p, old)) {
      if (dist(old.points[0], r.points[0]))
        changes.set(segments(p, old)[0].from, r.points[0]);
      if (dist(old.points[s.end], r.points[s.end]))
        changes.set(s.to, r.points[s.end]);
    }
  }
  const affected = new Set<string>();
  for (const [node, pt] of changes) {
    const group = graph(p).filter((s) => touches(s, node));
    if (new Set(group.map((s) => s.road.id)).size < 2) continue;
    for (const s of group) {
      const r = mutable(p, s.road.id),
        k = items.findIndex((x) => x.id === r.id),
        points = items[k].points.slice();
      points[s.to === node ? s.end : s.end - s.points.length + 1] = { ...pt };
      items[k] = { ...items[k], points };
      affected.add(r.id);
    }
  }
  return { project: validate({ ...p, items }), ids: [...affected] };
}
export function nameNode(p: Project, id: string, node: string, name: string) {
  const q = structuredClone(p);
  if (!store(q, mutable(q, id)).some((s) => touches(s, node)))
    stop("请选择本段节点");
  const labels = (q.topology.labels = (q.topology.labels ?? []).filter(
    (l) => l.node !== node,
  ));
  if (name.trim()) labels.push({ node, name: name.trim() });
  return validate(q);
}
export const tag = (p: Project, n: string) =>
  p.topology.labels?.find((l) => l.node === n)?.name;
export function impact(p: Project, q: Project) {
  const changed = q.items.filter(
    (r) =>
      r.kind === "road" &&
      JSON.stringify([r.points, segments(q, r)]) !==
        JSON.stringify([
          p.items.find((x) => x.id === r.id)?.points,
          segments(p, r),
        ]),
  );
  return (
    (changed.map((r) => r.name).join("、") || "关系更新") +
    " · " +
    graph(p).length +
    " → " +
    graph(q).length +
    " 段，禁转 " +
    p.topology.bans.length +
    " → " +
    q.topology.bans.length +
    "。断面流量不拆分，原车道、配时及原件引用保留。" +
    (q.plans.some((a) =>
      a.arms.some((b) => changed.some((r) => r.id === b.roadId)),
    )
      ? "请复核关联进口。"
      : "")
  );
}
