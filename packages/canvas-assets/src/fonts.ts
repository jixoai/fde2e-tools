/*
 * Canvas 内置字体 —— packages/canvas-assets/src/fonts.ts
 *
 * 全部 OFL-1.1，随站点同源分发（apps/canvas/public/fonts/），零境外 CDN。
 * - fontUrl：text_to_svg / font_info / 浏览器 @font-face 用（WOFF2）；
 * - satoriUrl：Satori 原生排版用（TTF/OTF，按需懒加载）；
 * - 字体字节不内联进首屏 bundle。
 */
import type { Asset } from "./types.ts";

const font = (
  id: string,
  family: string,
  tags: string[],
  style: string,
  file: string,
  source: string,
  weights: number[] = [400],
): Asset => ({
  id,
  type: "font",
  name: `${family}（OFL-1.1 同源）`,
  tags: [style, "OFL", ...tags],
  style,
  license: "OFL-1.1",
  source,
  family,
  weights,
  fontUrl: `/fonts/${file}.woff2`,
  satoriUrl: `/fonts/${file}.ttf`,
});

export const BUILTIN_FONTS: Asset[] = [
  {
    id: "font-noto-sans-sc",
    type: "font",
    name: "Noto Sans SC（常用字 WOFF2 子集）",
    tags: ["minimal", "中文", "无衬线", "常用字", "OFL"],
    style: "minimal",
    license: "OFL-1.1",
    source: "https://fonts.google.com/noto/specimen/Noto+Sans+SC",
    family: "Noto Sans SC",
    weights: [400, 700],
    fontUrl: "/fonts/noto-sans-sc-regular.subset.woff2",
    satoriUrl: "/fonts/noto-sans-sc-regular.ttf",
  },
  font("font-inter", "Inter", ["英文", "无衬线", "现代", "UI"], "minimal", "inter", "https://fonts.google.com/specimen/Inter"),
  font(
    "font-jetbrains-mono",
    "JetBrains Mono",
    ["英文", "等宽", "代码", "科技"],
    "tech",
    "jetbrains-mono",
    "https://fonts.google.com/specimen/JetBrains+Mono",
  ),
  font("font-lato", "Lato", ["英文", "无衬线", "温和"], "handdrawn", "lato", "https://fonts.google.com/specimen/Lato"),
  font("font-literata", "Literata", ["英文", "衬线", "阅读"], "retro", "literata", "https://fonts.google.com/specimen/Literata"),
  font(
    "font-merriweather",
    "Merriweather",
    ["英文", "衬线", "经典"],
    "retro",
    "merriweather",
    "https://fonts.google.com/specimen/Merriweather",
  ),
  font(
    "font-montserrat",
    "Montserrat",
    ["英文", "无衬线", "几何", "海报"],
    "tech",
    "montserrat",
    "https://fonts.google.com/specimen/Montserrat",
  ),
  font(
    "font-open-sans",
    "Open Sans",
    ["英文", "无衬线", "中性"],
    "minimal",
    "open-sans",
    "https://fonts.google.com/specimen/Open+Sans",
  ),
  font(
    "font-source-sans-3",
    "Source Sans 3",
    ["英文", "无衬线", "清晰"],
    "minimal",
    "source-sans-3",
    "https://fonts.google.com/specimen/Source+Sans+3",
  ),
  font(
    "font-source-serif-4",
    "Source Serif 4",
    ["英文", "衬线", "编辑"],
    "retro",
    "source-serif-4",
    "https://fonts.google.com/specimen/Source+Serif+4",
  ),
];
