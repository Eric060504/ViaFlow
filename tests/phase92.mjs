import { chromium } from "playwright";
import { blank, item } from "../packages/core/model.ts";
import { template } from "../packages/core/signals.ts";
import { unpack } from "../packages/project/files.ts";
import { strToU8, zipSync } from "fflate";
import { pathToFileURL } from "node:url";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(5000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const load = async (buffer, name = "校园.viaflow") =>
  page
    .locator("input[type=file]")
    .first()
    .setInputFiles({
      buffer: Buffer.from(buffer),
      name,
      mimeType: "application/octet-stream",
    });
const save = async () => {
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.keyboard.press("Control+s"),
  ]);
  return readFile(await d.path());
};
const p = blank("校园"),
  a = item("road", "主路", [
    { x: 120, y: 360 },
    { x: 1020, y: 360 },
  ]),
  b = item("road", "北门支路", [
    { x: 540, y: 80 },
    { x: 540, y: 360 },
  ]),
  j = item("junction", "南门", [{ x: 1020, y: 360 }]);
a.volume = 0;
p.items = [a, b, j];
p.plans = [template(j.id)];
p.plans[0].arms[3].roadId = a.id;
p.legacy = { raw: "保留" };
delete p.topology;
const old = zipSync({
  "project.json": strToU8(JSON.stringify(p)),
  "manifest.json": strToU8(JSON.stringify({ format: "viaflow", version: 3 })),
});
const target = page.locator('[data-id="' + a.id + '"]').first();
try {
  await page.goto(pathToFileURL("ViaFlow.html").href);
  await load(old);
  await target.waitFor({ state: "attached" });
  const file = await save(),
    q = unpack(file);
  assert.deepEqual(
    { ...q, id: p.id, topology: undefined },
    { ...p, topology: undefined },
  );
  await page.reload();
  await load(file);
  await target.waitFor({ state: "attached" });
  assert.deepEqual({ ...unpack(await save()), id: q.id }, q);
  await load(strToU8("{"));
  await page
    .getByText(/无法打开工程/)
    .first()
    .waitFor();
  assert.deepEqual({ ...unpack(await save()), id: q.id }, q);
  await page.screenshot({ path: "dist/migration.png" });
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const choose = async () => {
    const pt = await target.evaluate((el) => {
      const pos = new DOMPoint(260, 360).matrixTransform(el.getScreenCTM());
      return [pos.x, pos.y];
    });
    await page.mouse.click(...pt);
  };
  await page
    .getByText(/无法打开工程/)
    .first()
    .waitFor({ state: "hidden", timeout: 7000 });
  await choose();
  await page.getByText(/连接与通行 ·/).click();
  await page.waitForTimeout(250);
  await page.screenshot({ path: "docs/previews/links92.png" });
  await click("确认连接");
  await click("取消");
  assert.deepEqual({ ...unpack(await save()), id: q.id }, q);
  await click("确认连接");
  await click("应用修改");
  const joined = unpack(await save());
  assert.equal(joined.topology.roads.length, 2);
  await page.keyboard.press("Control+z");
  assert.deepEqual({ ...unpack(await save()), id: q.id }, q);
  await page.keyboard.press("Control+Shift+z");
  assert.deepEqual({ ...unpack(await save()), id: joined.id }, joined);
  await choose();
  await page.getByText(/连接与通行 ·/).click();
  await page.locator('[name="direction"]').selectOption("bidirectional");
  await page.locator('[name="forward"]').fill("2");
  await page.locator('[name="reverse"]').fill("1");
  await page.locator('[name="all"]').check();
  await page.getByPlaceholder("命名出入口或节点").first().fill("西门");
  await click("预览通行设置");
  await click("应用修改");
  const changed = unpack(await save());
  assert.equal(changed.topology.labels[0].name, "西门");
  assert.equal(
    changed.topology.roads.find((r) => r.roadId === a.id).segments[1].reverse,
    1,
  );
  await page.keyboard.press("Control+k");
  const ask = async (text) => {
    const f = page.getByLabel("智能编辑", { exact: true });
    await f.fill(text);
    await f.press("Enter");
  };
  await ask("将主路和北门支路改为跨越");
  await page.getByText("对比原图").waitFor();
  await click("应用修改");
  assert.equal(unpack(await save()).topology.crossings[0].kind, "over");
  await ask("路网诊断");
  await page.locator(".network-results").first().waitFor();
  await page.waitForTimeout(350);
  await page.screenshot({ path: "docs/previews/diagnose92.png" });
  await page.reload();
  await load(await readFile("examples/campus.viaflow"));
  await page.locator("path[data-id]").first().waitFor({ state: "attached" });
  await page.keyboard.press("Control+k");
  await ask("从北门能开车到南门吗");
  await page
    .getByText(/可达 · .*490.0 米/)
    .first()
    .waitFor();
  await ask("从西门到北门吗");
  await page
    .getByText(/已知不可达 · .*禁转/)
    .first()
    .waitFor();
  await page.waitForTimeout(300);
  await page.screenshot({ path: "docs/previews/campus92.png" });
  assert.deepEqual(errors, []);
  console.log("v3 → v4 → reopen + failed import OK");
} finally {
  await browser.close();
}
