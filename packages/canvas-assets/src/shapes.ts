/*
 * Canvas 内置形状 —— packages/canvas-assets/src/shapes.ts
 *
 * 几何形状/箭头/边框/徽章/贴纸/分隔线；全部 CC0 SVG data URL。
 * Lucide 等图标族由 apps/canvas 的构建期图标目录另管（225 个，六族许可见 NOTICE）。
 */
import type { Asset } from "./types.ts";
import { svgDataUrl } from "./backgrounds.ts";

function shape(
  id: string,
  name: string,
  tags: string[],
  path: string,
  width = 120,
  height = 120,
  fill = "#2f6bff",
  style = "tech",
): Asset {
  return {
    id,
    type: "shape",
    name,
    tags: [style, ...tags],
    style,
    license: "CC0",
    source: "builtin",
    width,
    height,
    dataUrl: svgDataUrl(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><path d="${path}" fill="${fill}"/></svg>`,
    ),
  };
}

export const BUILTIN_SHAPES: Asset[] = [
  {
    id: "shape-check",
    type: "shape",
    name: "对勾圆",
    tags: ["tech", "图标", "对勾", "圆"],
    style: "tech",
    license: "CC0",
    source: "builtin",
    width: 120,
    height: 120,
    dataUrl: svgDataUrl(
      `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><circle cx="60" cy="60" r="50" fill="#2f6bff"/><path d="M35 60 L55 80 L90 40" stroke="#fff" stroke-width="8" fill="none"/></svg>`,
    ),
  },
  {
    id: "shape-arrow",
    type: "shape",
    name: "手绘箭头",
    tags: ["handdrawn", "手绘", "箭头", "装饰"],
    style: "handdrawn",
    license: "CC0",
    source: "builtin",
    width: 180,
    height: 120,
    dataUrl: svgDataUrl(
      `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="120" viewBox="0 0 180 120"><path d="M10 80 Q 70 10 150 55" stroke="#1f2937" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M150 55 L125 45 M150 55 L138 80" stroke="#1f2937" stroke-width="6" fill="none" stroke-linecap="round"/></svg>`,
    ),
  },
  shape("shape-star", "五角星", ["图标", "星", "装饰"], "M60 8 L73 44 L112 44 L81 66 L92 104 L60 81 L28 104 L39 66 L8 44 L47 44 Z", 120, 120, "#f5b301", "handdrawn"),
  shape("shape-heart", "爱心", ["图标", "心", "情感"], "M60 104 C20 76 10 54 10 38 C10 22 24 10 38 10 C48 10 56 16 60 24 C64 16 72 10 82 10 C96 10 110 22 110 38 C110 54 100 76 60 104 Z", 120, 120, "#ef476f", "handdrawn"),
  shape("shape-bolt", "闪电", ["图标", "能量", "科技"], "M68 4 L18 68 L54 68 L44 116 L102 46 L64 46 Z", 120, 120, "#ffd166"),
  shape("shape-play", "播放", ["图标", "媒体", "按钮"], "M30 16 L104 60 L30 104 Z", 120, 120, "#06d6a0"),
  shape("shape-quote", "引号", ["图标", "引用", "文字"], "M18 78 C18 46 38 26 66 22 L70 38 C54 42 44 52 42 66 L66 66 L66 100 L18 100 Z M72 78 C72 46 92 26 120 22 L124 38 C108 42 98 52 96 66 L120 66 L120 100 L72 100 Z", 140, 120, "#118ab2"),
  shape("shape-badge", "徽章圆", ["图标", "徽章", "圆形"], "M60 6 A54 54 0 1 1 59.9 6 Z", 120, 120, "#7b61ff"),
  shape("shape-line", "分隔线", ["装饰", "线", "极简"], "M0 8 H240 V16 H0 Z", 240, 24, "#94a3b8", "minimal"),
  shape("shape-arrow-right", "右箭头", ["图标", "箭头", "方向"], "M10 50 H80 V20 L120 60 L80 100 V70 H10 Z", 130, 120, "#2f6bff"),
  shape("shape-ring", "圆环", ["装饰", "圆", "几何"], "M60 8 A52 52 0 1 1 59.9 8 Z M60 28 A32 32 0 1 0 60.1 28 Z", 120, 120, "#0ea5e9"),
  shape("shape-square", "方框", ["装饰", "方形", "几何"], "M12 12 H108 V108 H12 Z", 120, 120, "#111827", "minimal"),
  /* ---- 第二批：边框/贴纸/分隔/色块/印章（C1/G4） ---- */
  shape("shape-border", "细线边框", ["边框", "线", "极简"], "M4 4 H236 V236 H4 Z M12 12 V228 H228 V12 Z", 240, 240, "#1f2937", "minimal"),
  shape("shape-sticker", "圆角贴纸", ["贴纸", "圆角", "装饰"], "M30 6 H210 A24 24 0 0 1 234 30 V210 A24 24 0 0 1 210 234 H30 A24 24 0 0 1 6 210 V30 A24 24 0 0 1 30 6 Z", 240, 240, "#ffe066", "handdrawn"),
  shape("shape-divider-wave", "波浪分隔", ["分隔", "波浪", "装饰"], "M0 12 C40 0 80 24 120 12 C160 0 200 24 240 12 V24 H0 Z", 240, 32, "#2f6bff", "handdrawn"),
  shape("shape-blob", "有机色块", ["色块", "有机", "装饰"], "M122 10 C170 4 226 34 232 86 C238 138 206 178 168 216 C130 254 78 250 42 216 C6 182 4 126 18 82 C32 38 74 16 122 10 Z", 240, 260, "#f49ac2", "handdrawn"),
  shape("shape-seal", "印章环", ["印章", "徽章", "国潮"], "M120 6 A114 114 0 1 1 119.9 6 Z M120 30 A90 90 0 1 0 120.1 30 Z", 240, 240, "#b91c1c", "retro"),
];
