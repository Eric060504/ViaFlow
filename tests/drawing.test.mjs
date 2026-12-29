import test from "node:test";
import assert from "node:assert/strict";
import { strToU8, zipSync } from "fflate";
import {
  blank,
  item,
  upgrade,
  validate,
  ratio,
} from "../packages/core/model.ts";
import {
  editBatch,
  editable,
  groupLayers,
  reorder,
  snapDefaults,
  snapIndex,
} from "../packages/core/drawing.ts";
import { pack, unpack } from "../packages/project/files.ts";
import { command } from "../packages/core/commands.ts";

const road = (name, y, extra = {}) => ({
  ...item("road", name, [
    { x: 10, y },
    { x: 210, y },
  ]),
  ...extra,
});
const p = blank();
p.layers.push(
  { id: "other", name: "支路" },
  { id: "base", name: "参考", locked: true },
  { id: "hide", name: "隐藏", hidden: true },
);
p.items = [
  road("a", 10),
  road("b", 40, { layerId: "other", volume: 20 }),
  road("c", 70, { layerId: "base" }),
  road("d", 100, { layerId: "hide" }),
  road("e", 130, { hidden: true }),
  road("f", 160, { locked: true }),
  item("label", "文字", [{ x: 10, y: 190 }]),
];
const ids = p.items.map((i) => i.id);
test("0.1 ZIP 与缓存迁移不修改源数据", () => {
  const { layers, ...old } = p;
  old.items = old.items.map(({ layerId, ...i }) => i);
  const data = (version) =>
    zipSync({
      "manifest.json": strToU8(JSON.stringify({ format: "viaflow", version })),
      "project.json": strToU8(JSON.stringify(old)),
    });
  const next = unpack(data(1));
  assert.deepEqual({ ...next, id: p.id }, validate(upgrade(old)));
  assert(next.items.every((i) => i.layerId === next.layers[0].id));
  assert.equal(old.items[0].layerId, undefined);
  assert.throws(() => unpack(data(2)));
  assert.throws(() => unpack(data(3)));
});
test("拒绝孤立图元、空图层集和重复图层 ID", () => {
  for (const layers of [
    [],
    p.layers.slice(1),
    [...p.layers, p.layers[0]],
    [...p.layers, { id: "x", name: " " }],
  ]) {
    assert.throws(() => validate({ ...p, layers }));
  }
  assert.throws(() =>
    validate({ ...p, items: [road("a", 3, { locked: "no" })] }),
  );
});
test("层序与引用往返，越界不改变历史", () => {
  const next = reorder(p, "other", -1);
  assert.equal(next.layers[0].id, "other");
  assert.equal(groupLayers(next)[0].items[0].name, "b");
  assert.deepEqual({ ...unpack(pack(next)), id: p.id }, next);
  assert.equal(reorder(next, "other", -1), next);
  assert.equal(p.layers[0].id, "default");
});
test("选择与指令跳过隐藏和锁定，保护非道路图元", () => {
  assert.deepEqual(
    editable(p).map((i) => i.name),
    ["a", "文字", "b"],
  );
  const result = command(p, "所有道路交通量设为 0", []);
  assert.equal(result.changed, 2);
  assert.deepEqual(
    result.project.items.map((i) => i.volume),
    [0, 0, null, null, null, null, null],
  );
  assert.equal(result.project.items[2], p.items[2]);
  assert.equal(editBatch(p, ids, { width: 9 }).project, p);
  assert.throws(() => editBatch(p, ids, { layerId: "base" }));
  assert.throws(() => editBatch(p, ids, { layerId: "missing" }));
});
test("混选移层与多字段修改不污染预览源", () => {
  const { project: q, changed } = editBatch(p, ids, {
    layerId: "other",
    volume: 0,
    lanes: 2,
    capacity: 1800,
    width: 12,
    direction: "forward",
  });
  assert.equal(changed, 3);
  assert.equal(q.items[6].layerId, "other");
  assert.equal(q.items[6].width, 24);
  assert.equal(q.items[6].direction, undefined);
  assert.equal(ratio(q.items[1], q), 0);
  assert.equal(p.items[1].volume, 20);
  assert.equal(
    ratio(editBatch(q, ids, { volume: null }).project.items[1], q),
    null,
  );
});
test("节点优先，支持中点、投影、网格与缩放半径", () => {
  const find = snapIndex(p);
  assert.equal(find({ x: 11, y: 11 }, 1, snapDefaults).kind, "端点");
  assert.equal(find({ x: 115, y: 11 }, 1, snapDefaults).kind, "中点");
  assert.deepEqual(
    find({ x: 115, y: 11 }, 1, { ...snapDefaults, mid: false }).point,
    { x: 115, y: 10 },
  );
  assert.equal(find({ x: 115, y: 18 }, 2, snapDefaults), undefined);
  assert.equal(
    find({ x: 61, y: 201 }, 1, { ...snapDefaults, grid: true }).kind,
    "网格",
  );
  assert.equal(find({ x: 110, y: 70 }, 1, snapDefaults).kind, "中点");
  assert.equal(find({ x: 110, y: 100 }, 1, snapDefaults), undefined);
  assert.equal(find({ x: 110, y: 130 }, 1, snapDefaults), undefined);
  assert.equal(find({ x: 10, y: 190 }, 1, snapDefaults), undefined);
  assert.equal(
    find({ x: 12, y: 10 }, 1, snapDefaults, { id: ids[0], index: 0 }),
    undefined,
  );
});
test("不吸附到曲线虚弦，长对角线和零长段处理", () => {
  const points = [
    { x: 0, y: 0 },
    { x: 600, y: 600 },
    { x: 600, y: 600 },
  ];
  const curve = road("curve", 1, { points, smooth: true });
  const q = { ...p, items: [curve] };
  assert.equal(snapIndex(q)({ x: 300, y: 300 }, 1, snapDefaults), undefined);
  curve.smooth = false;
  assert.equal(snapIndex(q)({ x: 300, y: 300 }, 1, snapDefaults).kind, "中点");
  assert.equal(
    snapIndex(q)({ x: 600, y: 600 }, 1, {
      ...snapDefaults,
      mid: false,
      node: false,
    }),
    undefined,
  );
});
test("千路段批量修改完整、预览与原数据隔离", () => {
  const large = {
    ...blank(),
    items: Array.from({ length: 1000 }, (_, n) => road(String(n), n % 760)),
  };
  const { project, changed } = editBatch(
    large,
    large.items.map((i) => i.id),
    { volume: 1600, lanes: 2 },
  );
  assert.equal(changed, 1000);
  assert(large.items.every((i) => i.volume === null && i.lanes === 1));
  assert(
    unpack(pack(project)).items.every(
      (i) => i.volume === 1600 && i.lanes === 2,
    ),
  );
});
