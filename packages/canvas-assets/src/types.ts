/*
 * Canvas 素材 registry 类型单源 —— packages/canvas-assets/src/types.ts
 *
 * 这里只放「可序列化的数据契约」，不放浏览器运行时（DOMPurify/fetch/Worker）。
 * apps/canvas 的运行时素材池（导入/生成）复用同一套 Asset/摘要/过滤规则。
 */

export type AssetType = "background" | "shape" | "font";

export interface Asset {
  id: string;
  type: AssetType;
  name: string;
  tags: string[];
  style: string;
  license: string;
  source: string;
  author?: string;
  width?: number;
  height?: number;
  /** background/shape：同源 SVG data URL */
  dataUrl?: string;
  /** font：同源 WOFF2/TTF URL */
  fontUrl?: string;
  /** font：Satori 可直接消费的 TTF/OTF URL（可选） */
  satoriUrl?: string;
  family?: string;
  weights?: number[];
  bytes?: number;
}

export type AssetSummary = Omit<Asset, "dataUrl" | "fontUrl" | "satoriUrl">;

/** recipe 的 spec 只要求可序列化；具体校验由 apps/canvas 的 spec 校验器负责。 */
export interface Recipe<T = unknown> {
  id: string;
  name: string;
  tags: string[];
  style: string;
  ratio: string;
  /** Canvas 不支持的能力（如 webgl/filter:url）；非空即拒绝渲染并给人类可读原因。 */
  requires: string[];
  spec: T;
}

export type RecipeSummary = Omit<Recipe, "spec">;

/** v1 明确支持的 recipe 能力；空集＝任何 requires 都视为不支持。 */
export const SUPPORTED_RECIPE_REQUIRES: ReadonlySet<string> = new Set<string>();

export interface AssetQuery {
  type?: AssetType;
  style?: string;
  q?: string;
}

export interface RecipeQuery {
  style?: string;
  q?: string;
}

export interface Page<T> {
  items: T[];
  total: number;
  nextCursor: string | null;
}
