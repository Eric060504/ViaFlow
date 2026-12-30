import test from "node:test";
import assert from "node:assert/strict";
import { blank, item, validate } from "../packages/core/model.ts";
import {
  defaultSheet,
  layout,
  papers,
  sheetSize,
  wrapNote,
} from "../packages/core/sheet.ts";
import { sheetContent } from "../packages/core/drawing.ts";
import { template } from "../packages/core/signals.ts";
import { pack, unpack } from "../packages/project/files.ts";

const p = blank(),
  base = defaultSheet(p);
test("多行说明保留分段，中文标点不单独换到下一行", () => {
  assert.deepEqual(wrapNote("道路名称，\n道路车道数量。", 4), [
    "道路名称，",
    "道路车道",
    "数量。",
  ]);
});
test("旧工程默认 A3 横向，读写新版版式不改变画布参数或旧载荷", () => {
  assert.equal(base.landscape, true);
  assert.equal(defaultSheet({ ...p, h: 1400 }).paper, "A3");
  const f = layout(base);
  assert.equal(f.left, 10);
  assert.equal(f.height, 265);
  assert.equal(f.footer, 270);
  assert.equal(f.main, 323.35);
  assert.equal(f.side, 76.65);
  assert.equal(f.gap, 5);
  assert.equal(unpack(pack(p)).sheet, undefined);
  const saved = {
    ...p,
    legacy: { version: "3.0" },
    sheet: {
      ...base,
      paper: "A2",
      margin: 18,
      legend: false,
      title: "示例",
      number: "A-01",
      note: "自绘",
      font: "宋体",
    },
  };
  assert.deepEqual({ ...unpack(pack(saved)), id: p.id }, saved);
  assert.equal(p.sheet, undefined);
});
test("拒绝越界、无效枚举、过长标题和非法开关", () => {
  for (const patch of [
    { paper: "A0" },
    { paper: "constructor" },
    { margin: 4 },
    { margin: 31 },
    { margin: 10.5 },
    { titlePt: 37 },
    { titlePt: 11 },
    { font: "other" },
    { number: null },
    { note: "测".repeat(301) },
    { angle: 360 },
    { north: 1 },
    { project: "a\nb" },
    { title: "测".repeat(65) },
    { frame: 1 },
    { landscape: "横向" },
    { legend: undefined },
    { background: null },
  ]) {
    assert.throws(
      () => validate({ ...p, sheet: { ...base, ...patch } }),
      /图纸设置/,
    );
  }
});
test("八种纸张方向与边界值均保留完整图框、图例和可用绘图区域", () => {
  assert.deepEqual(papers, {
    A4: [210, 297],
    A3: [297, 420],
    A2: [420, 594],
    A1: [594, 841],
  });
  for (const [paper, [a, b]] of Object.entries(papers))
    for (const landscape of [true, false])
      for (const margin of [5, 30])
        for (const titlePt of [12, 36])
          for (const frame of [true, false]) {
            const s = { ...base, paper, landscape, margin, titlePt, frame };
            assert.deepEqual(
              sheetSize(s),
              landscape ? { w: b, h: a } : { w: a, h: b },
            );
            const { body, main, left, footer, block, w, h, titleSize } =
              layout(s);
            assert(
              body.w > 0 && body.h > 0 && body.x > margin && body.y > margin,
            );
            assert(
              body.x + body.w < (frame ? left + main : w - margin) &&
                body.y + body.h < (frame ? footer : h - margin),
            );
            assert(Math.abs(footer + block + margin - h) < 1e-6);
            assert(Math.abs((titleSize * 72) / 25.4 - titlePt) < 1e-6);
          }
});
test("图纸只列可见且已应用的路口，锁定仍可出图，自定义颜色不触发自动图例", () => {
  const j = item("junction", "中心", [{ x: 10, y: 10 }]);
  const road = item("road", "一路", [
    { x: 1, y: 1 },
    { x: 10, y: 10 },
  ]);
  const project = { ...p, items: [j, road], plans: [template(j.id)] };
  assert.equal(sheetContent({ ...project, plans: [] }).junctions.length, 0);
  j.locked = true;
  assert.equal(sheetContent(project).junctions[0].name, "中心");
  assert.equal(sheetContent(project).roads, true);
  assert.deepEqual(
    sheetContent({ ...project, layers: [{ ...p.layers[0], hidden: true }] }),
    { roads: false, junctions: [] },
  );
  j.hidden = true;
  road.color = "#000000";
  assert.deepEqual(sheetContent(project), { roads: false, junctions: [] });
});
