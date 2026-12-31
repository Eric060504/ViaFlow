import { questions } from "./cases92.mjs";
import { askMap } from "../packages/core/questions.ts";
import { agentTask } from "../packages/project/agent.ts";
import { defaults } from "../packages/project/assistant.ts";
import { existsSync, writeFileSync, mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
const profile = defaults.free;
assert.equal(process.argv[2], "--free");
assert.equal(
  profile.endpoint,
  "https://ai-gateway.kilo.ai/api/v1/chat/completions",
);
assert.equal(profile.model, "nvidia/nemotron-3.5-lightning:free");
const dir = "docs/live92/first";
mkdirSync(dir, { recursive: true });
const cases = [...questions()];
assert.equal(cases.length, 108);
const send = globalThis.fetch;
let failures = 0;
for (const [
  k,
  { p, index, kind, j, text, selection, last, expected, rules, ban },
] of cases.entries()) {
  const id = kind + String(index + 1).padStart(2, "0") + "-" + (j + 1),
    file = dir + "/" + id + ".json";
  if (existsSync(file)) continue;
  const before = structuredClone(p),
    a = askMap(p, text, selection, last, true),
    summary = a.summary();
  const row = {
    id,
    index: k + 1,
    text,
    rules,
    ban,
    expected,
    evidence: JSON.parse(summary),
    started: new Date().toISOString(),
    model: profile.model,
  };
  assert.equal(a.project, p);
  assert(!summary.includes(p.id));
  let sent = false;
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), profile.endpoint);
    assert(!sent && !init.headers.Authorization);
    const req = JSON.parse(init.body);
    assert.equal(req.model, profile.model);
    assert(!req.tools && req.messages.length === 2);
    sent = true;
    const r = await send(url, init);
    row.http = r.status;
    row.retry = r.headers.get("retry-after");
    const json = await r
      .clone()
      .json()
      .catch(() => null);
    if (r.status === 429) {
      console.log(
        "Rate limit",
        json?.error?.message?.slice(0, 240),
        r.headers.get("x-ratelimit-reset"),
      );
    }
    row.returned = json?.model;
    row.finish = json?.choices?.[0]?.finish_reason;
    row.raw = json?.choices?.[0]?.message?.content;
    return r;
  };
  try {
    const result = await agentTask({
      readOnly: true,
      profile,
      key: "",
      p,
      text,
      summary,
      limit: 1,
      compat: false,
      signal: new AbortController().signal,
      selection,
      last,
      layerId: "default",
      wait: async () => {},
      progress: () => {},
    });
    assert.equal(result.calls, 1);
    assert(!result.task);
    row.answer = result.answer;
  } catch (e) {
    row.error = e.message;
  }
  assert.deepEqual(before, p);
  if (!row.http && !row.raw) {
    console.error(id, row.error);
    process.exit(2);
  }
  row.ended = new Date().toISOString();
  writeFileSync(file, JSON.stringify(row, null, 2) + "\n", { flag: "wx" });
  console.log(
    row.index,
    id,
    row.http,
    row.returned,
    row.error ?? row.answer?.length,
  );
  if ([401, 402, 403, 404].includes(row.http)) break;
  if (row.http === 429) {
    failures++;
    await delay(Math.max(60, Number(row.retry) || 0) * 1000);
    if (failures >= 6) break;
  } else {
    failures = 0;
    await delay(1100);
  }
}
