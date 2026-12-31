import { blank, item } from "../packages/core/model.ts";
import { join, nameNode, configure, restrict } from "../packages/core/links.ts";
import { graph } from "../packages/core/topology.ts";
const road = (name, ...pts) =>
  item(
    "road",
    name,
    pts.map(([x, y]) => ({ x, y })),
  );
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
export function* questions() {
  for (const [index, [rules, answers, ban]] of cases.entries()) {
    const p0 = campus();
    const dirs = { "+": "bidirectional", F: "forward", R: "reverse" };
    let p = p0;
    for (const [i, s] of graph(p0).entries())
      p = configure(p, s.road.id, i === 2 ? 0 : i, {
        direction: dirs[rules[i]],
      });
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

      yield {
        p,
        index,
        kind: "R",
        j,
        text: question,
        selection: [],
        last: [],
        expected: answers[j] === "+" ? maneuvers[j] : ban ? "禁转" : "逆行",
        rules,
        ban,
      };
    }
    for (const [i, text] of [
      "主路通行方向",
      "选中的分向车道",
      "它的路段详情",
    ].entries()) {
      const id = g[i].road.id;
      yield {
        p,
        index,
        kind: "F",
        j: i,
        text,
        selection: i === 1 ? [id] : [],
        last: i === 2 ? [id] : [],
        expected: (i === 2 ? [2] : [0, 1]).map((k) => [
          rules[k],
          2,
          1,
          ban?.[0] === k ? 1 : 0,
        ]),
        rules,
        ban,
      };
    }
  }
}
