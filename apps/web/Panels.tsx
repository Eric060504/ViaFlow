import { BatchForm, type Preview } from "./DrawingPanels";
import { writable } from "../../packages/core/drawing";
import { useState, useRef, type RefObject } from "react";
import { X, Copy, Trash2, Sparkles, ArrowUp, ChevronRight } from "lucide-react";
import {
  ratio,
  roadColor,
  labels,
  palettes,
  type Project,
  type Item,
} from "../../packages/core/model";
import { command } from "../../packages/core/commands";
type Core = {
  preview: Preview;
  p: Project;
  commit: (p: Project) => void;
  select: (ids: string[]) => void;
};
function Field({
  value,
  label,
  on,
  min = 0,
  max = 1e7,
  integer = false,
  empty = false,
  hint = "未填写",
}: {
  value: number | null;
  label: string;
  on: (n: number | null) => void;
  min?: number;
  max?: number;
  integer?: boolean;
  empty?: boolean;
  hint?: string;
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        min={min}
        step={integer ? 1 : "any"}
        max={max}
        placeholder={hint}
        key={String(value)}
        defaultValue={value ?? ""}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        onBlur={(e) => {
          const a = e.target.value.trim(),
            v = +a;
          if (!a && empty) {
            if (value !== null) on(null);
            return;
          }
          if (!a || v < min || v > max || (integer && !Number.isInteger(v))) {
            e.target.value = String(value ?? "");
            return;
          }
          if (v !== value) on(v);
        }}
      />
    </label>
  );
}
export function Inspector({
  p,
  preview,
  selected,
  panel,
  patch,
  design,
  remove,
  copy,
  commit,
  select,
  close,
}: Core & {
  panel: string;
  selected: Item[];
  patch: (v: Partial<Item>) => void;
  design: (timing: boolean) => void;
  remove: () => void;
  copy: () => void;
  close: () => void;
}) {
  const i = selected[0],
    isView = panel === "view";
  if (!isView && (panel !== "item" || !i)) return null;
  const change = (d: Partial<Project>) => commit({ ...p, ...d });
  const roads = isView ? p.items.filter((t) => t.kind === "road") : [];
  const missing = roads.filter((t) => ratio(t, p) === null).length;
  return (
    <aside
      className="float inspector"
      key={panel + JSON.stringify(selected.map((t) => t.id))}
    >
      <h3>
        {isView
          ? "视图设置"
          : selected.length > 1
            ? "已选择 " + selected.length + " 个对象"
            : i.kind === "road"
              ? "道路属性"
              : i.kind === "label"
                ? "文字标注"
                : "交叉口"}
        <button title="关闭面板" onClick={close}>
          <X />
        </button>
      </h3>
      {isView ? (
        <>
          <label>
            制图主题
            <select
              value={p.palette}
              onChange={(e) =>
                change({ palette: e.target.value as Project["palette"] })
              }
            >
              {Object.keys(palettes).map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <div className="swatches">
            {palettes[p.palette].map((c) => (
              <span key={c} style={{ background: c }} />
            ))}
          </div>
          <label>
            道路标注
            <select
              value={p.label}
              onChange={(e) =>
                change({ label: e.target.value as Project["label"] })
              }
            >
              {labels.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <label>
            图例
            <input
              type="checkbox"
              checked={p.legend}
              onChange={() => change({ legend: !p.legend })}
            />
          </label>
          <label>
            按交通量调整线宽
            <input
              type="checkbox"
              checked={p.weighted}
              onChange={() => change({ weighted: !p.weighted })}
            />
          </label>
          {p.image && (
            <>
              <hr />
              <label>
                底图不透明度
                <input
                  type="range"
                  min="0"
                  max="1"
                  step=".01"
                  value={p.opacity}
                  onChange={(e) => change({ opacity: +e.target.value })}
                />
              </label>
              <label>
                底图灰度
                <input
                  type="checkbox"
                  checked={p.muted}
                  onChange={() => change({ muted: !p.muted })}
                />
              </label>
            </>
          )}
          <details>
            <summary>计算参数</summary>
            <Field
              label="每车道容量"
              value={p.capacity}
              min={1}
              on={(n) => change({ capacity: n! })}
            />
            <small>veh/h/车道 · V/C 分界值</small>
            {p.limits.map((t, j) => (
              <Field
                key={j}
                label={"分界 " + (j + 1)}
                value={t}
                min={(p.limits[j - 1] || 0) + 0.001}
                max={(p.limits[j + 1] || 101) - 0.001}
                on={(n) =>
                  change({ limits: p.limits.map((v, k) => (k === j ? n! : v)) })
                }
              />
            ))}
          </details>
          <hr />
          <small>
            {roads.length} 条道路 · {missing} 条数据不完整
          </small>
        </>
      ) : (
        <>
          {selected.length > 1 && <BatchForm {...{ p, selected, preview }} />}
          {selected.length === 1 && p.layers.length > 1 && (
            <label>
              所属图层
              <select
                value={i.layerId}
                onChange={(e) => patch({ layerId: e.target.value })}
              >
                {p.layers.filter(writable).map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {selected.length === 1 && (
            <input
              aria-label="对象名称"
              className="name"
              defaultValue={i.name}
              onFocus={(e) => e.target.select()}
              onBlur={(e) => {
                if (e.target.value.trim() && i.name !== e.target.value)
                  patch({ name: e.target.value.trim() });
                else e.target.value = i.name;
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
            />
          )}
          {selected.length === 1 && i.kind === "junction" && (
            <>
              <div className="row">
                <button className="primary" onClick={() => design(false)}>
                  路口渠化
                </button>
                <button className="outline" onClick={() => design(true)}>
                  信号配时
                </button>
              </div>
              <small>
                {p.plans.some((x) => x.junctionId === i.id)
                  ? "已应用方案 · 可继续编辑"
                  : "从四进口示意方案开始，应用后保存"}
              </small>
            </>
          )}
          {selected.length === 1 && i.kind === "road" && (
            <>
              <Field
                label="交通量 (veh/h)"
                value={i.volume}
                empty
                on={(n) => patch({ volume: n })}
              />
              <Field
                label="车道数"
                min={1}
                integer
                max={100}
                value={i.lanes}
                on={(n) => patch({ lanes: n })}
              />
              {selected.length === 1 && (
                <div className="ratio">
                  <span style={{ background: roadColor(i, p) }} />
                  饱和度 V/C <b>{ratio(i, p)?.toFixed(2) ?? "无数据"}</b>
                </div>
              )}
              <label>
                方向箭头
                <select
                  value={i.direction || "none"}
                  onChange={(e) =>
                    patch({ direction: e.target.value as Item["direction"] })
                  }
                >
                  <option value="none">不显示</option>
                  <option value="forward">正向</option>
                  <option value="reverse">反向</option>
                  <option value="bidirectional">双向</option>
                </select>
              </label>
              <label>
                平滑曲线
                <input
                  type="checkbox"
                  checked={i.smooth}
                  onChange={() => patch({ smooth: !i.smooth })}
                />
              </label>
              <details>
                <summary>外观与容量</summary>
                <Field
                  label="线宽"
                  min={0.1}
                  max={200}
                  value={i.width}
                  on={(n) => patch({ width: n! })}
                />
                {p.weighted && <small>视图正在按交通量调整线宽</small>}
                <label>
                  自定义颜色
                  <input
                    type="color"
                    value={roadColor(i, p)}
                    onChange={(e) => patch({ color: e.target.value })}
                  />
                </label>
                {i.color && (
                  <button onClick={() => patch({ color: undefined })}>
                    恢复 V/C 着色
                  </button>
                )}
                <Field
                  label="单车道容量"
                  min={1}
                  empty
                  hint={"默认 " + p.capacity}
                  value={i.capacity}
                  on={(n) => patch({ capacity: n })}
                />
              </details>
              <small>选择工具下拖动节点，点击中点加点，右键删除节点。</small>
            </>
          )}
          {i.kind === "label" && selected.length === 1 && (
            <Field
              label="字号"
              min={1}
              max={500}
              value={i.width}
              on={(n) => patch({ width: n! })}
            />
          )}
          <hr />
          <div className="row">
            <button onClick={copy}>
              <Copy />
              复制
            </button>
            <button className="danger" onClick={remove}>
              <Trash2 />
              删除
            </button>
          </div>
        </>
      )}
    </aside>
  );
}
type AIProps = Core & {
  ids: string[];
  say: (v: string) => void;
  ai: RefObject<HTMLInputElement>;
  help: boolean;
  H: (v: boolean) => void;
  output: () => void;
};
export function Assistant({
  p,
  preview,
  ids,
  commit,
  select,
  say,
  ai,
  help,
  H,
  output,
}: AIProps) {
  const [value, set] = useState(""),
    [settings, show] = useState(false),
    [endpoint, url] = useState(""),
    [model, m] = useState(""),
    [busy, start] = useState(false);
  const key = useRef<HTMLInputElement>(null);
  const samples = [
    "所有道路线宽改成 8 像素",
    "找出没有填写交通量的道路",
    "显示 V/C",
    "应用论文风格",
    "导出高清图片",
  ];
  function apply(s: string) {
    const r = command(p, s, ids);
    if (r.project) {
      if ("changed" in r)
        preview(r.project, "修改 " + r.changed + " 条道路", r.summary);
      else {
        commit(r.project);
        say(r.message + " · Ctrl+Z 撤销");
      }
    }
    if (r.ids) {
      select(r.ids);
      say(r.message);
    }
    if (r.export) output();
    set("");
    H(false);
  }
  async function translate() {
    try {
      const u = new URL(endpoint);
      if (
        u.protocol !== "https:" &&
        !["localhost", "127.0.0.1"].includes(u.hostname)
      )
        throw Error();
      if (
        !model ||
        !value.trim() ||
        !confirm(
          "将发送指令正文和命令规则到 " +
            u.origin +
            "。不发送项目或图片。返回的指令需再次确认。",
        )
      )
        return;
      start(true);
      const r = await fetch(u, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(30000),
        headers: {
          "Content-Type": "application/json",
          ...(key.current?.value
            ? { Authorization: "Bearer " + key.current.value }
            : {}),
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: "system",
              content:
                "仅输出最接近用户需求的一条短命令，不添加解释。支持：所有道路或选中道路的线宽改成 N，交通量改成 N，底图透明度 N%，显示名称、显示交通量、显示 V/C、应用论文风格、找出未填道路、导出图片。其余返回 不支持。",
            },
            { role: "user", content: value },
          ],
        }),
      });
      if (!r.ok) throw Error();
      const s = (await r.json()).choices[0].message.content;
      if (typeof s !== "string" || s.length > 100) throw Error();
      set(s);
      show(false);
      H(true);
      say("模型建议已填入，请核对后按回车执行");
    } catch {
      say("模型请求失败，请检查地址、跨域设置及模型权限");
    } finally {
      start(false);
    }
  }
  return (
    <form
      className={"float assistant " + (help ? "expanded" : "")}
      onSubmit={(e) => {
        e.preventDefault();
        try {
          apply(value);
        } catch (e) {
          say((e as Error).message);
          H(true);
        }
      }}
    >
      {help && (
        <div className="suggest">
          <h3>
            智能编辑{" "}
            <small>
              {ids.length ? "已选 " + ids.length + " 个对象" : "全图"} ·
              本地命令
            </small>
            <button type="button" onClick={() => H(false)}>
              <X />
            </button>
          </h3>
          {!settings ? (
            samples.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  set(s);
                  ai.current?.focus();
                }}
              >
                {s}
                <ChevronRight />
              </button>
            ))
          ) : (
            <>
              <small>OpenAI 兼容接口 · 仅发送指令。密钥关闭配置即清空。</small>
              <input
                placeholder="完整 HTTPS 地址 …/chat/completions"
                value={endpoint}
                onChange={(e) => url(e.target.value)}
              />
              <input
                placeholder="模型名称"
                value={model}
                onChange={(e) => m(e.target.value)}
              />
              <input
                type="password"
                autoComplete="off"
                ref={key}
                placeholder="API Key（可选）"
              />
              <button
                type="button"
                disabled={busy || !value.trim()}
                onClick={translate}
              >
                {busy ? "正在解析…" : "让模型解析下方文字"}
              </button>
            </>
          )}
          <button type="button" onClick={() => show(!settings)}>
            {settings ? "返回本地命令" : "使用自选模型…"}
          </button>
        </div>
      )}
      <div className="row">
        <button type="button" title="智能编辑 Ctrl+K" onClick={() => H(!help)}>
          <Sparkles />
        </button>
        <input
          ref={ai}
          aria-label="智能编辑"
          value={value}
          onFocus={() => H(true)}
          onChange={(e) => set(e.target.value)}
          placeholder={ids.length ? "编辑已选对象…" : "输入编辑指令…  Ctrl K"}
        />
        <button title="执行指令" disabled={!value.trim() || busy}>
          <ArrowUp />
        </button>
      </div>
    </form>
  );
}
