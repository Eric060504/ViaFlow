// Opt-in anonymous comparison on four hash-locked, public screenshots only.
import { chromium } from "playwright";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  appendFileSync,
} from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { hashes, instruction } from "./agent-images.mjs";
import { body, freeVision, structured } from "../packages/project/assistant.ts";
import { reviewable } from "../packages/core/vision.ts";
import { score } from "./agent-map-score.mjs";
const models = new Map(
  Object.entries({
    super: "nvidia/nemotron-3.5-super-vl:free",
    omni: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
    particle: "particle-ai/particle-1:free",
    mimo: "mimo-v2.6-flash-free",
    hy: "hy4-flash-free",
    muse: "muse-ember-1.1-free",
    zenflash: "deepseek-v4.1-flash-free",
    zenvl: "nemotron-3.5-super-vl-free",
    qwen4: "Qwen/Qwen4-35B-A3B",
    qwen38: "Qwen/Qwen3.8-Flash-Next",
    gemma: "gemma4:31b",
    router: "openrouter/free",
    e2: "koboldcpp/debug-Gemma-4-E2B-it-ARA-Abliterated.i1",
    g26: "koboldcpp/RPBizkit-Gemma4-v2-26B-A4B",
  }),
);
const [dir, ...requested] = process.argv.slice(2);
assert(
  /^[-\w]+\.local$/.test(dir) &&
    requested.length &&
    requested.every((k) => models.has(k)),
);
mkdirSync(dir, { recursive: true });
delete process.env.DEEPSEEK_API_KEY;
const area = { x: 0, y: 0, w: 512, h: 512 };
const browser = await chromium.launch({ channel: "msedge" });
const images = {};
try {
  const page = await browser.newPage();
  for (const [name, hash] of Object.entries(hashes)) {
    const png = readFileSync("docs/live91/" + name + ".png");
    assert.equal(
      createHash("sha256").update(png).digest("hex").toUpperCase(),
      hash,
    );
    images[name] = await page.evaluate(
      async (src) => {
        const i = new Image();
        i.src = src;
        await i.decode();
        const c = document.createElement("canvas");
        c.width = c.height = 512;
        const ctx = c.getContext("2d");
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(i, 0, 0);
        return c.toDataURL("image/png");
      },
      "data:image/png;base64," + png.toString("base64"),
    );
  }
} finally {
  await browser.close();
}
for (const key of requested) {
  const model = models.get(key);
  const zen = model.endsWith("-free");
  const horde = model.startsWith("Qwen/") || model.startsWith("koboldcpp/");
  const url = horde
    ? "https://oai.aihorde.net/v1/chat/completions"
    : key === "gemma"
      ? "https://api.llm7.io/v1/chat/completions"
      : zen
        ? "https://opencode.ai/inference/openai/v1/chat/completions"
        : "https://ai-gateway.kilo.ai/api/v1/chat/completions";
  for (const [name, png] of Object.entries(images)) {
    const file = dir + "/" + key + "-" + name + ".json";
    if (existsSync(file)) continue;
    const data = { ...body(freeVision, { png, area, instruction }), model };
    if (zen || horde || key === "gemma") delete data.reasoning;
    if (horde) data.max_tokens = 1400;
    const out = { name, model, instruction, maxTokens: data.max_tokens };
    const start = Date.now();
    try {
      const res = await fetch(url, {
        method: "POST",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(horde ? 240000 : 90000),
      });
      out.status = res.status;
      out.cors = res.headers.get("access-control-allow-origin");
      if (!res.ok) {
        out.retry = res.headers.get("retry-after");
        out.error = (await res.text()).slice(0, 190);
      } else {
        const j = await res.json(),
          c = j.choices?.[0];
        out.served = j.model;
        out.finish = c?.finish_reason;
        out.usage = j.usage;
        out.content = c?.message?.content?.slice(0, 60000);
        if (out.finish === "length") throw Error("截断");
        if (!out.content) throw Error("无正文");
        Object.assign(out, reviewable(structured(out.content), area));
      }
    } catch (e) {
      out.error = e.message.slice(0, 160);
    }
    out.seconds = +((Date.now() - start) / 1000).toFixed(2);
    const s = out.drafts && score(name, out.drafts);
    console.log(
      key,
      name,
      out.status,
      out.served,
      out.seconds,
      out.cors,
      out.retry,
      out.error || [
        s.predicted,
        s.precision.percent,
        s.recall.percent,
        s.matched,
        s.junctions,
      ],
    );
    appendFileSync(
      dir + "/attempts.jsonl",
      JSON.stringify({ ...out, content: undefined, drafts: undefined }) + "\n",
    );
    if (out.status === 200) writeFileSync(file, JSON.stringify(out, null, 2));
    if (!out.status || [400, 401, 402, 403, 404, 413, 429].includes(out.status))
      break;
    await wait(2500);
  }
}
