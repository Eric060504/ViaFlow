import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { campus, questions } from "./cases92.mjs";
import { askMap } from "../packages/core/questions.ts";
import { agentTask } from "../packages/project/agent.ts";
import { defaults } from "../packages/project/assistant.ts";

test("108 题保留首测证据，在线摘要明确起终点、判定、选区和上轮引用", () => {
  let count = 0;
  for (const {
    p,
    text,
    selection,
    last,
    index,
    j,
    kind,
    expected,
  } of questions()) {
    const id = kind + String(index + 1).padStart(2, "0") + "-" + (j + 1);
    const report = askMap(p, text, selection, last);
    const archived = JSON.parse(
      readFileSync("docs/live92/first/" + id + ".json", "utf8"),
    );
    assert.deepEqual(JSON.parse(report.summary()), archived.evidence);
    const s = JSON.parse(report.reviewSummary());
    assert.deepEqual(s.objects, archived.evidence.objects);
    assert.deepEqual(s.evidence, archived.evidence.evidence);
    assert(
      !s.truncated &&
        report.canReview &&
        !report.reviewSummary().includes(p.id),
    );
    if (kind === "R") {
      assert.equal(
        "从" + s.trip.origin + "能开车到" + s.trip.destination + "吗",
        text,
      );
      assert.equal(
        s.trip.status,
        ["禁转", "逆行"].includes(expected) ? "已知不可达" : "可达",
      );
    } else
      assert.equal(
        s.scope,
        ["按问题指定的道路", "当前选中的道路", "上轮引用的道路"][j],
      );
    count++;
  }
  assert.equal(count, 108);
});
test("未确认端点和空选区均不扩大结论", () => {
  const p = campus();
  assert.equal(
    JSON.parse(askMap(p, "从西门到未知门吗").reviewSummary()).trip.status,
    "资料不足",
  );
  for (const text of ["选中的哪些路段是双向", "它的路段详情", "选区路网诊断"]) {
    const r = askMap(p, text);
    assert(!r.canReview);
    assert.deepEqual(r.refs, []);
    assert.deepEqual(JSON.parse(r.reviewSummary()).objects, []);
  }
});
test("模型仅选择本机建议，拒绝历史错答、越界、附言和工具", async (t) => {
  let reply,
    calls = 0;
  t.mock.method(globalThis, "fetch", async (_, { body }) => {
    const req = JSON.parse(body);
    assert(!req.tools && req.messages.length === 2);
    assert.match(req.messages[0].content, /序号/);
    calls++;
    return Response.json({ choices: [{ message: reply }] });
  });
  for (const q of questions()) {
    const { p, text, selection, last, index, j, kind } = q;
    const id = kind + String(index + 1).padStart(2, "0") + "-" + (j + 1);
    if (!["R11-1", "R08-2", "F11-3"].includes(id)) continue;
    const before = structuredClone(p);
    const summary = askMap(p, text, selection, last).reviewSummary();
    const run = () =>
      agentTask({
        p,
        text,
        selection,
        last,
        summary,
        readOnly: true,
        profile: defaults.free,
        key: "",
        limit: 1,
        signal: new AbortController().signal,
        wait: async () => {},
        progress: () => {},
        draft: () => assert.fail(),
      });
    const raw = JSON.parse(
      readFileSync("docs/live92/first/" + id + ".json", "utf8"),
    ).raw;
    for (reply of [
      { content: raw },
      { content: "0" },
      { content: "99" },
      { content: "1 可以通行" },
      { content: "1", tool_calls: [{}] },
    ])
      await assert.rejects(run(), /已拦截/);
    reply = { content: "2" };
    const result = await run();
    assert.equal(result.answer, JSON.parse(summary).checks[1]);
    assert(!result.task);
    assert.deepEqual(p, before);
  }
  assert.equal(calls, 18);
});
