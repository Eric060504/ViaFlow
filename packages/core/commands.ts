import { localPlan } from "./intent.ts";
import { editable, editBatch } from "./drawing.ts";
import { labels, ratio, type Project } from "./model.ts";

export type Scope = "selected" | "all" | "view";
export type Grant = { scope: Scope; targets: string[] };
export type Change = {
  project: Project;
  changed: number;
  summary: string;
  message: string;
  targets: string[];
};
type Search = { ids: string[]; message: string };
export function grant(p: Project, selection: string[], scope: Scope): Grant {
  if (scope === "view") return { scope, targets: [] };
  const picked = new Set(selection);
  const targets = editable(p)
    .filter((i) => i.kind === "road" && (scope === "all" || picked.has(i.id)))
    .map((i) => i.id);
  if (scope === "selected" && !targets.length)
    throw Error("请先选择要编辑的道路");
  return { scope, targets };
}
export function assertScope(text: string, scope: Scope) {
  if (/不要|禁止|取消|别改|不修改/.test(text))
    throw Error("请使用一条明确的编辑指令");
  if (
    (/选中|已选|所选|选区/.test(text) && scope !== "selected") ||
    (/全部|所有|全图|整张/.test(text) &&
      scope === "selected" &&
      !/选中|已选|所选|选区/.test(text))
  )
    throw Error("指令与允许范围不符，请核对选择");
}

export function recordOnly(
  data: unknown,
  fields: string[],
): asserts data is Record<string, unknown> {
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    Object.keys(data).some((key) => !fields.includes(key))
  )
    throw Error("返回格式或字段无效");
}
function between(v: unknown, min: number, max: number): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
}

// Only the application can bind an operation to actual IDs. Never accept IDs from the service.
export function tool(
  p: Project,
  selection: string[],
  permission: Grant,
  data: unknown,
): Change | Search {
  recordOnly(data, ["op", "value", "scope"]);
  const { op, value, scope } = data;
  if (scope !== permission.scope) throw Error("操作超出允许范围");
  const current = grant(p, selection, permission.scope).targets;
  if (
    current.length !== permission.targets.length ||
    current.some((id, j) => id !== permission.targets[j])
  )
    throw Error("目标已变化，请重新预览");
  if (scope === "view") {
    function display(delta: Partial<Project>, summary: string): Change {
      return {
        project: { ...p, ...delta },
        changed: 0,
        targets: [],
        summary,
        message: "调整全图显示",
      };
    }
    if (op === "opacity" && between(value, 0, 100))
      return display(
        { opacity: value / 100 },
        "底图不透明度 " + Math.round(p.opacity * 100) + "% → " + value + "%",
      );
    if (op === "paper" && !Object.hasOwn(data, "value"))
      return display(
        { palette: "论文", muted: true, opacity: 0.46, legend: true },
        "论文配色 · 底图灰度、不透明度 46% · 显示图例",
      );
    const label = labels.find((a) => a === value);
    if (op === "label" && label)
      return display({ label }, "道路标注 " + p.label + " → " + label);
  } else {
    const targets = new Set(current);
    if (
      (op === "missing" || op === "incomplete") &&
      !Object.hasOwn(data, "value")
    ) {
      const ids = p.items
        .filter(
          (i) =>
            targets.has(i.id) &&
            (op === "missing" ? i.volume == null : ratio(i, p) === null),
        )
        .map((i) => i.id);
      return {
        ids,
        message:
          "找到 " +
          ids.length +
          " 条" +
          (op === "missing" ? "未填交通量" : "数据不完整") +
          "的道路",
      };
    }
    const patch =
      op === "width" && between(value, 0.1, 100)
        ? { width: value }
        : op === "volume" && between(value, 0, 1e7)
          ? { volume: value }
          : null;
    if (patch) {
      if (!current.length) throw Error("没有可编辑道路");
      const result = editBatch(p, current, patch);
      if (!result.changed) throw Error("所选道路已使用这些数值");
      const summary =
        op === "width"
          ? "线宽 " + value + " px" + (p.weighted ? "（按交通量显示线宽）" : "")
          : "交通量 " + value + " veh/h";
      return {
        ...result,
        targets: current,
        summary:
          (scope === "all" ? "全部可编辑道路" : "选中道路") + " · " + summary,
        message: "修改 " + result.changed + " 条道路",
      };
    }
  }
  throw Error("操作不支持、参数无效或超出允许范围");
}
export function modelTool(
  p: Project,
  selection: string[],
  permission: Grant,
  text: string,
  data: unknown,
) {
  assertScope(text, permission.scope);
  recordOnly(data, ["op", "value", "scope"]);
  if (data.op === "volume" || data.op === "width") {
    if (
      /[%％]|提高|增加|减少|降低|翻倍|其他|其余|，|然后|并且/.test(text) ||
      p.items.some((i) => i.name && text.includes(i.name))
    )
      throw Error("请返回路绘助手处理按名称、相对值或多步修改");
    const numbers = text.match(/-?\d+(?:\.\d+)?/g);
    if (numbers?.length !== 1 || Number(numbers[0]) !== data.value)
      throw Error("请在指令中明确填写唯一数值，模型不能推测数值");
  }
  return tool(p, selection, permission, data);
}
export function command(p: Project, text: string, selection: string[]) {
  // Backward-compatible single-command API. Multi-step edits belong to the task engine.
  if (/^导出(?:高清)?(?:图片|图|PNG)$/i.test(text.trim()))
    return { export: true, message: "正在准备 PNG" };
  const steps = localPlan(p, text);
  const s = steps[0];
  if (steps.length !== 1 || s.mode)
    throw Error("请使用路绘助手处理复合或相对修改");
  const search =
    s.op === "find" && ["missing", "incomplete"].includes(s.target || "");
  const scope: Scope = search
    ? selection.length
      ? "selected"
      : "all"
    : ["display", "opacity", "paper"].includes(s.op)
      ? "view"
      : s.target === "all"
        ? "all"
        : "selected";
  if (!search && s.target && s.target !== "all" && s.target !== "selected")
    throw Error("请使用路绘助手定位对象");
  assertScope(text, scope);
  return tool(p, selection, grant(p, selection, scope), {
    scope,
    op: search ? s.target : s.op === "display" ? "label" : s.op,
    ...(s.value === undefined ? {} : { value: s.value }),
  });
}
