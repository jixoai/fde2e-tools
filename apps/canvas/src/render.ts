/*
 * Canvas 渲染层 —— apps/canvas/src/render.ts
 *
 * Satori（standalone + layout.wasm）→ SVG；@resvg/resvg-wasm → PNG。
 * 字体：内置 Noto Sans SC Regular/Bold（同源 TTF），后续接 fontkit 用户字体。
 * 布局真值：onNodeDetected 直接给出 left/top/width/height/props/textContent。
 */
import { createElement, type ReactNode } from "react";
import satori, { init as initSatori } from "satori/standalone";
import layoutWasmUrl from "satori/layout.wasm?url";
import { initWasm as initResvgWasm, Resvg } from "@resvg/resvg-wasm";
import resvgWasmUrl from "@resvg/resvg-wasm/index_bg.wasm?url";
import notoRegularUrl from "../../../packages/shared/assets/fonts/NotoSansSC-Regular.ttf?url";
import notoBoldUrl from "../../../packages/shared/assets/fonts/NotoSansSC-Bold.ttf?url";
import { BUILTIN_FONTS } from "@fde2e-tools/canvas-assets";
import { normalizeSpec, type CanvasSpec, type SpecNode, type SpecWarning } from "./spec";
import { getAsset } from "./assets";
import { resolvePreprocess } from "./preprocess";

export const DEFAULT_FONT_FAMILY = "Noto Sans SC";

export interface LayoutNode {
  left: number;
  top: number;
  width: number;
  height: number;
  type: string;
  key?: string | number;
  props: Record<string, unknown>;
  textContent?: string;
}

export interface RenderPreprocessSummary {
  count: number;
  keys: string[];
  assetIds: Record<string, string>;
}

export interface RenderResult {
  spec: CanvasSpec;
  svg: string;
  nodes: LayoutNode[];
  warnings: SpecWarning[];
  /** 预处理摘要（无 preprocess 时 count=0） */
  preprocess: RenderPreprocessSummary;
}

export interface PngResult {
  bytes: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
}

let satoriReady: Promise<void> | null = null;
let resvgReady: Promise<void> | null = null;

interface SatoriFont {
  name: string;
  data: ArrayBuffer;
  weight: 400 | 700;
  style: "normal";
}

const fontCache = new Map<string, Promise<SatoriFont>>();
let notoReady: Promise<SatoriFont[]> | null = null;

async function ensureSatori(): Promise<void> {
  if (!satoriReady) {
    satoriReady = initSatori(fetch(layoutWasmUrl)).catch((e) => {
      satoriReady = null;
      throw e;
    });
  }
  return satoriReady;
}

async function ensureResvg(): Promise<void> {
  if (!resvgReady) {
    resvgReady = initResvgWasm(fetch(resvgWasmUrl)).catch((e) => {
      resvgReady = null;
      throw e;
    });
  }
  return resvgReady;
}

async function fetchFont(url: string, weight: 400 | 700, name = DEFAULT_FONT_FAMILY): Promise<SatoriFont> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`内置字体加载失败（${res.status}）：${url}`);
  return { name, data: await res.arrayBuffer(), weight, style: "normal" as const };
}

/** Noto Sans SC 是默认字体，始终可用（Regular/Bold 同源 TTF）。 */
function loadNoto(): Promise<SatoriFont[]> {
  if (!notoReady) {
    notoReady = Promise.all([fetchFont(notoRegularUrl, 400), fetchFont(notoBoldUrl, 700)]).catch((e) => {
      notoReady = null;
      throw e;
    });
  }
  return notoReady;
}

/** 收集 spec 里出现的 fontFamily（含嵌套 style），只加载命中的内置 Satori 字体。 */
function collectFontFamilies(node: SpecNode | string, out = new Set<string>()): Set<string> {
  if (typeof node === "string") return out;
  const style = node.props.style;
  if (style && typeof style === "object") {
    const raw = (style as Record<string, unknown>).fontFamily;
    if (typeof raw === "string") {
      for (const part of raw.split(",")) {
        const family = part.trim().replace(/^["']|["']$/g, "");
        if (family) out.add(family.toLowerCase());
      }
    }
  }
  const children = node.props.children;
  if (Array.isArray(children)) {
    for (const child of children) {
      if (typeof child !== "string") collectFontFamilies(child, out);
    }
  }
  return out;
}

async function loadFontsFor(spec: CanvasSpec): Promise<SatoriFont[]> {
  const families = collectFontFamilies(spec.root);
  families.add(DEFAULT_FONT_FAMILY.toLowerCase());
  const base = await loadNoto();
  const extras = BUILTIN_FONTS.filter(
    (asset) =>
      asset.type === "font" &&
      asset.id !== "font-noto-sans-sc" &&
      asset.satoriUrl &&
      families.has((asset.family ?? "").toLowerCase()),
  );
  const loaded = await Promise.all(
    extras.map((asset) => {
      const key = asset.satoriUrl!;
      let p = fontCache.get(key);
      if (!p) {
        p = fetchFont(key, 400, asset.family ?? DEFAULT_FONT_FAMILY).catch((e) => {
          fontCache.delete(key);
          throw e;
        });
        fontCache.set(key, p);
      }
      return p;
    }),
  );
  return [...base, ...loaded];
}

function resolveRefValue(value: string, preMap: Record<string, string>): string | null {
  if (value.startsWith("pre:")) {
    const key = value.slice("pre:".length);
    const id = preMap[key];
    if (!id) throw new Error(`pre:${key} 未在 preprocess 中解析（检查 key 与声明顺序）`);
    const asset = getAsset(id);
    if (!asset?.dataUrl) throw new Error(`pre:${key} → asset:${id} 不存在或没有图片数据`);
    return asset.dataUrl;
  }
  if (value.startsWith("asset:")) {
    const id = value.slice("asset:".length);
    const asset = getAsset(id);
    if (!asset?.dataUrl) {
      throw new Error(`asset:${id} 不存在或不是图片/SVG 素材（先 import_asset 或 list_assets）`);
    }
    return asset.dataUrl;
  }
  return null;
}

const INLINE_REF_RE = /url\(\s*(['"]?)((?:pre|asset):[A-Za-z0-9_-]+)\1\s*\)/g;

function resolveStyleRefs(style: Record<string, unknown>, preMap: Record<string, string>): void {
  for (const [key, value] of Object.entries(style)) {
    if (typeof value !== "string" || !value.includes("url(")) continue;
    style[key] = value.replace(INLINE_REF_RE, (whole, _q: string, ref: string) => {
      const resolved = resolveRefValue(ref, preMap);
      return resolved ? `url("${resolved}")` : whole;
    });
  }
}

function resolveAssetRefs(node: SpecNode, preMap: Record<string, string>): void {
  if (node.type === "img" && typeof node.props.src === "string") {
    const resolved = resolveRefValue(node.props.src, preMap);
    if (resolved) node.props.src = resolved;
  }
  // SVG 子树：href / xlink:href / src 也支持 pre:/asset:
  for (const key of ["href", "xlink:href", "src"] as const) {
    const value = node.props[key];
    if (typeof value === "string") {
      const resolved = resolveRefValue(value, preMap);
      if (resolved) node.props[key] = resolved;
    }
  }
  if (node.props.style && typeof node.props.style === "object") {
    resolveStyleRefs(node.props.style as Record<string, unknown>, preMap);
  }
  const children = node.props.children;
  if (Array.isArray(children)) {
    for (const child of children) {
      if (typeof child !== "string") resolveAssetRefs(child, preMap);
    }
  }
}

function toElement(node: SpecNode | string): ReactNode {
  if (typeof node === "string") return node;
  const props = { ...node.props } as Record<string, unknown>;
  const children = Array.isArray(props.children) ? (props.children as Array<SpecNode | string>) : [];
  delete props.children;
  return createElement(node.type, props, ...children.map(toElement));
}

export async function renderCanvas(rawSpec: unknown): Promise<RenderResult> {
  await ensureSatori();
  const { spec, warnings: specWarnings } = normalizeSpec(rawSpec);
  const preprocess = await resolvePreprocess(spec);
  resolveAssetRefs(spec.root, preprocess.assetIds);
  const fonts = await loadFontsFor(spec);
  const nodes: LayoutNode[] = [];
  const styleWarnings: SpecWarning[] = [];
  const svg = await satori(toElement(spec.root), {
    width: spec.width,
    height: spec.height,
    fonts,
    onNodeDetected: (node: LayoutNode) => {
      nodes.push({
        left: node.left,
        top: node.top,
        width: node.width,
        height: node.height,
        type: node.type,
        key: node.key,
        props: node.props ?? {},
        textContent: node.textContent,
      });
    },
    onStyleError: (e: Error) => {
      styleWarnings.push({ code: "style", message: e.message });
    },
  });
  const preprocessWarnings: SpecWarning[] = preprocess.warnings.map((message) => ({
    code: "preprocess",
    message,
  }));
  return {
    spec,
    svg,
    nodes,
    warnings: [...specWarnings, ...preprocessWarnings, ...styleWarnings],
    preprocess: {
      count: preprocess.count,
      keys: preprocess.keys,
      assetIds: preprocess.assetIds,
    },
  };
}

export async function svgToPng(
  svg: string,
  spec: CanvasSpec,
  opts: { scale?: number; background?: string } = {},
): Promise<PngResult> {
  await ensureResvg();
  const scale = Math.max(0.1, Math.min(4, opts.scale ?? 1));
  const width = Math.round(spec.width * scale);
  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: width },
    background: opts.background ?? "rgba(0,0,0,0)",
  });
  try {
    const image = resvg.render();
    try {
      return { bytes: Uint8Array.from(image.asPng()), width: image.width, height: image.height };
    } finally {
      image.free();
    }
  } finally {
    resvg.free();
  }
}

export function svgDataUrl(svg: string): string {
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}
