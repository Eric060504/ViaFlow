// Opt in. 3 tiny samples at most per provider. No project, conversation, or disk profile.
import { chromium } from "playwright";
import { build } from "esbuild";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const slot = process.argv[2];
assert(["free", "deepseek"].includes(slot));
const visionOnly = process.argv[3];
if (visionOnly)
  assert(
    slot === "free" &&
      [
        "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
        "particle-ai/particle-1:free",
        "nvidia/nemotron-3.5-super-vl:free",
      ].includes(visionOnly),
  );
const key = slot === "deepseek" ? process.env.DEEPSEEK_API_KEY : "";
delete process.env.DEEPSEEK_API_KEY;
if (slot === "deepseek" && !key)
  throw Error("本次未提供 DEEPSEEK_API_KEY，未发请求");
const { outputFiles } = await build({
  stdin: {
    contents:
      'export {probe,agentTask,context} from "./packages/project/agent.ts"; export {defaults,body,exchange,freeVision,structured} from "./packages/project/assistant.ts";export {reviewable} from "./packages/core/vision.ts";export {blank} from "./packages/core/model.ts"',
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
  let count = 0;
  const url =
    slot === "free"
      ? "https://ai-gateway.kilo.ai/api/v1/chat/completions"
      : "https://api.deepseek.com/chat/completions";
  await page.route(/^https?:/, (route) => {
    const r = route.request();
    if (r.url() !== url || r.method() !== "POST" || ++count > 3)
      return route.abort();
    return route.continue();
  });
  page.on("response", (r) => {
    if (r.url() === url) console.log(slot, "HTTP", r.status());
  });
  await page.goto(pathToFileURL("ViaFlow.html").href);
  await page.addScriptTag({ content: outputFiles[0].text });
  const results = await page.evaluate(
    async ({ slot, key, visionOnly }) => {
      const api = live,
        profile = api.defaults[slot],
        signal = AbortSignal.timeout(120000),
        p = api.blank(),
        out = [];
      const text =
        "创建二横三纵的路网，使用论文风格。请用 viaflow 工具依次执行 grid 和 paper。";
      if (visionOnly) out.push({ skipped: true });
      else
        try {
          const { task, calls } = await api.agentTask({
            profile,
            key,
            signal,
            p,
            text,
            limit: 2,
            selection: [],
            last: [],
            layerId: "default",
            summary: api.context(p, [], [], []),
            wait: async () => {},
            progress: () => {},
          });
          out.push({
            text:
              task?.project.items.filter((i) => i.kind === "road").length ===
                5 &&
              task.project.items.filter((i) => i.kind === "junction").length ===
                6 &&
              task.project.palette === "论文",
            calls,
          });
        } catch (e) {
          out.push({ text: false, error: e.message });
        }
      const canvas = document.createElement("canvas");
      canvas.width = 320;
      canvas.height = 200;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ededed";
      ctx.fillRect(0, 0, 320, 200);
      ctx.fillStyle = "#536376";
      ctx.fillRect(0, 93, 320, 14);
      ctx.fillRect(153, 0, 14, 200);
      const area = { x: 0, y: 0, w: 320, h: 200 },
        img =
          slot === "free"
            ? { ...api.freeVision, model: visionOnly || api.freeVision.model }
            : profile;
      try {
        const raw = await api.exchange(
          img,
          api.body(img, { area, png: canvas.toDataURL() }),
          key,
          signal,
        );
        const { drafts, issues } = api.reviewable(
          api.structured(raw.message.content),
          area,
        );
        const near = drafts.some(
          (i) =>
            i.kind === "junction" &&
            Math.abs(i.points[0].x - 160) < 20 &&
            Math.abs(i.points[0].y - 100) < 15,
        );
        const roads = drafts.filter((i) => i.kind === "road").length;
        out.push({
          vision: near && roads >= 2,
          roads,
          near,
          skipped: issues.length,
        });
      } catch (e) {
        out.push({ vision: false, error: e.message });
      }
      return out;
    },
    { slot, key, visionOnly },
  );
  console.log(JSON.stringify({ slot, count, results }));
  assert((visionOnly || results[0].text) && results[1].vision);
} finally {
  await browser.close();
}
