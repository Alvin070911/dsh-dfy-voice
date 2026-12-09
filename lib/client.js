/**
 * dsh-voice-studio — client half
 *
 * Adds "语音生成" to the left sidebar's 「更多」 menu.
 * Clicking it opens a modal where you choose mode / voice / text / pitch /
 * speed / format and start generation. The modal always shows the output
 * folder and offers "在文件夹中显示".
 */
window.__ModuleLoader__.load({
  id: "dsh-voice-studio",
  factory: function (require) {
    var module = { exports: {} };
    var exports = module.exports;
    var React = require("react");
    var ReactDOM = require("react-dom");

    var h = React.createElement;

// 由 tools/build_plugin_icons.py 生成，请勿手改。
// 用法：el.innerHTML = icon('plg.modal.close')；颜色跟随 CSS color，hover 变色只需改 color。
const SW = 1.6;
const ICONS = {
  "plg.sidebar.voice": "<path d=\"M8 12c0-2.8 2.4-4.8 5.4-4.8 2.2 0 3.9 1.3 5.1 4.8-1.2 3.5-2.9 4.8-5.1 4.8C10.4 16.8 8 14.8 8 12z\"/><path d=\"M18.5 12l3-2.6v5.2z\"/><path d=\"M10.15 11.2A.85 .85 0 1 0 11.85 11.2A.85 .85 0 1 0 10.15 11.2Z\" fill=\"currentColor\" stroke=\"none\"/><path d=\"M5.5 9.3a4 4 0 0 0 0 5.4M2.8 7a7.5 7.5 0 0 0 0 10\"/>",
  "plg.sidebar.cover": "<path d=\"M3.7 17.2A2.5 2.5 0 1 0 8.7 17.2A2.5 2.5 0 1 0 3.7 17.2Z\"/><path d=\"M8.7 17.2V4.5\"/><path d=\"M8.7 4.5c3.2.3 4.8 1.6 4.8 4.2\"/><path d=\"M15 11h6M15 15h4M15 19h6\"/>",
  "plg.modal.close": "<path d=\"M6 6l12 12M18 6L6 18\"/>",
  "plg.modal.spinner": "<path d=\"M3.5 12A8.5 8.5 0 1 0 20.5 12A8.5 8.5 0 1 0 3.5 12Z\" opacity=\".25\"/><path d=\"M12 3.5a8.5 8.5 0 0 1 8.5 8.5\"/>",
  "plg.tts.mode.rvc": "<path d=\"M13.2 3L5.5 13.5h5.8L10.4 21l8.1-10.5h-5.9z\"/>",
  "plg.tts.mode.gpt": "<path d=\"M10 4c.5 4 2 5.5 6 6.5-4 1-5.5 2.5-6 6.5-.5-4-2-5.5-6-6.5 4-1 5.5-2.5 6-6.5z\"/><path d=\"M18.2 14.6c.3 1.9.9 2.5 2.6 2.8-1.7.3-2.3.9-2.6 2.8-.3-1.9-.9-2.5-2.6-2.8 1.7-.3 2.3-.9 2.6-2.8z\"/>",
  "plg.tts.voice": "<path d=\"M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z\"/><path d=\"M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21\"/>",
  "plg.tts.text": "<path d=\"M5 7V5h14v2M12 5v14M9 19h6\"/>",
  "plg.tts.pitch": "<path d=\"M8 3.5v6.5a4 4 0 0 0 8 0V3.5\"/><path d=\"M12 14v6.5\"/>",
  "plg.tts.speed": "<path d=\"M4 17.5a8.5 8.5 0 1 1 16 0\"/><path d=\"M12 16.5l3.6-4.8\"/><path d=\"M10.8 16.5A1.2 1.2 0 1 0 13.2 16.5A1.2 1.2 0 1 0 10.8 16.5Z\" fill=\"currentColor\" stroke=\"none\"/><path d=\"M7 11.5l1.2 1.2M12 7.8v1.7M17 11.5l-1.2 1.2\"/>",
  "plg.tts.format": "<path d=\"M7 3H14L19 8V19A2 2 0 0 1 17 21H7A2 2 0 0 1 5 19V5A2 2 0 0 1 7 3Z\"/><path d=\"M14 3V8H19\"/><path d=\"M9 13.5v3M12 12v6M15 13.5v3\"/>",
  "plg.tts.cache": "<path d=\"M20 11a8 8 0 0 0-14-4.5L4 8.5M4 4v4.5h4.5\"/><path d=\"M4 13a8 8 0 0 0 14 4.5l2-2M20 20v-4.5h-4.5\"/>",
  "plg.tts.generate": "<path d=\"M4 10v4M8 6.5v11M12 3.5v17M16 7v10M20 10v4\"/>",
  "plg.cover.upload": "<path d=\"M12 15.5V4M7.5 8.5L12 4l4.5 4.5\"/><path d=\"M4.5 19.5h15\"/>",
  "plg.cover.path": "<path d=\"M3.5 18V7A1.5 1.5 0 0 1 5 5.5h4.2a1.5 1.5 0 0 1 1.2.6L11.8 8H19a1.5 1.5 0 0 1 1.5 1.5V18a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18z\"/>",
  "plg.cover.voice": "<path d=\"M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z\"/><path d=\"M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21\"/>",
  "plg.cover.pitch": "<path d=\"M8 3.5v6.5a4 4 0 0 0 8 0V3.5\"/><path d=\"M12 14v6.5\"/>",
  "plg.cover.format": "<path d=\"M7 3H14L19 8V19A2 2 0 0 1 17 21H7A2 2 0 0 1 5 19V5A2 2 0 0 1 7 3Z\"/><path d=\"M14 3V8H19\"/><path d=\"M9 13.5v3M12 12v6M15 13.5v3\"/>",
  "plg.cover.uvr": "<path d=\"M12 3.5l8.5 4.5-8.5 4.5L3.5 8z\"/><path d=\"M3.5 12.2L12 16.7l8.5-4.5M3.5 16.2L12 20.7l8.5-4.5\"/>",
  "plg.stage.separate": "<path d=\"M3 12h4.5\"/><path d=\"M7.5 12c3 0 3-5 6-5H21\"/><path d=\"M7.5 12c3 0 3 5 6 5H21\"/>",
  "plg.stage.convert": "<path d=\"M2.5 12c1.2-4 2.4-4 3.6 0s2.4 4 3.6 0\"/><path d=\"M12.5 12h8M17.5 8.7l3.2 3.3-3.2 3.3\"/>",
  "plg.stage.mix": "<path d=\"M5 3.5v17M12 3.5v17M19 3.5v17\"/><path d=\"M4.3 7H5.7A1.1 1.1 0 0 1 6.8 8.1V8.9A1.1 1.1 0 0 1 5.7 10H4.3A1.1 1.1 0 0 1 3.2 8.9V8.1A1.1 1.1 0 0 1 4.3 7Z\" fill=\"currentColor\"/><path d=\"M11.3 13.5H12.7A1.1 1.1 0 0 1 13.8 14.6V15.4A1.1 1.1 0 0 1 12.7 16.5H11.3A1.1 1.1 0 0 1 10.2 15.4V14.6A1.1 1.1 0 0 1 11.3 13.5Z\" fill=\"currentColor\"/><path d=\"M18.3 5.5H19.7A1.1 1.1 0 0 1 20.8 6.6V7.4A1.1 1.1 0 0 1 19.7 8.5H18.3A1.1 1.1 0 0 1 17.2 7.4V6.6A1.1 1.1 0 0 1 18.3 5.5Z\" fill=\"currentColor\"/>",
  "plg.cover.generate": "<path d=\"M4 17.5A2.5 2.5 0 1 0 9 17.5A2.5 2.5 0 1 0 4 17.5Z\"/><path d=\"M15 15.5A2.5 2.5 0 1 0 20 15.5A2.5 2.5 0 1 0 15 15.5Z\"/><path d=\"M9 17.5V5l11-2v12.5\"/><path d=\"M9 9l11-2\"/>",
  "plg.result.success": "<path d=\"M3 12A9 9 0 1 0 21 12A9 9 0 1 0 3 12Z\"/><path d=\"M7.8 12.3l2.9 2.9 5.5-6\"/>",
  "plg.result.error": "<path d=\"M10.3 4.2L2.9 17.5A1.9 1.9 0 0 0 4.5 20.4h15a1.9 1.9 0 0 0 1.6-2.9L13.7 4.2a1.9 1.9 0 0 0-3.4 0z\"/><path d=\"M12 9.5v4\"/><path d=\"M11.05 16.9A.95 .95 0 1 0 12.95 16.9A.95 .95 0 1 0 11.05 16.9Z\" fill=\"currentColor\" stroke=\"none\"/>",
  "plg.result.play": "<path d=\"M8 5.5v13a1 1 0 0 0 1.5.9l10-6.5a1 1 0 0 0 0-1.7l-10-6.5A1 1 0 0 0 8 5.5z\" fill=\"currentColor\"/>",
  "plg.result.pause": "<path d=\"M7.5 5H9.3A1 1 0 0 1 10.3 6V18A1 1 0 0 1 9.3 19H7.5A1 1 0 0 1 6.5 18V6A1 1 0 0 1 7.5 5Z\" fill=\"currentColor\"/><path d=\"M14.7 5H16.5A1 1 0 0 1 17.5 6V18A1 1 0 0 1 16.5 19H14.7A1 1 0 0 1 13.7 18V6A1 1 0 0 1 14.7 5Z\" fill=\"currentColor\"/>",
  "plg.result.folder": "<path d=\"M3.5 17V7A1.5 1.5 0 0 1 5 5.5h4.2a1.5 1.5 0 0 1 1.2.6L11.8 8H19a1.5 1.5 0 0 1 1.5 1.5V11\"/><path d=\"M3.5 17a1.5 1.5 0 0 0 1.5 1.5h6\"/><path d=\"M14 20.5l6.5-6.5M15 14h5.5v5.5\"/>",
  "plg.result.redo": "<path d=\"M3.5 12a8.5 8.5 0 1 0 2.8-6.3L3.5 8.5\"/><path d=\"M3.5 4v4.5H8\"/>",
  "plg.tool.icon": "<path d=\"M3 12c0-3.2 3-5.2 7-5.2 3 0 5.4 1.6 7 5.2-1.6 3.6-4 5.2-7 5.2-4 0-7-2-7-5.2z\"/><path d=\"M17 12l4.5-3.8v7.6z\"/><path d=\"M6.05 11A.95 .95 0 1 0 7.95 11A.95 .95 0 1 0 6.05 11Z\" fill=\"currentColor\" stroke=\"none\"/>",
  "plg.remote": "<path d=\"M7 18h9.5a3.5 3.5 0 0 0 .6-6.95A5.8 5.8 0 0 0 6.6 9.2 4.4 4.4 0 0 0 7 18Z\"/><path d=\"M9 21h6M12 15v3\"/>",
  "plg.progress": "<path d=\"M4 6h9M4 12h6M4 18h9\"/><circle cx=\"18\" cy=\"12\" r=\"4\"/><path d=\"M18 9.8V12l2 1.4\"/>",
  "plg.brand.modal": "<path d=\"M3 12c0-3.2 3-5.2 7-5.2 3 0 5.4 1.6 7 5.2-1.6 3.6-4 5.2-7 5.2-4 0-7-2-7-5.2z\"/><path d=\"M17 12l4.5-3.8v7.6z\"/><path d=\"M6.05 11A.95 .95 0 1 0 7.95 11A.95 .95 0 1 0 6.05 11Z\" fill=\"currentColor\" stroke=\"none\"/>",
};
const DEFAULT_SIZE = {"plg.sidebar.voice": 20, "plg.sidebar.cover": 20, "plg.modal.close": 16, "plg.modal.spinner": 16, "plg.tts.mode.rvc": 14, "plg.tts.mode.gpt": 14, "plg.tts.voice": 14, "plg.tts.text": 14, "plg.tts.pitch": 14, "plg.tts.speed": 14, "plg.tts.format": 14, "plg.tts.cache": 14, "plg.tts.generate": 16, "plg.cover.upload": 16, "plg.cover.path": 14, "plg.cover.voice": 14, "plg.cover.pitch": 14, "plg.cover.format": 14, "plg.cover.uvr": 14, "plg.stage.separate": 14, "plg.stage.convert": 14, "plg.stage.mix": 14, "plg.cover.generate": 16, "plg.result.success": 14, "plg.result.error": 14, "plg.result.play": 16, "plg.result.pause": 16, "plg.result.folder": 16, "plg.result.redo": 16, "plg.tool.icon": 14, "plg.brand.modal": 20, "plg.progress": 20, "plg.remote": 20};
function icon(id, size = DEFAULT_SIZE[id] || 16, cls = '') {
  const body = ICONS[id]; if (!body) return '';
  const spin = id === 'plg.modal.spinner' ? ' plg-spin' : '';
  return `<svg class="plg-icon${spin} ${cls}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${SW}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

    function Icon(props) {
      return h("span", {
        className: "plg-icon-wrap " + (props.className || ""),
        dangerouslySetInnerHTML: { __html: icon(props.id, props.size) },
      });
    }
    var API = "/plugins/dsh-voice-studio";
    var DEFAULT_OUT = "C:\\Users\\Alvin\\.dsh\\voice-studio\\out";
    var STYLE_ID = "dsh-voice-studio-style";
    var host = null;
    var root = null;

    var CSS = [
      ".voice-overlay{position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.46);display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(4px)}",
      ".voice-panel{width:min(620px,calc(100vw - 32px));max-height:min(88vh,900px);overflow:auto;background:var(--dsw-alias-bg-elevated,#202124);color:var(--dsw-alias-label-primary,#f2f2f2);border:1px solid var(--dsw-alias-border-secondary,rgba(255,255,255,.14));border-radius:16px;box-shadow:0 24px 80px rgba(0,0,0,.5);font:14px/1.55 var(--dsw-font-family,system-ui,-apple-system,'Segoe UI',sans-serif)}",
      ".voice-header{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:18px 20px 10px}",
      ".voice-title{display:flex;align-items:center;gap:8px;font-size:17px;font-weight:650;letter-spacing:.2px}",
      ".voice-sub{font-size:12px;color:var(--dsw-alias-label-secondary,#a8a8a8);margin-top:3px}",
      ".voice-close{display:inline-flex;align-items:center;justify-content:center;border:0;background:transparent;color:var(--dsw-alias-label-secondary,#aaa);line-height:1;padding:4px 8px;border-radius:8px;cursor:pointer}",
      ".voice-close:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.08));color:var(--dsw-alias-label-primary,#fff)}",
      ".voice-body{padding:0 20px 20px}",
      ".voice-label{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary,#b9b9b9);margin:14px 0 6px}",
      ".voice-seg{display:grid;grid-template-columns:1fr 1fr;gap:8px}",
      ".voice-seg button{border:1px solid var(--dsw-alias-border-secondary,rgba(255,255,255,.14));background:transparent;color:inherit;border-radius:10px;padding:9px 10px;text-align:left;cursor:pointer;font:inherit}",
      ".voice-seg button:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.06))}",
      ".voice-seg button[data-active=true]{border-color:var(--dsw-alias-state-business-primary,#4f8cff);box-shadow:0 0 0 1px var(--dsw-alias-state-business-primary,#4f8cff) inset;background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#4f8cff) 12%,transparent)}",
      ".voice-seg strong{display:block;font-size:13px}",
      ".voice-seg-three{grid-template-columns:repeat(3,1fr)}",
      ".voice-seg small{display:block;font-size:11px;color:var(--dsw-alias-label-secondary,#a8a8a8);margin-top:2px}",
      ".voice-input,.voice-textarea,.voice-select{width:100%;box-sizing:border-box;border:1px solid var(--dsw-alias-border-secondary,rgba(255,255,255,.16));background:var(--dsw-alias-bg-input,#17181a);color:inherit;border-radius:10px;padding:9px 10px;font:inherit;outline:none}",
      ".voice-input:focus,.voice-textarea:focus,.voice-select:focus{border-color:var(--dsw-alias-state-business-primary,#4f8cff)}",
      ".voice-textarea{min-height:112px;resize:vertical}",
      ".voice-row{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px}",
      ".voice-field{min-width:0}",
      ".voice-note{font-size:11px;color:var(--dsw-alias-label-secondary,#a8a8a8);margin-top:6px;display:flex;justify-content:space-between;gap:8px}",
      ".voice-folder{font-family:ui-monospace,Consolas,monospace;font-size:11px;color:var(--dsw-alias-label-secondary,#b9b9b9);word-break:break-all;background:var(--dsw-alias-bg-input,#17181a);border:1px dashed var(--dsw-alias-border-secondary,rgba(255,255,255,.16));border-radius:10px;padding:9px 10px;margin-top:8px}",
      ".voice-folder b{color:var(--dsw-alias-label-primary,#eee);font-weight:600}",
      ".voice-actions{display:flex;gap:10px;margin-top:18px}",
      ".voice-primary{flex:1;display:inline-flex;align-items:center;justify-content:center;gap:7px;border:0;border-radius:10px;padding:11px 14px;font:inherit;font-weight:650;cursor:pointer;color:#fff;background:var(--dsw-alias-state-business-primary,#4f8cff)}",
      ".voice-primary:disabled{opacity:.55;cursor:not-allowed}",
      ".voice-secondary{display:inline-flex;align-items:center;justify-content:center;gap:6px;border:1px solid var(--dsw-alias-border-secondary,rgba(255,255,255,.16));background:transparent;color:inherit;border-radius:10px;padding:11px 14px;font:inherit;cursor:pointer}",
      ".voice-secondary:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.06))}",
      ".voice-error{display:flex;align-items:flex-start;gap:8px;border:1px solid var(--dsw-alias-state-error-primary,#e05a5a);background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#e05a5a) 12%,transparent);color:var(--dsw-alias-state-error-primary,#ff8a8a);border-radius:10px;padding:10px 12px;font-size:12px;margin-top:12px;white-space:pre-wrap;word-break:break-word}",
      ".voice-result{border:1px solid var(--dsw-alias-border-secondary,rgba(255,255,255,.16));border-radius:12px;padding:12px;margin-top:14px;background:var(--dsw-alias-bg-secondary,rgba(255,255,255,.03))}",
      ".voice-result-title{font-weight:650;font-size:13px;margin-bottom:6px;display:flex;gap:8px;align-items:center}",
      ".voice-badge{font-size:10px;border-radius:999px;padding:2px 7px;background:rgba(79,140,255,.18);color:#8fb8ff}",
      ".voice-path{font-family:ui-monospace,Consolas,monospace;font-size:11px;word-break:break-all;color:var(--dsw-alias-label-secondary,#c8c8c8);margin:4px 0 8px}",
      ".voice-meta{font-size:11px;color:var(--dsw-alias-label-secondary,#a8a8a8);display:flex;flex-wrap:wrap;gap:10px;margin-top:4px}",
      ".voice-audio{width:100%;margin-top:10px}",
      ".voice-busy{display:flex;align-items:center;gap:9px;color:var(--dsw-alias-label-secondary,#c8c8c8);font-size:12px;margin-top:12px}",
      ".voice-spinner{width:16px;height:16px;border-radius:50%;border:2px solid rgba(255,255,255,.2);border-top-color:var(--dsw-alias-state-business-primary,#4f8cff);animation:voice-spin .8s linear infinite;flex:none}",
      "@keyframes voice-spin{to{transform:rotate(360deg)}}",
      ".voice-menu-icon{font-size:15px;line-height:1}",
      ".plg-icon{display:inline-block;vertical-align:-.2em;flex:none;color:inherit}",
      ".plg-icon-wrap{display:inline-flex;flex:none;align-items:center;justify-content:center;line-height:1}",
      ".plg-spin{animation:plg-rot .9s linear infinite}",
      "@keyframes plg-rot{to{transform:rotate(360deg)}}",
      "@media (prefers-reduced-motion:reduce){.plg-spin{animation-duration:2.4s}}",
      ".voice-mode-head{display:flex;align-items:center;gap:6px}",
      ".voice-error > span:last-child{min-width:0}",
      ".voice-side-row{box-sizing:border-box;display:flex;align-items:center;gap:var(--dsh-sidebar-label-gap,8px);width:100%;min-height:32px;margin:0;padding:5px calc(var(--dsh-sidebar-row-padding,8px) - var(--dsh-sidebar-paint-inset,0px));border:0;border-inline:var(--dsh-sidebar-paint-inset,0px) solid transparent;border-radius:var(--dsw-radius-md,8px);color:var(--dsw-alias-label-primary,#f2f2f2);background:transparent;font:inherit;text-align:left;cursor:pointer}",
      ".voice-side-row:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.08))}",
      ".voice-side-icon{flex:none;display:inline-flex;justify-content:center;align-items:center;width:20px;height:20px;font-size:15px;line-height:1}",
      ".voice-side-icon svg{width:20px;height:20px;display:block}",
      ".voice-side-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px;line-height:1.25}",
      "[data-sidebar-collapsed=true] .voice-side-row{width:36px;height:36px;min-height:36px;padding:0;justify-content:center;border-inline:0}",
      "[data-sidebar-collapsed=true] .voice-side-label{display:none}",
      ".voice-fallback-menu{display:flex;width:100%;gap:9px;align-items:center;border:0;background:transparent;color:inherit;padding:8px 10px;border-radius:8px;font:inherit;cursor:pointer;text-align:left}",
      ".voice-fallback-menu:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.08))}",
      ".voice-file{display:flex;align-items:center;gap:10px;border:1px dashed var(--dsw-alias-border-secondary,rgba(255,255,255,.2));border-radius:10px;padding:10px;background:var(--dsw-alias-bg-input,#17181a)}",
      ".voice-file input{max-width:100%;font:inherit;color:inherit}",
      ".voice-file small{font-size:11px;color:var(--dsw-alias-label-secondary,#a8a8a8);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".voice-stages{display:flex;gap:6px;align-items:center;font-size:11px;color:var(--dsw-alias-label-secondary,#a8a8a8);margin:6px 0 10px;flex-wrap:wrap}",
      ".voice-stage{display:inline-flex;align-items:center;gap:5px;border:1px solid var(--dsw-alias-border-secondary,rgba(255,255,255,.14));border-radius:999px;padding:3px 8px}",
      ".voice-stage[data-done=true]{border-color:var(--dsw-alias-state-business-primary,#4f8cff);color:var(--dsw-alias-label-primary,#eee)}",
      ".voice-pathlist{display:grid;gap:5px;margin:8px 0}",
      ".voice-pathlist div{font-family:ui-monospace,Consolas,monospace;font-size:10px;color:var(--dsw-alias-label-secondary,#b9b9b9);word-break:break-all}",
      ".voice-pathlist b{color:var(--dsw-alias-label-primary,#eee);font-family:var(--dsw-font-family,system-ui);font-size:11px}",
      ".voice-progress-panel{width:min(900px,calc(100vw - 32px))}",
      ".voice-job-list{display:grid;gap:10px;margin-top:12px}",
      ".voice-job{border:1px solid var(--dsw-alias-border-secondary,rgba(255,255,255,.16));border-radius:12px;padding:12px;background:var(--dsw-alias-bg-secondary,rgba(255,255,255,.03))}",
      ".voice-job-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}",
      ".voice-job-kind{font-size:10px;border-radius:999px;padding:2px 7px;background:rgba(79,140,255,.16);color:#8fb8ff;flex:none}",
      ".voice-job-label{font-size:12px;font-weight:600;min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1 1 0}",
      ".voice-job-state{font-size:10px;border-radius:999px;padding:2px 7px;background:rgba(255,255,255,.08);color:var(--dsw-alias-label-secondary,#aaa);flex:none}",
      ".voice-job-state[data-state=done]{background:rgba(52,199,123,.15);color:#62d59a}",
      ".voice-job-state[data-state=error]{background:rgba(224,90,90,.15);color:#ff8a8a}",
      ".voice-job-state[data-state=running]{background:rgba(79,140,255,.16);color:#8fb8ff}",
      ".voice-job-stage{font-size:11px;color:var(--dsw-alias-label-secondary,#b9b9b9);margin:9px 0 5px;display:flex;justify-content:space-between;gap:8px}",
      ".voice-progress-track{height:6px;border-radius:999px;background:rgba(255,255,255,.1);overflow:hidden}",
      ".voice-progress-bar{height:100%;border-radius:999px;background:var(--dsw-alias-state-business-primary,#4f8cff);transition:width .3s ease}",
      ".voice-job-time{font-size:10px;color:var(--dsw-alias-label-secondary,#a8a8a8);margin-top:7px;display:flex;flex-wrap:wrap;gap:10px}",
      ".voice-job-result{font-family:ui-monospace,Consolas,monospace;font-size:10px;color:var(--dsw-alias-label-secondary,#c8c8c8);word-break:break-all;margin-top:7px}",
      ".voice-job-error{font-size:11px;color:#ff8a8a;margin-top:7px;white-space:pre-wrap;word-break:break-word}",
      ".voice-empty{font-size:12px;color:var(--dsw-alias-label-secondary,#a8a8a8);padding:18px 0;text-align:center}",
      "@media (max-width:520px){.voice-row{grid-template-columns:1fr 1fr}.voice-header{padding:16px 16px 8px}.voice-body{padding:0 16px 16px}}",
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
      host.className = "voice-host";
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

    function openProgressDialog() {
      openWith(ProgressDialog);
    }

    function openRemoteDialog() {
      openWith(RemoteDialog);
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
      var [language, setLanguage] = React.useState("zh");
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
            language: language,
            force: force,
          }),
        }).then(function (data) {
          var jobId = data.jobId || (data.job && data.job.id);
          if (jobId) {
            setBusy(false);
            props.onClose();
            window.setTimeout(openProgressDialog, 80);
            return;
          }
          setResult(data);
          setBusy(false);
        }).catch(function (err) {
          setError(String(err && err.message ? err.message : err));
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
        if (result.cached) badges.push(h("span", { key: "cached", className: "voice-badge" }, "缓存命中"));
        if (result.coldStart) badges.push(h("span", { key: "cold", className: "voice-badge" }, "冷启动"));
        resultNode = h("div", { className: "voice-result" },
          h("div", { className: "voice-result-title" }, h(Icon, { id: "plg.result.success", size: 14 }), "生成完成", badges),
          h("div", { className: "voice-path" }, file),
          h("div", { className: "voice-meta" },
            h("span", null, "时长 " + formatTime(result.duration)),
            h("span", null, "采样率 " + (result.sampleRate || "—") + " Hz"),
            h("span", null, "耗时 " + formatTime(result.elapsed)),
            h("span", null, result.mode === "gpt" ? "GPT 48 kHz" : "RVC 40 kHz")
          ),
          file ? h("audio", { className: "voice-audio", controls: true, preload: "metadata", src: audioUrl }) : null,
          result.warnings && result.warnings.length ? h("div", { className: "voice-note" }, result.warnings.join("；")) : null,
          h("div", { className: "voice-actions" },
            h("button", { type: "button", className: "voice-secondary", onClick: reveal }, h(Icon, { id: "plg.result.folder", size: 16 }), "在文件夹中显示"),
            h("button", { type: "button", className: "voice-secondary", onClick: function () { setResult(null); } }, h(Icon, { id: "plg.result.redo", size: 16 }), "再生成一段")
          )
        );
      }

      return h("div", {
        className: "voice-overlay",
        onMouseDown: function (event) {
          if (event.target === event.currentTarget && !busy) props.onClose();
        },
      },
        h("div", { className: "voice-panel", role: "dialog", "aria-modal": "true", "aria-label": "语音生成生成" },
          h("div", { className: "voice-header" },
            h("div", null,
              h("div", { className: "voice-title" }, h(Icon, { id: "plg.brand.modal", size: 20 }), "语音生成"),
              h("div", { className: "voice-sub" }, "音频只存本机；RVC 的 Edge 干声会让文字出网，GPT 模式全程本机")
            ),
            h("button", { type: "button", className: "voice-close", "aria-label": "关闭", onClick: props.onClose }, h(Icon, { id: "plg.modal.close", size: 16 }))
          ),
          h("div", { className: "voice-body" },
            h("label", { className: "voice-label" }, "模式"),
            h("div", { className: "voice-seg" },
              h("button", { type: "button", "data-active": mode === "rvc", disabled: busy, onClick: function () { setMode("rvc"); } },
                h("div", { className: "voice-mode-head" }, h(Icon, { id: "plg.tts.mode.rvc", size: 14 }), h("strong", null, "RVC · 快")),
                h("small", null, "Edge 干声 → 40 kHz；文字会出网，适合日常短句")
              ),
              h("button", { type: "button", "data-active": mode === "gpt", disabled: busy, onClick: function () { setMode("gpt"); } },
                h("div", { className: "voice-mode-head" }, h(Icon, { id: "plg.tts.mode.gpt", size: 14 }), h("strong", null, "GPT · 质量优先")),
                h("small", null, "v5turbo 直接 48 kHz，全程本机，CPU 较慢")
              )
            ),
            h("label", { className: "voice-label" }, h(Icon, { id: "plg.tts.voice", size: 14 }), "音色"),
            h("select", { className: "voice-select", value: voice, disabled: busy || !options.length, onChange: function (event) { setVoice(event.target.value); } },
              voiceOptions.length ? voiceOptions : h("option", { value: "" }, "没有可用音色")
            ),
            h("label", { className: "voice-label" }, h(Icon, { id: "plg.tts.text", size: 14 }), "文字"),
            h("textarea", {
              className: "voice-textarea",
              value: text,
              disabled: busy,
              maxLength: 2000,
              placeholder: "输入要合成的文字（1–2000 字）。长文本会自动分段。",
              onChange: function (event) { setText(event.target.value); },
            }),
            h("div", { className: "voice-field" },
              h("label", { className: "voice-label" }, h(Icon, { id: "plg.tts.text", size: 14 }), "语言"),
              h("select", { className: "voice-select", value: language, disabled: busy, onChange: function (event) { setLanguage(event.target.value); } },
                h("option", { value: "zh" }, "中文"),
                h("option", { value: "en" }, "English"),
                h("option", { value: "ja" }, "日本語")
              )
            ),
            h("div", { className: "voice-note" },
              h("span", null, "首次会启动引擎，RVC 约 20–30 秒，GPT 可能 1–3 分钟。"),
              h("span", null, text.length + " / 2000")
            ),
            h("div", { className: "voice-row" },
              h("div", { className: "voice-field" },
                h("label", { className: "voice-label" }, h(Icon, { id: "plg.tts.pitch", size: 14 }), "变调"),
                h("input", { className: "voice-input", type: "number", min: -24, max: 24, step: 1, value: pitch, disabled: busy, onChange: function (event) { setPitch(event.target.value); } })
              ),
              h("div", { className: "voice-field" },
                h("label", { className: "voice-label" }, h(Icon, { id: "plg.tts.speed", size: 14 }), "语速"),
                h("input", { className: "voice-input", type: "number", min: 0.5, max: 2, step: 0.05, value: speed, disabled: busy, onChange: function (event) { setSpeed(event.target.value); } })
              ),
              h("div", { className: "voice-field" },
                h("label", { className: "voice-label" }, h(Icon, { id: "plg.tts.format", size: 14 }), "格式"),
                h("select", { className: "voice-select", value: format, disabled: busy, onChange: function (event) { setFormat(event.target.value); } },
                  h("option", { value: "wav" }, "WAV"),
                  h("option", { value: "mp3" }, "MP3 192k")
                )
              )
            ),
            h("label", { className: "voice-label", style: { display: "flex", alignItems: "center", gap: "8px", cursor: "pointer" } },
              h(Icon, { id: "plg.tts.cache", size: 14 }),
              h("input", { type: "checkbox", checked: force, disabled: busy, onChange: function (event) { setForce(event.target.checked); } }),
              "跳过缓存，强制重新生成"
            ),
            h("div", { className: "voice-folder" },
              h(Icon, { id: "plg.result.folder", size: 14 }),
              h("b", null, "生成的文件保存在："),
              h("br"),
              outDir
            ),
            error ? h("div", { className: "voice-error" }, h(Icon, { id: "plg.result.error", size: 14 }), h("span", null, error)) : null,
            busy ? h("div", { className: "voice-busy" }, h(Icon, { id: "plg.modal.spinner", size: 16 }), "正在生成… 窗口可以先不关，完成后这里会显示文件路径。") : null,
            resultNode,
            h("div", { className: "voice-actions" },
              h("button", { type: "button", className: "voice-primary", disabled: busy || !text.trim(), onClick: submit }, h(Icon, { id: "plg.tts.generate", size: 16 }), busy ? "生成中…" : "开始生成"),
              h("button", { type: "button", className: "voice-secondary", onClick: props.onClose }, "关闭")
            ),
            h("div", { className: "voice-note" },
              h("span", null, "文件只保存在本机，不会自动上传。")
            )
          )
        )
      );
    }


    function ProgressDialog(props) {
      var [jobs, setJobs] = React.useState([]);
      var [error, setError] = React.useState("");
      var [notice, setNotice] = React.useState("");
      var [loading, setLoading] = React.useState(true);

      React.useEffect(function () {
        var alive = true;
        var timer = null;
        function load() {
          apiJson("/jobs").then(function (data) {
            if (!alive) return;
            setJobs(Array.isArray(data.jobs) ? data.jobs : []);
            setLoading(false);
            setError("");
          }).catch(function (err) {
            if (!alive) return;
            setLoading(false);
            setError("读取进度失败：" + String(err && err.message ? err.message : err));
          }).finally(function () {
            if (alive) timer = window.setTimeout(load, 1000);
          });
        }
        load();
        return function () {
          alive = false;
          if (timer !== null) window.clearTimeout(timer);
        };
      }, []);

      function reveal(file) {
        if (!file) return;
        setError("");
        setNotice("");
        apiJson("/reveal", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ file: file }),
        }).then(function () {
          setNotice("已在资源管理器中定位文件");
          window.setTimeout(function () { setNotice(""); }, 2500);
        }).catch(function (err) {
          setError("打开文件夹失败：" + String(err && err.message ? err.message : err));
        });
      }

      function stateText(state) {
        if (state === "queued") return "排队中";
        if (state === "running") return "进行中";
        if (state === "done") return "已完成";
        if (state === "error") return "失败";
        return state || "未知";
      }

      function kindText(kind) {
        return kind === "synthesize" ? "语音合成" : kind === "cover" ? "翻唱" : kind;
      }

      function elapsedText(seconds) {
        var value = Math.max(0, Number(seconds) || 0);
        if (value < 60) return Math.round(value) + " 秒";
        var minutes = Math.floor(value / 60);
        var rest = Math.round(value % 60);
        return minutes + " 分 " + rest + " 秒";
      }

      function clock(ts) {
        if (!ts) return "—";
        try {
          return new Date(ts).toLocaleTimeString("zh-CN", { hour12: false });
        } catch (error) {
          return "—";
        }
      }

      function jobLabelForDisplay(label) {
        var text = String(label || "").replace(/\s+/g, " ").trim();
        return text.length > 80 ? text.slice(0, 80) + "…" : text;
      }

      var sorted = jobs.slice().sort(function (a, b) {
        var aActive = a.state === "running" || a.state === "queued";
        var bActive = b.state === "running" || b.state === "queued";
        if (aActive !== bActive) return aActive ? -1 : 1;
        return (b.createdAt || 0) - (a.createdAt || 0);
      });

      var list = sorted.map(function (job) {
        var progress = job.progress || { stage: "—", percent: 0 };
        var percent = Math.max(0, Math.min(100, Number(progress.percent) || 0));
        var file = job.result && job.result.file ? job.result.file : "";
        return h("div", { className: "voice-job", key: job.id },
          h("div", { className: "voice-job-head" },
            h("span", { className: "voice-job-kind" }, kindText(job.kind)),
            h("span", { className: "voice-job-label", title: job.label || "" }, jobLabelForDisplay(job.label) || "未命名任务"),
            h("span", { className: "voice-job-state", "data-state": job.state }, stateText(job.state))
          ),
          h("div", { className: "voice-job-stage" }, h("span", null, progress.stage || "—"), h("span", null, percent + "%")),
          h("div", { className: "voice-progress-track" }, h("div", { className: "voice-progress-bar", style: { width: percent + "%" } })),
          h("div", { className: "voice-job-time" },
            h("span", null, "开始 " + clock(job.startedAt || job.createdAt)),
            h("span", null, "已用 " + elapsedText(job.elapsed)),
            job.finishedAt ? h("span", null, "完成 " + clock(job.finishedAt)) : null
          ),
          job.state === "error" ? h("div", { className: "voice-job-error" }, job.error && job.error.message ? job.error.message : "任务失败") : null,
          job.state === "done" && file ? h("div", { className: "voice-job-result" },
            file,
            h("div", { className: "voice-actions", style: { marginTop: "8px" } },
              h("button", { type: "button", className: "voice-secondary", onClick: function () { reveal(file); } }, h(Icon, { id: "plg.result.folder", size: 16 }), "在文件夹中显示")
            )
          ) : null
        );
      });

      return h("div", {
        className: "voice-overlay",
        onMouseDown: function (event) {
          if (event.target === event.currentTarget) props.onClose();
        },
      },
        h("div", { className: "voice-panel voice-progress-panel", role: "dialog", "aria-modal": "true", "aria-label": "当前进度" },
          h("div", { className: "voice-header" },
            h("div", null,
              h("div", { className: "voice-title" }, h(Icon, { id: "plg.progress", size: 20 }), "当前进度"),
              h("div", { className: "voice-sub" }, "任务在后台运行；关闭窗口不会中断。")
            ),
            h("button", { type: "button", className: "voice-close", "aria-label": "关闭", onClick: props.onClose }, h(Icon, { id: "plg.modal.close", size: 16 }))
          ),
          h("div", { className: "voice-body" },
            error ? h("div", { className: "voice-error" }, h(Icon, { id: "plg.result.error", size: 14 }), h("span", null, error)) : null,
            notice ? h("div", { className: "voice-note" }, notice) : null,
            list.length ? h("div", { className: "voice-job-list" }, list) : h("div", { className: "voice-empty" }, loading ? "正在读取任务…" : "现在没有任务。开始生成后会显示在这里。")
          )
        )
      );
    }

    function RemoteDialog(props) {
      var [caps, setCaps] = React.useState(null);
      var [tab, setTab] = React.useState("speak");
      var [text, setText] = React.useState("");
      var [style, setStyle] = React.useState("");
      var [audioPath, setAudioPath] = React.useState("");
      var [scorePath, setScorePath] = React.useState("");
      var [lyrics, setLyrics] = React.useState("");
      var [transpose, setTranspose] = React.useState("0");
      var [format, setFormat] = React.useState("wav");
      var [busy, setBusy] = React.useState(false);
      var [error, setError] = React.useState("");

      React.useEffect(function () {
        var alive = true;
        apiJson("/remote/capabilities").then(function (data) {
          if (!alive) return;
          setCaps(data);
          var styles = [];
          (data.tts || []).forEach(function (item) { if (Array.isArray(item.styles)) styles = styles.concat(item.styles); });
          if (styles.length) setStyle(styles[0]);
        }).catch(function (err) {
          if (alive) setError(String(err && err.message ? err.message : err));
        });
        return function () { alive = false; };
      }, []);

      var enabled = Boolean(caps && caps.enabled);
      var styles = [];
      (caps && caps.tts ? caps.tts : []).forEach(function (item) {
        if (Array.isArray(item.styles)) item.styles.forEach(function (value) { if (styles.indexOf(value) < 0) styles.push(value); });
      });
      var remoteVoice = caps && caps.tts && caps.tts[0] ? caps.tts[0].voice : "";
      var singingAvailable = Boolean(caps && caps.singing && caps.singing.available);

      function submit(path, payload) {
        if (busy || !enabled) return;
        setBusy(true);
        setError("");
        apiJson(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        }).then(function (data) {
          var jobId = data.jobId || (data.job && data.job.id);
          if (jobId) {
            setBusy(false);
            props.onClose();
            window.setTimeout(openProgressDialog, 80);
            return;
          }
          setError("远程服务没有返回任务 ID");
          setBusy(false);
        }).catch(function (err) {
          setError(String(err && err.message ? err.message : err));
          setBusy(false);
        });
      }

      function generate() {
        if (tab === "speak") {
          if (!text.trim()) { setError("先输入文字。"); return; }
          submit("/remote/speak", { text: text.trim(), style: style || undefined, format: format });
          return;
        }
        if (tab === "convert") {
          if (!audioPath.trim()) { setError("先填要换声的音频路径。"); return; }
          submit("/remote/convert", { audioPath: audioPath.trim(), format: format });
          return;
        }
        if (!scorePath.trim()) { setError("先填 MIDI/ABC 曲谱路径。"); return; }
        submit("/remote/sing", { scorePath: scorePath.trim(), lyrics: lyrics.trim() || undefined, transpose: Number(transpose), format: format });
      }

      var tabButtons = h("div", { className: "voice-seg voice-seg-three" },
        h("button", { type: "button", "data-active": tab === "speak", disabled: busy, onClick: function () { setTab("speak"); } }, h("strong", null, "说话")),
        h("button", { type: "button", "data-active": tab === "convert", disabled: busy, onClick: function () { setTab("convert"); } }, h("strong", null, "换声")),
        h("button", { type: "button", "data-active": tab === "sing", disabled: busy, onClick: function () { setTab("sing"); } }, h("strong", null, "按谱唱歌"))
      );

      var form = null;
      if (tab === "speak") {
        form = h(React.Fragment, null,
          h("label", { className: "voice-label" }, h(Icon, { id: "plg.tts.text", size: 14 }), "文字"),
          h("textarea", { className: "voice-textarea", value: text, maxLength: 2000, disabled: busy, placeholder: "输入要朗读的文字（1–2000 字）", onChange: function (event) { setText(event.target.value); } }),
          h("div", { className: "voice-row" },
            h("div", { className: "voice-field" },
              h("label", { className: "voice-label" }, h(Icon, { id: "plg.tts.voice", size: 14 }), "风格"),
              h("select", { className: "voice-select", value: style, disabled: busy || !styles.length, onChange: function (event) { setStyle(event.target.value); } },
                styles.length ? styles.map(function (item) { return h("option", { key: item, value: item }, item); }) : h("option", { value: "" }, "未配置风格")
              )
            ),
            h("div", { className: "voice-field" },
              h("label", { className: "voice-label" }, h(Icon, { id: "plg.tts.format", size: 14 }), "格式"),
              h("select", { className: "voice-select", value: format, disabled: busy, onChange: function (event) { setFormat(event.target.value); } },
                h("option", { value: "wav" }, "WAV"),
                h("option", { value: "mp3" }, "MP3 192k")
              )
            )
          )
        );
      } else if (tab === "convert") {
        form = h(React.Fragment, null,
          h("label", { className: "voice-label" }, h(Icon, { id: "plg.cover.upload", size: 14 }), "待换声音频路径"),
          h("input", { className: "voice-input", type: "text", value: audioPath, disabled: busy, placeholder: "C:\\Music\\vocal.wav", onChange: function (event) { setAudioPath(event.target.value); } }),
          h("div", { className: "voice-note" }, "需要干净人声（WAV/FLAC），不要直接放带伴奏的整首歌。"),
          h("label", { className: "voice-label" }, h(Icon, { id: "plg.tts.format", size: 14 }), "格式"),
          h("select", { className: "voice-select", value: format, disabled: busy, onChange: function (event) { setFormat(event.target.value); } },
            h("option", { value: "wav" }, "WAV"),
            h("option", { value: "mp3" }, "MP3 192k")
          )
        );
      } else {
        form = h(React.Fragment, null,
          h("label", { className: "voice-label" }, h(Icon, { id: "plg.cover.upload", size: 14 }), "MIDI / ABC 曲谱路径"),
          h("input", { className: "voice-input", type: "text", value: scorePath, disabled: busy, placeholder: "C:\\Music\\score.mid", onChange: function (event) { setScorePath(event.target.value); } }),
          h("label", { className: "voice-label" }, h(Icon, { id: "plg.tts.text", size: 14 }), "歌词"),
          h("textarea", { className: "voice-textarea", value: lyrics, maxLength: 10000, disabled: busy, placeholder: "按音符顺序排列；一字多音用 _", onChange: function (event) { setLyrics(event.target.value); } }),
          h("div", { className: "voice-row" },
            h("div", { className: "voice-field" },
              h("label", { className: "voice-label" }, h(Icon, { id: "plg.stage.convert", size: 14 }), "移调"),
              h("input", { className: "voice-input", type: "number", min: -24, max: 24, step: 1, value: transpose, disabled: busy, onChange: function (event) { setTranspose(event.target.value); } })
            ),
            h("div", { className: "voice-field" },
              h("label", { className: "voice-label" }, h(Icon, { id: "plg.tts.format", size: 14 }), "格式"),
              h("select", { className: "voice-select", value: format, disabled: busy, onChange: function (event) { setFormat(event.target.value); } },
                h("option", { value: "wav" }, "WAV"),
                h("option", { value: "mp3" }, "MP3 192k")
              )
            )
          )
        );
      }

      return h("div", {
        className: "voice-overlay",
        onMouseDown: function (event) { if (event.target === event.currentTarget) props.onClose(); },
      },
        h("div", { className: "voice-panel", role: "dialog", "aria-modal": "true", "aria-label": "远程语音服务" },
          h("div", { className: "voice-header" },
            h("div", null,
              h("div", { className: "voice-title" }, h(Icon, { id: "plg.remote", size: 20 }), "远程语音"),
              h("div", { className: "voice-sub" }, remoteVoice ? "使用远程音色：" + remoteVoice : "连接配置好的远程语音服务")
            ),
            h("button", { type: "button", className: "voice-close", "aria-label": "关闭", onClick: props.onClose }, h(Icon, { id: "plg.modal.close", size: 16 }))
          ),
          h("div", { className: "voice-body" },
            enabled ? null : h("div", { className: "voice-error" }, h(Icon, { id: "plg.result.error", size: 14 }), h("span", null, "远程服务未启用或缺少 API Key，请先在配置里填写。")),
            tabButtons,
            h("div", { className: "voice-note", style: { marginTop: "8px" } }, "远程任务同样在后台运行，可以关闭窗口，用「当前进度」查看。"),
            form,
            h("div", { className: "voice-folder" },
              h(Icon, { id: "plg.result.folder", size: 14 }),
              h("b", null, "成品保存在："),
              h("br"),
              (caps && caps.outDir) || DEFAULT_OUT
            ),
            error ? h("div", { className: "voice-error" }, h(Icon, { id: "plg.result.error", size: 14 }), h("span", null, error)) : null,
            busy ? h("div", { className: "voice-busy" }, h(Icon, { id: "plg.modal.spinner", size: 16 }), "正在提交远程任务…") : null,
            h("div", { className: "voice-actions" },
              h("button", { type: "button", className: "voice-primary", disabled: busy || !enabled, onClick: generate }, h(Icon, { id: "plg.remote", size: 16 }), busy ? "提交中…" : "开始生成"),
              h("button", { type: "button", className: "voice-secondary", disabled: busy, onClick: props.onClose }, "关闭")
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
            setBusy(false);
            props.onClose();
            window.setTimeout(openProgressDialog, 80);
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
        resultNode = h("div", { className: "voice-result" },
          h("div", { className: "voice-result-title" }, h(Icon, { id: "plg.result.success", size: 14 }), "翻唱完成", h("span", { className: "voice-badge" }, "分离 + 换声 + 混音")),
          mix ? h("audio", { className: "voice-audio", controls: true, preload: "metadata", src: API + "/file?path=" + encodeURIComponent(mix) }) : null,
          h("div", { className: "voice-meta" },
            h("span", null, "时长 " + formatTime(result.duration)),
            h("span", null, "采样率 " + (result.sampleRate || "—") + " Hz"),
            h("span", null, "耗时 " + formatTime(result.elapsed)),
            h("span", null, "分离模型 " + ((result.separation && result.separation.model) || uvrModel))
          ),
          h("div", { className: "voice-pathlist" }, entries.map(function (entry) {
            return h("div", { key: entry[0] }, h("b", null, entry[0] + "："), entry[1]);
          })),
          result.warnings && result.warnings.length ? h("div", { className: "voice-note" }, result.warnings.join("；")) : null,
          h("div", { className: "voice-actions" },
            h("button", { type: "button", className: "voice-secondary", onClick: reveal }, h(Icon, { id: "plg.result.folder", size: 16 }), "在文件夹中显示"),
            h("button", { type: "button", className: "voice-secondary", onClick: function () { setResult(null); } }, h(Icon, { id: "plg.result.redo", size: 16 }), "再做一个")
          )
        );
      }

      return h("div", {
        className: "voice-overlay",
        onMouseDown: function (event) {
          if (event.target === event.currentTarget && !busy) props.onClose();
        },
      },
        h("div", { className: "voice-panel", role: "dialog", "aria-modal": "true", "aria-label": "翻唱制作" },
          h("div", { className: "voice-header" },
            h("div", null,
              h("div", { className: "voice-title" }, h(Icon, { id: "plg.brand.modal", size: 20 }), "翻唱制作"),
              h("div", { className: "voice-sub" }, "UVR5 分离伴奏 → RVC 换成 default → ffmpeg 混音")
            ),
            h("button", { type: "button", className: "voice-close", "aria-label": "关闭", onClick: props.onClose }, h(Icon, { id: "plg.modal.close", size: 16 }))
          ),
          h("div", { className: "voice-body" },
            h("div", { className: "voice-stages" },
              h("span", { className: "voice-stage", "data-done": Boolean(result) }, h(Icon, { id: "plg.stage.separate", size: 14 }), "1 伴奏分离"),
              h("span", null, "→"),
              h("span", { className: "voice-stage", "data-done": Boolean(result) }, h(Icon, { id: "plg.stage.convert", size: 14 }), "2 人声换音色"),
              h("span", null, "→"),
              h("span", { className: "voice-stage", "data-done": Boolean(result) }, h(Icon, { id: "plg.stage.mix", size: 14 }), "3 混音")
            ),
            h("label", { className: "voice-label" }, h(Icon, { id: "plg.cover.upload", size: 14 }), "源音频"),
            h("div", { className: "voice-file" },
              h(Icon, { id: "plg.cover.upload", size: 16 }),
              h("input", {
                type: "file",
                accept: "audio/*,.wav,.mp3,.flac,.m4a,.ogg",
                disabled: busy,
                onChange: function (event) { setFile(event.target.files && event.target.files[0] ? event.target.files[0] : null); },
              }),
              h("small", null, file ? file.name : "支持 wav / mp3 / flac / m4a / ogg")
            ),
            h("label", { className: "voice-label" }, h(Icon, { id: "plg.cover.path", size: 14 }), "或直接填本机路径（整首歌更快，不经过浏览器上传）"),
            h("input", {
              className: "voice-input",
              type: "text",
              value: sourcePath,
              disabled: busy,
              placeholder: "C:\\Users\\Alvin\\Music\\song.flac",
              onChange: function (event) { setSourcePath(event.target.value); },
            }),
            h("div", { className: "voice-row" },
              h("div", { className: "voice-field" },
                h("label", { className: "voice-label" }, h(Icon, { id: "plg.cover.voice", size: 14 }), "音色"),
                h("select", { className: "voice-select", value: voice, disabled: busy || !options.length, onChange: function (event) { setVoice(event.target.value); } },
                  options.length ? options.map(function (item) {
                    return h("option", { key: item.id, value: item.id }, (item.name || item.id) + "（" + item.id + "）");
                  }) : h("option", { value: "" }, "没有可用 RVC 音色")
                )
              ),
              h("div", { className: "voice-field" },
                h("label", { className: "voice-label" }, h(Icon, { id: "plg.cover.pitch", size: 14 }), "变调"),
                h("input", { className: "voice-input", type: "number", min: -24, max: 24, step: 1, value: pitch, disabled: busy, onChange: function (event) { setPitch(event.target.value); } })
              ),
              h("div", { className: "voice-field" },
                h("label", { className: "voice-label" }, h(Icon, { id: "plg.cover.format", size: 14 }), "成品格式"),
                h("select", { className: "voice-select", value: format, disabled: busy, onChange: function (event) { setFormat(event.target.value); } },
                  h("option", { value: "wav" }, "WAV"),
                  h("option", { value: "mp3" }, "MP3 192k")
                )
              )
            ),
            h("label", { className: "voice-label" }, h(Icon, { id: "plg.cover.uvr", size: 14 }), "分离模型"),
            h("select", { className: "voice-select", value: uvrModel, disabled: busy || !uvrModels.length, onChange: function (event) { setUvrModel(event.target.value); } },
              modelOptions.length ? modelOptions : h("option", { value: "HP2_all_vocals" }, "HP2_all_vocals（默认）")
            ),
            h("div", { className: "voice-folder" },
              h(Icon, { id: "plg.result.folder", size: 14 }),
              h("b", null, "成品和分离文件保存在："),
              h("br"),
              outDir
            ),
            h("div", { className: "voice-note" }, "会先生成伴奏/人声 WAV，再把换声人声和伴奏混成一个成品；原文件不会改动。"),
            error ? h("div", { className: "voice-error" }, h(Icon, { id: "plg.result.error", size: 14 }), h("span", null, error)) : null,
            busy ? h("div", { className: "voice-busy" }, h(Icon, { id: "plg.modal.spinner", size: 16 }), (coverStatus || "正在提交…") + "；整首可能要 10–25 分钟，首次更久，请先别关窗口。") : null,
            resultNode,
            h("div", { className: "voice-actions" },
              h("button", { type: "button", className: "voice-primary", disabled: busy || (!file && !sourcePath.trim()), onClick: submitCover }, h(Icon, { id: "plg.cover.generate", size: 16 }), busy ? "制作中…" : "开始翻唱"),
              h("button", { type: "button", className: "voice-secondary", onClick: props.onClose }, "关闭")
            ),
            h("div", { className: "voice-note" },
              h("span", null, "UVR 和换声都在本机跑；文件不会自动上传。")
            )
          )
        )
      );
    }


    function sidebarIcon(kind) {
      return icon(kind === "cover" ? "plg.sidebar.cover" : "plg.sidebar.voice", 20);
    }

    function makeSidebarRow(label, icon, onClick, nav, more) {
      var row = document.createElement("button");
      row.type = "button";
      row.setAttribute("data-voice-sidebar-row", "1");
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
        glyph.className = sampleSpans.length > 0 ? sampleSpans[0].className : "voice-side-icon";
        text.className = sampleSpans.length > 1 ? sampleSpans[1].className : "voice-side-label";
      } else {
        row.className = "voice-side-row";
        row.style.cssText = "box-sizing:border-box;display:flex;flex-direction:row;align-items:center;gap:8px;width:100%;min-height:34px;margin:0;padding:5px 8px;border:0;border-radius:8px;color:inherit;background:transparent;font:inherit;text-align:left;cursor:pointer;";
        glyph.className = "voice-side-icon";
        text.className = "voice-side-label";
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
        if (currentNav === nav && currentMore === more && currentWide === wide && rows.length === 4 && rows.every(function (row) { return row.isConnected; })) return;
        removeRows();
        var host = more;
        while (host.parentElement && host.parentElement !== nav) host = host.parentElement;
        if (host.parentElement !== nav) host = more;
        var tts = makeSidebarRow("语音生成", sidebarIcon("voice"), function () { openDialog(); }, nav, more);
        var cover = makeSidebarRow("翻唱（分离 + 混音）", sidebarIcon("cover"), function () { openCoverDialog(); }, nav, more);
        var progress = makeSidebarRow("当前进度", icon("plg.progress", 20), function () { openProgressDialog(); }, nav, more);
        var remote = makeSidebarRow("远程服务", icon("plg.remote", 20), function () { openRemoteDialog(); }, nav, more);
        var anchor = host;
        if (anchor.parentNode !== nav) {
          nav.appendChild(tts);
          nav.appendChild(cover);
          nav.appendChild(progress);
          nav.appendChild(remote);
        } else {
          nav.insertBefore(tts, anchor.nextSibling);
          nav.insertBefore(cover, tts.nextSibling);
          nav.insertBefore(progress, cover.nextSibling);
          nav.insertBefore(remote, progress.nextSibling);
        }
        rows = [tts, cover, progress, remote];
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
          ctx.effect(function () { return installSidebarRows(); }, "dsh-voice-studio: sidebar rows below More");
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
