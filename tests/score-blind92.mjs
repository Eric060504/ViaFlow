import { readFileSync, writeFileSync, existsSync } from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
const dir = "docs/blind92";
const raw = readFileSync(dir + "/cases.json");
const hash = createHash("sha256").update(raw).digest("hex");
assert.equal(
  hash,
  "a99b3ebe7d9dfbaeb4f8c31a52897d15dfccae44694aaaabbcbf6d5bdfba03de",
);
const cases = JSON.parse(raw);
const rows = [];
const model = "nvidia/nemotron-3.5-lightning:free";
const systems = new Set();
for (const c of cases) {
  const path = dir + "/first/" + c.id + ".json";
  if (!existsSync(path)) continue;
  const r = JSON.parse(readFileSync(path));
  const s = JSON.parse(c.summary);
  assert(
    r.id === c.id &&
      r.request.model === model &&
      !r.request.tools &&
      r.request.messages.length === 2,
  );
  assert.equal(
    r.request.messages[1].content,
    "本机摘要\n" + c.summary + "\n当前任务\n" + c.text,
  );
  systems.add(r.request.messages[0].content);
  const content = r.message?.content?.trim() ?? "";
  const index = Number(content);
  const valid = !!r.answer;
  if (valid)
    assert(
      r.http === 200 &&
        /^[1-9]\d*$/.test(content) &&
        s.checks[index - 1] === r.answer &&
        !r.message.tool_calls?.length &&
        !r.message.function_call,
    );
  assert(s.checks[c.target - 1]);
  const ok = valid && index === c.target;
  const state = ok
    ? "命中"
    : valid
      ? "偏题"
      : r.http !== 200
        ? r.http
          ? "HTTP " + r.http
          : "网络失败"
        : r.message
          ? "拦截"
          : "无回答";
  rows.push({
    ...c,
    ...r,
    valid,
    ok,
    state,
    index: valid ? index : null,
    choices: s.checks.length,
    ms: Date.parse(r.ended) - Date.parse(r.started),
  });
}
assert(systems.size <= 1);
const pct = (a, b) => (b ? ((100 * a) / b).toFixed(1) + "%" : "—");
const count = (rs, p) => rs.filter(p).length;
const total = rows.length;
const groups = [...new Set(rows.map((x) => x.group))];
const agg = (rs) => {
  const n = rs.length,
    l = count(rs, (x) => x.local),
    v = count(rs, (x) => x.valid),
    k = count(rs, (x) => x.ok),
    fixed = count(rs, (x) => x.target === 1),
    rand = rs.reduce((a, x) => a + 1 / x.choices, 0);
  const times = rs.map((x) => x.ms).sort((a, b) => a - b);
  const quant = (q) =>
    (times[Math.ceil(times.length * q) - 1] / 1000).toFixed(2);
  return {
    n,
    l,
    v,
    k,
    fixed,
    rand,
    rate: pct(k, n),
    conditional: pct(k, v),
    p50: quant(0.5),
    p95: quant(0.95),
    counts: [1, 2, 3].map((i) => count(rs, (x) => x.index === i)),
  };
};
const stat = agg(rows);
const states = Object.fromEntries(
  [...new Set(rows.map((r) => r.state))].map((k) => [
    k,
    count(rows, (r) => r.state === k),
  ]),
);
console.log(stat, states, rows.at(-1)?.id);
const table = [];
for (const group of [...groups, "合计"]) {
  const rs = group === "合计" ? rows : rows.filter((r) => r.group === group);
  const { n, l, v, k, rate, conditional, counts } = agg(rs);
  table.push(
    "|" +
      [
        group,
        n,
        l,
        group === "合计" ? "—" : rs[0].target,
        counts.join(" / "),
        v,
        k,
        rate,
        conditional,
      ].join("|") +
      "|",
  );
}
console.log(table.join("\n"));
if (total !== cases.length) process.exit(0);
const { n, l, v, k, fixed, rand, rate, conditional, p50, p95 } = stat;
const blocked = rows.filter((x) => ["禁转", "逆行", "跨越"].includes(x.group));
const facts = rows.filter((x) => ["禁令", "车道", "能力"].includes(x.group));
const detail = (rs) => agg(rs).k + "/" + rs.length + "（" + agg(rs).rate + "）";
const matched = count(rows, (r) => r.returned === model);
const num200 = count(rows, (r) => r.http === 200);
const md = [
  "# ViaFlow 0.9.2 改进版 · Lightning 免费接口盲测",
  "",
  "2027-01-02 · [冻结题目及标准](cases.json) · [测试脚本](../../tests/blind92.mjs) · [离线评分](../../tests/score-blind92.mjs)",
  "",
  "## 结果",
  "",
  "本机事实检查通过 " +
    l +
    "/" +
    n +
    "。模型首选建议命中 " +
    k +
    "/" +
    n +
    "（" +
    rate +
    "）。有效序号 " +
    v +
    "/" +
    n +
    "（" +
    pct(v, n) +
    "），其中命中 " +
    conditional +
    "。有效但偏题 " +
    (v - k) +
    " 次。每次展示的建议均与对应本机候选逐字一致。",
  "",
  "三类已知不可达的阻断原因合计命中 " +
    detail(blocked) +
    "。路段禁令、分向车道和通行能力三类合计命中 " +
    detail(facts) +
    "。固定选择首项可命中 " +
    fixed +
    "/" +
    n +
    "（" +
    pct(fixed, n) +
    "），在每题候选中均匀随机选取的期望为 " +
    pct(rand, n) +
    "。两种对照均假定本机直接选择，无请求失败。",
  "",
  "|题类|题数|本机通过|目标序号|选 1 / 2 / 3 次数|有效|命中|全部首测|仅有效|",
  "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
  ...table,
  "",
  "## 选择倾向",
  "",
  "有效回复中选择首项的比例为 " +
    pct(stat.counts[0], v) +
    "。逐题与固定首项对照，模型多答对 " +
    count(rows, (x) => x.ok && x.target !== 1) +
    " 题，同时漏掉首项本可答对的 " +
    count(rows, (x) => !x.ok && x.target === 1) +
    " 题（含未获有效序号）。",
  "",
  [1, 2, 3]
    .map(
      (i) =>
        "目标为第 " +
        i +
        " 项时命中 " +
        detail(rows.filter((x) => x.target === i)),
    )
    .join("，") + "。题型与目标位置绑定，不能据此断定调换顺序就能改善表现。",
  "",
  "例如[青岚码头至公园](first/01-禁转.json)已有明确禁转证据，模型却选择检查分段方向。[青岚街的通行能力](first/01-能力.json)需要说明仅凭车道数无法判断，模型只建议核对车道数。[松林通行题](first/02-通行.json)的原答直接声称已查证可达，程序因其未返回序号而拦截。",
  "",
  "建议优先按本机已知的阻断原因直接匹配核对建议。若需验证候选位置的影响，另用独立样本做顺序随机化对照。本次未调整程序、提示词或候选次序。",
  "",
  "## 服务与核验",
  "",
  "Kilo AI，" +
    model +
    "，未使用密钥。每题一次，最多 1600 tokens、150 秒，逐题串行，未重试。首题开始至末题结束为 " +
    rows[0].started +
    " 至 " +
    rows.at(-1).ended +
    "。HTTP 200 共 " +
    num200 +
    " 次，其中返回模型标识匹配 " +
    matched +
    " 次。接口自报标识无法独立确认模型权重。单题耗时中位数 " +
    p50 +
    " 秒，P95 为 " +
    p95 +
    " 秒，含失败，不含题间等待。",
  "",
  Object.entries(states)
    .map(([s, v]) => s + " " + v + " 次")
    .join("，") + "。",
  "",
  "## 判分与范围",
  "",
  "在发送前固定 12 组合成十字路口与跨越道路，改变名称、几何、车道数、禁转方向及问法。每组九题，使用相同的候选顺序。108 次请求属于九类重复变体，不能视作 108 个独立真实路网。出题者知道程序及候选内容，模型看不到评分目标；未按模型回答改题。题单 SHA-256 为 " +
    hash +
    "。",
  "",
  "测试直接调用 askMap、reviewSummary 和 agentTask，模拟用户已授权的只读路径。只发送问题、摘要和候选。检查工程前后相同、无工具、单次请求。路径核对门名、状态、阻断或转向，通行题另核道路顺序。路段核对两段名称、方向、车道和禁令，诊断核对指定道路断面缺项。本机通过仅指这些断言，不覆盖答案完整性、自然语言泛化或界面定位。",
  "",
  "每题预设最相关的一项。禁转对应核对转向禁令，逆行对应分段方向，跨越对应共享节点，通行对应沿途方向及标志，缺名对应端点名称，诊断对应断面记录，禁令对应转出禁令，车道对应正反向，能力对应断面数据。偏题可能仍是一般性有用建议。跨越题发给模型的证据仅说明无已确认连接，不要求它识别立交。能力题只考建议选择，本机列表本身没有直接回答能否推断能力。首测分母含服务失败、无效输出。复核运行 node tests/score-blind92.mjs，不联网。",
  "",
  "[旧首测](../live92/README.md)评的是自由作答，38/108。此次模型只选建议，正确的路径结论来自本机。两轮题目和任务不同，不能用两轮百分比相减推断模型能力提升，也不能替代原有问答验收。",
  "",
  "## 逐题首答",
  "",
  "|原始请求与返回|问题|目标|选择|结果|用时（秒）|",
  "|---|---|---:|---:|---|---:|",
  ...rows.map(
    (x) =>
      "|[" +
      x.id +
      "](first/" +
      x.id +
      ".json)|" +
      x.text +
      "|" +
      x.target +
      "|" +
      (x.index ?? "—") +
      "|" +
      x.state +
      "|" +
      (x.ms / 1000).toFixed(2) +
      "|",
  ),
];
writeFileSync(dir + "/README.md", md.join("\n") + "\n");
