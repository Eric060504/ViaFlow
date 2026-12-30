import { useState, type RefObject } from "react";
import { X, Sparkles, ArrowUp, ChevronRight, ScanLine } from "lucide-react";
import { command } from "../../packages/core/commands";
import { defaults } from "../../packages/project/assistant";
import { ModelDialog, type Context } from "./ModelDialog";
import type { Preview } from "./DrawingPanels";
type AIProps = Context & {
  preview: Preview;
  ai: RefObject<HTMLInputElement>;
  help: boolean;
  H: (v: boolean) => void;
  output: () => void;
};
export function Assistant({
  p,
  preview,
  ids,
  active,
  applyModel,
  select,
  say,
  ai,
  help,
  H,
  output,
}: AIProps) {
  const [value, set] = useState(""),
    [dialog, open] = useState(false),
    [profiles, save] = useState(defaults),
    [index, pick] = useState(0);
  const samples = [
    "所有道路线宽改成 8 像素",
    "找出没有填写交通量的道路",
    "显示 V/C",
    "应用论文风格",
    "导出高清图片",
  ];
  function apply(s: string) {
    const r = command(p, s, ids);
    if ("project" in r) preview(r.project, r.message, r.summary, ids);
    if ("ids" in r) {
      select(r.ids);
      say(r.message);
    }
    if ("export" in r) output();
    ai.current?.blur();
    set("");
    H(false);
  }
  return (
    <>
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
            {samples.map((s) => (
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
            ))}
            <button
              type="button"
              className="model-entry"
              onClick={() => {
                H(false);
                open(true);
              }}
            >
              <ScanLine /> 自选模型与底图识别 <ChevronRight />
            </button>
          </div>
        )}
        <div className="row">
          <button
            type="button"
            title="智能编辑 Ctrl+K"
            onClick={() => H(!help)}
          >
            <Sparkles />
          </button>
          <input
            ref={ai}
            aria-label="智能编辑"
            maxLength={500}
            value={value}
            onFocus={() => H(true)}
            onChange={(e) => set(e.target.value)}
            placeholder={ids.length ? "编辑已选对象…" : "输入编辑指令…  Ctrl K"}
          />
          <button title="执行指令" disabled={!value.trim()}>
            <ArrowUp />
          </button>
        </div>
      </form>
      {dialog && (
        <ModelDialog
          {...{
            p,
            ids,
            active,
            applyModel,
            select,
            say,
            profiles,
            save,
            index,
            pick,
          }}
          initialText={value}
          close={() => open(false)}
        />
      )}
    </>
  );
}
