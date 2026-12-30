import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { strFromU8, unzipSync } from "fflate";
import { unpack } from "../packages/project/files.ts";
import { original, zipText } from "../packages/project/sumo.ts";
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(6000);
const $ = (s) => page.locator(s),
  btn = (name) => page.getByRole("button", { name, exact: true }),
  click = (name) => btn(name).click(),
  key = (k) => page.keyboard.press(k);
const open = async () => {
  await click("导出");
  await click("SUMO 双向工程");
};
const download = async (action) => {
  const [file] = await Promise.all([page.waitForEvent("download"), action()]);
  return readFile(await file.path());
};
const project = async () => unpack(await download(() => key("Control+s")));
const shot = async (name) => {
  await page.mouse.move(0, 0);
  await page.waitForTimeout(160);
  await page.screenshot({ path: "docs/previews/sumo-" + name + ".png" });
};
const zip = () => $('.sumo input[accept=".zip"]');
const agree = () => $('.sumo input[type="checkbox"]').check();
const upload = async (buffer) =>
  zip().setInputFiles({
    name: "case.zip",
    mimeType: "application/zip",
    buffer: Buffer.from(buffer),
  });
let server;
try {
  await page.goto(pathToFileURL("ViaFlow.html").href);
  await click("新建项目");
  await open();
  assert(!(await btn("运行基准").count()));
  const script = await download(() => click("下载本机脚本"));
  assert.equal(
    script.toString().replaceAll("\r", ""),
    (await readFile("viaflow_sumo.py", "utf8")).replaceAll("\r", ""),
  );
  await upload(
    zipText({
      "example.sumocfg":
        '<configuration><input><net-file value="missing.xml"/></input></configuration>',
    }),
  );
  await page.getByText(/缺少文件 missing/).waitFor();
  await click("试用双路段示例");
  await btn("添加到画布").waitFor();
  await shot("import");
  const originalZip = await download(() => click("原件 ZIP"));
  const sourceFiles = unzipSync(originalZip);
  await upload(
    zipText({
      "bad.sumocfg":
        '<configuration><input><net-file value="../../outside.xml"/></input></configuration>',
      ...Object.fromEntries(
        Object.entries(sourceFiles).map(([k, v]) => [k, strFromU8(v)]),
      ),
    }),
  );
  await page.getByText(/引用越界/).waitFor();
  await page
    .getByRole("combobox", { name: "入口", exact: true })
    .selectOption("corridor.sumocfg");
  await btn("添加到画布").waitFor();
  await click("画布");
  assert(!(await project()).sumo);
  await open();
  await $(".sumo input[webkitdirectory]").setInputFiles("examples/sumo");
  await click("添加到画布");
  const saved = await download(() => key("Control+s"));
  const p = unpack(saved);
  assert.equal(p.items.length, 2);
  assert.equal(p.sumo.links.length, 2);
  assert.equal(
    strFromU8(unzipSync(original(p.sumo.archive))["notes.txt"]),
    await readFile("examples/sumo/notes.txt", "utf8"),
  );
  await key("Control+z");
  assert.equal((await project()).items.length, 0);
  await key("Control+Shift+z");
  assert.deepEqual((await project()).items, p.items);
  await open();
  await click("从画布生成");
  await $(".sumo textarea").fill("5 E1 E2");
  await page.getByText(/没有可用连接/).waitFor();
  await $(".sumo textarea").fill("5 E2 E1");
  await agree();
  const offline = unzipSync(await download(() => click("下载任务包")));
  assert(offline["n.nod.xml"]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await $(".sumo").evaluate((e) => (e.scrollTop = 0));
  await shot("compact");
  assert(await $(".sumo").evaluate((e) => e.scrollWidth <= e.clientWidth));
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.emulateMedia({ colorScheme: "light" });
  server = spawn("python", ["-X", "utf8", "viaflow_sumo.py", "--port", "0"], {
    windowsHide: true,
  });
  server.stderr.on("data", (d) => process.stderr.write(d));
  const url = String((await once(server.stdout, "data"))[0]).trim();
  assert.equal(
    (await fetch(url + "run/" + crypto.randomUUID(), { method: "POST" }))
      .status,
    403,
  );
  await page.goto(url);
  await $('input[type="file"]').first().setInputFiles({
    name: "copy.viaflow",
    mimeType: "application/zip",
    buffer: saved,
  });
  await open();
  await agree();
  await click("运行基准");
  await $(".sumo-record").waitFor();
  assert(
    await $(".sumo-record").evaluate(
      (e) => e.getBoundingClientRect().bottom <= innerHeight,
    ),
  );
  await shot("result");
  await click("二维回放");
  await $(".rp-A").waitFor();
  await click("播放");
  await click("工程");
  await $(".sumo-record").waitFor();
  assert(
    await $(".sumo-switch").evaluate((e) => {
      const tabs = e.getBoundingClientRect();
      return (
        document
          .elementFromPoint(tabs.x + 10, tabs.y + 15)
          .closest(".sumo-switch") !== null &&
        getComputedStyle(e.parentNode.querySelector(".sumo-actions"))
          .position !== "sticky"
      );
    }),
  );
  const bundle = await download(() => click("完整工程与记录"));
  const report = JSON.parse(strFromU8(unzipSync(bundle)["record.json"]));
  assert.equal(report.counts.arrived, 24);
  await click("从画布生成");
  await $(".sumo textarea").fill("5 E2 E1");
  await agree();
  await $(".sumo aside").evaluate((e) => (e.scrollTop = 0));
  await shot("generation");
  await click("运行基准");
  await $(".sumo-record").waitFor();
  const generated = await download(() => click("完整工程与记录"));
  const output = unzipSync(generated);
  const record = JSON.parse(strFromU8(output["record.json"]));
  assert(record.versions.netconvert && record.counts.arrived === 24);
  await click("导入工程");
  await upload(generated);
  await page.getByText("scenario.sumocfg", { exact: true }).waitFor();
  await agree();
  await click("运行基准");
  await click("取消运行");
  await page.waitForTimeout(500);
  assert(!(await $(".sumo-record").count()));
  await click("运行基准");
  await $(".sumo-record").waitFor();
  await click("运行基准");
  await click("画布");
  await page.waitForTimeout(400);
  assert.deepEqual((await project()).items, p.items);
  assert.deepEqual(errors, []);
  console.log("SUMO offline and local browser checks passed", record.counts);
} catch (e) {
  console.error(errors, await page.locator("body").innerText());
  throw e;
} finally {
  server?.kill();
  await browser.close();
}
