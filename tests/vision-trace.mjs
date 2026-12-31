// Four real map crops, no network. Verify the application output after a file round trip.
import { chromium } from "playwright";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { unpack } from "../packages/project/files.ts";
import { score } from "./agent-map-score.mjs";
import { hashes, instruction } from "./agent-images.mjs";
import { createHash } from "node:crypto";
const browser = await chromium.launch({ channel: "msedge" });
mkdirSync("trace.local", { recursive: true });
try {
  for (const [name, hash] of Object.entries(hashes)) {
    const file = "docs/live91/" + name + ".png";
    assert.equal(
      createHash("sha256")
        .update(readFileSync(file))
        .digest("hex")
        .toUpperCase(),
      hash,
    );
    const page = await browser.newPage({
      viewport: { width: 1450, height: 922 },
    });
    page.setDefaultTimeout(6000);
    const btn = (name) => page.getByRole("button", { name, exact: true });
    const click = (name) => btn(name).click();
    const save = async () => {
      const [d] = await Promise.all([
        page.waitForEvent("download"),
        page.keyboard.press("Control+s"),
      ]);
      return unpack(readFileSync(await d.path()));
    };
    let calls = 0;
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route(/^https?:/, (route) => {
      const r = route.request(),
        headers = {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Headers": "*",
        };
      if (r.method() === "OPTIONS")
        return route.fulfill({ status: 204, headers });
      calls++;
      assert.equal(r.url(), "https://oai.aihorde.net/v1/chat/completions");
      assert.equal(r.headers().authorization, undefined);
      assert.equal(r.postDataJSON().model, "Qwen/Qwen4-35B-A3B");
      assert.equal(r.postDataJSON().max_tokens, 1400);
      return route.fulfill({
        headers,
        json: {
          model: "Qwen/Qwen4-35B-A3B",
          choices: [
            {
              finish_reason: "stop",
              message: {
                content: JSON.stringify({
                  items: [
                    {
                      kind: "road",
                      points: [
                        [0.1, 0.2],
                        [0.9, 0.2],
                      ],
                      confidence: 0.9,
                    },
                    {
                      kind: "junction",
                      points: [[0.4, 0.2]],
                      confidence: 0.92,
                    },
                  ],
                }),
              },
            },
          ],
        },
      });
    });
    await page.goto(pathToFileURL("ViaFlow.html").href);
    await page.getByLabel("描述绘图需求").fill(instruction);
    await page.locator(".launch-agent input[type=file]").setInputFiles(file);
    await click("开始绘图");
    const list = page.locator(".model-items button");
    if (name === "slc") {
      await page.getByLabel("免费视觉模型").selectOption("qwen");
      await click("核对发送内容");
      assert.equal(calls, 0);
      assert(await btn("确认发送").isDisabled());
      await page.getByLabel("允许发送此范围的底图").check();
      await click("确认发送");
      await btn("预览添加 2 项").waitFor();
      assert(await btn("预览添加 2 项").isDisabled());
      assert(
        (await page.locator(".model-items").textContent()).includes("92%"),
      );
      await page.getByLabel("草稿名称").fill("保留我的修改");
      await click("按配色重描道路");
      await btn("放弃描线，恢复原草稿").waitFor();
      assert.equal(await list.count(), 5);
      assert(await btn("预览添加 5 项").isDisabled());
      assert.equal(await list.filter({ hasText: "识别路口" }).count(), 1);
      await click("放弃描线，恢复原草稿");
      assert.equal(
        await page.getByLabel("草稿名称").inputValue(),
        "保留我的修改",
      );
      await list.nth(1).click();
      await click("确认此项");
      assert(await btn("预览添加 2 项").isEnabled());
      await click("放弃草稿");
      assert.equal(calls, 1);
    }
    await click("按配色描线");
    await list.first().waitFor();
    const count = await list.count(),
      preview = btn("预览添加 " + count + " 项");
    assert(await preview.isDisabled());
    await click("对比原图");
    await click("返回识别结果");
    if (name === "shanghai" || name === "paris") {
      await page.mouse.move(1, 1);
      await page.screenshot({ path: "trace.local/" + name + ".png" });
      await page.setViewportSize({ width: 390, height: 844 });
      assert(
        await page
          .locator(".model-dialog")
          .evaluate(
            (e) =>
              e.scrollWidth <= e.clientWidth + 1 &&
              e.scrollHeight <= e.clientHeight + 1,
          ),
      );
      await page.screenshot({ path: "trace.local/" + name + "-mobile.png" });
      await page.setViewportSize({ width: 1450, height: 922 });
    }
    for (let k = 0; k < count; k++) await click("确认此项");
    await preview.click();
    await click("应用修改");
    const p = await save();
    assert.equal(p.items.length, count);
    assert(
      p.items.every(
        (d) =>
          d.kind === "road" &&
          d.lanes === null &&
          d.volume === null &&
          d.recognition.confidence === null &&
          d.recognition.reviewed,
      ),
    );
    const drafts = p.items.map(({ kind, points }) => ({
      kind,
      points,
      confidence: null,
      reviewed: false,
    }));
    const s = score(name, drafts);
    console.log(name, s.predicted, s.precision.percent, s.recall.percent);
    assert(s.precision.percent >= 75 && s.recall.percent >= 90);
    writeFileSync(
      "trace.local/" + name + ".json",
      JSON.stringify({ name, drafts }),
    );
    await page.keyboard.press("Control+z");
    assert.equal((await save()).items.length, 0);
    assert.equal(calls, name === "slc" ? 1 : 0);
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
