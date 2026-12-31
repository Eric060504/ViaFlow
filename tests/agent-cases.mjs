import assert from "node:assert/strict";
import { execute, Clarify, AskModel } from "../packages/core/agent.ts";
import { localPlan } from "../packages/core/intent.ts";
import { blank, item, ratio } from "../packages/core/model.ts";
import { pack, unpack } from "../packages/project/files.ts";
export function fixture() {
  const p = blank("PRIVATE");
  p.items = ["清河路", "滨江路", "人民路", "支路", "隐藏路", "锁定路"].map(
    (name, k) => ({
      ...item("road", name, [
        { x: 100 + k * 100, y: 50 + k * 90 },
        { x: 180 + k * 100, y: 95 + k * 90 },
      ]),
      volume: [600, 2400, 0, null, 800, 700][k],
      hidden: k === 4,
      locked: k === 5,
    }),
  );
  return p;
}
export const apply = (p, text, selected = [p.items[0].id], last = []) =>
  execute(p, selected, last, localPlan(p, text));
export const scenarios = [];
const groups = {};
function scenario(group, text, check) {
  groups[group] = (groups[group] || 0) + 1;
  scenarios.push({ group, text, check });
}
const entries = [
  ["把所有叫清河路的道路线宽改成8像素", "width", 8],
  ["把选中道路的交通量提高10%", "volume", 660],
  ["把清河路线宽改成 8，其他路不要动", "width", 8],
  ["将清河路的车道数改为3", "lanes", 3],
  ["选中道路通行能力设为1500", "capacity", 1500],
  ["清河路方向改成双向", "direction", "bidirectional"],
  ["选中道路改名为长安街", "name", "长安街"],
  ["清河路线宽调到6.5px", "width", 6.5],
  ["帮我把清河路的交通量设为0", "volume", 0],
  ["所选道路车道数增加1", "lanes", 2],
  ["把清河路设为反向", "direction", "reverse"],
  ["将选中道路交通量设为700辆/小时", "volume", 700],
  ["清河路单车道能力设为1750", "capacity", 1750],
  ["请把清河路的笔画粗细统一设成17像素", "width", 17],
  ["把选中的道路线宽改为12", "width", 12],
];

for (const [s, field, value] of entries)
  scenario("基础", s, (p) => {
    const a = apply(p, s);
    assert.deepEqual(a.project.items, [
      { ...p.items[0], [field]: value },
      ...p.items.slice(1),
    ]);
  });
for (const [i, s] of [
  "把所有道路线宽改为8，再显示V/C",
  "清河路线宽设为7，显示名称",
  "滨江路线宽设为6，显示交通量",
  "清河路交通量提高10%，然后显示饱和度",
  "清河路车道改为2，应用论文风格",
  "所有道路容量改为1600，显示V/C",
  "新建图层主路，清河路移到图层主路",
  "清河路改名为北街，北街线宽为10",
  "隐藏图例，底图透明度80%",
  "使用论文风格，再隐藏标注",
  "复制清河路，再把它线宽改为4",
  "删除清河路，显示V/C",
  "清河路交通量设为0，显示交通量",
  "清河路改成正向，滨江路改成反向",
  "新建道路龙华路，龙华路线宽设为11，应用论文风格",
].entries())
  scenario("复合", s, (p) => {
    const a = apply(p, s),
      q = unpack(pack(a.project)),
      [x, y] = q.items;
    assert(a.notes.length >= 2);
    assert.deepEqual(
      q.items.filter((i) => i.locked || i.hidden),
      p.items.slice(4),
    );
    assert(
      [
        q.items.slice(0, 4).every((i) => i.width === 8) && q.label === "V/C",
        x.width === 7 && q.label === "名称",
        y.width === 6 && q.label === "交通量",
        x.volume === 660 && q.label === "V/C",
        x.lanes === 2 && q.palette === "论文",
        x.capacity === 1600 && q.label === "V/C",
        q.layers[1]?.id === x.layerId && q.layers[1]?.name === "主路",
        x.name === "北街" && x.width === 10,
        !q.legend && q.opacity === 0.2,
        q.palette === "论文" && q.label === "隐藏",
        q.items.at(-1).width === 4 && x.width === 9,
        !q.items.some((i) => i.name === "清河路") && q.label === "V/C",
        x.volume === 0 && q.label === "交通量",
        x.direction === "forward" && y.direction === "reverse",
        q.items.at(-1).width === 11 && q.palette === "论文",
      ][i],
    );
  });
for (const [s, index] of [
  ["最东侧的道路", 3],
  ["最西侧的道路", 0],
  ["最南侧的道路", 3],
  ["最北侧的道路", 0],
  ["右边那条路", 3],
  ["左边那条路", 0],
  ["清河路", 0],
  ["滨江路", 1],
  ["人民路", 2],
  ["支路", 3],
  ["选中道路", 0],
  ["所选道路", 0],
  ["已选道路", 0],
  ["选区", 0],
  ["当前选中道路", 0],
]) {
  const t = "把" + s + "的线宽设为12";
  scenario("定位", t, (p) => {
    const a = apply(p, t);
    assert.deepEqual(
      a.project.items,
      p.items.map((i, k) => (k === index ? { ...i, width: 12 } : i)),
    );
  });
}
for (const [first, second, field, expected] of [
  ["选择滨江路", "把它线宽改成8", "width", 8],
  ["选中人民路", "把它的交通量增加50", "volume", 50],
  ["选择清河路", "再把它改为双向", "direction", "bidirectional"],
  ["选择支路", "把这条路的车道数改为3", "lanes", 3],
  ["定位滨江路", "把那条路交通量降低25%", "volume", 1800],
  ["选中清河路", "把它改名为西路", "name", "西路"],
  ["新建道路和平路", "把它线宽设为5", "width", 5],
  ["复制人民路", "把它改名为公园路", "name", "公园路"],
  ["选择支路", "将它容量设为1500", "capacity", 1500],
  ["选中滨江路", "刚才的道路交通量降低50%", "volume", 1200],
])
  scenario("多轮", first + " → " + second, (p) => {
    const a = apply(p, first),
      b = apply(a.project, second, [], a.refs);
    assert.equal(
      b.project.items.find((i) => i.id === a.refs[0])[field],
      expected,
    );
  });
for (const [s, n] of [
  ["提高12.5%", 675],
  ["降低10%", 540],
  ["增加300", 900],
  ["减少200", 400],
  ["改为1000veh/h", 1000],
  ["改为0", 0],
  ["增加0%", 600],
  ["降低100%", 0],
  ["增加100%", 1200],
  ["提高1%", 606],
]) {
  const t = "清河路交通量" + s;
  scenario("数值", t, (p) => {
    const a = apply(p, t);
    assert.equal(a.project.items[0].volume, n);
    assert.equal(ratio(a.project.items[0], a.project), n / 1800);
  });
}
for (const [s, r, c] of [
  ["新建十字路口", 1, 1],
  ["画一个三横四纵的路网", 3, 4],
  ["画二横二纵", 2, 2],
  ["绘制一横三纵", 1, 3],
  ["创建5横6纵的城市路网", 5, 6],
  ["生成两横三纵", 2, 3],
  ["四横一纵", 4, 1],
  ["新建一个十字交叉口", 1, 1],
  ["生成一张6横2纵路网", 6, 2],
  ["绘制十横十纵", 10, 10],
]) {
  scenario("新建", s, () => {
    const q = apply(blank(), s, []).project;
    assert.equal(q.items.filter((i) => i.kind === "road").length, r + c);
    assert.equal(q.items.filter((i) => i.kind === "junction").length, r * c);
    assert(q.items.every((i) => i.volume === null));
  });
}
for (const s of [
  "把所有道路线宽变漂亮",
  "道路改成红色",
  "把清河路的交通量设为10%",
  "设置线宽",
  "清河路交通量改成2像素",
  "其他的别动",
  "把它改成双向",
  "删除不存在路",
  "支路交通量增加15%",
  "选择清河路",
]) {
  scenario("澄清", s, (p) => {
    if (s === "选择清河路")
      p = { ...p, items: [...p.items, { ...p.items[0], id: "duplicate" }] };
    assert.throws(
      () => apply(p, s, []),
      (e) => e instanceof Clarify || e instanceof AskModel,
    );
  });
}
for (const s of [
  "清河路线宽设为8，滨江路车道数改为2.5",
  "人民路交通量降低50",
  "清河路容量改成0",
  "清河路交通量设为-9",
  "清河路线宽改成101",
]) {
  scenario("恢复", s, (p) => {
    assert.throws(() => apply(p, s));
    assert.equal(apply(p, "清河路交通量提高10%").project.items[0].volume, 660);
  });
}
for (const s of [
  "删除锁定路",
  "复制隐藏路",
  "隐藏路线宽改为5",
  "锁定路交通量设为900",
  "锁定路改名为测试",
  "清河路线宽设为8，不要修改滨江路",
  "运行程序",
  "不要删除清河路",
  "取消修改清河路",
  "全部道路交通量设为12，删除锁定路",
]) {
  scenario("权限", s, (p) => assert.throws(() => apply(p, s)));
}
assert.deepEqual(groups, {
  基础: 15,
  复合: 15,
  定位: 15,
  多轮: 10,
  数值: 10,
  新建: 10,
  澄清: 10,
  恢复: 5,
  权限: 10,
});
