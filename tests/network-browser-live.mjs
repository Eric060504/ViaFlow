// Manual opt-in smoke test of the actual offline bundle, isolated temporary profile.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { strFromU8, unzipSync } from "fflate";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
assert.equal(process.argv[2], "--free");
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
page.setDefaultTimeout(5500);
const click = (name) => page.getByRole("button", { name, exact: true }).click();
const save = async () => {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.keyboard.press("Control+s"),
  ]);
  return strFromU8(
    unzipSync(await readFile(await download.path()))["project.json"],
  );
};
let requests = 0,
  authorized = false;
try {
  await page.route(/^https?:/, async (route) => {
    const req = route.request();
    if (
      !authorized ||
      req.url() !== "https://ai-gateway.kilo.ai/api/v1/chat/completions" ||
      req.headers().authorization
    )
      return route.abort();
    if (req.method() === "OPTIONS") return route.continue();
    if (req.method() !== "POST" || requests++) return route.abort();
    const data = req.postDataJSON();
    if (
      data.tools ||
      data.model !== "nvidia/nemotron-3.5-lightning:free" ||
      !data.messages[0].content.includes("只读") ||
      /image_url|base64|道路 2/.test(req.postData())
    )
      return route.abort();
    return route.continue();
  });
  await page.goto(pathToFileURL("ViaFlow.html").href);
  await click("新建项目");
  await click("直接画路");
  const m = page.mouse;
  await m.click(350, 285);
  await m.click(565, 345);
  await m.dblclick(765, 245);
  const vol = page.getByLabel("交通量 (veh/h)");
  await vol.fill("2160");
  await vol.press("Enter");
  await click("退出");
  await page.keyboard.press("s");
  await m.click(320, 460);
  await m.click(520, 510);
  await m.dblclick(718, 440);
  await click("退出");
  const original = await save();
  assert.equal(JSON.parse(original).items.length, 2);
  await page.keyboard.press("Control+k");
  await click("检查路网");
  await page.getByTitle("定位道路 1", { exact: true }).click();
  const field = page.getByLabel("智能编辑");
  await field.fill(
    "这条路的饱和度为什么高？只用已知数据说明，指出需要核对什么。",
  );
  await field.press("Enter");
  await page.getByText("允许模型只读解读路网？").waitFor();
  await page.getByText("核对工程摘要与上下文").click();
  const preview = await page.locator(".task-box pre").innerText();
  assert.match(preview, /道路 1/);
  assert.doesNotMatch(preview, /道路 2/);
  assert.equal(requests, 0);
  await page.getByText("核对工程摘要与上下文").click();
  authorized = true;
  await click("授权本次任务");
  await page
    .getByRole("button", { name: "停止任务" })
    .waitFor({ state: "hidden", timeout: 55000 });
  const answer = await page.locator(".agent-reply").last().innerText();
  console.log(answer);
  assert.equal(requests, 1);
  assert.equal(await save(), original);
  assert.equal(await page.getByRole("button", { name: "应用修改" }).count(), 0);
  assert.match(answer, /模型解读/);
  assert.match(answer, /1\.2|120%/);
  await m.move(1, 1);
  await page.waitForTimeout(250);
  await page.screenshot({ path: "docs/previews/network-online.png" });
  console.log(
    "PASS: two manually drawn roads, one disclosed road, one request, identical project.json",
  );
} finally {
  await browser.close();
}
