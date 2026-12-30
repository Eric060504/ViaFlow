import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
import { readFileSync, existsSync } from "node:fs";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import assert from "node:assert/strict";
const file = (n) => "dist/benchmark/" + n + "-result.zip";
if (!existsSync(file("variant"))) await import("./benchmark.mjs");
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
page.setDefaultTimeout(5500);
const $ = (s) => page.locator(s),
  click = (name) => page.getByRole("button", { name, exact: true }).click();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const load = async (n, group = "A") => {
  const data =
    typeof n === "string"
      ? file(n)
      : {
          name: "case.zip",
          mimeType: "application/zip",
          buffer: Buffer.from(n),
        };
  await $(
    group === "A"
      ? 'input[aria-label="回放结果"]'
      : 'input[aria-label="对照结果"]',
  ).setInputFiles(data);
};
const open = async (n) => {
  await load(n);
  await $(".rp-A").waitFor();
};
const back = async () => {
  await page.keyboard.press("Escape");
  await click("返回当前输入");
};
const seek = async (i) => $(".rp-chart input").fill(String(i));
const shot = async (n) => {
  await page.mouse.move(1, 1);
  await page.waitForTimeout(180);
  assert(
    await $(".rp-network").evaluateAll((maps) =>
      maps.every((map) => {
        const signals = Array.from(map.querySelectorAll("[data-signal]"), (e) =>
          e.getBoundingClientRect(),
        );
        return Array.from(map.querySelectorAll("[data-edge] rect")).every(
          (e) => {
            const r = e.getBoundingClientRect();
            return signals.every(
              (s) =>
                s.right < r.left ||
                s.left > r.right ||
                s.bottom < r.top ||
                s.top > r.bottom,
            );
          },
        );
      }),
    ),
    n + " 标注遮挡灯组",
  );
  await page.screenshot({
    path: "docs/previews/replay-" + n + ".png",
    fullPage: true,
  });
};
const bundle = (n) => unzipSync(readFileSync(file(n)));
const frames = (n) =>
  Array.from(
    strFromU8(bundle(n)["fcd.xml"]).matchAll(
      /<timestep time="([\d.]+)">([\s\S]*?)<\/timestep>/g,
    ),
  );
try {
  await page.goto(pathToFileURL("ViaFlow.html").href);
  await click("新建项目");
  await click("导出");
  await click("SUMO 双向工程");
  await open("signal");
  assert.equal(await $(".rp-A [data-vehicle]").count(), 2);
  assert.match(
    await $('.rp-A [data-vehicle="flow0.0"] title').textContent(),
    /595.2, 624.9/,
  );
  await load("repeat", "B");
  await $(".rp-B").waitFor();
  for (const i of [0, 15, 27, 28, 31, 50, 114, 120, 299]) {
    await seek(i);
    assert.match(await $(".rp-readout").innerText(), /差值 B − A\s+0/);
    assert.deepEqual(
      await $(".rp-A [data-edge] text").allTextContents(),
      await $(".rp-B [data-edge] text").allTextContents(),
    );
  }
  await seek(28);
  await load("variant", "B");
  await page.getByText(/28 → 38/).waitFor();
  assert.equal(await $(".rp-A [data-signal]").count(), 12);
  assert.equal(
    await $('.rp-A [data-signal="N1-0"]').getAttribute("data-state"),
    "y",
  );
  assert.equal(
    await $('.rp-B [data-signal="N1-0"]').getAttribute("data-state"),
    "G",
  );
  await seek(31);
  assert.match(await $(".rp-A .rp-states").innerText(), /rrrrrrrrrrrr/);
  await seek(35);
  await $('select[aria-label="回标指标"]').selectOption("speed");
  assert.match(await $(".rp-readout").innerText(), /变化率 \+26.87%/);
  await shot("compare");
  const source = frames("signal");
  for (const t of [5, 21, 35, 51, 101, 131]) {
    await seek(t);
    const xml = source.find(([_, time]) => +time === t)[2];
    const vehicles = Array.from(
      xml.matchAll(/<vehicle [^>]*speed="([\d.]+)" lane="([^"]+)"/g),
    );
    assert.equal(await $(".rp-A [data-vehicle]").count(), vehicles.length);
    const speeds = vehicles
      .filter((m) => m[2].startsWith("E1_"))
      .map((m) => +m[1]);
    const expected = speeds.length
      ? Number(
          ((speeds.reduce((a, b) => a + b, 0) * 3.6) / speeds.length).toFixed(
            2,
          ),
        )
      : "—";
    assert.equal(
      await $('.rp-A [data-edge="E1"] text').textContent(),
      "E1  " + expected,
    );
  }
  await seek(35);
  await $('.rp-A [data-edge="E1"]').click();
  assert.equal(await $('select[aria-label="回标路段"]').inputValue(), "E1");
  await $('button[title="聚焦所选路段"]').click();
  await $('button[title="聚焦所选路段"]').click();
  await load("import", "B");
  await page.getByText(/路网、需求/).waitFor();
  assert.equal(await $(".rp-B").count(), 1);
  await click("移除对照");
  await $('select[aria-label="回标指标"]').selectOption("halt");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await shot("compact");
  assert(await $(".replay").evaluate((e) => e.scrollWidth <= e.clientWidth));
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.emulateMedia({ colorScheme: "light" });
  await back();
  await open("short");
  await click("下一步");
  assert.match(await $(".rp-controls output").innerText(), /^0.5 s/);
  await click("上一步");
  await $('select[aria-label="播放倍速"]').selectOption("5");
  await click("播放");
  await page.waitForTimeout(400);
  await click("暂停");
  assert(+(await $(".rp-chart input").inputValue()) >= 2);
  await seek(109);
  assert.equal(await $(".rp-A [data-vehicle]").count(), 8);
  assert(await page.getByRole("button", { name: "下一步" }).isDisabled());
  await load("tail", "B");
  await $(".rp-B").waitFor();
  await click("下一步");
  await $(".rp-A .rp-end").waitFor();
  assert.equal(await $(".rp-A [data-vehicle]").count(), 0);
  assert.match(await $(".rp-B .rp-heading").innerText(), /清空/);
  await back();
  await open("warm");
  for (const [i, label] of [
    [0, "预热"],
    [50, "评价"],
    [275, "清空"],
  ]) {
    await seek(i);
    assert((await $(".rp-A .rp-heading").innerText()).includes(label));
  }
  await seek(172);
  await shot("corridor");
  await back();
  await open("teleport");
  await seek(322);
  const moved = $('.rp-A [data-vehicle="flow1.0"] title');
  assert.match(await moved.textContent(), /E4_0.*588.6,/);
  await click("下一步");
  assert.match(await moved.textContent(), /E2r_0.*615.4,/);
  await back();
  await load("plain");
  await page.getByText(/没有轨迹/).waitFor();
  assert.match(await $(".sumo-record").innerText(), /24/);
  const altered = bundle("signal");
  const report = JSON.parse(strFromU8(altered["record.json"]));
  report.settings.edges.pop();
  altered["record.json"] = strToU8(JSON.stringify(report));
  await load(zipSync(altered));
  await page.getByText(/映射缺失/).waitFor();
  altered["fcd.xml"] = strToU8("<bad/>");
  await load(zipSync(altered));
  await page.getByText(/校验失败/).waitFor();
  await click("返回当前输入");
  await click("画布");
  assert.deepEqual(errors, []);
  console.log("Edge replay and comparison passed", browser.version());
} catch (e) {
  console.error(errors, await $("body").innerText());
  throw e;
} finally {
  await browser.close();
}
