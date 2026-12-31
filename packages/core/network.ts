import { editable } from "./drawing.ts";
import {
  type Item,
  type Project,
  type Pt,
  ratio,
  dist,
  mix,
  midpoint,
} from "./model.ts";
import { inspect, sides, timeline } from "./signals.ts";
import { Clarify } from "./agent.ts";

// Questions use a separate channel with no edit tools. Explicit edit and find
// requests still use the normal planner ("选中" can also describe the subject).
export function networkQuestion(raw: string) {
  const t = raw.replace(/\s/g, "");
  if (
    /(找出|查找|指出|识别|发现|看看|分析|检查).*(问题|风险|不足|不合理|错误|隐患)/.test(
      t,
    ) &&
    !/并修改|并删除|并修复/.test(t)
  )
    return true;
  if (
    /帮我让|帮我把|能(?:不能|否)?帮我(?:画|改|建|设置|加|删除|调整)|可以帮我(?:画|改|建|设置|加|删除|调整)/.test(
      t,
    ) &&
    !/如果|假如|为什么|怎么|如何/.test(t)
  )
    return false;
  if (
    /^(?:请|帮我|请帮我)?(?:定位|选择|选中(?!的)|找出|查找|筛选|导出|保存|显示|隐藏)/.test(
      t,
    )
  )
    return false;
  if (
    /为什么|为何|建议|是否|能否通行|怎么|如何|如果|合理吗|有没有|有问题吗|会不会|假如|哪些|哪条|哪个|多少|几条|几个|几处|几车道|哪儿|哪里|什么|谁|有无|怎么样|吗[?？]?$/.test(
      t,
    ) &&
    !/能(?:不能|否)?帮我|可以帮我|帮我让/.test(t)
  )
    return true;
  if (
    /改为|改成|设为|设置|设成|调整|加粗|删除|移除|复制|画一|绘制|创建|新建|提高|减少|增加|降低|应用|显示|隐藏|改名|标出|标红|选出来/.test(
      t,
    )
  )
    return false;
  return /检查|体检|诊断|识别.*(?:问题|风险|错误|缺陷|路网)|分析|统计|评价|解释|评估|对比|比较|看看|瓶颈|缺什么|拥堵|饱和度最|流量最|路网概况|总结|概括|读懂|介绍.*路网|呢[?？]?$|[?？]$|有几|哪几|哪一|说说|指出.*问题|优化建议|谁更|能不能到/.test(
    t,
  );
}

const radius = 10;
function close(q: Pt, a: Pt, b: Pt) {
  const x = b.x - a.x,
    y = b.y - a.y;
  const u = ((q.x - a.x) * x + (q.y - a.y) * y) / (x * x + y * y || 1);
  return dist(q, mix(a, b, Math.max(0, Math.min(1, u)))) <= radius;
}
// Same cubic as model.path. Flatten only for proximity, never infer junction IDs.
function segments(road: Item) {
  const pts = road.points,
    lines: Pt[] = [pts[0]];
  for (let j = 1; j < pts.length; j++) {
    const a = pts[j - 1],
      b = pts[j],
      prev = pts[j - 2] ?? a,
      next = pts[j + 1] ?? b;
    if (road.smooth && pts.length > 2) {
      const c = { x: a.x + (b.x - prev.x) / 6, y: a.y + (b.y - prev.y) / 6 };
      const d = { x: b.x - (next.x - a.x) / 6, y: b.y - (next.y - a.y) / 6 };
      for (let k = 1; k < 16; k++) {
        const t = k / 16,
          mid = mix(c, d, t);
        lines.push(
          mix(mix(mix(a, c, t), mid, t), mix(mid, mix(d, b, t), t), t),
        );
      }
    }
    lines.push(b);
  }
  return lines;
}

function relations(roads: Item[], junctions: Item[]) {
  const near = new Map<string, Item[]>();
  for (const i of [...roads, ...junctions]) near.set(i.id, []);
  const ordered = [...junctions].sort((a, b) => a.points[0].x - b.points[0].x);
  if (!ordered.length) return near;
  for (const road of roads) {
    const pts = segments(road),
      seen = new Set<Item>();
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1],
        b = pts[k];
      let lo = 0,
        hi = ordered.length;
      while (lo < hi) {
        const m = (lo + hi) >>> 1;
        if (ordered[m].points[0].x < Math.min(a.x, b.x) - radius) lo = m + 1;
        else hi = m;
      }
      for (let j = lo; j < ordered.length; j++) {
        const node = ordered[j],
          q = node.points[0];
        if (q.x > Math.max(a.x, b.x) + radius) break;
        if (
          q.y < Math.min(a.y, b.y) - radius ||
          q.y > Math.max(a.y, b.y) + radius ||
          seen.has(node) ||
          !close(q, a, b)
        )
          continue;
        seen.add(node);
        near.get(node.id)!.push(road);
      }
    }
    near.set(road.id, [...seen]);
  }
  return near;
}

const directions = {
  forward: "沿绘制方向",
  reverse: "逆绘制方向",
  bidirectional: "双向",
  none: "未标方向",
};
const label = (i: Item) =>
  i.name.trim().slice(0, 80) ||
  (i.kind === "road" ? "未命名道路" : "未命名路口");
const names = (items: Item[]) =>
  items.slice(0, 5).map(label).join("、") +
  (items.length > 5 ? "等 " + items.length + " 项" : "");
const vcText = (n: number) => (n < 1 && n >= 0.995 ? "<1.00" : n.toFixed(2));
export type ReviewRow = {
  id: string;
  name: string;
  value: string;
  basis: string;
};
type Part = { text: string; refs: string[]; rows?: ReviewRow[] };

export function reviewNetwork(
  p: Project,
  raw: string,
  selection: string[] = [],
  last: string[] = [],
) {
  const text = raw.replace(/\s/g, "");
  const list = editable(p).filter((i) => i.kind !== "label");
  if (!list.length)
    throw new Clarify(
      "暂无可编辑的道路或路口。请先画路、打开工程或检查图层状态。底图仅供参考。",
    );
  const selected = new Set(selection);
  // Consume longer names first, without matching 横路1 inside 横路10.
  const norm = (i: Item) => i.name.replace(/\s/g, "");
  let unmatched = text;
  const labels = new Set<string>();
  for (const name of [...new Set(list.map(norm))]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)) {
    if (!unmatched.includes(name)) continue;
    if (
      /\d$/.test(name) &&
      unmatched
        .split(name)
        .slice(1)
        .every((s) => /^\d/.test(s))
    )
      continue;
    labels.add(name);
    unmatched = unmatched.replaceAll(name, "\0");
  }
  const matches = list.filter((i) => labels.has(norm(i)));
  const focus = matches.filter((i) => {
    const group = matches.filter((j) => norm(j) === norm(i));
    if (group.length === 1) return true;
    const pick = group.filter((j) => selected.has(j.id));
    if (pick.length !== 1)
      throw new Clarify("有多个「" + label(i) + "」，请点选一个再问。", group);
    return pick[0] === i;
  });
  const follow =
    /^(?:那|那么)?(?:它们?|刚才|上面|上一个|这几条)|^(?:为什么|为何|怎么改善|怎么办|怎么解决|原因|怎么优化)[呢啊?？。]*$/.test(
      text,
    );
  const pointed =
    /选中|选区|所选|这条|这段|这座|这个路口|这些路|该路口|该路段/.test(text);
  const global = /全图|全网|整个路网|所有道路|全路网/.test(text);
  const ids = new Set(
    follow && last.length ? last : selection.length ? selection : last,
  );
  if (!focus.length && !global && (pointed || follow)) {
    focus.push(...list.filter((i) => ids.has(i.id)));
    if (!focus.length) throw new Clarify("请先选中要问的道路或路口。");
  }
  if (
    !focus.length &&
    /[「“].+?[」”]|(?:路|大道|街|路口)\d*的(?:流量|交通量|容量|车道|饱和度|V\/C|周期|配时)/i.test(
      text,
    ) &&
    !/道路的|路网的|所有|各条|各个|全图|哪条|哪些|哪一|哪个|哪几|每条|每个/.test(
      text,
    )
  )
    throw new Clarify("未匹配到指定名称，请在图上选中道路或路口再问。");

  const roads = list.filter((i) => i.kind === "road"),
    nodes = list.filter((i) => i.kind === "junction");
  const near = relations(roads, nodes),
    plans = new Map(p.plans.map((v) => [v.junctionId, v]));
  const lookup = new Map(list.map((i) => [i.id, i]));
  const linked = new Map<string, string[]>();
  const misplaced = new Set<Item>();
  for (const node of nodes) {
    const plan = plans.get(node.id);
    plan?.arms.forEach((arm, j) => {
      const road = arm.roadId && lookup.get(arm.roadId);
      if (!road) return;
      if (!near.get(node.id)!.includes(road)) misplaced.add(node);
      for (const [a, b] of [
        [node, road],
        [road, node],
      ]) {
        const links = linked.get(a.id) ?? [];
        links.push(sides[j] + "进口 → " + label(b));
        linked.set(a.id, links);
      }
    });
  }
  const parts: Part[] = [];
  function add(text: string, items: Item[] = []) {
    parts.push({ text, refs: items.map((i) => i.id) });
  }
  const scope = focus.length ? focus : list;
  const rs = scope.filter((i) => i.kind === "road"),
    js = scope.filter((i) => i.kind === "junction");
  const ranked = rs
    .filter((i) => ratio(i, p) !== null)
    .sort((a, b) => ratio(b, p)! - ratio(a, p)!);
  const high = ranked.filter((i) => ratio(i, p)! >= 1);
  const missing = rs.filter((i) => ratio(i, p) === null);
  const gaps = js.filter((i) => near.get(i.id)!.length < 2);
  const onlyVolume =
    /交通量|流量|车流/.test(text) && !/饱和|v\/?c|拥堵|瓶颈/i.test(text);
  const detail = (i: Item) => {
    const r = ratio(i, p);
    return (
      label(i) +
      " · " +
      (i.volume ?? "未填") +
      " veh/h ÷ (" +
      (i.lanes ?? "未填") +
      " 车道 × " +
      (i.capacity ?? p.capacity) +
      (i.capacity === null ? " 默认" : "") +
      ")" +
      (r === null ? " · V/C 缺数据" : " = V/C " + vcText(r))
    );
  };
  function junction(i: Item) {
    const plan = plans.get(i.id);
    if (!plan) return "未应用配时方案";
    const issues = inspect(plan);
    return (
      "周期 " +
      timeline(plan.phases).cycle +
      " 秒 · " +
      plan.phases.length +
      " 相位" +
      (issues.length ? " · " + issues[0].text : "")
    );
  }
  const caution =
    "按图面 " + radius + " px 以内估算邻近，不能据此确认连通或转向。";
  const reference = "V/C 按录入值计算，不能证明实际拥堵。";
  const many = scope.length > 6;
  let refs = focus.map((i) => i.id);
  const threshold = text.match(
    /(?:v\/?c|饱和度)(?:为)?(大于等于|不低于|>=|≥|超过|高于|大于|>|低于|小于|<)(\d+(?:\.\d+)?)/i,
  );
  const spatial =
    /附近|经过|相邻|相连|关联|连接|交汇|交叉|连通|通行|到达|怎么走|通往|断头|孤立|走到|可达|能.*到|从.+到/.test(
      text,
    );
  const signal = /相位|周期|配时|信号/.test(text);
  add(
    (focus.length ? "指定范围" : "可编辑路网") +
      " · " +
      rs.length +
      " 条道路 · " +
      js.length +
      " 个路口" +
      (rs.length ? " · " + ranked.length + " 条可算 V/C" : ""),
  );
  if (
    /(?:流量|交通量|车流量)(?:为|是|等于|=)?(?:0(?![.\d])|零)|零流量/.test(text)
  ) {
    const items = rs.filter((i) => i.volume === 0);
    add(
      "交通量为零的道路有 " +
        items.length +
        " 条" +
        (items.length ? "，" + names(items) : "") +
        "。未填值不计入。",
      items,
    );
    refs = items.map((i) => i.id);
  } else if (threshold) {
    const n = Number(threshold[2]),
      op = threshold[1];
    const items = ranked.filter((i) =>
      /^(低于|小于|<)$/.test(op)
        ? ratio(i, p)! < n
        : /等于|不低于|>=|≥/.test(op)
          ? ratio(i, p)! >= n
          : ratio(i, p)! > n,
    );
    add(
      "V/C " +
        op +
        " " +
        n +
        " 的道路有 " +
        items.length +
        " 条" +
        (items.length ? "，" + names(items) : ""),
      items,
    );
    refs = items.map((i) => i.id);
  } else if (
    /未填|缺少|缺失|缺数据|缺哪些|没填|没录|缺什么|不完整|算不出|缺交通量|缺流量|缺车道/.test(
      text,
    )
  ) {
    const items = onlyVolume
      ? rs.filter((i) => i.volume === null)
      : /车道/.test(text)
        ? rs.filter((i) => i.lanes === null)
        : missing;
    add(
      items.length +
        " 条缺数据" +
        (items.length
          ? "\n" +
            items
              .slice(0, 5)
              .map(
                (i) =>
                  label(i) +
                  " · 缺" +
                  [
                    i.volume === null ? "交通量" : "",
                    i.lanes === null ? "车道数" : "",
                  ]
                    .filter(Boolean)
                    .join("和"),
              )
              .join("\n")
          : ""),
      items,
    );
    refs = items.map((i) => i.id);
    const zeros = rs.filter((i) => i.volume === 0);
    if (zeros.length && (onlyVolume || !/车道/.test(text)))
      add(names(zeros) + " 已填写交通量 0 veh/h，参与计算时按零处理。", zeros);
  } else if (/单行|单向|双向/.test(text)) {
    const both = text.includes("双向");
    const items = rs.filter((i) =>
      both
        ? i.direction === "bidirectional"
        : i.direction === "forward" || i.direction === "reverse",
    );
    add(
      "标注" +
        (both ? "双向" : "单向") +
        "的道路有 " +
        items.length +
        " 条" +
        (items.length ? "，" + names(items) : ""),
      items,
    );
    refs = items.map((i) => i.id);
  } else if (
    /最高|最大|最小|最低|最堵|最拥堵|哪条.*(?:高|大|堵|忙)|瓶颈|排名|排行|谁.*(?:高|大|堵|忙)/.test(
      text,
    )
  ) {
    const sorted = onlyVolume
      ? rs
          .filter((i) => i.volume !== null)
          .sort((a, b) => b.volume! - a.volume!)
      : ranked;
    const low = /最小|最低/.test(text);
    if (low) sorted.reverse();
    const value = (i: Item) => (onlyVolume ? i.volume : ratio(i, p));
    const top = sorted.filter((i) => value(i) === value(sorted[0]));
    refs = top.map((i) => i.id);
    if (!sorted.length)
      add(
        "缺少可比较的" + (onlyVolume ? "交通量" : " V/C") + " 数据，无法排名。",
        rs,
      );
    else {
      add(
        (onlyVolume ? "交通量" : "V/C") +
          (low ? "最低" : "最高") +
          (top.length > 1 ? "（" + top.length + " 条并列）" : "") +
          "\n" +
          top.slice(0, 4).map(detail).join("\n"),
        top,
      );
      if (/排名|排行/.test(text) && top.length < sorted.length)
        add(
          "其后依次为\n" +
            sorted
              .slice(top.length, top.length + 5)
              .map(detail)
              .join("\n"),
        );
      add(
        "已比较 " +
          sorted.length +
          " 条，排除 " +
          (rs.length - sorted.length) +
          " 条缺数据道路。" +
          reference,
      );
    }
  } else if (focus.length || signal || spatial) {
    const target = focus.length
      ? focus
      : signal
        ? js
        : /孤立|断头/.test(text)
          ? gaps
          : js;
    if (!target.length)
      add(signal ? "范围内没有可检查的路口。" : "没有匹配的路口标记。");
    for (const i of target.slice(0, 6)) {
      const around = near.get(i.id)!;
      const plan = plans.get(i.id);
      const lines = [
        i.kind === "road"
          ? detail(i) + " · " + directions[i.direction ?? "none"]
          : label(i) + " · " + junction(i),
      ];
      if (signal && plan)
        lines.push(
          plan.phases
            .slice(0, 6)
            .map((ph) => ph.name + " 绿 " + ph.green + " 秒")
            .join("，"),
        );
      if (linked.has(i.id))
        lines.push("方案关联 · " + linked.get(i.id)!.slice(0, 6).join("，"));
      if (spatial || i.kind === "junction" || around.length)
        lines.push(
          "图面邻近 · " +
            (names(around) || "未发现") +
            (i.kind === "junction" && around.length < 2 ? "，请核对位置" : ""),
        );
      if ((ratio(i, p) ?? 0) >= 1)
        lines.push(
          "录入交通量已达到或超过总容量，请核对时段、车道及单车道容量。",
        );
      add(lines.join("\n"), [i]);
    }
    if (target.length > 6)
      add("共 " + target.length + " 项，仅列前 6 项。", target);
    if (spatial || target.some((i) => near.get(i.id)!.length)) add(caution);
    if (rs.length) add(reference);
  } else {
    if (js.length || /结构|组成|概况|介绍|总结|概括/.test(text)) {
      const signed = rs.filter(
        (i) => i.direction && i.direction !== "none",
      ).length;
      add(
        signed +
          " 条道路已标方向，" +
          js.filter((i) => plans.has(i.id)).length +
          " 个路口已应用配时方案。" +
          (js.length
            ? "图面附近有至少两条道路的路口共 " +
              (js.length - gaps.length) +
              " 个。"
            : "未绘制路口标记。"),
      );
    }
    if (high.length) {
      const top = high.slice(0, 5);
      parts.push({
        text:
          "优先复核 · " +
          high.length +
          " 条 V/C ≥ 1" +
          (high.length > 5 ? "（列前 5 条）" : "") +
          "\n" +
          top.map(detail).join("\n"),
        refs: high.map((i) => i.id),
        rows: top.map((i) => ({
          id: i.id,
          name: label(i),
          value: "V/C " + vcText(ratio(i, p)!),
          basis:
            i.volume +
            " veh/h ÷ (" +
            i.lanes +
            " × " +
            (i.capacity ?? p.capacity) +
            (i.capacity === null ? " 默认" : "") +
            ")",
        })),
      });
      add("请先核对流量时段、车道数和单车道容量。");
    } else if (ranked.length)
      add("当前最高 · " + detail(ranked[0]), [ranked[0]]);
    if (missing.length)
      add(
        "待补数据 · " +
          missing.length +
          " 条\n" +
          names(missing) +
          "\n缺交通量 " +
          rs.filter((i) => i.volume === null).length +
          " 条，缺车道数 " +
          rs.filter((i) => i.lanes === null).length +
          " 条。",
        missing,
      );
    if (gaps.length)
      add(
        "位置待核 · " +
          gaps.length +
          " 个路口附近不足两条道路\n" +
          names(gaps) +
          "\n" +
          caution,
        gaps,
      );
    const pending = scope.filter(
      (i) => i.recognition && !i.recognition.reviewed,
    );
    if (pending.length) add("识别来源尚未复核 · " + names(pending), pending);
    if (!many && !high.length && !missing.length && ranked.length > 1)
      add("其余道路\n" + ranked.slice(1).map(detail).join("\n"));
    if (rs.length) add(reference);
    refs = (
      high.length
        ? high
        : missing.length
          ? missing
          : gaps.length
            ? gaps
            : ranked.slice(0, 1)
    ).map((i) => i.id);
  }

  const offsets = js.filter((i) => misplaced.has(i));
  if (offsets.length)
    add(
      "方案与图面位置待核 · " +
        names(offsets) +
        " 的部分进口关联道路离路口标记超过 " +
        radius +
        " px，请核对关联或位置。",
      offsets,
    );
  // Bound the external snapshot separately from whole-scope local calculations.
  function summary() {
    const ordered = Array.from(
      new Set([
        ...focus,
        ...refs.flatMap((id) => lookup.get(id) ?? []),
        ...focus.flatMap((i) => near.get(i.id)!.slice(0, 10)),
        ...offsets,
        ...high,
        ...gaps,
        ...missing,
        ...scope,
      ]),
    ).slice(0, 80);
    return JSON.stringify({
      scope:
        "当前可编辑道路和路口。图面邻近不代表连通。单车道容量单位 veh/h/车道。",
      counts: {
        roads: roads.length,
        junctions: nodes.length,
        omitted: list.length - ordered.length,
      },
      evidence: parts.map((part) => part.text.slice(0, 900)),
      objects: ordered.map((i) => {
        const pts = i.points,
          at = (q: Pt) => [Math.round(q.x), Math.round(q.y)];
        const plan = plans.get(i.id);
        return {
          name: label(i),
          kind: i.kind,
          focus: focus.includes(i),
          selected: selected.has(i.id),
          position: at(midpoint(pts)),
          near10px: near.get(i.id)!.slice(0, 10).map(label),
          planLinks: linked.get(i.id)?.slice(0, 10),
          unreviewed: i.recognition && !i.recognition.reviewed,
          ...(i.kind === "road"
            ? {
                ends: [at(pts[0]), at(pts[pts.length - 1])],
                volume: i.volume,
                volumeStatus:
                  i.volume === null
                    ? "未填交通量"
                    : i.volume === 0
                      ? "已填零流量"
                      : "已填交通量",
                lanes: i.lanes,
                capacity: i.capacity ?? p.capacity,
                usesDefault: i.capacity === null,
                direction: directions[i.direction ?? "none"],
                vc: ratio(i, p),
              }
            : {
                signal: junction(i),
                phases: plan?.phases.slice(0, 8).map((ph) => ({
                  name: ph.name.slice(0, 80),
                  green: ph.green,
                  yellow: ph.yellow,
                  red: ph.red,
                  moves: ph.moves,
                })),
              }),
        };
      }),
    });
  }
  return { parts, refs, summary };
}
