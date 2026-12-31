import test from "node:test";
import assert from "node:assert/strict";
import { strToU8, strFromU8, zipSync, unzipSync } from "fflate";
import { blank, item, validate } from "../packages/core/model.ts";
import { pack, unpack } from "../packages/project/files.ts";
import { graph } from "../packages/core/topology.ts";
const road = (name, ...pts) =>
  item(
    "road",
    name,
    pts.map(([x, y]) => ({ x, y })),
  );
const archive = (p, version) =>
  zipSync({
    "manifest.json": strToU8(JSON.stringify({ format: "viaflow", version })),
    "project.json": strToU8(JSON.stringify(p)),
  });
for (const v of [1, 2, 3])
  test("历史 ZIP " + v + " 重开保持独立端点、样式和断面", () => {
    const p = blank();
    delete p.topology;
    p.items = [
      { ...road("同名", [0, 0], [15, 5], [30, 0]), volume: 0, smooth: true },
      road("同名", [30, 0], [60, 0]),
    ];
    if (v < 3) delete p.plans;
    if (v === 1) {
      delete p.layers;
      p.items.forEach((i) => delete i.layerId);
    } else p.layers[0].locked = true;
    const src = archive(p, v),
      copy = src.slice(),
      a = unpack(src),
      bytes = pack(a),
      b = unpack(bytes);
    assert.equal(
      JSON.parse(strFromU8(unzipSync(bytes)["manifest.json"])).version,
      4,
    );
    assert.notEqual(a.id, b.id);
    assert.deepEqual({ ...b, id: a.id }, a);
    assert.deepEqual(src, copy);
    assert.deepEqual(
      a.items.map((i) => i.volume),
      [0, null],
    );
    assert.equal(b.items[0].smooth, true);
    const s = graph(b);
    assert.equal(s.length, 2);
    assert.notEqual(s[0].to, s[1].from);
    assert.equal(s[0].direction, "none");
  });
test("v4 拒绝残缺结构、重复 ID 和断引用", () => {
  const p = blank();
  p.items = [road("甲", [0, 0], [20, 0])];
  for (const topology of [
    null,
    undefined,
    {},
    { ...p.topology, roads: [{ roadId: "missing" }] },
    { ...p.topology, bans: [{}] },
  ])
    assert.throws(() => unpack(archive({ ...p, topology }, 4)));
  assert.throws(() => validate({ ...p, items: [...p.items, ...p.items] }));
});
import {
  join,
  split,
  merge,
  sharedMove,
  nameNode,
  configure,
  restrict,
} from "../packages/core/links.ts";
import { route, diagnose } from "../packages/core/routes.ts";
import { askMap } from "../packages/core/questions.ts";
test("三横四纵及支路 7/31 → 8/33", () => {
  let p = blank();
  const rows = [100, 200, 300].map((y) => road("横" + y, [0, y], [550, y])),
    cols = [100, 200, 300, 400].map((x) => road("纵" + x, [x, 0], [x, 400]));
  p.items = [...rows, ...cols];
  for (const a of rows) for (const b of cols) p = join(p, a.id, b.id, "join");
  assert.equal(graph(p).length, 31);
  const c = road("支路", [50, 50], [50, 100]);
  const q = join({ ...p, items: [...p.items, c] }, c.id, rows[0].id, "join");
  assert.equal(graph(q).length, 33);
  assert.equal(q.items.length, 8);
  assert.deepEqual(graph(unpack(pack(q))), graph(q));
  assert.equal(graph(p).length, 31);
});
export function campus() {
  const a = road("主路", [0, 100], [200, 100]),
    b = road("北门支路", [100, 0], [100, 100]);
  let p = join({ ...blank(), items: [a, b] }, b.id, a.id, "join");
  for (const r of p.items)
    p = configure(p, r.id, -1, {
      direction: "bidirectional",
      forward: 2,
      reverse: 1,
    });
  const [l, r, n] = graph(p);
  for (const [s, node, name] of [
    [l, l.from, "西门"],
    [r, r.to, "南门"],
    [n, n.from, "北门"],
  ])
    p = nameNode(p, s.road.id, node, name);
  return p;
}
test("校园禁转、逆向、重开与共用点保护", () => {
  const p = campus(),
    [l, r, n] = graph(p);
  const q = restrict(p, { in: n.id, out: r.id, node: n.to });
  assert.equal(route(q, n.from, r.to).status, "已知不可达");
  assert.equal(route(q, r.to, n.from).status, "可达");
  assert.equal(route(unpack(pack(q)), n.from, r.to).status, "已知不可达");
  const moved = sharedMove(p, [
    p.items[0],
    { ...n.road, points: [n.points[0], { x: 111, y: 111 }] },
  ]);
  assert.deepEqual(moved.project.items[0].points[1], { x: 111, y: 111 });
  assert.throws(() => merge(p, l.road.id, 0));
  const d = split(q, r.road.id, 1);
  assert.equal(graph(d).length, 4);
  assert.equal(graph(merge(d, r.road.id, 1)).length, 3);
  assert.throws(() => join(q, l.road.id, n.road.id, "over"));
  const over = join(p, l.road.id, n.road.id, "over");
  assert.equal(route(over, n.from, r.to).status, "已知不可达");
  assert.equal(
    route(join(p, l.road.id, n.road.id, "pending"), n.from, r.to).status,
    "资料不足",
  );
});
test("诊断定位、无权操作与只读保护", () => {
  const p = campus(),
    [a, b] = p.items;
  const q = {
    ...p,
    items: [
      ...p.items,
      road("重复", [100, 0], [100, 100]),
      road("短", [204, 100], [207, 100]),
    ],
  };
  const issues = diagnose(q);
  for (const code of [
    "重复线段",
    "端点缝隙",
    "短段",
    "孤立子网",
    "方向待确认",
    "断面缺项",
    "车道变化",
  ])
    assert(
      issues.some((i) => i.code === code && i.refs.length),
      code,
    );
  assert.equal(askMap(p, "将主路整条改成单行").project, p);
  assert.notEqual(askMap(p, "将主路整条改成单行", [], [], false).project, p);
  const hidden = { ...p, items: [a, { ...b, locked: true }] };
  assert.throws(() => join(hidden, a.id, b.id, "over"));
  assert.match(askMap(hidden, "从北门到南门吗").parts[0].text, /尚未确认/);
});
// Fixed independent three-arm oracle. Index order W→S, W→N, S→W, S→N, N→W, N→S.
// + means reachable, - blocked. Each scenario includes all six OD pairs and
// three segment fact questions. No selection except fact 2, no edits permitted.
const cases = [
  ["+++", "++++++"],
  ["F++", "++-+-+"],
  ["R++", "--++++"],
  ["+F+", "++--++"],
  ["+R+", "-++++-"],
  ["++F", "+-+-++"],
  ["++R", "++++--"],
  ["FFF", "+----+"],
  ["RRR", "--++--"],
  ["+++", "+++++-", [2, 1]],
  ["+++", "-+++++", [0, 1]],
  ["+++", "+++-++", [1, 2]],
];
for (const [index, [rules, answers, ban]] of cases.entries()) {
  const p0 = campus();
  const dirs = { "+": "bidirectional", F: "forward", R: "reverse" };
  let p = p0;
  for (const [i, s] of graph(p0).entries())
    p = configure(p, s.road.id, i === 2 ? 0 : i, { direction: dirs[rules[i]] });
  const g = graph(p);
  if (ban)
    p = restrict(p, { node: g[0].to, in: g[ban[0]].id, out: g[ban[1]].id });
  const names = ["西门", "南门", "北门"],
    maneuvers = ["直行", "左转", "直行", "右转", "右转", "左转"];
  for (const [j, [a, b]] of [
    [0, 1],
    [0, 2],
    [1, 0],
    [1, 2],
    [2, 0],
    [2, 1],
  ].entries()) {
    const question = "从" + names[a] + "能开车到" + names[b] + "吗";
    test("关系 " + index + " " + question, () => {
      const before = structuredClone(p),
        answer = askMap(p, question);
      const ok = answers[j] === "+",
        part = answer.parts[0];
      assert.equal(part.text.split(" · ")[0], ok ? "可达" : "已知不可达");
      assert(part.refs.includes(g[a].road.id));
      if (ok) {
        assert.deepEqual(part.refs, [...new Set([g[a].road.id, g[b].road.id])]);
        assert.equal(part.text.split(" → " + maneuvers[j] + " ").length, 2);
        assert(!part.text.includes("米"));
      } else assert.match(part.text, /逆行|禁转/);
      assert.equal(answer.project, p);
      assert.deepEqual(p, before);
    });
  }
  for (const [i, text] of [
    "主路通行方向",
    "选中的分向车道",
    "它的路段详情",
  ].entries()) {
    test("事实 " + index + " " + text, () => {
      const before = structuredClone(p),
        id = g[i].road.id;
      const a = askMap(p, text, i === 1 ? [id] : [], i === 2 ? [id] : []);
      assert.deepEqual(a.refs, [id]);
      assert.deepEqual(
        a.parts[0].rows.map((r) => [r.id, r.value, r.basis]),
        (i === 2 ? [2] : [0, 1]).map((k) => [
          id,
          { "+": "双向", F: "正向", R: "反向" }[rules[k]],
          "正向 2 / 反向 1 车道，转出禁令 " + (ban?.[0] === k ? 1 : 0) + " 项",
        ]),
      );
      assert.equal(a.project, p);
      assert.deepEqual(p, before);
    });
  }
}
test("错误样本：断链、重复关系、冲突与合法对照", () => {
  const p = campus(),
    [a, b, n] = graph(p);
  const q = restrict(p, { node: a.to, in: n.id, out: a.id });
  const mutations = [
    (t) => (t.roads[0].roadId = "lost"),
    (t) => t.roads.push(t.roads[0]),
    (t) => (t.roads[0].segments = []),
    (t) => (t.roads[0].segments[0].id = a.id),
    (t) => (t.roads[0].segments[0].end = 0),
    (t) => (t.roads[0].segments[0].from = n.to),
    (t) => (t.roads[0].segments[0].to = a.from),
    (t) => (t.roads[0].segments[0].direction = "both"),
    (t) => (t.roads[0].segments[0].forward = -1),
    (t) => (t.roads[0].segments[0].reverse = 1.5),
    (t) => t.bans.push(t.bans[0]),
    (t) => (t.bans[0].node = "lost"),
    (t) => (t.bans[0].out = "lost"),
    (t) => (t.bans[0].in = a.id),
    (t) => t.crossings.push({ a: a.road.id, b: n.road.id, kind: "over" }),
    (t) => t.crossings.push({ a: a.road.id, b: "lost", kind: "pending" }),
    (t) => t.labels.push(t.labels[0]),
    (t) => (t.labels[0].node = "lost"),
    (t) => (t.meters = -1),
    (t) => (t.roads[1].segments[1].from = "lost"),
  ];
  for (const mutate of mutations) {
    const bad = structuredClone(q);
    mutate(bad.topology);
    assert.throws(() => validate(bad), /路网/);
  }
  assert.equal(validate(q), q);
  assert(
    !diagnose(q).some((f) =>
      ["方向阻断", "转向阻断", "待确认交点", "端点缝隙", "孤立子网"].includes(
        f.code,
      ),
    ),
  );
  const blocked = restrict(q, { node: a.to, in: n.id, out: b.id });
  assert(
    diagnose(blocked).some(
      (f) => f.code === "转向阻断" && f.refs.includes(n.road.id),
    ),
  );
});
test("端点吸附取消不改源，未确认箭头与位置问答", () => {
  const a = road("东西路", [10, 100], [200, 100]),
    b = road("近端", [100, 10], [100, 96]);
  const p = { ...blank(), items: [a, b] };
  a.direction = "bidirectional";
  const q = askMap(p, "修复近端和东西路的端点", [], [], false).project;
  assert.equal(q.items[1].points[1].y, 100);
  assert.equal(b.points[1].y, 96);
  assert.equal(graph(q)[0].direction, "none");
  assert.deepEqual(askMap(q, "最北道路的路段详情").refs, [b.id]);
  assert.equal(
    askMap(q, "拆分东西路第2段", [], [], false).project.items[0].points.length,
    4,
  );
});
test("单向阻断与已标定距离", () => {
  const p = campus(),
    [a, b, n] = graph(p);
  assert.match(
    route({ ...p, topology: { ...p.topology, meters: 2 } }, n.from, b.to).text,
    /400.0 米/,
  );
  const q = configure(
    configure(
      configure(p, a.road.id, 0, { direction: "forward" }),
      b.road.id,
      1,
      { direction: "reverse" },
    ),
    n.road.id,
    0,
    { direction: "forward" },
  );
  assert(diagnose(q).some((f) => f.code === "方向阻断"));
  assert.equal(askMap(q, "哪些路是单行").parts[0].rows.length, 3);
});
