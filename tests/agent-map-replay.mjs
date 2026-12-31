// Offline Edge regression using recorded geometry in a stubbed vision response.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { unpack } from "../packages/project/files.ts";
import { score } from "./agent-map-score.mjs";
const data = JSON.parse(
  readFileSync("docs/live91/data.js", "utf8")
    .replace(/^const evidence = /, "")
    .replace(/;\s*$/, ""),
);
const browser = await chromium.launch({ channel: "msedge" });
try {
  for (const [model, examples] of Object.entries(data.models)) {
    for (const [name, record] of Object.entries(examples)) {
      // Errors have no geometry. The actual tracing path is tested separately.
      if (!record.items || record.trace) continue;
      const horde = model.startsWith("Qwen4 ");
      const page = await browser.newPage({
        viewport: { width: 1450, height: 922 },
      });
      page.setDefaultTimeout(5000);
      let requests = 0;
      const button = (name) => page.getByRole("button", { name, exact: true });
      const click = (name) => button(name).click();
      const save = async () => {
        const [zip] = await Promise.all([
          page.waitForEvent("download"),
          page.keyboard.press("Control+s"),
        ]);
        return unpack(readFileSync(await zip.path()));
      };
      await page.route(/^https?:/, async (route) => {
        const headers = {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Headers": "*",
        };
        if (route.request().method() === "OPTIONS")
          return route.fulfill({ status: 204, headers });
        assert.equal(
          route.request().postDataJSON().model,
          horde ? "Qwen/Qwen4-35B-A3B" : "particle-ai/particle-1:free",
        );
        requests++;
        const items = record.items.map(([kind, confidence, points]) => ({
          kind,
          confidence,
          points: points.map(([x, y]) => [x / 512, y / 512]),
        }));
        await route.fulfill({
          headers,
          json: {
            model: route.request().postDataJSON().model,
            choices: [
              {
                finish_reason: "stop",
                message: { content: JSON.stringify({ items }) },
              },
            ],
          },
        });
      });
      await page.goto(pathToFileURL("ViaFlow.html").href);
      await page.getByLabel("描述绘图需求").fill(data.instruction);
      await page
        .locator(".launch-agent input[type=file]")
        .setInputFiles("docs/live91/" + name + ".png");
      await click("开始绘图");
      if (horde) await page.getByLabel("免费视觉模型").selectOption("qwen");
      await click("核对发送内容");
      assert.equal(requests, 0);
      await page.getByLabel("允许发送此范围的底图").check();
      await click("确认发送");
      const preview = button("预览添加 " + record.items.length + " 项");
      await preview.waitFor();
      const fits = async () =>
        assert(
          await page
            .locator(".model-dialog")
            .evaluate(
              (el) =>
                el.scrollHeight <= el.clientHeight + 1 &&
                el.scrollWidth <= el.clientWidth + 1,
            ),
          "方形图不应挤出标题和操作按钮",
        );
      await fits();
      assert.equal(requests, 1);
      const review = record.s.pending > 0 || (horde && record.s.junctions > 0);
      assert.equal(await preview.isDisabled(), review);
      await click("对比原图");
      assert(await page.getByAltText("识别前原图").isVisible());
      await fits();
      await click("返回识别结果");
      assert.equal(
        await page.locator(".vision-map path[data-index]").count(),
        record.items.length,
      );
      if (name === "paris" && record.items.length > 8) {
        await page.locator(".model-items button").nth(1).click();
        assert.equal(
          await page.locator(".vision-map [data-index='0'][data-node]").count(),
          0,
        );
        assert(
          await page.locator(".vision-map [data-index='1'][data-node]").count(),
        );
        await page.setViewportSize({ width: 390, height: 844 });
        await fits();
        await page.setViewportSize({ width: 1450, height: 922 });
        await fits();
        if (model === "Particle-1")
          await page.screenshot({ path: "docs/live91/review.png" });
      }
      if (review) {
        // No automatic confirmation of questionable geometry.
        await click("放弃草稿");
        await click("返回画布");
        assert.equal((await save()).items.length, 0);
      } else {
        await preview.click();
        await click("应用修改");
        const p = await save();
        assert.equal(p.items.length, record.items.length);
        assert(p.items.every((i) => i.volume === null && i.lanes === null));
        assert.deepEqual(
          score(
            name,
            p.items.map((i) => ({
              ...i,
              confidence: i.recognition.confidence,
            })),
          ),
          record.s,
        );
        await page.keyboard.press("Control+z");
        assert.equal((await save()).items.length, 0);
      }
      console.log(
        "offline original and draft",
        model,
        name,
        record.items.length,
      );
      await page.close();
    }
  }
} finally {
  await browser.close();
}
