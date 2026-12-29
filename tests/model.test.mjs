import test from "node:test";
import assert from "node:assert/strict";
import {
  blank,
  item,
  roadColor,
  ratio,
  validate,
  midpoint,
} from "../packages/core/model.ts";
import { command } from "../packages/core/commands.ts";
import { pack, unpack } from "../packages/project/files.ts";
const pts = [
    { x: 1, y: 1 },
    { x: 11, y: 1 },
  ],
  i = item("road", "道路", pts),
  p = { ...blank(), items: [i], capacity: 1200 };
test("缺失不等于零", () => {
  for (const volume of [null, undefined, " ", NaN, -1])
    assert.equal(roadColor({ ...i, volume }, p), "#94a3b8");
  assert.equal(ratio({ ...i, volume: 0 }, p), 0);
});
test("容量优先级与分界", () => {
  for (const [volume, color] of [
    [720, "#84cc16"],
    [960, "#eab308"],
    [1200, "#f97316"],
    [1500, "#dc2626"],
  ])
    assert.equal(roadColor({ ...i, volume }, p), color);
  assert.equal(roadColor({ ...i, volume: 1500, capacity: 1800 }, p), "#eab308");
});
test("工程往返", () => {
  const q = unpack(pack(p));
  assert.notEqual(p.id, q.id);
  assert.deepEqual({ ...q, id: p.id }, p);
  assert.throws(() => unpack(new Uint8Array([2])));
  assert.deepEqual(midpoint(pts), { x: 6, y: 1 });
});
for (const version of ["1.0", "2.0", "3.0"])
  test("旧版 " + version, () => {
    const legacy = {
      version,
      baseMap: {
        width: 640,
        height: 480,
        dataUrl: "data:image/png;base64,aaaa",
      },
      segments: [{ points: pts, trafficVolume: "", laneCount: 2 }],
      settings: { capacityPerLane: 1600 },
      signalIntersections: [{ position: pts[1], plans: [{}] }],
    };
    const q = unpack(new TextEncoder().encode(JSON.stringify(legacy)), "test");
    assert.deepEqual(unpack(pack(q)).legacy, legacy);
    assert.equal(q.capacity, 1600);
    assert.equal(q.items[0].volume, null);
    assert.equal(q.items.length, 2);
  });
test("拒绝外部图像、非法分界和重复引用", () => {
  for (const bad of [
    { image: "https://example.org" },
    { limits: [1, 0, 2, 3] },
    { items: [i, i] },
  ])
    assert.throws(() => validate({ ...p, ...bad }));
});
test("不把选中对象扩大到全图", () => {
  for (const s of [
    "选中道路线宽改为 6",
    "所有道路交通量改为 -20",
    "道路 2 的线宽改为 9",
    "不要修改所有道路线宽到 6",
  ])
    assert.throws(() => command(p, s, []));
});
test("指令限制与锁定", () => {
  const q = command(
    { ...p, items: [i, { ...i, id: "2", locked: true }] },
    "所有道路线宽改成 16",
    [],
  );
  assert.deepEqual(
    q.project.items.map((x) => x.width),
    [16, 9],
  );
  assert.throws(() => command(p, "执行任意脚本", []));
  assert.equal(command(p, "显示 V/C", []).project.label, "V/C");
});
