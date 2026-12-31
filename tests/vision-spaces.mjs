// Explicitly opt in to free hosted Gradio demos. No credentials or private inputs.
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
const hosts = new Map(
  Object.entries({
    gem31: "huggingface-projects-gemma-4-31b-it",
    gem12: "huggingface-projects-gemma-4-12b-it",
    gem4: "huggingface-projects-gemma-4-e4b-it",
    q30: "qwen-qwen3-vl-30b-a3b-demo",
    q8: "prithivmlmods-qwen3-vl-outpost",
    q4: "prithivmlmods-qwen3-vl-outpost",
  }),
);
const [dir, ...requested] = process.argv.slice(2);
assert(
  /^[-\w]+\.local$/.test(dir) &&
    requested.length &&
    requested.every((k) => hosts.has(k)),
);
mkdirSync(dir, { recursive: true });
const area = { x: 0, y: 0, w: 512, h: 512 };
const rules = body(freeVision, { png: "", area, instruction }).messages[0]
  .content;
for (const key of requested) {
  const host = hosts.get(key);
  const base = "https://" + host + ".hf.space/gradio_api/";
  const get = async (path, opts = {}) => {
    const r = await fetch(base + path, {
      ...opts,
      signal: AbortSignal.timeout(115000),
      redirect: "error",
    });
    if (!r.ok)
      throw Error("HTTP " + r.status + " " + (await r.text()).slice(0, 145));
    return r;
  };
  for (const [name, hash] of Object.entries(hashes)) {
    const file = dir + "/" + key + "-" + name + ".json";
    if (existsSync(file)) continue;
    const png = readFileSync("docs/live91/" + name + ".png");
    assert.equal(
      createHash("sha256").update(png).digest("hex").toUpperCase(),
      hash,
    );
    const start = Date.now(),
      out = { name, model: host, instruction };
    let stage = "upload";
    try {
      let data, fn;
      if (key === "q4" || key === "q8") {
        fn = "run_router";
        data = [
          "Qwen3-VL-" + key[1] + "B-Instruct",
          rules + "\n" + instruction,
          "data:image/png;base64," + png.toString("base64"),
          3500,
          0.2,
          0.9,
          50,
          1.05,
          60,
        ];
        out.model = data[0];
      } else {
        const form = new FormData();
        form.append(
          "files",
          new Blob([png], { type: "image/png" }),
          name + ".png",
        );
        const [path] = await (
          await get("upload", { method: "POST", body: form })
        ).json();
        assert(typeof path === "string" && path.endsWith(".png"));
        if (key === "q30") {
          fn = "add_message";
          data = [
            {
              text: rules + "\n" + instruction,
              files: [
                {
                  path,
                  orig_name: name + ".png",
                  mime_type: "image/png",
                  meta: { _type: "gradio.FileData" },
                },
              ],
            },
          ];
        } else {
          fn = "chat";
          data = [
            instruction,
            [path],
            [],
            false,
            3500,
            280,
            rules,
            0.2,
            0.95,
            64,
            1,
          ];
        }
      }
      stage = "submit";
      const { event_id } = await (
        await get("call/" + fn, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ data }),
        })
      ).json();
      assert(/^[\da-f-]+$/i.test(event_id));
      stage = "response";
      const r = await get("call/" + fn + "/" + event_id);
      let final = "",
        buffer = "";
      for await (const chunk of r.body.pipeThrough(new TextDecoderStream())) {
        buffer += chunk;
        if (buffer.length > 2000000) throw Error("event too large");
        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop();
        for (const f of frames)
          if (/^event: (complete|error)/.test(f)) final = f;
      }
      if (!final.startsWith("event: complete"))
        throw Error((final || buffer || "stream ended").slice(0, 240));
      const answer = JSON.parse(final.split(/\r?\ndata: /)[1]);
      if (key === "q30") {
        const all = [];
        JSON.stringify(answer, (_, v) => {
          if (
            typeof v === "string" &&
            v.includes('"items"') &&
            v.length < 60000
          )
            all.push(v);
          return v;
        });
        out.content = all.at(-1);
        if (!out.content) throw Error(JSON.stringify(answer).slice(-350));
      } else out.content = answer[0]?.content ?? answer[0];
      assert(typeof out.content === "string");
      stage = "parse";
      Object.assign(out, reviewable(structured(out.content), area));
    } catch (e) {
      out.error = stage + " " + e.message.slice(0, 340);
    }
    out.seconds = +((Date.now() - start) / 1000).toFixed(2);
    const s = out.drafts && score(name, out.drafts);
    console.log(
      key,
      name,
      out.seconds,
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
    if (!out.content || /quota|rate.limit|\[ERROR\]/i.test(out.content)) break;
    writeFileSync(file, JSON.stringify(out, null, 2));
    await wait(2000);
  }
}
