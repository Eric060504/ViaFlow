# 架构决策
## 当前边界
Web 使用 React、TypeScript、Vite。apps/web 管理视口、命令和交互，packages/core 定义数据与计算，packages/project 负责文件和缓存，renderer 复用 SVG 场景输出与编辑预览。拖动过程临时更新，结束提交一次历史。纯项目数据不含 UI、凭据或运行句柄。
## 演进
- Windows 桌面优先验证 Tauri、WebView、依赖进程退出与文件关联。未通过实际打包测试前保留独立浏览器入口。
- Node 负责项目 API、模型、任务队列、SSE 和环境检测。SQLite 只索引工程、历史、任务，重型结果保留外部路径与校验。服务按需启动。
- Python 环境独立选择。插件声明版本、输入输出、单位、适用条件和权限。先实现内部插件，外部脚本显式授权隔离运行。
- 大图按基准结果增加空间索引、视口裁剪、分级绘制及 Canvas/WebGL。编辑层保留 SVG。异步任务支持取消，远程 SSH 由用户授权。
## 性能门槛
固定机器、缩放与输入后记录冷启动、打开耗时及帧时间。目标冷启动 3 秒，普通项目打开 2 秒，参数反馈 100ms，千路段编辑 60 FPS，万路段分级浏览，万车回放 30 FPS。目标不代表实测。

## 0.2 实现

按画幅长边划分 48 格建立吸附索引，长对角线单独查找，图元或图层变化时重建。以屏幕半径换算查询区域。场景和命中层复用上次渲染，拖动只绘制蓝色几何预览，松开后提交。图层列表按 40 项分段展示，筛选和全选覆盖全部匹配项。批量预览使用独立候选工程，取消不会改动历史、自动保存或导出内容。

## 0.3 路口工作区

Editor 保留画布状态和工程历史，进入 Junction 时停用画布快捷键。Junction 管理独立草稿、局部历史、所选进口与播放秒数，JunctionDiagram 只绘制示意图。应用时提交一次工程修改，随后沿用本机保存流程。切换视图不会写入中间状态。早期版本的画布 Scene 和图像导出仍使用绘图对象。

packages/core/signals.ts 统一派生流向、检查冲突、计算相位时间段、维护复制与删除关系。应用、打开及下载工程都校验已存方案。回归入口为 tests/signals.test.mjs 和 tests/phase3.mjs。

## 0.4 排版与打印

Editor 保留画布视口、选择与历史。SheetWorkspace 管理版式草稿，保存时只提交一次工程变更。packages/core/sheet.ts 校验版式并按毫米计算边界。SheetDrawing 在同一棵 SVG 中组合图框、Scene 或只读 JunctionDiagram，复用时间轴和图例分级，路口不显示选中或放行动画。以实际字体测量单元格，超宽等比缩小。

屏幕缩放限定在纸张外层。打印使用动态 @page 和独立 print 样式，隐藏界面、通知及预览变换。浏览器在本机完成字体处理、分页和 PDF 写入。没有新增运行时库或远端字体请求。打印对话框可覆盖页面设置，实际输出由浏览器和打印驱动决定。

## 0.5 模型与工具

Assistant 默认运行本地命令。ModelDialog 独立管理授权、取消、草稿与候选工程，VisionReview 处理框选和节点修正。packages/project/assistant.ts 负责接口适配、图像重编码与请求生命周期。packages/core/commands.ts 校验工具、授权范围和本机目标，packages/core/vision.ts 映射坐标并检查复核条件。确认时 Editor 对照原工程引用后一次提交。无需新运行依赖。

## 0.6 SUMO

本阶段另更新了智能编辑。apps/web/useModelSettings.tsx 管理模型选项和显式保存，packages/project/modelSettings.ts 将浏览器配置与项目数据库隔离。模型接口和请求参数由 packages/project/assistant.ts 处理。模型没有调用 SUMO 的权限。详见[配置和凭据](AI_AGENT.md)。

SumoWorkspace 隔离预览、任务与结果。packages/project/sumo.ts 读取 ZIP 与 XML 并转绘，packages/core/sumo.ts 校验标定、拓扑、车道连接、相位和发车路径。Editor 在添加图层时提交一次历史。运行参数和结果不进缓存。构建时打包示例与脚本源码，离线文件不自动启动进程。

viaflow_sumo.py 提供 CLI 与可选的同源本机页面。HTTP 检查回环 Host、Origin 和专用请求头，按 UUID 取消。浏览器卸载工作区时请求中断并忽略迟到响应。只执行固定工具与参数，输入按允许的 XML 类型重建到独立目录，不直接解压用户路径或执行源配置。服务完成后清理目录，命令行保留目录。该进程以当前用户运行，未做操作系统级沙箱，请仅运行可信的本地工程。

## 0.7 二维回放

Python 在原基准命令中按需加入 FCD 与 SaveTLSStates 记录器，仍只用标准库。packages/project/replay.ts 先读结果汇总，进入回放时再检查任务、运行输入与采集文件哈希，解析运行路网与时间戳，建立车道和受控连接映射。哈希协助发现文件混用或损坏，不能证明来源可信。packages/core/replay.ts 计算瞬时指标、时间窗和配对资格。

SumoWorkspace 保留输入草稿及刚完成的结果。Replay 用一个帧索引驱动两个 ReplayMap 与曲线，离开时停止动画帧回调并释放尺寸观察器。帧数据只在回放期间留在内存。浏览器在主线程解压、解析 XML 和渲染 SVG，适用于小型工程，未实现分块流式回放。

## 0.8 干线协调

apps/web/Coordination.tsx 管理临时输入、时距图、文献对照与复评导出。packages/core/coordination.ts 将项目中的单一同放窗口映射为连续时间输入。optimize 计算候选，review 仅用窗口和相位差做时域复评。Editor 一次提交候选，Junction 独立预览本地周期。examples/arterial.ts 生成可下载的合成四路口工程。无运行依赖变更。

packages/core/sumo.ts 将 plan.offset 写进生成任务，viaflow_sumo.py 校验后应用到静态灯控。packages/project/replay.ts 抽出静态灯控的数字 offset 和灯段时长，packages/core/replay.ts 拒绝两者混改。tests/benchmark.mjs 在求解后固定方案，独立运行四对 SUMO 样例。

## 0.9.1 路绘助手

Editor 持有会话、草稿显示和工程历史。Assistant 管理任务授权、暂停、终止、候选和提交。main 处理首页入口。core/intent 与 project/agent 分别把本机需求和外部响应交给 core/agent，复用工程校验和引用处理。ModelDialog 保留旧版工具测试和图片框选复核，useModelSettings 复用加密存储。详见 [架构与规划边界](AGENT_ARCHITECTURE.md)。
