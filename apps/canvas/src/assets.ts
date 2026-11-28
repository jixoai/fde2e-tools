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

export interface ImportWarning {
  code: "resized" | "compressed" | "target_bytes_unmet" | "svg_sanitized";
  message: string;
}

export interface ImportedAssetResult {
  asset: Asset;
  warnings: ImportWarning[];
}

/** 素材 fetch：禁止自动跟随重定向；逐跳复验协议/私网/本机门（P1 SSRF）。 */
async function fetchValidatedAsset(startUrl: string): Promise<Response> {
  let current = new URL(startUrl);
  for (let hop = 0; hop <= 5; hop += 1) {
    validateFetchableUrl(current.toString(), "import_asset.url");
    const res = await fetch(current, { redirect: "manual", signal: AbortSignal.timeout(30_000) });
    if (res.type === "opaqueredirect" || res.status === 0) {
      throw new Error("素材重定向被拒绝（不跟随 3xx，防 SSRF；请使用直链）");
    }
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const location = res.headers.get("location");
      void res.body?.cancel().catch(() => {});
      if (!location) throw new Error(`素材重定向（${res.status}）缺 location`);
      current = new URL(location, current);
      continue;
    }
    return res;
  }
  throw new Error("素材重定向超过 5 跳");
}

async function importImage(
  url: string,
  name: string | undefined,
  maxWidth: number,
  maxHeight: number,
  targetBytes: number | undefined,
): Promise<ImportedAssetResult> {
  const res = await fetchValidatedAsset(url);
  if (!res.ok) throw new Error(`图片加载失败（HTTP ${res.status}）`);
  const blob = await res.blob();
  if (!blob.type.startsWith("image/")) throw new Error(`不是图片（${blob.type || "unknown"}）`);
  const bitmap = await createImageBitmap(blob);
  try {
    const initialScale = Math.min(1, maxWidth / bitmap.width, maxHeight / bitmap.height);
    let w = Math.max(1, Math.round(bitmap.width * initialScale));
    let h = Math.max(1, Math.round(bitmap.height * initialScale));
    const warnings: ImportWarning[] = [];
    if (initialScale < 1) {
      warnings.push({ code: "resized", message: `图片按 maxWidth/maxHeight 缩放到 ${w}×${h}` });
    }
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas 2d 不可用");
    const draw = () => {
      canvas.width = w;
      canvas.height = h;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(bitmap, 0, 0, w, h);
    };
    draw();
    const keepPng = blob.type === "image/png" || blob.type === "image/webp";
    let format: "png" | "jpeg" | "webp" = keepPng ? "png" : "jpeg";
    let quality = keepPng ? 0.92 : 0.85;
    let dataUrl = format === "png" ? canvas.toDataURL("image/png") : canvas.toDataURL(`image/${format}`, quality);
    let bytes = bytesOfDataUrl(dataUrl);
    if (targetBytes !== undefined && targetBytes > 0 && bytes > targetBytes) {
      let compressed = false;
      let resized = false;
      for (let i = 0; i < 24 && bytes > targetBytes; i += 1) {
        if (format === "png") {
          format = "webp";
          quality = 0.9;
          compressed = true;
        } else if (quality > 0.4) {
          quality = Math.max(0.4, Number((quality - 0.1).toFixed(2)));
          compressed = true;
        } else if (w > 64 || h > 64) {
          w = Math.max(32, Math.round(w * 0.8));
          h = Math.max(32, Math.round(h * 0.8));
          draw();
          quality = 0.85;
          resized = true;
        } else {
          break;
        }
        dataUrl = canvas.toDataURL(`image/${format}`, quality);
        bytes = bytesOfDataUrl(dataUrl);
      }
      if (compressed) warnings.push({ code: "compressed", message: `为满足 targetBytes 已改用 ${format}（q=${quality}）` });
      if (resized) warnings.push({ code: "resized", message: `为满足 targetBytes 进一步缩放到 ${w}×${h}` });
      if (bytes > targetBytes) {
        warnings.push({ code: "target_bytes_unmet", message: `压缩到下限仍为 ${bytes} 字节（目标 ${targetBytes}）` });
      }
    }
    const id = `img-${++seq}`;
    return {
      asset: {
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
        bytes,
      },
      warnings,
    };
  } finally {
    bitmap.close?.();
  }
}

async function importSvg(
  url: string,
  name: string | undefined,
  targetBytes: number | undefined,
): Promise<ImportedAssetResult> {
  const res = await fetchValidatedAsset(url);
  if (!res.ok) throw new Error(`SVG 加载失败（HTTP ${res.status}）`);
  const text = await res.text();
  assertSafeSvg(text);
  const clean = DOMPurify.sanitize(text, { USE_PROFILES: { svg: true, svgFilters: true } });
  assertSafeSvg(clean);
  const warnings: ImportWarning[] = [];
  if (clean !== text) warnings.push({ code: "svg_sanitized", message: "SVG 已移除脚本/事件/外部引用等不安全内容" });
  const id = `svg-${++seq}`;
  const dataUrl = svgDataUrl(clean);
  const bytes = bytesOfDataUrl(dataUrl);
  if (targetBytes !== undefined && targetBytes > 0 && bytes > targetBytes) {
    warnings.push({ code: "target_bytes_unmet", message: `SVG 不转栅格，当前 ${bytes} 字节（目标 ${targetBytes}）` });
  }
  return {
    asset: {
      id,
      type: "shape",
      name: name || id,
      tags: ["imported", "svg"],
      style: "imported",
      license: "user",
      source: url,
      dataUrl,
      bytes,
    },
    warnings,
  };
}

export async function importAssetDetailed(req: {
  url: string;
  type: "image" | "svg" | "font";
  name?: string;
  maxWidth?: number;
  maxHeight?: number;
  targetBytes?: number;
  source?: string;
  license?: string;
  author?: string;
}): Promise<ImportedAssetResult> {
  validateFetchableUrl(req.url, "import_asset.url");
  const warnings: ImportWarning[] = [];
  if (req.type === "font") {
    const info = await fontInfo(req.url);
    const id = `font-${++seq}`;
    if (req.targetBytes !== undefined && req.targetBytes > 0 && info.bytes > req.targetBytes) {
      warnings.push({ code: "target_bytes_unmet", message: `字体不转码，当前 ${info.bytes} 字节（目标 ${req.targetBytes}）` });
    }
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
      weights: [info.weight],
      bytes: info.bytes,
    };
    imported.set(id, asset);
    notifyAssets();
    return { asset, warnings };
  }
  const result =
    req.type === "svg"
      ? await importSvg(req.url, req.name, req.targetBytes)
      : await importImage(
          req.url,
          req.name,
          Math.min(4096, Math.max(16, req.maxWidth ?? 1600)),
          Math.min(4096, Math.max(16, req.maxHeight ?? 1600)),
          req.targetBytes,
        );
  const { asset } = result;
  asset.source = req.source ?? asset.source;
  asset.license = req.license ?? asset.license;
  if (req.author !== undefined) asset.author = req.author;
  imported.set(asset.id, asset);
  notifyAssets();
  return { asset, warnings: [...warnings, ...result.warnings] };
}

export async function importAsset(req: {
  url: string;
  type: "image" | "svg" | "font";
  name?: string;
  maxWidth?: number;
  maxHeight?: number;
  targetBytes?: number;
  source?: string;
  license?: string;
  author?: string;
}): Promise<Asset> {
  return (await importAssetDetailed(req)).asset;
}
