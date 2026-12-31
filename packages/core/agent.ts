import {
  item,
  validate,
  uid,
  ratio,
  labels,
  palettes,
  midpoint,
  type Project,
  type Item,
  type Pt,
} from "./model.ts";
import { editable, writable } from "./drawing.ts";
import { removeItems, copyPlans } from "./signals.ts";
import { recordOnly } from "./commands.ts";

export const operations = [
  "grid",
  "road",
  "junction",
  "label",
  "layer",
  "moveLayer",
  "name",
  "width",
  "volume",
  "capacity",
  "lanes",
  "direction",
  "color",
  "copy",
  "delete",
  "find",
  "inspect",
  "display",
  "opacity",
  "palette",
  "legend",
  "paper",
] as const;
type Op = (typeof operations)[number];
export type Step = {
  op: Op;
  target?: string;
  value?: string | number;
  mode?: "add" | "percent";
  points?: number[][];
  rows?: number;
  cols?: number;
};
export type Task = {
  project: Project;
  refs: string[];
  notes: string[];
  changes: string[];
  steps: Step[];
};
export class Clarify extends Error {
  choices: Item[];
  constructor(message: string, choices: Item[] = []) {
    super(message);
    this.choices = choices;
  }
}
export class AskModel extends Error {}
const check = (v: unknown, msg = "参数不合适，请检查任务范围和单位") => {
  if (!v) throw new Error(msg);
};
const str = (v: unknown) => {
  check(
    typeof v === "string" &&
      !!v.trim() &&
      v.length <= 80 &&
      !/[\u0000-\u001f]/.test(v),
  );
  return (v as string).trim();
};
const num = (v: unknown, min: number, max: number, int = false) => {
  check(
    typeof v === "number" &&
      Number.isFinite(v) &&
      v >= min &&
      v <= max &&
      (!int || Number.isInteger(v)),
    "数值须在 " + min + " 到 " + max + " 之间" + (int ? "，且为整数" : ""),
  );
  return v as number;
};
const numeric = ["width", "lanes", "volume", "capacity"];
const roadOnly = [...numeric, "direction", "color"];
const units: Record<string, string> = {
  width: " px",
  lanes: " 车道",
  volume: " veh/h",
  capacity: " veh/h/车道",
};
const titles: Record<string, string> = {
  width: "线宽",
  lanes: "车道数",
  volume: "交通量",
  capacity: "单车道能力",
  color: "颜色",
  name: "名称",
  direction: "方向",
  moveLayer: "图层",
};
const ranges: Record<string, [number, number, boolean?]> = {
  width: [0.1, 100],
  volume: [0, 1e7],
  capacity: [1, 1e7],
  lanes: [1, 100, true],
};
const keys: Partial<Record<Op, string[]>> = {
  grid: ["rows", "cols"],
  road: ["value", "points"],
  junction: ["value", "points"],
  label: ["value", "points"],
  layer: ["value"],
  inspect: ["target"],
  find: ["target"],
  copy: ["target"],
  delete: ["target"],
  display: ["value"],
  opacity: ["value"],
  palette: ["value"],
  legend: ["value"],
  paper: [],
};
export function parseStep(raw: unknown): Step {
  recordOnly(raw, ["op", "target", "mode", "value", "points", "rows", "cols"]);
  const op = raw.op as Op;
  check(operations.includes(op), "未开放这个工具");
  recordOnly(raw, [
    "op",
    ...(keys[op] ??
      (numeric.includes(op)
        ? ["value", "mode", "target"]
        : ["value", "target"])),
  ]);
  if (raw.mode !== undefined)
    check(raw.mode === "add" || raw.mode === "percent");
  if (raw.target !== undefined) str(raw.target);
  return raw as Step;
}
function targets(p: Project, s: Step, selection: string[], refs: string[]) {
  const t = s.target || "selected",
    roads = roadOnly.includes(s.op);
  const group = editable(p).filter((i) => !roads || i.kind === "road");
  const road = group.filter((i) => i.kind === "road");
  const side = ["east", "west", "north", "south"].indexOf(t);
  let result: Item[];
  if (t === "selected" || t === "last") {
    const ids = t === "selected" ? selection : refs;
    result = group.filter((i) => ids.includes(i.id));
    check(
      result.length === ids.length,
      "引用包含隐藏、锁定、类型不符或失效对象，请重新选择",
    );
  } else if (t === "all") result = road;
  else if (t === "missing") result = road.filter((i) => i.volume === null);
  else if (t === "incomplete")
    result = road.filter((i) => ratio(i, p) === null);
  else if (/^vc>[0-9]+(\.[0-9]+)?$/.test(t))
    result = road.filter((i) => (ratio(i, p) ?? -1) > Number(t.slice(3)));
  else if (side >= 0) {
    const value = (i: Item) =>
      midpoint(i.points)[side < 2 ? "x" : "y"] *
      ([0, 3].includes(side) ? 1 : -1);
    const best = Math.max(...road.map(value));
    result = road.filter((i) => value(i) === best);
  } else {
    const name = t.replace(/^name:/, "");
    result = group.filter((i) => i.name === name);
  }
  if (
    result.length > 1 &&
    !/^(selected|last|all|missing|incomplete|vc>[\d.]+)$/.test(t)
  ) {
    const picked = result.filter((i) => selection.includes(i.id));
    if (picked.length === 1) return picked;
    throw new Clarify("找到多个符合条件的对象，请指明一个。", result);
  }
  if (
    !result.length &&
    !(
      ["find", "inspect"].includes(s.op) &&
      /^(all|missing|incomplete|vc>)/.test(t)
    )
  )
    throw new Clarify(
      t === "selected"
        ? "请在画布上选中要操作的对象，或写出道路名称。"
        : "没有匹配到可编辑对象，请检查名称、范围和图层。",
    );
  return result;
}
function grid(p: Project, s: Step): Item[] {
  const r = num(s.rows, 1, 12, true),
    c = num(s.cols, 1, 12, true);
  const x = (i: number) => Math.round(p.w * (0.12 + (0.76 * i) / (c + 1))),
    y = (i: number) => Math.round(p.h * (0.12 + (0.76 * i) / (r + 1)));
  const lines: Item[] = [],
    nodes: Item[] = [];
  for (let j = 1; j <= r; j++) {
    lines.push(
      item(
        "road",
        "横路" + j,
        Array.from({ length: c + 2 }, (_, k) => ({ x: x(k), y: y(j) })),
      ),
    );
    for (let i = 1; i <= c; i++)
      nodes.push(
        item("junction", "路口" + j + "-" + i, [{ x: x(i), y: y(j) }]),
      );
  }
  for (let i = 1; i <= c; i++)
    lines.push(
      item(
        "road",
        "纵路" + i,
        Array.from({ length: r + 2 }, (_, k) => ({ x: x(i), y: y(k) })),
      ),
    );
  return [...lines, ...nodes];
}
function describe(p: Project, items: Item[]) {
  const roads = items.filter((i) => i.kind === "road"),
    stats = roads.map((i) => ratio(i, p));
  const rows = roads
    .slice(0, 8)
    .map(
      (i, j) =>
        i.name +
        " · " +
        (i.volume ?? "未填") +
        " veh/h · " +
        (i.lanes ?? "未填") +
        " 车道 · V/C " +
        (stats[j]?.toFixed(2) ?? "缺数据"),
    );
  return [
    "共 " +
      items.length +
      " 个对象，" +
      roads.length +
      " 条道路，" +
      stats.filter((r) => r == null).length +
      " 条缺少计算数据，" +
      stats.filter((r) => r != null && r >= 1).length +
      " 条 V/C ≥ 1",
    ...rows,
    roads.length > 8 ? "仅列出前 8 条" : "",
  ]
    .filter(Boolean)
    .join("\n");
}
// Always build a candidate. The caller alone owns the project history.
export function execute(
  base: Project,
  selection: string[],
  last: string[],
  steps: Step[],
  layerId = base.layers[0].id,
  expected?: Step[],
): Task {
  check(steps.length > 0 && steps.length <= 24, "每次请安排 1–24 步");
  let p = base,
    refs = last;
  const notes: string[] = [],
    changes = new Set<string>();
  for (const [index, raw] of steps.entries()) {
    const s = parseStep(raw),
      { op, value: v } = s;
    // Compare each model step in the intermediate project. Names, copies and
    // "last" can change within one batch. Never substitute local actions.
    const intent = expected?.[index];
    if (
      intent &&
      op === intent.op &&
      typeof intent.value === "number" &&
      (v !== intent.value || s.mode !== intent.mode)
    ) {
      const mode = intent.mode ? "mode=" + intent.mode : "省略 mode";
      throw Error(
        `第 ${index + 1} 步 ${op} 数值或增减方式不符。按指令应使用 value=${intent.value}，${mode}`,
      );
    }
    if (
      expected &&
      (!intent ||
        op !== intent.op ||
        v !== intent.value ||
        s.mode !== intent.mode ||
        s.rows !== intent.rows ||
        s.cols !== intent.cols)
    )
      throw Error("模型操作、顺序或数值与明确指令不符，请核对原需求");
    const changed = (items: Item[]) => {
      refs = items.map((i) => i.id);
      refs.forEach((id) => changes.add(id));
    };
    if (op === "grid" || op === "road" || op === "label" || op === "junction") {
      check(
        p.layers.some((l) => l.id === layerId && writable(l)),
        "请切换到可编辑图层",
      );
      let add: Item[];
      if (op === "grid") add = grid(p, s);
      else {
        const pts =
          s.points ??
          (op === "road"
            ? [
                [0.12, 0.5],
                [0.88, 0.5],
              ]
            : [[0.5, 0.5]]);
        check(
          Array.isArray(pts) &&
            (op === "road"
              ? pts.length >= 2 && pts.length <= 64
              : pts.length === 1),
        );
        const points: Pt[] = pts.map((pair) => {
          check(Array.isArray(pair) && pair.length === 2);
          return { x: num(pair[0], 0, 1) * p.w, y: num(pair[1], 0, 1) * p.h };
        });
        check(
          points.every(
            (q, j) => !j || q.x !== points[j - 1].x || q.y !== points[j - 1].y,
          ),
          "道路节点重合",
        );
        add = [item(op, str(v), points)];
      }
      check(p.items.length + add.length <= 10000, "请拆分大型工程");
      add = add.map((i) => ({
        ...i,
        layerId,
        lanes: i.kind === "road" ? null : i.lanes,
      }));
      p = { ...p, items: p.items.concat(add) };
      changed(add);
      if (op === "grid")
        refs = add.filter((i) => i.kind === "road").map((i) => i.id);
      notes.push(
        op === "grid"
          ? "生成 " +
              refs.length +
              " 条道路、" +
              (add.length - refs.length) +
              " 个路口，示意布局，未标定"
          : "新增 " + add[0].name,
      );
    } else if (op === "layer") {
      const name = str(v);
      check(!p.layers.some((l) => l.name === name), "图层名称已存在");
      layerId = uid();
      p = { ...p, layers: [...p.layers, { id: layerId, name }] };
      notes.push("新建图层 " + name);
    } else if (
      op === "paper" ||
      op === "display" ||
      op === "palette" ||
      op === "opacity" ||
      op === "legend"
    ) {
      if (op === "paper")
        p = { ...p, palette: "论文", muted: true, opacity: 0.46, legend: true };
      if (op === "display") {
        check(labels.some((l) => l === v));
        p = { ...p, label: v as Project["label"] };
      }
      if (op === "palette") {
        check(Object.hasOwn(palettes, str(v)));
        p = { ...p, palette: v as Project["palette"] };
      }
      if (op === "legend") {
        check(v === "显示" || v === "隐藏");
        p = { ...p, legend: v === "显示" };
      }
      if (op === "opacity") p = { ...p, opacity: num(v, 0, 100) / 100 };
      notes.push(
        {
          paper: "论文配色 · 灰度底图 46% · 显示图例",
          display: "道路标注 ",
          palette: "配色 ",
          opacity: "底图不透明度 ",
          legend: "图例 ",
        }[op] +
          (v ?? "") +
          (op === "opacity" ? "%" : ""),
      );
    } else {
      const list = targets(p, s, selection, refs);
      if (intent?.target && intent.target !== s.target) {
        const requested = targets(p, intent, selection, refs);
        if (
          requested.length !== list.length ||
          requested.some((item, i) => item.id !== list[i].id)
        )
          throw Error("模型选择的对象与指定范围不符");
      }
      refs = list.map((i) => i.id);
      if (op === "find" || op === "inspect") {
        notes.push(describe(p, list));
        continue;
      }
      if (op === "delete") {
        const next = removeItems(p, new Set(refs));
        notes.push(
          "删除 " +
            list.length +
            " 个对象，连同 " +
            (p.plans.length - next.plans.length) +
            " 份方案",
        );
        changed(list);
        refs = [];
        p = next;
        continue;
      }
      if (op === "copy") {
        const add = list.map((i) => ({
          ...i,
          id: uid(),
          name: i.name + " 副本",
          points: i.points.map((q) => ({ x: q.x + 18, y: q.y + 18 })),
        }));
        check(
          add.every((i) => i.points.every((q) => q.x <= p.w && q.y <= p.h)),
          "副本会超出画幅，请先移动原对象",
        );
        const plans = copyPlans(
          p,
          new Map(list.map((i, j) => [i.id, add[j].id])),
        );
        p = { ...p, items: p.items.concat(add), plans: p.plans.concat(plans) };
        changed(add);
        notes.push("复制 " + add.length + " 个对象");
        continue;
      }
      const ids = new Set(refs);
      const diff: string[] = [];
      const items = p.items.map((i) => {
        if (!ids.has(i.id)) return i;
        let value = v,
          field: string = op;
        if (numeric.includes(op)) {
          const prev = i[op as "width" | "lanes" | "capacity" | "volume"] as
            number | null;
          const arg = num(v, -1e7, 1e7);
          if (s.mode && prev == null)
            throw new Clarify(
              i.name + " 未填写" + titles[op] + "，不能计算相对变化。",
            );
          value =
            s.mode === "percent"
              ? Number(((prev! * (100 + arg)) / 100).toFixed(8))
              : s.mode === "add"
                ? prev! + arg
                : arg;
          num(value, ...ranges[op]);
        } else if (op === "moveLayer") {
          const dest = p.layers.filter((l) => l.name === str(v) && writable(l));
          check(dest.length === 1, "请选择唯一的可编辑目标图层");
          field = "layerId";
          value = dest[0].id;
        } else if (op === "color") check(/^#[\da-f]{6}$/i.test(str(v)));
        else if (op === "direction")
          check(
            ["none", "forward", "reverse", "bidirectional"].includes(str(v)),
          );
        else {
          check(op === "name" && list.length === 1, "一次只能重命名一个对象");
          value = str(v);
        }
        const prev = i[field as keyof Item];
        if (prev === value) return i;
        diff.push(
          i.name +
            " " +
            (field === "layerId"
              ? p.layers.find((l) => l.id === prev)?.name
              : (prev ?? "空")) +
            " → " +
            (op === "moveLayer" ? v : value) +
            (units[op] ?? ""),
        );
        changes.add(i.id);
        return { ...i, [field]: value };
      });
      if (diff.length) p = { ...p, items };
      notes.push(
        titles[op] +
          " · " +
          (diff.length
            ? diff.slice(0, 4).join("，") +
              (diff.length > 4 ? " 等 " + diff.length + " 项" : "")
            : "已是目标值"),
      );
    }
  }
  return { project: validate(p), refs, notes, changes: [...changes], steps };
}
