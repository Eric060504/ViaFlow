import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, scenarios } from "./agent-cases.mjs";
import { blank, item } from "../packages/core/model.ts";
import { template } from "../packages/core/signals.ts";
import { networkQuestion, reviewNetwork } from "../packages/core/network.ts";
import { defaults } from "../packages/project/assistant.ts";
import { agentTask, probe } from "../packages/project/agent.ts";
const show = (r) => r.parts.map((e) => e.text).join("\n");

test("路网问答与原有百题操作分流", () => {
  for (const s of scenarios)
    assert.equal(networkQuestion(s.text), false, s.text);
  for (const text of [
    "检查当前路网",
    "帮我找出路网中的问题",
    "识别我画好的路网有哪些问题",
    "选中的道路怎么样",
    "交通量为0的有几条？",
    "如果清河路增加一条车道饱和度会怎么变",
    "这条路呢",
    "建议先处理哪里",
    "桥头路口附近有哪些路",
    "为什么",
  ])
    assert(networkQuestion(text), text);
  for (const text of [
    "识别底图",
    "你能帮我让横路1更醒目吗？",
    "找出未填交通量的道路",
    "选中横路1",
    "检查完把清河路的车道数改为2",
  ])
    assert(!networkQuestion(text), text);
});
test("只读体检与定位引用，缺失不等于零，单车道覆盖工程值", () => {
  const p = fixture();
  p.items[0].capacity = 600;
  const before = structuredClone(p);
  const result = reviewNetwork(p, "检查当前路网");
  assert.match(show(result), /4 条道路 · 0 个路口 · 3 条可算/);
  assert.match(show(result), /2 条 V\/C ≥ 1/);
  assert.match(show(result), /缺交通量 1 条/);
  assert.deepEqual(result.refs, [p.items[1].id, p.items[0].id]);
  assert.deepEqual(reviewNetwork(p, "哪些路的 V/C 大于 1？").refs, [
    p.items[1].id,
  ]);
  assert.deepEqual(
    reviewNetwork(p, "哪些路的饱和度不低于1？").refs,
    result.refs,
  );
  assert.deepEqual(reviewNetwork(p, "哪些路缺交通量？").refs, [p.items[3].id]);
  assert.deepEqual(reviewNetwork(p, "交通量为0的有几条？").refs, [
    p.items[2].id,
  ]);
  assert.deepEqual(reviewNetwork(p, "哪条路的饱和度最低？").refs, [
    p.items[2].id,
  ]);
  assert.deepEqual(p, before);
});
test("同名先消歧、按点选和上轮追问，重新读取工程", () => {
  const p = fixture();
  p.items[0].name = "横路1";
  p.items[1].name = "横路10";
  const highest = reviewNetwork(p, "哪条路的饱和度最高？");
  assert.match(show(highest), /横路10 .*1.33/);
  assert.deepEqual(reviewNetwork(p, "横路10呢").refs, highest.refs);
  p.items[1].volume = 1800;
  assert.match(
    show(reviewNetwork(p, "为什么", [p.items[0].id], highest.refs)),
    /横路10 .*1.00/,
  );
  assert.match(
    show(reviewNetwork(p, "这条路呢", [p.items[0].id], highest.refs)),
    /横路1 .*0.33/,
  );
  p.items[0].name = "横路10";
  assert.throws(
    () => reviewNetwork(p, "分析横路10"),
    (err) => err.choices.length === 2,
  );
  assert.deepEqual(
    reviewNetwork(p, "分析横路10", highest.refs).refs,
    highest.refs,
  );
  assert.throws(() => reviewNetwork(p, "未知路的交通量是多少"), /未匹配/);
  assert.throws(() => reviewNetwork(blank(), "分析路网"), /暂无/);
});
test("并列、缺车道、方向、缺比较值", () => {
  const p = fixture();
  p.items[0].lanes = null;
  p.items[1].volume = 0;
  p.items[1].direction = "reverse";
  assert.deepEqual(reviewNetwork(p, "哪些是单向道路？").refs, [p.items[1].id]);
  assert.match(show(reviewNetwork(p, "哪些路缺车道？")), /清河路 · 缺车道数/);
  assert.match(show(reviewNetwork(p, "交通量最低的路是？")), /2 条并列/);
  assert.match(
    show(reviewNetwork(p, "选中的路哪条饱和度最高？", [p.items[0].id])),
    /无法排名/,
  );
});
test("经过线段中部、弯道、路口偏位与显式方案关联分开", () => {
  const p = blank();
  const road = item("road", "东西路", [
    { x: 0, y: 100 },
    { x: 400, y: 100 },
  ]);
  const curve = item("road", "弯路", [
    { x: 0, y: 0 },
    { x: 200, y: 200 },
    { x: 400, y: 0 },
  ]);
  curve.smooth = true;
  const j = item("junction", "广场口", [{ x: 80, y: 100 }]);
  const far = item("junction", "桥头口", [{ x: 400, y: 450 }]);
  const plan = template(j.id);
  plan.arms[0].roadId = road.id;
  const bad = template(far.id);
  bad.arms[2].roadId = road.id;
  p.items = [road, curve, j, far];
  p.plans = [plan, bad];
  const result = reviewNetwork(p, "检查当前路网");
  assert.match(show(result), /位置待核 · 1 个路口附近不足两条道路\n桥头口/);
  assert.match(show(result), /方案与图面位置待核 · 桥头口/);
  const info = show(reviewNetwork(p, "广场口附近有哪些路？配时周期多长？"));
  assert.match(info, /周期 100 秒 · 4 相位/);
  assert.match(info, /方案关联 · 北进口 → 东西路/);
  assert.match(info, /图面邻近 · 东西路、弯路/);
  assert.match(info, /不能据此确认连通/);
  road.locked = true;
  assert.doesNotMatch(reviewNetwork(p, "检查当前路网").summary(), /东西路/);
});
test("只读摘要只含可编辑路网与本轮事实，截断优先相关对象", () => {
  const p = fixture();
  p.image = "PRIVATEIMAGE";
  p.legacy = { x: "PRIVATELEGACY" };
  p.items.push(item("label", "PRIVATELABEL", [{ x: 2, y: 10 }]));
  for (let k = 0; k < 90; k++)
    p.items.push({ ...p.items[0], id: crypto.randomUUID(), name: "道路" + k });
  const s = reviewNetwork(p, "道路89呢").summary();
  for (const secret of ["PRIVATE", "隐藏路", "锁定路", p.id, p.items[0].id])
    assert(!s.includes(secret));
  const data = JSON.parse(s);
  assert.equal(data.objects.length, 1);
  assert.equal(data.objects[0].name, "道路89");
  assert.equal(data.counts.omitted, 93);
  const whole = JSON.parse(reviewNetwork(p, "检查当前路网").summary());
  assert.equal(whole.objects.length, 80);
  assert.equal(whole.counts.omitted, 14);
});
test("只读通道拒绝工具和计划，不预览、不重试，遵守预算", async (t) => {
  const p = fixture(),
    before = structuredClone(p);
  const text = "为何滨江路饱和度高？";
  const inputs = {
    p,
    text,
    readOnly: true,
    summary: reviewNetwork(p, text).summary(),
    key: "",
    signal: new AbortController().signal,
    profile: defaults.free,
    limit: 1,
    compat: true,
    selection: [],
    last: [],
    layerId: "default",
    wait: async () => {},
    progress: () => {},
    draft: () => assert.fail("unexpected draft"),
  };
  let calls = 0;
  const replies = [
    {
      tool_calls: [
        {
          id: "t",
          function: {
            name: "viaflow",
            arguments: '{"steps":[{"op":"paper"}]}',
          },
        },
      ],
      content: "已处理",
    },
    { content: '{"steps":[{"op":"paper"}]}' },
    { content: "人民路没有填交通量，显示 volume 为 0；支路 volume 为 null。" },
    { content: "支路的交通量为零。" },
    { content: "滨江路 V/C 为 1.33。" },
  ];
  t.mock.method(globalThis, "fetch", async (url, { body }) => {
    const payload = JSON.parse(body);
    assert(!payload.tools);
    assert.match(payload.messages[0].content, /只读/);
    return Response.json({ choices: [{ message: replies[calls++] }] });
  });
  for (let n = 0; n < 2; n++)
    await assert.rejects(agentTask(inputs), /只读说明/);
  for (let n = 0; n < 2; n++)
    await assert.rejects(agentTask(inputs), /工程记录矛盾/);
  assert.equal((await agentTask(inputs)).task, undefined);
  const over = await agentTask({
    ...inputs,
    budget: { input: 1, output: 1, max: 0.00001 },
  });
  assert.equal(over.calls, 0);
  assert.equal(calls, 5);
  assert.deepEqual(p, before);
});
test("文字模型测试无需图片", async (t) => {
  let count = 0;
  t.mock.method(globalThis, "fetch", async (url, { body }) => {
    assert(!body.includes("image_url"));
    const message =
      ++count === 1
        ? { content: "OK" }
        : {
            tool_calls: [
              {
                function: {
                  name: "viaflow",
                  arguments: '{"steps":[{"op":"layer","value":"VF27"}]}',
                },
              },
            ],
          };
    return Response.json({ choices: [{ message }] });
  });
  assert.match(
    await probe(defaults.free, "", undefined, new AbortController().signal),
    /未测试图片/,
  );
  assert.equal(count, 2);
});
