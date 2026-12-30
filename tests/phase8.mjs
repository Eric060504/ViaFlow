import { chromium } from "playwright";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { readFileSync, existsSync } from "node:fs";
import { unpack } from "../packages/project/files.ts";
const prefix = "dist/benchmark/";
if (!existsSync(prefix + "coordinated-result.zip"))
  await import("./benchmark.mjs");
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
page.setDefaultTimeout(7000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const $ = (s) => page.locator(s),
  btn = (name) => page.getByRole("button", { name, exact: true }),
  click = (name) => btn(name).click(),
  key = (s) => page.keyboard.press(s),
  label = (name) => page.getByLabel(name, { exact: true });
async function download(action) {
  const [file] = await Promise.all([page.waitForEvent("download"), action()]);
  return readFileSync(await file.path());
}
const save = async () => unpack(await download(() => key("Control+s")));
async function open(buffer) {
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    click("打开项目"),
  ]);
  await chooser.setFiles({
    name: "test.viaflow",
    buffer,
    mimeType: "application/octet-stream",
  });
  await $("rect[data-id]").first().waitFor();
}
async function shot(name) {
  await page.mouse.move(0, 0);
  await page.waitForTimeout(170);
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.screenshot({
    path: "docs/previews/coordination-" + name + ".png",
  });
}
try {
  await page.goto(pathToFileURL("ViaFlow.html").href);
  await $(".card").last().click();
  await $("rect[data-id]").click();
  await click("干线协调");
  assert.match(await $(".co-metrics").innerText(), /11.727/);
  assert.equal(await btn("应用相位差").count(), 0);
  await $(".co-side select").selectOption("1");
  await shot("paper");
  const report = JSON.parse(await download(() => click("导出复评")));
  assert.equal(report.result.critical, 7);
  assert(Math.abs(report.result.targets.back - 65 / 3) < 1e-6);
  await $(".co-side select").selectOption("2");
  assert.match(await $(".co-metrics").innerText(), /33.999/);
  const example = await download(() => click("下载四路口示例"));
  const initial = unpack(example);
  await key("Escape");
  assert.equal((await save()).plans.length, 0);
  await click("返回首页");
  await open(example);
  const marker = $("rect[data-id]").first();
  await marker.click();
  const rect = await marker.boundingBox();
  await click("干线协调");
  assert(await btn("应用相位差").isDisabled());
  await label("米每像素").fill("2");
  await click("填入");
  assert.match(await $(".co-metrics").innerText(), /17 s/);
  await click("当前");
  assert.equal(await $(".co-chart polygon").count(), 0);
  await click("优化后");
  assert((await $(".co-chart polygon").count()) > 0);
  await shot("street");
  await label("第1段正向 km/h").fill("0");
  assert(await btn("应用相位差").isDisabled());
  await label("第1段正向 km/h").fill("35");
  assert(await btn("应用相位差").isEnabled());
  await click("上移 S2");
  assert(await btn("应用相位差").isDisabled());
  await click("上移 S2");
  await click("移除 S4");
  assert.equal(await $(".co-stop").count(), 3);
  await label("添加路口").selectOption({ index: 1 });
  await label("第1段正向 km/h").fill("36");
  await page.getByText("按车队长度分配带宽", { exact: true }).click();
  await label("启用需求分配").check();
  await label("正向 veh/h").fill("700");
  assert.match(await $(".co-title").innerText(), /车队/);
  await key("Escape");
  assert.deepEqual((await save()).plans, initial.plans);
  await click("干线协调");
  await label("米每像素").fill("2");
  await click("填入");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await $(".co-main").evaluate((el) => el.scrollIntoView());
  await shot("compact");
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.emulateMedia({ colorScheme: "light" });
  await click("应用相位差");
  assert.deepEqual(await marker.boundingBox(), rect);
  const output = await download(() => key("Control+s"));
  const applied = unpack(output);
  assert.deepEqual(
    applied.plans.map((v) => v.offset ?? 0),
    [0, 51, 2, 50],
  );
  assert.deepEqual(applied.items, initial.items);
  await key("Control+z");
  assert.deepEqual((await save()).plans, initial.plans);
  await key("Control+y");
  assert.deepEqual((await save()).plans, applied.plans);
  await click("返回首页");
  await open(output);
  await $("rect[data-id]").nth(1).click();
  await click("信号配时");
  await page.getByText(/首相位起点 51/).waitFor();
  await label("绿灯 (s)").fill("30");
  await key("Enter");
  await click("应用方案");
  assert.equal(
    (await save()).plans.find(
      (v) => v.junctionId === applied.plans[1].junctionId,
    ).offset,
    0,
  );
  await click("导出");
  await click("SUMO 双向工程");
  await label("回放结果").setInputFiles(prefix + "arterial-result.zip");
  await $(".rp-A").waitFor();
  await label("对照结果").setInputFiles(prefix + "coordinated-result.zip");
  await page
    .getByText(/3 处相位差变化/)
    .first()
    .waitFor();
  await $(".rp-B").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "0.8 offline coordination, paper cases, history and SUMO A/B passed",
    browser.version(),
  );
} finally {
  await browser.close();
}
