# dsh-voice-studio

A multi-provider voice toolkit for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness):

- Local text-to-speech through configurable RVC / GPT-SoVITS-style backends, with zh / en / ja text language selection.
- Voice conversion from a dry vocal.
- Cover workflow: accompaniment separation → vocal conversion → mix.
- Optional remote HTTP voice service for speech, conversion and score singing.
- Multi-voice registry, background jobs, progress monitoring and a small in-app UI.
- No voice model files are included; voices are configured per installation.

---

## What it does

| Workflow | Description |
| --- | --- |
| Speech | Text → configured local or remote voice |
| Conversion | Dry vocal / speech → configured voice |
| Cover | Song → UVR5 separation → voice conversion → ffmpeg mix |
| Score singing | MIDI / ABC melody + lyrics → remote voice service (optional) |
| Jobs | Long tasks run in the background and remain visible in Current Progress |

The UI adds entries below the left-sidebar More button:

~~~text
More
Voice
Cover
Current Progress
Remote Service
~~~

The generation dialogs close immediately after submitting a job. The job keeps running; Current Progress shows stage, percentage, start time, elapsed time, finish time and output path.

---

## Requirements

| Component | Notes |
| --- | --- |
| Windows 10/11 | PowerShell scripts and Windows paths |
| Node.js 20+ | DSH bundled Node also works |
| YuVoice Studio | Local RVC + UVR5 backend; configure its root |
| GPT-SoVITS | Optional local GPT backend |
| ffmpeg | Usually shipped with YuVoice Studio |
| Python 3.10/3.11 | Edge TTS and GPT dependencies |
| 16 GB RAM | CPU inference; do not run heavy GPU work at the same time |
| Remote voice service | Optional HTTP service for speech / conversion / score singing |

Voice models, RVC indexes, GPT checkpoints and reference audio are **not distributed with this repository**. Install them according to their own model cards and licenses.

---

## Install

~~~powershell
git clone https://github.com/Alvin070911/dsh-voice-studio.git
cd dsh-voice-studio
powershell -ExecutionPolicy Bypass -File .\scripts\install.ps1 -Apply -RunInstall
~~~

Install/point the plugin at your own RVC/GPT-SoVITS backends and model files first; this repository does not download or bundle voice models. The install script only links the plugin into the DSH profile.

The install script links the local plugin directory into the DSH profile and adds it to bundle discovery. Restart DSH after installation.

Configuration lives at ~/.dsh/voice-studio/config.json.

Minimal example:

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
    "~/.dsh/voice-studio"
  ]
}
~~~

Configure at least one voice in ~/.dsh/voice-studio/voices.json or add a remote voice service profile.

---

## Remote voice service

The optional remote provider talks to an async HTTP service. It is generic: the voice ID and available styles come from the service, not from this repository.

~~~json
{
  "remote": {
    "enabled": true,
    "baseUrl": "http://127.0.0.1:9881",
    "apiKey": "<service api key>",
    "voice": "<voice id from the service>",
    "style": "<style id from the service>",
    "timeoutMs": 1800000
  }
}
~~~

Expected protocol:

~~~text
GET  /v1/capabilities
POST /v1/assets
POST /v1/speech
POST /v1/voice-conversion
POST /v1/singing
GET  /v1/jobs/{id}
GET  /v1/jobs/{id}/audio
~~~

The service must return WAV audio and use Bearer authentication when an API key is configured. Score singing accepts MIDI / ABC plus lyrics. This repository does not bundle that service.

---

## UI

- Voice: local RVC / GPT speech; configurable text, voice, pitch, speed and format.
- Cover: source audio or local path; UVR model; voice; pitch; output format.
- Current Progress: all active and recent jobs, with per-job timing.
- Remote Service: speech / conversion / score singing against the configured HTTP service.
- Icons: 24×24 line SVGs in assets/icons, inlined into the client at runtime.

Native select, checkbox, file picker and audio controls remain browser widgets; a fully custom form and player would require replacing those components.

---

## Tool actions

The host tool is voice_studio:

| Action | Purpose |
| --- | --- |
| synthesize | Local text-to-speech |
| convert | Local voice conversion |
| cover | Separation + conversion + mix |
| remote_speak | Remote speech |
| remote_convert | Remote voice conversion |
| remote_sing | Remote score singing |
| voices / status | Read-only inspection |
| register_voice / prepare_reference | Voice setup |

Long UI jobs are submitted to the local job queue and polled through /jobs. They do not depend on the generation dialog staying open.

---

## Output

- Output: ~/.dsh/voice-studio/out
- Cache: ~/.dsh/voice-studio/cache
- Logs: ~/.dsh/voice-studio/logs
- Voice registry: ~/.dsh/voice-studio/voices.json

---

## Licensing

- Plugin code: MIT.
- Voice models and reference audio: not included. Their licenses and attribution requirements remain with their publishers; check each model card before use.
- This project is not affiliated with DeepSeek, YuVoice Studio, GPT-SoVITS, or any model publisher.
- If you redistribute generated audio or a voice, you are responsible for the voice/model license and any personality or publicity rights.

## Privacy

- Generated audio and logs stay on the local machine.
- Local RVC speech uses Edge TTS, so text is sent to the Edge service.
- Local GPT speech and the remote provider send data only to their configured endpoints.
- UI jobs and progress stay local to the DSH host.
