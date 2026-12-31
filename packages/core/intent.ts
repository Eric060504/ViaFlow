import { AskModel, Clarify, type Step } from "./agent.ts";
import { type Project } from "./model.ts";
const digits = "零一二三四五六七八九十";
const integer = (s: string) =>
  Number(s) || digits.indexOf(s.replace("两", "二"));
function unknown(): never {
  throw new AskModel(
    "这条需求需要模型理解。可核对发送内容，或补充更具体的描述。",
  );
}
const attributes: Record<string, Step["op"]> = {
  道路宽度: "width",
  线宽: "width",
  笔画粗细: "width",
  宽度: "width",
  流量: "volume",
  交通量: "volume",
  车道数: "lanes",
  车道总数: "lanes",
  车道: "lanes",
  单车道能力: "capacity",
  容量: "capacity",
  通行能力: "capacity",
};
function targetOf(p: Project, prefix: string, inherited: boolean) {
  const t = prefix
    .replace(/^(请|帮我|把|将|给|让|所有叫|所有名为|名为|叫做|叫)+/, "")
    .replace(/的(?:道路|路段)?$/, "");
  if (!t) return inherited ? "last" : "selected";
  const named = p.items.find((i) => i.name === t);
  if (named) return "name:" + named.name;
  if (
    /^(选中|所有选中|已选|所选|选区|当前选中)(的)?(道路|路段|路口|对象)?$/.test(
      t,
    )
  )
    return "selected";
  if (/^(所有|全部|全图|整张图|全图所有)(的|可编辑)?(道路|路段|道)?$/.test(t))
    return "all";
  if (
    !inherited &&
    /^(这条路|这个路口|这些道路|这个对象)$/.test(t) &&
    p.items.length === 0
  )
    throw new Clarify("请先选择对象。");
  if (
    /^(它们?|这些|刚才的|刚才|刚画的|这条|那条|上次的)(路|道路|路段|对象|路口)?$/.test(
      t,
    )
  )
    return "last";
  const spatial = t.match(
    /^(?:最)?([东西南北左右上下])(?:边|侧|端|方)?(?:那条|的|第一条)?(?:路|道路|路段|道)$/,
  );
  if (spatial)
    return ["east", "west", "south", "north", "west", "east", "north", "south"][
      "东西南北左右上下".indexOf(spatial[1])
    ];
  if (
    /^(?:[\u4e00-\u9fffA-Za-z0-9-]+(?:路|街|大道|巷)|[横纵]路\d+|路口\d+-\d+)$/.test(
      t,
    )
  )
    return "name:" + t;
  unknown();
}
const trim = (s: string) =>
  s.replace(/^(?:请|帮我|麻烦|然后|接着|再|并且|并|同时|最后|继续)+/, "");
export function localPlan(p: Project, text: string): Step[] {
  const clean = text
    .trim()
    .replace(/\n+/g, "，")
    .replace(/\s+/g, "")
    .replace(/[。！!]+$/, "")
    .replace(
      /((?:交通量|流量)清零)[，,](?:表示|即)(?:实测|确实)?(?:没有车|无车)$/,
      "$1",
    )
    .replace(
      /[，,]?(?:其他|其余)(?:的|道路|路段|对象|路)?(?:不要动|不要改|别动|不变|保持不变)$/,
      "",
    );
  if (!clean) throw new Clarify("请描述你想完成的任务。");
  if (
    /不要|取消|别改|禁止|不修改|除了|除外|不动|别动|不要改|不改|保留原/.test(
      clean,
    )
  )
    unknown();
  const out: Step[] = [];
  for (const raw of clean
    .split(
      /(?:[，,。；;\n]|然后|接着|并且|同时|并|最后|再(?=显示|改|将|把|提高|降低|设置|隐藏))+/,
    )
    .filter(Boolean)) {
    const s = trim(raw);
    if (!s) continue;
    const target = (part: string) =>
      targetOf(
        p,
        part,
        out.some(
          (a) =>
            a.op === "grid" ||
            a.target ||
            ["road", "junction", "label"].includes(a.op),
        ),
      );
    let m: RegExpMatchArray | null;
    if (
      (m = s.match(
        /^(?:画|画出|绘制|生成|创建|新建|添加|做)?(?:一个|一张|个)?([一二两三四五六七八九十\d]+)横([一二两三四五六七八九十\d]+)纵(?:的)?(?:城市|示意)?(?:道路网|路网|网格|交通图)?$/,
      ))
    ) {
      out.push({ op: "grid", rows: integer(m[1]), cols: integer(m[2]) });
    } else if (
      (m = s.match(
        /^(?:画|绘制|生成|创建|新建|添加)(?:一个|个)?(?:标准|城市)?十字(?:交叉口|路口)(?:示意图)?$/,
      ))
    ) {
      out.push({ op: "grid", rows: 1, cols: 1 });
    } else if (
      (m = s.match(
        /^(东西|南北)(?:方向|向)?(?:各|每方向)([一二两三四五六七八九十\d]+)车道$/,
      ))
    ) {
      const name = m[1] === "东西" ? "横路1" : "纵路1";
      if (
        out[0]?.op !== "grid" ||
        out[0].rows !== 1 ||
        out[0].cols !== 1 ||
        p.items.some((i) => i.name === name)
      )
        unknown();
      out.push(
        { op: "direction", target: "name:" + name, value: "bidirectional" },
        { op: "lanes", target: "name:" + name, value: integer(m[2]) },
      );
    } else if (
      (m = s.match(
        /^(.+?)(?:的)?(?:颜色)?(?:改为|改成|设置为|设为|标成|标为)(红色|蓝色|绿色|橙色|#[a-f0-9]{6})$/i,
      ))
    ) {
      const colors: Record<string, string> = {
        红色: "#dc2626",
        蓝色: "#2563eb",
        绿色: "#16a34a",
        橙色: "#ea580c",
      };
      out.push({
        op: "color",
        target: target(m[1]),
        value: colors[m[2]] ?? m[2],
      });
    } else if (
      (m = s.match(
        /^(?:画|绘制|创建|新建|添加)(?:一条|一个)?(道路|路口|图层|文字)(?:名为|叫做|叫|标注)?[「“]?([\w\u4e00-\u9fff-]{1,30})[」”]?$/,
      ))
    ) {
      if (
        /车道|流量|宽度|公里|米|并|设置|修改|显示|方向|交通量|线宽/.test(m[2])
      )
        unknown();
      out.push({
        op: (
          {
            道路: "road",
            路口: "junction",
            图层: "layer",
            文字: "label",
          } as const
        )[m[1] as "道路" | "路口" | "图层" | "文字"],
        value: m[2],
      });
    } else if (
      (m = s.match(
        /^(?:切换到|设为|切换为|应用|用|使用|改成|改为)?(论文|清晰|旧版|色盲友好)(?:配色|主题|风格|样式)?$/,
      ))
    ) {
      out.push(
        m[1] === "论文" ? { op: "paper" } : { op: "palette", value: m[1] },
      );
    } else if (
      (m = s.match(/^(显示|隐藏|关闭|打开|关掉)图例$/)) ||
      (m = s.match(/^(?:把|将)?图例(?:先)?(显示|隐藏|关闭|打开|关掉)$/))
    ) {
      out.push({
        op: "legend",
        value: /隐藏|关闭|关掉/.test(m[1]) ? "隐藏" : "显示",
      });
    } else if (
      (m = s.match(
        /^(?:显示|标注|切换为|标注改为|显示所有)(?:道路)?(V\/C|饱和度|交通量|名称|路名)$/i,
      ))
    ) {
      out.push({
        op: "display",
        value: /饱和度|V\/C/i.test(m[1])
          ? "V/C"
          : m[1] === "路名"
            ? "名称"
            : m[1],
      });
    } else if (/^隐藏(?:所有|道路)?标注$/.test(s))
      out.push({ op: "display", value: "隐藏" });
    else if (
      (m = s.match(
        /^(?:把|将)?底图(不?)透明度(?:调到|设为|改成|改为)?(\d+(?:\.\d+)?)%?$/,
      ))
    ) {
      out.push({ op: "opacity", value: m[1] ? +m[2] : 100 - Number(m[2]) });
    } else if (
      (m = s.match(
        /^(?:把|将)?底图(?:保留|留|设为|调到)(\d+(?:\.\d+)?)[%％]的?(不?)透明度$/,
      ))
    ) {
      out.push({ op: "opacity", value: m[2] ? +m[1] : 100 - Number(m[1]) });
    } else if (
      /^(?:能不能|可以)?把(?:所有)?(?:没有填过|没填|未填|缺少)(?:交通量|流量)的(?:道路|路段|路)(?:都)?选出来(?:吗)?[？?]?$/.test(
        s,
      ) ||
      (m = s.match(
        /^(?:找出|查找|选中|选择|定位)(所有)?(?:还)?(未填|没有填写|没填|缺少|缺失|数据不完整|数据缺失|无法计算)(交通量|流量|V\/C)?的?(?:道路|路段)$/i,
      ))
    ) {
      out.push({
        op: "find",
        target: /交通量|流量/.test(s) ? "missing" : "incomplete",
      });
    } else if (
      (m = s.match(
        /^(?:找出|查找|选中|选择|定位)(?:所有)?(?:饱和度|V\/C)(?:超过|大于|高于|>)([\d.]+)的?(?:道路|路段)$/i,
      ))
    ) {
      out.push({ op: "find", target: "vc>" + m[1] });
    } else if (
      (m = s.match(
        /^(分析|检查|统计|查看|计算|重新计算)(.*?)(?:交通量|饱和度|V\/C|数据|路网)?$/i,
      ))
    ) {
      const part = m[2].replace(/的$/, "");
      out.push({
        op: "inspect",
        target:
          !part || part === "当前" || part === "当前工程"
            ? "all"
            : target(part),
      });
    } else if (
      (m = s.match(/^(复制|删除|选择|选中|定位)(.+)$/)) &&
      !/线宽|宽度|笔画|流量|交通量|车道|方向|容量|能力|改名|改为|设为/.test(
        m[2],
      )
    ) {
      const op = m[1] === "复制" ? "copy" : m[1] === "删除" ? "delete" : "find";
      const name = m[2];
      const strip = op === "find" && !p.items.some((i) => i.name === name);
      out.push({
        op,
        target: target(strip ? name.replace(/^一下(?=.)/, "") : name),
      });
    } else if ((m = s.match(/^(.+?)(?:交通量|流量)清零$/))) {
      out.push({ op: "volume", target: target(m[1]), value: 0 });
    } else if (
      (m = s.match(
        /^(.+?)(?:要有|设为|改成|设置为)([一二两三四五六七八九十]|\d+)条?车道$/,
      ))
    ) {
      out.push({ op: "lanes", target: target(m[1]), value: integer(m[2]) });
    } else if ((m = s.match(/^(.+?)用(\d+(?:\.\d+)?)(?:像素|px)宽的线$/i))) {
      out.push({ op: "width", target: target(m[1]), value: Number(m[2]) });
    } else if ((m = s.match(/^(.+?)每小时(多|少)(?:算|计)(\d+)辆车?$/))) {
      out.push({
        op: "volume",
        target: target(m[1]),
        mode: "add",
        value: (m[2] === "多" ? 1 : -1) * Number(m[3]),
      });
    } else if (
      (m = s.match(
        /^(.+?)(?:重命名为|改名为|改名叫|移到图层|移入图层)([\w\u4e00-\u9fff-]+)$/,
      ))
    ) {
      out.push({
        op: s.includes("图层") ? "moveLayer" : "name",
        target: target(m[1]),
        value: m[2],
      });
    } else if (
      (m = s.match(
        /^(.+?)(?:方向)?(?:设为|改为|改成|设置为)(双向|正向|反向|无方向)$/,
      ))
    ) {
      out.push({
        op: "direction",
        target: target(m[1]),
        value: (
          {
            双向: "bidirectional",
            正向: "forward",
            反向: "reverse",
            无方向: "none",
          } as Record<string, string>
        )[m[2]],
      });
    } else if (
      (m = s.match(
        /^(.*?)(道路宽度|线宽|宽度|笔画粗细|交通量|流量|单车道能力|车道总数|车道数|车道|容量|通行能力)(?:统一|都)?(提高|增加|加|减少|降低|减|调整为|设置为|设为|改成|改到|改为|调到|调为|为|变为|设成)?([+-]?\d+(?:\.\d+)?)(%|％|像素|px|条|辆\/小时|veh\/h)?$/i,
      ))
    ) {
      const op = attributes[m[2]],
        unit = m[5]?.toLowerCase(),
        relative = /^(提高|增加|加|减少|降低|减)$/.test(m[3] || "");
      const percent = unit === "%" || unit === "％";
      if (
        (percent && !relative) ||
        (unit &&
          !percent &&
          !(
            {
              width: ["px", "像素"],
              volume: ["辆/小时", "veh/h"],
              lanes: ["条"],
              capacity: ["veh/h"],
            } as Record<string, string[]>
          )[op].includes(unit)) ||
        (relative && +m[4] < 0)
      )
        throw new Clarify(
          "请明确数值和单位，例如“交通量提高 10%”或“交通量改为 600 veh/h”。",
        );
      out.push({
        op,
        target: target(m[1]),
        value: +m[4] * (/减少|降低|减/.test(m[3]) ? -1 : 1),
        ...(relative ? { mode: percent ? "percent" : "add" } : {}),
      });
    } else unknown();
  }
  if (!out.length) unknown();
  return out;
}
