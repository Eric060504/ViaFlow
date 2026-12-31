import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
import { readFile } from "node:fs/promises";
import { unpack } from "../packages/project/files.ts";
import { unzipSync, strFromU8 } from "fflate";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1440, height: 860 } });
page.setDefaultTimeout(5200);
const errors = [],
  requests = [];
const btn = (name) => page.getByRole("button", { name, exact: true });
const click = (name) => btn(name).click();
const field = page.getByLabel("智能编辑", { exact: true });
const say = async (s) => {
  await field.fill(s);
  await field.press("Enter");
};
const screenshot = async (n) => {
  await page.mouse.move(1, 1);
  await page.waitForTimeout(170);
  await page.screenshot({ path: "docs/previews/agent-" + n + ".png" });
};
const save = async (original = false) => {
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.keyboard.press("Control+s"),
  ]);
  const bytes = await readFile(await d.path());
  // Reopening normally generates a new project ID. Compare the actual saved payload.
  return original
    ? JSON.parse(strFromU8(unzipSync(bytes)["project.json"]))
    : unpack(bytes);
};
page.on("pageerror", (e) => errors.push(e.message));
let held,
  hold = false;
try {
  await page.route(/^https?:/, async (r) => {
    if (r.request().method() === "OPTIONS")
      return r.fulfill({
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Headers": "*",
        },
      });
    const data = r.request().postDataJSON();
    requests.push(data);
    if (hold) await new Promise((res) => (held = res));
    const message = !data.tools
      ? { content: "从录入数据看，横路1的饱和度为 0.17。" }
      : data.messages.at(-1).role === "tool"
        ? { content: "已核对工具结果。" }
        : {
            tool_calls: [
              {
                id: "tools1",
                function: {
                  name: "viaflow",
                  arguments: JSON.stringify({
                    steps: [
                      { op: "width", target: "name:横路1", value: 15 },
                      { op: "display", value: "V/C" },
                    ],
                  }),
                },
              },
            ],
          };
    await r
      .fulfill({
        headers: { "Access-Control-Allow-Origin": "*" },
        json: { choices: [{ message }] },
      })
      .catch(() => {});
  });
  await page.goto(pathToFileURL("ViaFlow.html").href);
  await page
    .getByLabel("描述绘图需求")
    .fill("画一个三横四纵的路网，再应用论文风格");
  await click("开始绘图");
  await btn("应用修改").waitFor();
  assert.equal((await save()).items.length, 0);
  await screenshot("preview");
  await click("对比原图");
  await click("回到预览");
  await click("应用修改");
  const orig = await save();
  assert.equal(orig.items.length, 19);
  assert.equal(orig.palette, "论文");
  await say("把横路1交通量设为600，再把它的车道数改为2");
  await click("应用修改");
  await say("把它的交通量提高10%，其他路不要动");
  const q = await save();
  assert.equal(q.items[0].volume, 660);
  assert.equal(q.items[0].lanes, 2);
  assert.deepEqual(q.items.slice(1), orig.items.slice(1));
  await say("再提高 10%");
  assert.equal((await save()).items[0].volume, 726);
  await screenshot("thread");
  await click("撤销");
  assert.equal((await save()).items[0].volume, 660);
  await click("撤销");
  assert.equal((await save()).items[0].volume, 600);
  assert.equal(requests.length, 0);
  await say("你能帮我让横路1更醒目吗？");
  await btn("授权本次任务").waitFor();
  assert.equal(requests.length, 0);
  await click("授权本次任务");
  await btn("应用修改").waitFor();
  assert.equal(requests.length, 2);
  assert.equal(requests[1].messages.at(-1).role, "tool");
  assert(!JSON.stringify(requests).includes(q.items[0].id));
  await click("应用修改");
  assert.equal((await save()).items[0].width, 15);
  await page.keyboard.press("Control+z");
  assert.equal((await save()).items[0].width, 9);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await screenshot("mobile");
  assert(
    await page
      .locator(".agent-panel")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  );
  await page.setViewportSize({ width: 1440, height: 860 });
  const beforeQuestion = await save(true);
  await say("横路1的饱和度为什么是这个值？");
  await page.getByText("允许模型只读解读路网？").waitFor();
  assert.equal(requests.length, 2);
  await click("授权本次任务");
  await page.getByText(/模型解读 · 供核对/).waitFor();
  assert.equal(requests.length, 3);
  assert(!requests[2].tools);
  assert(!JSON.stringify(requests[2]).includes("更醒目"));
  assert(JSON.stringify(requests[2]).includes("路口1-1"));
  assert.deepEqual(await save(true), beforeQuestion);
  await page.getByLabel("执行方式").selectOption("只读问答");
  await say("把横路1交通量改成999");
  await page.getByText("允许模型只读解读路网？").waitFor();
  await click("返回修改");
  await field.fill("");
  await page.getByLabel("执行方式").selectOption("自动");
  assert.deepEqual(await save(true), beforeQuestion);
  hold = true;
  await say("请再试着润色一下");
  await click("授权本次任务");
  await click("暂停后续步骤");
  await click("继续执行");
  await click("停止任务");
  held?.();
  await page.waitForTimeout(300);
  assert.equal(await btn("应用修改").count(), 0);
  await say("请帮我优化这张图");
  await click("授权本次任务");
  await btn("停止任务").waitFor();
  await page.keyboard.press("Control+z");
  await page.getByText(/工程已变化，旧任务已停止/).waitFor();
  held?.();
  await page.waitForTimeout(180);
  assert.equal(await btn("应用修改").count(), 0);
  assert.equal((await save()).items[0].volume, null);
  await page.getByTitle("模型设置").click();
  await page
    .getByRole("combobox", { name: "接口与模型" })
    .selectOption("deepseek");
  await page.getByText("测试连接与能力").click();
  await btn("测试并保存").waitFor();
  await click("返回画布");
  await click("收起助手");
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press("Control+k");
    await page.locator(".agent-panel").waitFor();
    assert(
      await field.evaluate((e) => document.activeElement === e),
      "Ctrl+K must focus input when panel opens",
    );
    await page.keyboard.press("Escape");
    await page.locator(".agent-closed").waitFor();
  }
  assert.equal(errors.length, 0, errors.join());
  console.log(
    "PASS Agent: home task, draft isolation, 19 objects, reference +10%, approval, native tools, undo, stop, mobile",
  );
} catch (e) {
  console.log((await page.locator("body").innerText()).slice(-800), errors);
  throw e;
} finally {
  await browser.close();
}
