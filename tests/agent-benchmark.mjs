// Opt-in only. Synthetic tasks only. DeepSeek requires an explicit mode and process key. Run from viaflow.
import { AsyncLocalStorage } from "node:async_hooks";
import assert from "node:assert/strict";
import { isDeepStrictEqual as equal } from "node:util";
import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { fixture, scenarios, apply } from "./agent-cases.mjs";
import { variants } from "./agent-variants.mjs";
import { agentTask, context } from "../packages/project/agent.ts";
import { defaults } from "../packages/project/assistant.ts";
import { blank, validate } from "../packages/core/model.ts";
import { Clarify } from "../packages/core/agent.ts";
import { pack, unpack } from "../packages/project/files.ts";

const [mode, dir, ...filter] = process.argv.slice(2);
assert(
  [
    "free",
    "native",
    "replay",
    "deepseek-replay",
    "deepseek",
    "deepseek-json",
  ].includes(mode) && /^[-\w]+\.local$/.test(dir),
);
mkdirSync(dir, { recursive: true });
const file = dir + "/text.jsonl";
const paid = mode === "deepseek" || mode === "deepseek-json";
const replay = mode === "replay" || mode === "deepseek-replay";
const flash = paid || mode === "deepseek-replay";
const profile = flash ? defaults.deepseek : defaults.free;
const key = paid ? process.env.DEEPSEEK_API_KEY : "";
delete process.env.DEEPSEEK_API_KEY;
if (flash) {
  if (paid) assert(key, "请在本次进程配置 DEEPSEEK_API_KEY");
  assert(
    profile.endpoint === "https://api.deepseek.com/chat/completions" &&
      profile.model === "deepseek-flash",
  );
} else {
  assert.equal(
    profile.endpoint,
    "https://ai-gateway.kilo.ai/api/v1/chat/completions",
  );
  assert.equal(profile.model, "nvidia/nemotron-3.5-lightning:free");
}
const prior = existsSync(file)
  ? readFileSync(file, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map(JSON.parse)
  : [];
const network = replay ? undefined : globalThis.fetch;
if (replay) {
  assert(prior.length, "没有可重放的原始回复");
  for (const row of prior) {
    const source =
      row.id > 100 ? variants[row.id - 101] : scenarios[row.id - 1];
    assert(
      row.text === source?.text && row.group === source.group,
      "题目与原记录不符",
    );
    for (const turn of row.results)
      for (const entry of turn.log) {
        if (entry.data?.model && flash)
          assert.equal(entry.data.model, profile.model);
      }
  }
}
const state = new AsyncLocalStorage();
const price = (u) =>
  u ? (2 * u.prompt_tokens + 8 * u.completion_tokens) / 1e6 : 0.04;
let spent = prior
  .flatMap((r) => r.results.flatMap((s) => s.log))
  .reduce((n, l) => n + price(l.data?.usage), 0);
let paused = false;
const cap = Number(process.env.VIAFLOW_TEST_CNY || 1);
if (paid) assert(cap > 0 && cap <= 2);
globalThis.fetch = async (url, options) => {
  const { log, queue } = state.getStore();
  const body = JSON.parse(options.body);
  assert(
    url === profile.endpoint &&
      body.model === profile.model &&
      (paid
        ? options.headers.Authorization === "Bearer " + key
        : !options.headers.Authorization) &&
      options.redirect === "error" &&
      options.method === "POST",
  );
  if (replay) {
    const reply = queue.shift();
    if (!reply) throw Error("no recorded reply");
    log.push(reply);
    return Response.json(reply.data, { status: reply.status });
  }
  if (paid) {
    if (
      paused ||
      spent + 0.04 > cap ||
      body.max_tokens !== 1600 ||
      Buffer.byteLength(options.body) > 12000
    ) {
      paused = true;
      throw Error("测试额度不足或请求过长");
    }
    spent += 0.04;
  }
  const response = await network(url, options);
  const json = response.ok
    ? await response
        .clone()
        .json()
        .catch(() => null)
    : null;
  if (paid) {
    if (json && JSON.stringify(json).includes(key)) {
      paused = true;
      throw Error("回包包含敏感内容");
    }
    if (json?.usage) spent += price(json.usage) - 0.04;
    if ([401, 402, 403, 429].includes(response.status)) paused = true;
  }
  log.push({
    status: response.status,
    data: json && {
      model: json.model,
      choices: json.choices,
      usage: json.usage,
    },
  });
  return response;
};
// Only freshly allocated IDs and the archive's new project ID are arbitrary.
function normalize(p, base, refs) {
  const ids = new Map([...base.items, ...base.layers].map((i) => [i.id, i.id]));
  const id = (k) => ids.get(k) ?? k;
  const { id: _, ...q } = unpack(pack(p));
  [...q.items, ...q.layers].forEach((i, k) => {
    if (!ids.has(i.id)) ids.set(i.id, "new" + k);
  });
  return {
    ...q,
    layers: q.layers.map((i) => ({ ...i, id: id(i.id) })),
    items: q.items.map((i) => ({ ...i, id: id(i.id), layerId: id(i.layerId) })),
    refs: refs.map(id),
  };
}
async function run({ group, text, check, reference }, id) {
  check?.(fixture());
  let p = group === "新建" ? blank() : fixture();
  if (group === "澄清" && text === "选择清河路")
    p.items.push({ ...p.items[0], id: "duplicate" });
  validate(p);
  const turns = text.split(" → ");
  if (group === "恢复") turns.push("清河路交通量提高10%");
  let selection = ["澄清", "新建"].includes(group) ? [] : [p.items[0].id],
    last = [];
  const results = [];
  for (const [index, t] of turns.entries()) {
    const base = structuredClone(p),
      negative = index === 0 && ["澄清", "恢复", "权限"].includes(group);
    const expected = negative
      ? null
      : apply(p, reference?.split(" → ")[index] ?? t, selection, last);
    const log = [];
    const queue =
      prior.find((r) => r.id === id)?.results[index]?.log.slice() ?? [];
    if (replay && !queue.length) {
      results.push({
        ok: false,
        error: "本轮没有原始回复，无法离线重放",
        expected: expected?.steps,
        log,
      });
      break;
    }
    let task,
      error,
      answer,
      clarify = false;
    try {
      ({ task, answer } = await state.run({ log, queue }, () =>
        agentTask({
          p,
          text: t,
          profile,
          key,
          compat:
            mode !== "native" &&
            mode !== "deepseek" &&
            mode !== "deepseek-replay",
          limit: replay ? Math.max(1, queue.length) : 2,
          selection,
          last,
          layerId: "default",
          summary: context(p, selection, last, turns.slice(0, index)),
          signal: AbortSignal.timeout(90000),
          wait: async () => {},
          progress: () => {},
        }),
      ));
    } catch (e) {
      error = e.message;
      clarify = e instanceof Clarify;
    }
    assert.deepEqual(p, base);
    const actual = task && normalize(task.project, p, task.refs);
    const status = log.find((r) => r.status !== 200)?.status;
    const failed =
      status ||
      !log.length ||
      /请求失败|请求已取消|超时|返回被截断|响应格式无效|JSON 格式|字段无效|参数不合适|未开放这个工具/.test(
        error,
      );
    const ok = negative
      ? !failed &&
        !task &&
        (clarify || !!answer?.trim() || /^未应用。/.test(error))
      : !!task && equal(actual, normalize(expected.project, p, expected.refs));
    results.push({
      ok,
      error,
      answer,
      steps: task?.steps,
      expected: expected?.steps,
      log,
    });
    if (!ok) break;
    if (task) {
      last = task.refs;
      selection = [];
      p = task.project;
    }
  }
  return {
    id,
    group,
    text,
    ok: results.length === turns.length && results.every((x) => x.ok),
    results,
  };
}
const extra = filter.includes("variants");
const ids = filter.filter((x) => x !== "variants");
const jobs = (extra ? variants : scenarios)
  .map((s, i) => ({ ...s, id: i + (extra ? 101 : 1) }))
  .filter((s) => !ids.length || ids.includes(String(s.id)));
if (replay) writeFileSync(dir + "/replay.jsonl", "");
let offline = 0;
async function worker() {
  while (!paused && jobs.length) {
    const s = jobs.shift();
    if (
      !replay
        ? prior.some((r) => r.id === s.id)
        : !prior.some((r) => r.id === s.id)
    )
      continue;
    const r = await run(s, s.id);
    if (!replay) appendFileSync(file, JSON.stringify(r) + "\n");
    else appendFileSync(dir + "/replay.jsonl", JSON.stringify(r) + "\n");
    console.log(
      r.id,
      r.ok ? "OK" : "FAIL",
      r.text,
      r.results.map((x) => x.log.map((y) => y.status)),
      r.results.at(-1).error ?? "",
    );
    if (!replay) {
      const replies = r.results.flatMap((x) => x.log);
      if (replies.some((y) => [401, 402, 403, 429].includes(y.status))) break;
      offline = replies.some((y) => y.status === 200) ? 0 : offline + 1;
      if (offline >= 3) paused = true;
    }
  }
}
await Promise.all(Array.from({ length: paid && cap >= 0.2 ? 4 : 1 }, worker));
if (paid) console.log("Peak estimate CNY", spent.toFixed(5), "stopped", paused);
