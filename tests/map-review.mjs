import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(5000);
  const requests = [],
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/^https?:/, async (r) => {
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "*",
    };
    if (r.request().method() === "OPTIONS")
      return r.fulfill({ status: 204, headers });
    requests.push(r.request().postDataJSON());
    return r.fulfill({
      headers,
      json: {
        choices: [
          {
            message: {
              content: requests.length === 1 ? "经东门可达，交通量884" : "2",
            },
          },
        ],
      },
    });
  });
  await page.goto(pathToFileURL("ViaFlow.html").href);
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles("examples/campus.viaflow");
  await page.locator("path[data-id]").first().waitFor({ state: "attached" });
  await page.keyboard.press("Control+k");
  await page.getByLabel("执行方式").selectOption("只读问答");
  const box = page.getByLabel("智能编辑", { exact: true });
  for (let i = 0; i < 2; i++) {
    await box.fill("从西门到北门吗");
    await box.press("Enter");
    await page.getByText("允许模型选择一条核对建议？").waitFor();
    assert.equal(requests.length, i);
    await page.getByRole("button", { name: "授权本次任务" }).click();
    await page.getByText(i ? /模型选出的核对建议/ : /已拦截回复/).waitFor();
    assert.equal(requests.length, i + 1);
    assert(!requests[i].tools);
    assert.match(
      requests[i].messages[1].content,
      /"origin":"西门","destination":"北门","status":"已知不可达"/,
    );
    assert.doesNotMatch(
      await page.locator(".agent-panel").innerText(),
      /东门|884/,
    );
  }
  await page.waitForTimeout(300);
  await page
    .locator(".agent-panel")
    .screenshot({ path: "dist/map-review.png" });
  await page.getByRole("button", { name: /定位 3 项/ }).last().click();
  await page.getByLabel("执行方式").selectOption("仅本机");
  await box.fill("选中的分向车道");
  await box.press("Enter");
  const rows = page.locator(".network-results").last();
  await rows.getByText(/北门支路/).first().waitFor();
  assert.match(await rows.innerText(), /校园大道/);
  assert.equal(requests.length, 2);
  assert.deepEqual(errors, []);
  console.log("Edge offline map review OK");
} finally {
  await browser.close();
}
