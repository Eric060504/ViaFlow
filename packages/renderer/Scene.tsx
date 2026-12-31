import { meetings } from "../core/links";
import { segments } from "../core/topology";
import { memo } from "react";
import { groupLayers } from "../core/drawing";
import {
  midpoint,
  palettes,
  path,
  ratio,
  roadColor,
  type Project,
  type Item,
} from "../core/model";
import { renderToStaticMarkup } from "react-dom/server";
import { loadImage } from "../project/files";
export function thickness(i: Item, p: Project) {
  return p.weighted && i.volume !== null
    ? Math.min(60, Math.max(3, Math.sqrt(i.volume) * 0.28))
    : i.width;
}
function Direction({ i, p }: { i: Item; p: Project }) {
  if (!i.direction || i.direction === "none") return null;
  const list =
    i.direction === "bidirectional"
      ? [false, true]
      : [i.direction === "reverse"];
  return (
    <>
      {list.map((reverse) => {
        const points = reverse ? i.points.slice().reverse() : i.points;
        const b = points.at(-1)!,
          a = points.at(-2)!;
        const len = Math.hypot(b.y - a.y, b.x - a.x);
        if (!len) return null;
        const size = Math.min(
          len / 3,
          Math.max((12 * p.w) / 1200, thickness(i, p) * 1.35),
        );
        const off = Math.min(len * 0.46, size * 2);
        const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
        return (
          <path
            key={String(reverse)}
            transform={
              "translate(" +
              b.x +
              " " +
              b.y +
              ") rotate(" +
              angle +
              ") translate(" +
              -off +
              " 0) scale(" +
              size +
              ")"
            }
            d="M-.8 -.69L.35 0L-.8 .69L-.55 0Z"
            fill={roadColor(i, p)}
            stroke="white"
            strokeWidth=".09"
            strokeLinejoin="round"
          />
        );
      })}
    </>
  );
}
export function legendLabels(p: Project) {
  return [
    "< " + p.limits[0],
    ...p.limits.slice(1).map((a, j) => p.limits[j] + " – " + a),
    "≥ " + p.limits[3],
    "无数据",
  ];
}
export const Scene = memo(function Scene({
  p,
  small = false,
  font = "Microsoft YaHei, sans-serif",
}: {
  p: Project;
  small?: boolean;
  font?: string;
}) {
  const groups = groupLayers(p).filter((g) => !g.layer.hidden);
  const hasRoad = groups.some((g) =>
    g.items.some((i) => i.kind === "road" && !i.hidden),
  );
  const s = Math.min(p.w / 1200, p.h / 760);
  const limits = legendLabels(p);
  return (
    <g pointerEvents="none" fontFamily={font}>
      <rect width={p.w} height={p.h} fill="#fff" />
      {p.image && (
        <image
          width={p.w}
          height={p.h}
          href={p.image}
          opacity={p.opacity}
          style={{ filter: p.muted ? "grayscale(1)" : "none" }}
          preserveAspectRatio="none"
        />
      )}
      {groups.map(({ layer, items }) => {
        const show = items.filter((i) => !i.hidden),
          roads = show.filter((i) => i.kind === "road");
        const signals = new Set(
          show
            .filter((i) => i.kind === "junction")
            .map((i) => i.points[0].x + "," + i.points[0].y),
        );
        // Move a road caption off a signal at its midpoint without changing road geometry.
        function anchor(i: Item) {
          const at = midpoint(i.points);
          if (i.kind !== "road" || !signals.has(at.x + "," + at.y)) return at;
          const j = i.points.findIndex((q) => q.x === at.x && q.y === at.y);
          if (j < 1) return at;
          const a = i.points[j - 1];
          return { x: (a.x + at.x) / 2, y: (a.y + at.y) / 2 };
        }
        return (
          <g key={layer.id}>
            {["border", "line"].map((pass) => (
              <g
                key={pass}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              >
                {roads.map((i) => (
                  <path
                    key={i.id}
                    d={path(i.points, i.smooth)}
                    stroke={pass === "border" ? "#fff" : roadColor(i, p)}
                    strokeWidth={
                      thickness(i, p) + (pass === "border" ? 4 * s : 0)
                    }
                  />
                ))}
              </g>
            ))}
            {roads.map((i) => {
              const ss = segments(p, i);
              if (ss.every((x) => x.direction === "none"))
                return <Direction key={i.id} i={i} p={p} />;
              return ss.map((v, j) => (
                <Direction
                  key={v.id}
                  i={{
                    ...i,
                    points: i.points.slice(ss[j - 1]?.end ?? 0, v.end + 1),
                    direction: v.direction,
                  }}
                  p={p}
                />
              ));
            })}
            {show.map((i) => {
              const { x, y } = anchor(i),
                r = ratio(i, p),
                isRoad = i.kind === "road";
              const txt = !isRoad
                ? i.name
                : p.label === "隐藏"
                  ? ""
                  : p.label === "名称"
                    ? i.name
                    : p.label === "交通量"
                      ? (i.volume ?? "—")
                      : (r?.toFixed(2) ?? "—");
              const size = i.kind === "label" ? i.width : 17 * s;
              return (
                <g key={i.id}>
                  {i.kind === "junction" && (
                    <g
                      transform={
                        "translate(" + x + " " + y + ") scale(" + s + ")"
                      }
                    >
                      <rect
                        x="-12"
                        y="-27"
                        width="24"
                        height="54"
                        rx="9"
                        fill="#263850"
                        stroke="white"
                        strokeWidth={3}
                      />
                      {["#fc6548", "#fec64b", "#38ca8a"].map((fill, j) => (
                        <circle key={j} cy={j * 15 - 15} r={5.6} fill={fill} />
                      ))}
                    </g>
                  )}
                  {(!small || i.kind === "label") && txt !== "" && (
                    <text
                      textAnchor="middle"
                      fontSize={size}
                      fontWeight={600}
                      x={x}
                      y={
                        y -
                        (isRoad
                          ? thickness(i, p) / 2 + 7 * s
                          : i.kind === "junction"
                            ? 34 * s
                            : 0)
                      }
                      fill="#1f3045"
                      stroke="white"
                      strokeWidth={size * 0.32}
                      strokeLinejoin="round"
                      paintOrder="stroke"
                    >
                      {txt}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        );
      })}
      {p.topology.crossings.map(({ a, b, kind }, i) => {
        const visible = groups.flatMap((g) => g.items.filter((r) => !r.hidden));
        const r = visible.find((x) => x.id === a),
          other = visible.find((x) => x.id === b);
        if (!r || !other) return null;
        const hit = meetings(r, other)[0];
        if (!hit) return null;
        const { x, y } = hit.point;
        if (kind === "pending")
          return (
            <circle
              key={i}
              cx={x}
              cy={y}
              r={10 * s}
              fill="none"
              stroke="#d97706"
              strokeWidth={2 * s}
              strokeDasharray="4 3"
            />
          );
        const j = Math.min(r.points.length - 2, Math.floor(hit.a)),
          start = r.points[j],
          end = r.points[j + 1];
        const angle =
          (Math.atan2(end.y - start.y, end.x - start.x) * 180) / Math.PI;
        const w = thickness(r, p),
          len = thickness(other, p) / 2 + 5 * s;
        return (
          <g
            key={i}
            transform={"translate(" + x + " " + y + ") rotate(" + angle + ")"}
          >
            {["white", roadColor(r, p)].map((color, k) => (
              <line
                key={k}
                x1={hit.a === 0 ? 0 : -len}
                x2={hit.a === r.points.length - 1 ? 0 : len}
                stroke={color}
                strokeWidth={w + (k ? 0 : 6 * s)}
              />
            ))}
          </g>
        );
      })}
      {p.legend && !small && hasRoad && (
        <g
          transform={
            "translate(" + 18 * s + " " + (p.h - 74 * s) + ") scale(" + s + ")"
          }
          fontSize="14"
          fill="#27384a"
        >
          <rect
            width="646"
            height="54"
            rx="10"
            fill="#fff"
            stroke="#d4ddea"
            opacity=".96"
          />
          <text x="16" y="32" fontWeight="bold">
            V/C
          </text>
          {limits.map((t, j) => (
            <g key={j} transform={"translate(" + (64 + j * 96) + " 27)"}>
              <circle r="7" fill={palettes[p.palette][j]} />
              <text x="13" y="5">
                {t}
              </text>
            </g>
          ))}
        </g>
      )}
    </g>
  );
});
export function svg(p: Project, small = false) {
  return renderToStaticMarkup(
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={p.w}
      height={p.h}
      viewBox={"0 0 " + p.w + " " + p.h}
    >
      <Scene p={p} small={small} />
    </svg>,
  );
}
export async function raster(p: Project, small = false) {
  const url = URL.createObjectURL(
    new Blob([svg(p, small)], { type: "image/svg+xml" }),
  );
  try {
    const im = await loadImage(url),
      c = document.createElement("canvas"),
      scale = small
        ? 480 / Math.max(p.w, p.h)
        : Math.min(
            Math.max(2, 3200 / Math.max(p.w, p.h)),
            8192 / Math.max(p.w, p.h),
            Math.sqrt(36e6 / (p.w * p.h)),
          );
    c.width = Math.max(1, Math.round(p.w * scale));
    c.height = Math.max(1, Math.round(p.h * scale));
    c.getContext("2d")!.drawImage(im, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}
