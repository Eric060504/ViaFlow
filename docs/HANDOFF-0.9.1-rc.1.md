# ViaFlow 0.9.1-rc.1 交接

2026-12-31 · 候选分支 `agent-0.9.1-rc.1` · 标签 `v0.9.1-rc.1` · 工程格式 v3

本次交付集中在用户手绘路网后的检查、定位和问答。保留自然语言编辑、手工工具和可选底图辅助。自动从图片建成路网已退出验收目标。稳定分支保留 0.8，未启动 0.9.2。

## 获取和核对

[下载单文件](https://github.com/Eric060504/ViaFlow/releases/download/v0.9.1-rc.1/ViaFlow.html) · [发布页](https://github.com/Eric060504/ViaFlow/releases/tag/v0.9.1-rc.1) · [源码](https://github.com/Eric060504/ViaFlow/tree/v0.9.1-rc.1)

用 Windows Edge 打开下载的 ViaFlow.html。文件为 577901 字节。可在下载目录运行 `Get-FileHash .\ViaFlow.html -Algorithm SHA256`，预期结果为 `EE26211DDFB89F857D0D12BE07C95F615EE14DA00690FE855EC6B48F32D87539`。

1. 打开「滨江片区交通量调查」示例，按 Ctrl+K，点「检查路网」。示例中 7 条道路可算 V/C，其中 3 条达到或超过 1。点「中山路」定位，查看 4630 ÷ (2 × 1800) ≈ 1.29。[示例截图](previews/network-review.png)
2. 输入「哪条路的饱和度最高」「哪些道路缺数据」。在自己的工程中选中路口后问「这个路口附近有哪些路」。隐藏与锁定对象不参与，零值与未填写分开。
3. 选「只读问答」并提问，核对服务、范围及摘要后决定是否授权。单轮最多一次，不带图片、历史对话或编辑工具。试用服务可能记录输入，勿提交敏感资料。「仅本机」只用程序规则，不需要部署模型。[实际在线回答](previews/network-online.png)
4. 编辑时切回「自动」。复杂任务先检查预览再应用，Ctrl+Z 撤销，Ctrl+S 下载工程。离线文件与开发服务器的浏览器存储相互独立，换版本前保存工程。

## 维护入口

|任务|主要文件|核对重点|
|---|---|---|
|路网检查|[network.ts](../packages/core/network.ts)、[model.ts](../packages/core/model.ts)|统一使用 ratio。计算前检查数据完整性，路口与道路图面邻近容差为 10 px。|
|问答、授权与编辑|[Assistant.tsx](../apps/web/Assistant.tsx)、[请求处理](../packages/project/agent.ts)、[编辑引擎](../packages/core/agent.ts)|只读模式拒绝工具与计划，授权前可核对摘要，最多列 80 个对象。手动修改使旧任务失效。|
|底图辅助|[ModelDialog.tsx](../apps/web/ModelDialog.tsx)、[配色描线](../packages/core/map-trace.ts)|图片单独授权，草稿需核对并确认。|
|回归与标准|[问答单测](../tests/network.test.mjs)、[浏览器](../tests/phase91.mjs)、[验收标准](AGENT_ACCEPTANCE.md)|对比问答前后保存包内的 project.json。重新打开时会分配新的项目 ID。|

## 复现

在独立仓库根目录执行。使用 Node 24.16.0、npm 11.13.0、Edge 159、SUMO 1.26.0。依赖及本机测试配置见 [README](../README.md)。构建会清空 dist，PDF 校验应紧跟浏览器回归。

```powershell
npm ci
npm run build
npm test
npm run benchmark
npm run e2e
python -X utf8 tests/check_pdf.py
```

类型检查、构建、187 项单测、10 组 Edge 流程、SUMO 基准和 14 份 PDF 检查通过。Vite 提示主脚本 529.13 kB。按需另行授权 `node tests/network-live.mjs --free` 和 `node tests/network-browser-live.mjs --free`，分别发送三道合成题和一次临时浏览器手绘选区提问。普通回归无需在线模型。不要在仓库、报告或命令行中写入真实密钥。

## 尚需关注

- V/C 是基于录入参数的比值，不能证明现场拥堵。几何邻近不能证明连通性、平交或转向许可。方案关联与图面疑点分开显示。
- 免费模型曾混淆零值和缺失、列出无关道路，修订后同三题关键事实正确。样本经过多轮调试，其他表述仍需核对。本次候选发布不代表模型独立验收完成。
- 尚未验证其他平台及大规模真实调查工程。延续 0.9.1 时可先扩充独立问答题，覆盖重名、跨图层、选区追问与数据不足。下一阶段须另行确认。

[完整运行记录](VERIFICATION.md) · [历史文字与四图对比](live91/README.md) · [产品定位](PRODUCT.md) · [阶段范围](AGENT_DEVELOPMENT_PLAN.md)
