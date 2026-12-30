// Runs on the built HTML in a clean profile. Public synthetic examples only.
import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
import { readFile } from "node:fs/promises";
import { unpack } from "../packages/project/files.ts";
import assert from "node:assert/strict";
if (process.argv[2] !== "free") throw Error("仅接受显式 free");
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 860 },
  });
  page.setDefaultTimeout(5000);
  const target = "https://ai-gateway.kilo.ai/api/v1/chat/completions",
    models = [];
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.route(/^https?:/, async (route) => {
    const r = route.request();
    if (
      r.url() !== target ||
      r.method() !== "POST" ||
      models.length >= 3 ||
      r.headers().authorization
    )
      return route.abort();
    const { model } = r.postDataJSON();
    if (!model.endsWith(":free")) return route.abort();
    models.push(model);
    await route.continue();
  });
  await page.goto(pathToFileURL("ViaFlow.html").href);
  await click("新建项目");
  await page.keyboard.press("Control+k");
  await page.getByLabel("执行方式").selectOption("模型");
  const box = page.getByLabel("智能编辑", { exact: true });
  await box.fill(
    "请用 viaflow 工具在空白图上做两横三纵的路网，并设置论文风格。",
  );
  await box.press("Enter");
  await page.getByLabel("调用上限").selectOption("经济");
  assert.equal(models.length, 0);
  await click("授权本次任务");
  await page
    .getByRole("button", { name: "应用修改", exact: true })
    .waitFor({ timeout: 95000 });
  await click("应用修改");
  const [zip] = await Promise.all([
    page.waitForEvent("download"),
    page.keyboard.press("Control+s"),
  ]);
  const p = unpack(await readFile(await zip.path()));
  console.log("HTML ZIP", models, p.items.length, p.palette);
  assert.equal(p.items.filter((i) => i.kind === "road").length, 5);
  assert.equal(p.items.filter((i) => i.kind === "junction").length, 6);
  assert.equal(p.palette, "论文");
  await page.goto(pathToFileURL("ViaFlow.html").href + "?vision");
  const source = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 320;
    c.height = 200;
    const d = c.getContext("2d");
    d.fillStyle = "#ededed";
    d.fillRect(0, 0, 320, 200);
    d.fillStyle = "#536376";
    d.fillRect(0, 93, 320, 14);
    d.fillRect(153, 0, 14, 200);
    return c.toDataURL().split(",")[1];
  });
  await page
    .locator(".launch-agent input[type=file]")
    .setInputFiles({
      name: "synthetic.png",
      mimeType: "image/png",
      buffer: Buffer.from(source, "base64"),
    });
  await click("开始绘图");
  await click("核对发送内容");
  const previous = models.length;
  await page.getByLabel("允许发送此范围的底图").check();
  await click("确认发送");
  await page
    .getByRole("button", { name: /预览添加/ })
    .waitFor({ timeout: 45000 });
  assert.equal(models.length, previous + 1);
  console.log(
    "Vision UI",
    models.at(-1),
    await page.getByRole("button", { name: /预览添加/ }).innerText(),
  );
  await page.screenshot({ path: "docs/previews/agent-vision.png" });
} finally {
  await browser.close();
}
