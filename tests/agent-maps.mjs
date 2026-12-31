// Opt in. Only the four credited public OpenStreetMap screenshots below.
import { chromium } from "playwright";
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const [mode, dir] = process.argv.slice(2);
assert(["free", "deepseek"].includes(mode) && /^[-\w]+\.local$/.test(dir));
const paid = mode === "deepseek";
const key = paid ? process.env.DEEPSEEK_API_KEY : "";
delete process.env.DEEPSEEK_API_KEY;
if (paid) assert(key, "请在本次进程配置 DEEPSEEK_API_KEY");
const url = paid
  ? "https://api.deepseek.com/chat/completions"
  : "https://ai-gateway.kilo.ai/api/v1/chat/completions";
mkdirSync(dir, { recursive: true });
import { hashes, instruction } from "./agent-images.mjs";
const { outputFiles } = await build({
  stdin: {
    contents:
      'export {crop,defaults,freeVision,body,exchange,structured} from "./packages/project/assistant.ts";export {reviewable} from "./packages/core/vision.ts"',
    resolveDir: process.cwd(),
  },
  bundle: true,
  format: "iife",
  globalName: "live",
  write: false,
});
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage();
  let status,
    requests = 0;
  await page.route(/^https?:/, (route) => {
    const r = route.request();
    if (
      r.url() !== url ||
      r.method() !== "POST" ||
      r.headers().authorization ||
      r.postDataJSON().model !==
        (paid ? "deepseek-flash" : "particle-ai/particle-1:free") ||
      ++requests > 4
    )
      return route.abort();
    if (!paid) return route.continue();
    return route.continue({
      headers: { ...r.headers(), authorization: "Bearer " + key },
    });
  });
  page.on("response", (r) => {
    if (r.url() === url) {
      status = r.status();
      if (status === 429)
        console.log(
          "Retry-After",
          r.headers()["retry-after"],
          "retry",
          r.headers()["x-should-retry"],
        );
    }
  });
  await page.goto(pathToFileURL("ViaFlow.html").href);
  await page.addScriptTag({ content: outputFiles[0].text });
  for (const [name, hash] of Object.entries(hashes)) {
    const file = dir + "/" + name + ".json";
    if (existsSync(file)) continue;
    const png = readFileSync("docs/live91/" + name + ".png");
    assert.equal(
      createHash("sha256").update(png).digest("hex").toUpperCase(),
      hash,
    );
    status = null;
    const result = await page.evaluate(
      async ({ image, instruction, paid }) => {
        const { body, exchange, crop, structured, reviewable } = live;
        const profile = paid ? live.defaults.deepseek : live.freeVision;
        const area = { x: 0, y: 0, w: 512, h: 512 };
        const input = {
          area,
          instruction,
          png: await crop({ ...area, image }, area),
        };
        let model, usage, content;
        try {
          const reply = await exchange(
            profile,
            { ...body(profile, input), max_tokens: 3500 },
            "",
            new AbortController().signal,
            30000,
          );
          ({ model, usage } = reply);
          content = reply.message.content;
          return { model, usage, ...reviewable(structured(content), area) };
        } catch (e) {
          return { model, usage, error: e.message, content };
        }
      },
      {
        image: "data:image/png;base64," + png.toString("base64"),
        instruction,
        paid,
      },
    );
    if (paid && JSON.stringify(result).includes(key))
      throw Error("异常回包，已停止");
    writeFileSync(
      file,
      JSON.stringify({ name, status, instruction, ...result }, null, 2),
    );
    console.log(
      name,
      status,
      result.model,
      result.error,
      result.drafts?.length,
      result.issues,
    );
    if ([401, 402, 403, 429].includes(status)) break;
  }
} finally {
  await browser.close();
}
