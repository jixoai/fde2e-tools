/*
 * Canvas 素材/配方/字体 fixtures 单测 —— scripts/canvas-assets-test.mjs
 *
 * 运行：node --experimental-strip-types --test scripts/canvas-assets-test.mjs
 * 覆盖：4.1 registry 单源、4.2 背景 30–50、4.3 字体 8–12、4.4 形状/图标、
 *       2.8 配方 20–30/requires 门/分页、3.9 字体 fixture 四格式与错误用例、
 *       B4 彩色/变量/复杂脚本 warning。
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BUILTIN_ASSETS,
  assetTypeCounts,
  assertRecipeSupported,
  filterAssets,
  getBuiltinAsset,
  paginate,
} from "../packages/canvas-assets/src/registry.ts";
import { BUILTIN_BACKGROUNDS } from "../packages/canvas-assets/src/backgrounds.ts";
import { BUILTIN_SHAPES } from "../packages/canvas-assets/src/shapes.ts";
import { BUILTIN_FONTS } from "../packages/canvas-assets/src/fonts.ts";
import { SUPPORTED_RECIPE_REQUIRES } from "../packages/canvas-assets/src/types.ts";
import { collectFontWarnings } from "../apps/canvas/src/font-warnings.ts";
import { validateFetchableUrl } from "../apps/canvas/src/spec.ts";
import { RECIPES, STYLES, getRecipe, listRecipes } from "../apps/canvas/src/recipes.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(ROOT, "apps/canvas/package.json"));
const fontkit = require("fontkit");
const FIXTURES = join(ROOT, "apps/canvas/test/fixtures/fonts");

test("4.1 registry 单源：类型/摘要/过滤/分页", () => {
  const counts = assetTypeCounts(BUILTIN_ASSETS);
  assert.deepEqual(Object.keys(counts).sort(), ["background", "font", "shape"]);
  const bg = filterAssets(BUILTIN_ASSETS, { type: "background", q: "纸" });
  assert.ok(bg.length >= 2, `纸感背景应 ≥2，实为 ${bg.length}`);
  const page = paginate(BUILTIN_ASSETS, 0, 10);
  assert.equal(page.items.length, 10);
  assert.equal(page.total, BUILTIN_ASSETS.length);
  assert.equal(page.nextCursor, "10");
  const last = paginate(BUILTIN_ASSETS, page.nextCursor, 100);
  assert.equal(last.nextCursor, null);
  for (const asset of BUILTIN_ASSETS) {
    assert.ok(asset.id && asset.name && asset.tags.length > 0, `素材字段缺失：${asset.id}`);
    assert.ok(asset.license && asset.source, `${asset.id} 缺许可/来源`);
  }
  assert.equal(getBuiltinAsset("bg-deep-space")?.type, "background");
  assert.equal(getBuiltinAsset("no-such-asset"), null);
});

test("4.2 内置背景 30–50 个，全部同源 SVG data URL", () => {
  assert.ok(BUILTIN_BACKGROUNDS.length >= 30 && BUILTIN_BACKGROUNDS.length <= 50, `背景数 ${BUILTIN_BACKGROUNDS.length}`);
  for (const bg of BUILTIN_BACKGROUNDS) {
    assert.equal(bg.type, "background");
    assert.ok(String(bg.dataUrl).startsWith("data:image/svg+xml"), `${bg.id} 不是同源 SVG data URL`);
    const svg = decodeURIComponent(String(bg.dataUrl).split(",")[1]);
    assert.ok(svg.startsWith("<svg"), `${bg.id} SVG 非法`);
    assert.ok(!/https?:\/\//.test(svg.replace(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, "")), `${bg.id} 含外部 URL`);
    assert.ok(!/@import/.test(svg), `${bg.id} 含 @import`);
  }
});

test("4.3 内置字体 8–12 族，OFL，WOFF2/TTF 同源文件存在且魔数正确", () => {
  assert.ok(BUILTIN_FONTS.length >= 8 && BUILTIN_FONTS.length <= 12, `字体数 ${BUILTIN_FONTS.length}`);
  const families = new Set();
  for (const f of BUILTIN_FONTS) {
    assert.equal(f.type, "font");
    assert.match(f.license, /^OFL-1\.1$/, `${f.id} 许可非 OFL-1.1`);
    assert.ok(f.fontUrl?.startsWith("/fonts/"), `${f.id} fontUrl 必须同源 /fonts/`);
    assert.ok(f.satoriUrl?.startsWith("/fonts/"), `${f.id} satoriUrl 必须同源 /fonts/`);
    const woff2 = join(ROOT, "apps/canvas/public", f.fontUrl.slice(1));
    const ttf = join(ROOT, "apps/canvas/public", f.satoriUrl.slice(1));
    assert.ok(existsSync(woff2), `${f.id} WOFF2 不存在：${woff2}`);
    assert.ok(existsSync(ttf), `${f.id} TTF 不存在：${ttf}`);
    assert.equal(readFileSync(woff2).subarray(0, 4).toString("latin1"), "wOF2", `${f.id} WOFF2 魔数错误`);
    const head = readFileSync(ttf).subarray(0, 4).toString("latin1");
    assert.ok(head === "\u0000\u0001\u0000\u0000" || head === "OTTO", `${f.id} TTF/OTF 魔数错误`);
    assert.ok(!families.has(f.family), `重复字体 family：${f.family}`);
    families.add(f.family);
  }
});

test("4.4 内置形状覆盖图标/几何/箭头/边框/徽章/贴纸/分隔线；图标六族齐", () => {
  assert.ok(BUILTIN_SHAPES.length >= 12, `形状数 ${BUILTIN_SHAPES.length}`);
  const tags = new Set(BUILTIN_SHAPES.flatMap((s) => s.tags));
  for (const need of ["箭头", "边框", "徽章", "贴纸", "分隔", "图标"]) {
    assert.ok(tags.has(need), `形状缺类目：${need}`);
  }
  const icons = JSON.parse(readFileSync(join(ROOT, "apps/canvas/src/icons/catalog.generated.json"), "utf8"));
  const libs = new Set(icons.map((i) => i.library));
  for (const lib of ["lucide", "tabler", "heroicons", "bootstrap", "fontawesome", "material"]) {
    assert.ok(libs.has(lib), `图标缺族：${lib}`);
  }
  assert.ok(icons.filter((i) => i.library === "lucide").length >= 30, "Lucide 子集应 ≥30");
});

test("2.8 配方 20–30 个；refs 有效；requires 门拒绝不支持能力；筛选/分页", () => {
  assert.ok(RECIPES.length >= 20 && RECIPES.length <= 30, `配方数 ${RECIPES.length}`);
  const ids = new Set();
  for (const r of RECIPES) {
    assert.ok(!ids.has(r.id), `重复配方：${r.id}`);
    ids.add(r.id);
    assert.ok(r.spec?.width && r.spec?.height && r.spec?.root, `${r.id} spec 非法`);
    assert.ok(["1:1", "3:4", "4:3", "16:9"].includes(r.ratio), `${r.id} ratio 非法：${r.ratio}`);
    for (const need of r.requires) {
      assert.ok(SUPPORTED_RECIPE_REQUIRES.has(need), `${r.id} 声明了未支持能力 ${need}`);
    }
    const json = JSON.stringify(r.spec);
    for (const ref of json.matchAll(/asset:([A-Za-z0-9_-]+)/g)) {
      assert.ok(getBuiltinAsset(ref[1]), `${r.id} 引用了不存在素材：${ref[1]}`);
    }
  }
  assert.equal(getRecipe("poster-tech-3x4")?.id, "poster-tech-3x4");
  assert.equal(getRecipe("nope"), null);
  assert.ok(listRecipes({ style: "tech" }).length >= 3);
  assert.ok(listRecipes({ q: "海报" }).length >= 5);
  assert.throws(() => assertRecipeSupported({ id: "x", requires: ["webgl"] }), /不支持的能力/);
  assert.doesNotThrow(() => assertRecipeSupported({ id: "x", requires: [] }));
  const page = paginate(listRecipes(), 0, 20);
  assert.equal(page.items.length, 20);
  assert.equal(page.nextCursor, String(20));
  assert.ok(STYLES.length >= 4 && STYLES.every((s) => s.recipes.length > 0));
  for (const s of STYLES) {
    for (const id of s.recipes) assert.ok(getRecipe(id), `风格 ${s.id} 引用不存在配方 ${id}`);
  }
});

test("3.9 字体 fixture：TTF/OTF/WOFF/WOFF2 可解析；损坏/空/非字体失败", () => {
  for (const name of ["inter.ttf", "source-sans-3.otf", "inter.woff", "inter.woff2"]) {
    const font = fontkit.create(readFileSync(join(FIXTURES, name)));
    assert.ok(font.familyName, `${name} 解析失败`);
    assert.ok(font.numGlyphs > 0, `${name} 无字形`);
  }
  for (const name of ["corrupt.woff2", "not-a-font.ttf", "empty.ttf"]) {
    assert.throws(() => fontkit.create(readFileSync(join(FIXTURES, name))), `${name} 应解析失败`);
  }
  assert.ok(statSync(join(FIXTURES, "inter.woff2")).size > 1024);
});

test("P1 SSRF：非本地页禁止本机地址（Node 无 location）", () => {
  assert.throws(() => validateFetchableUrl("http://127.0.0.1:9/x.png", "test"), /本机地址只允许在本地开发页/);
  assert.throws(() => validateFetchableUrl("http://localhost/x.png", "test"), /本机地址只允许在本地开发页/);
  assert.doesNotThrow(() => validateFetchableUrl("https://example.com/x.png", "test"));
});

test("B4 彩色/变量/复杂脚本 warning 不静默", () => {
  const color = collectFontWarnings({ COLR: {}, CPAL: {} }, "Hello");
  assert.equal(color[0].code, "color_font");
  const variable = collectFontWarnings({ variationAxes: { wght: {} } }, "Hello");
  assert.equal(variable[0].code, "variable_font");
  assert.equal(collectFontWarnings({ variationAxes: { wght: {} } }, "Hello", { wght: 700 }).length, 0);
  const complex = collectFontWarnings({}, "مرحبا 世界");
  assert.equal(complex[0].code, "complex_script");
});
