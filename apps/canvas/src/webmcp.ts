/*
 * Canvas WebMCP —— apps/canvas/src/webmcp.ts
 *
 * 工具面（v1 MVP）：
 * - render_card：JSON spec → Satori；返回 renderId/尺寸/摘要，不回整段 SVG；
 * - inspect_layout：布局真值 + blocking/advisory 警告；
 * - export_svg：自包含 SVG（inlinePaths 为 A3b 可选，未实现时显式报错）；
 * - export_canvas_png：单图 PNG 下载（避免与 pptx 的 export_png 同名不同义）；
 * - list_fonts / list_recipes / list_styles：摘要列表。
 * 失败统一 {ok:false, error}，execute 永不 reject。
 */
import { registerWebMCPTools, type WebMCPToolDef } from "@fde2e-tools/shared/webmcp";
import { downloadBlob, safeFilename } from "@fde2e-tools/shared/download";
import { renderCanvas, svgToPng, type RenderResult } from "./render";
import { inspectCanvas, inspectToText } from "./inspect";
import { fontGlyphs, fontInfo, textToSvg } from "./font-client";
import { assetSummary, getAsset, importAssetDetailed, listAssets, registerGeneratedAsset, type AssetType } from "./assets";
import { getRecipe, listRecipes, STYLES } from "./recipes";
import { BUILTIN_FONTS, assertRecipeSupported, paginate, recipeSummary } from "@fde2e-tools/canvas-assets";
import { listFontCatalog } from "./font-catalog";
import { ICON_LIBRARIES, getIcon, iconCount, searchIcons } from "./icons/catalog";
import { demoSummary, getDemo, listDemos } from "./demos";
import {
  ShaderError,
  getShaderPreset,
  listShaderPresets,
  presetSummary,
  validPresetIds,
  type ShaderFormat,
} from "./shaders/presets";
import { runShaderJob, resolveShaderSource, type ShaderOp, type ShaderStepResult } from "./shaders/chain";
import { loadImage } from "./shaders/render";

interface CanvasState {
  renderId: string;
  result: RenderResult;
  /** 原始输入 spec（未归一/未解析 asset: 引用）——页面输入框显示这份，避免大段 data URL */
  input: unknown;
}

let state: CanvasState | null = null;
let counter = 0;
type RenderListener = (state: CanvasState | null) => void;
const renderListeners = new Set<RenderListener>();
type InspectListener = (warnings: Array<{ code: string; message: string }>) => void;
const inspectListeners = new Set<InspectListener>();

/** 页面预览订阅：WebMCP 渲染与人类按钮共用同一份 state（AI 出图后 UI 立即刷新）。 */
export function subscribeRender(fn: RenderListener): () => void {
  renderListeners.add(fn);
  fn(state);
  return () => renderListeners.delete(fn);
}

/** inspect 订阅：AI 调 inspect_layout 后，页面同步显示同批布局警告。 */
export function subscribeInspect(fn: InspectListener): () => void {
  inspectListeners.add(fn);
  return () => inspectListeners.delete(fn);
}

export function getLastRender(): RenderResult | null {
  return state?.result ?? null;
}

export async function renderSpec(rawSpec: unknown): Promise<{ renderId: string; result: RenderResult; applied: boolean }> {
  // 并发渲染以「最后发起者」为准：先发起的慢渲染完成后不得覆盖后发起的 state
  // （线上实证：页面初始示例渲染晚于 AI render_card 完成，把导出尺寸改回示例值）。
  const ticket = ++counter;
  const result = await renderCanvas(rawSpec);
  const renderId = `r${ticket}`;
  const applied = ticket === counter;
  if (applied) {
    state = { renderId, result, input: rawSpec };
    for (const fn of renderListeners) fn(state);
  }
  return { renderId, result, applied };
}

function current(renderId?: string): RenderResult {
  if (!state) throw new Error("还没有渲染结果：先调用 render_card");
  if (renderId && renderId !== state.renderId) throw new Error(`renderId 不匹配（当前 ${state.renderId}）`);
  return state.result;
}

function fail(e: unknown): { ok: false; error: string; message: string; code?: string; key?: string } {
  const msg = e instanceof Error && e.message ? e.message : String(e);
  const code =
    e && typeof e === "object" && "code" in e && typeof (e as { code?: unknown }).code === "string"
      ? (e as { code: string }).code
      : undefined;
  const key =
    e && typeof e === "object" && "key" in e && typeof (e as { key?: unknown }).key === "string"
      ? (e as { key: string }).key
      : undefined;
  return { ok: false, error: msg, message: msg, ...(code ? { code } : {}), ...(key ? { key } : {}) };
}

function err(message: string): { ok: false; error: string; message: string } {
  return { ok: false, error: message, message };
}

/** 上下文预算（A6）：单工具结果 ≤64KB；超限降级/拒绝，不把大段 SVG/字符集塞进对话。 */
const RESULT_BUDGET_BYTES = 64 * 1024;
function withinBudget<T extends Record<string, unknown>>(
  payload: T,
  fallback?: Record<string, unknown>,
): T | Record<string, unknown> {
  const bytes = new TextEncoder().encode(JSON.stringify(payload)).length;
  if (bytes <= RESULT_BUDGET_BYTES) return payload;
  if (fallback !== undefined) return { ok: true, ...fallback, truncated: true, budgetBytes: bytes };
  return err(`结果超过 ${RESULT_BUDGET_BYTES} 字节预算（${bytes} bytes）；请缩小输入或分页读取`);
}

const FONTS = BUILTIN_FONTS.map((asset) => ({
  family: asset.family,
  weights: asset.weights ?? [400],
  source: "builtin" as const,
  license: asset.license,
  assetId: asset.id,
  satori: Boolean(asset.satoriUrl),
}));

/* ---------------- Paper Shaders 工具实现（工具与人类 UI 共用） ---------------- */

export interface ShaderAssetResult {
  assetId: string;
  width: number;
  height: number;
  format: ShaderFormat;
  bytes: number;
  steps: ShaderStepResult[];
  warnings: string[];
}

function requireShaderPreset(id: string) {
  const preset = getShaderPreset(id);
  if (!preset) {
    throw new ShaderError(
      "E_SHADER_UNKNOWN_PRESET",
      `未知预设：${id || "(空)"}；可用预设：${validPresetIds().join(", ")}`,
    );
  }
  return preset;
}

function shaderTags(tags: unknown): string[] | undefined {
  return Array.isArray(tags) ? tags.map(String) : undefined;
}

function shaderParams(params: unknown): Record<string, unknown> | undefined {
  if (params === undefined || params === null) return undefined;
  if (typeof params !== "object" || Array.isArray(params)) {
    throw new ShaderError("E_SHADER_BAD_PARAM", "params 必须是对象");
  }
  return params as Record<string, unknown>;
}

export async function generateBackgroundAsset(input: {
  preset: string;
  width?: number;
  height?: number;
  params?: unknown;
  format?: ShaderFormat;
  quality?: number;
  name?: string;
  tags?: unknown;
}): Promise<ShaderAssetResult> {
  const preset = requireShaderPreset(input.preset);
  if (preset.needsImage) {
    throw new ShaderError(
      "E_SHADER_SOURCE_REQUIRED",
      `预设 ${preset.id} 需要图片输入，请改用 apply_shader（sourceAssetId/sourceDataUrl）`,
    );
  }
  const result = await runShaderJob({
    width: input.width ?? preset.recommendedSize.width,
    height: input.height ?? preset.recommendedSize.height,
    chain: [{ preset: preset.id, params: shaderParams(input.params) }],
    format: input.format,
    quality: input.quality,
  });
  const asset = registerGeneratedAsset({
    dataUrl: result.dataUrl,
    width: result.width,
    height: result.height,
    name: input.name,
    tags: shaderTags(input.tags),
    chain: [preset.id],
  });
  return {
    assetId: asset.id,
    width: result.width,
    height: result.height,
    format: result.format,
    bytes: result.bytes,
    steps: result.steps,
    warnings: result.warnings,
  };
}

export async function applyShaderAsset(input: {
  preset: string;
  sourceAssetId?: string;
  sourceDataUrl?: string;
  width?: number;
  height?: number;
  params?: unknown;
  format?: ShaderFormat;
  quality?: number;
  name?: string;
  tags?: unknown;
}): Promise<ShaderAssetResult> {
  const preset = requireShaderPreset(input.preset);
  if (!preset.needsImage) {
    throw new ShaderError(
      "E_SHADER_BAD_PARAM",
      `预设 ${preset.id} 不消费图片，请改用 generate_background`,
    );
  }
  const hasAsset = typeof input.sourceAssetId === "string" && input.sourceAssetId.length > 0;
  const hasData = typeof input.sourceDataUrl === "string" && input.sourceDataUrl.length > 0;
  if (hasAsset && hasData) {
    throw new ShaderError("E_SHADER_BAD_PARAM", "sourceAssetId 与 sourceDataUrl 只能用一个");
  }
  if (!hasAsset && !hasData) {
    throw new ShaderError(
      "E_SHADER_SOURCE_REQUIRED",
      `预设 ${preset.id} 需要图片输入：sourceAssetId 或 sourceDataUrl 必填`,
    );
  }

  let source: string;
  let defaultWidth = preset.recommendedSize.width;
  let defaultHeight = preset.recommendedSize.height;
  if (hasAsset) {
    const asset = getAsset(input.sourceAssetId!);
    if (!asset?.dataUrl) {
      throw new ShaderError(
        "E_SHADER_SOURCE_REQUIRED",
        `source 素材不存在或不是图片：asset:${input.sourceAssetId}（先用 list_assets/get_asset 确认）`,
      );
    }
    source = `asset:${asset.id}`;
    defaultWidth = asset.width ?? defaultWidth;
    defaultHeight = asset.height ?? defaultHeight;
  } else {
    source = input.sourceDataUrl!;
    // data URL 未给尺寸时按源图真实尺寸；先校验 scheme 再 decode（禁止外部 URL）
    if (input.width === undefined || input.height === undefined) {
      const image = await loadImage(resolveShaderSource(source));
      defaultWidth = image.naturalWidth || defaultWidth;
      defaultHeight = image.naturalHeight || defaultHeight;
    }
  }

  const result = await runShaderJob({
    width: input.width ?? defaultWidth,
    height: input.height ?? defaultHeight,
    chain: [{ preset: preset.id, params: shaderParams(input.params), source }],
    format: input.format,
    quality: input.quality,
  });
  const asset = registerGeneratedAsset({
    dataUrl: result.dataUrl,
    width: result.width,
    height: result.height,
    name: input.name,
    tags: shaderTags(input.tags),
    chain: [preset.id],
  });
  return {
    assetId: asset.id,
    width: result.width,
    height: result.height,
    format: result.format,
    bytes: result.bytes,
    steps: result.steps,
    warnings: result.warnings,
  };
}

export async function shaderToAsset(input: {
  width: number;
  height: number;
  chain: ShaderOp[];
  format?: ShaderFormat;
  quality?: number;
  name?: string;
  tags?: unknown;
}): Promise<ShaderAssetResult> {
  const result = await runShaderJob({
    width: input.width,
    height: input.height,
    chain: input.chain,
    format: input.format,
    quality: input.quality,
  });
  const chainIds = Array.isArray(input.chain) ? input.chain.map((op) => String(op?.preset ?? "")) : [];
  const asset = registerGeneratedAsset({
    dataUrl: result.dataUrl,
    width: result.width,
    height: result.height,
    name: input.name,
    tags: shaderTags(input.tags),
    chain: chainIds,
  });
  return {
    assetId: asset.id,
    width: result.width,
    height: result.height,
    format: result.format,
    bytes: result.bytes,
    steps: result.steps,
    warnings: result.warnings,
  };
}

function buildTools(): WebMCPToolDef[] {
  return [
    {
      name: "render_card",
      title: "渲染画布",
      description:
        "按 JSON spec 用 Satori 渲染固定尺寸画布。spec={width,height,background?,preprocess?,root}；root 是 React element 形状，children 必须在 props.children。" +
        "preprocess 可声明 shader/icon/image/text 素材并在节点里用 pre:<key> 引用（渲染前异步生成，返回 preprocess 摘要）。" +
        "返回 renderId/尺寸/摘要/警告，不返回整段 SVG；需要 SVG 用 export_svg。",
      inputSchema: {
        type: "object",
        properties: {
          spec: { type: "object", description: "Canvas spec（width/height/root）" },
        },
        required: ["spec"],
        additionalProperties: false,
      },
      annotations: { untrustedContentHint: true },
      async execute(input) {
        try {
          const { renderId, result } = await renderSpec(input.spec);
          const warnings = result.warnings.slice(0, 50);
          return withinBudget({
            ok: true,
            renderId,
            width: result.spec.width,
            height: result.spec.height,
            summary: {
              nodes: result.nodes.length,
              warnings: result.warnings.length,
              bytes: new TextEncoder().encode(result.svg).length,
            },
            preprocess: result.preprocess,
            warnings,
            ...(result.warnings.length > warnings.length
              ? { warningsTruncated: result.warnings.length - warnings.length }
              : {}),
          });
        } catch (e) {
          return fail(e);
        }
      },
    },
    {
      name: "inspect_layout",
      title: "读取布局真值",
      description:
        "返回当前渲染的节点 rect/type/text 与 blocking/advisory 警告（off_canvas/overflow/contrast）。" +
        "可选 ids 过滤、format=json|text。根节点/画布框不做 off_canvas 误报。",
      inputSchema: {
        type: "object",
        properties: {
          renderId: { type: "string", description: "可选：必须匹配最近一次 render_card" },
          ids: { type: "array", items: { type: "string" }, description: "可选：只看这些节点 id" },
          format: { type: "string", enum: ["json", "text"], description: "缺省 json" },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      async execute(input) {
        try {
          const result = current(typeof input.renderId === "string" ? input.renderId : undefined);
          const ids = Array.isArray(input.ids) ? input.ids.map(String) : undefined;
          const inspected = inspectCanvas(result, { ids, format: input.format === "text" ? "text" : "json" });
          for (const fn of inspectListeners) fn(inspected.warnings ?? []);
          if (input.format === "text") return withinBudget({ ok: true, text: inspectToText(inspected) });
          const warnings = (inspected.warnings ?? []).slice(0, 50);
          const nodes = (inspected.nodes ?? []).slice(0, 120);
          return withinBudget({
            ok: true,
            ...inspected,
            nodes,
            warnings,
            ...(nodes.length < (inspected.nodes ?? []).length
              ? { nodesTruncated: (inspected.nodes ?? []).length - nodes.length }
              : {}),
            ...(warnings.length < (inspected.warnings ?? []).length
              ? { warningsTruncated: (inspected.warnings ?? []).length - warnings.length }
              : {}),
          });
        } catch (e) {
          return fail(e);
        }
      },
    },
    {
      name: "export_svg",
      title: "导出 SVG",
      description:
        "返回当前渲染的自包含 SVG（图片 data URL、文字默认 path、无外部 href）。inlinePaths 为 A3b 可选增强，v1 未实现时显式返回 ok:false。",
      inputSchema: {
        type: "object",
        properties: {
          renderId: { type: "string", description: "可选：必须匹配最近一次 render_card" },
          inlinePaths: { type: "boolean", description: "可选：把嵌套 SVG image 后处理回 path（v1 未实现）" },
        },
        additionalProperties: false,
      },
      annotations: { untrustedContentHint: true },
      async execute(input) {
        try {
          const result = current(typeof input.renderId === "string" ? input.renderId : undefined);
          if (input.inlinePaths === true) {
            return err("inlinePaths 未实现（v1 可选增强 A3b）；请用默认嵌套 SVG image");
          }
          const bytes = new TextEncoder().encode(result.svg).length;
          if (bytes > 256 * 1024) {
            return err(`SVG 超过 256KB 预算（${bytes} bytes）`);
          }
          return { ok: true, svg: result.svg, bytes };
        } catch (e) {
          return fail(e);
        }
      },
    },
    {
      name: "export_canvas_png",
      title: "导出 PNG",
      description:
        "把当前渲染栅格化为单张 PNG 并触发浏览器下载（缺省 canvas-export.png）。可选 scale(≤4)/background/filename。" +
        "返回文件名/尺寸/字节数；不返回 base64。",
      inputSchema: {
        type: "object",
        properties: {
          renderId: { type: "string", description: "可选：必须匹配最近一次 render_card" },
          scale: { type: "number", description: "可选：1–4，缺省 1" },
          background: { type: "string", description: "可选：CSS 颜色；缺省透明" },
          filename: { type: "string", description: "可选：下载文件名（缺省 canvas-export.png）" },
        },
        additionalProperties: false,
      },
      annotations: { untrustedContentHint: true },
      async execute(input) {
        try {
          const result = current(typeof input.renderId === "string" ? input.renderId : undefined);
          const scale = typeof input.scale === "number" ? input.scale : 1;
          const totalPixels = result.spec.width * result.spec.height * scale * scale;
          if (!Number.isFinite(totalPixels) || totalPixels > 60_000_000) {
            return err(`导出总像素 ${Math.round(totalPixels)} 超过 6000 万上限（降低 scale 或画布尺寸）`);
          }
          const png = await svgToPng(result.svg, result.spec, {
            scale,
            background: typeof input.background === "string" ? input.background : undefined,
          });
          const filename = safeFilename(
            typeof input.filename === "string" ? input.filename : undefined,
            "canvas-export.png",
            ".png",
          );
          downloadBlob(new Blob([png.bytes], { type: "image/png" }), filename);
          return { ok: true, filename, width: png.width, height: png.height, bytes: png.bytes.length };
        } catch (e) {
          return fail(e);
        }
      },
    },
    {
      name: "list_fonts",
      title: "列出内置字体",
      description: "返回内置字体摘要（family/weights/license），不返回字体字节。",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true },
      async execute() {
        return { ok: true, fonts: FONTS };
      },
    },
    {
      name: "list_recipes",
      title: "列出配方",
      description: "返回内置配方摘要（id/name/tags/ratio/requires），支持 style/q 过滤与 cursor/limit 分页，不返回完整 spec。",
      inputSchema: {
        type: "object",
        properties: {
          style: { type: "string", description: "可选风格（见 list_styles）" },
          q: { type: "string", description: "可选关键词" },
          cursor: { type: "string", description: "分页游标（上一页 nextCursor）" },
          limit: { type: "integer", description: "每页条数（默认 20，上限 100）" },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      async execute(input) {
        try {
          const recipes = listRecipes({
            style: typeof input.style === "string" ? input.style : undefined,
            q: typeof input.q === "string" ? input.q : undefined,
          });
          const page = paginate(recipes, input.cursor, input.limit, 20);
          return {
            ok: true,
            recipes: page.items.map(recipeSummary),
            total: page.total,
            nextCursor: page.nextCursor,
          };
        } catch (e) {
          return err(e instanceof Error ? e.message : String(e));
        }
      },
    },
    {
      name: "get_recipe",
      title: "读取配方",
      description: "按 id 返回完整 recipe（含可直接渲染的 spec）；requires 含 Canvas v1 不支持能力时返回 ok:false。",
      inputSchema: {
        type: "object",
        properties: { id: { type: "string", description: "recipe id（见 list_recipes）" } },
        required: ["id"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      async execute(input) {
        const id = String(input.id ?? "");
        const recipe = getRecipe(id);
        if (!recipe) return err(`recipe 不存在：${id}`);
        try {
          assertRecipeSupported(recipe);
        } catch (e) {
          return err(e instanceof Error ? e.message : String(e));
        }
        return { ok: true, ...recipe };
      },
    },
    {
      name: "list_assets",
      title: "列出素材",
      description: "返回内置/已导入素材摘要（id/type/name/tags/style/license/dimensions），支持类型/风格/关键词过滤与 cursor/limit 分页，不返回 dataUrl。",
      inputSchema: {
        type: "object",
        properties: {
          type: { type: "string", enum: ["background", "shape", "font"], description: "可选类型" },
          style: { type: "string", description: "可选风格" },
          q: { type: "string", description: "可选关键词" },
          cursor: { type: "string", description: "分页游标（上一页 nextCursor）" },
          limit: { type: "integer", description: "每页条数（默认 50，上限 100）" },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      async execute(input) {
        try {
          const type = input.type === "background" || input.type === "shape" || input.type === "font" ? (input.type as AssetType) : undefined;
          const assets = listAssets({
            type,
            style: typeof input.style === "string" ? input.style : undefined,
            q: typeof input.q === "string" ? input.q : undefined,
          });
          const page = paginate(assets, input.cursor, input.limit, 50);
          return {
            ok: true,
            assets: page.items.map(assetSummary),
            total: page.total,
            nextCursor: page.nextCursor,
          };
        } catch (e) {
          return err(e instanceof Error ? e.message : String(e));
        }
      },
    },
    {
      name: "get_asset",
      title: "读取素材",
      description:
        "按 id 返回素材；默认返回 dataUrl/fontUrl 供 spec 使用。summaryOnly=true 时只返回摘要。" +
        "spec 里可用 img.src=\"asset:<id>\" 引用素材，避免把大段 dataUrl 塞进对话。",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", description: "素材 id" },
          summaryOnly: { type: "boolean", description: "只返回摘要" },
        },
        required: ["id"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      async execute(input) {
        const id = String(input.id ?? "");
        const asset = getAsset(id);
        if (!asset) return err(`素材不存在：${id}`);
        const full = { ok: true, asset: input.summaryOnly === true ? assetSummary(asset) : asset };
        return withinBudget(full, { asset: assetSummary(asset) });
      },
    },
    {
      name: "import_asset",
      title: "导入素材",
      description:
        "导入外部图片/SVG/字体：校验 https/私网/CORS/MIME；图片按 maxWidth/maxHeight/targetBytes 缩放压缩（PNG/WebP/JPEG），SVG 清洗脚本/事件/外部 url() 并回 warnings；字体只解析不转存。" +
        "返回 assetId/summary/bytes/warnings；spec 里用 img.src=\"asset:<id>\" 引用。",
      inputSchema: {
        type: "object",
        properties: {
          url: { type: "string", description: "素材 URL" },
          type: { type: "string", enum: ["image", "svg", "font"], description: "素材类型" },
          name: { type: "string", description: "可选显示名" },
          maxWidth: { type: "number", description: "图片最大宽（缺省 1600）" },
          maxHeight: { type: "number", description: "图片最大高（缺省 1600）" },
          targetBytes: { type: "number", description: "目标字节上限（可选；图片循环降质/缩放，SVG/字体不转码只 warning）" },
          source: { type: "string", description: "可选出处（只记录，不校验）" },
          license: { type: "string", description: "可选许可（只记录，不拦截）" },
          author: { type: "string", description: "可选作者（只记录）" },
        },
        required: ["url", "type"],
        additionalProperties: false,
      },
      annotations: { untrustedContentHint: true },
      async execute(input) {
        try {
          const url = String(input.url ?? "");
          const type = input.type;
          if (!url) return err("url 必填");
          if (type !== "image" && type !== "svg" && type !== "font") {
            return err("type 必须是 image/svg/font");
          }
          const { asset, warnings } = await importAssetDetailed({
            url,
            type,
            name: typeof input.name === "string" ? input.name : undefined,
            maxWidth: typeof input.maxWidth === "number" ? input.maxWidth : undefined,
            maxHeight: typeof input.maxHeight === "number" ? input.maxHeight : undefined,
            targetBytes: typeof input.targetBytes === "number" ? input.targetBytes : undefined,
            source: typeof input.source === "string" ? input.source : undefined,
            license: typeof input.license === "string" ? input.license : undefined,
            author: typeof input.author === "string" ? input.author : undefined,
          });
          return { ok: true, assetId: asset.id, asset: assetSummary(asset), bytes: asset.bytes ?? 0, warnings };
        } catch (e) {
          return fail(e);
        }
      },
    },
    {
      name: "list_styles",
      title: "列出风格",
      description: "返回风格 → 字体/背景/形状/配方 的摘要映射。",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true },
      async execute() {
        return { ok: true, styles: STYLES };
      },
    },
    {
      name: "font_info",
      title: "字体信息",
      description:
        "解析字体 URL（TTF/OTF/WOFF/WOFF2），返回 family/weight/glyph 数/unitsPerEm/axes/字符集大小/颜色字形/来源。" +
        "字体 URL 只允许 https（本地 dev 允许 localhost）；CORS 失败会返回上传素材库建议。",
      inputSchema: {
        type: "object",
        properties: {
          url: { type: "string", description: "字体文件 URL" },
          source: { type: "string", description: "可选出处（只记录）" },
          license: { type: "string", description: "可选许可（只记录，不拦截）" },
          author: { type: "string", description: "可选作者（只记录）" },
        },
        required: ["url"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      async execute(input) {
        try {
          const url = String(input.url ?? "");
          if (!url) return err("url 必填");
          const info = await fontInfo(url);
          const provenance = {
            ...(typeof input.source === "string" ? { source: input.source } : {}),
            ...(typeof input.license === "string" ? { license: input.license } : {}),
            ...(typeof input.author === "string" ? { author: input.author } : {}),
          };
          return { ok: true, ...info, ...(Object.keys(provenance).length > 0 ? { provenance } : {}) };
        } catch (e) {
          return fail(e);
        }
      },
    },
    {
      name: "text_to_svg",
      title: "文本转 SVG path",
      description:
        "用指定字体把文本转成 SVG path（fontkit 排版/换行/字距）。返回 svg、可直接放进 Canvas spec 的 node（type=svg）、行盒与警告。" +
        "适合 Satori 不支持的字体、变量字体、彩色字体、逐字特效或标题/logo。",
      inputSchema: {
        type: "object",
        properties: {
          url: { type: "string", description: "字体文件 URL" },
          text: { type: "string", description: "文本（支持真实换行）" },
          fontSize: { type: "number", description: "字号 px（缺省 64）" },
          lineHeight: { type: "number", description: "行高倍数（缺省 1.5）" },
          maxWidth: { type: "number", description: "可选最大行宽 px" },
          align: { type: "string", enum: ["left", "center", "right"], description: "对齐（缺省 left）" },
          letterSpacing: { type: "number", description: "字距 px（缺省 0）" },
          fill: { type: "string", description: "填充色（缺省 #ffffff）" },
          stroke: { type: "string", description: "可选描边色" },
          strokeWidth: { type: "number", description: "描边宽度（缺省 1）" },
          features: { type: "array", items: { type: "string" }, description: "OpenType features（如 liga/kern）" },
          axes: { type: "object", description: "变量字体轴（如 {wght:700}）" },
        },
        required: ["url", "text", "fontSize"],
        additionalProperties: false,
      },
      annotations: { untrustedContentHint: true },
      async execute(input) {
        try {
          const url = String(input.url ?? "");
          const text = String(input.text ?? "");
          const fontSize = typeof input.fontSize === "number" ? input.fontSize : 64;
          if (!url) return err("url 必填");
          const result = await textToSvg({
            url,
            text,
            fontSize,
            lineHeight: typeof input.lineHeight === "number" ? input.lineHeight : undefined,
            maxWidth: typeof input.maxWidth === "number" ? input.maxWidth : undefined,
            align: input.align === "center" || input.align === "right" ? input.align : "left",
            letterSpacing: typeof input.letterSpacing === "number" ? input.letterSpacing : undefined,
            fill: typeof input.fill === "string" ? input.fill : undefined,
            stroke: typeof input.stroke === "string" ? input.stroke : undefined,
            strokeWidth: typeof input.strokeWidth === "number" ? input.strokeWidth : undefined,
            features: Array.isArray(input.features) ? input.features.map(String) : undefined,
            axes:
              input.axes && typeof input.axes === "object"
                ? (input.axes as Record<string, number>)
                : undefined,
          });
          return withinBudget({ ok: true, ...result });
        } catch (e) {
          return fail(e);
        }
      },
    },
    {
      name: "font_glyphs",
      title: "字体字形 path",
      description: "返回指定字符的单字形 path/advance/bbox（icon font、装饰字形、印章）。",
      inputSchema: {
        type: "object",
        properties: {
          url: { type: "string", description: "字体文件 URL" },
          chars: { type: "string", description: "要取字形的字符（建议 ≤64 个）" },
        },
        required: ["url", "chars"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      async execute(input) {
        try {
          const url = String(input.url ?? "");
          const chars = String(input.chars ?? "");
          if (!url || !chars) return err("url 与 chars 必填");
          const result = await fontGlyphs(url, Array.from(chars).slice(0, 64).join(""));
          return withinBudget({ ok: true, ...result });
        } catch (e) {
          return fail(e);
        }
      },
    },
    {
      name: "list_shader_presets",
      title: "列出 Shader 预设",
      description:
        "返回内置 Paper Shaders 预设摘要（id/name/tags/needsImage/recommendedSize/overridable），不回全量默认参数。" +
        "mesh-sunset/mesh-aurora 为渐变生成器；glass-prism/paper-default 为图片处理器（needsImage=true）。",
      inputSchema: {
        type: "object",
        properties: {
          tag: { type: "string", description: "可选：按标签/名称/kind 过滤（如 mesh/glass/paper/warm）" },
          needsImage: { type: "boolean", description: "可选：只返回需要/不需要图片输入的预设" },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      async execute(input) {
        const presets = listShaderPresets({
          tag: typeof input.tag === "string" ? input.tag : undefined,
          needsImage: typeof input.needsImage === "boolean" ? input.needsImage : undefined,
        }).map(presetSummary);
        return withinBudget({ ok: true, presets, total: presets.length });
      },
    },
    {
      name: "generate_background",
      title: "生成 Shader 背景",
      description:
        "用生成型预设（mesh-sunset/mesh-aurora）在页面内 WebGL2 光栅化一张背景并注册为 Canvas 资产。" +
        "params 只允许预设 overridable 键（colors/positions/waveX/waveY/mixing/grain*），颜色严格校验。" +
        "返回 assetId/尺寸/格式/字节，不返回 data URL；spec 里用 img.src=\"asset:<id>\"。",
      inputSchema: {
        type: "object",
        properties: {
          preset: { type: "string", description: "预设 id（见 list_shader_presets；生成型）" },
          width: { type: "number", description: "可选：16–4096，缺省预设推荐宽" },
          height: { type: "number", description: "可选：16–4096，缺省预设推荐高" },
          params: { type: "object", description: "可选：覆盖预设参数（白名单/clamp/严格颜色）" },
          format: { type: "string", enum: ["png", "jpeg", "webp"], description: "可选：缺省 jpeg" },
          quality: { type: "number", description: "可选：0.1–1，缺省 0.92（png 忽略）" },
          name: { type: "string", description: "可选：资产显示名" },
          tags: { type: "array", items: { type: "string" }, description: "可选：额外资产标签" },
        },
        required: ["preset"],
        additionalProperties: false,
      },
      async execute(input) {
        try {
          const result = await generateBackgroundAsset({
            preset: String(input.preset ?? ""),
            width: typeof input.width === "number" ? input.width : undefined,
            height: typeof input.height === "number" ? input.height : undefined,
            params: input.params,
            format: input.format as ShaderFormat | undefined,
            quality: typeof input.quality === "number" ? input.quality : undefined,
            name: typeof input.name === "string" ? input.name : undefined,
            tags: input.tags,
          });
          return withinBudget({ ok: true, ...result });
        } catch (e) {
          return fail(e);
        }
      },
    },
    {
      name: "apply_shader",
      title: "加工已有图片",
      description:
        "用处理型预设（glass-prism/paper-default）对已有图片做 shader 加工并注册为新资产；源资产不被修改。" +
        "sourceAssetId 与 sourceDataUrl 二选一；只接受 asset:<id> 或 data:image/(png|jpeg|webp)。" +
        "返回新 assetId/尺寸/格式/字节，不返回 data URL。",
      inputSchema: {
        type: "object",
        properties: {
          preset: { type: "string", description: "预设 id（needsImage=true，见 list_shader_presets）" },
          sourceAssetId: { type: "string", description: "可选：源素材 id（asset:<id> 的 <id> 部分）" },
          sourceDataUrl: { type: "string", description: "可选：源图片 data:image/(png|jpeg|webp)" },
          width: { type: "number", description: "可选：16–4096，缺省源图/预设推荐尺寸" },
          height: { type: "number", description: "可选：16–4096，缺省源图/预设推荐尺寸" },
          params: { type: "object", description: "可选：覆盖预设参数（白名单/clamp/严格颜色）" },
          format: { type: "string", enum: ["png", "jpeg", "webp"], description: "可选：缺省 jpeg" },
          quality: { type: "number", description: "可选：0.1–1，缺省 0.92" },
          name: { type: "string", description: "可选：资产显示名" },
        },
        required: ["preset"],
        additionalProperties: false,
      },
      async execute(input) {
        try {
          const result = await applyShaderAsset({
            preset: String(input.preset ?? ""),
            sourceAssetId: typeof input.sourceAssetId === "string" ? input.sourceAssetId : undefined,
            sourceDataUrl: typeof input.sourceDataUrl === "string" ? input.sourceDataUrl : undefined,
            width: typeof input.width === "number" ? input.width : undefined,
            height: typeof input.height === "number" ? input.height : undefined,
            params: input.params,
            format: input.format as ShaderFormat | undefined,
            quality: typeof input.quality === "number" ? input.quality : undefined,
            name: typeof input.name === "string" ? input.name : undefined,
          });
          return withinBudget({ ok: true, ...result });
        } catch (e) {
          return fail(e);
        }
      },
    },
    {
      name: "shader_to_asset",
      title: "链式 Shader 生成",
      description:
        "1–4 步链式生成/处理：每步 {preset, params?, source?}；缺省 source 用上一步输出，每步按目标尺寸重绘。" +
        "中间步骤 PNG，最终默认 JPEG q0.92；返回 assetId/尺寸/格式/字节/每步耗时，不返回 data URL。" +
        "示例：mesh-sunset → glass-prism；mesh-sunset → paper-default。",
      inputSchema: {
        type: "object",
        properties: {
          width: { type: "number", description: "16–4096：每步输出尺寸" },
          height: { type: "number", description: "16–4096：每步输出尺寸" },
          chain: {
            type: "array",
            description: "1–4 步；每步 {preset, params?, source?}",
            items: {
              type: "object",
              properties: {
                preset: { type: "string", description: "预设 id" },
                params: { type: "object", description: "可选：覆盖该步预设参数" },
                source: { type: "string", description: "可选：asset:<id> 或 data:image/...；缺省上一步输出" },
              },
              required: ["preset"],
              additionalProperties: false,
            },
          },
          format: { type: "string", enum: ["png", "jpeg", "webp"], description: "可选：最终格式，缺省 jpeg" },
          quality: { type: "number", description: "可选：0.1–1，缺省 0.92" },
          name: { type: "string", description: "可选：资产显示名" },
          tags: { type: "array", items: { type: "string" }, description: "可选：额外资产标签" },
        },
        required: ["width", "height", "chain"],
        additionalProperties: false,
      },
      async execute(input) {
        try {
          const result = await shaderToAsset({
            width: typeof input.width === "number" ? input.width : Number.NaN,
            height: typeof input.height === "number" ? input.height : Number.NaN,
            chain: input.chain as ShaderOp[],
            format: input.format as ShaderFormat | undefined,
            quality: typeof input.quality === "number" ? input.quality : undefined,
            name: typeof input.name === "string" ? input.name : undefined,
            tags: input.tags,
          });
          return withinBudget({ ok: true, ...result });
        } catch (e) {
          return fail(e);
        }
      },
    },
    {
      name: "list_font_catalog",
      title: "列出字体目录",
      description:
        "返回常用中英文字体目录（≥15 条）：id/family/languages/styles/weights/license/source/url/cssUrl/usage/builtin/notes。" +
        "usage=\"satori\" 只有内置 Noto Sans SC（spec 里 fontFamily 直接用）；外部字体 usage=\"text_to_svg\"，先 font_info({url}) 再 text_to_svg，" +
        "或写进 preprocess.text（font 或 fontUrl）。只给来源/URL，不托管字体字节。",
      inputSchema: {
        type: "object",
        properties: {
          language: { type: "string", enum: ["zh", "en"], description: "可选：按语言过滤" },
          style: { type: "string", description: "可选：sans/serif/display/hand/mono" },
          q: { type: "string", description: "可选：关键词（id/family/license/source）" },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      async execute(input) {
        const fonts = listFontCatalog({
          language: input.language === "zh" || input.language === "en" ? input.language : undefined,
          style: typeof input.style === "string" ? input.style : undefined,
          q: typeof input.q === "string" ? input.q : undefined,
        });
        return withinBudget({ ok: true, fonts, total: fonts.length });
      },
    },
    {
      name: "search_icons",
      title: "搜索图标",
      description:
        "在内置图标目录（Lucide/Tabler/Heroicons/Bootstrap/Font Awesome/Material 六族，≥80 个常用图标）里搜索。" +
        "返回 id/library/name/tags/viewBox/license；拿到 library+name（或 id）后用 get_icon 生成 shape 资产。",
      inputSchema: {
        type: "object",
        properties: {
          q: { type: "string", description: "可选：关键词（名称/标签/库名）" },
          library: {
            type: "string",
            enum: ICON_LIBRARIES.map((l) => l.id),
            description: "可选：限定图标库",
          },
          limit: { type: "number", description: "可选：1–100，缺省 40" },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      async execute(input) {
        try {
          const icons = searchIcons({
            q: typeof input.q === "string" ? input.q : undefined,
            library: typeof input.library === "string" ? input.library : undefined,
            limit: typeof input.limit === "number" ? input.limit : undefined,
          });
          return withinBudget({ ok: true, icons, total: icons.length, catalogSize: iconCount() });
        } catch (e) {
          return fail(e);
        }
      },
    },
    {
      name: "get_icon",
      title: "取图标资产",
      description:
        "按 id 或 library+name 取图标，支持 color/size/strokeWidth；注册为 type=\"shape\" 资产。" +
        "返回 {ok,assetId,width,height,library,name}（不回 data URL）；spec 里用 img.src=\"asset:<id>\" 或 preprocess.icon。",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", description: "可选：图标 id（如 lucide:star）" },
          library: { type: "string", enum: ICON_LIBRARIES.map((l) => l.id), description: "可选：库（与 name 同传）" },
          name: { type: "string", description: "可选：图标名（如 star / map-pin）" },
          color: { type: "string", description: "可选：CSS 颜色，替换 currentColor（缺省 #000000）" },
          size: { type: "number", description: "可选：16–512，缺省 128（按 viewBox 等比）" },
          strokeWidth: { type: "number", description: "可选：0–40，覆盖描边宽度" },
        },
        additionalProperties: false,
      },
      annotations: { untrustedContentHint: true },
      async execute(input) {
        try {
          const result = getIcon({
            id: typeof input.id === "string" ? input.id : undefined,
            library: typeof input.library === "string" ? input.library : undefined,
            name: typeof input.name === "string" ? input.name : undefined,
            color: typeof input.color === "string" ? input.color : undefined,
            size: typeof input.size === "number" ? input.size : undefined,
            strokeWidth: typeof input.strokeWidth === "number" ? input.strokeWidth : undefined,
          });
          return { ok: true, ...result };
        } catch (e) {
          return fail(e);
        }
      },
    },
    {
      name: "list_demos",
      title: "列出 Demo",
      description:
        "返回 ≥12 个可直接 render_card 的 demo 摘要（id/title/level/features/explain 前 200 字），不含完整 spec。" +
        "level=basic|advanced|preprocess；preprocess demo 演示 pre:<key> 多素材组合。用 get_demo 取完整 spec。",
      inputSchema: {
        type: "object",
        properties: {
          level: { type: "string", enum: ["basic", "advanced", "preprocess"], description: "可选：按级别过滤" },
          q: { type: "string", description: "可选：关键词" },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      async execute(input) {
        const demos = listDemos({
          level: typeof input.level === "string" ? input.level : undefined,
          q: typeof input.q === "string" ? input.q : undefined,
        }).map(demoSummary);
        return withinBudget({ ok: true, demos, total: demos.length });
      },
    },
    {
      name: "get_demo",
      title: "读取 Demo",
      description:
        "按 id 返回完整 demo（title/level/features/explain/spec）。spec 可直接交给 render_card；" +
        "preprocess demo 的 pre:<key> 都由 spec.preprocess 自己生成，不需要额外工具调用。",
      inputSchema: {
        type: "object",
        properties: { id: { type: "string", description: "demo id（见 list_demos）" } },
        required: ["id"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      async execute(input) {
        const id = String(input.id ?? "");
        const demo = getDemo(id);
        if (!demo) return err(`demo 不存在：${id}（用 list_demos 查询）`);
        return withinBudget({ ok: true, ...demo });
      },
    },
  ];
}

let started = false;

export function registerAppTools(): Promise<unknown> {
  if (started) return Promise.resolve(null);
  started = true;
  return registerWebMCPTools(buildTools()).then((r) => {
    if (!r.supported) return r;
    if (r.failures.length) console.warn("[canvas] WebMCP 注册失败项:", r.failures);
    return r;
  });
}
