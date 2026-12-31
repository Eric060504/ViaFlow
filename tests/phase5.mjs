import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { unpack } from "../packages/project/files.ts";

const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
page.setDefaultTimeout(4500);
const errors = [],
  requests = [];
const secret = crypto.randomUUID(),
  origin = "https://service.invalid/v1/chat/completions";
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => {
  if (m.text().includes(secret)) errors.push("credential in console");
});
const $ = (s) => page.locator(s),
  btn = (name) => page.getByRole("button", { name, exact: true }),
  click = (name) => btn(name).click(),
  field = (name) =>
    ["接口与模型", "允许范围"].includes(name)
      ? page.getByRole("combobox", { name, exact: true })
      : page.getByLabel(name, { exact: true }),
  key = (k) => page.keyboard.press(k);
const shot = async (name) => {
  await page.mouse.move(1, 1);
  await page.waitForTimeout(200);
  await page.screenshot({ path: "docs/previews/" + name + ".png" });
};
const open = async () => {
  await key("Control+k");
  await click("自选模型与底图识别");
};
const save = async () => {
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    key("Control+s"),
  ]);
  const p = unpack(await readFile(await d.path()));
  const s = JSON.stringify(p);
  assert(
    !s.includes(secret) &&
      !s.includes("mock-model") &&
      !s.includes("service.invalid"),
  );
  return p;
};
const checkCache = async (expected) => {
  await page.waitForTimeout(700);
  const records = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const r = indexedDB.open("viaflow-01");
        r.onsuccess = () => {
          const db = r.result;
          const read = db
            .transaction("projects")
            .objectStore("projects")
            .getAll();
          read.onsuccess = () => {
            resolve(read.result);
            db.close();
          };
        };
      }),
  );
  const serialized = JSON.stringify(records);
  assert(
    !serialized.includes(secret) &&
      !serialized.includes("mock-model") &&
      !serialized.includes("service.invalid") &&
      !serialized.includes("核对道路"),
  );
  assert.equal(records.find((i) => i.items).items.length, expected);
};
let answer;
const width = { op: "width", scope: "all", value: 26 };
const items = [
  {
    kind: "road",
    points: [
      [0.1, 0.22],
      [0.5, 0.5],
      [0.87, 0.18],
    ],
    confidence: 0.93,
  },
  { kind: "junction", points: [[0.5, 0.5]], confidence: 0.58 },
  {
    kind: "road",
    points: [
      [0.5, 0.5],
      [0.45, 0.8],
    ],
  },
];
let release;
await page.route(/^https?:\/\//, async (route) => {
  const r = route.request();
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
  if (r.method() === "OPTIONS") return route.fulfill({ headers, status: 204 });
  requests.push({
    url: r.url(),
    body: r.postDataJSON(),
    auth: r.headers().authorization,
  });
  if (answer === "hold") await new Promise((resolve) => (release = resolve));
  const message = { role: "assistant", content: JSON.stringify(answer) };
  await route
    .fulfill({
      headers,
      json:
        r.url() === origin
          ? { choices: [{ message }] }
          : { message, done: true },
    })
    .catch(() => {});
});
try {
  await page.goto(pathToFileURL("ViaFlow.html").href);
  await $(".card").first().click();
  const original = await save();
  await key("Control+k");
  await field("智能编辑").fill("显示 V/C");
  await key("Enter");
  await click("取消");
  assert.equal((await save()).label, original.label);
  await open();
  await page.locator(".model-dialog fieldset:enabled").waitFor();
  assert.equal(await field("接口与模型").inputValue(), "free");
  await shot("model-default");
  await field("接口与模型").selectOption("custom");
  await field("完整接口地址").fill(origin);
  await field("模型名称").fill("mock-model");
  await field("API Key").fill(secret);
  await field("编辑指令").fill("线宽设为 26 像素");
  await click("核对发送内容");
  await page.getByText("请先选择要编辑的道路").waitFor();
  await field("允许范围").selectOption("all");
  await click("核对发送内容");
  await click("拒绝发送");
  assert.equal(requests.length, 0);
  await click("核对发送内容");
  answer = { ...width, scope: "view" };
  await click("确认发送");
  await page.getByText("操作超出允许范围").waitFor();
  assert.equal(requests[0].url, origin);
  assert(requests[0].auth === "Bearer " + secret);
  const raw = JSON.stringify(requests[0].body);
  for (const data of [
    secret,
    original.items[0].id,
    original.name,
    "data:image",
  ])
    assert(!raw.includes(data));
  answer = width;
  await click("核对发送内容");
  await click("确认发送");
  await btn("应用修改").waitFor();
  await shot("model-tools");
  await click("取消");
  assert.deepEqual((await save()).items, original.items);
  await open();
  assert.equal(await field("API Key").inputValue(), "");
  await field("允许范围").selectOption("all");
  await field("编辑指令").fill("线宽设为 26 像素");
  await click("核对发送内容");
  await click("确认发送");
  await click("应用修改");
  assert((await save()).items.every((i) => i.width === 26));
  await key("Control+z");
  assert.deepEqual((await save()).items, original.items);
  await open();
  await field("API Key").fill(secret);
  await field("接口与模型").selectOption("ollama");
  assert.equal(await field("API Key").inputValue(), "");
  await field("模型名称").fill("mock-vision");
  await click("底图识别");
  assert(await btn("核对发送内容").isDisabled());
  await field("该模型支持图片输入").check();
  const map = $(".vision-map");
  const box = await map.boundingBox();
  const x = box.x + box.width * 0.18,
    y = box.y + box.height * 0.25;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.82, box.y + box.height * 0.75, {
    steps: 5,
  });
  await page.mouse.up();
  const rect = await map
    .locator("rect")
    .evaluate((el) =>
      ["x", "y", "width", "height"].map((k) => Number(el.getAttribute(k))),
    );
  assert(rect[0] > 0 && rect[1] > 0 && rect[2] < original.w);
  await click("核对发送内容");
  assert(await btn("确认发送").isDisabled());
  await shot("model-permission");
  const png = await $("img[alt=实际发送的底图范围]").getAttribute("src");
  assert.equal(
    Buffer.from(png.split(",")[1], "base64").readUInt32BE(16),
    rect[2],
  );
  await field("允许发送此范围的底图").check();
  answer = { items };
  await click("确认发送");
  await btn("预览添加 3 项").waitFor();
  const last = requests.at(-1);
  assert.equal(last.url, "http://127.0.0.1:11434/api/chat");
  assert(!last.auth);
  assert.equal(last.body.messages[1].images[0], png.split(",")[1]);
  assert(!JSON.stringify(last.body).includes(original.items[0].id));
  assert(await btn("预览添加 3 项").isDisabled());
  await click("对比原图");
  assert(await page.getByAltText("识别前原图").isVisible());
  assert.equal(await map.count(), 0);
  await click("返回识别结果");
  assert(await map.isVisible());
  await shot("vision-review");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await shot("vision-compact");
  assert(
    await $(".model-dialog").evaluate((el) => el.scrollWidth <= el.clientWidth),
  );
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.emulateMedia({ colorScheme: "light" });
  const node = map.locator('[data-index="0"][data-node="0"]');
  const handle = await node.boundingBox();
  const initialX = await field("x1").inputValue();
  await page.mouse.move(
    handle.x + handle.width / 2,
    handle.y + handle.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(handle.x + 30, handle.y + 30, { steps: 4 });
  await page.mouse.up();
  assert.notEqual(await field("x1").inputValue(), initialX);
  await field("草稿名称").fill("核对道路");
  await checkCache(7);
  await page.getByRole("button", { name: /识别路口/ }).click();
  assert.equal(Number(await field("x1").inputValue()), rect[0] + rect[2] * 0.5);
  await field("x1").fill("580");
  await click("确认此项");
  assert(await btn("预览添加 3 项").isDisabled());
  await click("移除");
  await click("预览添加 2 项");
  await click("返回修改");
  await click("预览添加 2 项");
  await click("应用修改");
  const next = await save();
  assert.equal(next.items.length, 9);
  assert.equal(next.items[7].name, "核对道路");
  assert.equal(next.items[8].points[0].x, 580);
  assert.equal(next.items[8].recognition.reviewed, true);
  assert.equal(next.items[7].volume, null);
  assert.equal(next.items[7].lanes, null);
  await key("Control+z");
  assert.deepEqual((await save()).items, original.items);
  await open();
  await field("接口与模型").selectOption("custom");
  await field("允许范围").selectOption("all");
  await field("编辑指令").fill("线宽设为 26 像素");
  for (const leave of ["取消请求", "关闭模型助手"]) {
    release = null;
    answer = "hold";
    await click("核对发送内容");
    await click("确认发送");
    for (let i = 0; i < 40 && !release; i++) await page.waitForTimeout(50);
    assert(release);
    await click(leave);
    answer = width;
    release();
    await page.waitForTimeout(150);
    assert.equal(await btn("应用修改").count(), 0);
  }
  assert.deepEqual((await save()).items, original.items);
  // A drop while a request is in flight replaces the editor. The old response must be ignored.
  await open();
  await field("允许范围").selectOption("all");
  await field("编辑指令").fill("线宽设为 26 像素");
  release = null;
  answer = "hold";
  await click("核对发送内容");
  await click("确认发送");
  for (let i = 0; i < 40 && !release; i++) await page.waitForTimeout(50);
  assert(release);
  await page.evaluate(() => {
    const transfer = new DataTransfer();
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"/>';
    transfer.items.add(new File([svg], "other.svg", { type: "image/svg+xml" }));
    document.querySelector(".app").dispatchEvent(
      new DragEvent("drop", {
        dataTransfer: transfer,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await page.getByText("other", { exact: true }).waitFor();
  answer = width;
  release();
  await page.waitForTimeout(160);
  assert.equal(await $(".model-dialog").count(), 0);
  assert.equal((await save()).items.length, 0);
  assert.deepEqual(errors, []);
  console.log(
    browser.version(),
    "OK: local cancel, permissions, payloads, scope, switching, cache, crop, review, ZIP, undo, late replies",
  );
} catch (e) {
  await page.screenshot({ path: "dist/phase5-failed.png" });
  console.log((await $("body").innerText()).slice(-480));
  throw e;
} finally {
  release?.();
  await browser.close();
}
