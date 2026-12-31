import test from "node:test";
import assert from "node:assert/strict";
import { strToU8, strFromU8, zipSync, unzipSync } from "fflate";
import { blank, item, upgrade, validate } from "../packages/core/model.ts";
import {
  applyPlan,
  atTime,
  changeArm,
  conflict,
  copyPlans,
  inspect,
  movements,
  removeItems,
  template,
  timeline,
} from "../packages/core/signals.ts";
import { pack, unpack } from "../packages/project/files.ts";

const j = item("junction", "中心路口", [{ x: 120, y: 120 }]),
  r = item("road", "北路", [
    { x: 120, y: 0 },
    { x: 120, y: 120 },
  ]);
const project = { ...blank(), items: [j, r] };
const draft = template(j.id);
draft.arms[0].roadId = r.id;
const p = applyPlan(project, draft);

test("0.2 ZIP 和草稿升级不污染原始数据，0.3 必须显式声明方案集", () => {
  const { plans, ...old } = p;
  const data = (version) =>
    zipSync({
      "project.json": strToU8(JSON.stringify(old)),
      "manifest.json": strToU8(JSON.stringify({ version, format: "viaflow" })),
    });
  assert.deepEqual({ ...unpack(data(2)), id: p.id }, upgrade(old));
  assert(!Object.hasOwn(old, "plans"));
  assert.throws(() => unpack(data(3)));
  assert.throws(() => unpack(data(4)));
  assert.equal(
    JSON.parse(strFromU8(unzipSync(pack(p))["manifest.json"])).version,
    4,
  );
  assert.deepEqual({ ...unpack(pack(p)), id: p.id }, p);
});
test("方案校验拒绝缺失、类型错误和重复引用", () => {
  for (const mutate of [
    (a) => (a.junctionId = "missing"),
    (a) => (a.junctionId = r.id),
    (a) => (a.arms[0].roadId = j.id),
    (a) => (a.arms[0].roadId = "missing"),
    (a) => (a.phases[0].id = a.phases[1].id),
    (a) => a.phases[0].moves.push("北掉头"),
    (a) => a.phases[0].moves.push("北直行"),
    (a) => a.phases[0].moves.push("东直行"),
    (a) => (a.arms[0].lanes[0] = [1, 1]),
    (a) => (a.arms[0].lanes[0] = [3]),
    (a) => (a.arms[0].lanes = []),
    (a) => (a.phases[0].green = 0),
    (a) => (a.phases[0].yellow = 1.5),
    (a) => (a.phases[0].red = -1),
    (a) => (a.phases[0].green = 1000),
    (a) => (a.phases = []),
  ]) {
    const plan = structuredClone(draft);
    mutate(plan);
    assert.throws(() => applyPlan(project, plan), /方案无效/);
  }
  assert.throws(() => validate({ ...p, plans: [draft, draft] }));
});
test("缩减为丁字口清除双向失效流向，保留相位 ID 与时长", () => {
  for (let s = 0; s < 4; s++) {
    const plan = changeArm(draft, s, { roadId: null, lanes: [] });
    assert.equal(movements(plan.arms).length, 6);
    assert(movements(plan.arms).every((m) => m.side !== s && m.to !== s));
    assert.deepEqual(
      plan.phases.map((f) => f.id),
      draft.phases.map((f) => f.id),
    );
    assert.equal(timeline(plan.phases).cycle, 100);
    assert.deepEqual(inspect(plan), []);
    applyPlan(project, plan);
  }
  assert.equal(movements(draft.arms).length, 12);
});
test("同一转向保留至最后一条车道删除，恢复后需重新安排放行", () => {
  const two = changeArm(draft, 0, { roadId: null, lanes: [[0], [1], [1, 2]] });
  const one = changeArm(two, 0, { roadId: null, lanes: [[0], [1], [2]] });
  assert(one.phases[0].moves.includes("北直行"));
  const none = changeArm(one, 0, { roadId: null, lanes: [[0], [2]] });
  assert(!none.phases[0].moves.includes("北直行"));
  assert(
    inspect(changeArm(none, 0, draft.arms[0])).some((i) =>
      i.text.includes("未安排"),
    ),
  );
});
test("同相冲突规则对称，分开检查交叉、汇入和交织", () => {
  const all = movements(draft.arms);
  for (const a of all)
    for (const b of all) assert.equal(conflict(a, b), conflict(b, a));
  const check = (a, b) =>
    conflict(
      all.find((m) => m.id === a),
      all.find((m) => m.id === b),
    );
  assert.equal(check("北直行", "东直行"), "路径交叉");
  assert.equal(check("南直行", "北左转"), "路径交叉");
  assert.equal(check("北右转", "东直行"), "同出口汇入");
  assert.equal(check("北直行", "南直行"), undefined);
  assert.equal(check("东左转", "西左转"), undefined);
  assert.equal(check("北直行", "北右转"), undefined);
  const reversed = changeArm(draft, 0, {
    roadId: null,
    lanes: [[2], [1], [0]],
  });
  assert(inspect(reversed).some((i) => i.text.includes("交织")));
});
test("相位起止按半开区间判定，跨周期回绕并跳过零时段", () => {
  const line = timeline(draft.phases);
  assert.equal(line.cycle, 100);
  for (const [t, n, color] of [
    [0, 0, "绿灯"],
    [27, 0, "绿灯"],
    [28, 0, "黄灯"],
    [30, 0, "黄灯"],
    [31, 0, "全红"],
    [33, 1, "绿灯"],
    [99, 3, "全红"],
    [100, 0, "绿灯"],
    [233, 1, "绿灯"],
  ]) {
    const now = atTime(line, t);
    assert.equal(now.phase, draft.phases[n]);
    assert.equal(now.light, color);
  }
  const short = timeline(
    draft.phases.map((f) => ({ ...f, yellow: 0, red: 0 })),
  );
  assert.equal(short.cycle, 80);
  assert.equal(atTime(short, 28).phase.id, draft.phases[1].id);
});
test("删除保护、成组复制重映射、仅复制路口保持道路关联", () => {
  assert.throws(() => removeItems(p, new Set([r.id])), /解除道路关联/);
  const gone = removeItems(p, new Set([j.id, r.id]));
  assert.deepEqual(gone.plans, []);
  validate(gone);
  const ids = new Map([[j.id, "copy"]]);
  const [one] = copyPlans(p, ids);
  assert.equal(one.arms[0].roadId, r.id);
  ids.set(r.id, "copy-road");
  const [both] = copyPlans(p, ids);
  assert.equal(both.arms[0].roadId, "copy-road");
  assert.notEqual(both.phases, draft.phases);
  const q = applyPlan(
    { ...p, items: [j, r, { ...j, id: "copy" }, { ...r, id: "copy-road" }] },
    both,
  );
  assert.equal(q.plans.length, 2);
  assert.equal(removeItems(q, new Set(["copy", "copy-road"])).plans[0], draft);
});
