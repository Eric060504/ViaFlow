# 智能编辑协议 · 0.6

Ctrl+K 回车走本地解析。「自选模型与底图识别」提供四个选项。打开、切换、保存和核对内容都不会调用模型。

|选项|地址与模型|使用条件|
|---|---|---|
|默认免费在线|https://ai-gateway.kilo.ai/api/v1/chat/completions · `nvidia/nemotron-3.5-lightning:free`|[开放模型 OpenMDW 1.1](https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Lightning-30B-A3B-BF16)，[Kilo 匿名免费通道](https://kilo.ai/docs/gateway/authentication)，仅文字，关闭推理，输出上限 256 token。请勿提交敏感信息。|
|DeepSeek Flash|https://api.deepseek.com/chat/completions · `deepseek-flash`|[官方接口](https://api-docs.deepseek.com/)，使用个人 API Key，按用量计费。关闭思考并指定 JSON 对象。|
|自定义|完整 [OpenAI 兼容](https://platform.openai.com/docs/api-reference/chat/create)地址和模型名|可接入云端或回环地址的自部署服务。|
|Ollama|默认 http://127.0.0.1:11434/api/chat|填写已部署的模型名，参考 [Chat](https://docs.ollama.com/api/chat) 和 [Vision](https://docs.ollama.com/capabilities/vision)。|

图片能力由用户确认，变更模型或地址需重新确认。每次显式发送只请求一次，超时 30 秒，不重试，不自动跟随重定向。遇到限流或认证失败可手动更换服务，不会转发至其他模型。服务须支持非流式返回及浏览器跨域。仅接受文本内容中的单个 JSON，不解析 Markdown、工具调用、代码或链接，拒绝超过 128 KiB 的响应。

## 文字

模型仅接收指令、范围类型和工具规则。目标由本机锁定为可编辑道路 ID 列表，跳过隐藏和锁定。实际执行前重新核对权限和目标。仅接受 op、scope 及必要的 value，不接收目标 ID 或任意属性。返回示例为 `{"scope":"selected","op":"width","value":8}`。

|允许范围|操作|value|
|---|---|---|
|selected 选中道路、all 全部可编辑道路|width、volume|0.1–100 px、0–10⁷ veh/h。须与原指令中的唯一数值相等|
|同上|missing、incomplete|省略。分别查缺失交通量、无法计算 V/C|
|view 全图显示|opacity、label|不透明度 0–100 或名称、交通量、V/C、隐藏之一|
|view 全图显示|paper|省略。论文配色、灰度底图、不透明度 46%、显示图例|

查找须确认后才选择结果。修改在本机生成候选工程，预览显示范围、对象和变更，确认时进入一次工程历史。模型无法调用导出、删除、脚本或网络工具。

## 图像

只取底图，按画幅映射裁切，长边最多 1600 px，重新编码为 PNG。核对实际发送图像并勾选授权。OpenAI 兼容模式发送 image_url 数据 URL，Ollama 使用 images 数组中的 Base64。两种请求均不提交图层、项目名、图元、原图文件元数据或选区原点。

示例响应为 `{"items":[{"kind":"road","points":[[0.1,0.5],[0.9,0.5]],"confidence":0.86},{"kind":"junction","points":[[0.5,0.5]],"confidence":null}]}`。每次最多 40 项，路口 1 个点，道路 2–32 个点。坐标从裁切图左上角起向右、向下归一化到 [0,1]，由本机换算回画幅。模型不得指定名称、图层、属性或流量。置信度低于 0.8 或缺失时，需逐项复核或移除。可在预览中返回草稿继续修改。未应用草稿仅在窗口中有效。

## 配置和凭据

仅在用户点击「保存并设为默认」时，才把该项配置写入独立 IndexedDB（viaflow-models-v1）。每项独立保存，默认选择单独记录。管理配置中密钥框留空会沿用原密钥，输入新密钥再保存可替换。「清除配置」删除该项，包括其密钥。删除首选项后默认回到免费模型。未保存的密钥随窗口关闭、切换接口、模型名或地址而清空。

仅在浏览器中用 Web Crypto 的 AES-GCM 加密 API Key。每次保存密钥时生成新的、[不可导出的 CryptoKey](https://developer.mozilla.org/en-US/docs/Web/API/CryptoKey/extractable) 和随机 IV，附加认证数据绑定配置项、协议、完整地址和模型名。密文和加密用的 CryptoKey 同存于浏览器，拥有此浏览器配置访问权的人或同源脚本仍可能调用密钥。只在可信个人设备和可信版本上保存。存储不可用时可临时填写。文件页、Vite 和 Python 本机页面的存储可能不同。

密钥只用于请求头认证，不回填密码框。拒绝含用户名、密码、查询或片段的地址。配置、凭据、未确认草稿不进入工程或项目缓存。服务报错使用本机提示，不回显响应正文。取消、离开项目和切换项目时中止请求并忽略过期响应。服务端留存和费用受提供方规则约束。

## 长期约定

优先本地有限指令。可选模型只将文字翻译为白名单命令，检查参数，显示预览，再由用户应用。永不执行模型给出的代码或外部链接。说明发送内容，关闭模型仍能工作。密钥不进入项目、快照或日志。
长期工具协议包含操作名、目标 ID、参数、变更预览、撤销和审计。图像识别输出草稿和不确定项。知识库引用原页，无法核对时标明缺口。按项目隔离记忆。
Agent 在限定副本中规划、执行、校验并有限迭代。模型次数、CPU、仿真轮次与时长设上限。普通模式只调用工具，研究脚本需隔离，开发模式修改指定工程需单独授权。
