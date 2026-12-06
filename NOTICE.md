# 第三方组件与致谢

`dsh-dfy-voice` 本身是 MIT，但**它驱动的模型和软件不是**。这一页说明每个部分的来源与许可。

## 1. 声音模型与官方发行版（CC BY-NC-SA 4.0）

| 内容 | 许可 | 作者 / 来源 |
| --- | --- | --- |
| `yu1大肥鱼` 声音模型：`yu01.pth`、`yu01_added_IVF902_Flat_nprobe_4_yu01_v2.index` | CC BY-NC-SA 4.0 | @铭言sir · [ModelScope seed200/MYSIR_DFY_YU1](https://modelscope.cn/models/seed200/MYSIR_DFY_YU1) |
| GPT 权重 `yu_kaiyuan3-e15.ckpt`、SoVITS LoRA `yu_kaiyuan3_e5_s690_l32.pth` | 同上 | 同上 |
| YuVoice Studio 1.3.0 的原创代码、界面、文档 | CC BY-NC-SA 4.0 | 同上 |

**CC BY-NC-SA 4.0 的要求：**

- **署名**：使用模型、发布输出时保留作者 @铭言sir 与来源链接；
- **非商业**：不得用于商业目的。要商用必须取得作者书面授权，本插件不提供绕过手段；
- **相同方式共享**：基于模型做的衍生作品要以同一许可发布。

`YuVoice-Studio-1.3.0-win64/LICENSE` 与 `NOTICE` 是这条许可的原始文本，请一并保留。

## 2. 推理后端

| 项目 | 用途 | 许可 |
| --- | --- | --- |
| [RVC-Project/Retrieval-based-Voice-Conversion-WebUI](https://github.com/RVC-Project/Retrieval-based-Voice-Conversion-WebUI) | RVC 推理内核、hubert / rmvpe、uvr5 | MIT |
| [GPT-SoVITS](https://github.com/RVC-Boss/GPT-SoVITS) | GPT-SoVITS v5turbo TTS / api_v2 | MIT（Copyright (c) 2024 RVC-Boss） |
| [RMVPE](https://github.com/Dream-High/RMVPE) | 音高提取 | MIT |
| [fairseq](https://github.com/facebookresearch/fairseq) / [faiss](https://github.com/facebookresearch/faiss) | HuBERT 加载 / 检索索引 | MIT |
| [Ultimate Vocal Remover](https://github.com/Anjok07/ultimatevocalremovergui) | 人声分离（仅 Studio 自带） | MIT |
| PyTorch | 推理运行时 | BSD-3-Clause |
| FFmpeg / ffprobe | 解码、拼接、转码 | LGPL / GPL（取决于构建） |
| FastAPI / Starlette / Uvicorn / Pydantic | HTTP 服务 | MIT / BSD-3-Clause |
| librosa / soundfile | 重采样、音频读写 | ISC / BSD-3-Clause |
| [OpenCC](https://github.com/BYVoid/OpenCC) | 中文 G2P 的繁简转换（GPT 模式硬依赖） | Apache-2.0 |
| [wordsegment](https://github.com/grantjenks/python-wordsegment) + [NLTK](https://www.nltk.org/) cmudict / averaged_perceptron_tagger | 中英混排时的英文 G2P（GPT 模式） | MIT / Apache-2.0 |
| [edge-tts](https://github.com/rany2/edge-tts) | RVC 模式的干声来源（调用微软 Edge 朗读服务） | GPL-3.0 |

## 3. 关于 Edge TTS

`rvc` 模式先用 Edge 的在线朗读服务生成中性干声，再在**本机**做 RVC 转换。

- 送到 Edge 的只有**待朗读的文字**，不会上传参考音频或任何本地文件；
- 干声是临时的，合成结束后可以删除；
- 如果你不能接受文字出网，请改用 `gpt` 模式（全程本机）；
- Edge TTS 属于第三方服务，其可用性不由本插件保证。

## 4. 本插件

`plugin/dsh-dfy-voice` 的代码（`index.js`、`lib/`、`scripts/`、`test/`）采用 MIT。
MIT 只覆盖本插件的代码，**不覆盖**上面列出的模型、Studio 发行版与其自带组件。
