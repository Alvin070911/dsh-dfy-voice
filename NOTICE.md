# Third-party components and notices

`dsh-voice-studio` code is MIT. The models and inference software it can drive are **not** covered by that MIT license.

## Voice models

No voice model, RVC index, GPT checkpoint or reference audio is distributed with this repository. Each installed model remains under its publisher's license and attribution terms.

Before using or redistributing a voice model or its output:

- read the model card and license;
- keep the required attribution;
- respect non-commercial, no-derivatives or other restrictions;
- obtain any necessary permission for a person's voice, likeness or publicity rights.

## Inference backends

| Project | Use | License |
| --- | --- | --- |
| RVC-Project/Retrieval-based-Voice-Conversion-WebUI | RVC inference, HuBERT/RMVPE, UVR5 | MIT |
| GPT-SoVITS | GPT-SoVITS v5turbo TTS / api_v2 | MIT |
| RMVPE | pitch extraction | MIT |
| fairseq / faiss | HuBERT loading / retrieval index | MIT |
| Ultimate Vocal Remover | vocal separation, when provided by the local backend | MIT |
| PyTorch | inference runtime | BSD-3-Clause |
| FFmpeg / ffprobe | decode, concatenate, transcode | LGPL / GPL depending on build |
| FastAPI / Starlette / Uvicorn / Pydantic | optional HTTP backends | MIT / BSD-3-Clause |
| librosa / soundfile | resampling and audio I/O | ISC / BSD-3-Clause |
| OpenCC | Chinese G2P conversion | Apache-2.0 |
| wordsegment + NLTK | English G2P for mixed text | MIT / Apache-2.0 |
| edge-tts | dry voice for the local RVC path | GPL-3.0 |

## Edge TTS

The local RVC path uses Edge's online speech service to produce a neutral dry voice, then performs conversion locally.

- Only the text to be spoken is sent to Edge; reference audio and local files are not uploaded.
- The dry voice is temporary.
- Use a fully local backend if text must not leave the machine.
- Edge is a third-party service and its availability is not guaranteed by this plugin.

## This repository

The code in index.js, lib/, scripts/ and the UI assets is MIT. MIT covers only this plugin code, not third-party models, backends or generated audio.
