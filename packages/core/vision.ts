import { recordOnly } from "./commands.ts";
import { writable } from "./drawing.ts";
import {
  item,
  validate,
  reviewThreshold,
  type Pt,
  type Project,
} from "./model.ts";

export type Area = Pt & { w: number; h: number };
export type Draft = {
  kind: "road" | "junction";
  name: string;
  points: Pt[];
  confidence: number | null;
  reviewed: boolean;
  requireReview?: boolean;
};

export function pending(d: Draft) {
  return (
    !d.reviewed &&
    (d.requireReview === true ||
      d.confidence === null ||
      d.confidence < reviewThreshold)
  );
}
export function confidenceLabel(c: number | null) {
  if (c === null) return "未提供";
  const percent = Number((c * 100).toFixed(2));
  return (
    (c < reviewThreshold && percent >= reviewThreshold * 100 ? "<" : "") +
    percent +
    "%"
  );
}
function fits(points: Pt[], area: Area) {
  return (
    points.every(
      ({ x, y }) =>
        x >= area.x &&
        y >= area.y &&
        x <= area.x + area.w &&
        y <= area.y + area.h,
    ) &&
    points.every(
      (a, i) => !i || a.x !== points[i - 1].x || a.y !== points[i - 1].y,
    )
  );
}
export function recognize(data: unknown, area: Area): Draft[] {
  recordOnly(data, ["items"]);
  if (!Array.isArray(data.items) || !data.items.length)
    throw Error("未识别到道路或路口，请调整范围");
  if (data.items.length > 40) throw Error("结果超过 40 项，请缩小范围");
  return data.items.map((o, j) => {
    recordOnly(o, ["kind", "points", "confidence"]);
    const { kind, points, confidence: c } = o;
    if (
      (kind !== "road" && kind !== "junction") ||
      !Array.isArray(points) ||
      (kind === "road"
        ? points.length < 2 || points.length > 32
        : points.length !== 1)
    )
      throw Error("识别对象类型或节点数无效");
    if (c != null && (typeof c !== "number" || !(c >= 0 && c <= 1)))
      throw Error("置信度无效");
    const coords = points.map((pair) => {
      if (
        !Array.isArray(pair) ||
        pair.length !== 2 ||
        !pair.every((n) => typeof n === "number" && n >= 0 && n <= 1)
      )
        throw Error("识别坐标超出图像范围");
      return { x: area.x + area.w * pair[0], y: area.y + area.h * pair[1] };
    });
    if (!fits(coords, area)) throw Error("识别节点重合或超出范围");
    return {
      kind,
      name: (kind === "road" ? "识别道路 " : "识别路口 ") + (j + 1),
      points: coords,
      confidence: c ?? null,
      reviewed: false,
    };
  });
}
export function addDrafts(p: Project, layerId: string, drafts: Draft[]) {
  if (!p.layers.some((l) => l.id === layerId && writable(l)))
    throw Error("请先切换到可编辑图层");
  if (!drafts.length || drafts.some(pending))
    throw Error("请逐项复核或移除不确定结果");
  const added = drafts.map((d) => {
    if (!d.name.trim() || !fits(d.points, { x: 0, y: 0, w: p.w, h: p.h }))
      throw Error("请检查名称、重合节点及画幅边界");
    return {
      ...item(d.kind, d.name.trim(), d.points),
      layerId,
      lanes: null,
      recognition: { confidence: d.confidence, reviewed: d.reviewed },
    };
  });
  return {
    project: validate({ ...p, items: [...p.items, ...added] }),
    selection: added.map((i) => i.id),
  };
}

// Isolate malformed objects. Never infer units or reinterpret pixel coordinates.
export function reviewable(data: unknown, area: Area) {
  // Flash sometimes echoes the response_format marker beside items.
  recordOnly(data, ["items", "type"]);
  if ("type" in data && data.type !== "json_object")
    throw Error("识别结果包装字段无效");
  if (
    !Array.isArray(data.items) ||
    !data.items.length ||
    data.items.length > 40
  )
    return {
      drafts: recognize({ items: data.items }, area),
      issues: [] as string[],
    };
  const drafts: Draft[] = [],
    issues: string[] = [];
  data.items.forEach((raw, index) => {
    try {
      const [draft] = recognize({ items: [raw] }, area);
      draft.name =
        (draft.kind === "road" ? "识别道路 " : "识别路口 ") + (index + 1);
      drafts.push(draft);
    } catch (e) {
      issues.push("第 " + (index + 1) + " 项：" + (e as Error).message);
    }
  });
  if (!drafts.length)
    throw Error("没有可用几何。" + issues[0] + "。请缩小区域重试");
  return { drafts, issues };
}
