# 路绘 ViaFlow 0.9.2.1 发布交接

2027-01-02 · [发布页](https://github.com/Eric060504/ViaFlow/releases/tag/v0.9.2.1) · 分支 agent-0.9.2 · 基线 c8dddbd · 工程格式 v4。Git 标签为 v0.9.2.1，npm 使用符合 SemVer 的 0.9.2+1。原 v0.9.2 和 main 保留。路网编辑、通行语义和 SUMO 限制沿用[原交接](HANDOFF-0.9.2.md)。

## 使用与验收

1. 下载 [ViaFlow.html](https://github.com/Eric060504/ViaFlow/releases/download/v0.9.2.1/ViaFlow.html) 和 [校园示例](../examples/campus.viaflow)，用 Edge 打开单文件，在程序内加载示例。仅运行 SUMO 时需要 [viaflow_sumo.py](../viaflow_sumo.py)。三份附件由发布流程逐项比对 SHA-256。HTML 校验值为 10E80936763BB3F8461C80B99C594F5DCFD9647ABB1B223407E14322C2DB9DBC。
2. Ctrl+K，选「仅本机」，问「从北门能开车到南门吗」得到 490 米示例路径。问「从西门到北门吗」查看禁转依据。点「定位 3 项」，问「选中的分向车道」。清空选区后再问，应提示重新选择。
3. 切到「只读问答」再查路径。先看本机结果，在授权框展开本次摘要。可以取消。只有明确授权才发送。返回有效序号时显示对应建议，越界、附言或工具调用均拦截。见[模拟回复界面](previews/map-review92.png)。
4. 该保护覆盖 askMap 识别的路径、路段及拓扑诊断。普通 reviewNetwork 仍提供自由文本，可能发生误读。自动模式下明确的事实题默认只在本机处理。建议不参与路径计算、仿真及编辑。

## 免费在线盲测

[首答与评分报告](blind92/README.md)附预先冻结的题单、每题原始请求和模型返回。合成数据共 12 组，每组九题。使用默认 Kilo Lightning 免费接口，无密钥，未测试付费模型。连续五次限流后脚本暂停，冷却后仅续跑尚未发送的三题。无重复提交。通过接口返回的模型名核对服务，未独立核实权重。

本机指定断言通过 108/108。模型选中预设最佳建议 52/108（48.1%），有效序号 95 个，其中 43 个偏题，另有 4 次拦截、8 次 HTTP 429 和 1 次 HTTP 503。固定选择第一项可中 48 题。禁转阻断 1/12，跨越 0/12。模型在 95 个有效序号中有 79 次选择第一项。

[原版首测](live92/README.md)评的是自由回答，本版评的是建议选择，不能作同口径提升率。用户看到的通行结论来自本机。模型建议仍可能偏题，程序也未覆盖所有问法。题型与候选位置绑定，尚未做随机换序对照。原目标的基础问答 90%、复杂问答 80% 尚未由本次测试证明。

## 开发与复现

只在独立 viaflow 仓库操作。读取 [AGENTS](../AGENTS.md)、[产品约定](PRODUCT.md)、[数据模型](DATA_MODEL.md) 和 [助手架构](AGENT_ARCHITECTURE.md)。[问题解析](../packages/core/questions.ts)保留 summary() 用于旧报告，线上使用 reviewSummary()。[只读请求](../packages/project/agent.ts)验证序号，[界面](../apps/web/Assistant.tsx)分别显示本机证据、联网授权和建议。新增[单测](../tests/map-review.test.mjs)与[浏览器流程](../tests/map-review.mjs)。

在独立副本中复现，构建会清空 dist，浏览器会更新截图。离线评分只读取首答并重建报告。新盲测需另建目录及新题，不覆盖已发布记录。

~~~powershell
npm ci
npm run build
npm test
npm run benchmark
npm run e2e
python -X utf8 tests/check_pdf.py
npm run history92
node tests/score-blind92.mjs
~~~

Windows、Node 24.16.0、Edge 159.0.4402.78、SUMO 与 netconvert 1.26.0。构建与 308 项单测通过。独立副本完成 SUMO 基准，显式信号 24 辆全部到达，平交、禁转、跨越各 6 辆全部到达。Edge 首组通过后副本缺 index.html，补齐入口继续第 2 至 12 组，全部通过。14 份 PDF 与 6 份 V1–V3 合成工程迁移验证通过。未覆盖其他平台和大规模真实工程。

## 0.9.3 起点

用户已要求新对话开始构建。建议先解决本轮验证最薄弱的阻断解释。在 agent-0.9.3 上给本机路径结果增加明确的原因分类，分别处理禁转、逆行、无已确认连接和资料不足，处理多处阻断时不要把第一条搜索记录当成唯一原因。让用户看到与证据一致的检查步骤和定位，无需模型猜序号。为断面缺项和车道数能否推断能力补直接答复。先用未见样本、同名与空选区、跨越、混合阻断和未知方向验证，保留可选模型及人工编辑。

这是根据盲测提出的首批工作，完整范围仍需结合[阶段计划](AGENT_DEVELOPMENT_PLAN.md)确定。原视觉建网目标已取消。保留辅助描线，暂不提前纳入 0.9.4 的调查表导入。避免在新线程提交本地已有的 tests/report92.mjs 和 docs/qwen92/。新一轮外发、付费、发布及合并需按当次授权执行。
