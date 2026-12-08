// 由 tools/build_plugin_icons.py 生成，请勿手改。
// 用法：el.innerHTML = icon('plg.modal.close')；颜色跟随 CSS color，hover 变色只需改 color。
const SW = 1.6;
export const ICONS = {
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
  "plg.brand.modal": "<path d=\"M3 12c0-3.2 3-5.2 7-5.2 3 0 5.4 1.6 7 5.2-1.6 3.6-4 5.2-7 5.2-4 0-7-2-7-5.2z\"/><path d=\"M17 12l4.5-3.8v7.6z\"/><path d=\"M6.05 11A.95 .95 0 1 0 7.95 11A.95 .95 0 1 0 6.05 11Z\" fill=\"currentColor\" stroke=\"none\"/>",
};
export const DEFAULT_SIZE = {"plg.sidebar.voice": 20, "plg.sidebar.cover": 20, "plg.modal.close": 16, "plg.modal.spinner": 16, "plg.tts.mode.rvc": 14, "plg.tts.mode.gpt": 14, "plg.tts.voice": 14, "plg.tts.text": 14, "plg.tts.pitch": 14, "plg.tts.speed": 14, "plg.tts.format": 14, "plg.tts.cache": 14, "plg.tts.generate": 16, "plg.cover.upload": 16, "plg.cover.path": 14, "plg.cover.voice": 14, "plg.cover.pitch": 14, "plg.cover.format": 14, "plg.cover.uvr": 14, "plg.stage.separate": 14, "plg.stage.convert": 14, "plg.stage.mix": 14, "plg.cover.generate": 16, "plg.result.success": 14, "plg.result.error": 14, "plg.result.play": 16, "plg.result.pause": 16, "plg.result.folder": 16, "plg.result.redo": 16, "plg.tool.icon": 14, "plg.brand.modal": 20};
export function icon(id, size = DEFAULT_SIZE[id] || 16, cls = '') {
  const body = ICONS[id]; if (!body) return '';
  const spin = id === 'plg.modal.spinner' ? ' plg-spin' : '';
  return `<svg class="plg-icon${spin} ${cls}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${SW}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
