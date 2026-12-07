/**
 * dsh-dfy-voice — client half
 *
 * Adds "大肥鱼语音" to the left sidebar's 「更多」 menu.
 * Clicking it opens a modal where you choose mode / voice / text / pitch /
 * speed / format and start generation. The modal always shows the output
 * folder and offers "在文件夹中显示".
 */
window.__ModuleLoader__.load({
  id: "dsh-dfy-voice",
  factory: function (require) {
    var module = { exports: {} };
    var exports = module.exports;
    var React = require("react");
    var ReactDOM = require("react-dom");

    var h = React.createElement;
    var API = "/plugins/dsh-dfy-voice";
    var DEFAULT_OUT = "~/.dsh/dfy-voice/out";
    var STYLE_ID = "dsh-dfy-voice-style";
    var host = null;
    var root = null;

    var CSS = [
      ".dfy-overlay{position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.46);display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(4px)}",
      ".dfy-panel{width:min(620px,calc(100vw - 32px));max-height:min(88vh,900px);overflow:auto;background:var(--dsw-alias-bg-elevated,#202124);color:var(--dsw-alias-label-primary,#f2f2f2);border:1px solid var(--dsw-alias-border-secondary,rgba(255,255,255,.14));border-radius:16px;box-shadow:0 24px 80px rgba(0,0,0,.5);font:14px/1.55 var(--dsw-font-family,system-ui,-apple-system,'Segoe UI',sans-serif)}",
      ".dfy-header{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:18px 20px 10px}",
      ".dfy-title{font-size:17px;font-weight:650;letter-spacing:.2px}",
      ".dfy-sub{font-size:12px;color:var(--dsw-alias-label-secondary,#a8a8a8);margin-top:3px}",
      ".dfy-close{border:0;background:transparent;color:var(--dsw-alias-label-secondary,#aaa);font-size:20px;line-height:1;padding:4px 8px;border-radius:8px;cursor:pointer}",
      ".dfy-close:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.08));color:var(--dsw-alias-label-primary,#fff)}",
      ".dfy-body{padding:0 20px 20px}",
      ".dfy-label{display:block;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary,#b9b9b9);margin:14px 0 6px}",
      ".dfy-seg{display:grid;grid-template-columns:1fr 1fr;gap:8px}",
      ".dfy-seg button{border:1px solid var(--dsw-alias-border-secondary,rgba(255,255,255,.14));background:transparent;color:inherit;border-radius:10px;padding:9px 10px;text-align:left;cursor:pointer;font:inherit}",
      ".dfy-seg button:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.06))}",
      ".dfy-seg button[data-active=true]{border-color:var(--dsw-alias-state-business-primary,#4f8cff);box-shadow:0 0 0 1px var(--dsw-alias-state-business-primary,#4f8cff) inset;background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#4f8cff) 12%,transparent)}",
      ".dfy-seg strong{display:block;font-size:13px}",
      ".dfy-seg small{display:block;font-size:11px;color:var(--dsw-alias-label-secondary,#a8a8a8);margin-top:2px}",
      ".dfy-input,.dfy-textarea,.dfy-select{width:100%;box-sizing:border-box;border:1px solid var(--dsw-alias-border-secondary,rgba(255,255,255,.16));background:var(--dsw-alias-bg-input,#17181a);color:inherit;border-radius:10px;padding:9px 10px;font:inherit;outline:none}",
      ".dfy-input:focus,.dfy-textarea:focus,.dfy-select:focus{border-color:var(--dsw-alias-state-business-primary,#4f8cff)}",
      ".dfy-textarea{min-height:112px;resize:vertical}",
      ".dfy-row{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px}",
      ".dfy-field{min-width:0}",
      ".dfy-note{font-size:11px;color:var(--dsw-alias-label-secondary,#a8a8a8);margin-top:6px;display:flex;justify-content:space-between;gap:8px}",
      ".dfy-folder{font-family:ui-monospace,Consolas,monospace;font-size:11px;color:var(--dsw-alias-label-secondary,#b9b9b9);word-break:break-all;background:var(--dsw-alias-bg-input,#17181a);border:1px dashed var(--dsw-alias-border-secondary,rgba(255,255,255,.16));border-radius:10px;padding:9px 10px;margin-top:8px}",
      ".dfy-folder b{color:var(--dsw-alias-label-primary,#eee);font-weight:600}",
      ".dfy-actions{display:flex;gap:10px;margin-top:18px}",
      ".dfy-primary{flex:1;border:0;border-radius:10px;padding:11px 14px;font:inherit;font-weight:650;cursor:pointer;color:#fff;background:var(--dsw-alias-state-business-primary,#4f8cff)}",
      ".dfy-primary:disabled{opacity:.55;cursor:not-allowed}",
      ".dfy-secondary{border:1px solid var(--dsw-alias-border-secondary,rgba(255,255,255,.16));background:transparent;color:inherit;border-radius:10px;padding:11px 14px;font:inherit;cursor:pointer}",
      ".dfy-secondary:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.06))}",
      ".dfy-error{border:1px solid var(--dsw-alias-state-error-primary,#e05a5a);background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#e05a5a) 12%,transparent);color:var(--dsw-alias-state-error-primary,#ff8a8a);border-radius:10px;padding:10px 12px;font-size:12px;margin-top:12px;white-space:pre-wrap;word-break:break-word}",
      ".dfy-result{border:1px solid var(--dsw-alias-border-secondary,rgba(255,255,255,.16));border-radius:12px;padding:12px;margin-top:14px;background:var(--dsw-alias-bg-secondary,rgba(255,255,255,.03))}",
      ".dfy-result-title{font-weight:650;font-size:13px;margin-bottom:6px;display:flex;gap:8px;align-items:center}",
      ".dfy-badge{font-size:10px;border-radius:999px;padding:2px 7px;background:rgba(79,140,255,.18);color:#8fb8ff}",
      ".dfy-path{font-family:ui-monospace,Consolas,monospace;font-size:11px;word-break:break-all;color:var(--dsw-alias-label-secondary,#c8c8c8);margin:4px 0 8px}",
      ".dfy-meta{font-size:11px;color:var(--dsw-alias-label-secondary,#a8a8a8);display:flex;flex-wrap:wrap;gap:10px;margin-top:4px}",
      ".dfy-audio{width:100%;margin-top:10px}",
      ".dfy-busy{display:flex;align-items:center;gap:9px;color:var(--dsw-alias-label-secondary,#c8c8c8);font-size:12px;margin-top:12px}",
      ".dfy-spinner{width:16px;height:16px;border-radius:50%;border:2px solid rgba(255,255,255,.2);border-top-color:var(--dsw-alias-state-business-primary,#4f8cff);animation:dfy-spin .8s linear infinite;flex:none}",
      "@keyframes dfy-spin{to{transform:rotate(360deg)}}",
      ".dfy-menu-icon{font-size:15px;line-height:1}",
      ".dfy-side-row{box-sizing:border-box;display:flex;align-items:center;gap:var(--dsh-sidebar-label-gap,8px);width:100%;min-height:32px;margin:0;padding:5px calc(var(--dsh-sidebar-row-padding,8px) - var(--dsh-sidebar-paint-inset,0px));border:0;border-inline:var(--dsh-sidebar-paint-inset,0px) solid transparent;border-radius:var(--dsw-radius-md,8px);color:var(--dsw-alias-label-primary,#f2f2f2);background:transparent;font:inherit;text-align:left;cursor:pointer}",
      ".dfy-side-row:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.08))}",
      ".dfy-side-icon{flex:none;display:inline-flex;justify-content:center;align-items:center;width:20px;height:20px;font-size:15px;line-height:1}",
      ".dfy-side-icon svg{width:20px;height:20px;display:block}",
      ".dfy-side-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px;line-height:1.25}",
      "[data-sidebar-collapsed=true] .dfy-side-row{width:36px;height:36px;min-height:36px;padding:0;justify-content:center;border-inline:0}",
      "[data-sidebar-collapsed=true] .dfy-side-label{display:none}",
      ".dfy-fallback-menu{display:flex;width:100%;gap:9px;align-items:center;border:0;background:transparent;color:inherit;padding:8px 10px;border-radius:8px;font:inherit;cursor:pointer;text-align:left}",
      ".dfy-fallback-menu:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.08))}",
      ".dfy-file{display:flex;align-items:center;gap:10px;border:1px dashed var(--dsw-alias-border-secondary,rgba(255,255,255,.2));border-radius:10px;padding:10px;background:var(--dsw-alias-bg-input,#17181a)}",
      ".dfy-file input{max-width:100%;font:inherit;color:inherit}",
      ".dfy-file small{font-size:11px;color:var(--dsw-alias-label-secondary,#a8a8a8);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".dfy-stages{display:flex;gap:6px;align-items:center;font-size:11px;color:var(--dsw-alias-label-secondary,#a8a8a8);margin:6px 0 10px;flex-wrap:wrap}",
      ".dfy-stage{border:1px solid var(--dsw-alias-border-secondary,rgba(255,255,255,.14));border-radius:999px;padding:3px 8px}",
      ".dfy-stage[data-done=true]{border-color:var(--dsw-alias-state-business-primary,#4f8cff);color:var(--dsw-alias-label-primary,#eee)}",
      ".dfy-pathlist{display:grid;gap:5px;margin:8px 0}",
      ".dfy-pathlist div{font-family:ui-monospace,Consolas,monospace;font-size:10px;color:var(--dsw-alias-label-secondary,#b9b9b9);word-break:break-all}",
      ".dfy-pathlist b{color:var(--dsw-alias-label-primary,#eee);font-family:var(--dsw-font-family,system-ui);font-size:11px}",
      "@media (max-width:520px){.dfy-row{grid-template-columns:1fr 1fr}.dfy-header{padding:16px 16px 8px}.dfy-body{padding:0 16px 16px}}",
    ].join("\n");

    function ensureStyle() {
      if (document.getElementById(STYLE_ID)) return;
      var style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = CSS;
      document.head.appendChild(style);
    }

    function closeDialog() {
      if (root && host) {
        try { ReactDOM.unmountComponentAtNode(host); } catch (error) {}
      }
      root = null;
      if (host) host.remove();
      host = null;
      document.body.style.overflow = "";
    }

    function openWith(Component) {
      if (host) return;
      ensureStyle();
      host = document.createElement("div");
      host.className = "dfy-host";
      document.body.appendChild(host);
      document.body.style.overflow = "hidden";
      root = ReactDOM.render(h(Component, { onClose: closeDialog }), host);
    }

    function openDialog() {
      openWith(Dialog);
    }

    function openCoverDialog() {
      openWith(CoverDialog);
    }

    function apiJson(path, options) {
      var opts = Object.assign({ credentials: "same-origin" }, options || {});
      return fetch(API + path, opts).then(function (response) {
        return response.text().then(function (text) {
          var data;
          try { data = text ? JSON.parse(text) : {}; } catch (error) { data = { ok: false, error: { message: text.slice(0, 500) } }; }
          if (!response.ok || data.ok === false) {
            var err = new Error((data.error && data.error.message) || ("HTTP " + response.status));
            err.code = data.error && data.error.code;
            throw err;
          }
          return data;
        });
      });
    }

    function formatTime(value) {
      if (typeof value !== "number" || !isFinite(value)) return "—";
      return value.toFixed(2) + " s";
    }

    function Dialog(props) {
      var [meta, setMeta] = React.useState(null);
      var [voices, setVoices] = React.useState([]);
      var [mode, setMode] = React.useState("rvc");
      var [voice, setVoice] = React.useState("");
      var [text, setText] = React.useState("");
      var [pitch, setPitch] = React.useState("0");
      var [speed, setSpeed] = React.useState("1");
      var [format, setFormat] = React.useState("wav");
      var [force, setForce] = React.useState(false);
      var [busy, setBusy] = React.useState(false);
      var [error, setError] = React.useState("");
      var [result, setResult] = React.useState(null);

      React.useEffect(function () {
        var alive = true;
        Promise.all([apiJson("/meta"), apiJson("/voices")]).then(function (values) {
          if (!alive) return;
          var metaValue = values[0];
          var listing = values[1];
          setMeta(metaValue);
          setVoices(Array.isArray(listing.voices) ? listing.voices : []);
          if (metaValue && metaValue.defaultMode === "gpt") setMode("gpt");
        }).catch(function (err) {
          if (alive) setError(String(err && err.message ? err.message : err));
        });
        return function () { alive = false; };
      }, []);

      var options = voices.filter(function (item) {
        return item.engine === mode && item.available !== false;
      });

      React.useEffect(function () {
        if (!options.length) {
          if (voice) setVoice("");
          return;
        }
        var exists = options.some(function (item) { return item.id === voice; });
        if (!exists) setVoice(options[0].id);
      }, [mode, voices, voice]);

      var outDir = (meta && meta.outDir) || DEFAULT_OUT;

      function submit() {
        if (busy) return;
        if (!text.trim()) {
          setError("先输入要合成的文字。");
          return;
        }
        setBusy(true);
        setError("");
        setResult(null);
        apiJson("/synthesize", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            text: text.trim(),
            mode: mode,
            voice: voice || undefined,
            pitch: Number(pitch),
            speed: Number(speed),
            format: format,
            force: force,
          }),
        }).then(function (data) {
          setResult(data);
        }).catch(function (err) {
          setError(String(err && err.message ? err.message : err));
        }).finally(function () {
          setBusy(false);
        });
      }

      function reveal() {
        if (!result || !result.file) return;
        apiJson("/reveal", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ file: result.file }),
        }).then(function () {
          setError("");
        }).catch(function (err) {
          setError("打开文件夹失败：" + String(err && err.message ? err.message : err));
        });
      }

      var voiceOptions = options.map(function (item) {
        return h("option", { key: item.id, value: item.id }, (item.name || item.id) + "（" + item.id + "）");
      });

      var resultNode = null;
      if (result) {
        var file = result.file || "";
        var audioUrl = API + "/file?path=" + encodeURIComponent(file);
        var badges = [];
        if (result.cached) badges.push(h("span", { key: "cached", className: "dfy-badge" }, "缓存命中"));
        if (result.coldStart) badges.push(h("span", { key: "cold", className: "dfy-badge" }, "冷启动"));
        resultNode = h("div", { className: "dfy-result" },
          h("div", { className: "dfy-result-title" }, "生成完成", badges),
          h("div", { className: "dfy-path" }, file),
          h("div", { className: "dfy-meta" },
            h("span", null, "时长 " + formatTime(result.duration)),
            h("span", null, "采样率 " + (result.sampleRate || "—") + " Hz"),
            h("span", null, "耗时 " + formatTime(result.elapsed)),
            h("span", null, result.mode === "gpt" ? "GPT 48 kHz" : "RVC 40 kHz")
          ),
          file ? h("audio", { className: "dfy-audio", controls: true, preload: "metadata", src: audioUrl }) : null,
          result.warnings && result.warnings.length ? h("div", { className: "dfy-note" }, result.warnings.join("；")) : null,
          h("div", { className: "dfy-actions" },
            h("button", { type: "button", className: "dfy-secondary", onClick: reveal }, "在文件夹中显示"),
            h("button", { type: "button", className: "dfy-secondary", onClick: function () { setResult(null); } }, "再生成一段")
          )
        );
      }

      return h("div", {
        className: "dfy-overlay",
        onMouseDown: function (event) {
          if (event.target === event.currentTarget && !busy) props.onClose();
        },
      },
        h("div", { className: "dfy-panel", role: "dialog", "aria-modal": "true", "aria-label": "大肥鱼语音生成" },
          h("div", { className: "dfy-header" },
            h("div", null,
              h("div", { className: "dfy-title" }, "大肥鱼语音"),
              h("div", { className: "dfy-sub" }, "音频只存本机；RVC 的 Edge 干声会让文字出网，GPT 模式全程本机")
            ),
            h("button", { type: "button", className: "dfy-close", "aria-label": "关闭", disabled: busy, onClick: props.onClose }, "×")
          ),
          h("div", { className: "dfy-body" },
            h("label", { className: "dfy-label" }, "模式"),
            h("div", { className: "dfy-seg" },
              h("button", { type: "button", "data-active": mode === "rvc", disabled: busy, onClick: function () { setMode("rvc"); } },
                h("strong", null, "RVC · 快"),
                h("small", null, "Edge 干声 → 40 kHz；文字会出网，适合日常短句")
              ),
              h("button", { type: "button", "data-active": mode === "gpt", disabled: busy, onClick: function () { setMode("gpt"); } },
                h("strong", null, "GPT · 质量优先"),
                h("small", null, "v5turbo 直接 48 kHz，全程本机，CPU 较慢")
              )
            ),
            h("label", { className: "dfy-label" }, "音色"),
            h("select", { className: "dfy-select", value: voice, disabled: busy || !options.length, onChange: function (event) { setVoice(event.target.value); } },
              voiceOptions.length ? voiceOptions : h("option", { value: "" }, "没有可用音色")
            ),
            h("label", { className: "dfy-label" }, "文字"),
            h("textarea", {
              className: "dfy-textarea",
              value: text,
              disabled: busy,
              maxLength: 2000,
              placeholder: "输入要合成的文字（1–2000 字）。长文本会自动分段。",
              onChange: function (event) { setText(event.target.value); },
            }),
            h("div", { className: "dfy-note" },
              h("span", null, "首次会启动引擎，RVC 约 20–30 秒，GPT 可能 1–3 分钟。"),
              h("span", null, text.length + " / 2000")
            ),
            h("div", { className: "dfy-row" },
              h("div", { className: "dfy-field" },
                h("label", { className: "dfy-label" }, "变调"),
                h("input", { className: "dfy-input", type: "number", min: -24, max: 24, step: 1, value: pitch, disabled: busy, onChange: function (event) { setPitch(event.target.value); } })
              ),
              h("div", { className: "dfy-field" },
                h("label", { className: "dfy-label" }, "语速"),
                h("input", { className: "dfy-input", type: "number", min: 0.5, max: 2, step: 0.05, value: speed, disabled: busy, onChange: function (event) { setSpeed(event.target.value); } })
              ),
              h("div", { className: "dfy-field" },
                h("label", { className: "dfy-label" }, "格式"),
                h("select", { className: "dfy-select", value: format, disabled: busy, onChange: function (event) { setFormat(event.target.value); } },
                  h("option", { value: "wav" }, "WAV"),
                  h("option", { value: "mp3" }, "MP3 192k")
                )
              )
            ),
            h("label", { className: "dfy-label", style: { display: "flex", alignItems: "center", gap: "8px", cursor: "pointer" } },
              h("input", { type: "checkbox", checked: force, disabled: busy, onChange: function (event) { setForce(event.target.checked); } }),
              "跳过缓存，强制重新生成"
            ),
            h("div", { className: "dfy-folder" },
              h("b", null, "生成的文件保存在："),
              h("br"),
              outDir
            ),
            error ? h("div", { className: "dfy-error" }, error) : null,
            busy ? h("div", { className: "dfy-busy" }, h("span", { className: "dfy-spinner" }), "正在生成… 窗口可以先不关，完成后这里会显示文件路径。") : null,
            resultNode,
            h("div", { className: "dfy-actions" },
              h("button", { type: "button", className: "dfy-primary", disabled: busy || !text.trim(), onClick: submit }, busy ? "生成中…" : "开始生成"),
              h("button", { type: "button", className: "dfy-secondary", disabled: busy, onClick: props.onClose }, "关闭")
            ),
            h("div", { className: "dfy-note" },
              h("span", null, "文件只保存在本机，不会自动上传。"),
              h("span", null, meta && meta.attribution ? meta.attribution : "yu1大肥鱼 · CC BY-NC-SA 4.0")
            )
          )
        )
      );
    }


    function CoverDialog(props) {
      var [meta, setMeta] = React.useState(null);
      var [voices, setVoices] = React.useState([]);
      var [voice, setVoice] = React.useState("");
      var [pitch, setPitch] = React.useState("0");
      var [format, setFormat] = React.useState("wav");
      var [uvrModels, setUvrModels] = React.useState([]);
      var [uvrModel, setUvrModel] = React.useState("HP2_all_vocals");
      var [file, setFile] = React.useState(null);
      var [sourcePath, setSourcePath] = React.useState("");
      var [busy, setBusy] = React.useState(false);
      var [error, setError] = React.useState("");
      var [result, setResult] = React.useState(null);
      var [coverStatus, setCoverStatus] = React.useState("");

      React.useEffect(function () {
        var alive = true;
        Promise.all([apiJson("/meta"), apiJson("/voices")]).then(function (values) {
          if (!alive) return;
          setMeta(values[0]);
          setVoices(Array.isArray(values[1].voices) ? values[1].voices : []);
        }).catch(function (err) {
          if (alive) setError(String(err && err.message ? err.message : err));
        });
        apiJson("/uvr/models").then(function (value) {
          if (!alive) return;
          var models = Array.isArray(value.models) ? value.models : [];
          if (models.length) setUvrModels(models);
          setUvrModel(value.default || (models[0] && models[0].id) || "HP2_all_vocals");
        }).catch(function () {
          if (!alive) return;
          setUvrModels([{ id: "HP2_all_vocals", name: "HP2_all_vocals" }]);
        });
        return function () { alive = false; };
      }, []);

      var options = voices.filter(function (item) {
        return item.engine === "rvc" && item.available !== false;
      });

      React.useEffect(function () {
        if (!options.length) {
          if (voice) setVoice("");
          return;
        }
        if (!options.some(function (item) { return item.id === voice; })) setVoice(options[0].id);
      }, [voices, voice]);

      var outDir = (meta && meta.outDir) || DEFAULT_OUT;

      function pollCoverJob(jobId, failures) {
        var attempt = failures || 0;
        apiJson("/cover/status?id=" + encodeURIComponent(jobId)).then(function (data) {
          if (data.state === "done") {
            setResult(data.result || null);
            setBusy(false);
            setCoverStatus("");
            return;
          }
          if (data.state === "error") {
            var message = data.error && data.error.message ? data.error.message : "翻唱失败";
            setError(message);
            setBusy(false);
            setCoverStatus("");
            return;
          }
          setCoverStatus("处理中 · 已 " + (data.elapsed || 0) + " 秒");
          window.setTimeout(function () { pollCoverJob(jobId, 0); }, 2000);
        }).catch(function (err) {
          if (attempt >= 5) {
            setError("查询翻唱进度失败：" + String(err && err.message ? err.message : err));
            setBusy(false);
            setCoverStatus("");
            return;
          }
          setCoverStatus("查询状态失败，重试中…");
          window.setTimeout(function () { pollCoverJob(jobId, attempt + 1); }, 3000);
        });
      }

      function submitCover() {
        if (busy) return;
        var chosenPath = sourcePath.trim();
        if (!file && !chosenPath) {
          setError("先选一个要翻唱的音频文件，或直接填本机路径。");
          return;
        }
        if (!chosenPath) {
          var limitMB = (meta && meta.maxInputMB) || 512;
          if (file.size > limitMB * 1024 * 1024) {
            setError("这个文件 " + (file.size / 1024 / 1024).toFixed(1) + " MB，超过上限 " + limitMB + " MB。可以直接填本机路径，或先转成 MP3。");
            return;
          }
        }
        setBusy(true);
        setError("");
        setResult(null);
        var query = new URLSearchParams({
          voice: voice || "",
          pitch: pitch,
          format: format,
          uvrModel: uvrModel,
          agg: "10",
          vocalGain: "1",
          instrumentalGain: "0.8",
        });
        var request = { method: "POST" };
        if (chosenPath) {
          query.set("audioPath", chosenPath);
        } else {
          request.headers = {
            "content-type": "application/octet-stream",
            "x-file-name": encodeURIComponent(file.name || "upload.wav"),
          };
          request.body = file;
        }
        apiJson("/cover?" + query.toString(), request).then(function (data) {
          var jobId = data.jobId || (data.job && data.job.id);
          if (jobId) {
            setCoverStatus("任务已提交，等待分离…");
            pollCoverJob(jobId, 0);
            return;
          }
          // Backward-compatible with a host that answers with the final result.
          setResult(data);
          setBusy(false);
          setCoverStatus("");
        }).catch(function (err) {
          setError(String(err && err.message ? err.message : err));
          setBusy(false);
          setCoverStatus("");
        });
      }

      function reveal() {
        if (!result || !result.file) return;
        apiJson("/reveal", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ file: result.file }),
        }).catch(function (err) {
          setError("打开文件夹失败：" + String(err && err.message ? err.message : err));
        });
      }

      var modelOptions = uvrModels.map(function (item) {
        return h("option", { key: item.id, value: item.id }, (item.name || item.id) + "（" + item.id + "）");
      });

      var resultNode = null;
      if (result) {
        var mix = result.file || "";
        var entries = [
          ["混音成品", mix],
          ["伴奏", result.instrumental],
          ["原人声", result.vocals],
          ["换声人声", result.convertedVocals],
        ].filter(function (entry) { return entry[1]; });
        resultNode = h("div", { className: "dfy-result" },
          h("div", { className: "dfy-result-title" }, "翻唱完成", h("span", { className: "dfy-badge" }, "分离 + 换声 + 混音")),
          mix ? h("audio", { className: "dfy-audio", controls: true, preload: "metadata", src: API + "/file?path=" + encodeURIComponent(mix) }) : null,
          h("div", { className: "dfy-meta" },
            h("span", null, "时长 " + formatTime(result.duration)),
            h("span", null, "采样率 " + (result.sampleRate || "—") + " Hz"),
            h("span", null, "耗时 " + formatTime(result.elapsed)),
            h("span", null, "分离模型 " + ((result.separation && result.separation.model) || uvrModel))
          ),
          h("div", { className: "dfy-pathlist" }, entries.map(function (entry) {
            return h("div", { key: entry[0] }, h("b", null, entry[0] + "："), entry[1]);
          })),
          result.warnings && result.warnings.length ? h("div", { className: "dfy-note" }, result.warnings.join("；")) : null,
          h("div", { className: "dfy-actions" },
            h("button", { type: "button", className: "dfy-secondary", onClick: reveal }, "在文件夹中显示"),
            h("button", { type: "button", className: "dfy-secondary", onClick: function () { setResult(null); } }, "再做一个")
          )
        );
      }

      return h("div", {
        className: "dfy-overlay",
        onMouseDown: function (event) {
          if (event.target === event.currentTarget && !busy) props.onClose();
        },
      },
        h("div", { className: "dfy-panel", role: "dialog", "aria-modal": "true", "aria-label": "翻唱制作" },
          h("div", { className: "dfy-header" },
            h("div", null,
              h("div", { className: "dfy-title" }, "翻唱制作"),
              h("div", { className: "dfy-sub" }, "UVR5 分离伴奏 → RVC 换成 yu01 → ffmpeg 混音")
            ),
            h("button", { type: "button", className: "dfy-close", "aria-label": "关闭", disabled: busy, onClick: props.onClose }, "×")
          ),
          h("div", { className: "dfy-body" },
            h("div", { className: "dfy-stages" },
              h("span", { className: "dfy-stage", "data-done": Boolean(result) }, "1 伴奏分离"),
              h("span", null, "→"),
              h("span", { className: "dfy-stage", "data-done": Boolean(result) }, "2 人声换音色"),
              h("span", null, "→"),
              h("span", { className: "dfy-stage", "data-done": Boolean(result) }, "3 混音")
            ),
            h("label", { className: "dfy-label" }, "源音频"),
            h("div", { className: "dfy-file" },
              h("input", {
                type: "file",
                accept: "audio/*,.wav,.mp3,.flac,.m4a,.ogg",
                disabled: busy,
                onChange: function (event) { setFile(event.target.files && event.target.files[0] ? event.target.files[0] : null); },
              }),
              h("small", null, file ? file.name : "支持 wav / mp3 / flac / m4a / ogg")
            ),
            h("label", { className: "dfy-label" }, "或直接填本机路径（整首歌更快，不经过浏览器上传）"),
            h("input", {
              className: "dfy-input",
              type: "text",
              value: sourcePath,
              disabled: busy,
              placeholder: "C:\\Users\\YourName\\Music\\song.flac",
              onChange: function (event) { setSourcePath(event.target.value); },
            }),
            h("div", { className: "dfy-row" },
              h("div", { className: "dfy-field" },
                h("label", { className: "dfy-label" }, "音色"),
                h("select", { className: "dfy-select", value: voice, disabled: busy || !options.length, onChange: function (event) { setVoice(event.target.value); } },
                  options.length ? options.map(function (item) {
                    return h("option", { key: item.id, value: item.id }, (item.name || item.id) + "（" + item.id + "）");
                  }) : h("option", { value: "" }, "没有可用 RVC 音色")
                )
              ),
              h("div", { className: "dfy-field" },
                h("label", { className: "dfy-label" }, "变调"),
                h("input", { className: "dfy-input", type: "number", min: -24, max: 24, step: 1, value: pitch, disabled: busy, onChange: function (event) { setPitch(event.target.value); } })
              ),
              h("div", { className: "dfy-field" },
                h("label", { className: "dfy-label" }, "成品格式"),
                h("select", { className: "dfy-select", value: format, disabled: busy, onChange: function (event) { setFormat(event.target.value); } },
                  h("option", { value: "wav" }, "WAV"),
                  h("option", { value: "mp3" }, "MP3 192k")
                )
              )
            ),
            h("label", { className: "dfy-label" }, "分离模型"),
            h("select", { className: "dfy-select", value: uvrModel, disabled: busy || !uvrModels.length, onChange: function (event) { setUvrModel(event.target.value); } },
              modelOptions.length ? modelOptions : h("option", { value: "HP2_all_vocals" }, "HP2_all_vocals（默认）")
            ),
            h("div", { className: "dfy-folder" },
              h("b", null, "成品和分离文件保存在："),
              h("br"),
              outDir
            ),
            h("div", { className: "dfy-note" }, "会先生成伴奏/人声 WAV，再把换声人声和伴奏混成一个成品；原文件不会改动。"),
            error ? h("div", { className: "dfy-error" }, error) : null,
            busy ? h("div", { className: "dfy-busy" }, h("span", { className: "dfy-spinner" }), (coverStatus || "正在提交…") + "；整首可能要 10–25 分钟，首次更久，请先别关窗口。") : null,
            resultNode,
            h("div", { className: "dfy-actions" },
              h("button", { type: "button", className: "dfy-primary", disabled: busy || (!file && !sourcePath.trim()), onClick: submitCover }, busy ? "制作中…" : "开始翻唱"),
              h("button", { type: "button", className: "dfy-secondary", disabled: busy, onClick: props.onClose }, "关闭")
            ),
            h("div", { className: "dfy-note" },
              h("span", null, "UVR 和换声都在本机跑；文件不会自动上传。"),
              h("span", null, meta && meta.attribution ? meta.attribution : "yu1大肥鱼 · CC BY-NC-SA 4.0")
            )
          )
        )
      );
    }


    function sidebarIcon(kind) {
      if (kind === "cover") {
        return '<svg class="dfy-icon-svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="width:20px;height:20px;display:block;flex:none">'
          + '<path d="M9.1 17.4V5.7l9.1-2v11.7"/>'
          + '<ellipse cx="6.4" cy="17.6" rx="2.6" ry="2.05" transform="rotate(-14 6.4 17.6)"/>'
          + '<ellipse cx="15.5" cy="15.6" rx="2.6" ry="2.05" transform="rotate(-14 15.5 15.6)"/>'
          + '<path d="M3 5.5h2.3M3 8.2h1.6M3 10.9h2.3"/>'
          + '</svg>';
      }
      return '<svg class="dfy-icon-svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="width:20px;height:20px;display:block;flex:none">'
        + '<path d="M3.3 12.1c1.7-2.8 4.4-4.3 7.9-4.3 3.1 0 5.7 1.3 7.6 3.9-1.9 2.7-4.5 4-7.6 4-3.5 0-6.2-1.2-7.9-3.6Z"/>'
        + '<path d="M19.2 12.1c1.1.3 2 .9 2.8 1.8-.8.9-1.7 1.5-2.8 1.8"/>'
        + '<circle cx="8.4" cy="11.2" r=".9" fill="currentColor" stroke="none"/>'
        + '<path d="M2.1 7.2c.9.8 1.4 1.7 1.4 2.8 0 1.1-.5 2-1.4 2.8M2.1 4.4c1.6 1.6 2.5 3.4 2.5 5.6 0 2.2-.9 4-2.5 5.6"/>'
        + '</svg>';
    }

    function makeSidebarRow(label, icon, onClick, nav, more) {
      var row = document.createElement("button");
      row.type = "button";
      row.setAttribute("data-dfy-sidebar-row", "1");
      row.setAttribute("aria-label", label);
      row.title = label;

      // Reuse the official panel row's own CSS module classes. The sidebar can
      // live inside a shadow root, where our document-level styles cannot
      // reach; copying DSH's classes keeps the icon inline with the label.
      var sample = null;
      var buttons = nav.querySelectorAll("button");
      for (var i = 0; i < buttons.length; i += 1) {
        var candidate = buttons[i];
        if (candidate === more || candidate.hasAttribute("aria-haspopup") || candidate.hasAttribute("aria-current")) continue;
        if (candidate.querySelector("span")) { sample = candidate; break; }
      }

      var glyph = document.createElement("span");
      var text = document.createElement("span");
      if (sample) {
        row.className = sample.className;
        var sampleSpans = sample.querySelectorAll("span");
        glyph.className = sampleSpans.length > 0 ? sampleSpans[0].className : "dfy-side-icon";
        text.className = sampleSpans.length > 1 ? sampleSpans[1].className : "dfy-side-label";
      } else {
        row.className = "dfy-side-row";
        row.style.cssText = "box-sizing:border-box;display:flex;flex-direction:row;align-items:center;gap:8px;width:100%;min-height:34px;margin:0;padding:5px 8px;border:0;border-radius:8px;color:inherit;background:transparent;font:inherit;text-align:left;cursor:pointer;";
        glyph.className = "dfy-side-icon";
        text.className = "dfy-side-label";
      }

      glyph.setAttribute("aria-hidden", "true");
      glyph.style.cssText = "display:inline-flex;align-items:center;justify-content:center;flex:0 0 20px;width:20px;height:20px;overflow:hidden;";
      glyph.innerHTML = icon;
      text.textContent = label;
      text.style.minWidth = "0";
      text.style.overflow = "hidden";
      text.style.textOverflow = "ellipsis";
      text.style.whiteSpace = "nowrap";
      text.style.fontSize = "14px";
      text.style.lineHeight = "1.25";

      row.style.display = "flex";
      row.style.flexDirection = "row";
      row.style.alignItems = "center";
      row.style.gap = "8px";
      var wide = Boolean(more && String(more.textContent || "").trim());
      if (wide) {
        row.style.width = "100%";
      } else {
        row.style.width = "36px";
        row.style.justifyContent = "center";
        text.style.display = "none";
      }

      row.appendChild(glyph);
      row.appendChild(text);
      row.addEventListener("click", onClick);
      return row;
    }

    function findMoreButton(nav) {
      var buttons = nav.querySelectorAll("button[aria-haspopup=menu]");
      for (var i = 0; i < buttons.length; i += 1) {
        var button = buttons[i];
        var text = ((button.getAttribute("aria-label") || "") + " " + (button.textContent || "")).trim();
        if (/更多|More|その他|Más|Mais|Weitere|Ещё/i.test(text)) return button;
      }
      return null;
    }

    function findSidebarNav() {
      var navs = document.querySelectorAll("nav");
      for (var i = 0; i < navs.length; i += 1) {
        var button = findMoreButton(navs[i]);
        if (button) return { nav: navs[i], button: button };
      }
      return null;
    }

    function installSidebarRows() {
      if (typeof document === "undefined" || typeof MutationObserver === "undefined") return function () {};
      if (!document.body) {
        var retry = window.setTimeout(function () { installSidebarRows(); }, 100);
        return function () { window.clearTimeout(retry); };
      }
      var currentNav = null;
      var currentMore = null;
      var currentWide = null;
      var rows = [];
      var timer = null;

      function removeRows() {
        for (var i = 0; i < rows.length; i += 1) {
          if (rows[i] && rows[i].parentNode) rows[i].parentNode.removeChild(rows[i]);
        }
        rows = [];
        currentNav = null;
        currentMore = null;
        currentWide = null;
      }

      function ensure() {
        if (!document.body) return;
        var found = findSidebarNav();
        if (!found) {
          removeRows();
          return;
        }
        var nav = found.nav;
        var more = found.button;
        var wide = Boolean(more && String(more.textContent || "").trim());
        if (currentNav === nav && currentMore === more && currentWide === wide && rows.length === 2 && rows.every(function (row) { return row.isConnected; })) return;
        removeRows();
        var host = more;
        while (host.parentElement && host.parentElement !== nav) host = host.parentElement;
        if (host.parentElement !== nav) host = more;
        var tts = makeSidebarRow("大肥鱼语音", sidebarIcon("voice"), function () { openDialog(); }, nav, more);
        var cover = makeSidebarRow("翻唱（分离 + 混音）", sidebarIcon("cover"), function () { openCoverDialog(); }, nav, more);
        var anchor = host;
        if (anchor.parentNode !== nav) {
          nav.appendChild(tts);
          nav.appendChild(cover);
        } else {
          nav.insertBefore(tts, anchor.nextSibling);
          nav.insertBefore(cover, tts.nextSibling);
        }
        rows = [tts, cover];
        currentNav = nav;
        currentMore = more;
        currentWide = wide;
      }

      function schedule() {
        if (timer !== null) return;
        timer = window.setTimeout(function () {
          timer = null;
          ensure();
        }, 50);
      }

      var observer = new MutationObserver(schedule);
      observer.observe(document.body, { childList: true, subtree: true });
      ensure();
      return function () {
        observer.disconnect();
        if (timer !== null) window.clearTimeout(timer);
        removeRows();
      };
    }

    function apply(ctx) {
      try {
        if (typeof ctx.effect === "function") {
          ctx.effect(function () { return installSidebarRows(); }, "dsh-dfy-voice: sidebar rows below More");
        } else {
          installSidebarRows();
        }
      } catch (error) {
        // Never let the sidebar helper break the whole client plugin.
        installSidebarRows();
      }
    }


    var inject = ["slots"];
    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  },
});
