import { test } from "node:test";
import assert from "node:assert/strict";
import { blank, item, validate } from "../packages/core/model.ts";
import { command, grant, modelTool, tool } from "../packages/core/commands.ts";
import { recognize, addDrafts, pending } from "../packages/core/vision.ts";
import {
  body,
  defaults,
  destination,
  request,
} from "../packages/project/assistant.ts";
import { pack, unpack } from "../packages/project/files.ts";
import { seal, unseal } from "../packages/project/modelSettings.ts";

const road = item("road", "样本", [
  { x: 0, y: 0 },
  { x: 4, y: 1 },
]);
const p = {
  ...blank(),
  items: [
    road,
    { ...road, id: "b", lanes: null, volume: 0 },
    { ...road, id: "c", locked: true },
    { ...road, id: "d", hidden: true },
  ],
};
const ids = [road.id],
  g = grant(p, ids, "selected");
const change = { op: "width", scope: "selected", value: 8 };
const region = { x: 100, y: 10, w: 300, h: 200 };
const detected = {
  kind: "road",
  points: [
    [0, 0.2],
    [0.9, 1],
  ],
  confidence: 0.8,
};
const vision = (items) => recognize({ items }, region);
const profile = {
  ...defaults.custom,
  model: "text",
  endpoint: "https://service.invalid/chat",
};
const text = { scope: "selected", text: "线宽8" };
test("只绑定获准的可编辑道路，拒绝失效目标、隐藏目标和扩大范围", () => {
  assert.deepEqual(grant(p, [], "all").targets, [road.id, "b"]);
  assert.throws(() => grant(p, [], "selected"));
  for (const selection of [[], ["b"], ["c"], ["d"]])
    assert.throws(() => tool(p, selection, g, change));
  assert.throws(() => tool({ ...p, items: [] }, ids, g, change));
  assert.throws(() => tool(p, ids, { ...g, targets: ["b"] }, change));
  assert.throws(() =>
    modelTool(p, [], grant(p, [], "all"), "所有选中道路线宽8", {
      ...change,
      scope: "all",
    }),
  );
  assert.throws(() => command(p, "所有选中道路线宽8", []));
  assert.equal(command(p, "所有选中道路线宽8", ids).changed, 1);
});
test("拒绝脚本、链接、多余字段、错误参数及臆测流量", () => {
  for (const invalid of [
    null,
    "fetch(url)",
    [{ ...change }],
    { ...change, op: "export" },
    { ...change, scope: "all" },
    { ...change, targetIds: ["b"] },
    { ...change, url: "https://service.invalid" },
    ...["8", -1, NaN, Infinity, null, 0, 101].map((value) => ({
      ...change,
      value,
    })),
  ])
    assert.throws(() => tool(p, ids, g, invalid));
  for (const instruction of [
    "设为合适的交通量",
    "交通量从8改为9",
    "交通量改为-8",
    "取消交通量改为8",
  ])
    assert.throws(() =>
      modelTool(p, ids, g, instruction, { ...change, op: "volume" }),
    );
  assert.equal(
    modelTool(p, ids, g, "交通量改成0", { ...change, op: "volume", value: 0 })
      .project.items[0].volume,
    0,
  );
  assert.equal(p.items[0].volume, null);
});
test("缺失和零流量分开，显示工具只能作用于全图显示", () => {
  assert.deepEqual(command(p, "找出没有填写交通量的道路", []).ids, ids);
  assert.deepEqual(command(p, "找出数据缺失道路", []).ids, [road.id, "b"]);
  const permission = grant(p, ids, "view");
  assert.throws(() => tool(p, ids, permission, { ...change, scope: "view" }));
  assert.equal(
    tool(p, ids, permission, { op: "opacity", scope: "view", value: 0 }).project
      .opacity,
    0,
  );
  assert.throws(() =>
    tool(p, ids, permission, { op: "label", scope: "view", value: "<code>" }),
  );
  assert.equal(command(p, "底图透明度 80%", []).project.opacity, 0.2);
});
test("按裁切范围映射画幅，边界 80% 放行，缺失与低置信度逐项复核", () => {
  const list = vision([
    detected,
    { kind: "junction", points: [[0.5, 0.5]] },
    { ...detected, confidence: 0.7999 },
  ]);
  assert.deepEqual(list.map(pending), [false, true, true]);
  assert.deepEqual(list[0].points, [
    { x: 100, y: 50 },
    { x: 370, y: 210 },
  ]);
  assert.deepEqual(list[1].points, [{ x: 250, y: 110 }]);
  assert.throws(() => addDrafts(p, "default", list));
  list[1].reviewed = true;
  assert.throws(() => addDrafts(p, "default", list));
  list[2].reviewed = true;
  assert.throws(() =>
    addDrafts(
      { ...p, layers: [{ ...p.layers[0], locked: true }] },
      "default",
      list,
    ),
  );
  const next = addDrafts(p, "default", list).project;
  const persisted = unpack(pack(next));
  assert.deepEqual(persisted.items, next.items);
  assert.equal(next.items.at(-1).lanes, null);
  assert.equal(next.items.at(-1).volume, null);
  assert.equal(p.items.length, 4);
  for (const recognition of [
    null,
    { confidence: 0, reviewed: false },
    { confidence: 2, reviewed: true },
    { confidence: null, reviewed: true, key: "bad" },
  ])
    assert.throws(() => validate({ ...p, items: [{ ...road, recognition }] }));
});
test("视觉拒绝越界和非几何数据", () => {
  for (const delta of [
    { kind: "label" },
    { points: [[0.5, 0.5]] },
    {
      points: [
        [0, 0],
        [0, 0],
      ],
    },
    {
      points: [
        [1.01, 0],
        [0, 0],
      ],
    },
    { confidence: "99%" },
    { confidence: 1.1 },
    { volume: 1 },
    { name: "<script>" },
  ])
    assert.throws(() => vision([{ ...detected, ...delta }]));
  assert.throws(() => vision(Array(41).fill(detected)));
  const a = vision([detected]);
  a[0].points[0].x = -1;
  assert.throws(() => addDrafts(p, "default", a));
});
test("接口地址约束、视觉开关和两套最小载荷", () => {
  for (const endpoint of [
    "file://localhost/a",
    "http://service.invalid",
    "https://u:k@host",
    "https://host/?key=foo",
    "https://host/#key",
    "http://localhost.invalid",
  ])
    assert.throws(() => destination({ ...profile, endpoint }));
  assert.equal(
    destination({ ...defaults.ollama, model: "demo" }),
    defaults.ollama.endpoint,
  );
  const image = { png: "data:image/png;base64,AAAA", area: region };
  assert.throws(() => body(profile, image));
  assert.equal(
    body({ ...profile, vision: true }, image).messages[1].content[1].image_url
      .url,
    image.png,
  );
  assert.deepEqual(
    body({ ...defaults.ollama, vision: true }, image).messages[1].images,
    ["AAAA"],
  );
  assert.deepEqual(body(profile, text).messages[1], {
    role: "user",
    content: text.text,
  });
  assert(
    !JSON.stringify(body({ ...profile, vision: true }, image)).includes("area"),
  );
});
test("预设请求参数与自定义接口隔离，免费模型不接收认证头", async () => {
  assert.equal(body(defaults.free, text).reasoning.enabled, false);
  assert.equal(
    body(defaults.deepseek, text).response_format.type,
    "json_object",
  );
  assert.equal(
    body({ ...profile, model: defaults.deepseek.model }, text).thinking,
    undefined,
  );
  await assert.rejects(
    request(defaults.free, text, "secret", new AbortController().signal),
    /无需密钥/,
  );
});
test("配置密钥不可导出，绑定接口、模型、协议及配置位置", async () => {
  const token = crypto.randomUUID();
  const sealed = structuredClone(await seal("custom", profile, token));
  assert.equal(sealed.key.extractable, false);
  assert.equal(await unseal("custom", profile, sealed), token);
  for (const delta of [
    { endpoint: "https://other.invalid" },
    { model: "other" },
    { api: "ollama" },
  ])
    await assert.rejects(unseal("custom", { ...profile, ...delta }, sealed));
  await assert.rejects(unseal("ollama", profile, sealed));
});
test("认证失败和限额消息不回显响应正文", async (t) => {
  let status;
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("private", { status }),
  );
  for (const [code, msg] of [
    [401, "认证"],
    [402, "额度"],
    [429, "限额"],
  ]) {
    status = code;
    await assert.rejects(
      request(profile, text, "", new AbortController().signal),
      (e) => e.message.includes(msg) && !e.message.includes("private"),
    );
  }
});
test("异常、拒绝、超长或夹带工具调用的返回不被接受，不回显原文", async (t) => {
  const key = crypto.randomUUID();
  const controller = new AbortController();
  let raw;
  t.mock.method(globalThis, "fetch", async (_, options) => {
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    assert(!options.body.includes(key));
    return new Response(raw);
  });
  for (const msg of [
    { content: key },
    { content: "{}", tool_calls: [] },
    { content: "{}", refusal: key },
    { content: " ".repeat(132000) + "{}" },
    { content: "{};run()" },
  ]) {
    raw = JSON.stringify({ choices: [{ message: msg }] });
    await assert.rejects(
      request(profile, text, key, controller.signal),
      (e) => !e.message.includes(key) && e.message.includes("格式无效"),
    );
  }
});
test("超时、主动取消和迟到响应", async (t) => {
  t.mock.method(globalThis, "fetch", async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    return Response.json({ choices: [{ message: { content: "{}" } }] });
  });
  const a = new AbortController();
  await assert.rejects(request(profile, text, "", a.signal, 1), /超时/);
  const job = request(profile, text, "", a.signal);
  a.abort();
  await assert.rejects(job, /取消/);
});
