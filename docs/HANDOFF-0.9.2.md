# 路绘 ViaFlow 0.9.2 发布与开发交接

2026-12-31 · agent-0.9.2 · 基线 e7b2797 · 工程格式 v4 · [发布页](https://github.com/Eric060504/ViaFlow/releases/tag/v0.9.2)

双击仓库根目录的 [ViaFlow.html](../ViaFlow.html)，打开 [校园示例](../examples/campus.viaflow)。示例中的方向、交通量、标尺和转向均为演示数据。无需登录、密钥或模型。旧工程另存后请保留原文件。

## 接手时先确认版本

**0.9.2 已正式发布。** 发布时 GitHub 最新版本为 [v0.9.2](https://github.com/Eric060504/ViaFlow/releases/tag/v0.9.2)，发布时标签与开发分支 `agent-0.9.2` 均指向 [45b9cf9](https://github.com/Eric060504/ViaFlow/commit/45b9cf94229045841db7e8f222e343e26dff218f)。`main` 保留 0.8（`b651f6f`），旧标签 `v0.9.1-rc.1` 保留在 `e7b2797`。交接文档随后在开发分支更新，复现发布版时以标签为准。

免费在线模型未达到原定正确率。用户知悉首测问题后授权直接发布，保留本机计算与用户自配模型入口。发布不代表在线问答通过验收。未启用付费模型，未开始 0.9.3。

|发布附件|用途|字节数|
|---|---|---:|
|[ViaFlow.html](https://github.com/Eric060504/ViaFlow/releases/download/v0.9.2/ViaFlow.html)|离线主程序，下载后用 Edge 打开|605159|
|[campus.viaflow](https://github.com/Eric060504/ViaFlow/releases/download/v0.9.2/campus.viaflow)|在主程序内打开，用于复核路径和禁转|1326|
|[viaflow_sumo.py](https://github.com/Eric060504/ViaFlow/releases/download/v0.9.2/viaflow_sumo.py)|仅在本机实际运行 SUMO 时需要|19624|

发布时已核对三份附件的 SHA-256。主程序校验值为 `7F0BB798450302FAD68A48CB4EAE3F9F541F50E099BA9E8B51048284C5A72822`。在下载目录运行 `Get-FileHash .\ViaFlow.html` 可复核。

## 五分钟验收

1. 按 Ctrl+K，问「从北门能开车到南门吗」。沿北门支路左转进入校园大道，再右转进入南门支路。示例的三段折线长 260、440、280 px，标尺 0.5 米/px，全程 490 米。问「从西门到北门吗」可查到校园大道向北门支路的禁转。点定位选择相关道路。
2. 输入「路网诊断」查断面缺项和独立子网。示例中北门支路交通量为零，南门支路交通量未填。高架路与校园大道跨越，属于独立分量。提示只说明当前可编辑范围，请对照现场复核。
3. 选中校园大道，展开「连接与通行」，选择第 1 段，在终点解除转入北门支路的禁令，预览并应用。重问西门到北门，再用 Ctrl+Z 撤销。Ctrl+S 下载副本。图面箭头与实际通行方向分开，设定分段方向后按分段绘制箭头。
4. 从空白工程画折线，选中一条道路，在「连接与通行」选择交点或距离 10 px 内的端点，确认连接、跨越或暂不连接。接入会拆分道路，移动共用节点会预览联动范围。连接允许方向相容的非掉头转向，请明确禁止不允许的转向。为起点和终点命名后才能按名称查路径，路口图标和方案关联不产生连接。
5. 在自动或仅本机模式下试「拆分校园大道第2段」「将校园大道第1段改成反向单行」「将高架路和校园大道连接」。逐项核对后应用或取消。选区也可问「选中的分向车道」「它的路段详情」「改成单行后哪些路段会受影响」。后者列出直接相接范围，不估算绕行流量。只读问答不会执行这些编辑。在线解释单独核对摘要并授权。

[校园路径](previews/campus92.png) · [连接面板](previews/links92.png) · [路网诊断](previews/diagnose92.png)

## 开发入口与数据约束

只在独立的 `viaflow` 仓库操作。上级目录是用户原项目，不在本次交接范围。先读 [开发约定](../AGENTS.md)、[产品约定](PRODUCT.md)、[0.9.2 计划](PLAN-0.9.2.md) 和 [数据模型](DATA_MODEL.md)。保持画布优先，连接操作从选中道路的属性进入。

|任务|主要入口|接手时重点核对|
|---|---|---|
|工程打开与恢复|[files.ts](../packages/project/files.ts)、[model.ts](../packages/core/model.ts)、[main.tsx](../apps/web/main.tsx)|手动打开创建工程副本，图元 ID 保持稳定。旧 JSON 原载荷在 `legacy`，旧方案、图纸和 SUMO 原件分别保留。打开失败不能覆盖当前工程。|
|道路、路段和节点|[topology.ts](../packages/core/topology.ts)、[links.ts](../packages/core/links.ts)|控制点与交通节点分开。旧路默认方向待确认。断面流量不拆分、不复制到反向，零值和未填分开，V/C 统一调用 `ratio`。|
|预览与撤销|[Connections.tsx](../apps/web/Connections.tsx)、[Editor.tsx](../apps/web/Editor.tsx)|检查共用节点、禁转引用与隐藏锁定对象。预览取消不改工程，应用只写一条历史。|
|查询与诊断|[questions.ts](../packages/core/questions.ts)、[routes.ts](../packages/core/routes.ts)、[network.ts](../packages/core/network.ts)|先核对本机结论、依据、定位对象，再检查模型原答。图面邻近、方案关联和已确认连接不可混用。|
|助手与授权|[Assistant.tsx](../apps/web/Assistant.tsx)、[agent.ts](../packages/project/agent.ts)、[modelSettings.ts](../packages/project/modelSettings.ts)|只读请求不带编辑工具。工程变化后丢弃旧任务。联网、图片和付费使用按当次授权执行，不使用历史对话密钥。|
|仿真与回放|[sumo.ts](../packages/core/sumo.ts)、[viaflow_sumo.py](../viaflow_sumo.py)、[benchmark.mjs](../tests/benchmark.mjs)|显式路网按节点 ID、分向车道及禁转生成。检查实际生成的连接和信号映射，原件、任务及结果快照独立。|

## 发布前验证与复现

发布前使用 Node.js 24.16.0、Windows Edge 159.0.4402.78、SUMO 和 netconvert 1.26.0。完整回归还需 npm、Python 3.10+、PyMuPDF，SUMO 和 netconvert 需在 PATH 中。以下命令用于独立测试副本。构建会清空 dist 并更新单文件，浏览器测试会写入截图，PDF 检查必须在下次构建前完成。

```powershell
# 在仓库的上一级目录执行，已在仓库根目录时跳过此行
Set-Location -LiteralPath '.\viaflow'
git status -sb
git rev-parse HEAD
git rev-parse 'v0.9.2^{}'
npm ci
npm run build
npm test
npm run benchmark
npm run e2e
python -X utf8 tests/check_pdf.py
npm run history92
```

- 类型检查和构建通过。305 项单测、11 组 Edge 流程、14 份 PDF 校验通过。另有 6 份 V1–V3 ZIP 和旧 JSON 合成样本完成打开、另存 v4、重开及字段比对。
- 三横四纵确认 12 处平交后为 7 路 31 段，接支路后为 8 路 33 段。20 种损坏结构均被拒绝，真实路网综合诊断检出率是否达到 95% 仍未验证。
- SUMO 的平交、禁转、跨越样本各有 8 条有向边，外部节点分别为 5、5、6 个。路径 `E1 → E3r` 仅平交可用。三个直行任务各 6 辆全部到达，显式四臂信号任务 24 辆全部到达。详见[验证记录](VERIFICATION.md)。

## 在线问答首测与待查问题

[离线测试](../tests/topology.test.mjs)中，全反向场景有两项标准答案写反，修正后本机程序通过 108 题。下表单独统计 Kilo AI 免费模型 `nvidia/nemotron-3.5-lightning:free` 读取本机摘要后的首次回答。

|题型|全部首测|仅有效回答|答错或不完整|服务未返回答案|原目标|
|---|---:|---:|---:|---:|---:|
|基础事实|13/36（36.11%）|13/32（40.63%）|19|4|≥90%|
|复杂关系|25/72（34.72%）|25/62（40.32%）|37|10|≥80%|

108 次请求中，94 次收到答案，5 次 HTTP 503，9 次 HTTP 429。按问题和摘要去重共 43 种输入，其中 14 种出现过正确和错误两种回答。不能把全部问题归因于模型能力，摘要中的端点表达、提示词和回复校验也值得核对。未测试 DeepSeek 或其他付费模型。

**排查顺序**　先打开[逐题判分报告](live92/README.md)，对照 [R11-1 禁转误判](live92/first/R11-1.json)、[R08-2 虚构东门](live92/first/R08-2.json) 和 [F11-3 虚构交通量](live92/first/F11-3.json)。检查 `askMap` 输出、实际发送的摘要和模型原答，区分本机计算、信息遗漏与模型解读错误。优先核对模型是否把不可达解释为可达。上述排查建议尚未实施。

- 离线复核可运行 `node tests/report92.mjs`，使用[题库](../tests/cases92.mjs)、[首答记录](live92/first/)和[判分表](live92/grades.json)重建报告，不调用模型。重建会覆盖报告文件。
- [在线脚本](../tests/live92.mjs)会跳过已有记录。后续如获授权做新一轮盲测，应使用独立输出目录和未参与调试的题目，保留本轮原答、计分口径和服务失败记录。不要覆盖首测或把重试算作首次成功。

## 范围与限制

- 路径按路段数广度优先查找，不按路程或时间最短。方向未知、未确认交点、隐藏锁定范围或曲线可能使否定结论退回资料不足。已应用信号方案单独核对，不作为问答的转向授权。路径与诊断定位到道路图元，局部段用坐标区分。
- 平滑线保留原样，需转为折线后才能自动查交点。合并限同一道路属性一致的相邻段。同一对道路多处交叉的混合关系、复杂立交层级和车道级路径不支持。分向车道按数量与索引表达。复制道路作为独立图元，需重新确认通行关系。
- SUMO 生成支持已明确的方向、分向车道和禁转。信号进口引用多段道路等歧义会阻止生成。无路网记录时旧任务的重合端点和默认正向假设只用于用户核对的仿真。运行记录与源包不回写。
- 已在 Windows Edge 测试。另用免费在线模型做了[108 题首测](live92/README.md)，问答未达目标，不能用模型解释代替本机计算结果。本版保留可选的在线解释和自配模型功能，未测试付费模型、其他平台或大规模真实调查工程。

[工程格式](DATA_MODEL.md) · [转换规则](SUMO.md) · [实测记录](VERIFICATION.md) · [计划](PLAN-0.9.2.md)
