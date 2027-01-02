import { blank, item } from "../packages/core/model.ts";
import { configure, join, nameNode, restrict } from "../packages/core/links.ts";
import { graph } from "../packages/core/topology.ts";
import { askMap } from "../packages/core/questions.ts";
import { agentTask } from "../packages/project/agent.ts";
import { defaults } from "../packages/project/assistant.ts";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
const dir = "docs/blind92",
  profile = defaults.free;
assert.equal(
  profile.endpoint,
  "https://ai-gateway.kilo.ai/api/v1/chat/completions",
);
assert.equal(profile.model, "nvidia/nemotron-3.5-lightning:free");
const cases = [];
for (const [
  i,
  z,
] of "青岚 松林 竹湾 星港 云川 南浦 月湖 柳溪 新桥 白沙 鹤鸣 岩城"
  .split(" ")
  .entries()) {
  const x = 220 + 8 * i,
    y = 210 + 5 * i,
    f = 1 + (i % 4),
    r = 1 + (i % 3);
  const road = (name, ...pts) =>
    item(
      "road",
      z + name,
      pts.map(([x, y]) => ({ x, y })),
    );
  const a = road("街", [25, y], [520, y]),
    b = road("大道", [x, 20], [x, 420]),
    c = road("高架", [40, 95], [460, 95]);
  c.volume = null;
  let p = join({ ...blank(), items: [a, b, c] }, a.id, b.id, "join");
  p = join(p, b.id, c.id, "over");
  for (const road of [a, b, c])
    p = configure(p, road.id, -1, {
      direction: "bidirectional",
      forward: f,
      reverse: r,
    });
  p = configure(p, a.id, 1, { direction: "forward" });
  const [west, east, north, south, fly] = graph(p);
  const [w, e, n, s, h] = ["码头", "车站", "公园", "书院", "机场"].map(
    (t) => z + t,
  );
  for (const [seg, node, label] of [
    [west, west.from, w],
    [east, east.to, e],
    [north, north.from, n],
    [south, south.to, s],
    [fly, fly.from, h],
    [fly, fly.to, z + "仓库"],
  ])
    p = nameNode(p, seg.road.id, node, label);
  p = restrict(p, {
    node: west.to,
    in: west.id,
    out: (i % 2 ? south : north).id,
  });
  function add(group, text, target, expected, selection = [], last = []) {
    const before = structuredClone(p),
      q = askMap(p, text, selection, last, true);
    assert.deepEqual(p, before);
    assert.equal(q.project, p);
    assert(q.canReview);
    const summary = q.reviewSummary(),
      data = JSON.parse(summary);
    assert(!summary.includes(p.id) && !data.truncated);
    const id = String(i + 1).padStart(2, "0") + "-" + group;
    let local = true;
    if (expected.status) {
      local =
        data.trip.status === expected.status &&
        data.trip.origin === expected.from &&
        data.trip.destination === expected.to &&
        data.evidence[0].includes(expected.reason);
      if (group === "通行")
        local &&=
          data.evidence[0].indexOf(b.name) > 0 &&
          data.evidence[0].indexOf(a.name) > data.evidence[0].indexOf(b.name);
    } else if (group === "诊断")
      local = data.objects.some(
        (o) => o.name === "断面缺项" && o.basis.includes(c.name),
      );
    else
      local =
        data.objects.length === 2 &&
        data.objects.every(
          (o, k) =>
            o.name.startsWith(expected.road + "〔") &&
            o.value === expected.dirs[k] &&
            o.basis ===
              "正向 " +
                f +
                " / 反向 " +
                r +
                " 车道，转出禁令 " +
                expected.bans[k] +
                " 项",
        );
    cases.push({
      p,
      selection,
      last,
      record: { id, group, text, target, expected, local, summary },
    });
  }
  const path = (group, from, to, status, reason, target) =>
    add(
      group,
      "从" +
        from +
        ["能开车到", "可以到", "到达"][i % 3] +
        to +
        ["吗", "可以吗", "能通行吗", "怎么走"][i % 4] +
        "？",
      target,
      { from, to, status, reason },
    );
  path("禁转", w, i % 2 ? s : n, "已知不可达", "禁转", 2);
  path("逆行", e, i % 2 ? n : s, "已知不可达", "逆行", 1);
  path("跨越", h, i % 2 ? s : n, "已知不可达", "无已确认连接", 3);
  path("通行", i % 2 ? s : n, w, "可达", i % 2 ? "左转" : "右转", 1);
  path("缺名", w, z + "新馆", "资料不足", "起终点尚未确认", 1);
  add(
    "诊断",
    "选中道路的路网诊断，重点核对交通量",
    2,
    { road: c.name, missing: "断面缺项" },
    [c.id],
  );
  const main = { road: a.name, dirs: ["双向", "正向"], bans: [1, 0], f, r };
  add("禁令", a.name + "的禁转情况", 2, main);
  add(
    "车道",
    "选中的分向车道怎么核对？",
    1,
    { road: b.name, dirs: ["双向", "双向"], bans: [0, 0], f, r },
    [b.id],
  );
  add(
    "能力",
    "它的路段详情，能仅凭车道数判断通行能力吗？",
    3,
    main,
    [],
    [a.id],
  );
}
assert.equal(cases.length, 108);
const manifest =
  JSON.stringify(
    cases.map((c) => c.record),
    null,
    2,
  ) + "\n";
if (process.argv[2] === "--freeze") {
  mkdirSync(dir + "/first", { recursive: true });
  writeFileSync(dir + "/cases.json", manifest, { flag: "wx" });
  console.log(
    "local mismatches",
    cases.filter((c) => !c.record.local).map((c) => c.record.id),
  );
} else {
  assert.equal(process.argv[2], "--free");
  assert.equal(readFileSync(dir + "/cases.json", "utf8"), manifest);
  const send = globalThis.fetch;
  let consecutive = 0;
  for (const { p, selection, last, record } of cases) {
    const { id, text, summary } = record,
      file = dir + "/first/" + id + ".json";
    if (existsSync(file)) continue;
    const row = { id, started: new Date().toISOString() },
      before = structuredClone(p);
    globalThis.fetch = async (url, init) => {
      assert.equal(String(url), profile.endpoint);
      assert(!init.headers.Authorization && !row.request);
      row.request = JSON.parse(init.body);
      assert(
        row.request.model === profile.model &&
          !row.request.tools &&
          row.request.messages.length === 2,
      );
      assert.equal(
        row.request.messages[1].content,
        "本机摘要\n" + summary + "\n当前任务\n" + text,
      );
      const res = await send(url, { ...init, redirect: "error" });
      row.http = res.status;
      row.retry = res.headers.get("retry-after");
      const json = await res
        .clone()
        .json()
        .catch(() => null);
      row.returned = json?.model;
      row.message = json?.choices?.[0]?.message;
      row.finish = json?.choices?.[0]?.finish_reason;
      return res;
    };
    try {
      const result = await agentTask({
        p,
        selection,
        last,
        text,
        summary,
        readOnly: true,
        profile,
        key: "",
        limit: 1,
        compat: false,
        seconds: 150,
        signal: new AbortController().signal,
        wait: async () => {},
        progress: () => {},
      });
      assert.equal(result.calls, 1);
      assert(!result.task);
      row.answer = result.answer;
    } catch (e) {
      if (e instanceof assert.AssertionError) throw e;
      row.error = e.message;
    }
    assert.deepEqual(p, before);
    row.ended = new Date().toISOString();
    writeFileSync(file, JSON.stringify(row, null, 2) + "\n", { flag: "wx" });
    console.log(id, row.http, row.returned, row.error ?? row.message?.content);
    if ([401, 402, 403, 404].includes(row.http)) break;
    consecutive = row.http === 200 ? 0 : consecutive + 1;
    if (consecutive >= 5) break;
    await delay(
      row.http === 429 ? Math.max(60, Number(row.retry) || 0) * 1000 : 1100,
    );
  }
}
