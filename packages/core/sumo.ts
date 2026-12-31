import { dist, validate, type Item, type Project, type Pt } from "./model.ts";
import { movements, sides } from "./signals.ts";
import { groupLayers } from "./drawing.ts";

export type Source = {
  entry: string;
  archive: string;
  meters: number;
  links: { itemId: string; edge: string; speed: number }[];
};
export function validateSource(p: Project) {
  const s = p.sumo!;
  const roads = new Set(
    p.items.filter((i) => i.kind === "road").map((i) => i.id),
  );
  const edges = new Set<string>();
  if (
    !s ||
    typeof s.entry !== "string" ||
    !s.entry.endsWith(".sumocfg") ||
    typeof s.archive !== "string" ||
    s.archive.length > 33554432 ||
    !s.archive.startsWith("UEsD") ||
    !/^[A-Za-z0-9+/]+=*$/.test(s.archive) ||
    !(Number.isFinite(s.meters) && s.meters > 0) ||
    !Array.isArray(s.links) ||
    s.links.some((l) => {
      if (
        !l ||
        !roads.delete(l.itemId) ||
        typeof l.edge !== "string" ||
        !l.edge ||
        edges.has(l.edge) ||
        !Number.isFinite(l.speed) ||
        l.speed <= 0
      )
        return true;
      edges.add(l.edge);
      return false;
    })
  )
    throw Error("SUMO 原件或道路映射无效");
}
export type Settings = {
  replay?: boolean;
  seed: number;
  warm: number;
  span: number;
  clear: number;
  step: number;
};
export const defaults: Settings = {
  seed: 42,
  warm: 0,
  span: 120,
  clear: 60,
  step: 1,
};
export function checkSettings({ seed, warm, span, clear, step }: Settings) {
  if (
    ![seed, warm, span, clear].every((v) => Number.isInteger(v) && v >= 0) ||
    seed >= 2 ** 31 ||
    !span ||
    warm + span + clear > 86400 ||
    ![1, 0.5, 0.2, 0.1].includes(step) ||
    (warm + span + clear) / step > 100000
  )
    throw Error("检查整数秒、种子与步长，评价须大于零，最多 24 小时、10 万步");
}
export const roadsOf = (p: Project) =>
  groupLayers(p).flatMap(({ layer, items }) =>
    layer.hidden ? [] : items.filter((i) => i.kind === "road" && !i.hidden),
  );
import { meetings } from "./links.ts";
import { graph } from "./topology.ts";
export const explicit = (p: Project) =>
  !!(
    p.topology.roads.length ||
    p.topology.crossings.length ||
    p.topology.bans.length
  );
export function canvasRoads(p: Project) {
  const g = graph(p);
  return roadsOf(p).flatMap((r) =>
    g
      .filter((x) => x.road === r)
      .map((s) => ({
        ...r,
        points: s.points,
        segment: s,
        direction: explicit(p) ? s.direction : r.direction,
      })),
  );
}
export type RoadSpec = {
  direction: Exclude<Item["direction"], undefined | "none">;
  speed: number;
};
export function roadDefaults(p: Project) {
  const speed = new Map(p.sumo?.links.map((l) => [l.itemId, l.speed]));
  return canvasRoads(p).map((i) => ({
    direction:
      i.direction === "reverse" || i.direction === "bidirectional"
        ? i.direction
        : ("forward" as const),
    speed: speed.get(i.id) ?? 50,
  }));
}
type Edge = {
  id: string;
  itemId: string;
  from: string;
  to: string;
  lanes: number;
  shape: string;
  speed: number;
};
type Signal = {
  offset: number;
  links: Record<string, string>;
  phases: { green: number; yellow: number; red: number; moves: string[] }[];
};
const xy = (a: Pt) => a.x + "," + a.y;
const xml = (name: string, rows: string[]) =>
  "<" + name + ">\n  " + rows.join("\n  ") + "\n</" + name + ">\n";
export function generate(
  p: Project,
  meters: number,
  specs: RoadSpec[],
  routes: string,
  settings: Settings,
) {
  validate(p);
  checkSettings(settings);
  if (!Number.isFinite(meters) || meters <= 0)
    throw Error("请先标定每画布像素对应的米数");
  const roads = canvasRoads(p),
    strict = explicit(p);
  if (strict && p.topology.crossings.some((c) => c.kind === "pending"))
    throw Error("存在暂不连接的待确认交点");
  if (strict && p.topology.meters && meters !== p.topology.meters)
    throw Error("标定与路网不一致");
  if (strict) {
    const visible = roadsOf(p);
    for (const [i, a] of visible.entries())
      for (const b of visible.slice(i + 1)) {
        if (
          p.topology.crossings.some(
            (c) =>
              [c.a, c.b].includes(a.id) &&
              [c.a, c.b].includes(b.id) &&
              c.kind === "over",
          )
        )
          continue;
        const hits = meetings(a, b).filter((x) => x.gap < 1e-7);
        if (!hits.length) continue;
        const nodesAt = (id: string, point: Pt) =>
          roads
            .filter((r) => r.id === id)
            .flatMap((r) => [
              ...(dist(r.points[0], point) < 1e-7 ? [r.segment.from] : []),
              ...(dist(r.points.at(-1)!, point) < 1e-7 ? [r.segment.to] : []),
            ]);
        if (
          hits.some(
            (h) =>
              !nodesAt(a.id, h.point).some((n) =>
                nodesAt(b.id, h.point).includes(n),
              ),
          )
        )
          throw Error(
            a.name + " 与 " + b.name + " 存在未确认交点，请明确连接或跨越",
          );
      }
  }
  const identities = new Map<string, { node: string; id: string }>();
  const segmentsByEdge = new Map<string, string>();
  if (!roads.length || roads.length > 500 || specs.length !== roads.length)
    throw Error("请选择含 1–500 条可见道路的画布");
  const nodes = new Map<string, { id: string; pos: Pt }>(),
    edges: Edge[] = [];
  function node(pos: Pt, ref: string) {
    const key = strict ? ref : xy(pos);
    if (!nodes.has(key)) nodes.set(key, { id: "N" + nodes.size, pos });
    return nodes.get(key)!.id;
  }
  const coord = (a: Pt) => ({
    x: +(a.x * meters).toFixed(3),
    y: +((p.h - a.y) * meters).toFixed(3),
  });
  roads.forEach((road, k) => {
    const { speed, direction } = specs[k],
      { points, segment } = road;
    const lanes = strict
      ? direction === "reverse"
        ? segment.reverse
        : segment.forward
      : road.lanes;
    if (
      strict &&
      (segment.direction === "none" ||
        direction !== segment.direction ||
        road.smooth)
    )
      throw Error(road.name + " 请确认路段方向并使用折线");
    if (
      strict &&
      direction === "bidirectional" &&
      (!segment.reverse || segment.reverse > 12)
    )
      throw Error(road.name + " 请核对反向车道");
    if (road.recognition)
      throw Error(road.name + " 来自模型，请用实测道路替代或隐藏");
    if (
      !lanes ||
      lanes > 12 ||
      !(speed > 0 && speed <= 200) ||
      !["forward", "reverse", "bidirectional"].includes(direction)
    )
      throw Error(road.name + " 请核对方向、1–12 车道和限速 (0, 200] km/h");
    if (
      points.some((v, i) => i && dist(coord(points[i - 1]), coord(v)) < 0.1) ||
      xy(points[0]) === xy(points.at(-1)!)
    )
      throw Error(road.name + " 存在自环或过短线段，请拆分或检查标定");
    function add(pts: Pt[], suffix: string) {
      const reverse = pts !== points,
        ref = reverse ? segment.to : segment.from,
        dest = reverse ? segment.from : segment.to;
      const edgeId = "E" + (k + 1) + suffix;
      segmentsByEdge.set(edgeId, segment.id);
      identities.set(edgeId, { node: dest, id: segment.id });
      edges.push({
        id: "E" + (k + 1) + suffix,
        itemId: road.id,
        ...(strict ? { segmentId: segment.id } : {}),
        from: node(pts[0], ref),
        to: node(pts.at(-1)!, dest),
        lanes: strict && reverse ? segment.reverse! : lanes!,
        shape: pts.map((a) => xy(coord(a))).join(" "),
        speed: +(speed / 3.6).toFixed(5),
      });
    }
    if (direction !== "reverse") add(points, "");
    if (direction !== "forward")
      add(points.slice().reverse(), direction === "bidirectional" ? "r" : "");
  });
  if (
    !strict &&
    new Set([...nodes.values()].map((n) => xy(coord(n.pos)))).size !==
      nodes.size
  )
    throw Error("标定后节点过近");
  const signals: Record<string, Signal> = {},
    conns: string[] = [],
    pairs = new Set<string>();
  function connect(a: Edge, i: number, b: Edge, j: number, move?: string) {
    if (a.to !== b.from || a.from === b.to) throw Error("连接方向不匹配");
    const source = identities.get(a.id)!;
    if (
      strict &&
      p.topology.bans.some(
        (x) =>
          x.node === source.node &&
          x.in === source.id &&
          x.out === segmentsByEdge.get(b.id),
      )
    ) {
      if (move) throw Error("信号方案与路网禁转冲突，请复核");
      return;
    }
    if (conns.length >= 20000) throw Error("连接超过 2 万条，请拆分路网");
    pairs.add(a.id + " " + b.id);
    conns.push(
      '<connection from="' +
        a.id +
        '" fromLane="' +
        i +
        '" to="' +
        b.id +
        '" toLane="' +
        j +
        '"/>',
    );
    if (move) signals[a.to].links[[a.id, i, b.id, j].join(" ")] = move;
  }
  for (const plan of p.plans) {
    const marker = p.items.find((i) => i.id === plan.junctionId)!;
    if (marker.hidden || p.layers.find((l) => l.id === marker.layerId)?.hidden)
      continue;
    const center = marker.points[0],
      matches = [...nodes.values()].filter((x) => xy(x.pos) === xy(center)),
      n = matches.length === 1 ? matches[0].id : undefined;
    if (
      strict &&
      plan.arms.some(
        (arm) => roads.filter((r) => r.id === arm.roadId).length > 1,
      )
    )
      throw Error(marker.name + " 方案关联多段道路，请先明确进口");
    if (marker.recognition)
      throw Error(marker.name + " 来自模型，请先用实测路口替代");
    if (!n || signals[n])
      throw Error(marker.name + " 请将一个信号路口精确放在道路公共端点");
    const inbound = edges.filter((e) => e.to === n),
      outbound = edges.filter((e) => e.from === n);
    const arms = plan.arms.map(({ lanes, roadId }, i) => {
      if (!lanes.length) return;
      const a = inbound.find((e) => e.itemId === roadId),
        b = outbound.find((e) => e.itemId === roadId);
      if (!a || !b || a.lanes !== lanes.length)
        throw Error(
          marker.name +
            " " +
            sides[i] +
            "进口需关联对应的双向道路，且车道数一致",
        );
      const pts = roads.find((r) => r.id === roadId)!.points;
      const v = xy(pts[0]) === xy(center) ? pts[1] : pts.at(-2)!;
      const dx = v.x - center.x,
        dy = v.y - center.y;
      if ([-dy, dx, dy, -dx][i] <= (i % 2 ? Math.abs(dy) : Math.abs(dx)))
        throw Error(marker.name + " " + sides[i] + "进口方位不符");
      return { a, b };
    });
    const count = arms.filter(Boolean).length;
    if (inbound.length !== count || outbound.length !== count)
      throw Error(marker.name + " 的连接数与方案不符");
    signals[n] = {
      offset: plan.offset ?? 0,
      links: {},
      phases: plan.phases.map(({ green, yellow, red, moves }) => ({
        green,
        yellow,
        red,
        moves,
      })),
    };
    for (const m of movements(plan.arms)) {
      const { a } = arms[m.side]!,
        { b } = arms[m.to]!;
      if (m.lanes.length > b.lanes) throw Error(m.id + " 出口车道不足");
      m.lanes.forEach((l, k) =>
        connect(
          a,
          a.lanes - 1 - l,
          b,
          m.turn === 0
            ? b.lanes - 1 - k
            : m.turn === 2
              ? m.lanes.length - 1 - k
              : Math.min(a.lanes - 1 - l, b.lanes - 1 - k),
          m.id,
        ),
      );
    }
  }
  for (const a of edges)
    if (!signals[a.to])
      for (const b of edges) {
        if (a.to === b.from && a.from !== b.to)
          for (let i = 0; i < Math.min(a.lanes, b.lanes); i++)
            connect(a, i, b, i);
      }
  const ids = new Set(edges.map((e) => e.id)),
    paths = routes
      .trim()
      .split(/\r?\n/)
      .map((line, k) => {
        const [interval, ...path] = line.trim().split(/\s+/);
        if (
          !Number.isInteger(+interval) ||
          +interval <= 0 ||
          !path.length ||
          path.some((id) => !ids.has(id))
        )
          throw Error(
            "第 " + (k + 1) + " 行需填写正整数发车间隔和有效道路编号",
          );
        for (let j = 1; j < path.length; j++)
          if (!pairs.has(path[j - 1] + " " + path[j]))
            throw Error(
              path[j - 1] +
                " → " +
                path[j] +
                " 没有可用连接，请检查方向与公共端点",
            );
        return { interval: +interval, path };
      });
  const end = settings.warm + settings.span;
  if (paths.reduce((n, p) => n + Math.ceil(end / p.interval), 0) > 50000)
    throw Error("最多生成 5 万辆车");
  const job = { ...settings, mode: "canvas", meters, signals, edges, paths };
  const files = {
    "run.json": JSON.stringify(job, null, 2),
    "n.nod.xml": xml(
      "nodes",
      [...nodes.values()].map(
        ({ id, pos }) =>
          '<node id="' +
          id +
          '" x="' +
          coord(pos).x +
          '" y="' +
          coord(pos).y +
          '" type="' +
          (signals[id] ? "traffic_light" : "priority") +
          '"/>',
      ),
    ),
    "e.edg.xml": xml(
      "edges",
      edges.map(
        (e) =>
          '<edge id="' +
          e.id +
          '" from="' +
          e.from +
          '" to="' +
          e.to +
          '" numLanes="' +
          e.lanes +
          '" speed="' +
          e.speed +
          '" shape="' +
          e.shape +
          '"/>',
      ),
    ),
    "c.con.xml": xml("connections", conns),
    "routes0.xml": xml(
      "routes",
      paths.map(
        ({ interval, path }, k) =>
          '<flow id="flow' +
          k +
          '" begin="0" end="' +
          end +
          '" period="' +
          interval +
          '"><route edges="' +
          path.join(" ") +
          '"/></flow>',
      ),
    ),
  };
  return { files, edges, signals, conns, paths, nodes: nodes.size };
}
