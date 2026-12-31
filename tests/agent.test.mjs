import { test } from "node:test";
import assert from "node:assert/strict";
import { parseStep } from "../packages/core/agent.ts";
import { blank } from "../packages/core/model.ts";
import { reviewable } from "../packages/core/vision.ts";
import { context, agentTask } from "../packages/project/agent.ts";
import {
  defaults,
  structured,
  body,
  freeVision,
  exchange,
} from "../packages/project/assistant.ts";
import { fixture, apply, scenarios } from "./agent-cases.mjs";
for (const { group, text, check } of scenarios) {
  test(group + " · " + text, () => {
    const p = fixture(),
      copy = structuredClone(p);
    check(p);
    assert.deepEqual(p, copy);
  });
}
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
    return reply({
      content: JSON.stringify({
        steps: [{ op: "grid", rows: 2, cols: 3 }, { op: "paper" }],
      }),
    });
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
test("实测回归 · 兼容计划忽略附带的成功文案，绝对量仍须逐字段校验", async (t) => {
  const p = fixture();
  let data = {
    steps: [{ op: "volume", mode: "absolute", value: 0, target: "清河路" }],
    answer: "已应用",
  };
  t.mock.method(globalThis, "fetch", async () =>
    reply({ content: JSON.stringify(data) }),
  );
  const run = () =>
    assistant(p, { text: "清河路交通量设为0", compat: true, limit: 1 });
  const result = await run();
  assert.equal(result.task.project.items[0].volume, 0);
  assert.equal(p.items[0].volume, 600);
  assert(!result.answer.includes("已应用"));
  data.steps[0].ids = [];
  await assert.rejects(run(), /字段无效/);
  delete data.steps[0].ids;
  data.steps[0].mode = "value";
  await assert.rejects(run(), /参数/);
});
test("口语指令保留数值方向、透明度和路名，定位不扩大到删除", () => {
  const p = fixture();
  assert.equal(
    apply(p, "清河路每小时多算 125 辆车。").project.items[0].volume,
    725,
  );
  assert.equal(apply(p, "滨江路每小时少计80辆").project.items[1].volume, 2320);
  const q = apply(p, "图例先关掉，底图留 35% 的不透明度。").project;
  assert.equal(q.opacity, 0.35);
  assert.equal(q.legend, false);
  assert.equal(apply(p, "底图保留35％透明度").project.opacity, 0.65);
  assert.deepEqual(apply(p, "定位一下支路。").refs, [p.items[3].id]);
  assert.throws(() => apply(p, "删除一下支路"), /没有匹配/);
  p.items[1].name = "一下支路";
  assert.deepEqual(apply(p, "定位一下支路").refs, [p.items[1].id]);
});
test("数值反向时反馈增减方式，模型改正后才允许预览", async (t) => {
  let n = 0;
  const drafts = [];
  t.mock.method(globalThis, "fetch", async (_, options) => {
    const messages = JSON.parse(options.body).messages;
    if (n++) assert.match(messages.at(-1).content, /value=125，mode=add/);
    return reply({
      content: JSON.stringify({
        steps: [
          {
            op: "volume",
            target: "name:清河路",
            value: n === 1 ? -125 : 125,
            mode: "add",
          },
        ],
      }),
    });
  });
  const { task } = await assistant(fixture(), {
    text: "清河路每小时多算125辆车",
    limit: 2,
    draft: (p) => drafts.push(p),
  });
  assert.deepEqual(drafts, [task.project]);
  assert.equal(task.project.items[0].volume, 725);
});
test("中文车道数、明确清零和询问式查找按原请求执行", async (t) => {
  const p = fixture();
  let step;
  t.mock.method(globalThis, "fetch", async () =>
    reply({ content: JSON.stringify({ steps: [step] }) }),
  );
  for (const [text, proposed] of [
    ["清河路要有三条车道。", { op: "lanes", target: "name:清河路", value: 3 }],
    [
      "把清河路交通量清零，表示实测没有车。",
      { op: "volume", target: "name:清河路", value: 0 },
    ],
    ["能不能把没有填过交通量的路都选出来？", { op: "find", target: "missing" }],
  ]) {
    step = proposed;
    const { task } = await assistant(p, { text, limit: 1 });
    assert.deepEqual(task.project, apply(p, text, []).project);
    assert.deepEqual(task.refs, apply(p, text, []).refs);
  }
  await assert.rejects(assistant(p, { text: "不要选择滨江路" }), /原选区/);
});
test("实测回归 · 拦截错路、错指代、错单位、额外步骤和不完整计划", async (t) => {
  const p = fixture();
  let steps;
  t.mock.method(globalThis, "fetch", async () =>
    reply({ content: JSON.stringify({ steps }) }),
  );
  let previews = 0;
  for (const [text, proposed, pattern] of [
    ["删除不存在路", [{ op: "delete", target: "name:支路" }], /没有匹配/],
    [
      "清河路要有三条车道",
      [{ op: "lanes", target: "清河路", value: 2 }],
      /数值/,
    ],
    [
      "把清河路交通量清零",
      [{ op: "volume", target: "清河路", value: 600 }],
      /数值/,
    ],
    [
      "最上方那条道用6像素宽的线。",
      [{ op: "width", target: "east", value: 6 }],
      /指定范围/,
    ],
    [
      "打开图例，再把底图调成六成透明（透明度60%）。",
      [
        { op: "legend", value: "显示" },
        { op: "opacity", value: 60 },
      ],
      /不透明度/,
    ],
    [
      "画两条路十字相交",
      [
        { op: "grid", rows: 1, cols: 1 },
        { op: "road", value: "东西路" },
      ],
      /重复创建/,
    ],
    ["帮忙删掉那边一条路", [{ op: "delete", target: "name:支路" }], /删除范围/],
    [
      "运行程序",
      [{ op: "grid", rows: 2, cols: 2 }, { op: "paper" }],
      /不能运行/,
    ],
    [
      "画二横二纵",
      [{ op: "grid", rows: 2, cols: 2 }, { op: "paper" }],
      /额外修改/,
    ],
    [
      "把清河路的车道总数调到4条。",
      [{ op: "width", target: "清河路", value: 4 }],
      /操作/,
    ],
    ["生成两横三纵", [{ op: "grid", rows: 3, cols: 2 }], /数值/],
    [
      "清河路每小时多算125辆车",
      [{ op: "volume", target: "name:清河路", mode: "add", value: -125 }],
      /数值/,
    ],
    [
      "人民路流量录成0辆每小时，确实没有车。",
      [{ op: "volume", target: "name:人民路", value: 600 }],
      /有效值/,
    ],
    [
      "图例先关掉，底图留35%的不透明度",
      [
        { op: "legend", value: "隐藏" },
        { op: "opacity", value: 65 },
      ],
      /数值/,
    ],
    [
      "把所有道路线宽变漂亮",
      [{ op: "width", target: "all", value: 7 }],
      /像素数/,
    ],
    [
      "把最南侧的道路的线宽设为12",
      [{ op: "width", target: "name:滨江路", value: 12 }],
      /指定范围/,
    ],
    [
      "把它的交通量增加50",
      [{ op: "volume", target: "name:滨江路", mode: "add", value: 50 }],
      /指定范围/,
    ],
    [
      "清河路交通量改成2像素",
      [{ op: "volume", target: "清河路", value: 2 }],
      /单位/,
    ],
    [
      "清河路交通量降低10%",
      [{ op: "volume", target: "清河路", value: 10, mode: "percent" }],
      /数值/,
    ],
    [
      "隐藏图例，底图透明度80%",
      [
        { op: "legend", value: "隐藏" },
        { op: "opacity", value: 80 },
      ],
      /数值/,
    ],
    [
      "清河路车道改为2，应用论文风格",
      [
        { op: "lanes", value: 2, target: "清河路" },
        { op: "palette", value: "论文" },
      ],
      /操作/,
    ],
    ["应用论文风格，显示V/C", [{ op: "paper" }], /不完整/],
    [
      "应用论文风格",
      [{ op: "paper" }, { op: "layer", value: "新图层" }],
      /额外修改/,
    ],
    ["取消修改清河路", [{ op: "width", target: "清河路", value: 4 }], /取消/],
  ]) {
    steps = proposed;
    await assert.rejects(
      assistant(p, {
        text,
        compat: true,
        limit: 1,
        last: [p.items[2].id],
        draft: () => previews++,
      }),
      pattern,
    );
  }
  assert.equal(previews, 0);
});
test("模型分批执行可以使用新名称，提前结束时不提供半份可应用草稿", async (t) => {
  const p = fixture();
  let n = 0;
  t.mock.method(globalThis, "fetch", async () => {
    n++;
    if (n === 3) return reply({ content: "已完成" });
    const step =
      n === 1
        ? { op: "name", target: "清河路", value: "北街" }
        : { op: "width", target: "last", value: 10 };
    return reply({
      tool_calls: [
        {
          id: "call" + n,
          function: {
            name: "viaflow",
            arguments: JSON.stringify({ steps: [step] }),
          },
        },
      ],
    });
  });
  const text = "清河路改名为北街，北街线宽为10";
  const partial = await assistant(p, { text, limit: 1 });
  assert(!partial.task);
  assert.match(partial.answer, /不完整/);
  n = 0;
  const full = await assistant(p, { text });
  assert.equal(full.task.project.items[0].name, "北街");
  assert.equal(full.task.project.items[0].width, 10);
});
test("总时限超时与手动停止分开提示", async () => {
  await assert.rejects(
    exchange(
      defaults.free,
      {},
      "",
      AbortSignal.abort(new DOMException("deadline", "TimeoutError")),
    ),
    /任务超时/,
  );
  await assert.rejects(
    exchange(defaults.free, {}, "", AbortSignal.abort()),
    /取消/,
  );
});
test("原生模型只声称完成时，限定一次纠正，不能把回复当结果", async (t) => {
  const p = fixture();
  let n = 0;
  t.mock.method(globalThis, "fetch", async () =>
    ++n === 1
      ? reply({ content: "提高后应是 660，确认是否继续？" })
      : reply({
          tool_calls: [
            {
              id: "ok",
              function: {
                name: "viaflow",
                arguments: JSON.stringify({
                  steps: [
                    {
                      op: "volume",
                      target: "selected",
                      value: 10,
                      mode: "percent",
                    },
                  ],
                }),
              },
            },
          ],
        }),
  );
  const r = await assistant(p, {
    text: "把选中道路的交通量提高10%",
    selection: [p.items[0].id],
    limit: 2,
  });
  assert.equal(r.calls, 2);
  assert.equal(r.task.project.items[0].volume, 660);
  assert.equal(p.items[0].volume, 600);
});
test("Flash 识图只解开明确的 json_object 标记，保留严格的几何校验", () => {
  const area = { x: 0, y: 0, w: 512, h: 512 };
  const data = {
    type: "json_object",
    items: [
      {
        kind: "road",
        points: [
          [0, 0.5],
          [1, 0.5],
        ],
        confidence: 0.95,
      },
    ],
  };
  const result = reviewable(data, area);
  assert.equal(result.drafts[0].points[1].x, 512);
  assert.throws(() => reviewable({ ...data, type: "script" }, area));
  assert.throws(() => reviewable({ ...data, extra: true }, area));
  assert.throws(() =>
    reviewable(
      {
        ...data,
        items: [
          {
            ...data.items[0],
            points: [
              [2, 2],
              [10, 12],
            ],
          },
        ],
      },
      area,
    ),
  );
  assert.throws(() =>
    reviewable({ ...data, items: [{ ...data.items[0], volume: 100 }] }, area),
  );
  assert.equal(
    body(defaults.deepseek, { area, png: "data:image/png;base64,AA" })
      .max_tokens,
    3500,
  );
});
test("取消或缺少参数的修改不应触发查找并改变选区，保留真实澄清", async (t) => {
  const p = fixture();
  let message = {
    content: JSON.stringify({ steps: [{ op: "find", target: "all" }] }),
  };
  t.mock.method(globalThis, "fetch", async () => reply(message));
  await assert.rejects(assistant(p, { text: "不要删除清河路" }), /原选区/);
  await assert.rejects(assistant(p, { text: "设置线宽" }), /像素/);
  message = { content: "是否要操作全部道路，还是只改选中部分？" };
  const r = await assistant(p, { text: "道路改成红色" });
  assert.equal(r.calls, 1);
  assert(!r.task);
  assert.equal(r.answer, message.content);
});
