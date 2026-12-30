import test from "node:test";
import assert from "node:assert/strict";
import {
  sample,
  period,
  frameIndex,
  compare,
  difference,
} from "../packages/core/replay.ts";
import { resultOf } from "../packages/project/replay.ts";
import { zipText } from "../packages/project/sumo.ts";
import { defaults } from "../packages/core/sumo.ts";

test("回标按方向区分，内部边只计全网，停车阈值和缺失值", () => {
  const frame = {
    cars: [
      { edge: "E", speed: 0.1 },
      { edge: "E", speed: 0 },
      { edge: "Er", speed: 10 },
      { edge: ":i", speed: 0.09 },
    ],
  };
  assert.deepEqual(sample(frame, "Er"), { count: 1, speed: 36, halt: 0 });
  assert.equal(sample(frame, "E").halt, 1);
  assert.equal(sample(frame).count, 4);
  assert.equal(sample(frame).halt, 2);
  assert.deepEqual(sample(frame, "W"), { count: 0, halt: 0, speed: null });
  assert.equal(sample(undefined), undefined);
});
test("0.1 s 采样和左闭右开窗口，超出末帧或不对齐时拒绝", () => {
  const s = { warm: 5, span: 7, clear: 1 };
  assert.deepEqual(
    [4.9, 5, 11.9, 12, 13].map((t) => period(s, t)),
    ["预热", "评价", "评价", "清空", "无数据"],
  );
  assert.equal(frameIndex(0.3, 0.1, 4), 3);
  for (const t of [NaN, Infinity, -1, 0.45, 0.4])
    assert.throws(() => frameIndex(t, 0.1, 4));
});
test("变化率与改善率区分，零基线及方向未定义时不计算", () => {
  assert.deepEqual(difference(10, 8, "halt"), {
    delta: -2,
    change: -20,
    improvement: 20,
  });
  assert.equal(difference(10, 8, "speed").improvement, -20);
  assert.equal(difference(10, 8, "count").improvement, null);
  assert.equal(difference(0, 10, "speed").change, null);
  assert.equal(difference(null, 10, "speed"), undefined);
});
test("同条件只允许单个灯段变化，清空尾部标示，禁止计划和版本混用", () => {
  const a = {
    settings: defaults,
    inputs: "a",
    version: "x",
    durations: [
      { label: "N1", seconds: 28 },
      { label: "N1", seconds: 3 },
    ],
  };
  assert.match(compare(a, a), /相同输入/);
  const b = structuredClone(a);
  b.durations[0].seconds = 38;
  b.settings.clear = 20;
  assert.match(compare(a, b), /28 → 38.*重叠/);
  b.durations[1].seconds = 4;
  assert.throws(() => compare(a, b), /一个灯色段/);
  for (const p of [
    { inputs: "b" },
    { version: "y" },
    ...["span", "warm", "seed", "step"].map((k) => ({
      settings: { ...defaults, [k]: 123 },
    })),
  ])
    assert.throws(() => compare(a, { ...a, ...p }));
});
test("0.6 结果保留汇总，拒绝无记录或失败结果", () => {
  const r = {
    success: true,
    settings: defaults,
    versions: { sumo: "sumo" },
    counts: {
      arrived: 1,
      inserted: 2,
      waiting: 0,
      teleports: 0,
      unfinished: 1,
      evaluatedArrivals: 1,
    },
  };
  const zip = () => zipText({ "record.json": JSON.stringify(r) });
  assert.deepEqual(resultOf(zip()).report, r);
  r.success = false;
  assert.throws(() => resultOf(zip()));
  assert.throws(() => resultOf(zipText({})));
});
