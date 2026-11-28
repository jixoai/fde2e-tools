/*
 * Canvas 素材运行时 —— apps/canvas/src/assets.ts
 *
 * 内置素材（背景/形状/字体）的类型、数据、过滤与摘要来自
 * `@fde2e-tools/canvas-assets`（registry 单源）；本文件只负责浏览器运行时：
 * - 导入素材：图片缩放/压缩、SVG DOMPurify 清洗、字体走 font_info；
 * - 生成素材（Paper Shaders/预处理/图标）：与导入同池，UI 订阅即时可见。
 * provenance 只记录，不阻断。
 */
import DOMPurify from "dompurify";
import {
  BUILTIN_ASSETS,
  assetSummary as summarizeAsset,
  filterAssets,
  getBuiltinAsset,
  svgDataUrl,
  type Asset,
  type AssetSummary,
  type AssetType,
} from "@fde2e-tools/canvas-assets";
import { validateFetchableUrl } from "./spec";
import { fontInfo } from "./font-client";

export type { Asset, AssetType } from "@fde2e-tools/canvas-assets";
export { svgDataUrl } from "@fde2e-tools/canvas-assets";

const imported = new Map<string, Asset>();
let seq = 0;

/* ---------------- 生成资产（Paper Shaders）与订阅 ----------------
 * 生成资产与导入资产同池（imported Map），list_assets/get_asset/assetSummary
 * 自动可见；subscribeAssets 在导入/生成变化时通知 UI（AI 生成 → 人类立即看到）。 */
const assetListeners = new Set<() => void>();

function notifyAssets(): void {
  for (const fn of assetListeners) fn();
}

/** 订阅素材库变化（导入/生成）；立即回调一次当前状态，返回取消订阅函数。 */
export function subscribeAssets(listener: () => void): () => void {
  assetListeners.add(listener);
  listener();
  return () => {
    assetListeners.delete(listener);
  };
}

/** 列出全部 shader 生成资产（source 以 shader: 开头），按生成顺序。 */
export function listGeneratedAssets(): Asset[] {
  return [...imported.values()].filter((a) => a.source.startsWith("shader:"));
}

/** 列出全部非内置来源资产（导入/生成/预处理产物），按生成顺序。 */
export function listImportedAssets(): Asset[] {
  return [...imported.values()];
}

export interface RegisterGeneratedAssetInput {
  dataUrl: string;
  width: number;
  height: number;
  name?: string;
  tags?: string[];
  /** 预设链（如 ["mesh-sunset", "glass-prism"]）；shader 资产用于生成 source/名称 */
  chain?: string[];
  /** 产物类型：background（shader/image）或 shape（icon/text）。缺省 background。 */
  type?: "background" | "shape";
  /** 显式 provenance（如 icon:lucide/star、text:inter、preprocess:...）；缺省 shader:<chain> */
  source?: string;
  license?: string;
  style?: string;
}

/**
 * 注册生成资产。
 * - 缺省保持 shader 语义：type=background / license=generated / source=shader:<chain>；
 * - 图标/文本/预处理产物用 type=shape + 显式 source 记录 provenance；
 * - id 前缀：shader 走 `shader-<n>`（E2E 既有契约），其它走 `gen-<n>`。
 */
export function registerGeneratedAsset(input: RegisterGeneratedAssetInput): Asset {
  const chain = input.chain && input.chain.length > 0 ? input.chain : ["unknown"];
  const isShader = !input.source || input.source.startsWith("shader:");
  const type = input.type ?? "background";
  const id = `${isShader && type === "background" ? "shader" : "gen"}-${++seq}`;
  const source = input.source ?? `shader:${chain.join(">")}`;
  const asset: Asset = {
    id,
    type,
    name: input.name?.trim() || (isShader ? `Shader ${chain.join(" > ")}` : source),
    tags: isShader
      ? ["generated", "shader", ...chain, ...(input.tags ?? [])]
      : ["generated", ...(input.tags ?? [])],
    style: input.style ?? (isShader ? "shader" : "generated"),
    license: input.license ?? "generated",
    source,
    width: input.width,
    height: input.height,
    dataUrl: input.dataUrl,
    bytes: bytesOfDataUrl(input.dataUrl),
  };
  imported.set(id, asset);
  notifyAssets();
  return asset;
}

export function listAssets(opts: { type?: AssetType; style?: string; q?: string } = {}): Asset[] {
  return filterAssets([...BUILTIN_ASSETS, ...imported.values()], opts);
}

export function getAsset(id: string): Asset | null {
  return imported.get(id) ?? getBuiltinAsset(id) ?? null;
}

export function assetSummary(a: Asset): AssetSummary {
  return summarizeAsset(a);
}

function bytesOfDataUrl(dataUrl: string): number {
  const comma = dataUrl.indexOf(",");
  if (comma < 0) return 0;
  const meta = dataUrl.slice(0, comma);
  const payload = dataUrl.slice(comma + 1);
  if (/;base64/i.test(meta)) {
    const padding = payload.endsWith("==") ? 2 : payload.endsWith("=") ? 1 : 0;
    return Math.max(0, Math.floor((payload.length * 3) / 4) - padding);
  }
  return new TextEncoder().encode(decodeURIComponent(payload)).length;
}

function assertSafeSvg(text: string): void {
  if (/@import/i.test(text)) throw new Error("SVG 不允许 @import");
  const bad = text.match(/url\(\s*['"]?(https?:|\/\/)/i);
  if (bad) throw new Error("SVG 不允许外部 url()");
  if (/(?:xlink:)?href\s*=\s*["']\s*(?:https?:)?\/\//i.test(text)) throw new Error("SVG 不允许外部 href");
  if (/<script[\s>]/i.test(text)) throw new Error("SVG 不允许 script");
  if (/\son[a-z]+\s*=/i.test(text)) throw new Error("SVG 不允许事件属性");
}

async function importImage(url: string, name: string | undefined, maxWidth: number, maxHeight: number): Promise<Asset> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`图片加载失败（HTTP ${res.status}）`);
  const blob = await res.blob();
  if (!blob.type.startsWith("image/")) throw new Error(`不是图片（${blob.type || "unknown"}）`);
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, maxWidth / bitmap.width, maxHeight / bitmap.height);
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas 2d 不可用");
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  const keepPng = blob.type === "image/png" || blob.type === "image/webp";
  const dataUrl = keepPng ? canvas.toDataURL("image/png") : canvas.toDataURL("image/jpeg", 0.85);
  const id = `img-${++seq}`;
  return {
    id,
    type: "background",
    name: name || id,
    tags: ["imported", "image"],
    style: "imported",
    license: "user",
    source: url,
    width: w,
    height: h,
    dataUrl,
    bytes: bytesOfDataUrl(dataUrl),
  };
}

async function importSvg(url: string, name: string | undefined): Promise<Asset> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`SVG 加载失败（HTTP ${res.status}）`);
  const text = await res.text();
  assertSafeSvg(text);
  const clean = DOMPurify.sanitize(text, { USE_PROFILES: { svg: true, svgFilters: true } });
  assertSafeSvg(clean);
  const id = `svg-${++seq}`;
  const dataUrl = svgDataUrl(clean);
  return {
    id,
    type: "shape",
    name: name || id,
    tags: ["imported", "svg"],
    style: "imported",
    license: "user",
    source: url,
    dataUrl,
    bytes: bytesOfDataUrl(dataUrl),
  };
}

export async function importAsset(req: {
  url: string;
  type: "image" | "svg" | "font";
  name?: string;
  maxWidth?: number;
  maxHeight?: number;
  source?: string;
  license?: string;
  author?: string;
}): Promise<Asset> {
  validateFetchableUrl(req.url, "import_asset.url");
  if (req.type === "font") {
    const info = await fontInfo(req.url);
    const id = `font-${++seq}`;
    const asset: Asset = {
      id,
      type: "font",
      name: req.name || info.family,
      tags: ["imported", "font"],
      style: "imported",
      license: req.license ?? "user",
      source: req.source ?? req.url,
      ...(req.author !== undefined ? { author: req.author } : {}),
      fontUrl: req.url,
      family: info.family,
      weights: [400, 700],
    };
    imported.set(id, asset);
    notifyAssets();
    return asset;
  }
  const asset =
    req.type === "svg"
      ? await importSvg(req.url, req.name)
      : await importImage(
          req.url,
          req.name,
          Math.min(4096, Math.max(16, req.maxWidth ?? 1600)),
          Math.min(4096, Math.max(16, req.maxHeight ?? 1600)),
        );
  asset.source = req.source ?? asset.source;
  asset.license = req.license ?? asset.license;
  if (req.author !== undefined) asset.author = req.author;
  imported.set(asset.id, asset);
  notifyAssets();
  return asset;
}
