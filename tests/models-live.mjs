// Opt-in only. Uses the built page, real providers and synthetic instructions.
import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
import { readFile } from "node:fs/promises";
import { unpack } from "../packages/project/files.ts";
import { defaults } from "../packages/project/assistant.ts";

const slot = process.argv[2];
const paid = slot === "deepseek";
if (!paid && slot !== "free") throw Error("选择 free 或 deepseek");
const token = paid ? process.env.DEEPSEEK_API_KEY?.trim() : "";
delete process.env.DEEPSEEK_API_KEY;
if (paid && !token) throw Error("需要 DEEPSEEK_API_KEY");
const endpoint = paid
  ? "https://api.deepseek.com/chat/completions"
  : "https://ai-gateway.kilo.ai/api/v1/chat/completions";
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage();
page.setDefaultTimeout(6000);
const button = (name) => page.getByRole("button", { name, exact: true });
const field = (name) =>
  ["接口与模型", "允许范围"].includes(name)
    ? page.getByRole("combobox", { name, exact: true })
    : page.getByLabel(name, { exact: true });
const click = (name) => button(name).click();
let stage = "打开示例",
  count = 0,
  status,
  model,
  leaked = false;
const check = (value) => {
  if (!value) throw Error(stage);
};
page.on("console", (msg) => {
  if (token && msg.text().includes(token)) leaked = true;
});
page.on("response", (r) => {
  if (r.url() === endpoint && r.request().method() === "POST")
    status = r.status();
});
page.on("request", (r) => {
  if (r.method() !== "POST") return;
  count++;
  const key = r.headers().authorization;
  if (
    r.url() !== endpoint ||
    (paid ? key !== "Bearer " + token : !!key) ||
    (token && r.postData()?.includes(token))
  )
    leaked = true;
});
async function open() {
  await page.locator(".card").first().click();
  await page.keyboard.press("Control+k");
  await click("自选模型与底图识别");
  await page.locator(".model-dialog fieldset:enabled").waitFor();
}
async function roads() {
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.keyboard.press("Control+s"),
  ]);
  const project = unpack(await readFile(await d.path()));
  check(!token || !JSON.stringify(project).includes(token));
  return project.items.filter((i) => i.kind === "road");
}
try {
  await page.goto(pathToFileURL("ViaFlow.html").href);
  await open();
  check((await field("接口与模型").inputValue()) === "free");
  if (paid) {
    stage = "保存 Flash 配置并刷新";
    await field("接口与模型").selectOption("deepseek");
    await field("API Key").fill(token);
    await click("保存并设为默认");
    await button("管理配置").waitFor();
    await page.reload();
    await open();
    await button("管理配置").waitFor();
    check((await field("接口与模型").inputValue()) === slot);
  }
  stage = "确认目的地";
  await field("允许范围").selectOption("all");
  await field("编辑指令").fill("把所有道路的笔画粗细统一设成 17 像素");
  await click("核对发送内容");
  await page.getByText(endpoint, { exact: true }).waitFor();
  check(
    count === 0 &&
      (await page.getByText(defaults[slot].model, { exact: false }).count()) >
        0,
  );
  stage = "等待真实模型返回";
  const response = page.waitForResponse(
    (r) => r.url() === endpoint && r.request().method() === "POST",
    { timeout: 32000 },
  );
  await click("确认发送");
  const result = await response;
  check(result.ok());
  model = (await result.json()).model;
  stage = "校验返回模型与预览";
  check(
    paid
      ? /^deepseek-(v4(\.1)?-)?flash(-\d+)?$/i.test(model)
      : model === defaults.free.model,
  );
  await button("应用修改").waitFor();
  check((await page.locator(".target-list > div").count()) === 7);
  stage = "应用、导出与撤销";
  await click("应用修改");
  const edited = await roads();
  check(edited.length === 7 && edited.every((i) => i.width === 17));
  await page.keyboard.press("Control+z");
  check((await roads()).some((i) => i.width !== 17));
  check(count === 1 && !leaked);
  if (paid) {
    stage = "清除测试配置";
    await page.keyboard.press("Control+k");
    await click("自选模型与底图识别");
    await click("管理配置");
    await click("清除配置");
    await page.getByText("已清除此模型的配置和密钥").waitFor();
  }
  console.log("PASS", model, status, "7 roads, 17 px, ZIP, undo, POSTs", count);
} catch (e) {
  if (!paid) console.error(e.message.slice(0, 300));
  // Avoid exposing Playwright call arguments, provider output or credentials.
  console.error(
    "FAIL",
    slot,
    stage,
    status,
    "POSTs",
    count,
    "credential check failed",
    leaked,
  );
  process.exitCode = 1;
} finally {
  await browser.close();
}
