# dsh-voice-studio 插件图标 v1

按《插件 UI 图标清单》制作，31 个图标，ID 与清单一一对应（文件名 = ID）。

## 规格
- 24×24 viewBox，线性，**全插件统一线宽 1.6**，圆头圆角，`currentColor`；按场景缩放到 20 / 16 / 14（各图标的默认尺寸见 `INDEX.md`）。
- 没有 emoji、没有字体符号；关闭按钮是线性 X。
- 侧栏两个图标保留识别度：`plg.sidebar.voice` 是鱼 + 声波，`plg.sidebar.cover` 是音符 + 分离音轨条。

## 文件
| 路径 | 说明 |
|---|---|
| `svg/` | 每个图标一个 SVG；`plg.modal.spinner.animated.svg` 是带旋转动画的加载环 |
| `icons.js` | 全部图标的内联版，`icon('plg.result.redo', 16)` 直接返回 `<svg>` 字符串 |
| `icons.css` | 配套样式：颜色继承、hover 变色、加载环旋转（含 reduced-motion） |
| `INDEX.md` | ID ↔ 文件 ↔ 默认尺寸 |
| `preview.png` | 总览（大图 + 实际尺寸） |
| `tools/` | 生成脚本，改图标只改 `build_plugin_icons.py` |

## 关于 hover 态和填充态
- **hover 态没有单独做 SVG**：图标是 `currentColor`，hover 时改按钮 `color` 即可（`icons.css` 里有示例）。多做一套文件只会增加维护量。
- 填充态：`plg.result.play` / `plg.result.pause` 本身就是实心。`plg.result.success` 目前只有线性版，需要实心版的话告诉我。

## 没动的东西（按清单建议）
原生 select / checkbox / audio / file input 没有重做，这几个要换图标得先做成自定义组件。
`plg.result.pause` 是我补充的，自定义播放器要用；清单里只有 play。


## v2 精修说明
- 逐个放大到 8 倍检查并重绘了不够精细的图标，统一圆角、间距和视觉重心。
- 每个 SVG 加了 `<title>`（无障碍 / 悬停提示），路径数字已规范化（去尾零、无粘连）。
- 生成脚本和共享几何库 `tools/iconlib.py` 一起打包，可重新生成全部资源。
- 重画：鱼形（更饱满，带尾鳍，可辨认）、速度表指针与刻度、混音推子旋钮。
