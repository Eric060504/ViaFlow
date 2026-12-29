import { chromium } from "playwright";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { readFile } from "node:fs/promises";
import { unpack } from "../packages/project/files.ts";

const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
page.setDefaultTimeout(5000);
const errors = [];
page.on("pageerror", (e) => {
  errors.push(e);
  console.error(e);
});
const btn = (name) => page.getByRole("button", { name, exact: true }),
  click = (name) => btn(name).click(),
  label = (name) => page.getByLabel(name, { exact: true }),
  key = (k) => page.keyboard.press(k);
async function shot(name) {
  await page.mouse.move(1, 1);
  await page.waitForTimeout(200);
  await page.screenshot({
    path: "docs/previews/" + name + ".png",
    fullPage: true,
  });
}
async function save() {
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    key("Control+s"),
  ]);
  return readFile(await d.path());
}
try {
  await page.goto(pathToFileURL("ViaFlow.html").href);
  await page.locator(".card").last().click();
  await page.locator("rect[data-id]").click();
  await click("路口渠化");
  await shot("channel");
  await click("增加车道");
  assert(await btn("应用方案").isDisabled());
  await click("北进口 3 车道右转");
  await click("北进口 2 车道右转");
  await page
    .getByRole("combobox", { name: "关联道路" })
    .selectOption({ index: 4 });
  await click("信号配时");
  await shot("timing");
  await click("东直行");
  await page
    .getByText(/路径交叉/)
    .first()
    .waitFor();
  assert(await btn("应用方案").isDisabled());
  await shot("conflicts");
  await click("撤销方案修改");
  await click("新增相位");
  await click("删除相位");
  await click("定位相位 2");
  await click("上移相位");
  await click("下移相位");
  await click("定位相位 1");
  await label("相位名称").fill("南北主相位");
  await label("绿灯 (s)").fill("0");
  assert(await btn("应用方案").isDisabled());
  await key("Enter");
  assert.equal(await label("绿灯 (s)").inputValue(), "28");
  await label("绿灯 (s)").fill("32");
  await label("周期时间轴").fill("32");
  await page.getByText("黄灯 ·", { exact: false }).waitFor();
  await label("周期时间轴").fill("35");
  await page.getByText("全红 ·", { exact: false }).waitFor();
  await click("播放");
  await page.waitForFunction(
    () => document.querySelector(".clock input").value === "37",
  );
  await click("暂停");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await shot("timing-compact");
  assert(
    await page.evaluate(
      () => document.querySelector(".junction").scrollWidth <= innerWidth,
    ),
  );
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.emulateMedia({ colorScheme: "light" });
  await click("应用方案");
  const data = await save(),
    p = unpack(data);
  assert.equal(p.plans[0].phases[0].green, 32);
  assert.equal(p.plans[0].arms[0].lanes.length, 3);
  assert.equal(p.plans[0].arms[0].roadId, p.items[3].id);
  await key("Control+z");
  assert.equal(unpack(await save()).plans.length, 0);
  await key("Control+y");
  assert.deepEqual(unpack(await save()).plans, p.plans);
  await click("返回首页");
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    click("打开项目"),
  ]);
  await chooser.setFiles({
    name: "signal.viaflow",
    buffer: data,
    mimeType: "application/octet-stream",
  });
  await page.locator("rect[data-id]").click();
  await click("信号配时");
  assert.equal(await label("相位名称").inputValue(), "南北主相位");
  await click("路口渠化");
  await click("南进口");
  await label("启用南进口").uncheck();
  assert(await btn("北进口").isVisible());
  page.once("dialog", (d) => d.accept());
  await click("返回画布");
  assert.deepEqual(unpack(await save()).plans, p.plans);
  await key("Control+d");
  assert.equal(unpack(await save()).plans.length, 2);
  await key("Delete");
  await click("应用修改");
  assert.deepEqual(unpack(await save()).plans, p.plans);
  await click("返回首页");
  await click("新建项目");
  await key("j");
  await page.mouse.click(650, 380);
  await click("信号配时");
  assert.equal(unpack(await save()).plans.length, 1);
  assert.deepEqual(errors, []);
  console.log("Phase 3 passed · Edge", browser.version());
} finally {
  await browser.close();
}
