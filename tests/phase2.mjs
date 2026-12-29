import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { blank, item } from "../packages/core/model.ts";
import { pack, unpack } from "../packages/project/files.ts";
import { cpus } from "node:os";

const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
page.setDefaultTimeout(5000);
const errors = [];
page.on("pageerror", (e) => errors.push(e));
const $ = (s) => page.locator(s),
  button = (name) => page.getByRole("button", { name, exact: true }),
  click = (name) => button(name).click(),
  label = (name) => page.getByLabel(name, { exact: true }),
  key = (k) => page.keyboard.press(k);
const shot = async (name) => {
  await page.waitForTimeout(220);
  await page.screenshot({ path: "docs/previews/" + name + ".png" });
};
const frame = () =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => resolve(performance.now())),
        ),
      ),
  );
async function save(name = "保存工程 .viaflow") {
  await click("导出");
  const [d] = await Promise.all([page.waitForEvent("download"), click(name)]);
  const data = await readFile(await d.path());
  return name.includes("viaflow") ? unpack(data) : data.toString();
}
try {
  const file = pathToFileURL("ViaFlow.html").href;
  await page.goto(file);
  await button("新建项目").waitFor();
  const cold = await frame();
  for (const entry of ["index.html", "dist/index.html"]) {
    await page.goto(pathToFileURL(entry).href, { waitUntil: "commit" });
    await button("新建项目").waitFor();
    assert.equal(page.url(), file);
  }
  await $(".card").first().click();
  await click("图层");
  await click("新建图层");
  await label("当前图层名称").fill("主干路");
  await key("Enter");
  await click("下移图层");
  await click("上移图层");
  await click("切换到 默认图层");
  await label("搜索当前图层").fill("江");
  await shot("layers");
  await click("选中可编辑项 (2)");
  await page
    .getByRole("combobox", { name: "移至图层" })
    .selectOption({ label: "主干路" });
  await label("交通量 (veh/h)").fill("0");
  await label("车道数").fill("2");
  await label("线宽 (px)").fill("22");
  await shot("batch");
  await click("预览修改 (2)");
  await shot("preview");
  assert(
    await page.evaluate(
      () =>
        document.querySelector(".paper").getBoundingClientRect().bottom <=
        document.querySelector("dialog").getBoundingClientRect().top,
    ),
  );

  await key("Escape");
  assert((await save()).items.every((i) => i.volume !== 0));
  await click("预览修改 (2)");
  await click("应用修改");
  const q = await save(),
    group = q.layers.at(-1);
  assert.equal(group.name, "主干路");
  assert.equal(
    q.items.filter(
      (i) =>
        i.layerId === group.id &&
        i.volume === 0 &&
        i.width === 22 &&
        i.lanes === 2,
    ).length,
    2,
  );
  await key("Control+z");
  assert(
    (await save()).items.every(
      (i) => i.volume !== 0 && i.layerId === "default",
    ),
  );
  await key("Control+y");
  await click("图层");
  await button("锁定图层").first().click();
  assert.equal(await $(".object path").count(), 5);
  await button("隐藏图层").first().click();
  const svg = await save("矢量 SVG");
  assert(!svg.includes("滨江路") && !svg.includes("江南大道"));
  await key("Control+a");
  await page.getByText("已选择 5 个对象").waitFor();
  await key("Delete");
  await click("取消");
  assert.equal((await save()).items.length, 7);
  await key("Control+d");
  await click("应用修改");
  assert.equal((await save()).items.length, 12);
  await key("Control+z");
  assert.equal((await save()).items.length, 7);
  await click("返回首页");
  await click("新建项目");
  await key("l");
  const m = page.mouse;
  await m.click(403, 280);
  await m.dblclick(803, 280);
  await m.move(602, 285);
  await page.getByText("中点", { exact: true }).waitFor();
  await shot("snap");
  await m.click(602, 285);
  await m.dblclick(603, 500);
  await click("退出");
  const drawn = await save();
  assert.equal(
    drawn.items[1].points[0].x,
    (drawn.items[0].points[0].x + drawn.items[0].points[1].x) / 2,
  );
  assert.equal(drawn.items[1].points[0].y, drawn.items[0].points[0].y);
  await key("l");
  await page.keyboard.down("Alt");
  await m.move(444, 285);
  assert.equal(await page.getByText("线段", { exact: true }).count(), 0);
  await page.keyboard.up("Alt");
  await m.move(445, 285);
  await page.getByText("线段", { exact: true }).waitFor();
  await key("Escape");
  await click("吸附设置 · M 开关 · Alt 暂停");
  await label("网格交点").check();
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("snap-settings");
  await click("图层");
  assert(
    await $(".tree").evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  await page.setViewportSize({ width: 1366, height: 768 });
  await click("返回首页");

  const large = blank("千路段基准");
  large.items = Array.from({ length: 1000 }, (_, j) => {
    const x = 10 + 30 * (j % 40),
      y = 10 + 30 * Math.floor(j / 40);
    return {
      ...item("road", "R" + j, [
        { x, y },
        { x: x + 20, y: y + 5 },
      ]),
      width: 4,
      volume: 100 + j,
    };
  });
  const bytes = Buffer.from(pack(large));
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    click("打开项目"),
  ]);
  const start = await page.evaluate(() => performance.now());
  await chooser.setFiles({
    name: "large.viaflow",
    mimeType: "application/octet-stream",
    buffer: bytes,
  });
  await $(".object path").last().waitFor();
  const opened = (await frame()) - start;
  assert.equal(await $(".object path").count(), 1000);
  await page.waitForTimeout(900);
  await m.click(499, 378);
  await $(".ratio").waitFor();
  const node = $(".object circle[data-index]").first();
  const r = await node.boundingBox();
  await m.move(r.x + r.width / 2, r.y + r.height / 2);
  await m.down();
  await m.move(510, 386);
  // Dispatch one drag sample per animation frame, after real pointer capture.
  const stats = await page.evaluate(async () => {
    const surface = document.querySelector(".paper"),
      times = [];
    for (let n = 0; n < 131; n++) {
      const t = await new Promise((resolve) => requestAnimationFrame(resolve));
      if (n >= 10) times.push(t);
      surface.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          pointerId: 1,
          buttons: 1,
          clientX: 505 + (n % 100),
          clientY: 395 + 20 * Math.sin(n / 10),
        }),
      );
    }
    const intervals = times
      .slice(1)
      .map((v, j) => v - times[j])
      .sort((a, b) => a - b);
    return {
      fps: 120000 / (times.at(-1) - times[0]),
      median: intervals[60],
      p95: intervals[113],
      max: intervals[119],
    };
  });
  await m.up();
  const dragged = await save();
  assert.equal(
    dragged.items.filter(
      (i, j) =>
        JSON.stringify(i.points) !== JSON.stringify(large.items[j].points),
    ).length,
    1,
  );
  await key("Control+z");
  await key("Control+a");
  await page.getByText("已选择 1000 个对象").waitFor();
  await label("车道数").fill("3");
  await label("交通量 (veh/h)").fill("0");
  await click("预览修改 (1000)");
  await button("应用修改").waitFor();
  await frame();
  const applied = await page.evaluate(async () => {
    const t = performance.now();
    document.querySelector("dialog .primary").click();
    await new Promise((r) =>
      requestAnimationFrame(() => requestAnimationFrame(r)),
    );
    return performance.now() - t;
  });
  assert((await save()).items.every((i) => i.lanes === 3 && i.volume === 0));
  await key("Control+z");
  assert.deepEqual((await save()).items, large.items);
  await key("Control+Shift+z");
  assert((await save()).items.every((i) => i.lanes === 3 && i.volume === 0));
  assert.deepEqual(errors, []);
  console.log(
    "PASS: entries, layers, selection, preview, cancel, hidden SVG, snap, 1000-road drag, apply, undo and redo",
  );
  console.log({
    cpu: cpus()[0].model.trim(),
    edge: browser.version(),
    cold,
    opened,
    applied,
    ...stats,
  });
} catch (e) {
  await page.screenshot({ path: "dist/phase2-failure.png" });
  console.log((await $("body").innerText()).slice(-400));
  throw e;
} finally {
  await browser.close();
}
