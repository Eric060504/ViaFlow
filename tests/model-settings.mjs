// Browser restart and credential isolation. No real keys or external requests.
import { chromium } from "playwright";
import { mkdtemp } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { defaults } from "../packages/project/assistant.ts";

const dir = await mkdtemp("dist/model-settings-");
const secret = crypto.randomUUID();
const custom = "https://custom.invalid/chat/completions";
const calls = [];
let context, page;
const field = (name) => page.getByLabel(name, { exact: true });
const button = (name) => page.getByRole("button", { name, exact: true });
const click = (name) => button(name).click();
const selector = () => page.getByRole("combobox", { name: "接口与模型" });
const pick = (slot) => selector().selectOption(slot);
async function launch(expected) {
  await context?.close();
  context = await chromium.launchPersistentContext(dir, { channel: "msedge" });
  page = context.pages()[0];
  page.setDefaultTimeout(5500);
  await page.route(/^https?:/, (route) => {
    const req = route.request();
    const headers = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "authorization,content-type",
    };
    if (req.method() === "OPTIONS")
      return route.fulfill({ status: 204, headers });
    calls.push({
      url: req.url(),
      key: req.headers().authorization,
      body: req.postDataJSON(),
    });
    const message = {
      content: JSON.stringify({ scope: "all", op: "width", value: 17 }),
    };
    return route.fulfill({
      headers,
      json:
        req.url() === defaults.ollama.endpoint
          ? { message, done: true }
          : { choices: [{ message }] },
    });
  });
  await page.goto(pathToFileURL("ViaFlow.html").href);
  await page.locator(".card").first().click();
  await page.keyboard.press("Control+k");
  await click("自选模型与底图识别");
  await page.locator(".model-dialog fieldset:enabled").waitFor();
  assert.equal(await selector().inputValue(), expected);
}
async function save() {
  await click("保存并设为默认");
  await page.getByText("已设为默认，下次打开即可使用").waitFor();
}
async function send(url, model, auth) {
  const before = calls.length;
  await page.getByRole("combobox", { name: "允许范围" }).selectOption("all");
  await field("编辑指令").fill("道路粗细设为 17 像素");
  await click("核对发送内容");
  assert.equal(calls.length, before);
  await click("确认发送");
  await button("应用修改").waitFor();
  assert.equal(calls.length, before + 1);
  const call = calls.at(-1);
  assert.equal(call.url, url);
  assert.equal(call.body.model, model);
  assert.equal(call.key, auth && "Bearer " + auth);
  assert(!JSON.stringify(call.body).includes(secret));
  await click("返回修改");
}
try {
  await launch("free");
  await pick("custom");
  await field("完整接口地址").fill(custom);
  await field("模型名称").fill("my-model");
  await field("API Key").fill(secret);
  await save();
  assert.equal(calls.length, 0);
  await launch("custom");
  await send(custom, "my-model", secret);
  await click("管理配置");
  assert.equal(await field("API Key").inputValue(), "");
  await field("完整接口地址").fill("https://other.invalid/chat");
  await send("https://other.invalid/chat", "my-model");
  await pick("deepseek");
  await field("API Key").fill(secret + "-flash");
  await save();
  await launch("deepseek");
  await page.screenshot({ path: "docs/previews/model-saved.png" });
  await send(
    defaults.deepseek.endpoint,
    defaults.deepseek.model,
    secret + "-flash",
  );
  await pick("free");
  await send(defaults.free.endpoint, defaults.free.model);
  await pick("ollama");
  await field("模型名称").fill("my-local");
  await click("底图识别");
  await field("该模型支持图片输入").check();
  await save();
  await launch("ollama");
  await click("底图识别");
  assert(await field("该模型支持图片输入").isChecked());
  await click("文字指令");
  await send(defaults.ollama.endpoint, "my-local");
  await pick("custom");
  await send(custom, "my-model", secret);
  await pick("deepseek");
  await click("设为默认模型");
  await page.getByText("已设为默认，下次打开即可使用").waitFor();
  await click("管理配置");
  await click("清除配置");
  await page.getByText("已清除此模型的配置和密钥").waitFor();
  await launch("free");
  await pick("deepseek");
  assert.equal(await button("管理配置").count(), 0);
  await click("核对发送内容");
  await page.getByText("请填写 DeepSeek API Key").waitFor();
  assert.equal(calls.length, 6);
  console.log(
    "OK: restart, per-model credentials, endpoint change, free, Ollama, vision, clear",
  );
} finally {
  await context?.close();
}
