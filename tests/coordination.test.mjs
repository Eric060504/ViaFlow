import test from "node:test";
import assert from "node:assert/strict";
import { arterial } from "../examples/arterial.ts";
import {
  optimize,
  review,
  coordinate,
  paperCase,
} from "../packages/core/coordination.ts";
import { validate } from "../packages/core/model.ts";
import { pack, unpack } from "../packages/project/files.ts";
import { compare } from "../packages/core/replay.ts";
import { defaults } from "../packages/core/sumo.ts";

const near = (a, b, tolerance = 0.00002) =>
  assert(Math.abs(a - b) < tolerance, a + " vs " + b);
for (const [back, out, b, a, edges] of [
  [
    400,
    400,
    11.727274,
    11.727274,
    [47.75, 45.5, 13, 47.75, 48, 46, 13, 13, 13, 13.5],
  ],
  [
    600,
    200,
    21.666666,
    1.7878816,
    [47.75, 35.560608, 13, 47.75, 48, 39.196968, 13, 13, 11.583338, 3.91289],
  ],
  [
    850,
    0,
    34,
    0,
    [
      35.727264, 23.227269, 7.318175, 47.318175, 37.772725, 26.863629, 13,
      11.181814, 64.249998, 56.57955,
    ],
  ],
])
  test("TSS3 表 5–8 · 反向 / 正向 " + back + " / " + out + " veh/h", () => {
    const input = paperCase(back, out),
      s = optimize(input);
    assert.equal(s.critical, 7);
    near(s.targets.back, b);
    near(s.targets.out, a);
    s.greenStarts.forEach((t, i) => near(t, edges[i]));
    const raw = review(input, s.greenStarts);
    near(raw.out.width, a);
    near(raw.back.width, b);
    near(s.after.out.width, a, 0.00101);
    near(s.after.back.width, b, 0.00101);
  });

test("穷举 512 套半周期组合，按每一方向的可通行时间片独立验证上界", () => {
  const input = paperCase();
  // 30, 50, 40 mph convert to travel times in 1/88 second ticks.
  const ticks = [0];
  for (const [i, d] of [
    550, 700, 1100, 700, 800, 650, 400, 700, 450,
  ].entries()) {
    ticks.push(
      ticks.at(-1) + Math.round((d * 60) / [30, 50, 40][Math.floor(i / 3)]),
    );
  }
  const c = 65 * 88;
  let best = 0;
  // Bit sets mark admissible departure ticks. Scan circular runs.
  const masks = ticks.map((_, i) =>
    [0, c / 2].map((t) =>
      [1, -1].map((sign) => {
        const red = (65 - input.stops[i].green) * 88;
        const start = (t + red / 2 - sign * ticks[i] + 3 * c) % c;
        const m = ((1n << BigInt(c - red)) - 1n) << BigInt(start);
        return (m | (m >> BigInt(c))) & ((1n << BigInt(c)) - 1n);
      }),
    ),
  );
  for (let k = 0; k < 512; k++) {
    const runs = [0, 1].map((d) => {
      const bits = masks.reduce(
        (b, p, i) => b & p[i === 0 ? 0 : (k >> (i - 1)) & 1][d],
        -1n,
      );
      return Math.max(
        ...(
          bits.toString(2).padStart(c, "0").repeat(2).match(/1+/g) ?? [""]
        ).map((r) => r.length),
      );
    });
    best = Math.max(best, Math.min(...runs));
  }
  assert.equal(best, 1032);
  near(best / 88, optimize(input).B);
});

test("非对称速度、跨零、两方向优先与无等带宽", () => {
  const p = paperCase(200, 400);
  p.links[2].out = 42;
  p.links[6].back = 38;
  const s = optimize(p);
  near(s.targets.out, (4 * s.B) / 3);
  assert(s.targets.out > s.targets.back);
  const r = optimize({ ...p, demand: { out: 200, back: 400, headway: 2 } });
  near(r.targets.back, s.targets.out);
  const two = {
    cycle: 100,
    stops: ["a", "b"].map((id) => ({
      id,
      name: id,
      offset: 0,
      green: 20,
      start: 0,
    })),
    links: [{ meters: 250, out: 36, back: 36 }],
  };
  assert.deepEqual(optimize(two).targets, { out: 0, back: 0 });
  assert.equal(review(two, [95, 20]).out.width, 20);
  assert.equal(review(two, [95, 20]).back.width, 0);
  assert.equal(
    optimize({ ...two, demand: { out: 500, back: 0, headway: 2 } }).after.out
      .width,
    20,
  );
});

const links = [480, 440, 470].map((meters) => ({ meters, out: 36, back: 36 }));
const solve = (p, l = links) =>
  coordinate(
    p,
    p.plans.map((v) => v.junctionId),
    "东西",
    l,
  );
test("首相位与协调相位分离，毫秒量化、完整往返、源工程保护", () => {
  const p = arterial(),
    before = structuredClone(p);
  const { next, result } = solve(p);
  assert.deepEqual(result.offsets, [0, 51, 2, 50]);
  assert.deepEqual(result.targets, { out: 17, back: 17 });
  assert.equal(result.before.out.width, 0);
  assert.deepEqual(p, before);
  assert.deepEqual(unpack(pack(next)).plans, next.plans);
  assert.deepEqual(next.items, p.items);
  assert.deepEqual(solve(next).result.offsets, result.offsets);
  p.plans[0].offset = 97.375;
  const different = solve(
    p,
    links.map((l) => ({ ...l, out: 35 })),
  );
  assert.equal(different.result.offsets[0], 97.375);
  assert.deepEqual(unpack(pack(different.next)).plans, different.next.plans);
  for (const v of [-1, 100, NaN, 1.2345, "3", null]) {
    p.plans[0].offset = v;
    assert.throws(() => validate(p));
  }
});
test("剔除无效对象，拒绝错周期、不同放、重复路口、无标尺与非法参数", () => {
  for (const change of [
    (p) => (p.layers[0].hidden = true),
    (p) => (p.items.find((i) => i.kind === "junction").locked = true),
    (p) =>
      (p.items.find((i) => i.kind === "junction").recognition = {
        confidence: 1,
        reviewed: true,
      }),
    (p) => p.plans[0].phases[0].green++,
    (p) => p.plans[0].phases[1].moves.push("东直行"),
    (p) => (p.plans[0] = p.plans[1]),
  ]) {
    const p = arterial();
    change(p);
    assert.throws(() => solve(p));
  }
  for (const x of [0, -2, Infinity, NaN])
    assert.throws(() =>
      solve(
        arterial(),
        links.map((l) => ({ ...l, meters: x })),
      ),
    );
  assert.throws(() => optimize(paperCase(-1, 0)));
  assert.throws(() => review(paperCase(), [0]));
});
test("相位差对照不放宽灯段时长或拓扑校验", () => {
  const a = {
    settings: defaults,
    version: "1",
    inputs: "same",
    durations: [{ label: "x", seconds: 30 }],
    offsets: [
      { label: "x", seconds: 0 },
      { label: "y", seconds: 0 },
    ],
  };
  const b = structuredClone(a);
  b.offsets[0].seconds = 10;
  b.offsets[1].seconds = 20;
  assert.match(compare(a, b), /2 处相位差变化/);
  assert.throws(() => compare(a, { ...b, inputs: "other" }));
  b.durations[0].seconds++;
  assert.throws(() => compare(a, b), /不能同时/);
});
