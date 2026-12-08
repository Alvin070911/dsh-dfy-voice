# dsh-dfy-voice

把 **yu1大肥鱼** 的声音接进 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)：

- **RVC 模式**：Edge TTS 出干声 → YuVoice Studio 转成 yu01，40 kHz，快，适合日常短句。
- **GPT 模式**：GPT-SoVITS v5turbo 直接合成，48 kHz，质量优先，CPU 慢。
- **纯变声**：把本地音频转成 yu01。
- **翻唱**：UVR5 分出人声/伴奏 → RVC 换声 → ffmpeg 混音，输出成品、伴奏、原人声和换声人声。
- **多音色**：默认 yu01 / yu01-gpt，也可以注册自己的 RVC 或 GPT 音色。
- **界面**：DSH 左侧栏「更多」下面直接多出「大肥鱼语音」「翻唱（分离 + 混音）」「当前进度」三行；生成任务在后台跑，进度窗口可随时关。

> 这是一个 Windows + CPU 的本地插件。模型权重不在仓库里，需要自己准备；使用前请阅读下面的许可证和署名要求。

---

## 环境要求

| 依赖 | 说明 |
| --- | --- |
| Windows 10/11 | 目前只做了 Windows 路径和 PowerShell 脚本 |
| Node.js 20+ | DSH 自带 Node 也可以 |
| YuVoice Studio 1.3.0 | RVC 和 UVR5 后端，默认 127.0.0.1:7801 |
| GPT-SoVITS | GPT 模式需要 v5turbo 底座和 LoRA，默认 127.0.0.1:9880 |
| Python 3.10/3.11 | 由 setup.ps1 准备 Edge TTS 与 GPT 依赖 |
| ffmpeg | Studio 自带 rvc/ffmpeg.exe，也可以单独指定 |
| 内存 | 16 GB 起步；CPU 模式不要和大型游戏/渲染同时跑 |

---

## 快速开始

### 1. 克隆并准备模型

~~~powershell
git clone https://github.com/Alvin070911/dsh-dfy-voice.git
cd dsh-dfy-voice
~~~

把 YuVoice Studio 解压到例如 C:/YuVoice-Studio-1.3.0-win64，把 GPT-SoVITS 放在例如 C:/GPT-SoVITS。

模型权重（yu_kaiyuan3-e15.ckpt、yu_kaiyuan3_e5_s690_l32.pth、参考音频等）**不随仓库分发**。来源：

- https://modelscope.cn/models/seed200/MYSIR_DFY_YU1
- 声音：yu1大肥鱼 by @铭言sir，CC BY-NC-SA 4.0

### 2. 写配置

创建 ~/.dsh/dfy-voice/config.json，至少覆盖这些路径：

~~~json
{
  "rvc": {
    "studioRoot": "C:/YuVoice-Studio-1.3.0-win64"
  },
  "gpt": {
    "root": "C:/GPT-SoVITS"
  },
  "ffmpeg": "C:/YuVoice-Studio-1.3.0-win64/rvc/ffmpeg.exe",
  "allowedInputRoots": [
    "C:/Music",
    "~/.dsh/dfy-voice"
  ]
}
~~~

allowedInputRoots 是 convert / cover 允许读取的目录；歌曲放在哪，就把哪个目录加进去。路径可以用 / 或 ~。

### 3. 安装依赖

~~~powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1
~~~

默认只检查、不下载大文件；缺什么会列出来。确认要联网补依赖时加 -AcceptDownload。它还会做一次 /tts 自检。

### 4. 挂进 DSH profile

~~~powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install.ps1 -Apply -RunInstall
~~~

脚本会把插件目录以 link: 形式加进 DSH profile，并把 dsh-dfy-voice 加进 dsh.profile.bundles。装完需要**完整重启 DSH**。

也可以不用脚本：在 Plugin Manager 里选择本地目录安装，然后重启。

---

## 界面

完整重启后，左侧栏「更多」这一行下面会直接出现：

~~~text
插件
自动化任务
更多
大肥鱼语音
翻唱（分离 + 混音）
当前进度
工作区
~~~

### 大肥鱼语音

点「大肥鱼语音」打开生成窗口：

| 选项 | 说明 |
| --- | --- |
| 模式 | RVC 快 / GPT 质量优先 |
| 音色 | 从注册表读取，默认 yu01 或 yu01-gpt |
| 文字 | 1–2000 字，长文本自动分段 |
| 变调 / 语速 / 格式 | -24..24 半音 / 0.5..2.0 / WAV 或 MP3 192k |
| 跳过缓存 | 强制重新生成 |

窗口固定显示输出目录，生成后显示路径、时长、采样率、耗时，并提供试听和「在文件夹中显示」。

### 翻唱（分离 + 混音）

1. 选源音频，或直接在「或直接填本机路径」里粘贴本机音频路径（整首大文件推荐，省掉浏览器上传）。
2. 选音色、变调、成品格式、UVR 模型。
3. 点「开始翻唱」。

任务会走：

| 步骤 | 做什么 |
| --- | --- |
| 伴奏分离 | UVR5 默认 HP2_all_vocals，输出 vocals / instrumental |
| 人声换音色 | RVC 把原人声转成 yu01 |
| 混音 | ffmpeg 合成 44.1 kHz 立体声成品，可选 MP3 192k |

翻唱是后台任务：提交后窗口自动关闭，任务继续跑；可以随时打开「当前进度」看阶段、百分比和已用时间。整首 3–4 分钟在 CPU 上大概 10–30 分钟，首次还要加模型加载时间。

### 当前进度

点侧栏「当前进度」打开任务列表，每秒刷新。每个任务显示：

- 类型：语音合成 / 翻唱
- 内容：文字预览或源音频文件名
- 阶段：准备引擎、Edge 干声、RVC 换声、UVR 分离、混音等
- 进度百分比
- 开始时间、已用时间、完成时间
- 完成后的输出路径和「在文件夹中显示」

进度窗口可以关闭，任务不会中断；再次打开还能看到（完成后保留约 1 小时）。

---

## 图标

插件 UI 使用 31 个自绘线性 SVG 图标，源文件在 assets/icons/（每个 ID 一个 .svg，另有 preview.png、icons.css、icons.js）。客户端里内联了同一套图标，所以运行时不需要额外请求图片。

- 侧栏：鱼 + 声波（大肥鱼语音）、音符 + 分离条（翻唱）
- 弹窗：关闭、模式、音色、文字、变调、语速、格式、缓存、生成、上传、路径、UVR、三阶段、成功/错误、试听、文件夹、重做
- 规格：24×24 viewBox，线宽 1.6，`currentColor`，按 20/16/14 缩放

## 工具参数

DSH 里的工具名是 dfy_voice：

| action | 用途 |
| --- | --- |
| synthesize | 文字转语音；text 必填，mode=rvc/gpt |
| convert | 本地音频纯变声；audioPath 必填 |
| cover | 翻唱：UVR 分离 → RVC → 混音；audioPath 必填 |
| voices | 列出音色 |
| status | 查看引擎/队列 |
| register_voice | 注册 RVC/GPT 音色 |
| prepare_reference | 给 RVC 音色生成 GPT 参考音频 |

常用示例：

~~~json
{
  "action": "synthesize",
  "text": "你好，我是大肥鱼。",
  "mode": "rvc"
}
~~~

~~~json
{
  "action": "cover",
  "audioPath": "C:/Music/song.flac",
  "voice": "yu01",
  "pitch": 0,
  "format": "wav"
}
~~~

---

## 输出与缓存

- 输出：~/.dsh/dfy-voice/out
- 缓存：~/.dsh/dfy-voice/cache
- 日志：~/.dsh/dfy-voice/logs
- 音色注册表：~/.dsh/dfy-voice/voices.json
- 上传临时文件：~/.dsh/dfy-voice/uploads

cover 会先转 192k MP3 再交给 Studio，避开 Studio 的 128 MB 上传上限；RVC 整首转换使用 node:http 直连，避免 Node fetch 的 5 分钟响应头超时。

---

## 性能参考

16 GB / CPU 实测：

| 任务 | 耗时 |
| --- | --- |
| RVC 短句，冷启动 | 约 20 秒 |
| RVC 348 字 | 约 84 秒 |
| GPT 短句，冷启动 | 约 28 秒 |
| GPT 348 字 | 约 303 秒 |
| 翻唱 10 秒副歌片段 | 约 95 秒（含冷启动） |
| 翻唱 4 分钟整首 | 约 10–30 分钟 |

不承诺实时。机器忙、首次加载、整首翻唱都会更慢。

---

## 测试

~~~powershell
node scripts/check.mjs
node --test test/*.test.js
~~~

默认 135 条测试，其中 8 条集成测试需要 DFY_INTEGRATION=1 才会启动模型。

---

## 目录

~~~text
index.js              # DSH host 插件，注册 dfy_voice
lib/client.js         # 左侧栏「更多」下面的两行 + 弹窗
lib/routes.js         # UI 用的本地 HTTP 路由 + 异步翻唱任务
lib/cover.js          # UVR5 分离、任务轮询、下载输出、混音
lib/orchestrator.js   # 单并发队列 + action 分发
lib/services.js       # Studio/GPT sidecar 生命周期
lib/rvc.js            # Studio HTTP 客户端（含长任务 node:http）
lib/gpt.js            # GPT-SoVITS HTTP 客户端
lib/voices.js         # voices.json 多音色
lib/config.js         # 默认配置 / 用户覆盖
scripts/setup.ps1     # 依赖与模型自检
scripts/install.ps1   # 挂进 DSH profile
test/                 # node:test
~~~

---

## 许可证与署名

- 本仓库代码：MIT，见 LICENSE。
- 声音模型 yu1大肥鱼：by @铭言sir，**CC BY-NC-SA 4.0**，禁止商业使用；转载/二创请保留署名并以相同方式共享。
- 模型权重不随仓库分发；请从模型发布页获取并遵守其许可证。
- 本项目与 DeepSeek、YuVoice Studio、GPT-SoVITS、ModelScope 无隶属关系。

## 隐私

- 输出音频只写本机。
- RVC 模式的 Edge 干声会让文字发到微软；GPT 模式全程本机。
- 翻唱的 UVR 和 RVC 都在本机跑；界面不会自动上传音频。
