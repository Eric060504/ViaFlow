import type { Project } from "./model.ts";
import { editable } from "./drawing.ts";
import { route, diagnose, scope, describe } from "./routes.ts";
import { meetings, impact, join, split, configure, touches } from "./links.ts";
import { Clarify } from "./agent.ts";
import type { ReviewRow } from "./network.ts";
export function askMap(
  p: Project,
  raw: string,
  selection: string[] = [],
  last: string[] = [],
  readonly = true,
) {
  const text = raw.replace(/\s/g, ""),
    list = editable(p).filter((i) => i.kind === "road"),
    edges = scope(p);
  const match = text.match(
    /^从(.+?)(?:能否|可以|能)?(?:开车|行驶|走)?到(?:达)?(.+?)(?:怎么走|能通行吗|可以吗|可达吗|吗|么)?[？?]?$/,
  );
  const edit =
    /^(?:把|将|请|连接|接入|修复|拆分|改为|改成)/.test(text) &&
    /接入|连接|修复.*端点|跨越|拆分|单行|双向通行/.test(text) &&
    !/[?？]|能否|影响|如何|怎么|是否/.test(text);
  const check =
    (!!p.topology.roads.length && /检查.*路网/.test(text)) ||
    /拓扑|诊断路网|检查连接|路网诊断|查断点/.test(text);
  const byDirection =
    !!p.topology.roads.length && !edit && /哪些.*(单向|单行|双向)/.test(text);
  const info =
    !edit &&
    (byDirection ||
      /通行方向|分向车道|哪些路段|单行.*影响|路段详情|禁转情况/.test(text));
  if (!match && !edit && !check && !info) return;
  let trip: { origin: string; destination: string; status: string } | undefined;
  let source = "按问题指定的道路";
  function answer(
    text: string,
    refs: string[] = [],
    rows?: ReviewRow[],
    project = p,
  ) {
    // Keep the published evidence format reproducible for both 0.9.2 reports.
    const evidence = () => ({
      scope: "本机已确认的通行关系，仅解释以下结果，禁止推算路径",
      evidence: [text.slice(0, 1800)],
      objects:
        rows
          ?.slice(0, 80)
          .map(({ name, basis, value }) => ({ name, basis, value })) ?? [],
    });
    const checks = trip
      ? trip.status === "资料不足"
        ? [
            "先核对起终点名称和可见范围，资料不足时无法判定能否通行。",
            "检查沿途道路的方向和交点是否已经确认。",
          ]
        : trip.status === "可达"
          ? [
              "按行驶顺序核对沿途方向和转向标志。",
              "本机按路段数查找路径，比较行程时间还需要速度和延误数据。",
            ]
          : [
              "在「连接与通行」中核对阻断处的分段方向。",
              "按驶入、驶出顺序核对转向禁令，反向通行需单独查询。",
              "检查两条道路在交点处是否共享节点，图面相交不能证明连通。",
            ]
      : check && rows?.length
        ? [
            "先定位警告项，结合现场情况逐项复核。",
            "核对断面记录，未填的交通量不能按零处理。",
          ]
        : rows?.length
          ? [
              "正向沿绘制顺序，反向与绘制顺序相反。请按路段核对车道数。",
              "转出禁令按驶入段统计，具体禁止转向可在「连接与通行」中核对。",
              "判断实际通行能力还需核对断面数据，不能只看车道数。",
            ]
          : [];
    return {
      project,
      refs,
      parts: [{ text, refs, rows }],
      summary: () => JSON.stringify(evidence()),
      reviewSummary: () =>
        JSON.stringify({
          ...evidence(),
          scope: trip ? "本次起终点的本机查询结果" : source,
          trip,
          truncated: text.length > 1800 || (rows?.length ?? 0) > 80,
          checks,
        }),
      canReview: checks.length > 0,
    };
  }
  if (match) {
    const nodes = new Set(edges.flatMap((s) => [s.from, s.to]));
    const resolve = (name: string) => {
      const ns =
        p.topology.labels?.filter(
          (l) => nodes.has(l.node) && l.name === name,
        ) ?? [];
      if (ns.length > 1) throw Error(name + " 有重名节点，请先区分名称");
      return ns[0]?.node ?? "";
    };
    const result = route(p, resolve(match[1]), resolve(match[2]));
    trip = { origin: match[1], destination: match[2], status: result.status };
    return answer(
      result.text +
        (result.text.includes("起终点尚未确认")
          ? "。请在道路属性「连接与通行」为起终点命名。"
          : ""),
      result.refs,
    );
  }
  const chosen = /上次|上轮|刚才|它们|它的/.test(text) ? last : selection;
  const names = [...new Set(list.map((i) => i.name).filter(Boolean))].sort(
    (a, b) => b.length - a.length,
  );
  let rest = text;
  const targets = names
    .flatMap((name) => {
      if (!rest.includes(name)) return [];
      rest = rest.replaceAll(name, "");
      const hits = list.filter((i) => i.name === name);
      if (hits.length > 1) {
        const exact = hits.filter((i) => chosen.includes(i.id));
        if (exact.length !== 1) throw new Clarify("道路重名，请先选择", hits);
        return exact;
      }
      return hits;
    })
    .sort((a, b) => text.indexOf(a.name) - text.indexOf(b.name));
  if (
    !targets.length &&
    !/最[东西南北]/.test(text) &&
    !(/检查.*路网|路网诊断/.test(text) && !/选中|选区/.test(text))
  ) {
    targets.push(...list.filter((i) => chosen.includes(i.id)));
    source = chosen === last ? "上轮引用的道路" : "当前选中的道路";
  }
  if (!targets.length && /最[东西南北]/.test(text)) {
    source = "按方位匹配的道路";
    const axis = /最[东西]/.test(text) ? "x" : "y",
      sign = /最[东南]/.test(text) ? -1 : 1;
    const val = (i: (typeof list)[number]) =>
      (i.points.reduce((v, a) => v + a[axis], 0) / i.points.length) * sign;
    const min = Math.min(...list.map(val));
    targets.push(...list.filter((i) => val(i) === min));
  }
  const ids = targets.map((i) => i.id);
  if (
    !ids.length &&
    (info || check) &&
    /选中|选区|上次|上轮|刚才|它们|它的/.test(text)
  )
    return answer("没有可核对的引用，请先选中可编辑道路。");
  if (!ids.length) source = "全部可编辑道路";
  if (info && /影响/.test(text)) source += "及直接相接路段";
  if (check) {
    const findings = diagnose(p).filter(
      (f) => !ids.length || f.refs.some((r) => ids.includes(r)),
    );
    return answer(
      "可编辑范围 · " + findings.length + " 项待核对",
      [...new Set(findings.flatMap((f) => f.refs))],
      findings.map((f) => ({
        id: f.refs[0],
        name: f.code,
        value: f.level,
        basis: f.basis,
      })),
    );
  }
  const selected = edges.filter((s) => ids.includes(s.road.id));
  if (info) {
    if (byDirection) {
      const hits = edges.filter(
        (s) =>
          (!ids.length || ids.includes(s.road.id)) &&
          (/双向/.test(text)
            ? s.direction === "bidirectional"
            : s.direction === "forward" || s.direction === "reverse"),
      );
      selected.splice(0, selected.length, ...hits);
      if (!hits.length) return answer("范围内没有对应的已确认方向");
    }
    if (!selected.length) return answer("请先指定道路或选区");
    const affected = /影响/.test(text)
      ? edges.filter((s) =>
          selected.some((x) => touches(x, s.from) || touches(x, s.to)),
        )
      : selected;
    return answer(
      (/影响/.test(text)
        ? "直接相接范围，需复核进出方向和转向，未预测流量变化"
        : "按绘制顺序") +
        " · " +
        affected.length +
        " 段",
      [...new Set(affected.map((s) => s.road.id))],
      affected.map((s) => ({
        id: s.road.id,
        name: describe(s),
        value: {
          none: "待确认",
          forward: "正向",
          reverse: "反向",
          bidirectional: "双向",
        }[s.direction],
        basis:
          "正向 " +
          (s.forward ?? "未填") +
          " / 反向 " +
          (s.reverse ?? "未填") +
          " 车道，转出禁令 " +
          p.topology.bans.filter((b) => b.in === s.id).length +
          " 项",
      })),
    );
  }
  if (readonly)
    return answer("只读问答不会修改道路。请切换自动或仅本机后预览。");
  const single = /拆分|单行|双向通行/.test(text);
  if (ids.length !== (single ? 1 : 2))
    return answer(
      single ? "请指定一条道路" : "请指定两条道路或在画布选中两条道路",
    );
  const k = Number(text.match(/第(\d+)段/)?.[1] ?? 1) - 1;
  if (single && selected.length > 1 && !/第\d+段|整条/.test(text))
    return answer("请指定第几段或整条道路");
  if (!single && meetings(targets[0], targets[1]).length > 1)
    return answer("有多个接入候选，请在道路属性中按位置选择", ids);
  const next = /拆分/.test(text)
    ? split(p, ids[0], k)
    : single
      ? configure(p, ids[0], /整条/.test(text) ? -1 : k, {
          direction: /双向/.test(text)
            ? "bidirectional"
            : /反向/.test(text)
              ? "reverse"
              : "forward",
        })
      : join(p, ids[0], ids[1], /跨越/.test(text) ? "over" : "join");
  return answer(text + " · " + impact(p, next), ids, undefined, next);
}
