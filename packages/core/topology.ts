import type { Project, Item, Pt } from "./model.ts";
export type Segment = {
  id: string;
  from: string;
  to: string;
  end: number;
  direction: NonNullable<Item["direction"]>;
  forward: number | null;
  reverse: number | null;
};
export type Topology = {
  labels?: { node: string; name: string }[];
  roads: { roadId: string; segments: Segment[] }[];
  bans: { node: string; in: string; out: string }[];
  crossings: { a: string; b: string; kind: "over" | "pending" }[];
  meters?: number;
};
export const emptyTopology = (): Topology => ({
  roads: [],
  bans: [],
  crossings: [],
});
export function segments(p: Project, r: Item): Segment[] {
  return (
    p.topology?.roads.find((x) => x.roadId === r.id)?.segments ?? [
      {
        id: "s:" + r.id,
        from: "a:" + r.id,
        to: "b:" + r.id,
        end: r.points.length - 1,
        direction: "none",
        forward: null,
        reverse: null,
      },
    ]
  );
}
export function graph(p: Project) {
  return p.items
    .filter((i) => i.kind === "road")
    .flatMap((road) => {
      const ss = segments(p, road);
      return ss.map((s, i) => ({
        ...s,
        road,
        points: road.points.slice(ss[i - 1]?.end ?? 0, s.end + 1),
      }));
    });
}
export function checkTopology(p: Project) {
  const t = p.topology;
  const fail = (): never => {
    throw Error("路网引用无效，请检查路段、节点、方向、车道或重复转向");
  };
  if (
    !t ||
    (t.labels !== undefined && !Array.isArray(t.labels)) ||
    ![t.roads, t.bans, t.crossings].every(Array.isArray) ||
    (t.meters !== undefined && (!Number.isFinite(t.meters) || t.meters <= 0))
  )
    fail();
  const roads = new Set(
      p.items.filter((i) => i.kind === "road").map((i) => i.id),
    ),
    seen = new Set<string>(),
    nodes = new Map<string, Pt>(),
    ids = new Set<string>();
  const key = (s: string) => typeof s === "string" && s.trim();
  for (const r of t.roads) {
    if (
      !r ||
      !roads.has(r.roadId) ||
      seen.has(r.roadId) ||
      !Array.isArray(r.segments) ||
      !r.segments.length
    )
      fail();
    seen.add(r.roadId);
    for (const s of r.segments) if (!s || !Number.isInteger(s.end)) fail();
  }
  for (const i of p.items.filter((i) => i.kind === "road")) {
    let last = 0,
      prev = "";
    for (const s of segments(p, i)) {
      if (
        !key(s.id) ||
        ids.has(s.id) ||
        !key(s.from) ||
        !key(s.to) ||
        s.from === s.to ||
        s.end <= last ||
        s.end >= i.points.length ||
        (prev && prev !== s.from) ||
        !["none", "forward", "reverse", "bidirectional"].includes(
          s.direction,
        ) ||
        ![s.forward, s.reverse].every(
          (l) => l === null || (Number.isInteger(l) && l > 0),
        )
      )
        fail();
      ids.add(s.id);
      for (const [id, pt] of [
        [s.from, i.points[last]],
        [s.to, i.points[s.end]],
      ] as const) {
        const old = nodes.get(id);
        if (old && (old.x !== pt.x || old.y !== pt.y)) fail();
        nodes.set(id, pt);
      }
      prev = s.to;
      last = s.end;
    }
    if (last !== i.points.length - 1) fail();
  }
  const named = new Set<string>();
  for (const l of t.labels ?? []) {
    if (
      !l ||
      !nodes.has(l.node) ||
      named.has(l.node) ||
      typeof l.name !== "string" ||
      !l.name.trim()
    )
      fail();
    named.add(l.node);
  }
  const g = new Map(graph(p).map((s) => [s.id, s]));
  const pairs = new Set<string>();
  for (const b of t.bans) {
    if (
      !b ||
      b.in === b.out ||
      ![b.in, b.out].every((id) => {
        const s = g.get(id);
        return s && (s.from === b.node || s.to === b.node);
      })
    )
      fail();
    const k = JSON.stringify([b.node, b.in, b.out]);
    if (pairs.has(k)) fail();
    pairs.add(k);
  }
  for (const c of t.crossings) {
    if (
      !c ||
      c.a === c.b ||
      !roads.has(c.a) ||
      !roads.has(c.b) ||
      !["pending", "over"].includes(c.kind)
    )
      fail();
    const ends = new Set(
      [...g.values()]
        .filter((x) => x.road.id === c.a)
        .flatMap((s) => [s.from, s.to]),
    );
    if (
      [...g.values()].some(
        (x) => x.road.id === c.b && (ends.has(x.from) || ends.has(x.to)),
      )
    )
      fail();
    const k = JSON.stringify([c.a, c.b].sort());
    if (pairs.has(k)) fail();
    pairs.add(k);
  }
}
