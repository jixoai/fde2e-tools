/*
 * 字体能力警告 —— apps/canvas/src/font-warnings.ts
 *
 * 纯函数，便于 Node 单测：不依赖 fontkit/browser。
 * - 彩色字体：只取轮廓，颜色层不进 path；
 * - 变量字体：未传 axes 时按默认轴值；
 * - 复杂脚本：fontkit 基础 shaping，不等同 HarfBuzz 完整排版。
 */

export interface FontCapabilities {
  COLR?: unknown;
  CPAL?: unknown;
  sbix?: unknown;
  variationAxes?: Record<string, unknown>;
}

export interface FontWarning {
  code: string;
  message: string;
}

const COMPLEX_SCRIPT_RE = /[\u0590-\u08FF\u0900-\u0DFF\u0E00-\u0EFF\u1000-\u109F\u1780-\u17FF]/;

export function collectFontWarnings(
  font: FontCapabilities,
  text: string,
  axes?: Record<string, number>,
): FontWarning[] {
  const warnings: FontWarning[] = [];
  if (font.COLR || font.CPAL || font.sbix) {
    warnings.push({
      code: "color_font",
      message: "彩色字体只提取轮廓路径：COLR/CPAL/sbix 颜色层不会进入 SVG path，请用普通静态字体或先栅格化",
    });
  }
  if (font.variationAxes && Object.keys(font.variationAxes).length > 0 && (!axes || Object.keys(axes).length === 0)) {
    warnings.push({
      code: "variable_font",
      message: "变量字体按默认轴值出 path；需要其它字重/宽度请传 axes（如 {wght:700}）",
    });
  }
  if (COMPLEX_SCRIPT_RE.test(text)) {
    warnings.push({
      code: "complex_script",
      message: "复杂脚本未接 HarfBuzz 完整 shaping：已按 fontkit 基础排版出 path，请用预览核对连写/位置",
    });
  }
  return warnings;
}
