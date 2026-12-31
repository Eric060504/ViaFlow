import { validatePlans, type Plan } from "./signals.ts";
import { validateSheet, type Sheet } from "./sheet.ts";
import { validateSource, type Source } from "./sumo.ts";
import { checkTopology, emptyTopology, type Topology } from "./topology.ts";
export const reviewThreshold = 0.8;
export type Pt = { x: number; y: number };
export type Kind = "road" | "label" | "junction";
export type Layer = {
  id: string;
  name: string;
  hidden?: boolean;
  locked?: boolean;
};
export const baseLayer = () => ({ id: "default", name: "默认图层" });
export type Item = {
  layerId: string;
  id: string;
  kind: Kind;
  name: string;
  points: Pt[];
  width: number;
  lanes: number | null;
  volume: number | null;
  capacity: number | null;
  smooth: boolean;
  direction?: "none" | "forward" | "reverse" | "bidirectional";
  color?: string;
  recognition?: { confidence: number | null; reviewed: boolean };
  hidden?: boolean;
  locked?: boolean;
};
export const palettes = {
  清晰: ["#16a34a", "#84cc16", "#eab308", "#f97316", "#dc2626", "#94a3b8"],
  旧版: ["#00c853", "#76ff03", "#ffeb3b", "#ff9800", "#f44336", "#9e9e9e"],
  论文: ["#14616b", "#399b95", "#deb352", "#d57945", "#b13a42", "#909aa8"],
  色盲友好: ["#265395", "#519cd3", "#ebce67", "#d87936", "#8a304f", "#969ca7"],
};
export const labels = ["名称", "交通量", "V/C", "隐藏"] as const;
export type Project = {
  topology: Topology;
  id: string;
  name: string;
  w: number;
  h: number;
  image: string;
  opacity: number;
  muted: boolean;
  layers: Layer[];
  items: Item[];
  plans: Plan[];
  sheet?: Sheet;
  sumo?: Source;
  capacity: number;
  limits: number[];
  palette: keyof typeof palettes;
  label: (typeof labels)[number];
  legend: boolean;
  weighted: boolean;
  legacy?: unknown;
};
export const uid = () => crypto.randomUUID();
export function blank(name = "未命名项目"): Project {
  return {
    id: uid(),
    name,
    w: 1200,
    h: 760,
    image: "",
    opacity: 1,
    muted: false,
    layers: [baseLayer()],
    items: [],
    plans: [],
    topology: emptyTopology(),
    capacity: 1800,
    limits: [0.6, 0.8, 1, 1.2],
    palette: "清晰",
    label: "名称",
    legend: true,
    weighted: false,
  };
}
export function item(kind: Kind, name: string, points: Pt[]): Item {
  return {
    id: uid(),
    kind,
    layerId: "default",
    name,
    points,
    width: kind === "label" ? 24 : 9,
    lanes: 1,
    volume: null,
    capacity: null,
    smooth: false,
  };
}
export const numberOrNull = (a: unknown) =>
  (typeof a === "number" || (typeof a === "string" && a.trim())) &&
  Number.isFinite(Number(a))
    ? Number(a)
    : null;
export function ratio(i: Item, p: Project) {
  const v = numberOrNull(i.volume),
    l = numberOrNull(i.lanes),
    c = i.capacity ?? p.capacity;
  return i.kind === "road" &&
    v !== null &&
    v >= 0 &&
    l !== null &&
    Number.isInteger(l) &&
    l > 0 &&
    c > 0
    ? v / (l * c)
    : null;
}
export function roadColor(i: Item, p: Project) {
  const r = ratio(i, p);
  return (
    i.color ||
    palettes[p.palette][r === null ? 5 : p.limits.filter((t) => r >= t).length]
  );
}
export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
export const mix = (a: Pt, b: Pt, f = 0.5) => ({
  x: a.x + (b.x - a.x) * f,
  y: a.y + (b.y - a.y) * f,
});
export const shift = (points: Pt[], x: number, y: number) =>
  points.map((a) => ({ x: a.x + x, y: a.y + y }));
export function path(pts: Pt[], smooth = false) {
  return pts
    .map(({ x, y }, j) => {
      if (!j) return "M" + x + " " + y;
      if (!smooth || pts.length < 3) return "L" + x + " " + y;
      const a = pts[j - 1],
        b = pts[j],
        prev = pts[j - 2] || a,
        next = pts[j + 1] || b;
      return [
        "C",
        a.x + (x - prev.x) / 6,
        a.y + (y - prev.y) / 6,
        x - (next.x - a.x) / 6,
        y - (next.y - a.y) / 6,
        x,
        y,
      ].join(" ");
    })
    .join(" ");
}
export function midpoint(pts: Pt[]) {
  let d = pts.slice(1).reduce((sum, b, j) => sum + dist(pts[j], b), 0) / 2;
  for (let j = 1; j < pts.length; j++) {
    const n = dist(pts[j - 1], pts[j]);
    if (n && d <= n) return mix(pts[j - 1], pts[j], d / n);
    d -= n;
  }
  return pts[0];
}
// 0.1 caches and version 1 archives stored one implicit drawing layer.
export function upgrade(p: Project, version?: number) {
  if (p && version !== 2 && p.layers === undefined && Array.isArray(p.items))
    p = {
      ...p,
      layers: [baseLayer()],
      items: p.items.map((i) => ({ ...i, layerId: "default" })),
    };
  if (p && p.topology === undefined) p = { ...p, topology: emptyTopology() };
  return p && p.plans === undefined ? { ...p, plans: [] } : p;
}
export function validate(p: Project) {
  const pos = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) && v > 0;
  const bad = () => {
    throw Error("无效工程，请检查画幅、路段数据或底图格式");
  };
  if (
    !p ||
    typeof p.id !== "string" ||
    !p.id ||
    typeof p.name !== "string" ||
    !pos(p.w) ||
    !pos(p.h) ||
    !pos(p.capacity) ||
    !Object.hasOwn(palettes, p.palette) ||
    !labels.includes(p.label) ||
    !Array.isArray(p.limits) ||
    p.limits.length !== 4 ||
    p.limits.some((v, j) => !pos(v) || (j > 0 && v <= p.limits[j - 1])) ||
    !Number.isFinite(p.opacity) ||
    p.opacity < 0 ||
    p.opacity > 1 ||
    typeof p.image !== "string" ||
    (p.image &&
      !/^data:image\/(png|jpeg|webp|svg\+xml|gif|bmp|jpg)[;,]/i.test(
        p.image,
      )) ||
    !Array.isArray(p.items)
  )
    bad();
  const validFlags = (o: Item | Layer) =>
    [o.hidden, o.locked].every(
      (v) => v === undefined || typeof v === "boolean",
    );
  if (!Array.isArray(p.layers) || !p.layers.length) bad();
  const layers = new Set<string>();
  for (const l of p.layers) {
    if (
      !l ||
      typeof l.id !== "string" ||
      !l.id.trim() ||
      layers.has(l.id) ||
      typeof l.name !== "string" ||
      !l.name.trim() ||
      !validFlags(l)
    )
      bad();
    layers.add(l.id);
  }
  const ids = new Set();
  for (const i of p.items) {
    if (
      !i ||
      !layers.has(i.layerId) ||
      !validFlags(i) ||
      !["road", "label", "junction"].includes(i.kind) ||
      !i.id ||
      typeof i.id !== "string" ||
      !i.id.trim() ||
      (i.direction !== undefined &&
        !["none", "forward", "reverse", "bidirectional"].includes(
          i.direction,
        )) ||
      ids.has(i.id) ||
      typeof i.name !== "string" ||
      !pos(i.width) ||
      !Array.isArray(i.points) ||
      i.points.length < (i.kind === "road" ? 2 : 1) ||
      i.points.some(
        (a) => !a || !Number.isFinite(a.x) || !Number.isFinite(a.y),
      ) ||
      (i.color != null && !/^#[a-f0-9]{6}$/i.test(i.color)) ||
      (i.capacity != null && !pos(i.capacity)) ||
      (i.volume != null && (!Number.isFinite(i.volume) || i.volume < 0)) ||
      (i.lanes != null && (!pos(i.lanes) || !Number.isInteger(i.lanes)))
    )
      bad();
    if (i.recognition !== undefined) {
      const r = i.recognition;
      if (
        !r ||
        i.kind === "label" ||
        typeof r.reviewed !== "boolean" ||
        Object.keys(r).some((k) => k !== "confidence" && k !== "reviewed") ||
        (r.confidence !== null &&
          (typeof r.confidence !== "number" ||
            !(r.confidence >= 0 && r.confidence <= 1))) ||
        (!r.reviewed &&
          (r.confidence === null || r.confidence < reviewThreshold))
      )
        bad();
    }
    ids.add(i.id);
  }
  checkTopology(p);
  validatePlans(p);
  if (p.sheet !== undefined) validateSheet(p.sheet);
  if (p.sumo !== undefined) validateSource(p);
  return p;
}
export function migrate(raw: any, name: string) {
  if (
    !raw ||
    !["1.0", "2.0", "3.0"].includes(raw.version ?? "1.0") ||
    !raw.baseMap?.dataUrl ||
    !Array.isArray(raw.segments)
  )
    throw Error("需要 V1–V3 JSON 或 .viaflow 工程");
  const p = blank(name),
    s = raw.settings || {};
  p.legacy = raw;
  p.w = raw.baseMap.width;
  p.h = raw.baseMap.height;
  p.image = raw.baseMap.dataUrl;
  p.opacity = s.baseMapAdjustments?.opacity ?? 1;
  p.capacity = Number(s.capacityPerLane) > 0 ? Number(s.capacityPerLane) : 1800;
  p.limits = raw.thresholds || p.limits;
  p.palette = "旧版";
  p.weighted = !!s.widthAffectedByTraffic;
  if (s.labelDisplayMode === "hidden") p.label = "隐藏";
  p.items = raw.segments.map((a: any, j: number) => ({
    ...item("road", a.name || "路段 " + (j + 1), a.points),
    direction: ["forward", "reverse", "bidirectional"].includes(a.direction)
      ? a.direction
      : "none",
    width: 3 * (+s.defaultWidth || 1) * (+a.width > 0 ? +a.width : 1),
    volume: numberOrNull(a.trafficVolume),
    lanes: +a.laneCount > 0 ? +a.laneCount : null,
    capacity: +a.capacityPerLane > 0 ? +a.capacityPerLane : null,
  }));
  for (const a of raw.signalIntersections || [])
    p.items.push(item("junction", a.name || "交叉口", [a.position]));
  return validate(p);
}
