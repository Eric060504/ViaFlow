import { useState } from "react";
import type { Item, Project } from "../../packages/core/model";
import { editable } from "../../packages/core/drawing";
import { segments } from "../../packages/core/topology";
import {
  join,
  split,
  merge,
  nameNode,
  tag,
  touches,
  configure,
  restrict,
  meetings,
  impact,
} from "../../packages/core/links";
import { scope, describe, banned } from "../../packages/core/routes";
import type { Preview } from "./DrawingPanels";
export function Connections({
  p,
  r,
  preview,
}: {
  p: Project;
  r: Item;
  preview: Preview;
}) {
  const ss = segments(p, r),
    [idx, set] = useState(0),
    k = Math.min(idx, ss.length - 1),
    s = ss[k];
  const [error, warn] = useState(""),
    [choice, pick] = useState(0);
  const list = editable(p)
    .filter((i) => i.kind === "road" && i !== r && !i.smooth && !r.smooth)
    .flatMap((i) => meetings(r, i).map((hit, index) => ({ i, hit, index })));
  const pair = list[choice] ?? list[0];
  const edges = scope(p);
  function run(title: string, fn: () => Project) {
    try {
      const next = fn();
      warn("");
      preview(next, title, impact(p, next), [r.id]);
    } catch (e) {
      warn((e as Error).message);
    }
  }
  return (
    <details className="links">
      <summary>连接与通行 · {ss.length} 段</summary>
      {error && <small role="alert">{error}</small>}
      {pair ? (
        <>
          <label>
            交点或近端
            <select
              aria-label="接入位置"
              value={list.indexOf(pair)}
              onChange={(e) => pick(+e.target.value)}
            >
              {list.map(({ i, hit }, j) => (
                <option key={j} value={j}>
                  {i.name} · {Math.round(hit.point.x)},{" "}
                  {Math.round(hit.point.y)} · {hit.gap.toFixed(1)} px
                </option>
              ))}
            </select>
          </label>
          <small>
            {r.name} 与 {pair.i.name} ·{" "}
            {p.topology.crossings.find(
              (c) =>
                [c.a, c.b].includes(r.id) && [c.a, c.b].includes(pair.i.id),
            )?.kind === "over"
              ? "跨越"
              : ss.some((v) =>
                    edges.some(
                      (x) =>
                        x.road === pair.i &&
                        (touches(x, v.from) || touches(x, v.to)),
                    ),
                  )
                ? "已有共用节点"
                : "待确认"}
            。跨越时当前道路在上。
          </small>
          <div className="row">
            {(["join", "over", "pending"] as const).map((mode, j) => {
              const title = ["确认连接", "跨越", "暂不连接"][j];
              return (
                <button
                  key={mode}
                  onClick={() =>
                    run(title, () => join(p, r.id, pair.i.id, mode, pair.index))
                  }
                >
                  {title}
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <small>
          无可接入折线。端点靠近 10 px 内可吸附，平滑道路需先关闭平滑。
        </small>
      )}
      <label>
        编辑位置
        <select
          aria-label="当前路段"
          value={k}
          onChange={(e) => set(+e.target.value)}
        >
          {ss.map((v, j) => (
            <option key={v.id} value={j}>
              第 {j + 1} 段 · {describe(edges.find((x) => x.id === v.id)!)}
            </option>
          ))}
        </select>
      </label>
      <div className="row">
        <button onClick={() => run("拆分路段", () => split(p, r.id, k))}>
          段内拆分
        </button>
        {ss[k + 1] && (
          <button onClick={() => run("合并路段", () => merge(p, r.id, k))}>
            并入下一段
          </button>
        )}
      </div>
      <section key={JSON.stringify([s, p.topology.labels, p.topology.meters])}>
        <small>正向沿绘制顺序。原断面流量的方向归属待核实。</small>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const d = new FormData(e.currentTarget);
            const num = (key: string) =>
              d.get(key) ? Number(d.get(key)) : null;
            run(
              "通行设置 · " +
                String(d.get("direction"))
                  .replace("bidirectional", "双向")
                  .replace("forward", "正向")
                  .replace("reverse", "反向")
                  .replace("none", "待确认") +
                " · 正向 " +
                (num("forward") ?? "—") +
                " / 反向 " +
                (num("reverse") ?? "—") +
                " 车道",
              () => {
                let q = configure(p, r.id, d.get("all") ? -1 : k, {
                  direction: d.get("direction") as typeof s.direction,
                  forward: num("forward"),
                  reverse: num("reverse"),
                });
                for (const n of [s.from, s.to])
                  q = nameNode(q, r.id, n, String(d.get("node" + n)));
                if (num("meters")) q.topology.meters = num("meters")!;
                else delete q.topology.meters;
                return q;
              },
            );
          }}
        >
          {[s.from, s.to].map((n, j) => (
            <label key={n}>
              {j ? "终点" : "起点"}
              <input
                name={"node" + n}
                placeholder="命名出入口或节点"
                defaultValue={tag(p, n)}
              />
            </label>
          ))}
          <label>
            通行方向
            <select name="direction" defaultValue={s.direction}>
              <option value="none">待确认</option>
              <option value="forward">正向单行</option>
              <option value="reverse">反向单行</option>
              <option value="bidirectional">双向通行</option>
            </select>
          </label>
          {["forward", "reverse", "meters"].map((key, j) => (
            <label key={key}>
              {["正向车道", "反向车道", "全图米/px"][j]}
              <input
                name={key}
                type="number"
                min={j === 2 ? 0.000001 : 1}
                step={j === 2 ? "any" : 1}
                defaultValue={
                  [s.forward, s.reverse, p.topology.meters][j] ?? ""
                }
                placeholder="未标定 / 未填"
              />
            </label>
          ))}
          {ss.length > 1 && (
            <label>
              方向和车道用于整条路
              <input name="all" type="checkbox" />
            </label>
          )}
          <button className="outline">预览通行设置</button>
        </form>
        {[s.from, s.to].map((n, j) =>
          edges
            .filter((x) => x.id !== s.id && touches(x, n))
            .map((x) => (
              <button
                key={n + x.id}
                onClick={() =>
                  run("转向限制", () =>
                    restrict(p, { node: n, in: s.id, out: x.id }),
                  )
                }
              >
                {banned(p, n, s.id, x.id) ? "解除禁转" : "禁止转入"} ·{" "}
                {j ? "终点" : "起点"} → {describe(x)}
              </button>
            )),
        )}
      </section>
    </details>
  );
}
