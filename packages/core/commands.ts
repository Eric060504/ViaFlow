import { editable, editBatch } from "./drawing.ts";
import type { Project } from "./model.ts";
import { ratio } from "./model.ts";
export function command(p: Project, text: string, selection: string[]) {
  const all = /全部|所有|全图|整张/.test(text);
  if (!all && !selection.length && /选中|已选|所选/.test(text))
    throw Error("请先选择要编辑的道路");
  if (/不要|禁止|取消|不要执行/.test(text))
    throw Error("请使用一条明确的编辑指令");
  const picked = new Set(selection);
  const targets = editable(p).filter(
    (i) => i.kind === "road" && (all || !selection.length || picked.has(i.id)),
  );
  const ids = targets.map((i) => i.id),
    numbers = text.match(/-?\d+(?:\.\d+)?/g) || [];
  const n = numbers.length === 1 ? Number(numbers[0]) : NaN;
  if (/缺|未填|没.*填|空白/.test(text)) {
    const missing = targets.filter((i) => ratio(i, p) === null);
    return {
      ids: missing.map((i) => i.id),
      message: "找到 " + missing.length + " 条数据不完整的道路",
    };
  }
  if (/导出.*(图片|图|PNG)/i.test(text))
    return { export: true, message: "正在准备 PNG" };
  if (/透明|不透明/.test(text) && n >= 0 && n <= 100)
    return {
      project: { ...p, opacity: (/不透明/.test(text) ? n : 100 - n) / 100 },
      message: "已更新底图透明度",
    };
  if (/论文|美化/.test(text))
    return {
      project: {
        ...p,
        palette: "论文" as const,
        muted: true,
        opacity: 0.46,
        legend: true,
      },
      message: "已应用论文主题",
    };
  const label = /饱和|v\/c/i.test(text)
    ? ("V/C" as const)
    : /名称/.test(text)
      ? ("名称" as const)
      : /交通量/.test(text)
        ? ("交通量" as const)
        : null;
  if (label && /显示|标注/.test(text))
    return { project: { ...p, label }, message: "已显示" + label };
  const patch =
    /宽/.test(text) && n > 0 && n <= 100
      ? { width: n }
      : /交通量/.test(text) && n >= 0
        ? { volume: n }
        : null;
  if (patch && !all && !selection.length)
    throw Error("请先选中道路，或在指令中指定“所有道路”");
  if (patch && ids.length) {
    const result = editBatch(p, ids, patch);
    if (!result.changed) throw Error("所选道路已使用这些数值");
    return {
      ...result,
      summary:
        "width" in patch
          ? "线宽 " + n + " px" + (p.weighted ? "（当前按流量显示线宽）" : "")
          : "交通量 " + n + " veh/h",
      message: "已修改 " + result.changed + " 条道路",
    };
  }
  throw Error("未识别指令或没有可编辑道路，请选择下方示例");
}
