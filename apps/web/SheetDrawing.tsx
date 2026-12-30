import { useLayoutEffect, useMemo, useRef } from "react";
import { palettes, type Project } from "../../packages/core/model";
import {
  layout,
  typefaces,
  wrapNote,
  type Sheet,
} from "../../packages/core/sheet";
import { timeline, type Plan } from "../../packages/core/signals";
import { Scene, legendLabels } from "../../packages/renderer/Scene";
import { JunctionDiagram } from "./JunctionDiagram";

type Frame = ReturnType<typeof layout>;
type Junction = { name: string; plan: Plan };

// Center on the cell and reduce both axes together if the font does not fit.
function Cell({
  x,
  y,
  w,
  h,
  size,
  text,
  bold = false,
  start = false,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  size: number;
  text: string;
  bold?: boolean;
  start?: boolean;
}) {
  const ref = useRef<SVGTextElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const width = el.getComputedTextLength();
    const k = Math.min(1, w / Math.max(0.01, width), h / size);
    el.setAttribute("transform", "scale(" + k + ")");
  });
  return (
    <g transform={`translate(${start ? x : x + w / 2} ${y + h / 2})`}>
      <text
        ref={ref}
        fontWeight={bold ? 700 : 400}
        textAnchor={start ? "start" : "middle"}
        y={size * 0.34}
        fontSize={size}
      >
        {text}
      </text>
    </g>
  );
}

function Row({
  y,
  h,
  width,
  cells,
  size,
}: {
  y: number;
  h: number;
  width: number;
  cells: [number, string][];
  size: number;
}) {
  let end = 0;
  const total = cells.reduce((sum, [n]) => sum + n, 0);
  return (
    <g transform={"translate(0 " + y + ")"}>
      <rect
        width={width}
        height={h}
        fill="none"
        stroke="black"
        strokeWidth=".38"
      />
      {cells.map(([weight, text], i) => {
        const x = end,
          w = (weight * width) / total;
        end += w;
        const chars = Array.from(text);
        const split = Math.ceil(chars.length / 2);
        const lines =
          w > 64 && chars.length > (w - 2) / 3.8
            ? [chars.slice(0, split).join(""), chars.slice(split).join("")]
            : [text];
        const lineH = (h - 1.5) / lines.length;
        return (
          <g key={i}>
            {i > 0 && (
              <path d={`M${x} 0v${h}`} stroke="black" strokeWidth=".25" />
            )}
            {lines.map((line, j) => (
              <Cell
                key={j}
                x={x + 1}
                y={0.75 + j * lineH}
                w={w - 2}
                h={lineH}
                size={Math.min(size, lineH * 0.9)}
                text={line}
              />
            ))}
          </g>
        );
      })}
    </g>
  );
}

function TitleBlock({
  s,
  f,
  project,
  title,
  scale,
}: {
  s: Sheet;
  f: Frame;
  project: string;
  title: string;
  scale: string;
}) {
  const { unit: u, width, left, footer, titleSize } = f;
  const a: [number, string][] = [
    [38.6, "项目名称"],
    [132, project],
    [26.3, "图 名"],
    [106.3, title],
  ];
  const b: [number, string][] = [
    [25, "比 例"],
    [22, scale],
    [21, "图 号"],
    [33.8, s.number],
  ];
  const c: [number, string][] = [
    [25, "图 幅"],
    [22, s.paper],
    [
      54.8,
      s.date ||
        new Date().toLocaleDateString("zh-CN", {
          year: "numeric",
          month: "long",
          day: "numeric",
        }),
    ],
  ];
  const source: [number, string][] = [
    [38.6, "数据来源"],
    [264.6, s.source || "—"],
  ];
  return (
    <g transform={`translate(${left} ${footer}) scale(${u})`}>
      <Row
        y={0}
        h={11.75}
        width={width / u}
        size={titleSize / u}
        cells={s.landscape ? [...a, ...b] : a}
      />
      {s.landscape ? (
        <Row
          y={12.75}
          h={9.25}
          width={width / u}
          size={5.6}
          cells={[...source, ...c]}
        />
      ) : (
        <>
          <Row
            y={11.75}
            h={9}
            width={width / u}
            size={5}
            cells={[...b, ...c]}
          />
          <Row y={21.75} h={9.25} width={width / u} size={5} cells={source} />
        </>
      )}
    </g>
  );
}

function Compass({ angle, w, h }: { angle: number; w: number; h: number }) {
  const k = Math.min(w / 52, h / 50);
  return (
    <g transform={`translate(${w / 2} ${h / 2}) scale(${k}) rotate(${angle})`}>
      <text
        y="-17"
        textAnchor="middle"
        fontFamily="Arial"
        fontSize="5"
        fontWeight="bold"
      >
        N
      </text>
      <path d="M0 -15V16M-15 7H15" stroke="black" strokeWidth=".2" />
      <path d="M0 -15L-.8 -10H.8Z" />
      <g transform="translate(0 7)" stroke="black" strokeWidth=".22">
        {[0, 90, 180, 270].map((r, i) => (
          <g key={r} transform={"rotate(" + r + ")"}>
            <path
              d={i === 0 ? "M0 -20L-3 0H3Z" : "M0 -7L-2 0H2Z"}
              fill="white"
            />
            <path d={i === 0 ? "M0 -20L-3 0H0Z" : "M0 -7L-2 0H0Z"} />
          </g>
        ))}
        <circle r=".8" fill="white" />
      </g>
    </g>
  );
}

function Key({ p, w, h }: { p: Project; w: number; h: number }) {
  const head = 11,
    row = (h - head) / 6,
    split = w * 0.36;
  return (
    <g>
      <Cell x={0} y={0} w={w} h={head} size={6} text="图　例" />
      <path d={`M${split} ${head}V${h}`} stroke="black" strokeWidth=".25" />
      {legendLabels(p).map((label, i) => (
        <g key={i} transform={"translate(0 " + (head + i * row) + ")"}>
          <path d={"M0 0h" + w} stroke="black" strokeWidth=".25" />
          <path
            d={`M${split * 0.18} ${row / 2}h${split * 0.64}`}
            stroke={palettes[p.palette][i]}
            strokeWidth={3}
            strokeLinecap="round"
          />
          <Cell
            x={split + 1}
            y={0}
            w={w - split - 2}
            h={row}
            size={4.6}
            text={label === "无数据" ? label : "V/C  " + label}
          />
        </g>
      ))}
    </g>
  );
}

function Phases({ plan, w, h }: { plan: Plan; w: number; h: number }) {
  const { cycle, spans } = timeline(plan.phases);
  const row = (h - 19) / spans.length;
  return (
    <g>
      <Cell
        x={1}
        y={0}
        w={w - 2}
        h={10}
        size={4.8}
        bold
        text={"信号配时 · 周期 " + cycle + " s"}
      />
      <path d={`M0 10h${w}M0 19h${w}`} stroke="black" strokeWidth=".25" />
      {["相位 / 放行流向", "绿", "黄", "全红"].map((t, i) => (
        <Cell
          key={i}
          x={i ? w * (0.48 + 0.13 * i) : 0}
          y={10}
          w={w * (i ? 0.13 : 0.61)}
          h={9}
          size={3.8}
          text={t}
        />
      ))}
      {spans.map(({ phase: f }, i) => (
        <g key={f.id} transform={"translate(0 " + (19 + i * row) + ")"}>
          {i > 0 && <path d={"M0 0h" + w} stroke="black" strokeWidth=".2" />}
          <Cell
            x={2}
            y={0}
            w={w * 0.6 - 3}
            h={row * 0.55}
            size={4}
            bold
            start
            text={i + 1 + " " + f.name}
          />
          {[f.green, f.yellow, f.red].map((v, j) => (
            <Cell
              key={j}
              x={w * (0.61 + 0.13 * j)}
              y={0}
              w={w * 0.13}
              h={row * 0.55}
              size={4}
              text={String(v)}
            />
          ))}
          <Cell
            x={2}
            y={row * 0.5}
            w={w - 4}
            h={row * 0.47}
            size={3.6}
            start
            text={f.moves.join("、")}
          />
        </g>
      ))}
    </g>
  );
}

function SidePanel({
  p,
  s,
  f,
  junction,
  legend,
}: {
  p: Project;
  s: Sheet;
  f: Frame;
  junction?: Junction;
  legend: boolean;
}) {
  const w = f.side / f.unit,
    h = f.height / f.unit;
  const compass = s.north ? h * 0.2 : 0;
  const scope = (h * 17) / 265;
  const table = junction
    ? Math.max(
        (h * 92) / 265,
        Math.min(h * 0.53, 19 + junction.plan.phases.length * 8),
      )
    : legend
      ? (h * 92) / 265
      : 0;
  const lower = h - table - scope;
  const note =
    s.note.trim() ||
    (junction
      ? "机动车渠化及定周期配时示意。\n车道由内向外编号，配时表中时长单位为秒。"
      : legend
        ? "道路按饱和度 V/C 着色，自定义颜色除外。\nV/C 为单向交通量与通行能力之比，分级下限含等号。"
        : "按画布可见图层等比排版。");
  const lines = wrapNote(
    note.replace(/\n{3,}/g, "\n\n"),
    Math.floor((w - 6) / 4.5),
  );
  const step = Math.min(7.4, (lower - compass - 14) / lines.length);
  return (
    <g
      transform={`translate(${f.left + f.main + f.gap} ${s.margin}) scale(${f.unit})`}
    >
      <rect width={w} height={h} stroke="black" strokeWidth=".38" fill="none" />
      {s.north && <Compass w={w} h={compass} angle={junction ? 0 : s.angle} />}
      {[compass, lower, h - scope]
        .filter((v, i, a) => v > 0 && a.indexOf(v) === i)
        .map((y) => (
          <path key={y} d={`M0 ${y}h${w}`} stroke="black" strokeWidth=".25" />
        ))}
      <Cell
        x={3}
        y={compass + 2}
        w={w - 6}
        h={9}
        size={5}
        bold
        start
        text="说明"
      />
      {lines.map((text, i) => (
        <Cell
          key={i}
          x={3}
          y={compass + 11 + i * step}
          w={w - 6}
          h={step}
          size={Math.min(step * 0.78, 4.5)}
          start
          text={text}
        />
      ))}
      <g transform={"translate(0 " + lower + ")"}>
        {junction ? (
          <Phases plan={junction.plan} w={w} h={table} />
        ) : (
          legend && <Key w={w} h={table} p={p} />
        )}
      </g>
      <path
        d={`M${w * 0.72} ${h - scope}v${scope}`}
        stroke="black"
        strokeWidth=".25"
      />
      <Cell
        x={2}
        y={h - scope}
        w={w * 0.72 - 4}
        h={scope}
        size={4.3}
        text={s.scope.trim() || junction?.name || "完整画布"}
      />
      <Cell
        x={w * 0.72 + 1}
        y={h - scope}
        w={w * 0.28 - 2}
        h={scope}
        size={4.2}
        text="设计范围"
      />
    </g>
  );
}

export function SheetDrawing({
  p,
  s,
  junction,
  legend,
}: {
  p: Project;
  s: Sheet;
  junction?: Junction;
  legend: boolean;
}) {
  const f = layout(s),
    { w, h, body: b } = f,
    family = typefaces[s.font];
  const map = useMemo(
    () => ({
      ...p,
      legend: !s.frame && legend,
      image: s.background ? p.image : "",
    }),
    [p, s.frame, legend, s.background],
  );
  const scale = Math.min(b.w / p.w, b.h / p.h),
    mw = p.w * scale,
    mh = p.h * scale;
  const title =
    s.title.trim() ||
    (junction
      ? junction.name + "渠化与配时图"
      : legend
        ? "道路饱和度分级图"
        : "道路交通示意图");
  return (
    <svg
      className="sheet-paper"
      aria-label="图纸预览"
      viewBox={`0 0 ${w} ${h}`}
      fill="black"
      fontFamily={family}
    >
      <rect width={w} height={h} fill="white" />
      {junction ? (
        <svg x={b.x} y={b.y} width={b.w} height={b.h} viewBox="0 0 700 700">
          <JunctionDiagram
            plan={junction.plan}
            selected={-1}
            flows={[]}
            errors={[]}
          />
        </svg>
      ) : (
        <svg
          x={b.x + (b.w - mw) / 2}
          y={b.y + (b.h - mh) / 2}
          width={mw}
          height={mh}
          viewBox={`0 0 ${p.w} ${p.h}`}
          overflow="hidden"
        >
          <Scene p={map} font={family} />
        </svg>
      )}
      {s.frame && (
        <>
          <rect
            x={f.left}
            y={s.margin}
            width={f.main}
            height={f.height}
            fill="none"
            stroke="black"
            strokeWidth={0.38 * f.unit}
          />
          <SidePanel p={p} s={s} f={f} junction={junction} legend={legend} />
          <TitleBlock
            s={s}
            f={f}
            project={s.project.trim() || p.name}
            title={title}
            scale={junction ? "示意" : s.scale.trim() || "示意"}
          />
        </>
      )}
    </svg>
  );
}
