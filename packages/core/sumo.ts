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
export type RoadSpec = {
  direction: Exclude<Item["direction"], undefined | "none">;
  speed: number;
};
export function roadDefaults(p: Project) {
  const speed = new Map(p.sumo?.links.map((l) => [l.itemId, l.speed]));
  return roadsOf(p).map((i) => ({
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
  const roads = roadsOf(p);
  if (!roads.length || roads.length > 500 || specs.length !== roads.length)
    throw Error("请选择含 1–500 条可见道路的画布");
  const nodes = new Map<string, { id: string; pos: Pt }>(),
    edges: Edge[] = [];
  function node(pos: Pt) {
    const key = xy(pos);
    if (!nodes.has(key)) nodes.set(key, { id: "N" + nodes.size, pos });
    return nodes.get(key)!.id;
  }
  const coord = (a: Pt) => ({
    x: +(a.x * meters).toFixed(3),
    y: +((p.h - a.y) * meters).toFixed(3),
  });
  roads.forEach((road, k) => {
    const { speed, direction } = specs[k],
      { lanes, points } = road;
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
      edges.push({
        id: "E" + (k + 1) + suffix,
        itemId: road.id,
        from: node(pts[0]),
        to: node(pts.at(-1)!),
        lanes: lanes!,
        shape: pts.map((a) => xy(coord(a))).join(" "),
        speed: +(speed / 3.6).toFixed(5),
      });
    }
    if (direction !== "reverse") add(points, "");
    if (direction !== "forward")
      add(points.slice().reverse(), direction === "bidirectional" ? "r" : "");
  });
  if (
    new Set([...nodes.values()].map((n) => xy(coord(n.pos)))).size !==
    nodes.size
  )
    throw Error("标定后节点过近");
  const signals: Record<string, Signal> = {},
    conns: string[] = [],
    pairs = new Set<string>();
  function connect(a: Edge, i: number, b: Edge, j: number, move?: string) {
    if (a.to !== b.from || a.from === b.to) throw Error("连接方向不匹配");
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
      n = nodes.get(xy(center))?.id;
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
