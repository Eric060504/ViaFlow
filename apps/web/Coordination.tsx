import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Download,
  ArrowUp,
  X,
  ArrowRight,
  Route,
} from "lucide-react";
import { editable } from "../../packages/core/drawing";
import type { Project } from "../../packages/core/model";
import {
  coordinate,
  optimize,
  paperCase,
  type Axis,
  type Corridor,
  type Link,
} from "../../packages/core/coordination";
import { download, pack } from "../../packages/project/files";
import { arterial } from "../../examples/arterial";
import "./coordination.css";

type Solution = ReturnType<typeof optimize>;
const format = (n: number) => String(+n.toFixed(3));
const cases = [
  [400, 400],
  [600, 200],
  [850, 0],
];
// Literature values are shown for comparison only and never enter the solver.
const published = [
  [11.727274, 11.727274],
  [1.7878816, 21.666666],
  [0, 34],
];
const emptyLink = { meters: 0, out: 36, back: 36 };
const fields = ["meters", "out", "back"] as const;
const units = ["段长 m", "正向 km/h", "反向 km/h"];

function Diagram({
  input,
  result,
  old,
}: {
  input: Corridor;
  result: Solution;
  old: boolean;
}) {
  const { cycle: c, stops, links } = input;
  const offsets = old ? stops.map((s) => s.offset) : result.offsets;
  const bands = old ? result.before : result.after;
  const distances = [0];
  for (const l of links) distances.push(distances.at(-1)! + l.meters);
  const total = distances.at(-1)!;
  const height = Math.max(280, stops.length * 37);
  const x = (t: number) => 112 + (700 * t) / (3 * c);
  const y = [height + 24];
  // Use true distance unless adjacent labels would overlap.
  const compressed = links.some((l) => (height * l.meters) / total < 24);
  const gap = compressed ? 26 : 0;
  for (const l of links)
    y.push(
      y.at(-1)! - gap - ((height - links.length * gap) * l.meters) / total,
    );
  const extent = Math.max(...bands.out.travel, ...bands.back.travel) / c;
  if (extent > 60)
    return <p>行程超过 60 个周期，时距图已隐藏。请检查段长和车速。</p>;
  return (
    <div className="co-chart">
      <svg
        role="img"
        aria-label="双向绿波时距图"
        viewBox={"0 0 840 " + (height + 78)}
      >
        <defs>
          <clipPath id="co-window">
            <rect x="112" width="700" height={height + 42} />
          </clipPath>
        </defs>
        {Array.from({ length: 13 }, (_, i) => (
          <g key={i}>
            <line
              x1={x((c * i) / 4)}
              x2={x((c * i) / 4)}
              y1={10}
              y2={height + 36}
              stroke="var(--line)"
              strokeDasharray={i % 4 ? "3 4" : undefined}
            />
            {i % 2 === 0 && (
              <text x={x((c * i) / 4)} y={height + 58} textAnchor="middle">
                {format((c * i) / 4)} s
              </text>
            )}
          </g>
        ))}
        <g clipPath="url(#co-window)">
          {(["out", "back"] as const).map((d) => {
            const b = bands[d];
            if (!b.width) return null;
            return Array.from({ length: Math.ceil(extent) + 6 }, (_, k) => {
              const front = b.travel.map((t) => b.departure + t + (3 - k) * c);
              const path = (w: number) =>
                front.map((t, i) => x(t + w) + "," + y[i]);
              return (
                <polygon
                  key={d + k}
                  points={[...path(0), ...path(b.width).reverse()].join(" ")}
                  fill={d === "out" ? "var(--blue)" : "var(--co-teal)"}
                  fillOpacity=".18"
                  stroke={d === "out" ? "var(--blue)" : "var(--co-teal)"}
                  strokeWidth="1.15"
                />
              );
            });
          })}
        </g>
        {stops.map((s, i) => (
          <g key={s.id}>
            <text x="4" y={y[i] + 4} className="co-node">
              S{i + 1}
            </text>
            <text x="101" textAnchor="end" y={y[i] + 4}>
              {distances[i] >= 10000
                ? format(distances[i] / 1000) + " km"
                : +distances[i].toFixed(1) + " m"}
            </text>
            <g clipPath="url(#co-window)">
              <line
                x1={x(0)}
                x2={x(3 * c)}
                y1={y[i]}
                y2={y[i]}
                stroke="var(--gray)"
                opacity=".24"
                strokeWidth="5"
              />
              {[-1, 0, 1, 2].map((k) => {
                const start = ((s.start + offsets[i]) % c) + k * c;
                return (
                  <line
                    key={k}
                    x1={x(start)}
                    x2={x(start + s.green)}
                    y1={y[i]}
                    y2={y[i]}
                    stroke="#18ac71"
                    strokeWidth="5"
                  >
                    <title>
                      {s.name} · {format(start)} – {format(start + s.green)} s
                    </title>
                  </line>
                );
              })}
            </g>
          </g>
        ))}
      </svg>
    </div>
  );
}

export function Coordination({
  p,
  selected,
  close,
  apply,
}: {
  p: Project;
  selected: string;
  close: () => void;
  apply: (next: Project) => void;
}) {
  const options = useMemo(() => {
    const plans = new Set(p.plans.map((s) => s.junctionId));
    return editable(p)
      .filter((i) => !i.recognition && plans.has(i.id))
      .sort(
        (a, b) =>
          a.points[0].x - b.points[0].x || a.points[0].y - b.points[0].y,
      );
  }, [p]);
  const [axis, setAxis] = useState<Axis>("东西");
  const [ids, setIds] = useState(() =>
    options.length <= 50
      ? options.map((i) => i.id)
      : options.filter((i) => i.id === selected).map((i) => i.id),
  );
  const [parts, setParts] = useState<Record<string, Link>>({});
  const [paper, setPaper] = useState(options.length < 2);
  const [sample, setSample] = useState(0);
  const [old, setOld] = useState(false);
  const [weighted, setWeighted] = useState(false);
  const [flow, setFlow] = useState({ out: 400, back: 400, headway: 2 });
  const [scale, setScale] = useState("");
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if ((e.ctrlKey || e.metaKey) && e.key === "s") e.preventDefault();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [close]);
  const pair = (i: number) => JSON.stringify([ids[i], ids[i + 1]]);
  const links = ids.slice(1).map((_, i) => parts[pair(i)] ?? emptyLink);
  const items = new Map(options.map((i) => [i.id, i]));
  const unused = options.filter((i) => !ids.includes(i.id));
  function preview(): {
    input?: Corridor;
    result?: Solution;
    next?: Project;
    error?: string;
  } {
    try {
      if (paper) {
        const input = paperCase(...cases[sample]);
        return { input, result: optimize(input), next: undefined };
      }
      return coordinate(p, ids, axis, links, weighted ? flow : undefined);
    } catch (e) {
      return { error: (e as Error).message };
    }
  }
  const { input, result, next, error } = preview();
  const changed = next?.plans.some((v, i) => v !== p.plans[i]);
  const noBand = result && !result.targets.out && !result.targets.back;
  function exportReport() {
    if (!input || !result) return;
    const record = {
      version: "0.8",
      publishedOutBack: paper ? published[sample] : undefined,
      method: "Little, Martin & Morgan (1966), HRR 118, steps 1–14",
      source: paper ? "Tables 5–8, case " + (sample + 1) : p.name,
      axis: paper ? undefined : axis,
      units:
        "m, km/h, s, veh/h. greenStarts relative to critical red centre. offsets = first phase starts, anchored at S1.",
      input,
      result,
    };
    download(
      new Blob([JSON.stringify(record, null, 2)], { type: "application/json" }),
      "ViaFlow-coordination.json",
    );
  }
  function fill() {
    const entries = { ...parts };
    links.forEach((l, i) => {
      const a = items.get(ids[i])!.points[0],
        b = items.get(ids[i + 1])!.points[0];
      entries[pair(i)] = {
        ...l,
        meters: +(Math.hypot(b.x - a.x, b.y - a.y) * Number(scale)).toFixed(3),
      };
    });
    setParts(entries);
  }
  return (
    <div className="coord">
      <header>
        <div className="row">
          <button title="返回画布 Esc" aria-label="返回画布" onClick={close}>
            <ArrowLeft />
          </button>
          <strong>干线协调</strong>
        </div>
        <div className="row">
          <button onClick={exportReport} disabled={!result} className="outline">
            <Download />
            导出复评
          </button>
          {!paper && (
            <button
              className="primary"
              disabled={!changed || !!noBand}
              onClick={() => next && apply(next)}
            >
              应用相位差
            </button>
          )}
        </div>
      </header>
      <div className="co-body">
        <section className="co-side">
          <div className="co-tabs">
            {["当前工程", "论文算例"].map((s, i) => (
              <button
                key={s}
                className={paper === !!i ? "on" : ""}
                onClick={() => {
                  setPaper(!!i);
                  setOld(false);
                }}
              >
                {s}
              </button>
            ))}
          </div>
          {paper ? (
            <>
              <h3>十路口 · TSS3</h3>
              <small>
                Little、Martin 与 Morgan（1966）
                <br />表 5–8 · 固定周期 65 s，车头时距 2 s
              </small>
              <label>
                反向 / 正向需求 · veh/h
                <select
                  value={sample}
                  onChange={(e) => setSample(+e.target.value)}
                >
                  {cases.map(([a, b], i) => (
                    <option value={i} key={i}>
                      {a} / {b}
                    </option>
                  ))}
                </select>
              </label>
              {result && (
                <div className="co-reference">
                  <b>正向 / 反向带宽 · s</b>
                  <p>
                    原表　
                    {published[sample].map((x) => x.toFixed(6)).join(" / ")}
                  </p>
                  <p>
                    求解　{result.targets.out.toFixed(6)} /{" "}
                    {result.targets.back.toFixed(6)}
                  </p>
                  <small>
                    图中按毫秒取整后的相位差独立复评。算例不会写入工程。
                  </small>
                </div>
              )}
              <details>
                <summary>九段输入 · m 与 km/h</summary>
                {input?.links.map((l, i) => (
                  <p key={i}>
                    S{i + 1} → S{i + 2}　{format(l.meters)}　双向{" "}
                    {format(l.out)}
                  </p>
                ))}
              </details>
            </>
          ) : (
            <>
              <div className="row">
                <h3>路口顺序</h3>
                <select
                  aria-label="协调方向"
                  value={axis}
                  onChange={(e) => setAxis(e.target.value as Axis)}
                >
                  <option>东西</option>
                  <option>南北</option>
                </select>
              </div>
              <small>
                按正向依次排列，反向沿原路返回。只列已配时、可编辑的人工路口。
              </small>
              {ids.map((id, i) => (
                <div key={id}>
                  <div className="co-stop">
                    <b>S{i + 1}</b>
                    <span title={items.get(id)!.name}>
                      {items.get(id)!.name}
                    </span>
                    <button
                      disabled={!i}
                      aria-label={"上移 S" + (i + 1)}
                      onClick={() => {
                        const a = [...ids];
                        a.splice(i, 1);
                        a.splice(i - 1, 0, id);
                        setIds(a);
                      }}
                    >
                      <ArrowUp />
                    </button>
                    <button
                      aria-label={"移除 S" + (i + 1)}
                      onClick={() => setIds(ids.filter((s) => s !== id))}
                    >
                      <X />
                    </button>
                  </div>
                  {links[i] && (
                    <div className="co-fields">
                      {fields.map((k, j) => (
                        <label key={k}>
                          {units[j]}
                          <input
                            aria-label={"第" + (i + 1) + "段" + units[j]}
                            type="number"
                            min="0"
                            step="any"
                            placeholder="待填"
                            value={links[i][k] || ""}
                            onChange={(e) =>
                              setParts({
                                ...parts,
                                [pair(i)]: {
                                  ...links[i],
                                  [k]: +e.target.value,
                                },
                              })
                            }
                          />
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {!!unused.length && ids.length < 50 && (
                <select
                  value=""
                  aria-label="添加路口"
                  onChange={(e) => setIds([...ids, e.target.value])}
                >
                  <option disabled value="">
                    ＋ 添加路口
                  </option>
                  {unused.map((i) => (
                    <option value={i.id} key={i.id}>
                      {i.name}
                    </option>
                  ))}
                </select>
              )}
              {links.length > 0 && (
                <details open>
                  <summary>按标尺填入直线距离</summary>
                  <div className="row">
                    <input
                      type="number"
                      aria-label="米每像素"
                      placeholder="米 / 像素"
                      step="any"
                      value={scale}
                      onChange={(e) => setScale(e.target.value)}
                    />
                    <button
                      disabled={!(+scale > 0 && Number.isFinite(+scale))}
                      className="outline"
                      onClick={fill}
                    >
                      填入
                    </button>
                  </div>
                  <small>覆盖段长，弯道路段请手动修正。</small>
                </details>
              )}
              <details>
                <summary>按车队长度分配带宽</summary>
                <label>
                  <input
                    type="checkbox"
                    checked={weighted}
                    onChange={(e) => setWeighted(e.target.checked)}
                  />
                  启用需求分配
                </label>
                {weighted &&
                  (["out", "back", "headway"] as const).map((key, i) => (
                    <label key={key}>
                      {["正向 veh/h", "反向 veh/h", "车头时距 s"][i]}
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={Number.isNaN(flow[key]) ? "" : flow[key]}
                        onChange={(e) =>
                          setFlow({ ...flow, [key]: e.target.valueAsNumber })
                        }
                      />
                    </label>
                  ))}
              </details>
            </>
          )}
          <div className="co-demo">
            <button
              className="outline"
              onClick={() =>
                download(new Blob([pack(arterial()).slice()]), "清河路.viaflow")
              }
            >
              <Download />
              下载四路口示例
            </button>
            <small>从首页打开，按 2 米 / 像素填入段长。</small>
          </div>
        </section>
        <main className="co-main">
          {!result || !input ? (
            <div className="co-empty">
              <Route />
              <h3>
                {options.length < 2 ? "先应用至少两个路口方案" : "检查干线输入"}
              </h3>
              <p role="alert">{error}</p>
              <small>
                周期须一致，同一相位放行两个方向的直行。也可切换至论文算例。
              </small>
            </div>
          ) : (
            <>
              <div className="co-title">
                <div>
                  <h2>
                    {input.demand && input.demand.out !== input.demand.back
                      ? "车队带宽分配"
                      : "双向最大等带宽"}
                  </h2>
                  <small>
                    {input.stops.length} 个路口　周期 {input.cycle} s　关键路口
                    S{result.critical}　{paper ? "论文算例复核" : "实验方案"}
                  </small>
                </div>
                <div className="co-tabs">
                  {[paper ? "零偏移" : "当前", "优化后"].map((s, i) => (
                    <button
                      key={i}
                      className={old === !i ? "on" : ""}
                      onClick={() => setOld(!i)}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
              <div className="co-metrics">
                {(["out", "back"] as const).map((d, i) => (
                  <div key={d}>
                    <span>{i ? "反向" : "正向"}</span>
                    {format(result.before[d].width)} <ArrowRight />
                    <strong>{format(result.after[d].width)} s</strong>
                  </div>
                ))}
              </div>
              <Diagram {...{ input, result, old }} />
              <div className="co-caption">
                <small>
                  纵向按路口顺序示意，绿线为放行窗，灰线为不可用时段。色带为独立复评的连续通行窗。
                </small>
              </div>
              {noBand && (
                <p role="alert">
                  当前条件下没有双向连续绿波，请检查车速、周期或相位。
                </p>
              )}
              <div className="co-table">
                <table>
                  <thead>
                    <tr>
                      {[
                        "路口",
                        "绿灯 s",
                        "原起点 s",
                        "新起点 s",
                        paper ? "论文时基绿起 s" : "协调绿起 s",
                      ].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {input.stops.map((s, i) => (
                      <tr key={s.id}>
                        <td title={s.name}>
                          S{i + 1} {paper ? "" : s.name}
                        </td>
                        <td>{s.green}</td>
                        <td>{s.offset}</td>
                        <td>{format(result.offsets[i])}</td>
                        <td>
                          {paper
                            ? result.greenStarts[i].toFixed(6)
                            : format(
                                (s.start + result.offsets[i]) % input.cycle,
                              )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p>
                起点为首相位相对公共时钟的开始秒数，保持 S1 不变。
                {paper
                  ? "末列为取整前的绿灯起点，按关键路口红灯中心计时。"
                  : "只改起点，保留相序与时长。"}
                {!paper && !changed && "当前方案与候选相同。"}
              </p>
              <details>
                <summary>算法与复评</summary>
                <p>
                  Little、Martin 与 Morgan（1966）步骤 1–14
                  的正车速实现。固定周期与分段车速，求连续带宽，未计排队与起步损失。仅用于方案研究。
                </p>
                <p>
                  正向 / 反向理论值 {result.targets.out.toFixed(6)} /{" "}
                  {result.targets.back.toFixed(6)}{" "}
                  s。复评按毫秒起点沿两方向逐口求绿窗交集。实际交通效果需另跑仿真。
                </p>
              </details>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
