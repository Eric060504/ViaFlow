// Merge the first recorded response for each model and crop into the offline
// viewer without embedding service error bodies or assistant reasoning.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { score } from "./agent-map-score.mjs";
import { hashes, instruction } from "./agent-images.mjs";
import assert from "node:assert/strict";
const file = "docs/live91/data.js";
const read = (p) => readFileSync(p, "utf8").replace(/^\uFEFF/, "");
const data = JSON.parse(
  read(file)
    .replace(/^const evidence = /, "")
    .replace(/;\s*$/, ""),
);
assert.equal(data.instruction, instruction);
const models = {};
for (const [id, title] of Object.entries({
  qwen4: "Qwen4 35B · AI Horde",
  particle: "Particle-1 · 本轮",
  qwen38: "Qwen3.8 Flash Next",
  e2: "Gemma 4 E2B · 社区版",
  g26: "Gemma 4 26B · 社区版",
  trace: "按配色描线 · 仅道路",
  router: "免费路由 · 实为 Particle-1",
})) {
  const examples = {};
  let p = 0,
    r = 0,
    valid = 0,
    matched = 0,
    predicted = 0;
  for (const name of Object.keys(hashes)) {
    const path =
      id === "trace"
        ? "trace.local/" + name + ".json"
        : "visionfree.local/" + id + "-" + name + ".json";
    if (!existsSync(path)) continue;
    const rec = JSON.parse(read(path));
    assert.equal(rec.name, name);
    if (id !== "trace") {
      assert.equal(rec.instruction, instruction);
      assert.equal(rec.status, 200);
      assert.equal(
        rec.served,
        id === "router" ? "particle-ai/particle-1:free" : rec.model,
      );
    }
    if (!rec.drafts) {
      examples[name] = {
        error:
          rec.finish === "length"
            ? "输出达到长度上限，草稿不完整。"
            : "输出格式或坐标未通过校验，未生成可用草稿。",
        seconds: rec.seconds,
      };
      console.log(id, name, examples[name].error);
      continue;
    }
    const s = score(name, rec.drafts);
    examples[name] = {
      s,
      items: rec.drafts.map((d) => [
        d.kind,
        d.confidence,
        d.points.map((q) => [q.x, q.y]),
      ]),
      issues: rec.issues,
      seconds: rec.seconds,
      trace: id === "trace",
    };
    console.log(
      id,
      name,
      s.precision.percent,
      s.recall.percent,
      s.matched,
      s.junctions,
      s.predicted,
      s.pending,
      rec.seconds ?? "-",
    );
    p += (100 * s.precision.hit) / s.precision.length;
    r += (100 * s.recall.hit) / s.recall.length;
    matched += s.matched;
    predicted += s.junctions;
    valid++;
  }
  if (Object.keys(examples).length) models[title] = examples;
  if (valid === 4)
    console.log(
      title,
      "macro",
      (p / 4).toFixed(2),
      (r / 4).toFixed(2),
      matched,
      predicted,
    );
}
for (const [k, v] of Object.entries(data.models)) {
  if (k.startsWith("DeepSeek") || k === "Particle-1") models[k] = v;
}
assert(Object.keys(models).length > 3);
data.models = models;
writeFileSync(
  file,
  "const evidence = " + JSON.stringify(data).replaceAll("<", "\\u003c") + ";\n",
);
