import type { Project } from "./model.ts";

export const sides = ["北", "东", "南", "西"];
export const turns = ["左转", "直行", "右转"];
export type Arm = { roadId: string | null; lanes: number[][] };
export type Phase = {
  id: string;
  name: string;
  green: number;
  yellow: number;
  red: number;
  moves: string[];
};
export type Plan = {
  offset?: number;
  junctionId: string;
  arms: Arm[];
  phases: Phase[];
};
export const dest = (side: number, turn: number) => (side + turn + 1) % 4;
export const movement = (side: number, turn: number) =>
  sides[side] + turns[turn];
export function phase(name: string, moves: string[] = []): Phase {
  return { id: crypto.randomUUID(), name, green: 20, yellow: 3, red: 2, moves };
}
export function template(junctionId: string): Plan {
  return {
    junctionId,
    arms: sides.map(() => ({ roadId: null, lanes: [[0], [1, 2]] })),
    phases: [0, 1].flatMap((axis) =>
      [false, true].map((left) => {
        const moves = [axis, axis + 2].flatMap((s) =>
          (left ? [0] : [1, 2]).map((t) => movement(s, t)),
        );
        return {
          ...phase((axis ? "东西" : "南北") + (left ? "左转" : "直右"), moves),
          green: left ? 12 : 28,
        };
      }),
    ),
  };
}
export function movements(arms: Arm[]) {
  return arms.flatMap((a, s) =>
    turns.flatMap((_, t) => {
      const lanes = a.lanes.flatMap((lane, i) => (lane.includes(t) ? [i] : []));
      return lanes.length
        ? [{ id: movement(s, t), side: s, turn: t, to: dest(s, t), lanes }]
        : [];
    }),
  );
}
export type Movement = ReturnType<typeof movements>[number];
// Removing a leg also removes turns into it. Keep each surviving phase's identity and times.
export function changeArm(plan: Plan, side: number, arm: Arm): Plan {
  const arms = plan.arms.map((a, i) => (i === side ? arm : a));
  if (!arm.lanes.length)
    arms.forEach((a, s) => {
      if (!a.lanes.length) return;
      const lanes = a.lanes
        .map((l) => l.filter((t) => dest(s, t) !== side))
        .filter((l) => l.length);
      arms[s] = { ...a, lanes: lanes.length ? lanes : [[]] };
    });
  const allowed = new Set(movements(arms).map((m) => m.id));
  return {
    ...plan,
    arms,
    phases: plan.phases.map((p) => ({
      ...p,
      moves: p.moves.filter((m) => allowed.has(m)),
    })),
  };
}
// Clockwise ports alternate inbound/outbound. Chords cross iff their endpoints interleave.
export function conflict(a: Movement, b: Movement) {
  if (a.id === b.id) return;
  if (a.side === b.side) {
    const [inner, outer] = a.turn < b.turn ? [a, b] : [b, a];
    if (Math.max(...inner.lanes) > Math.min(...outer.lanes)) return "车道交织";
    return;
  }
  if (a.to === b.to) return "同出口汇入";
  const within = (port: number) =>
    (port - 2 * a.side + 8) % 8 < (2 * a.to + 1 - 2 * a.side + 8) % 8;
  if (within(2 * b.side) !== within(2 * b.to + 1)) return "路径交叉";
}
export type Issue = {
  text: string;
  phaseId?: string;
  side?: number;
  pair?: string[];
};
export function inspect(plan: Plan) {
  const issues: Issue[] = [],
    all = movements(plan.arms),
    used = new Set<string>();
  plan.arms.forEach((arm, side) =>
    arm.lanes.forEach((l, i) => {
      if (!l.length)
        issues.push({
          side,
          text: sides[side] + "进口 " + (i + 1) + " 车道未选转向",
        });
    }),
  );
  for (const p of plan.phases) {
    const add = (text: string, pair?: string[]) =>
      issues.push({ phaseId: p.id, text: p.name + " · " + text, pair });
    if (!p.name.trim()) add("需要相位名称");
    if (!p.moves.length) add("未选择放行流向");
    const group = all.filter((m) => p.moves.includes(m.id));
    for (const [i, a] of group.entries()) {
      used.add(a.id);
      for (const b of group.slice(i + 1)) {
        const why = conflict(a, b);
        if (why) add(a.id + " 与 " + b.id + " " + why, [a.id, b.id]);
      }
    }
  }
  for (const m of all)
    if (!used.has(m.id)) issues.push({ text: m.id + " 未安排放行" });
  return issues;
}
export function timeline(phases: Phase[]) {
  let cycle = 0;
  const spans = phases.map((p) => {
    const start = cycle,
      yellow = start + p.green,
      red = yellow + p.yellow;
    cycle = red + p.red;
    return { phase: p, start, yellow, red, end: cycle };
  });
  return { cycle, spans };
}
export function atTime(line: ReturnType<typeof timeline>, time: number) {
  const second = ((time % line.cycle) + line.cycle) % line.cycle;
  const span = line.spans.find((s) => second < s.end)!;
  return {
    ...span,
    second,
    light: second < span.yellow ? "绿灯" : second < span.red ? "黄灯" : "全红",
  };
}
export const validSeconds = (v: number, green: boolean) =>
  Number.isInteger(v) && v >= (green ? 1 : 0) && v <= 999;
export function validatePlans(p: Project) {
  const bad = () => {
    throw Error("路口方案无效，请检查道路引用、车道、放行冲突和相位时间");
  };
  if (!Array.isArray(p.plans)) bad();
  const items = new Map(p.items.map((i) => [i.id, i.kind])),
    seen = new Set<string>();
  for (const plan of p.plans) {
    if (
      !plan ||
      items.get(plan.junctionId) !== "junction" ||
      seen.has(plan.junctionId) ||
      !Array.isArray(plan.arms) ||
      plan.arms.length !== 4
    )
      bad();
    seen.add(plan.junctionId);
    for (const a of plan.arms) {
      if (
        !a ||
        !Array.isArray(a.lanes) ||
        a.lanes.length > 6 ||
        (a.roadId !== null &&
          (!a.lanes.length || items.get(a.roadId) !== "road"))
      )
        bad();
      for (const lane of a.lanes)
        if (
          !Array.isArray(lane) ||
          new Set(lane).size !== lane.length ||
          lane.some((t) => ![0, 1, 2].includes(t))
        )
          bad();
    }
    if (plan.arms.filter((a) => a.lanes.length).length < 3) bad();
    const allowed = new Set(
      movements(plan.arms).map((m) => {
        if (!plan.arms[m.to].lanes.length) bad();
        return m.id;
      }),
    );
    const ids = new Set<string>();
    if (
      !Array.isArray(plan.phases) ||
      !plan.phases.length ||
      plan.phases.length > 16
    )
      bad();
    for (const f of plan.phases) {
      if (
        !f ||
        typeof f.id !== "string" ||
        !f.id.trim() ||
        ids.has(f.id) ||
        typeof f.name !== "string" ||
        !validSeconds(f.green, true) ||
        !validSeconds(f.yellow, false) ||
        !validSeconds(f.red, false) ||
        !Array.isArray(f.moves) ||
        new Set(f.moves).size !== f.moves.length ||
        f.moves.some((m) => !allowed.has(m))
      )
        bad();
      ids.add(f.id);
    }
    const t = plan.offset;
    if (
      t !== undefined &&
      (!Number.isFinite(t) ||
        t < 0 ||
        t >= timeline(plan.phases).cycle ||
        Math.round(t * 1000) / 1000 !== t)
    )
      bad();
    if (inspect(plan).length) bad();
  }
}
export function applyPlan(p: Project, plan: Plan) {
  const next = {
    ...p,
    plans: [...p.plans.filter((x) => x.junctionId !== plan.junctionId), plan],
  };
  validatePlans(next);
  return next;
}
export function removeItems(p: Project, ids: Set<string>) {
  const plans = p.plans.filter((plan) => !ids.has(plan.junctionId));
  const owner = plans.find((plan) =>
    plan.arms.some((a) => a.roadId && ids.has(a.roadId)),
  );
  if (owner)
    throw Error(
      "请先在「" +
        p.items.find((i) => i.id === owner.junctionId)?.name +
        "」渠化中解除道路关联",
    );
  const removed = new Set(
    p.topology.roads
      .filter((r) => ids.has(r.roadId))
      .flatMap((r) => r.segments.map((s) => s.id)),
  );
  const roads = p.topology.roads.filter((r) => !ids.has(r.roadId));
  const nodes = new Set(
    roads.flatMap((r) => r.segments.flatMap((s) => [s.from, s.to])),
  );
  const topology = {
    ...p.topology,
    roads,
    bans: p.topology.bans.filter(
      (b) => !removed.has(b.in) && !removed.has(b.out),
    ),
    crossings: p.topology.crossings.filter(
      (c) => !ids.has(c.a) && !ids.has(c.b),
    ),
  };
  if (topology.labels)
    topology.labels = topology.labels.filter((l) => nodes.has(l.node));
  const next = {
    ...p,
    topology,
    items: p.items.filter((i) => !ids.has(i.id)),
    plans,
  };
  if (p.sumo)
    next.sumo = {
      ...p.sumo,
      links: p.sumo.links.filter((l) => !ids.has(l.itemId)),
    };
  return next;
}
export function copyPlans(p: Project, ids: Map<string, string>) {
  return p.plans
    .filter((plan) => ids.has(plan.junctionId))
    .map((plan) => {
      const copy = structuredClone(plan);
      copy.junctionId = ids.get(plan.junctionId)!;
      for (const a of copy.arms)
        if (a.roadId !== null) a.roadId = ids.get(a.roadId) ?? a.roadId;
      return copy;
    });
}
