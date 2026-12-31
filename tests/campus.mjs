import { blank, item } from "../packages/core/model.ts";
import { graph } from "../packages/core/topology.ts";
import { configure, join, nameNode, restrict } from "../packages/core/links.ts";
import { pack } from "../packages/project/files.ts";
import { writeFileSync } from "node:fs";
const road = (name, volume, ...pts) => ({
  ...item(
    "road",
    name,
    pts.map(([x, y]) => ({ x, y })),
  ),
  volume,
  lanes: 2,
});
const main = road("校园大道", 1850, [130, 360], [1050, 360]);
const north = road("北门支路", 0, [380, 100], [380, 360]);
const south = road("南门支路", null, [820, 360], [820, 640]);
const fly = road("高架路", 3100, [470, 80], [530, 530]);
let p = blank("校园通行 · 演示数据");
p.items = [main, north, south, fly];
for (const r of [north, south]) p = join(p, main.id, r.id, "join");
p = join(p, fly.id, main.id, "over");
for (const r of p.items)
  p = configure(p, r.id, -1, {
    direction: "bidirectional",
    forward: 2,
    reverse: 1,
  });
const [w, m, e, n, s] = graph(p);
for (const [edge, node, name, x, y] of [
  [w, w.from, "西门", 75, 368],
  [e, e.to, "东门", 1110, 368],
  [n, n.from, "北门", 380, 70],
  [s, s.to, "南门", 820, 683],
]) {
  p = nameNode(p, edge.road.id, node, name);
  p.items.push(item("label", name, [{ x, y }]));
}
p.topology.meters = 0.5;
p = restrict(p, { node: n.to, in: w.id, out: n.id });
writeFileSync("examples/campus.viaflow", pack(p));
