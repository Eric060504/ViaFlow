import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
import { mkdir, readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { unpack } from "../packages/project/files.ts";
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({
  viewport: { width: 1366, height: 768 },
  acceptDownloads: true,
});
const errors = [];
page.on("pageerror", (e) => {
  errors.push(e);
  console.error(e);
});
page.on("console", (e) => {
  if (e.type() === "error") console.error(e.text().slice(0, 200));
});
const $ = (s) => page.locator(s),
  btn = (s) => page.getByRole("button", { name: s, exact: true }),
  click = (s) => btn(s).click();
page.setDefaultTimeout(4000);
const dir = "docs/previews/";
await mkdir(dir, { recursive: true });
const shot = async (name) => {
  await page.waitForTimeout(250);
  await page.screenshot({ path: dir + name + ".png" });
};
const key = (k) => page.keyboard.press(k);
const download = async (name) => {
  await click("导出");
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    click(name),
  ]);
  return readFile(await file.path());
};
const open = async (name, buffer, mimeType) => {
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    click("打开项目"),
  ]);
  await chooser.setFiles({ name, buffer, mimeType });
};
try {
  await page.goto(pathToFileURL("ViaFlow.html").href);
  await btn("新建项目").waitFor();
  await shot("home");
  await $(".card").first().click();
  await shot("map");
  await key("Control+k");
  await click("检查路网");
  await page.getByText(/可编辑路网 · 7 条道路/).waitFor();
  await page.mouse.move(1, 1);
  await shot("network-review");
  await click("收起助手");
  await page.mouse.wheel(0, -160);
  await click("适应画幅");
  await click("图层");
  await $(".object-list .layerrow button").first().click();
  await shot("editor");
  const png = await download("高清 PNG");
  assert.equal(png.readUInt32BE(16), 3200);
  const colors = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = "data:image/png;base64," + b64;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = 1200;
    c.height = 760;
    const ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0, 1200, 760);
    const pixels = ctx.getImageData(0, 0, 1200, 760).data;
    let river = 0,
      red = 0;
    for (let j = 0; j < pixels.length; j += 4) {
      if (pixels[j] === 197 && pixels[j + 1] === 227 && pixels[j + 2] === 250)
        river++;
      if (pixels[j] === 220 && pixels[j + 1] === 38 && pixels[j + 2] === 38)
        red++;
    }
    return { river, red };
  }, png.toString("base64"));
  assert(colors.river > 10000 && colors.red > 5000, JSON.stringify(colors));
  const vector = await download("矢量 SVG");
  assert(!vector.toString().includes("data-index"));
  const zip = await download("保存工程 .viaflow");
  assert.equal(unpack(zip).items.length, 7);
  await click("返回首页");
  await open("case.viaflow", zip, "application/octet-stream");
  await $(".paper").waitFor();
  assert.equal(await $(".object path").count(), 7);
  await click("返回首页");
  await click("新建项目");
  await click("直接画路");
  const mouse = page.mouse;
  await mouse.click(350, 285);
  await mouse.click(565, 345);
  await mouse.dblclick(765, 245);
  await $(".ratio").waitFor();
  assert.match(await $(".ratio").innerText(), /无数据/);
  const vol = page.getByLabel("交通量 (veh/h)");
  await vol.fill("1500");
  await vol.press("Enter");
  assert.match(await $(".ratio").innerText(), /0.83/);
  await page.getByText("外观与容量", { exact: true }).click();
  await page.getByLabel("单车道容量").fill("1200");
  await key("Enter");
  assert.match(await $(".ratio").innerText(), /1.25/);
  await click("退出");
  await mouse.click(565, 345);
  const node = $(".object circle[data-index]").first();
  const prev = await node.getAttribute("cy");
  await mouse.move(350, 285);
  await mouse.down();
  await mouse.move(370, 302, { steps: 6 });
  await mouse.up();
  assert.notEqual(await node.getAttribute("cy"), prev);
  await $(".object circle[data-mid]").first().click();
  assert.equal(await $(".object circle[data-index]").count(), 4);
  await key("Control+z");
  await key("s");
  await mouse.click(320, 460);
  await mouse.click(520, 510);
  await mouse.dblclick(718, 440);
  await click("退出");
  await mouse.move(245, 170);
  await mouse.down();
  await mouse.move(875, 539, { steps: 8 });
  await mouse.up();
  await page.getByText("已选择 2 个对象").waitFor();
  const ask = async (text) => {
    await page.getByLabel("智能编辑").fill(text);
    await key("Enter");
  };
  await ask("识别我画好的路网有哪些问题");
  await page.getByText(/优先复核 · 1 条 V\/C ≥ 1/).waitFor();
  await page.getByText(/待补数据 · 1 条/).waitFor();
  await ask("哪条路的饱和度最高？");
  await page.getByText(/V\/C最高.*道路 1.*1.25/s).waitFor();
  assert.equal(await btn("授权本次任务").count(), 0);
  assert.equal(await btn("应用修改").count(), 0);
  await page
    .locator(".agent-reply")
    .filter({ hasText: "V/C最高" })
    .getByRole("button")
    .click();
  await ask("这条路有几条车道？");
  await page.getByText(/指定范围 · 1 条道路/).waitFor();
  await page
    .getByText(/1 车道 × 1200/)
    .last()
    .waitFor();
  await click("收起助手");
  await page.getByLabel("智能编辑").fill("所有道路线宽改成 18 像素");
  await key("Enter");
  await click("应用修改");
  const newFile = await download("保存工程 .viaflow");
  const data = unpack(newFile);
  assert.equal(data.items.length, 2);
  assert(data.items[1].smooth);
  assert.equal(data.items[0].width, 18);
  await page.waitForTimeout(850);
  await page.reload();
  await $("article .card").first().click();
  await $(".object path").first().waitFor();
  assert.equal(await $(".object path").count(), 2);
  await key("t");
  await page.mouse.click(600, 400);
  const txt = page.getByLabel("对象名称");
  await txt.fill("北向入口");
  await txt.press("Backspace");
  await txt.press("Enter");
  await page.getByText("北向入", { exact: true }).waitFor();
  await key("Tab");
  assert.equal(await $(".float.tools").count(), 0);
  await key("Tab");
  await click("返回首页");
  await open("background.png", png, "image/png");
  await $(".paper image").waitFor();
  await click("返回首页");
  const old = {
    version: "3.0",
    baseMap: {
      dataUrl: "data:image/png;base64," + png.toString("base64"),
      width: 1200,
      height: 760,
    },
    segments: [
      {
        name: "迁移道路",
        points: [
          { x: 50, y: 60 },
          { x: 760, y: 600 },
        ],
        direction: "forward",
        laneCount: 1,
        trafficVolume: null,
      },
    ],
    settings: { capacityPerLane: 1200 },
    signalIntersections: [
      { name: "迁移信号", position: { x: 310, y: 255 }, plans: [{ id: 123 }] },
    ],
  };
  await open("old.json", Buffer.from(JSON.stringify(old)), "application/json");
  await $(".object path").waitFor();
  const migrated = unpack(await download("保存工程 .viaflow"));
  assert.equal(migrated.capacity, 1200);
  assert.equal(migrated.items[0].direction, "forward");
  assert.deepEqual(migrated.legacy, old);
  await click("返回首页");
  await click("外观设置");
  await click("深色");
  await $(".card").last().click();
  await shot("dark");
  for (const [width, height] of [
    [1536, 864],
    [1920, 1080],
    [2560, 1440],
    [3840, 2160],
    [1093, 614],
    [910, 512],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(80);
    assert(
      await page.evaluate(() =>
        [...document.querySelectorAll(".float")].every((el) => {
          const r = el.getBoundingClientRect();
          return (
            r.top >= 0 &&
            r.left >= 0 &&
            r.right <= innerWidth + 1 &&
            r.bottom <= innerHeight + 1
          );
        }),
      ),
    );
    if (width === 910) await shot("compact");
  }
  for (const deviceScaleFactor of [1.25, 1.5]) {
    const scaled = await browser.newPage({
      viewport: {
        width: Math.floor(1366 / deviceScaleFactor),
        height: Math.floor(768 / deviceScaleFactor),
      },
      deviceScaleFactor,
    });
    await scaled.goto(pathToFileURL("ViaFlow.html").href);
    await scaled.locator(".card").first().click();
    await scaled.locator(".layer").click();
    await scaled.locator(".object-list .layerrow button").first().click();
    await scaled.waitForTimeout(200);
    const r = await scaled.locator(".inspector").boundingBox();
    assert(r.y + r.height <= scaled.viewportSize().height - 60);
    await scaled.screenshot({
      path: dir + "scale-" + deviceScaleFactor + ".png",
    });
    await scaled.close();
  }
  assert.deepEqual(errors, []);
  console.log(
    "OK: home, samples, export, file import, drawing, undo, box, command, recovery, image, themes, viewports",
  );
} catch (e) {
  await shot("failed");
  console.error((await page.locator("body").innerText()).slice(-550));
  throw e;
} finally {
  await browser.close();
}
