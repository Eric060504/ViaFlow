import { test } from "node:test";
import assert from "node:assert/strict";
import { traceMap } from "../packages/core/map-trace.ts";
import { addDrafts, pending } from "../packages/core/vision.ts";
import { body, exchange, hordeVision } from "../packages/project/assistant.ts";
import { blank } from "../packages/core/model.ts";
const w = 240,
  h = 180,
  area = { x: 100, y: 40, w: 480, h: 360 };
function raster(fill) {
  const pixels = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      pixels.set(fill(x, y) ?? [255, 255, 255, 255], (y * w + x) * 4);
  return pixels;
}
test("配色描线只使用可见道路，忽略白色及透明像素，坐标还原到框选区", () => {
  const pixels = raster((x, y) =>
    Math.abs(y - 54) <= 6
      ? [252, 214, 164, 255]
      : Math.abs(y - 120) <= 7
        ? [252, 214, 164, 0]
        : null,
  );
  const orig = pixels.slice();
  const ds = traceMap(pixels, w, h, area);
  assert.deepEqual(pixels, orig);
  assert.equal(ds.length, 1);
  assert(
    ds[0].points.every(
      (p) => p.x >= 100 && p.x <= 580 && Math.abs(p.y - 148) < 6,
    ),
  );
  assert(ds[0].points.at(-1).x - ds[0].points[0].x > 440);
  assert.deepEqual(
    traceMap(
      raster(() => null),
      w,
      h,
      area,
    ),
    [],
  );
  assert.throws(() => traceMap(pixels, 0, h, area), /尺寸/);
});
test("交叉色带不会推断平交关系，确认后方可整组加入", () => {
  const ds = traceMap(
    raster((x, y) =>
      Math.abs(y - 90) < 7 || Math.abs(x - 115) < 7
        ? [247, 250, 191, 255]
        : null,
    ),
    w,
    h,
    area,
  );
  assert.equal(ds.length, 2);
  assert(
    ds.every((d) => d.kind === "road" && pending(d) && d.confidence === null),
  );
  const p = blank();
  assert.throws(() => addDrafts(p, p.layers[0].id, ds), /复核/);
  const result = addDrafts(
    p,
    p.layers[0].id,
    ds.map((d) => ({ ...d, reviewed: true })),
  );
  assert.equal(p.items.length, 0);
  assert.equal(result.project.items.length, 2);
  assert(
    result.project.items.every((i) => i.volume === null && i.lanes === null),
  );
});
test("社区免费视觉只允许匿名请求，拒绝服务返回的其他模型", async (t) => {
  const input = body(hordeVision, { area, png: "data:image/png;base64,AA" });
  assert.equal(input.max_tokens, 1400);
  const controller = new AbortController();
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url, o) => {
    calls++;
    assert.equal(url, "https://oai.aihorde.net/v1/chat/completions");
    assert.equal(o.headers.Authorization, undefined);
    assert.equal(o.credentials, "omit");
    assert.equal(o.redirect, "error");
    return Response.json({
      model: "other",
      choices: [{ message: { content: "{}" } }],
    });
  });
  await assert.rejects(
    exchange(hordeVision, input, "test", controller.signal),
    /无需密钥/,
  );
  assert.equal(calls, 0);
  await assert.rejects(
    exchange(hordeVision, input, "", controller.signal),
    /无效/,
  );
  assert.equal(calls, 1);
});
