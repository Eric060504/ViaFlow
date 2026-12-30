import { useMemo, useRef, useState, useLayoutEffect } from "react";
import { midpoint, path, type Pt } from "../../packages/core/model";
import { period, sample, type Metric } from "../../packages/core/replay";
import type { Replay } from "../../packages/project/replay";

export function format(v: number | null | undefined) {
  return v == null ? "—" : Number(v.toFixed(2)).toString();
}
const color = (s: string) =>
  "Ggs".includes(s)
    ? "#18c983"
    : "ryRY".includes(s)
      ? "rR".includes(s)
        ? "#fc5662"
        : "#ffca31"
      : s === "u"
        ? "#ff8529"
        : "#94a3b8";

function layout(run: Replay, w: number, h: number, focus: string) {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  const lanes = run.roads.get(focus) ?? run.lanes.values();
  for (const l of lanes)
    for (const p of l.shape) {
      left = Math.min(p.x, left);
      right = Math.max(p.x, right);
      top = Math.min(p.y, top);
      bottom = Math.max(p.y, bottom);
    }
  const scale = Math.max(
    0.001,
    Math.min(
      12,
      (w - 100) / (right - left || 1),
      (h - 60) / (bottom - top || 1),
    ),
  );
  const pos = ({ x, y }: Pt) => ({
    x: w / 2 + (x - (left + right) / 2) * scale,
    y: h / 2 + (y - (top + bottom) / 2) * scale,
  });
  const display = Array.from(run.lanes.values(), (l) => ({
    ...l,
    d: path(l.shape.map(pos)),
  }));
  const labels = Array.from(run.roads, ([edge, group]) => {
    const shape = group[0].shape;
    const a = shape[0],
      b = shape.at(-1)!;
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const p = pos(midpoint(shape));
    const horizontal = Math.abs(Math.cos(angle)) > 0.7;
    const d = horizontal ? 32 : 60;
    return {
      edge,
      p,
      horizontal,
      x: p.x - Math.sin(angle) * d,
      y: p.y + Math.cos(angle) * d,
    };
  });
  // Group controlled movements by approach and place them beside its stop line.
  const approaches = new Map<string, Replay["links"]>();
  for (const link of run.links) {
    const key = JSON.stringify([link.tl, link.lane.edge]);
    if (!approaches.has(key)) approaches.set(key, []);
    approaches.get(key)!.push(link);
  }
  const lights = Array.from(approaches, ([key, links]) => {
    links.sort((a, b) => a.index - b.index);
    const points = links[0].lane.shape,
      end = points.at(-1)!,
      prev = points.at(-2)!;
    const angle = Math.atan2(end.y - prev.y, end.x - prev.x),
      p = pos(end);
    const d = 13 + links.length * 5;
    return {
      key,
      links,
      p,
      x: p.x - Math.sin(angle) * d - Math.cos(angle) * 19,
      y: p.y + Math.cos(angle) * d - Math.sin(angle) * 19,
    };
  });
  // Reserve space for labels even when values change during playback.
  const boxes = lights.map(({ x, y, links }) => ({
    x,
    y,
    rx: links.length * 5 + 5,
    ry: 10,
  }));
  if (labels.length <= 40) {
    for (const label of labels) {
      const rx = Math.min(8, label.edge.length) * 4 + 41;
      for (const offset of [0, 24, -24, 48, -48, 72, -72, 96, -96]) {
        const x = label.x + (label.horizontal ? offset : 0);
        const y = label.y + (label.horizontal ? 0 : offset);
        if (x < rx || x > w - rx || y < 14 || y > h - 14) continue;
        if (
          boxes.some(
            (b) =>
              Math.abs(x - b.x) < rx + b.rx && Math.abs(y - b.y) < 14 + b.ry,
          )
        )
          continue;
        Object.assign(label, { x, y });
        boxes.push({ x, y, rx, ry: 14 });
        break;
      }
    }
  }
  return { pos, scale, display, labels, lights };
}
export function ReplayMap({
  run,
  index,
  name,
  metric,
  road,
  select,
  focus,
}: {
  run: Replay;
  index: number;
  name: string;
  metric: Metric;
  road: string;
  select: (edge: string) => void;
  focus: string;
}) {
  const view = useRef<SVGSVGElement>(null);
  const [[w, h], resize] = useState([520, 400]);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      resize([entry.contentRect.width, entry.contentRect.height]),
    );
    observer.observe(view.current!);
    return () => observer.disconnect();
  }, []);
  const { pos, scale, display, labels, lights } = useMemo(
    () => layout(run, w, h, focus),
    [run, w, h, focus],
  );
  const frame = run.frames[index];
  const byEdge = new Map<string, typeof frame>();
  for (const v of frame?.cars ?? []) {
    if (!byEdge.has(v.edge))
      byEdge.set(v.edge, { cars: [], states: frame.states });
    byEdge.get(v.edge)!.cars.push(v);
  }
  const width = Math.min(36, Math.max(3, scale * 3.1));
  const value = sample(frame, road)?.[metric];
  const displayed = labels
    .filter((l) => l.edge === road || labels.length <= 40)
    .sort((a, b) => Number(a.edge === road) - Number(b.edge === road));
  return (
    <section className={"rp-map rp-" + name}>
      <div className="rp-heading">
        <b>{name}</b>
        <strong>
          {road || "全网"}　{format(value)}
        </strong>
        <small>
          {period(run.settings, index * run.settings.step)} ·{" "}
          {frame ? "全网 " + frame.cars.length + " 辆" : "已结束"}
        </small>
      </div>
      <svg ref={view} aria-label={name + " 车辆与信号"} className="rp-network">
        {display.map((l) => (
          <path
            key={l.id}
            d={l.d}
            stroke={
              l.edge === road
                ? "var(--accent)"
                : l.internal
                  ? "#a9b7ca"
                  : "#75869e"
            }
            fill="none"
            strokeWidth={width}
            strokeOpacity={l.internal ? 0.45 : 0.9}
          />
        ))}
        {display
          .filter((l) => !l.internal)
          .map((l) => (
            <path
              key={l.id}
              d={l.d}
              fill="none"
              stroke="transparent"
              strokeWidth={Math.max(width, 6)}
              onClick={() => select(l.edge)}
              style={{ cursor: "pointer" }}
            >
              <title>{l.edge}</title>
            </path>
          ))}
        {frame?.cars.map((v) => {
          const p = pos(v),
            k = Math.max(1.05, scale * 0.55);
          return (
            <g
              key={v.id}
              data-vehicle={v.id}
              transform={
                "translate(" +
                p.x +
                " " +
                p.y +
                ") rotate(" +
                v.angle +
                ") scale(" +
                k +
                ")"
              }
            >
              <title>
                {v.id} · {v.lane} · {format(v.speed * 3.6)} km/h · ({v.x},{" "}
                {-v.y}) m
              </title>
              <rect
                x="-2.4"
                y="0"
                width="4.8"
                height="9"
                rx="1.5"
                fill={v.speed < 0.1 ? "#e76a19" : "var(--accent)"}
                stroke="white"
                strokeWidth=".8"
              />
              <path d="M-1.4 2.5h2.8" stroke="white" strokeWidth="1.1" />
            </g>
          );
        })}
        {frame &&
          lights.map(({ key, links, p, x, y }) => (
            <g key={key}>
              <path
                d={"M" + p.x + " " + p.y + "L" + x + " " + y}
                stroke="var(--gray)"
              />
              <g
                transform={
                  "translate(" + (x - links.length * 5) + " " + y + ")"
                }
              >
                <rect
                  x="-3"
                  y="-8"
                  width={links.length * 10 + 6}
                  height="16"
                  rx="6"
                  fill="#17243c"
                />
                {links.map(({ tl, index, lane, to }, i) => {
                  const s = frame.states.get(tl)![index];
                  return (
                    <circle
                      key={i}
                      data-signal={tl + "-" + index}
                      data-state={s}
                      cx={5 + i * 10}
                      r={3.8}
                      fill={color(s)}
                    >
                      <title>
                        {tl} · linkIndex {index} · {lane.id} → {to} · {s}
                      </title>
                    </circle>
                  );
                })}
              </g>
            </g>
          ))}
        {frame &&
          displayed.map(({ edge, p, x, y }) => {
            const data = byEdge.get(edge);
            const label =
              (edge.length > 8 ? edge.slice(0, 7) + "…" : edge) +
              "  " +
              format(
                data ? sample(data)![metric] : metric === "speed" ? null : 0,
              );
            const size = label.length * 7.4 + 18;
            return (
              <g
                key={edge}
                data-edge={edge}
                style={{ cursor: "pointer" }}
                onClick={() => select(edge)}
              >
                <title>
                  {edge} {run.items.get(edge) ?? ""}
                </title>
                <path
                  d={"M" + p.x + " " + p.y + "L" + x + " " + y}
                  stroke="var(--gray)"
                  strokeOpacity=".6"
                />
                <rect
                  x={x - size / 2}
                  y={y - 12}
                  width={size}
                  height={24}
                  rx="7"
                  stroke={edge === road ? "var(--accent)" : "var(--line)"}
                  fill="var(--panel)"
                />
                <text
                  x={x}
                  y={y + 4.5}
                  textAnchor="middle"
                  fontSize={12}
                  fontWeight="600"
                  fill="var(--text)"
                >
                  {label}
                </text>
              </g>
            );
          })}
      </svg>
      {!frame && <div className="rp-end">已超出本组时段 · 无数据</div>}
      {frame && frame.states.size > 0 && (
        <div className="rp-states">
          {Array.from(frame.states, ([id, s]) => (
            <code key={id}>
              {id} · {s}
            </code>
          ))}
        </div>
      )}
    </section>
  );
}
