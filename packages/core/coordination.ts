import { editable } from "./drawing.ts";
import { timeline, validatePlans } from "./signals.ts";
import type { Project } from "./model.ts";

export type Stop = {
  id: string;
  name: string;
  green: number;
  start: number;
  offset: number;
};
export type Link = { meters: number; out: number; back: number };
export type Demand = { out: number; back: number; headway: number };
export type Corridor = {
  cycle: number;
  stops: Stop[];
  links: Link[];
  demand?: Demand;
};
const eps = 1e-8;
function mod(t: number, c: number) {
  const x = ((t % c) + c) % c;
  return x < eps || c - x < eps ? 0 : x;
}

function check({ cycle, stops, links, demand }: Corridor) {
  const positive = (x: number, max: number) =>
    Number.isFinite(x) && x > 0 && x <= max;
  if (
    stops.length < 2 ||
    stops.length > 50 ||
    links.length !== stops.length - 1 ||
    new Set(stops.map((s) => s.id)).size !== stops.length
  )
    throw Error("按行驶顺序选 2–50 个不同的路口");
  if (
    !positive(cycle, 48000) ||
    stops.some(
      (s) =>
        !positive(s.green, cycle) ||
        s.green === cycle ||
        ![s.start, s.offset].every(
          (t) => Number.isFinite(t) && t >= 0 && t < cycle,
        ) ||
        s.start + s.green > cycle,
    )
  )
    throw Error("请核对公共周期、绿灯时段与相位差");
  if (
    links.some(
      (l) =>
        !positive(l.meters, 100000) ||
        ![l.out, l.back].every((v) => positive(v, 200) && v >= 1),
    )
  )
    throw Error("填写各段实长（0–100000 m，不含零）和双向车速（1–200 km/h）");
  if (
    demand &&
    (!positive(demand.headway, 60) ||
      ![demand.out, demand.back].every(
        (n) => Number.isFinite(n) && n >= 0 && n <= 100000,
      ))
  )
    throw Error("请核对双向车流量和车头时距（大于 0，最多 60 s）");
}

// Independent time-domain check. A longest continuous departure window
// starts on at least one translated green edge, even across cycle zero.
export function review(input: Corridor, offsets: number[]) {
  check(input);
  const { cycle, stops, links } = input;
  if (
    offsets.length !== stops.length ||
    offsets.some((t) => !Number.isFinite(t) || t < 0 || t >= cycle)
  )
    throw Error("复评相位差无效");
  function direction(reverse: boolean) {
    const travel = Array<number>(stops.length).fill(0);
    for (let i = 0; i < links.length; i++) {
      const j = reverse ? links.length - 1 - i : i;
      const l = links[j];
      if (reverse) travel[j] = travel[j + 1] + (l.meters * 3.6) / l.back;
      else travel[j + 1] = travel[j] + (l.meters * 3.6) / l.out;
    }
    const starts = stops.map((s, i) =>
      mod(offsets[i] + s.start - travel[i], cycle),
    );
    let width = 0,
      departure = 0;
    for (const t of starts) {
      const left = Math.min(
        ...stops.map((s, i) => s.green - mod(t - starts[i], cycle)),
      );
      if (left > width + eps) {
        width = left;
        departure = t;
      }
    }
    return { width, departure, travel };
  }
  return { out: direction(false), back: direction(true) };
}

// Little, Martin & Morgan (1966), Summary of Method, steps 1–14.
// All time variables are in seconds. Inbound travel has opposite sign.
export function optimize(input: Corridor) {
  check(input);
  const { cycle: c, stops, links, demand } = input;
  const red = stops.map((s) => c - s.green);
  const y = [0],
    z = [0];
  links.forEach((l, i) => {
    const a = (l.meters * 3.6) / l.out,
      b = (l.meters * 3.6) / l.back;
    y.push(y[i] + (red[i] - red[i + 1] + a + b) / 2);
    z.push(z[i] + (a - b) / 2);
  });
  const trials = y.map((yi, i) => {
    const choices = y.map((yj) => {
      const u0 = c - mod(yj - yi, c),
        u1 = c - mod(yj - yi - c / 2, c);
      return u0 >= u1 ? { u: u0, delta: 0 } : { u: u1, delta: c / 2 };
    });
    return {
      i,
      choices,
      B: Math.min(...choices.map(({ u }, j) => u - red[j])),
    };
  });
  const { i, choices, B } = trials.reduce((a, b) => (b.B > a.B + eps ? b : a));
  let out = Math.max(0, B),
    back = out;
  if (demand && demand.out !== demand.back) {
    const p = (demand.out * demand.headway * c) / 3600,
      q = (demand.back * demand.headway * c) / 3600;
    const g = Math.min(...stops.map((s) => s.green)),
      heavy = Math.max(p, q);
    const wide =
      p + q <= 2 * B
        ? Math.min(g, (2 * B * heavy) / (p + q))
        : heavy >= 2 * B
          ? g
          : Math.min(g, heavy);
    const narrow = Math.max(0, 2 * B - wide);
    [out, back] = p > q ? [wide, narrow] : [narrow, wide];
  }
  const greenStarts = choices.map(({ u, delta }, j) => {
    const shift =
      out > back
        ? Math.max(0, u - c + out - B)
        : back > out
          ? Math.max(0, back + red[j] - u)
          : 0;
    return mod(z[j] - z[i] + delta - shift + red[j] / 2, c);
  });
  // Anchor the first controller's clock. Quantize only the applied plan.
  const origin = stops[0].offset + stops[0].start - greenStarts[0];
  const offsets = greenStarts.map(
    (t, j) =>
      (Math.round(mod(t + origin - stops[j].start, c) * 1000) % (c * 1000)) /
      1000,
  );
  const before = review(
      input,
      stops.map((s) => s.offset),
    ),
    after = review(input, offsets);
  if (
    Math.abs(after.out.width - out) > 0.00101 ||
    Math.abs(after.back.width - back) > 0.00101
  )
    throw Error("复评带宽与求解不符，已阻止应用");
  return {
    critical: i + 1,
    B,
    targets: { out, back },
    greenStarts,
    offsets,
    before,
    after,
  };
}

export type Axis = "东西" | "南北";
export function corridor(
  p: Project,
  ids: string[],
  axis: Axis,
  links: Link[],
  demand?: Demand,
): Corridor {
  const items = new Map(editable(p).map((i) => [i.id, i]));
  let cycle = 0;
  const stops = ids.map((id) => {
    const marker = items.get(id),
      plan = p.plans.find((x) => x.junctionId === id);
    if (!marker || marker.recognition || !plan)
      throw Error("请选择已应用配时的可编辑人工路口");
    const { cycle: c, spans } = timeline(plan.phases);
    if (cycle && cycle !== c)
      throw Error(
        marker.name + " 周期为 " + c + " s，请先统一为 " + cycle + " s",
      );
    cycle = c;
    const through = axis.split("").map((side) => side + "直行");
    const windows = spans.filter((s) =>
      through.some((m) => s.phase.moves.includes(m)),
    );
    if (
      windows.length !== 1 ||
      !through.every((m) => windows[0].phase.moves.includes(m))
    )
      throw Error(marker.name + " 需有且仅有一个" + axis + "双向直行同放相位");
    return {
      id,
      name: marker.name,
      green: windows[0].phase.green,
      start: windows[0].start,
      offset: plan.offset ?? 0,
    };
  });
  const input = { cycle, stops, links, demand };
  check(input);
  return input;
}

export function coordinate(
  p: Project,
  ids: string[],
  axis: Axis,
  links: Link[],
  demand?: Demand,
) {
  const input = corridor(p, ids, axis, links, demand);
  const result = optimize(input);
  const plans = p.plans.map((plan) => {
    const k = ids.indexOf(plan.junctionId);
    return k < 0 || result.offsets[k] === (plan.offset ?? 0)
      ? plan
      : { ...plan, offset: result.offsets[k] };
  });
  const next = { ...p, plans };
  validatePlans(next);
  return { next, input, result };
}

// Table 5. Rows are indexed in the outbound direction.
export function paperCase(back = 400, out = 400): Corridor {
  const feet = [0, 550, 1250, 2350, 3050, 3850, 4500, 4900, 5600, 6050];
  return {
    cycle: 65,
    stops: [30.5, 26, 26, 30.5, 31, 27, 26, 26, 26, 27].map((red, i) => ({
      id: "S" + (i + 1),
      name: "S" + (i + 1),
      green: 65 - red,
      start: 0,
      offset: 0,
    })),
    links: feet.slice(1).map((x, i) => {
      const speed = (i < 3 ? 30 : i < 6 ? 50 : 40) * 1.609344;
      return { meters: (x - feet[i]) * 0.3048, out: speed, back: speed };
    }),
    demand: { out, back, headway: 2 },
  };
}
