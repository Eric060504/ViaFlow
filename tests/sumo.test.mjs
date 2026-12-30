import test from "node:test";
import assert from "node:assert/strict";
import { zipSync } from "fflate";
import { blank, item, validate } from "../packages/core/model.ts";
import {
  defaults,
  checkSettings,
  generate,
  roadDefaults,
} from "../packages/core/sumo.ts";
import { removeItems } from "../packages/core/signals.ts";
import { pack, unpack } from "../packages/project/files.ts";
import {
  original,
  archiveFiles,
  projectSource,
  resolveFile,
  zipText,
} from "../packages/project/sumo.ts";
const a = { x: 0, y: 100 },
  b = { x: 100, y: 100 },
  c = { x: 200, y: 150 };
const first = item("road", "A", [a, b]),
  second = item("road", "B", [b, c]);
const p = { ...blank(), items: [first, second] };
const run = (project = p, path = "5 E1 E2", m = 0.5) =>
  generate(project, m, roadDefaults(project), path, defaults);
test("标定、坐标和单向车道连接，交通量不推断路径", () => {
  const result = run();
  assert.equal(result.edges[0].shape, "0,330 50,330");
  assert.equal(result.conns.length, 1);
  assert.throws(() => run(p, "5 E1 E2", 0), /标定/);
  assert.throws(() => run(p, ""), /间隔/);
  assert.throws(() => run(p, "5 E1 E9"), /有效道路/);
  assert.throws(
    () => run({ ...p, items: [{ ...first, lanes: null }] }),
    /车道/,
  );
  assert.throws(
    () =>
      run({
        ...p,
        items: [{ ...first, recognition: { confidence: 1, reviewed: true } }],
      }),
    /模型/,
  );
});
test("交叉点不能连通，方向及反程路径可核对", () => {
  const cross = item("road", "C", [
    { x: 50, y: 0 },
    { x: 50, y: 200 },
  ]);
  assert.throws(() => run({ ...p, items: [first, cross] }), /没有可用连接/);
  assert.throws(
    () => run({ ...p, items: [{ ...first, direction: "reverse" }, second] }),
    /没有可用连接/,
  );
  const both = {
    ...p,
    items: p.items.map((i) => ({ ...i, direction: "bidirectional" })),
  };
  assert.equal(run(both, "5 E2r E1r").conns.length, 2);
  assert.throws(() => run(both, "3 E1 E1r"), /没有可用连接/);
});
test("原件、映射、删除和 ZIP 往返", () => {
  const data = zipText({ "a.sumocfg": "cfg", "unknown.dat": "preserved" });
  const q = projectSource(p, {
    data,
    entry: "a.sumocfg",
    roads: [{ id: "edge", name: "路", speed: 50, lanes: 2, points: [a, b] }],
  });
  assert.equal(p.items.length, 2);
  const reopened = unpack(pack(q));
  assert.deepEqual(reopened.sumo, q.sumo);
  assert.deepEqual(original(reopened.sumo.archive), data);
  assert.throws(() => validate({ ...q, items: p.items }), /映射/);
  assert.equal(
    validate(removeItems(q, new Set([q.items[2].id]))).sumo.links.length,
    0,
  );
  assert.throws(() => projectSource(q, {}), /原件/);
});
test("相对引用可在包内回退，拒绝越界、重名和绝对路径", () => {
  assert.equal(resolveFile("a/b.sumocfg", "../routes/r.xml"), "routes/r.xml");
  for (const v of ["../out", "/etc", "D:\\abc", "https://example.org", ""])
    assert.throws(() => resolveFile("job.sumocfg", v));
  for (const v of ["../out", "C:/file", "/abs", "x\\..\\a", "a/./b"])
    assert.throws(() => archiveFiles(zipText({ [v]: "" })));
  assert.throws(() =>
    archiveFiles(zipSync({ a: new Uint8Array(), A: new Uint8Array() })),
  );
});
test("区间、种子及步长边界", () => {
  checkSettings(defaults);
  for (const bad of [
    { step: 0 },
    { seed: -1 },
    { span: 0 },
    { span: 1.5 },
    { warm: Infinity },
    { clear: 1e6 },
    { step: 0.1, span: 20000 },
  ])
    assert.throws(() => checkSettings({ ...defaults, ...bad }));
});
