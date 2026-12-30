import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  FilePlus2,
  Pause,
  Play,
  StepBack,
  StepForward,
  X,
  ScanSearch,
} from "lucide-react";
import {
  compare,
  difference,
  metrics,
  sample,
  type Metric,
} from "../../packages/core/replay";
import { maxSize } from "../../packages/project/sumo";
import {
  readReplay,
  resultOf,
  type Replay as Run,
} from "../../packages/project/replay";
import { ReplayMap, format } from "./ReplayMap";
import "./replay.css";

const signed = (n: number | null | undefined, suffix = "") =>
  n == null ? "—" : (n > 0 ? "+" : "") + format(n) + suffix;
function Trend({
  a,
  b,
  road,
  metric,
  index,
  seek,
}: {
  a: Run;
  b?: Run;
  road: string;
  metric: Metric;
  index: number;
  seek: (i: number) => void;
}) {
  const last = Math.max(a.frames.length, b?.frames.length ?? 0) - 1;
  const trend = useMemo(() => {
    const series = (r: Run) => r.frames.map((f) => sample(f, road)![metric]);
    const data = b ? [series(a), series(b)] : [series(a)];
    const max = Math.max(
      1,
      ...data.map((v) => v.reduce<number>((m, n) => Math.max(m, n ?? 0), 0)),
    );
    const lines = data.map((v) => {
      let drawing = false,
        d = "";
      for (const [i, n] of v.entries()) {
        if (n == null) {
          drawing = false;
          continue;
        }
        const x = (i * 1000) / Math.max(last, 1),
          y = 55 - (52 * n) / max;
        d += (drawing ? "L" : "M") + x.toFixed(3) + " " + y.toFixed(2);
        if (!drawing) d += "h0.1";
        drawing = true;
      }
      return d;
    });
    return { max, lines };
  }, [a, b, road, metric, last]);
  const { warm, span, step } = a.settings;
  return (
    <div className="rp-chart">
      <small>
        {format(trend.max)}
        <br />0
      </small>
      <div>
        <svg
          viewBox="0 0 1000 58"
          preserveAspectRatio="none"
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            seek(Math.round((last * (e.clientX - box.x)) / box.width));
          }}
        >
          <rect
            x={((warm / step) * 1000) / Math.max(1, last)}
            width={((span / step) * 1000) / Math.max(1, last)}
            height={58}
            fill="var(--pale)"
          />
          {trend.lines.map((d, i) => (
            <path
              key={i}
              d={d}
              fill="none"
              stroke={i ? "var(--b)" : "var(--a)"}
              vectorEffect="non-scaling-stroke"
              strokeWidth="2"
              strokeDasharray={i ? "5 3" : undefined}
            />
          ))}
          <path
            d={"M" + (index * 1000) / Math.max(last, 1) + " 0v58"}
            stroke="var(--text)"
            strokeWidth="1.5"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <input
          aria-label="仿真时间"
          type="range"
          min={0}
          max={last}
          value={index}
          onChange={(e) => seek(+e.target.value)}
        />
      </div>
    </div>
  );
}
export function Replay({ a, back }: { a: Run; back: () => void }) {
  const [b, setB] = useState<Run>(),
    [error, fail] = useState(""),
    [loading, wait] = useState(false);
  const [index, setIndex] = useState(0),
    [playing, play] = useState(false),
    [rate, speed] = useState(1);
  const [metric, choose] = useState<Metric>("count"),
    [road, select] = useState(""),
    [zoom, focus] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const { step, warm, span, seed } = a.settings;
  const last = Math.max(a.frames.length, b?.frames.length ?? 0) - 1;
  const clock = useRef(0);
  clock.current = index;
  function seek(i: number) {
    play(false);
    setIndex(Math.max(0, Math.min(last, i)));
  }
  useEffect(() => {
    if (!playing) return;
    const start = performance.now(),
      base = clock.current;
    let handle = 0;
    function tick(now: number) {
      const next =
        base + Math.floor((Math.max(0, now - start) * rate) / (1000 * step));
      setIndex(Math.min(last, next));
      if (next >= last) play(false);
      else handle = requestAnimationFrame(tick);
    }
    handle = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(handle);
  }, [playing, rate, step, last]);
  async function attach(file: File) {
    wait(true);
    play(false);
    fail("");
    try {
      if (file.size > maxSize) throw Error("结果 ZIP 超过 24 MiB");
      const next = await readReplay(
        resultOf(new Uint8Array(await file.arrayBuffer())),
      );
      compare(a, next);
      setB(next);
      setIndex((i) =>
        Math.min(i, Math.max(a.frames.length, next.frames.length) - 1),
      );
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  const delta = b
    ? difference(
        sample(a.frames[index], road)?.[metric],
        sample(b.frames[index], road)?.[metric],
        metric,
      )
    : undefined;
  const fields = { index, metric, road, select, focus: zoom ? road : "" };
  return (
    <main className="sumo replay">
      <header>
        <button onClick={back}>
          <ArrowLeft />
          工程
        </button>
        <strong>二维回放{b ? "与对照" : ""}</strong>
        <input
          hidden
          aria-label="对照结果"
          ref={input}
          type="file"
          accept=".zip"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void attach(file);
            e.target.value = "";
          }}
        />
        <div className="row">
          <button
            className="outline"
            disabled={loading}
            onClick={() => input.current?.click()}
          >
            <FilePlus2 />
            {loading ? "正在核验" : b ? "更换 B" : "载入对照 B"}
          </button>
          {b && (
            <button
              aria-label="移除对照"
              disabled={loading}
              onClick={() => {
                setB(undefined);
                seek(Math.min(index, a.frames.length - 1));
                fail("");
              }}
            >
              <X />
            </button>
          )}
        </div>
      </header>
      {error && <div role="alert">未载入 B · {error}</div>}
      <div className="rp-body">
        <div className="rp-options">
          <select
            aria-label="回标路段"
            value={road}
            onChange={(e) => select(e.target.value)}
          >
            <option value="">全网</option>
            {Array.from(a.roads.keys(), (id) => (
              <option key={id}>{id}</option>
            ))}
          </select>
          <button
            title="聚焦所选路段"
            className={zoom && road ? "on" : ""}
            disabled={!road}
            onClick={() => focus(!zoom)}
          >
            <ScanSearch />
          </button>
          <select
            aria-label="回标指标"
            value={metric}
            onChange={(e) => choose(e.target.value as Metric)}
          >
            {Object.entries(metrics).map(([key, title]) => (
              <option value={key} key={key}>
                {title}
              </option>
            ))}
          </select>
          <small>
            {b ? compare(a, b) : a.version} · 种子 {seed} · {step} s/步
          </small>
          <details>
            <summary>统计说明</summary>
            <div>
              每步按实际轨迹采样。全网含内部边，路段分方向。橙色停车为速度低于
              0.1
              m/s，平均速度按车辆算术平均。无样本的速度、零基线比率和无数据帧显示
              —。车数无改善方向，速度升高、停车减少记为正改善。灯组按进口及
              linkIndex 升序显示，悬停查看连接。超过 40 条道路时仅标选中路段。
              <br />A 评价期到达 {a.counts.evaluatedArrivals} · 未完成{" "}
              {a.counts.unfinished} · Teleport {a.counts.teleports}
              {b && (
                <>
                  <br />B 评价期到达 {b.counts.evaluatedArrivals} · 未完成{" "}
                  {b.counts.unfinished} · Teleport {b.counts.teleports}
                </>
              )}
              {road && a.items.has(road) && (
                <>
                  <br />A 画布对象 {a.items.get(road)}
                </>
              )}
            </div>
          </details>
        </div>
        <div className="rp-maps">
          <ReplayMap run={a} name="A" {...fields} />
          {b && <ReplayMap run={b} name="B" {...fields} />}
        </div>
        <section className="rp-dock">
          <div className="rp-readout">
            <b>
              {road || "全网"} · {metrics[metric]}
            </b>
            {b && (
              <span>
                差值 B − A　{signed(delta?.delta)}　 变化率{" "}
                {signed(delta?.change, "%")}　 改善率{" "}
                {signed(delta?.improvement, "%")}
              </span>
            )}
            <small>
              预热 {warm} s　评价 [{warm}, {warm + span}) s　清空{" "}
              {a.settings.clear}
              {b && b.settings.clear !== a.settings.clear
                ? " / " + b.settings.clear
                : ""}{" "}
              s
            </small>
          </div>
          <Trend
            a={a}
            b={b}
            road={road}
            metric={metric}
            index={index}
            seek={seek}
          />
          <div className="rp-controls">
            <button
              aria-label="上一步"
              disabled={!index}
              onClick={() => seek(index - 1)}
            >
              <StepBack />
            </button>
            <button
              className="primary"
              disabled={!last}
              aria-label={playing ? "暂停" : "播放"}
              onClick={() => {
                if (!playing && index === last) setIndex(0);
                play(!playing);
              }}
            >
              {playing ? <Pause /> : <Play />}
            </button>
            <button
              aria-label="下一步"
              disabled={index === last}
              onClick={() => seek(index + 1)}
            >
              <StepForward />
            </button>
            <output>
              {(index * step).toFixed(1)} s{" "}
              <small>/ {(last * step).toFixed(1)} s</small>
            </output>
            <select
              aria-label="播放倍速"
              value={rate}
              onChange={(e) => speed(+e.target.value)}
            >
              {[0.5, 1, 2, 5, 10].map((v) => (
                <option key={v} value={v}>
                  {v}×
                </option>
              ))}
            </select>
          </div>
        </section>
      </div>
    </main>
  );
}
