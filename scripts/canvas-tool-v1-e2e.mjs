#!/usr/bin/env node
/*
 * canvas-tool-v1 定向 E2E —— 只覆盖本 change 的素材/配方/字体面（不跑 Paper Shaders 确定性段）。
 *
 * 运行：node scripts/canvas-tool-v1-e2e.mjs（需先 pnpm --filter canvas build）
 * 默认用系统 GPU；设 CANVAS_E2E_SWIFTSHADER=1 切 SwiftShader（高负载机器会明显变慢）。
 * 证据：E2E_REPORT_DIR（缺省 .agents/reports/fde2e-tools/canvas-tool-v1/wave-b2）。
 */
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { chromium } from "playwright-core";

const ROOT = resolve(new URL("..", import.meta.url).pathname);
const DIST = join(ROOT, "apps", "canvas", "dist");
const FIXTURES = join(ROOT, "apps", "canvas", "test", "fixtures", "fonts");
const REPORT = process.env.E2E_REPORT_DIR
  ? resolve(process.env.E2E_REPORT_DIR)
  : resolve(ROOT, "..", "..", ".agents", "reports", "fde2e-tools", "canvas-tool-v1", "wave-b2");
const IMG = join(REPORT, "img");
mkdirSync(IMG, { recursive: true });

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".wasm": "application/wasm",
};

function serve({ cors = true } = {}) {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const p = url.pathname === "/" ? "/index.html" : url.pathname;
    if (p.startsWith("/fixtures/")) {
      const name = decodeURIComponent(p.slice("/fixtures/".length));
      const headers = { "content-type": MIME[extname(name)] ?? "application/octet-stream" };
      if (cors) headers["access-control-allow-origin"] = "*";
      if (name === "star.svg") {
        res.writeHead(200, headers);
        res.end('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><path d="M60 8 L73 44 L112 44 L81 66 L92 104 L60 81 L28 104 L39 66 L8 44 L47 44 Z" fill="#f5b301"/></svg>');
        return;
      }
      if (name === "cleanable.svg") {
        res.writeHead(200, { ...headers, "access-control-allow-origin": "*" });
        res.end('<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"><rect width="10" height="10"/></a></svg>');
        return;
      }
      if (name === "redirect-private.woff2" || name === "redirect-private.svg") {
        res.writeHead(302, { location: name.endsWith(".woff2") ? "http://10.0.0.1/x.woff2" : "http://192.168.1.1/x.svg" });
        res.end();
        return;
      }
      if (name === "oversize.ttf") {
        headers["content-length"] = String(31 * 1024 * 1024 + 1);
        res.writeHead(200, headers);
        const chunk = Buffer.alloc(1024 * 1024);
        for (let i = 0; i < 31; i += 1) res.write(chunk);
        res.end(Buffer.alloc(1));
        return;
      }
      const file = join(FIXTURES, name);
      if (!file.startsWith(FIXTURES) || !existsSync(file)) { res.writeHead(404, headers); res.end("not found"); return; }
      headers["content-length"] = String(statSync(file).size);
      res.writeHead(200, headers);
      res.end(readFileSync(file));
      return;
    }
    const file = join(DIST, decodeURIComponent(p));
    if (!file.startsWith(DIST) || !existsSync(file)) { res.writeHead(404); res.end("not found"); return; }
    res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
    res.end(readFileSync(file));
  });
  return new Promise((done) => server.listen(0, "127.0.0.1", () => done(server)));
}

function findChrome() {
  const explicit = process.env.WEBMCP_CHECK_CHROME;
  if (explicit && existsSync(explicit)) return explicit;
  const base = join(process.env.HOME ?? "", "Library/Caches/ms-playwright");
  return [
    join(base, "chromium-1248/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"),
  ].find((p) => existsSync(p)) ?? null;
}

const steps = [];
function assert(cond, message) {
  if (!cond) throw new Error(message);
}

async function main() {
  if (!existsSync(join(DIST, "index.html"))) throw new Error("apps/canvas/dist 不存在，先 pnpm --filter canvas build");
  const executablePath = findChrome();
  if (!executablePath) throw new Error("找不到 Chromium（设 WEBMCP_CHECK_CHROME）");
  const args = ["--enable-blink-features=WebMCP"];
  if (process.env.CANVAS_E2E_SWIFTSHADER === "1") args.push("--use-angle=swiftshader");
  const server = await serve();
  const noCors = await serve({ cors: false });
  const base = `http://127.0.0.1:${server.address().port}/`;
  const fixtureBase = `${base}fixtures/`;
  const noCorsBase = `http://127.0.0.1:${noCors.address().port}/fixtures/`;
  const browser = await chromium.launch({ executablePath, headless: true, args });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  page.setDefaultTimeout(120000);
  page.setDefaultNavigationTimeout(120000);
  try {
    await page.goto(base, { waitUntil: "domcontentloaded" });
    const REQUIRED_TOOLS = ["render_card", "inspect_layout", "export_svg", "export_canvas_png", "list_assets", "list_recipes", "list_styles", "list_fonts", "font_info", "text_to_svg", "import_asset"];
    await page.waitForFunction(
      (required) => document.modelContext && document.modelContext.getTools().then((ts) => required.every((n) => ts.some((t) => t.name === n))),
      REQUIRED_TOOLS,
      { timeout: 180000, polling: 500 },
    );
    async function call(name, input) {
      return page.evaluate(async ({ name, input }) => {
        const ts = await document.modelContext.getTools();
        const t = ts.find((x) => x.name === name);
        if (!t) throw new Error(`工具缺失：${name}`);
        const raw = await document.modelContext.executeTool(t, input);
        return typeof raw === "string" ? JSON.parse(raw) : raw;
      }, { name, input });
    }

    const assets = await call("list_assets", { limit: 100 });
    const byType = (type) => assets.assets.filter((a) => a.type === type).length;
    assert(assets.ok && assets.total === 59 && byType("background") === 32 && byType("shape") === 17 && byType("font") === 10,
      `素材计数不符：${JSON.stringify({ total: assets.total, bg: byType("background"), shape: byType("shape"), font: byType("font") })}`);
    const firstPage = await call("list_assets", { limit: 10 });
    assert(firstPage.assets.length === 10 && firstPage.nextCursor === "10", "list_assets 分页不符");
    const recipes = await call("list_recipes", { limit: 20 });
    assert(recipes.ok && recipes.total === 22 && recipes.recipes.length === 20 && recipes.nextCursor === "20", `配方分页不符：${JSON.stringify({ total: recipes.total, next: recipes.nextCursor })}`);
    const recipes2 = await call("list_recipes", { cursor: "20", limit: 20 });
    assert(recipes2.recipes.length === 2 && recipes2.nextCursor === null, "配方第二页不符");
    const styled = await call("list_recipes", { style: "retro" });
    assert(styled.recipes.length >= 3, "style 过滤不符");
    const styles = await call("list_styles", {});
    assert(styles.ok && styles.styles.length === 4 && styles.styles.every((s) => s.backgrounds?.length && s.shapes?.length), "list_styles 映射不符");
    const fonts = await call("list_fonts", {});
    assert(fonts.ok && fonts.fonts.length === 10 && fonts.fonts.some((f) => f.family === "Inter"), "list_fonts 不符");

    const recipe = await call("get_recipe", { id: "poster-aurora-3x4" });
    assert(recipe.ok, `get_recipe 失败：${JSON.stringify(recipe).slice(0, 200)}`);
    const beforeRecipe = await page.getAttribute("#canvas-preview", "src");
    const render = await call("render_card", { spec: recipe.spec });
    assert(render.ok && render.width === 1080 && render.height === 1440, `配方渲染失败：${JSON.stringify(render).slice(0, 200)}`);
    await page.waitForFunction((prev) => document.getElementById("canvas-preview")?.getAttribute("src") !== prev, beforeRecipe, { timeout: 60000 });
    await page.evaluate(() => document.getElementById("canvas-preview")?.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(IMG, "01-recipe.png") });
    steps.push({ no: 1, title: "素材/配方工具面", assertion: `list_assets 59（32/17/10）分页 OK；list_recipes 22（20+2）分页/风格过滤 OK；list_styles 4；list_fonts 10；get_recipe→render 1080×1440`, image: "img/01-recipe.png", ok: true });

    const inspect = await call("inspect_layout", {});
    assert(inspect.ok && Array.isArray(inspect.nodes), "inspect_layout 失败");
    const svg = await call("export_svg", {});
    assert(svg.ok && String(svg.svg).startsWith("<svg"), "export_svg 失败");
    const png = await call("export_canvas_png", { scale: 2, filename: "canvas-tool-v1.png" });
    assert(png.ok && png.width === 2160 && png.height === 2880, `export PNG 失败：${JSON.stringify(png).slice(0, 200)}`);
    await page.evaluate(() => document.getElementById("canvas-preview")?.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(IMG, "02-inspect-export.png") });
    steps.push({ no: 2, title: "inspect + 导出", assertion: `inspect 节点 ${inspect.nodes.length}；SVG ${svg.bytes}B；PNG ${png.width}×${png.height}`, image: "img/02-inspect-export.png", ok: true });

    const fixtureCases = [["inter.ttf", "TTF"], ["source-sans-3.otf", "OTF"], ["inter.woff", "WOFF"], ["inter.woff2", "WOFF2"]];
    const facts = [];
    for (const [file, kind] of fixtureCases) {
      const info = await call("font_info", { url: fixtureBase + file });
      assert(info.ok && info.family && info.numGlyphs > 0, `${kind} fixture 失败：${JSON.stringify(info).slice(0, 200)}`);
      assert(Number.isFinite(info.weight) && info.weight >= 100 && info.weight <= 900, `${kind} weight 缺失/非法：${info.weight}`);
      assert(info.style === "normal" || info.style === "italic", `${kind} style 非法：${info.style}`);
      assert(Number.isInteger(info.bytes) && info.bytes > 1000, `${kind} bytes 非法：${info.bytes}`);
      assert(Array.isArray(info.characterSetRanges) && info.characterSetRanges.length > 0, `${kind} characterSetRanges 缺失`);
      assert(typeof info.characterSetRangesTruncated === "boolean", `${kind} characterSetRangesTruncated 缺失`);
      facts.push(`${kind}=${info.family}/${info.numGlyphs}/w${info.weight}/${info.style}/${info.bytes}B`);
    }
    const noCorsInfo = await call("font_info", { url: noCorsBase + "inter.ttf" });
    assert(noCorsInfo.ok === false && String(noCorsInfo.error).includes("素材库"), `无 CORS 未兜底：${JSON.stringify(noCorsInfo).slice(0, 200)}`);
    const corrupt = await call("font_info", { url: fixtureBase + "corrupt.woff2" });
    assert(corrupt.ok === false, "损坏字体应失败");
    const empty = await call("font_info", { url: fixtureBase + "empty.ttf" });
    assert(empty.ok === false && String(empty.error).includes("空"), `空字体未拒绝：${JSON.stringify(empty)}`);
    const oversize = await call("font_info", { url: fixtureBase + "oversize.ttf" });
    assert(oversize.ok === false && String(oversize.error).includes("30MB"), `超限字体未拒绝：${JSON.stringify(oversize).slice(0, 200)}`);
    const redirectFont = await call("font_info", { url: fixtureBase + "redirect-private.woff2" });
    assert(redirectFont.ok === false && /重定向|私网|不允许/.test(String(redirectFont.error)), `重定向到私网未拒绝：${JSON.stringify(redirectFont).slice(0, 240)}`);
    const redirectSvg = await call("import_asset", { url: fixtureBase + "redirect-private.svg", type: "svg" });
    assert(redirectSvg.ok === false && /重定向|私网|不允许/.test(String(redirectSvg.error)), `SVG 重定向到私网未拒绝：${JSON.stringify(redirectSvg).slice(0, 240)}`);
    const text = await call("text_to_svg", { url: fixtureBase + "inter.woff2", text: "UPLOADS FONT / INTER", fontSize: 56, fill: "#111827" });
    assert(text.ok && text.node && text.node.type === "svg", `text_to_svg 失败：${JSON.stringify(text).slice(0, 200)}`);
    await page.screenshot({ path: join(IMG, "03-font-fixtures.png") });
    steps.push({ no: 3, title: "字体 fixtures（TTF/OTF/WOFF/WOFF2 + 负例）", assertion: `${facts.join(" · ")}；noCors/corrupt/empty/oversize/redirect-private 均 ok:false；text_to_svg node=svg`, image: "img/03-font-fixtures.png", ok: true });

    const svgUrl = `${base}fixtures/star.svg`;
    const imported = await call("import_asset", { url: svgUrl, type: "svg", name: "fixture-star" });
    assert(imported.ok && imported.assetId, `import_asset 失败：${JSON.stringify(imported).slice(0, 200)}`);
    const beforeComposed = await page.getAttribute("#canvas-preview", "src");
    const composed = await call("render_card", { spec: { width: 800, height: 500, background: "#ffffff", root: { type: "div", props: { id: "root", style: { width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 24, backgroundColor: "#ffffff" }, children: [
      { type: "img", props: { id: "star", src: `asset:${imported.assetId}`, style: { width: 160, height: 160 } } },
      text.node,
    ] } } } });
    assert(composed.ok, `组合渲染失败：${JSON.stringify(composed).slice(0, 200)}`);
    await page.waitForFunction((prev) => document.getElementById("canvas-preview")?.getAttribute("src") !== prev, beforeComposed, { timeout: 60000 });
    await page.evaluate(() => document.getElementById("canvas-preview")?.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(IMG, "04-import.png") });
    const compressed = await call("import_asset", {
      url: "https://images.pexels.com/photos/302899/pexels-photo-302899.jpeg?w=2400&auto=compress&cs=tinysrgb",
      type: "image",
      maxWidth: 1200,
      maxHeight: 1200,
      targetBytes: 40000,
    });
    assert(compressed.ok && compressed.bytes > 0 && compressed.bytes <= 40000, `targetBytes 压缩未达上限：${JSON.stringify(compressed).slice(0, 240)}`);
    assert(Array.isArray(compressed.warnings) && compressed.warnings.some((w) => ["compressed", "resized"].includes(w.code)), `压缩 warnings 缺失：${JSON.stringify(compressed.warnings)}`);
    const cleaned = await call("import_asset", { url: `${fixtureBase}cleanable.svg`, type: "svg" });
    assert(cleaned.ok && Array.isArray(cleaned.warnings) && cleaned.warnings.some((w) => w.code === "svg_sanitized"), `SVG 清洗 warning 缺失：${JSON.stringify(cleaned).slice(0, 240)}`);
    steps.push({ no: 4, title: "import_asset targetBytes/清洗 warnings + 字体 path 组合", assertion: `assetId=${imported.assetId}；render ok 800×500；压缩 ${compressed.bytes}B≤40000 ${compressed.warnings.map((w) => w.code).join(",")}；SVG cleaning warning`, image: "img/04-import.png", ok: true });

    const reportSteps = steps.map((s) => ({
      id: `S${s.no}`,
      intent: s.title,
      assertion: s.assertion,
      image: s.image,
      imageMeta: s.image ? "1440×960 · Chromium 实拍" : undefined,
      ok: s.ok,
    }));
    writeFileSync(join(REPORT, "steps.json"), JSON.stringify({
      title: "Canvas 工具 v1：素材/配方/字体/导入定向 E2E",
      brand: "FDE2E™ fde2e-tools · 端到端交付报告",
      subtitle: "registry 单源（32 背景/17 形状/10 字体/22 配方）+ 四格式字体 fixtures + targetBytes/SSRF 负例 + import_asset",
      meta: `2026-11-28 · canvas-tool-v1 Wave B2 · 真 Chromium WebMCP · ${steps.length} 步全绿`,
      thesis: "本轮补齐 reviewer P1-2/P1-3/P1-4：font_info 有界元数据、import_asset targetBytes/清洗 warnings、localhost 门与重定向逐跳复验。",
      env: [
        ["仓库", "fde2e-tools-v0 · apps/canvas（Satori 0.63.x + resvg-wasm）"],
        ["验证方式", "Playwright Chromium 156 + --enable-blink-features=WebMCP；本地 dist 静态服务"],
        ["证据", "逐步截图 + tool 断言；E2E 报告由 scripts/e2e-report-gen.mjs 生成"],
      ],
      sections: [{ title: "1 · 素材/配方/字体/导入", note: "WebMCP 原生工具面 + 字体 fixtures + 负例 + import_asset。", steps: reportSteps }],
      summary: { pass: steps.filter((s) => s.ok).length, fail: steps.filter((s) => !s.ok).length },
    }, null, 2));
    console.log(`✓ canvas-tool-v1 定向 E2E 通过：${steps.length} 步 → ${REPORT}`);
  } finally {
    await browser.close().catch(() => {});
    server.close();
    noCors.close();
  }
}

main().catch((e) => { console.error("✗ canvas-tool-v1 定向 E2E 失败：", e); process.exit(1); });
