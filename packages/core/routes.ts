import { dist, ratio, type Project, type Item } from "./model.ts";
import { editable } from "./drawing.ts";
import { graph, type Segment } from "./topology.ts";
import { meetings, touches, tag } from "./links.ts";
type Edge = ReturnType<typeof graph>[number];
export const permits = (s: Segment, from: string) =>
  s.direction === "bidirectional" ||
  s.direction === (from === s.from ? "forward" : "reverse");
const other = (s: Segment, n: string) => (s.from === n ? s.to : s.from);
export function banned(p: Project, node: string, a: string, b: string) {
  return p.topology.bans.some(
    (x) => x.node === node && x.in === a && x.out === b,
  );
}
export function scope(p: Project) {
  const allowed = new Set(editable(p).map((i) => i.id));
  return graph(p).filter((s) => allowed.has(s.road.id));
}
export function describe(s: Edge) {
  return (
    s.road.name +
    "〔" +
    s.points[0].x.toFixed(0) +
    "," +
    s.points[0].y.toFixed(0) +
    " → " +
    s.points.at(-1)!.x.toFixed(0) +
    "," +
    s.points.at(-1)!.y.toFixed(0) +
    "〕"
  );
}
function turn(a: Edge, b: Edge, n: string) {
  const vector = (e: Edge) => {
    const pts = e.from === n ? e.points : e.points.slice().reverse();
    return { x: pts[1].x - pts[0].x, y: pts[1].y - pts[0].y };
  };
  const u = vector(a),
    v = vector(b),
    angle = Math.atan2(u.y * v.x - u.x * v.y, -u.x * v.x - u.y * v.y);
  return Math.abs(angle) < Math.PI / 6 ? "直行" : angle > 0 ? "右转" : "左转";
}
type Finding = {
  level: "错误" | "警告" | "提示";
  code: string;
  basis: string;
  refs: string[];
};
export function diagnose(p: Project) {
  const list = scope(p),
    roads = [...new Set(list.map((s) => s.road))],
    out: Finding[] = [];
  function add(
    level: Finding["level"],
    code: string,
    basis: string,
    ...items: Item[]
  ) {
    out.push({
      level,
      code,
      basis,
      refs: [...new Set(items.map((i) => i.id))],
    });
  }
  const incident = new Map<string, Edge[]>();
  for (const s of list) {
    for (const n of [s.from, s.to]) {
      if (!incident.has(n)) incident.set(n, []);
      incident.get(n)!.push(s);
    }
    const length = s.points
      .slice(1)
      .reduce((sum, b, i) => sum + dist(s.points[i], b), 0);
    if (length < 5)
      add(
        length ? "警告" : "错误",
        "短段",
        describe(s) + " 长 " + length.toFixed(2) + " px",
        s.road,
      );
    if (s.road.smooth)
      add("提示", "曲线待核对", describe(s) + " 曲线不参与交点查找", s.road);
    if (s.direction === "none")
      add("提示", "方向待确认", describe(s) + " 未声明通行方向", s.road);
    else if (
      (s.direction !== "forward" && !s.reverse) ||
      (s.direction !== "reverse" && !s.forward)
    )
      add("警告", "车道缺项", describe(s) + " 缺少分方向车道数", s.road);
  }
  for (const [n, g] of incident) {
    if (g.length === 1) {
      if (!tag(p, n))
        add(
          "提示",
          "疑似断头路",
          describe(g[0]) +
            (g[0].from === n ? " 起点" : " 终点") +
            " 独立，可能是出入口",
          g[0].road,
        );
      continue;
    }
    for (const a of g) {
      if (!permits(a, other(a, n))) continue;
      const exits = g.filter((b) => a !== b && permits(b, n));
      if (!exits.length && !g.some((s) => s.direction === "none"))
        add(
          "警告",
          "方向阻断",
          describe(a) + " 进入后无已知出口",
          ...g.map((x) => x.road),
        );
      else if (exits.length && exits.every((b) => banned(p, n, a.id, b.id)))
        add(
          "警告",
          "转向阻断",
          describe(a) + " 可用出口均被禁转",
          ...g.map((x) => x.road),
        );
      for (const b of exits) {
        const x = a.to === n ? a.forward : a.reverse,
          y = b.from === n ? b.forward : b.reverse;
        if (x && y && x !== y && !banned(p, n, a.id, b.id))
          add(
            "提示",
            "车道变化",
            describe(a) + " → " + describe(b) + " " + x + " → " + y + " 车道",
            a.road,
            b.road,
          );
      }
    }
  }
  for (const [i, a] of roads.entries()) {
    const v = ratio(a, p);
    if (v === null) add("提示", "断面缺项", a.name + " 缺少交通量或车道数", a);
    else if (v >= 1)
      add(
        "警告",
        "V/C 复核",
        a.name + " V/C = " + v.toFixed(2) + "，不能据此认定现场拥堵",
        a,
      );
    for (const b of roads.slice(i + 1)) {
      if (
        a.points.length === b.points.length &&
        [b.points, b.points.slice().reverse()].some((pts) =>
          pts.every((pt, k) => !dist(pt, a.points[k])),
        )
      )
        add("警告", "重复线段", a.name + " 与 " + b.name + " 控制点重合", a, b);
      if (a.smooth || b.smooth) continue;
      const c = p.topology.crossings.find(
        (c) => [c.a, c.b].includes(a.id) && [c.a, c.b].includes(b.id),
      );
      if (c?.kind === "over") continue;
      const matches = meetings(a, b);
      for (const hit of matches) {
        const confirmed = list.some(
          (x) =>
            x.road === a &&
            [x.from, x.to].some(
              (n, j) =>
                dist(x.points[j ? -1 + x.points.length : 0], hit.point) <
                  1e-6 && incident.get(n)?.some((s) => s.road === b),
            ),
        );
        if (!confirmed) {
          add(
            "警告",
            hit.gap ? "端点缝隙" : "待确认交点",
            a.name +
              " / " +
              b.name +
              " 相距 " +
              hit.gap.toFixed(1) +
              " px，仅为图面依据",
            a,
            b,
          );
          break;
        }
      }
    }
  }
  const unseen = new Set(list),
    groups: Item[][] = [];
  while (unseen.size) {
    const group = new Set<Item>(),
      queue = [unseen.values().next().value!];
    while (queue.length) {
      const a = queue.pop()!;
      if (!unseen.delete(a)) continue;
      group.add(a.road);
      for (const n of [a.from, a.to])
        queue.push(...incident.get(n)!.filter((x) => unseen.has(x)));
    }
    groups.push([...group]);
  }
  if (groups.length > 1)
    for (const g of groups)
      add(
        "提示",
        "孤立子网",
        "可编辑范围内独立分量，含 " + g.length + " 条道路",
        ...g,
      );
  for (const plan of p.plans) {
    const j = editable(p).find((i) => i.id === plan.junctionId);
    if (!j) continue;
    for (const [k, a] of plan.arms.entries())
      if (a.lanes.length) {
        const r = roads.find((i) => i.id === a.roadId);
        if (
          !r ||
          !list.some(
            (s) =>
              s.road === r &&
              [s.points[0], s.points.at(-1)!].some(
                (pt) => !dist(j.points[0], pt),
              ),
          )
        )
          add(
            "警告",
            "方案关联",
            j.name + " " + "北东南西"[k] + "进口未关联可核对的端点",
            j,
            ...(r ? [r] : []),
          );
      }
  }
  return out;
}
export function route(p: Project, start: string, end: string) {
  const list = scope(p),
    seen = new Set<string>(),
    blocks = new Set<string>(),
    refs = new Set<string>();
  const queue = [{ node: start, path: [] as Edge[], turns: [] as string[] }];
  const known = (n: string) => list.some((s) => touches(s, n));
  if (!known(start) || !known(end))
    return {
      status: "资料不足",
      text: "资料不足 · 起终点尚未确认",
      refs: [],
      path: [],
    };
  for (let k = 0; k < queue.length; k++) {
    const { node, path, turns } = queue[k],
      prev = path.at(-1);
    if (node === end) {
      let cursor = start;
      const ordered = path.map((s) => {
        const points =
          cursor === s.from ? s.points : s.points.slice().reverse();
        cursor = other(s, cursor);
        return describe({ ...s, points });
      });
      const len = path.reduce(
        (sum, s) =>
          sum +
          s.points.slice(1).reduce((v, b, i) => v + dist(s.points[i], b), 0),
        0,
      );
      return {
        status: "可达",
        text:
          "可达 · " +
          (ordered
            .map((name, i) => (i ? turns[i - 1] + " " : "") + name)
            .join(" → ") || "同一节点") +
          (p.topology.meters && !path.some((s) => s.road.smooth)
            ? " · " + (len * p.topology.meters).toFixed(1) + " 米"
            : ""),
        refs: [...new Set(path.map((s) => s.road.id))],
        path: path.map((s) => s.id),
      };
    }
    for (const s of list) {
      if (!touches(s, node) || s === prev) continue;
      refs.add(s.road.id);
      if (!permits(s, node)) {
        blocks.add(
          describe(s) + (s.direction === "none" ? "方向待确认" : "逆行"),
        );
        continue;
      }
      if (prev && banned(p, node, prev.id, s.id)) {
        blocks.add(describe(prev) + " 至 " + describe(s) + " 禁转");
        continue;
      }
      const next = other(s, node),
        key = JSON.stringify([next, s.id]);
      if (seen.has(key)) continue;
      seen.add(key);
      queue.push({
        node: next,
        path: [...path, s],
        turns: prev ? [...turns, turn(prev, s, node)] : [],
      });
    }
  }
  const missing =
    list.length !== graph(p).length ||
    list.some((s) => s.direction === "none" || s.road.smooth) ||
    p.topology.crossings.some((c) => c.kind === "pending") ||
    diagnose(p).some((x) => ["端点缝隙", "待确认交点"].includes(x.code));
  const status = missing ? "资料不足" : "已知不可达";
  return {
    status,
    text:
      status +
      " · " +
      ([...blocks].slice(0, 4).join("；") || "无已确认连接") +
      (missing ? "，请核对方向、交点或不可见范围" : ""),
    refs: [...refs],
    path: [],
  };
}
