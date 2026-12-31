import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { blank, item } from "../packages/core/model.ts";
import { unpack } from "../packages/project/files.ts";
import { zipText, projectSource } from "../packages/project/sumo.ts";
import { defaultSheet } from "../packages/core/sheet.ts";
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage();
page.setDefaultTimeout(5000);
const image =
  "data:image/svg+xml;base64," +
  Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="#f2f7fa"/></svg>',
  ).toString("base64");
const points = [
  { x: 10, y: 40 },
  { x: 250, y: 100 },
  { x: 600, y: 50 },
];
async function roundTrip(buffer, name) {
  await page.goto(pathToFileURL("ViaFlow.html").href);
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles({
      name,
      buffer: Buffer.from(buffer),
      mimeType: "application/octet-stream",
    });
  await page.locator("path[data-id]").first().waitFor({ state: "attached" });
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.keyboard.press("Control+s"),
  ]);
  await page.goto("about:blank");
  return readFile(await d.path());
}
try {
  for (const version of [1, 2, 3]) {
    const json = {
      version: version + ".0",
      baseMap: { width: 640, height: 480, dataUrl: image },
      segments: [
        { points, trafficVolume: 0, laneCount: 2 },
        { points: points.slice(1), trafficVolume: "" },
      ],
      signalIntersections: [
        { position: points[0], plans: [{ raw: "原配时" }] },
      ],
    };
    let p = {
      ...blank(),
      image,
      items: [
        { ...item("road", "同名", points), smooth: true, volume: 0 },
        item("road", "同名", points.slice(1)),
      ],
    };
    if (version === 3) {
      p.sheet = defaultSheet(p);
      p = projectSource(p, {
        entry: "example.sumocfg",
        data: zipText({
          "example.sumocfg": "<configuration/>",
          "retained.txt": "保留",
        }),
        roads: [{ id: "x", name: "同名", lanes: 2, speed: 50, points }],
      });
      p.layers[1].hidden = true;
      p.layers[1].locked = true;
    }
    delete p.topology;
    if (version < 3) delete p.plans;
    if (version === 1) {
      delete p.layers;
      p.items.forEach((i) => delete i.layerId);
    }
    const src = zipText({
      "manifest.json": JSON.stringify({ version, format: "viaflow" }),
      "project.json": JSON.stringify(p),
    });
    for (const [name, buffer] of [
      ["legacy.json", Buffer.from(JSON.stringify(json))],
      ["old.viaflow", src],
    ]) {
      const copy = buffer.slice(),
        file = await roundTrip(buffer, name),
        q = unpack(file),
        r = unpack(await roundTrip(file, "v4.viaflow"));
      assert.deepEqual(buffer, copy);
      assert.deepEqual({ ...r, id: q.id }, q);
      if (name.endsWith("json")) assert.deepEqual(q.legacy, json);
      else assert.deepEqual({ ...q, id: p.id }, unpackWithID(src, p.id));
      assert.equal(q.image, image);
      assert.deepEqual(
        q.items.slice(0, 2).map((i) => i.volume),
        [0, null],
      );
      if (version === 3 && name.endsWith("viaflow")) {
        assert.deepEqual(r.sumo, p.sumo);
        assert.deepEqual(r.sheet, p.sheet);
      }
      console.log(version, name, "OK");
    }
  }
} finally {
  await browser.close();
}
function unpackWithID(bytes, id) {
  return { ...unpack(bytes), id };
}
