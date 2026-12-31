import { useRef, type PointerEvent as PE } from "react";
import { Check, Trash2 } from "lucide-react";
import {
  path,
  reviewThreshold,
  type Project,
  type Pt,
} from "../../packages/core/model";
import {
  confidenceLabel,
  pending,
  type Draft,
  type Area,
} from "../../packages/core/vision";
type Props = {
  drafts: Draft[];
  current: number;
  choose: (j: number) => void;
  update: (list: Draft[]) => void;
};
const corrected = (d: Draft, delta: Partial<Draft>) => ({
  ...d,
  ...delta,
  reviewed: false,
});
export function VisionMap({
  p,
  drafts,
  current,
  choose,
  area,
  frame,
  update,
}: Props & { p: Project; area: Area; frame: (a: Area) => void }) {
  const drag = useRef<{ start: Pt; point: number; index: number }>();
  const r = Math.min(p.w, p.h) / 86;
  const editing = drafts.length > 0;
  // Place coincident markers separately, then paint the selected geometry last for dragging.
  const badges: Pt[] = [];
  const objects = drafts
    .map((d, j) => {
      const a = d.points[0];
      const y = a.y < r * 6 ? a.y + r * 4 : a.y - r * 4;
      let badge = { x: Math.max(r * 2, Math.min(p.w - r * 2, a.x)), y };
      for (let k = 1; k <= drafts.length * 2; k++) {
        if (
          badges.every((b) => Math.hypot(b.x - badge.x, b.y - badge.y) > r * 4)
        )
          break;
        const x = a.x + Math.ceil(k / 2) * (k % 2 ? 1 : -1) * r * 4.5;
        if (x >= r * 2 && x <= p.w - r * 2) badge = { x, y };
      }
      badges.push(badge);
      return { j, d, badge };
    })
    .sort((a, b) => Number(a.j === current) - Number(b.j === current));
  function point(e: PE<SVGSVGElement>) {
    const a = new DOMPoint(e.clientX, e.clientY).matrixTransform(
      e.currentTarget.getScreenCTM()!.inverse(),
    );
    return {
      x: Math.min(p.w, Math.max(0, Math.round(a.x))),
      y: Math.min(p.h, Math.max(0, Math.round(a.y))),
    };
  }
  function down(e: PE<SVGSVGElement>) {
    if (e.button !== 0 || drag.current) return;
    const { index, node } = (e.target as SVGElement).dataset;
    if (editing) {
      if (index === undefined) return;
      choose(+index);
      if (node === undefined) return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      start: point(e),
      index: Number(index),
      point: Number(node),
    };
  }
  function move(e: PE<SVGSVGElement>) {
    const d = drag.current;
    if (!d) return;
    const b = point(e),
      a = d.start;
    if (!editing) {
      const w = Math.abs(a.x - b.x),
        h = Math.abs(a.y - b.y);
      if (w >= 1 && h >= 1)
        frame({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w, h });
    } else {
      update(
        drafts.map((x, j) =>
          j === d.index
            ? corrected(x, {
                points: x.points.map((q, k) => (k === d.point ? b : q)),
              })
            : x,
        ),
      );
    }
  }
  if (!p.image) return <div>未导入底图</div>;
  return (
    <svg
      className="vision-map"
      aria-label="识别范围与节点"
      viewBox={"0 0 " + p.w + " " + p.h}
      onPointerDown={down}
      onPointerMove={move}
      onLostPointerCapture={() => (drag.current = undefined)}
    >
      <image
        href={p.image}
        width={p.w}
        height={p.h}
        preserveAspectRatio="none"
      />
      {!editing && (
        <>
          <path
            fill="#09193599"
            fillRule="evenodd"
            d={
              "M0 0H" +
              p.w +
              "V" +
              p.h +
              "H0Z M" +
              area.x +
              " " +
              area.y +
              "h" +
              area.w +
              "v" +
              area.h +
              "h-" +
              area.w +
              "Z"
            }
          />
          <rect
            {...{ x: area.x, y: area.y, width: area.w, height: area.h }}
            stroke="#245fed"
            strokeWidth={r * 0.5}
            fill="none"
          />
        </>
      )}
      {objects.map(({ d, j, badge }) => {
        const color = pending(d) ? "#bd5300" : "#205bea";
        const quiet = drafts.length > 8 && j !== current;
        return (
          <g
            key={j}
            stroke={color}
            strokeWidth={r * 0.42}
            fill="white"
            opacity={quiet ? 0.62 : j === current ? 1 : 0.76}
          >
            <path
              d={path(d.points)}
              stroke="white"
              strokeWidth={r * (quiet ? 0.9 : 1.5)}
              pointerEvents="none"
              fill="none"
            />
            <path
              data-index={j}
              d={path(d.points)}
              strokeWidth={r * (quiet ? 0.55 : 1)}
              fill="none"
            />
            {(!quiet || d.kind === "junction") &&
              d.points.map((q, k) => (
                <circle
                  data-index={j}
                  data-node={k}
                  key={k}
                  cx={q.x}
                  cy={q.y}
                  r={r * (j === current ? 1.25 : 1)}
                />
              ))}
            {!quiet && (
              <g transform={"translate(" + badge.x + " " + badge.y + ")"}>
                <circle
                  data-index={j}
                  r={r * 1.9}
                  fill={color}
                  stroke="white"
                  strokeWidth={r * 0.22}
                />
                <text
                  textAnchor="middle"
                  dy=".34em"
                  fontSize={r * 2.35}
                  fill="white"
                  stroke="none"
                  pointerEvents="none"
                >
                  {j + 1}
                </text>
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
}
export function ReviewList({
  drafts,
  current,
  choose,
  update,
  traced,
}: Props & { traced?: boolean }) {
  const d = drafts[current];
  const count = drafts.filter(pending).length;
  function change(next: Draft) {
    update(drafts.map((x, j) => (j === current ? next : x)));
  }
  return (
    <>
      <b>
        识别 {drafts.length} 项 · {count} 项待复核
      </b>
      {traced ? (
        <small>
          按道路填色描线，可能断开或误连。交叉处不自动设路口，原有路口如有保留须重新核对。请逐项确认或移除。
        </small>
      ) : (
        <small>
          置信度由模型自报，高分也可能错位或多画。请对照原图检查道路和路口，低于{" "}
          {reviewThreshold * 100}% 或未评分须逐项确认。
          {drafts.some((a) => a.requireReview) && "社区模型的路口须逐个确认。"}
        </small>
      )}
      <div className="model-items">
        {drafts.map((a, j) => (
          <button
            key={j}
            className={j === current ? "on" : ""}
            onClick={() => choose(j)}
          >
            <span>
              {j + 1}　{a.name}
            </span>
            <small className={pending(a) ? "uncertain" : ""}>
              {!traced && confidenceLabel(a.confidence)}{" "}
              {pending(a) ? "待复核" : a.reviewed ? "已复核" : ""}
            </small>
          </button>
        ))}
      </div>
      <label>
        对象名称
        <input
          aria-label="草稿名称"
          maxLength={60}
          value={d.name}
          onChange={(e) => change(corrected(d, { name: e.target.value }))}
        />
      </label>
      <small>
        {d.kind === "junction" ? "路口中心" : "道路节点"} · X / Y (px)
      </small>
      <div className="model-nodes">
        {d.points.map((q, k) => (
          <div className="row" key={k}>
            {k + 1}
            {(["x", "y"] as const).map((axis) => (
              <input
                key={axis}
                aria-label={axis + (k + 1)}
                type="number"
                onFocus={(e) => e.target.select()}
                step="any"
                value={Number(q[axis].toFixed(3))}
                onChange={(e) => {
                  const n = e.target.valueAsNumber;
                  if (Number.isFinite(n))
                    change(
                      corrected(d, {
                        points: d.points.map((pt, i) =>
                          i === k ? { ...pt, [axis]: n } : pt,
                        ),
                      }),
                    );
                }}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="row model-actions">
        <button
          className="danger"
          onClick={() => {
            choose(Math.max(0, current - 1));
            update(drafts.filter((_, j) => j !== current));
          }}
        >
          <Trash2 />
          移除
        </button>
        <button
          className="on"
          disabled={d.reviewed}
          onClick={() => {
            change({ ...d, reviewed: true });
            const next = drafts.findIndex(
              (a, j) => j !== current && pending(a),
            );
            if (next >= 0) choose(next);
          }}
        >
          <Check />
          {d.reviewed ? "已复核" : "确认此项"}
        </button>
      </div>
    </>
  );
}
