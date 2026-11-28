/*
 * Canvas 素材 registry 单源 —— packages/canvas-assets/src/registry.ts
 *
 * background/font/shape 的内置数据、过滤、摘要与分页都在这里；
 * 导入/生成资产由 apps/canvas 复用同一套类型与摘要规则。
 */
import type { Asset, AssetQuery, AssetSummary, AssetType, Page, Recipe, RecipeSummary } from "./types.ts";
import { SUPPORTED_RECIPE_REQUIRES } from "./types.ts";
import { BUILTIN_BACKGROUNDS } from "./backgrounds.ts";
import { BUILTIN_SHAPES } from "./shapes.ts";
import { BUILTIN_FONTS } from "./fonts.ts";

export const BUILTIN_ASSETS: Asset[] = [...BUILTIN_BACKGROUNDS, ...BUILTIN_SHAPES, ...BUILTIN_FONTS];

const BY_ID = new Map(BUILTIN_ASSETS.map((asset) => [asset.id, asset]));

export function getBuiltinAsset(id: string): Asset | null {
  return BY_ID.get(id) ?? null;
}

export function filterAssets(assets: Asset[], query: AssetQuery = {}): Asset[] {
  const q = query.q?.trim().toLowerCase();
  return assets.filter((asset) => {
    if (query.type && asset.type !== query.type) return false;
    if (query.style && asset.style !== query.style) return false;
    if (q && !`${asset.id} ${asset.name} ${asset.tags.join(" ")} ${asset.style}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

/** 摘要：不返回 dataUrl/fontUrl/satoriUrl，避免把大段字节塞进上下文。 */
export function assetSummary(asset: Asset): AssetSummary {
  const { dataUrl: _dataUrl, fontUrl: _fontUrl, satoriUrl: _satoriUrl, ...rest } = asset;
  return rest;
}

export function assetTypeCounts(assets: Asset[]): Record<AssetType, number> {
  return {
    background: assets.filter((a) => a.type === "background").length,
    shape: assets.filter((a) => a.type === "shape").length,
    font: assets.filter((a) => a.type === "font").length,
  };
}

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

export function parseCursor(cursor: unknown): number {
  if (cursor === undefined || cursor === null || cursor === "") return 0;
  const n = Number(cursor);
  if (!Number.isFinite(n) || n < 0) throw new Error(`cursor 非法：${String(cursor)}`);
  return Math.floor(n);
}

export function parseLimit(limit: unknown, fallback = DEFAULT_LIMIT): number {
  if (limit === undefined || limit === null) return fallback;
  const n = Number(limit);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`limit 非法：${String(limit)}`);
  return Math.min(MAX_LIMIT, Math.floor(n));
}

export function paginate<T>(items: T[], cursor: unknown, limit: unknown, fallback = DEFAULT_LIMIT): Page<T> {
  const offset = parseCursor(cursor);
  const size = parseLimit(limit, fallback);
  const slice = items.slice(offset, offset + size);
  const next = offset + slice.length < items.length ? String(offset + slice.length) : null;
  return { items: slice, total: items.length, nextCursor: next };
}

export function listBuiltinAssets(query: AssetQuery = {}): Asset[] {
  return filterAssets(BUILTIN_ASSETS, query);
}

export function recipeSummary(recipe: Recipe): RecipeSummary {
  const { spec: _spec, ...rest } = recipe;
  return rest;
}

/**
 * `requires` 门：Canvas v1 不支持 WebGL/外部 filter/backdrop-filter 等能力；
 * 非空 requires 一律拒绝（人类可读原因），不得静默渲染成坏图。
 */
export function assertRecipeSupported(recipe: Pick<Recipe, "id" | "requires">): void {
  const unsupported = (recipe.requires ?? []).filter((need) => !SUPPORTED_RECIPE_REQUIRES.has(need));
  if (unsupported.length > 0) {
    throw new Error(
      `recipe ${recipe.id} 需要 Canvas v1 不支持的能力：${unsupported.join(", ")}；` +
        `请改用内置配方/去掉 requires，或等 Canvas Studio（不支持的 CSS/WebGL 能力）`,
    );
  }
}
