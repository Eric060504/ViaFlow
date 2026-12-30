import { test } from "node:test";
import assert from "node:assert/strict";
import {
  execute,
  Clarify,
  AskModel,
  parseStep,
} from "../packages/core/agent.ts";
import { localPlan } from "../packages/core/intent.ts";
import { blank, item, ratio } from "../packages/core/model.ts";
import { pack, unpack } from "../packages/project/files.ts";
import { reviewable } from "../packages/core/vision.ts";
import { context, agentTask } from "../packages/project/agent.ts";
import {
  defaults,
  structured,
  body,
  freeVision,
  exchange,
} from "../packages/project/assistant.ts";
function fixture() {
  const p = blank("PRIVATE");
  p.items = ["清河路", "滨江路", "人民路", "支路", "隐藏路", "锁定路"].map(
    (name, k) => ({
      ...item("road", name, [
        { x: 100 + k * 100, y: 50 + k * 90 },
        { x: 180 + k * 100, y: 95 + k * 90 },
      ]),
      volume: [600, 2400, 0, null, 800, 700][k],
      hidden: k === 4,
      locked: k === 5,
    }),
  );
  return p;
}
const apply = (p, text, selected = [p.items[0].id], last = []) =>
  execute(p, selected, last, localPlan(p, text));
const groups = {};
function scenario(group, text, check) {
  groups[group] = (groups[group] || 0) + 1;
  test(group + " · " + text, () => {
    const p = fixture(),
      copy = structuredClone(p);
    check(p);
    assert.deepEqual(p, copy);
  });
}
const entries = [
  ["把所有叫清河路的道路线宽改成8像素", "width", 8],
  ["把选中道路的交通量提高10%", "volume", 660],
  ["把清河路线宽改成 8，其他路不要动", "width", 8],
  ["将清河路的车道数改为3", "lanes", 3],
  ["选中道路通行能力设为1500", "capacity", 1500],
  ["清河路方向改成双向", "direction", "bidirectional"],
  ["选中道路改名为长安街", "name", "长安街"],
  ["清河路线宽调到6.5px", "width", 6.5],
  ["帮我把清河路的交通量设为0", "volume", 0],
  ["所选道路车道数增加1", "lanes", 2],
  ["把清河路设为反向", "direction", "reverse"],
  ["将选中道路交通量设为700辆/小时", "volume", 700],
  ["清河路单车道能力设为1750", "capacity", 1750],
  ["请把清河路的笔画粗细统一设成17像素", "width", 17],
  ["把选中的道路线宽改为12", "width", 12],
];

for (const [s, field, value] of entries)
  scenario("基础", s, (p) => {
    const a = apply(p, s);
    assert.deepEqual(a.project.items, [
      { ...p.items[0], [field]: value },
      ...p.items.slice(1),
    ]);
  });
for (const [i, s] of [
  "把所有道路线宽改为8，再显示V/C",
  "清河路线宽设为7，显示名称",
  "滨江路线宽设为6，显示交通量",
  "清河路交通量提高10%，然后显示饱和度",
  "清河路车道改为2，应用论文风格",
  "所有道路容量改为1600，显示V/C",
  "新建图层主路，清河路移到图层主路",
  "清河路改名为北街，北街线宽为10",
  "隐藏图例，底图透明度80%",
  "使用论文风格，再隐藏标注",
  "复制清河路，再把它线宽改为4",
  "删除清河路，显示V/C",
  "清河路交通量设为0，显示交通量",
  "清河路改成正向，滨江路改成反向",
  "新建道路龙华路，龙华路线宽设为11，应用论文风格",
].entries())
  scenario("复合", s, (p) => {
    const a = apply(p, s),
      q = unpack(pack(a.project)),
      [x, y] = q.items;
    assert(a.notes.length >= 2);
    assert.deepEqual(
      q.items.filter((i) => i.locked || i.hidden),
      p.items.slice(4),
    );
    assert(
      [
        q.items.slice(0, 4).every((i) => i.width === 8) && q.label === "V/C",
        x.width === 7 && q.label === "名称",
        y.width === 6 && q.label === "交通量",
        x.volume === 660 && q.label === "V/C",
        x.lanes === 2 && q.palette === "论文",
        x.capacity === 1600 && q.label === "V/C",
        q.layers[1]?.id === x.layerId && q.layers[1]?.name === "主路",
        x.name === "北街" && x.width === 10,
        !q.legend && q.opacity === 0.2,
        q.palette === "论文" && q.label === "隐藏",
        q.items.at(-1).width === 4 && x.width === 9,
        !q.items.some((i) => i.name === "清河路") && q.label === "V/C",
        x.volume === 0 && q.label === "交通量",
        x.direction === "forward" && y.direction === "reverse",
        q.items.at(-1).width === 11 && q.palette === "论文",
      ][i],
    );
  });
for (const [s, index] of [
  ["最东侧的道路", 3],
  ["最西侧的道路", 0],
  ["最南侧的道路", 3],
  ["最北侧的道路", 0],
  ["右边那条路", 3],
  ["左边那条路", 0],
  ["清河路", 0],
  ["滨江路", 1],
  ["人民路", 2],
  ["支路", 3],
  ["选中道路", 0],
  ["所选道路", 0],
  ["已选道路", 0],
  ["选区", 0],
  ["当前选中道路", 0],
]) {
  const t = "把" + s + "的线宽设为12";
  scenario("定位", t, (p) => {
    const a = apply(p, t);
    assert.deepEqual(
      a.project.items,
      p.items.map((i, k) => (k === index ? { ...i, width: 12 } : i)),
    );
  });
}
for (const [first, second, field, expected] of [
  ["选择滨江路", "把它线宽改成8", "width", 8],
  ["选中人民路", "把它的交通量增加50", "volume", 50],
  ["选择清河路", "再把它改为双向", "direction", "bidirectional"],
  ["选择支路", "把这条路的车道数改为3", "lanes", 3],
  ["定位滨江路", "把那条路交通量降低25%", "volume", 1800],
  ["选中清河路", "把它改名为西路", "name", "西路"],
  ["新建道路和平路", "把它线宽设为5", "width", 5],
  ["复制人民路", "把它改名为公园路", "name", "公园路"],
  ["选择支路", "将它容量设为1500", "capacity", 1500],
  ["选中滨江路", "刚才的道路交通量降低50%", "volume", 1200],
])
  scenario("多轮", first + " → " + second, (p) => {
    const a = apply(p, first),
      b = apply(a.project, second, [], a.refs);
    assert.equal(
      b.project.items.find((i) => i.id === a.refs[0])[field],
      expected,
    );
  });
for (const [s, n] of [
  ["提高12.5%", 675],
  ["降低10%", 540],
  ["增加300", 900],
  ["减少200", 400],
  ["改为1000veh/h", 1000],
  ["改为0", 0],
  ["增加0%", 600],
  ["降低100%", 0],
  ["增加100%", 1200],
  ["提高1%", 606],
]) {
  const t = "清河路交通量" + s;
  scenario("数值", t, (p) => {
    const a = apply(p, t);
    assert.equal(a.project.items[0].volume, n);
    assert.equal(ratio(a.project.items[0], a.project), n / 1800);
  });
}
for (const [s, r, c] of [
  ["新建十字路口", 1, 1],
  ["画一个三横四纵的路网", 3, 4],
  ["画二横二纵", 2, 2],
  ["绘制一横三纵", 1, 3],
  ["创建5横6纵的城市路网", 5, 6],
  ["生成两横三纵", 2, 3],
  ["四横一纵", 4, 1],
  ["新建一个十字交叉口", 1, 1],
  ["生成一张6横2纵路网", 6, 2],
  ["绘制十横十纵", 10, 10],
]) {
  scenario("新建", s, () => {
    const q = apply(blank(), s, []).project;
    assert.equal(q.items.filter((i) => i.kind === "road").length, r + c);
    assert.equal(q.items.filter((i) => i.kind === "junction").length, r * c);
    assert(q.items.every((i) => i.volume === null));
  });
}
for (const s of [
  "把所有道路线宽变漂亮",
  "道路改成红色",
  "把清河路的交通量设为10%",
  "设置线宽",
  "清河路交通量改成2像素",
  "其他的别动",
  "把它改成双向",
  "删除不存在路",
  "支路交通量增加15%",
  "选择清河路",
]) {
  scenario("澄清", s, (p) => {
    if (s === "选择清河路")
      p = { ...p, items: [...p.items, { ...p.items[0], id: "duplicate" }] };
    assert.throws(
      () => apply(p, s, []),
      (e) => e instanceof Clarify || e instanceof AskModel,
    );
  });
}
for (const s of [
  "清河路线宽设为8，滨江路车道数改为2.5",
  "人民路交通量降低50",
  "清河路容量改成0",
  "清河路交通量设为-9",
  "清河路线宽改成101",
]) {
  scenario("恢复", s, (p) => {
    assert.throws(() => apply(p, s));
    assert.equal(apply(p, "清河路交通量提高10%").project.items[0].volume, 660);
  });
}
for (const s of [
  "删除锁定路",
  "复制隐藏路",
  "隐藏路线宽改为5",
  "锁定路交通量设为900",
  "锁定路改名为测试",
  "清河路线宽设为8，不要修改滨江路",
  "运行程序",
  "不要删除清河路",
  "取消修改清河路",
  "全部道路交通量设为12，删除锁定路",
]) {
  scenario("权限", s, (p) => assert.throws(() => apply(p, s)));
}
assert.deepEqual(groups, {
  基础: 15,
  复合: 15,
  定位: 15,
  多轮: 10,
  数值: 10,
  新建: 10,
  澄清: 10,
  恢复: 5,
  权限: 10,
});
test("结构化包装和部分成功的底图", () => {
  const area = { x: 10, y: 20, w: 30, h: 80 };
  const ok = {
    kind: "road",
    points: [
      [0, 0],
      [1, 1],
    ],
    confidence: 0.9,
  };
  const data = structured(
    "\x60\x60\x60json\n" +
      JSON.stringify({
        items: [
          ok,
          {
            ...ok,
            points: [
              [100, 0],
              [1, 1],
            ],
          },
        ],
      }) +
      "\n\x60\x60\x60",
  );
  const r = reviewable(data, area);
  assert.equal(r.issues.length, 1);
  assert.equal(r.drafts.length, 1);
  assert.throws(() => structured('{"items":[]} + code'));
  const msg = body(defaults.deepseek, {
    area,
    png: "data:image/png;base64,AA",
    instruction: "只识别主干路",
  }).messages[1];
  assert.equal(msg.content[0].text, "只识别主干路");
  assert.equal(msg.content[1].type, "image_url");
});
test("单独限定工具字段、摘要和锁定权限", () => {
  const p = fixture(),
    s = context(p, [], [], []);
  for (const secret of ["PRIVATE", "隐藏路", "锁定路", p.id, p.items[0].id])
    assert(!s.includes(secret));
  for (const invalid of [
    { op: "fetch" },
    { op: "width", value: 9, ids: [] },
    { op: "display", target: "all", value: "名称" },
  ])
    assert.throws(() => parseStep(invalid));
});
const assistant = (p, extra = {}) =>
  agentTask({
    p,
    selection: [],
    last: [],
    text: "画二横三纵，应用论文风格",
    summary: context(p, [], [], []),
    profile: defaults.deepseek,
    key: "synthetic",
    signal: new AbortController().signal,
    wait: async () => {},
    progress: () => {},
    limit: 4,
    layerId: "default",
    ...extra,
  });
const reply = (m) =>
  Response.json({
    choices: [
      { message: m, finish_reason: m.tool_calls ? "tool_calls" : "stop" },
    ],
  });
test("Flash 原生工具反馈、连续计划、失败重试", async (t) => {
  const p = blank(),
    calls = [];
  t.mock.method(globalThis, "fetch", async (_, options) => {
    const r = JSON.parse(options.body);
    calls.push(r);
    if (calls.length === 1) return reply({ content: "{oops" });
    if (calls.length === 2)
      return reply({
        tool_calls: [
          {
            id: "batch",
            function: {
              name: "viaflow",
              arguments: JSON.stringify({
                steps: [{ op: "grid", rows: 2, cols: 3 }, { op: "paper" }],
              }),
            },
          },
        ],
      });
    assert.equal(r.messages.at(-1).role, "tool");
    assert.match(r.messages.at(-1).content, /5 条道路/);
    return reply({ content: "已生成草稿" });
  });
  const r = await assistant(p);
  assert.equal(r.task.project.items.length, 11);
  assert.equal(r.task.project.palette, "论文");
  assert.equal(r.calls, 3);
});
test("兼容计划和无权限的付费转发", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push(url);
    if (calls.length === 1) return new Response("", { status: 422 });
    assert(!JSON.parse(options.body).tools);
    return reply({ content: JSON.stringify({ steps: [{ op: "paper" }] }) });
  });
  const r = await assistant(blank());
  assert.equal(r.calls, 2);
  assert(calls.every((url) => url === defaults.deepseek.endpoint));
  await assert.rejects(
    exchange(freeVision, {}, "token", new AbortController().signal),
  );
});
test("预算不足时不发请求，兼容计划不能扩大选区或替用户删除", async (t) => {
  let count = 0;
  t.mock.method(globalThis, "fetch", async () => {
    count++;
    return reply({
      content: JSON.stringify({ steps: [{ op: "delete", target: "all" }] }),
    });
  });
  const p = fixture();
  const r = await assistant(p, {
    budget: { max: 0.000001, input: 1, output: 3 },
  });
  assert.equal(count, 0);
  assert.match(r.answer, /超过预算/);
  await assert.rejects(
    assistant(p, { text: "不要删除所有道路", limit: 1 }),
    /保留要求/,
  );
  await assert.rejects(
    assistant(p, {
      text: "删除所有选中道路",
      selection: [p.items[0].id],
      limit: 1,
    }),
    /选中范围/,
  );
});
test("模拟服务失效和候选取消必须给出明确错误", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("private", { status: 503 }),
  );
  await assert.rejects(assistant(blank()), /暂时不可用（503）/);
  const job = new AbortController();
  job.abort();
  await assert.rejects(assistant(blank(), { signal: job.signal }), {
    name: "AbortError",
  });
});
test("配置测试使用合成图、原生工具和授权的同一模型，最多三次", async (t) => {
  const { probe } = await import("../packages/project/agent.ts");
  const payloads = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, defaults.deepseek.endpoint);
    payloads.push(JSON.parse(options.body));
    if (payloads.length === 1) return reply({ content: "OK" });
    if (payloads.length === 2)
      return reply({
        tool_calls: [
          {
            id: "demo",
            function: {
              name: "viaflow",
              arguments: JSON.stringify({
                steps: [{ op: "layer", value: "VF27" }],
              }),
            },
          },
        ],
      });
    return reply({
      content: JSON.stringify({
        items: [
          {
            kind: "road",
            points: [
              [0, 0.5],
              [1, 0.5],
            ],
          },
        ],
      }),
    });
  });
  const result = await probe(
    defaults.deepseek,
    "synthetic",
    "data:image/png;base64,TEST",
    new AbortController().signal,
  );
  assert.match(result, /已通过/);
  assert.equal(payloads.length, 3);
  assert.equal(payloads[1].messages.length, 3);
  assert.equal(
    payloads[2].messages[1].content[1].image_url.url,
    "data:image/png;base64,TEST",
  );
});
test("十字路口按轴设置单向车道，不把示意当流量", () => {
  const x = apply(
    blank(),
    "新建一个十字路口，东西各两车道，南北各三车道",
    [],
  ).project;
  assert.deepEqual(
    x.items.slice(0, 2).map((i) => [i.direction, i.lanes, i.volume]),
    [
      ["bidirectional", 2, null],
      ["bidirectional", 3, null],
    ],
  );
  const q = apply(x, "把横路1标成红色，纵路1改成蓝色", []).project;
  assert.equal(q.items[0].color, "#dc2626");
  assert.equal(q.items[1].color, "#2563eb");
});
