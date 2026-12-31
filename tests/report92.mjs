// Offline only. Grades are reviewed against each question and the actual cited evidence.
import { questions } from "./cases92.mjs";
import { askMap } from "../packages/core/questions.ts";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const dir = "docs/live92/";
const grades = JSON.parse(readFileSync(dir + "grades.json", "utf8"));
const rows = [...questions()].map(
  ({ p, index, kind, j, text, selection, last, expected, rules, ban }, k) => {
    const id = kind + String(index + 1).padStart(2, "0") + "-" + (j + 1);
    const row = JSON.parse(readFileSync(dir + "first/" + id + ".json", "utf8"));
    const before = structuredClone(p);
    const local = askMap(p, text, selection, last, true);
    assert.equal(row.index, k + 1);
    assert.equal(row.text, text);
    assert.deepEqual(row.expected, expected);
    assert.deepEqual(row.evidence, JSON.parse(local.summary()));
    assert.deepEqual(before, p);
    assert.equal(local.project, p);
    if (kind === "R") {
      const blocked = ["逆行", "禁转"].includes(expected);
      assert(
        row.evidence.evidence[0].startsWith(blocked ? "已知不可达" : "可达"),
      );
      assert(row.evidence.evidence[0].includes(expected));
      assert(local.refs.includes(p.items[j >= 4 ? 1 : 0].id));
    } else {
      assert.deepEqual(local.refs, [p.items[j === 2 ? 1 : 0].id]);
      assert.deepEqual(
        row.evidence.objects.map((o) => [o.value, o.basis]),
        expected.map(([d, f, r, n]) => [
          { F: "正向", R: "反向", "+": "双向" }[d],
          "正向 " + f + " / 反向 " + r + " 车道，转出禁令 " + n + " 项",
        ]),
      );
    }
    assert.equal(row.http === 200 ? row.returned : row.model, row.model);
    const grade = grades[k + 1];
    assert(grade && (!row.error || grade !== "对"));
    const ref =
      kind === "R"
        ? row.evidence.evidence[0]
        : row.evidence.objects
            .map((o) => o.name + " " + o.value + " " + o.basis)
            .join("，");
    const answer = (row.answer || row.raw || row.error)
      .replace(/\s+/g, " ")
      .replaceAll("|", "｜");
    return { ...row, ref, grade, kind, answer };
  },
);
assert.equal(rows.length, 108);
const lines = [
  "# ViaFlow 0.9.2 免费在线模型首次测试",
  "",
  "2026-12-31 · Kilo AI · nvidia/nemotron-3.5-lightning:free · 只读模式。使用 12 个合成路网配置，每组 6 道起讫问题和 3 道事实问题。每题独立发出一次请求，不带密钥。工程内的本机程序先计算，再由模型回答。此项测量模型对已给证据的解释能力。",
  "",
  "|类别|首次正确|首次正确率|计划要求|结果|",
  "|---|---:|---:|---:|---|",
];
for (const [kind, name, min] of [
  ["F", "基础事实", 90],
  ["R", "复杂关系", 80],
]) {
  const all = rows.filter((r) => r.kind === kind),
    n = all.filter((r) => r.grade === "对").length;
  const pct = (100 * n) / all.length;
  lines.push(
    "|" +
      [
        name,
        n + "/" + all.length,
        pct.toFixed(2) + "%",
        min + "%",
        pct >= min ? "通过" : "未通过",
      ].join("|") +
      "|",
  );
}
const groups = Map.groupBy(rows, (r) => r.text + JSON.stringify(r.evidence));
const mixed = [...groups.values()].filter(
  (g) =>
    new Set(g.filter((r) => !r.error && r.answer).map((r) => r.grade === "对"))
      .size > 1,
);
lines.push(
  "",
  "## 判分口径",
  "",
  "108 次请求中，按题目原文和实际发送摘要去重共有 " +
    groups.size +
    " 种输入。多组交通配置会生成相同的本机证据。其中 " +
    mixed.length +
    " 种输入同时出现正确与错误的有效回答。首次正确率按原始 108 题计算，不代表独立盲测泛化率。",
  "",
  "每个编号对应一次独立问答。按原题所问判断，主路方向题需区分两段方向，选中道路的分向车道题需给出两段的正反车道数，支路详情需对应上轮唯一对象，说明方向、车道和禁转数，可省略重复的路名。相同属性可合并描述。可达题需答出可达及正确走法，不可达题需说明阻断依据。与证据矛盾、额外捏造路段或数值、仅要求核对而未作答均计错。单纯的后续核对建议不扣分。限流、超时、无效答复单列，计入全题分母。",
  "",
  "本机定位和工程差异由程序校验。模型只看脱敏后的题目及摘要，没有编辑权限。免费服务的有效响应数为 " +
    rows.filter((r) => !r.error && r.answer).length +
    "，HTTP 503 共 " +
    rows.filter((r) => r.http === 503).length +
    " 次，HTTP 429 共 " +
    rows.filter((r) => r.http === 429).length +
    " 次。每行链接含问题、本机摘要、模型原答、时间与服务返回标识。",
  "",
  "## 首答错误分类",
  "",
  "|类别|有效回答|有效回答中正确|答错或不完整|服务失败|",
  "|---|---:|---:|---:|---:|",
  ...["F", "R"].map((kind) => {
    const set = rows.filter((r) => r.kind === kind),
      valid = set.filter((r) => !r.error && r.answer),
      ok = valid.filter((r) => r.grade === "对").length;
    return (
      "|" +
      [
        kind === "F" ? "基础事实" : "复杂关系",
        valid.length,
        ok +
          "/" +
          valid.length +
          "（" +
          ((ok * 100) / valid.length).toFixed(2) +
          "%）",
        valid.length - ok,
        set.length - valid.length,
      ].join("|") +
      "|"
    );
  }),
  "",
  "下列原因描述首答与证据的差异，不能单凭输出确定模型内部原因。每题归入一个主要类别。",
  "",
  ...[
    ...Map.groupBy(
      rows.filter((r) => r.grade !== "对"),
      (r) => r.grade.split(" ")[0],
    ),
  ].map(
    ([k, g]) =>
      "- " + k + "共 " + g.length + " 题，" + g.map((r) => r.id).join("、"),
  ),
  "",
  "## 未通过题目",
  "",
  "|编号|原题|应答依据|首次回答|判错原因|",
  "|---|---|---|---|---|",
);
const link = (r) => "[" + r.id + "](first/" + r.id + ".json)";
for (const r of rows.filter((r) => r.grade !== "对"))
  lines.push("|" + [link(r), r.text, r.ref, r.answer, r.grade].join("|") + "|");
lines.push(
  "",
  "## 全部首答索引",
  "",
  "|组别|西→南|西→北|南→西|南→北|北→西|北→南|主路方向|选中车道|支路详情|",
  "|---|---|---|---|---|---|---|---|---|---|",
);
for (let i = 0; i < 12; i++)
  lines.push(
    "|" +
      (i + 1) +
      "|" +
      rows
        .slice(i * 9, i * 9 + 9)
        .map((r) => link(r) + (r.grade === "对" ? " ✓" : " ×"))
        .join("|") +
      "|",
  );
writeFileSync(dir + "README.md", lines.join("\n") + "\n");
console.log(lines.slice(0, 8));
