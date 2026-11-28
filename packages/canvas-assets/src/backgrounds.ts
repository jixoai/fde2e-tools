/*
 * Canvas 内置背景 —— packages/canvas-assets/src/backgrounds.ts
 *
 * 全部为同源 SVG data URL（零外链、零网络）；渐变/网格/点阵/条纹/纸纹/噪点/
 * 光晕/波浪/几何拼贴由 SVG 原语与滤镜生成，不引入位图。
 */
import type { Asset } from "./types.ts";

export function svgDataUrl(svg: string): string {
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

function wrap(content: string, width = 1080, height = 1440): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${content}</svg>`;
}

function linearBackground(
  id: string,
  name: string,
  style: string,
  tags: string[],
  from: string,
  to: string,
  extra = "",
): Asset {
  return {
    id,
    type: "background",
    name,
    tags: [style, ...tags],
    style,
    license: "CC0",
    source: "builtin",
    width: 1080,
    height: 1440,
    dataUrl: svgDataUrl(
      wrap(
        `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="1080" height="1440" fill="url(#g)"/>${extra}`,
      ),
    ),
  };
}

function radialBackground(
  id: string,
  name: string,
  style: string,
  tags: string[],
  inner: string,
  outer: string,
  cx = "50%",
  cy = "35%",
): Asset {
  return {
    id,
    type: "background",
    name,
    tags: [style, ...tags],
    style,
    license: "CC0",
    source: "builtin",
    width: 1080,
    height: 1440,
    dataUrl: svgDataUrl(
      wrap(
        `<defs><radialGradient id="g" cx="${cx}" cy="${cy}" r="80%"><stop offset="0" stop-color="${inner}"/><stop offset="1" stop-color="${outer}"/></radialGradient></defs><rect width="1080" height="1440" fill="url(#g)"/>`,
      ),
    ),
  };
}

function dotsBackground(id: string, name: string, style: string, tags: string[], bg: string, dot: string): Asset {
  return {
    id,
    type: "background",
    name,
    tags: [style, ...tags],
    style,
    license: "CC0",
    source: "builtin",
    width: 1080,
    height: 1440,
    dataUrl: svgDataUrl(
      wrap(
        `<defs><pattern id="d" width="36" height="36" patternUnits="userSpaceOnUse"><circle cx="4" cy="4" r="2.5" fill="${dot}"/></pattern></defs><rect width="1080" height="1440" fill="${bg}"/><rect width="1080" height="1440" fill="url(#d)" opacity=".65"/>`,
      ),
    ),
  };
}

function stripeBackground(id: string, name: string, style: string, tags: string[], bg: string, stripe: string): Asset {
  return {
    id,
    type: "background",
    name,
    tags: [style, ...tags],
    style,
    license: "CC0",
    source: "builtin",
    width: 1080,
    height: 1440,
    dataUrl: svgDataUrl(
      wrap(
        `<defs><pattern id="s" width="64" height="64" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="32" height="64" fill="${stripe}"/></pattern></defs><rect width="1080" height="1440" fill="${bg}"/><rect width="1080" height="1440" fill="url(#s)" opacity=".5"/>`,
      ),
    ),
  };
}

function gridBackground(id: string, name: string, style: string, tags: string[], bg: string, line: string): Asset {
  return {
    id,
    type: "background",
    name,
    tags: [style, ...tags],
    style,
    license: "CC0",
    source: "builtin",
    width: 1080,
    height: 1440,
    dataUrl: svgDataUrl(
      wrap(
        `<defs><pattern id="g" width="54" height="54" patternUnits="userSpaceOnUse"><path d="M54 0H0V54" fill="none" stroke="${line}" stroke-width="1"/></pattern></defs><rect width="1080" height="1440" fill="${bg}"/><rect width="1080" height="1440" fill="url(#g)" opacity=".7"/>`,
      ),
    ),
  };
}

function paperBackground(id: string, name: string, style: string, tags: string[], base: string, tint: string): Asset {
  return {
    id,
    type: "background",
    name,
    tags: [style, ...tags],
    style,
    license: "CC0",
    source: "builtin",
    width: 1080,
    height: 1440,
    dataUrl: svgDataUrl(
      wrap(
        `<defs><filter id="p" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="7"/><feColorMatrix type="saturate" values="0"/><feComponentTransfer><feFuncA type="linear" slope=".08"/></feComponentTransfer></filter><radialGradient id="w" cx="20%" cy="12%" r="90%"><stop offset="0" stop-color="${tint}" stop-opacity=".55"/><stop offset="1" stop-color="${base}" stop-opacity="0"/></radialGradient></defs><rect width="1080" height="1440" fill="${base}"/><rect width="1080" height="1440" fill="url(#w)"/><rect width="1080" height="1440" filter="url(#p)" opacity=".5"/>`,
      ),
    ),
  };
}

function noiseBackground(id: string, name: string, style: string, tags: string[], base: string): Asset {
  return {
    id,
    type: "background",
    name,
    tags: [style, ...tags],
    style,
    license: "CC0",
    source: "builtin",
    width: 1080,
    height: 1440,
    dataUrl: svgDataUrl(
      wrap(
        `<defs><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".65" numOctaves="3" seed="3"/><feColorMatrix type="saturate" values="0"/></filter></defs><rect width="1080" height="1440" fill="${base}"/><rect width="1080" height="1440" filter="url(#n)" opacity=".14"/>`,
      ),
    ),
  };
}

function waveBackground(id: string, name: string, style: string, tags: string[], sky: string, sea: string): Asset {
  return {
    id,
    type: "background",
    name,
    tags: [style, ...tags],
    style,
    license: "CC0",
    source: "builtin",
    width: 1080,
    height: 1440,
    dataUrl: svgDataUrl(
      wrap(
        `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky}"/><stop offset="1" stop-color="${sea}"/></linearGradient></defs><rect width="1080" height="1440" fill="url(#sky)"/><path d="M0 980 C180 900 300 1060 480 980 C660 900 780 1060 960 980 C1010 956 1050 948 1080 950 V1440 H0 Z" fill="${sea}" opacity=".55"/><path d="M0 1100 C200 1030 340 1170 540 1100 C740 1030 880 1170 1080 1100 V1440 H0 Z" fill="${sea}" opacity=".8"/>`,
      ),
    ),
  };
}

function meshBackground(
  id: string,
  name: string,
  style: string,
  tags: string[],
  base: string,
  c1: string,
  c2: string,
  c3: string,
): Asset {
  return {
    id,
    type: "background",
    name,
    tags: [style, ...tags],
    style,
    license: "CC0",
    source: "builtin",
    width: 1080,
    height: 1440,
    dataUrl: svgDataUrl(
      wrap(
        `<defs><radialGradient id="a" cx="18%" cy="16%" r="62%"><stop offset="0" stop-color="${c1}" stop-opacity=".85"/><stop offset="1" stop-color="${c1}" stop-opacity="0"/></radialGradient><radialGradient id="b" cx="86%" cy="34%" r="58%"><stop offset="0" stop-color="${c2}" stop-opacity=".75"/><stop offset="1" stop-color="${c2}" stop-opacity="0"/></radialGradient><radialGradient id="c" cx="48%" cy="92%" r="66%"><stop offset="0" stop-color="${c3}" stop-opacity=".7"/><stop offset="1" stop-color="${c3}" stop-opacity="0"/></radialGradient></defs><rect width="1080" height="1440" fill="${base}"/><rect width="1080" height="1440" fill="url(#a)"/><rect width="1080" height="1440" fill="url(#b)"/><rect width="1080" height="1440" fill="url(#c)"/>`,
      ),
    ),
  };
}

function blobBackground(id: string, name: string, style: string, tags: string[], base: string, blobs: string[]): Asset {
  return {
    id,
    type: "background",
    name,
    tags: [style, ...tags],
    style,
    license: "CC0",
    source: "builtin",
    width: 1080,
    height: 1440,
    dataUrl: svgDataUrl(
      wrap(
        `<rect width="1080" height="1440" fill="${base}"/>${blobs.join("")}`,
      ),
    ),
  };
}

export const BUILTIN_BACKGROUNDS: Asset[] = [
  {
    id: "bg-deep-space",
    type: "background",
    name: "深空光晕",
    tags: ["tech", "科技", "深色", "光晕", "渐变"],
    style: "tech",
    license: "CC0",
    source: "builtin",
    width: 1080,
    height: 1440,
    dataUrl: svgDataUrl(
      wrap(
        `<defs><radialGradient id="a" cx="20%" cy="10%" r="80%"><stop offset="0" stop-color="#1b3a7a"/><stop offset="1" stop-color="#0b1020"/></radialGradient><radialGradient id="b" cx="80%" cy="85%" r="70%"><stop offset="0" stop-color="#2f6bff" stop-opacity=".55"/><stop offset="1" stop-color="#0b1020" stop-opacity="0"/></radialGradient></defs><rect width="1080" height="1440" fill="url(#a)"/><rect width="1080" height="1440" fill="url(#b)"/>`,
      ),
    ),
  },
  {
    id: "bg-paper-grid",
    type: "background",
    name: "纸感网格",
    tags: ["minimal", "极简", "浅色", "网格", "纸感"],
    style: "minimal",
    license: "CC0",
    source: "builtin",
    width: 1080,
    height: 1440,
    dataUrl: svgDataUrl(
      wrap(
        `<rect width="1080" height="1440" fill="#f7f4ee"/><g stroke="#d9d2c5" stroke-width="1" opacity=".6">${Array.from({ length: 27 }, (_, i) => `<line x1="${i * 40}" y1="0" x2="${i * 40}" y2="1440"/>`).join("")}${Array.from({ length: 36 }, (_, i) => `<line x1="0" y1="${i * 40}" x2="1080" y2="${i * 40}"/>`).join("")}</g>`,
      ),
    ),
  },
  {
    id: "bg-warm-sunset",
    type: "background",
    name: "暖色日落",
    tags: ["handdrawn", "手绘", "暖色", "渐变", "柔和"],
    style: "handdrawn",
    license: "CC0",
    source: "builtin",
    width: 1080,
    height: 1440,
    dataUrl: svgDataUrl(
      wrap(
        `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd7a8"/><stop offset=".55" stop-color="#ff9a76"/><stop offset="1" stop-color="#7a3b5e"/></linearGradient></defs><rect width="1080" height="1440" fill="url(#g)"/><circle cx="780" cy="360" r="150" fill="#fff2cf" opacity=".9"/>`,
      ),
    ),
  },
  linearBackground("bg-aurora", "极光渐变", "tech", ["深色", "渐变", "光晕"], "#071a2b", "#0f3d5c", '<circle cx="850" cy="260" r="260" fill="#2de2c8" opacity=".18"/><circle cx="200" cy="1180" r="320" fill="#7b61ff" opacity=".2"/>'),
  linearBackground("bg-ocean", "深海蓝", "minimal", ["蓝", "渐变", "冷静"], "#eaf4ff", "#b8d8f5"),
  linearBackground("bg-forest", "森林绿", "handdrawn", ["绿", "自然", "柔和"], "#e8f2e5", "#a8c8a0"),
  linearBackground("bg-sunset-soft", "柔光日落", "handdrawn", ["暖色", "渐变", "柔和"], "#fff1dc", "#f6b8a8"),
  linearBackground("bg-mono", "黑白极简", "minimal", ["黑白", "极简", "高级"], "#fafafa", "#d4d4d8"),
  linearBackground("bg-cyber", "赛博紫", "tech", ["紫", "深色", "霓虹"], "#160a2e", "#3b0f6b", '<rect x="0" y="1100" width="1080" height="2" fill="#ff4fd8" opacity=".6"/>'),
  linearBackground("bg-pastel", "奶油粉", "handdrawn", ["粉", "浅色", "可爱"], "#fff7f2", "#ffd9e2"),
  linearBackground("bg-ink", "水墨灰", "retro", ["灰", "国潮", "留白"], "#f4f1ea", "#cfc8ba"),
  linearBackground("bg-glass", "玻璃蓝", "tech", ["蓝", "玻璃", "浅色"], "#eef6ff", "#c9e2ff", '<rect x="80" y="120" width="920" height="1200" rx="48" fill="#ffffff" opacity=".18"/>'),
  dotsBackground("bg-dots-mono", "点阵纸", "minimal", ["点阵", "浅色", "网格"], "#faf9f6", "#b9b2a6"),
  stripeBackground("bg-stripes-blue", "蓝条纹", "retro", ["条纹", "蓝", "复古"], "#eef4ff", "#bcd3ff"),
  radialBackground("bg-glow-warm", "暖光晕", "handdrawn", ["光晕", "暖色", "柔和"], "#fff3cf", "#f6c3a8"),
  /* ---- 第二批：补齐 30 个开箱背景（C1/G4） ---- */
  paperBackground("bg-paper-fiber", "纤维纸纹", "minimal", ["纸纹", "浅色", "肌理"], "#f8f5ef", "#fff8e8"),
  paperBackground("bg-paper-warm", "暖纸纹", "handdrawn", ["纸纹", "暖色", "肌理"], "#fbf1e3", "#ffe6c7"),
  noiseBackground("bg-noise-mono", "黑白噪点", "minimal", ["噪点", "黑白", "颗粒"], "#e8e8e8"),
  noiseBackground("bg-noise-warm", "暖色颗粒", "retro", ["噪点", "暖色", "颗粒"], "#f3e3cf"),
  waveBackground("bg-waves-blue", "蓝色波浪", "tech", ["波浪", "蓝", "渐变"], "#dceeff", "#5a9bd8"),
  waveBackground("bg-waves-sand", "沙丘波浪", "handdrawn", ["波浪", "沙色", "自然"], "#fff4dd", "#e6b980"),
  gridBackground("bg-grid-dark", "深色网格", "tech", ["网格", "深色", "科技"], "#0e1626", "#243449"),
  gridBackground("bg-grid-paper", "浅色网格", "minimal", ["网格", "浅色", "极简"], "#fbfbf9", "#dcd8d0"),
  dotsBackground("bg-dots-warm", "暖色点阵", "handdrawn", ["点阵", "暖色", "柔和"], "#fff9f0", "#e3b892"),
  stripeBackground("bg-stripes-mono", "黑白条纹", "retro", ["条纹", "黑白", "复古"], "#f4f4f4", "#cfcfcf"),
  dotsBackground("bg-halftone", "半调网点", "retro", ["半调", "网点", "复古"], "#fff7e8", "#2b2b2b"),
  meshBackground("bg-mesh-cyan", "青蓝弥散", "tech", ["弥散", "青", "渐变"], "#081826", "#22d3ee", "#6366f1", "#0ea5e9"),
  meshBackground("bg-aurora-purple", "紫极光", "tech", ["极光", "紫", "深色"], "#12071f", "#a855f7", "#ec4899", "#6366f1"),
  radialBackground("bg-sunrise", "日出光轮", "handdrawn", ["日出", "暖色", "光晕"], "#ffe9b8", "#e88b6a", "50%", "28%"),
  radialBackground("bg-midnight", "午夜聚光", "tech", ["午夜", "深色", "聚光"], "#2d4a7a", "#050912", "50%", "22%"),
  meshBackground("bg-mesh-warm", "暖色弥散", "handdrawn", ["弥散", "暖色", "柔和"], "#fff3e6", "#ffb08a", "#ffd6a5", "#f7a1c4"),
  blobBackground("bg-blob-pastel", "奶油色块", "handdrawn", ["色块", "奶油", "柔和"], "#fff8f0", [
    '<circle cx="210" cy="260" r="260" fill="#ffd6e0" opacity=".8"/>',
    '<ellipse cx="880" cy="420" rx="300" ry="220" fill="#cde7ff" opacity=".75"/>',
    '<path d="M0 1180 C260 980 520 1320 1080 1040 V1440 H0 Z" fill="#e7f6d8" opacity=".9"/>',
  ]),
];
