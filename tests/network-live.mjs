// Explicit opt-in. Only an in-memory synthetic project, no credential or file reads.
import assert from "node:assert/strict";
import { fixture } from "./agent-cases.mjs";
import { item } from "../packages/core/model.ts";
import { reviewNetwork } from "../packages/core/network.ts";
import { agentTask } from "../packages/project/agent.ts";
import { defaults } from "../packages/project/assistant.ts";
assert.equal(process.argv[2], "--free");
const profile = defaults.free;
assert.equal(
  profile.endpoint,
  "https://ai-gateway.kilo.ai/api/v1/chat/completions",
);
assert.equal(profile.model, "nvidia/nemotron-3.5-lightning:free");
const p = fixture();
p.items.push(item("junction", "桥头路口", [{ x: 240, y: 162 }]));
const copy = structuredClone(p);
let failures = 0;
for (const [text, terms] of [
  ["这张路网哪条路的饱和度最高？为什么？", [/滨江路/, /1\.33|133/]],
  ["人民路和支路哪个没填交通量？说明区别。", [/人民路/, /支路/, /0|零/]],
  ["桥头路口附近有哪些路？能据此确定连通吗？", [/滨江路/, /不|无法|未|缺/]],
]) {
  const report = reviewNetwork(p, text);
  const summary = report.summary();
  assert.doesNotMatch(summary, /PRIVATE|锁定路|隐藏路/);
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
      selection: [],
      last: [],
      layerId: "default",
      wait: async () => {},
      progress: () => {},
    });
    console.log(text, result.answer);
    assert.equal(result.task, undefined);
    assert.equal(result.calls, 1);
    if (text.includes("桥头路口"))
      assert.doesNotMatch(result.answer, /人民路|清河路|支路/);
    assert.doesNotMatch(
      result.answer,
      /人民路(?:没有|未|没)填|支路(?:的)?交通量为(?:零|0)|体积/,
    );
    for (const term of terms) assert.match(result.answer, term);
  } catch (e) {
    console.log(text, e.message);
    failures++;
  }
  assert.deepEqual(p, copy);
}
console.log("Basic checks:", 3 - failures, "/ 3. Review answers manually.");
if (failures) process.exitCode = 1;
