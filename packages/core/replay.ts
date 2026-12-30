import type { Settings } from "./sumo.ts";
import type { Pt } from "./model.ts";

export type Vehicle = Pt & {
  id: string;
  lane: string;
  edge: string;
  speed: number;
  angle: number;
};
export type Frame = { cars: Vehicle[]; states: Map<string, string> };
export type Conditions = {
  settings: Settings;
  version: string;
  inputs: string;
  offsets?: { label: string; seconds: number }[];
  durations: { label: string; seconds: number }[];
};
export type Metric = "count" | "speed" | "halt";
export const metrics = {
  count: "在途车数 · 辆",
  speed: "平均速度 · km/h",
  halt: "停车数 · 辆",
};
export function sample(frame: Frame | undefined, road?: string) {
  if (!frame) return;
  let count = 0,
    halt = 0,
    total = 0;
  for (const car of frame.cars) {
    if (road && car.edge !== road) continue;
    count++;
    if (car.speed < 0.1) halt++;
    total += car.speed;
  }
  return { count, halt, speed: count ? (total * 3.6) / count : null };
}
export function period(s: Settings, t: number) {
  if (t < 0 || t >= s.warm + s.span + s.clear) return "无数据";
  if (t < s.warm) return "预热";
  if (t < s.warm + s.span) return "评价";
  return "清空";
}
export function compare(a: Conditions, b: Conditions) {
  if (a.version !== b.version) throw Error("SUMO 版本不同");
  const x = a.settings,
    y = b.settings;
  if (
    x.seed !== y.seed ||
    x.step !== y.step ||
    x.warm !== y.warm ||
    x.span !== y.span
  )
    throw Error("种子、步长、预热和评价窗必须一致");
  if (a.inputs !== b.inputs || a.durations.length !== b.durations.length)
    throw Error("路网、需求、附加输入或信号顺序不一致");
  const changes = a.durations.flatMap(({ label, seconds }, i) => {
    const next = b.durations[i];
    if (next.label !== label) throw Error("信号顺序不一致");
    return seconds === next.seconds
      ? []
      : [label + " " + seconds + " → " + next.seconds + " s"];
  });
  if (changes.length > 1) throw Error("一次只可改变一个灯色段的时长");
  const left = a.offsets ?? [],
    right = b.offsets ?? [];
  if (
    left.length !== right.length ||
    left.some((v, i) => v.label !== right[i].label)
  )
    throw Error("信号顺序不一致");
  const shifted = left.filter((v, i) => v.seconds !== right[i].seconds);
  if (shifted.length && changes.length)
    throw Error("相位差与灯色时长不能同时改变");
  return (
    (changes[0] ??
      (shifted.length ? shifted.length + " 处相位差变化" : "相同输入")) +
    (x.clear === y.clear ? "" : " · 清空时长不同，仅比较重叠帧")
  );
}
export function difference(
  a: number | null | undefined,
  b: number | null | undefined,
  key: Metric,
) {
  if (a == null || b == null) return;
  const delta = b - a,
    change = a === 0 ? null : (delta * 100) / a;
  return {
    delta,
    change,
    improvement:
      change == null || key === "count"
        ? null
        : key === "halt"
          ? -change
          : change,
  };
}
export function frameIndex(seconds: number, step: number, limit: number) {
  const index = Math.round(seconds / step);
  if (
    !Number.isFinite(seconds) ||
    index < 0 ||
    index >= limit ||
    Math.abs(index * step - seconds) > 1e-6
  )
    throw Error("回放时间戳不匹配");
  return index;
}
