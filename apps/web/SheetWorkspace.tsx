import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Check,
  Minus,
  Plus,
  Printer,
  RectangleHorizontal,
  RectangleVertical,
  Scan,
} from "lucide-react";
import {
  defaultSheet,
  papers,
  sheetSize,
  typefaces,
  type Sheet,
} from "../../packages/core/sheet";
import type { Project } from "../../packages/core/model";
import { sheetContent } from "../../packages/core/drawing";
import { SheetDrawing } from "./SheetDrawing";
import "./sheet.css";

export function SheetWorkspace({
  p,
  close,
  save,
}: {
  p: Project;
  close: () => void;
  save: (s: Sheet, download: boolean) => void;
}) {
  const [s, set] = useState(() => p.sheet ?? defaultSheet(p));
  const { roads, junctions } = useMemo(() => sheetContent(p), [p]);
  const [source, choose] = useState("");
  const junction = junctions.find((j) => j.plan.junctionId === source);
  const [zoom, magnify] = useState(100);
  const { w, h } = sheetSize(s);
  const patch = (v: Partial<Sheet>) => set({ ...s, ...v });
  const base = p.sheet ?? defaultSheet(p);
  const dirty = (Object.keys(base) as (keyof Sheet)[]).some(
    (k) => s[k] !== base[k],
  );
  function back() {
    if (!dirty || confirm("放弃未保存的版式，返回画布？")) close();
  }
  useEffect(() => {
    const title = document.title;
    document.title =
      (s.title.trim() || p.name) +
      (junction ? " - " + junction.name : "") +
      " - " +
      s.paper;
    return () => {
      document.title = title;
    };
  }, [p.name, s.title, s.paper, junction]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.isComposing) return;
      if (e.key === "Escape") back();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        save(s, true);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  return (
    <main className="sheet-space">
      <style>{`@page { size: ${w}mm ${h}mm; margin: 0; }`}</style>
      <div className="sheet-bar">
        <button aria-label="返回画布" onClick={back}>
          <ArrowLeft />
          画布
        </button>
        <strong>图纸排版</strong>
        <button
          disabled={!dirty}
          title="将版式应用到工程，返回画布后可撤销"
          onClick={() => save(s, false)}
        >
          <Check />
          保存版式
        </button>
        <button className="primary" onClick={() => window.print()}>
          <Printer />
          打印 / PDF
        </button>
      </div>
      <div className="sheet-view">
        <div className="sheet-scroll">
          <div
            className="sheet-stage"
            style={{ width: zoom + "%", height: zoom + "%" }}
          >
            <div
              className="sheet-fit"
              style={{
                width: `min(100cqw - 40px, (100cqh - 40px) * ${w / h})`,
                aspectRatio: w + "/" + h,
              }}
            >
              <SheetDrawing
                p={p}
                s={s}
                junction={junction}
                legend={!junction && roads && s.legend}
              />
            </div>
          </div>
        </div>
        <div className="sheet-tools">
          <span>
            {w} × {h} mm
          </span>
          <button
            title="缩小预览"
            disabled={zoom <= 100}
            onClick={() => magnify(zoom - 25)}
          >
            <Minus />
          </button>
          <button title="适应纸张" onClick={() => magnify(100)}>
            <Scan />
            {zoom === 100 ? "适合" : zoom + "%"}
          </button>
          <button
            title="放大预览"
            disabled={zoom >= 300}
            onClick={() => magnify(zoom + 25)}
          >
            <Plus />
          </button>
        </div>
      </div>
      <aside className="sheet-options" aria-label="图纸设置">
        <section>
          <h3>页面</h3>
          {junctions.length > 0 && (
            <label className="sheet-field">
              出图内容
              <select value={source} onChange={(e) => choose(e.target.value)}>
                <option value="">完整画布</option>
                {junctions.map(({ name, plan }, i) => (
                  <option key={plan.junctionId} value={plan.junctionId}>
                    {i + 1} · {name} · 渠化与配时
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            纸张
            <select
              value={s.paper}
              onChange={(e) =>
                patch({ paper: e.target.value as Sheet["paper"] })
              }
            >
              {Object.keys(papers).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <div className="sheet-orient">
            {[true, false].map((landscape, i) => (
              <button
                key={i}
                aria-pressed={s.landscape === landscape}
                onClick={() => patch({ landscape })}
              >
                {landscape ? (
                  <>
                    <RectangleHorizontal />
                    横向
                  </>
                ) : (
                  <>
                    <RectangleVertical />
                    纵向
                  </>
                )}
              </button>
            ))}
          </div>
          <label>
            页边距
            <input
              type="range"
              aria-label="页边距"
              min="5"
              max="30"
              value={s.margin}
              onChange={(e) => patch({ margin: e.target.valueAsNumber })}
            />
            <output>{s.margin} mm</output>
          </label>
          <div className="sheet-checks">
            <label>
              <input
                type="checkbox"
                checked={s.frame}
                onChange={(e) => patch({ frame: e.target.checked })}
              />
              图框
            </label>
            {!junction && p.image && (
              <label>
                <input
                  type="checkbox"
                  checked={s.background}
                  onChange={(e) => patch({ background: e.target.checked })}
                />
                底图
              </label>
            )}
            {!junction && roads && (
              <label>
                <input
                  type="checkbox"
                  checked={s.legend}
                  onChange={(e) => patch({ legend: e.target.checked })}
                />
                V/C 图例
              </label>
            )}
          </div>
          <label>
            图纸字体
            <select
              value={s.font}
              onChange={(e) => patch({ font: e.target.value as Sheet["font"] })}
            >
              {Object.keys(typefaces).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
        </section>
        {s.frame && (
          <>
            <section>
              <h3>标题栏</h3>
              <label>
                项目名称
                <input
                  maxLength={64}
                  placeholder={p.name}
                  value={s.project}
                  onChange={(e) => patch({ project: e.target.value })}
                />
              </label>
              <label>
                图名
                <input
                  maxLength={64}
                  value={s.title}
                  placeholder={
                    junction
                      ? junction.name + "渠化与配时图"
                      : s.legend && roads
                        ? "道路饱和度分级图"
                        : "道路交通示意图"
                  }
                  onChange={(e) => patch({ title: e.target.value })}
                />
              </label>
              <label>
                图号
                <input
                  maxLength={16}
                  value={s.number}
                  onChange={(e) => patch({ number: e.target.value })}
                />
              </label>
              {!junction && (
                <label>
                  比例
                  <input
                    maxLength={16}
                    title="仅作文字标注，画幅未标定时请保留示意"
                    value={s.scale}
                    placeholder="示意（仅标注）"
                    onChange={(e) => patch({ scale: e.target.value })}
                  />
                </label>
              )}
              <label>
                数据来源
                <input
                  maxLength={80}
                  value={s.source}
                  placeholder="可选"
                  onChange={(e) => patch({ source: e.target.value })}
                />
              </label>
              <label>
                日期
                <input
                  maxLength={20}
                  value={s.date}
                  placeholder="自动使用当天日期"
                  onChange={(e) => patch({ date: e.target.value })}
                />
              </label>
              <label>
                标题字号
                <input
                  aria-label="标题字号"
                  type="range"
                  min="12"
                  max="36"
                  value={s.titlePt}
                  onChange={(e) => patch({ titlePt: e.target.valueAsNumber })}
                />
                <output>{s.titlePt} pt</output>
              </label>
              <small>
                文字超出单元格时等比缩小。比例仅作标注，不改变绘图尺寸。
              </small>
            </section>
            <section>
              <h3>右侧栏</h3>
              <label>
                指北针
                <input
                  type="checkbox"
                  checked={s.north}
                  onChange={(e) => patch({ north: e.target.checked })}
                />
              </label>
              {!junction && s.north && (
                <label>
                  北向顺时针
                  <input
                    aria-label="北向顺时针"
                    type="range"
                    min="0"
                    max="359"
                    value={s.angle}
                    onChange={(e) => patch({ angle: e.target.valueAsNumber })}
                  />
                  <output>{s.angle}°</output>
                </label>
              )}
              <label>
                设计范围
                <input
                  maxLength={40}
                  value={s.scope}
                  placeholder={junction?.name || "完整画布"}
                  onChange={(e) => patch({ scope: e.target.value })}
                />
              </label>
              <label className="sheet-field">
                说明
                <textarea
                  maxLength={300}
                  rows={5}
                  value={s.note}
                  placeholder="留空使用自动说明，最多 300 字"
                  onChange={(e) => patch({ note: e.target.value })}
                />
              </label>
            </section>
          </>
        )}
        <small>
          在打印窗口选择「另存为 PDF」，核对纸张和方向，按 100%
          输出，关闭页眉和页脚。
        </small>
      </aside>
    </main>
  );
}
