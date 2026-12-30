import { chromium } from "playwright";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { mkdir, readFile } from "node:fs/promises";
import { pack, unpack } from "../packages/project/files.ts";
import { papers } from "../packages/core/sheet.ts";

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
  key = (k) => page.keyboard.press(k),
  field = (name) =>
    ["纸张", "图纸字体", "出图内容"].includes(name)
      ? page.getByRole("combobox", { name, exact: true })
      : page.getByLabel(name, { exact: true }),
  sheet = field("图纸预览");
async function shot(name) {
  await page.mouse.move(1, 1);
  await page.waitForTimeout(180);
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
async function pdf(name, w, h) {
  await page.evaluate(() => document.fonts.ready);
  const data = await page.pdf({
    path: "dist/check/" + name + ".pdf",
    preferCSSPageSize: true,
  });
  const raw = data.toString("latin1");
  const boxes = Array.from(
    raw.matchAll(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/g),
  );
  assert.equal(boxes.length, 1, name + " 单页");
  const dims = boxes[0].slice(1).map((n) => (Number(n) * 25.4) / 72);
  assert(
    Math.abs(dims[0] - w) < 0.5 && Math.abs(dims[1] - h) < 0.5,
    name + " " + dims,
  );
  assert(
    raw.includes("/ToUnicode") && raw.includes("/FontFile"),
    name + " 字体",
  );
  console.log(name, dims.map((n) => n.toFixed(2)).join(" × ") + " mm");
}
try {
  await mkdir("dist/check", { recursive: true });
  await page.goto(pathToFileURL("ViaFlow.html").href);
  await page.locator(".card").first().click();
  await page.mouse.move(620, 360);
  await page.mouse.wheel(0, -150);
  await click("图层");
  await page.locator(".object-list .layerrow button").first().click();
  const before = unpack(await save());
  const view = () =>
    page
      .locator("[data-id]")
      .first()
      .evaluate((e) => {
        const { a, d, e: x, f: y } = e.getScreenCTM();
        return [a, d, x, y];
      });
  const original = await view();
  await click("导出");
  await click("图纸排版与 PDF");
  await sheet.waitFor();
  assert.equal(await sheet.locator("image").count(), 1);
  await sheet.getByText("图　例", { exact: true }).waitFor();
  await field("数据来源").fill("ViaFlow 示例数据");
  await field("说明").fill(
    "① 图中道路按单方向饱和度分级，标注为道路名称。\n② 交通量以每小时车辆数计，未填报的路段使用灰色。\n③ 本图为制图示例，未进行地理配准。",
  );
  await field("北向顺时针").fill("324");
  await field("设计范围").fill("滨江片区");
  await page.locator(".sheet-options").evaluate((el) => (el.scrollTop = 0));
  await shot("sheet");
  await page.evaluate(() => {
    window.print = () => (window.printCalls = (window.printCalls ?? 0) + 1);
  });
  await click("打印 / PDF");
  assert.equal(await page.evaluate(() => window.printCalls), 1);
  await pdf("map", 420, 297);
  await field("图框").uncheck();
  assert.equal(await sheet.getByText("项目名称").count(), 0);
  await field("图框").check();
  await field("比例").fill("1:2000");
  await field("日期").fill("2026年12月");
  await field("指北针").uncheck();
  assert.equal(await sheet.getByText("N", { exact: true }).count(), 0);
  await field("底图").uncheck();
  await field("V/C 图例").uncheck();
  assert.equal(await sheet.locator("image").count(), 0);
  assert.equal(await sheet.getByText("图　例", { exact: true }).count(), 0);
  await field("图名").fill("滨江路网流量调查");
  await field("图纸字体").selectOption("宋体");
  await field("页边距").fill("16");
  await field("标题字号").fill("24");
  await field("图号").fill("JT-02");
  await page.getByTitle("放大预览").click();
  await key("Delete");
  for (const [paper, [a, b]] of Object.entries(papers)) {
    await field("纸张").selectOption(paper);
    for (const direction of ["横向", "纵向"]) {
      await click(direction);
      const landscape = direction === "横向";
      await pdf(
        paper + (landscape ? "-landscape" : "-portrait"),
        landscape ? b : a,
        landscape ? a : b,
      );
    }
  }
  await field("纸张").selectOption("A3");
  await click("保存版式");
  assert(await btn("保存版式").isDisabled());
  const data = await save(),
    stored = unpack(data);
  assert.deepEqual(stored.items, before.items);
  assert.equal(stored.sheet.title, "滨江路网流量调查");
  assert.equal(stored.sheet.margin, 16);
  assert.equal(stored.sheet.scale, "1:2000");
  assert.equal(stored.sheet.angle, 324);
  assert.equal(stored.sheet.source, "ViaFlow 示例数据");
  await key("Escape");
  assert.deepEqual(await view(), original);
  assert(await page.locator(".inspector .name").isVisible());
  await key("Control+z");
  assert.equal(unpack(await save()).sheet, undefined);
  await key("Control+y");
  assert.deepEqual(unpack(await save()).sheet, stored.sheet);
  await click("返回首页");
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    click("打开项目"),
  ]);
  await chooser.setFiles({
    name: "sheet.viaflow",
    buffer: data,
    mimeType: "application/octet-stream",
  });
  await btn("导出").waitFor();
  await key("Control+p");
  assert.equal(await field("图号").inputValue(), "JT-02");
  await field("图号").fill("discard");
  page.once("dialog", (d) => d.accept());
  await click("返回画布");
  assert.deepEqual(unpack(await save()).sheet, stored.sheet);
  await click("返回首页");
  await page.locator(".card").last().click();
  await page.locator("rect[data-id]").click();
  await click("信号配时");
  await field("绿灯 (s)").fill("32");
  await click("应用方案");
  await page.locator(".toast button").click();
  await key("Control+p");
  await field("出图内容").selectOption({ index: 1 });
  await sheet.getByText(/周期 104 s/).waitFor();
  await shot("sheet-junction");
  await pdf("junction", 420, 297);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await click("纵向");
  await shot("sheet-compact");
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await pdf("junction-portrait", 297, 420);
  const dense = unpack(await save());
  const plan = dense.plans[0];
  plan.phases = Array.from({ length: 16 }, (_, i) => ({
    ...plan.phases[i % 4],
    id: "phase-" + i,
  }));
  await page.setViewportSize({ width: 1366, height: 768 });
  await key("Escape");
  await click("返回首页");
  const [open] = await Promise.all([
    page.waitForEvent("filechooser"),
    click("打开项目"),
  ]);
  await open.setFiles({
    name: "dense.viaflow",
    buffer: Buffer.from(pack(dense)),
    mimeType: "application/octet-stream",
  });
  await btn("导出").waitFor();
  await key("Control+p");
  await field("出图内容").selectOption({ index: 1 });
  await field("页边距").fill("30");
  await field("标题字号").fill("36");
  await field("纸张").selectOption("A4");
  await field("图名").fill("交叉口渠化与信号配时方案图".repeat(3));
  await sheet.getByText(/周期 416 s/).waitFor();
  await pdf("dense-portrait", 210, 297);
  await click("横向");
  await pdf("dense", 297, 210);
  await key("Control+s");
  await key("Escape");
  await click("返回首页");
  const raster = unpack(data);
  raster.image = await page.evaluate(() => {
    const c = document.createElement("canvas");
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#cdddee";
    ctx.fillRect(0, 0, 300, 150);
    return c.toDataURL();
  });
  raster.sheet.background = true;
  raster.sheet.landscape = true;
  raster.sheet.font = "黑体";
  const [upload] = await Promise.all([
    page.waitForEvent("filechooser"),
    click("打开项目"),
  ]);
  await upload.setFiles({
    name: "raster.viaflow",
    buffer: Buffer.from(pack(raster)),
    mimeType: "application/octet-stream",
  });
  await btn("导出").waitFor();
  await key("Control+p");
  await sheet.locator("image").waitFor();
  await pdf("raster", 420, 297);
  assert.deepEqual(errors, []);
  console.log("Phase 4 passed · Edge", browser.version());
} finally {
  await browser.close();
}
