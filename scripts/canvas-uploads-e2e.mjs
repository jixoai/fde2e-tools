#!/usr/bin/env node
/*
 * Canvas × omni 素材库 E2E（canvas-tool-v1 D5.4 / D3）
 *
 * 真实本地服务：
 * 1. 隔离启动 fde2e-omni-v1 服务端（临时 STATE/uploads 目录，随机端口）；
 * 2. POST /api/uploads 上传 WOFF2 字体与 SVG（真实 /uploads 回源、CORS）；
 * 3. Playwright 打开 Canvas 构建产物，调 font_info/text_to_svg/import_asset/render_card/export_canvas_png。
 *
 * 运行：node scripts/canvas-uploads-e2e.mjs
 * 依赖：apps/canvas/dist 已构建；OMNI_REPO 指向 fde2e-omni-v1（缺省 ../fde2e-omni-v1）。
 * 证据：E2E_REPORT_DIR（缺省 .agents/reports/fde2e-tools/canvas-tool-v1/omni-uploads）。
 */
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { chromium } from "playwright-core";

const ROOT = resolve(new URL("..", import.meta.url).pathname);
const DIST = join(ROOT, "apps", "canvas", "dist");
const OMNI = process.env.OMNI_REPO ? resolve(process.env.OMNI_REPO) : resolve(ROOT, "..", "fde2e-omni-v1");
const REPORT = process.env.E2E_REPORT_DIR
  ? resolve(process.env.E2E_REPORT_DIR)
  : resolve(ROOT, "..", "..", ".agents", "reports", "fde2e-tools", "canvas-tool-v1", "omni-uploads");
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

function serveDist() {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const p = url.pathname === "/" ? "/index.html" : url.pathname;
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const steps = [];

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

async function main() {
  if (!existsSync(join(DIST, "index.html"))) throw new Error("apps/canvas/dist 不存在，先 pnpm --filter canvas build");
  if (!existsSync(join(OMNI, "apps/server/src/index.ts"))) throw new Error(`OMNI_REPO 无效：${OMNI}`);
  const executablePath = findChrome();
  if (!executablePath) throw new Error("找不到 Chromium（设 WEBMCP_CHECK_CHROME）");

  const omniPort = 8796;
  const omniBase = `http://127.0.0.1:${omniPort}`;
  const tmp = `/tmp/canvas-omni-e2e-${Date.now()}`;
  const auth = "Basic " + Buffer.from("canvas-e2e-user:canvas-e2e-pass").toString("base64");
  const child = spawn(process.execPath, ["--experimental-strip-types", "src/index.ts"], {
    cwd: join(OMNI, "apps", "server"),
    env: {
      ...process.env,
      PORT: String(omniPort),
      OMNI_USER: "canvas-e2e-user",
      OMNI_PASS: "canvas-e2e-pass",
      OMNI_INTERNAL_TOKEN: "canvas-e2e-internal-token-0123456789abcdef",
      STATE_FILE: `${tmp}-state.json`,
      OMNI_DB_FILE: `${tmp}-state.db`,
      OMNI_EVIDENCE_FILE: `${tmp}-evidence.jsonl`,
      OMNI_CHAT_DIR: `${tmp}-chat`,
      OMNI_UPLOADS_DIR: `${tmp}-uploads`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const omniLogs = [];
  child.stdout.on("data", (c) => omniLogs.push(String(c)));
  child.stderr.on("data", (c) => omniLogs.push(String(c)));

  let distServer;
  let browser;
  try {
    let healthy = false;
    for (let i = 0; i < 80; i++) {
      try {
        const r = await fetch(`${omniBase}/healthz`);
        if (r.status === 200) { healthy = true; break; }
      } catch { /* not ready */ }
      await sleep(250);
    }
    assert(healthy, `omni 服务未就绪：${omniLogs.slice(-5).join("").slice(0, 500)}`);

    const profileRes = await fetch(`${omniBase}/api/profiles`, {
      method: "POST",
      headers: { authorization: auth, "content-type": "application/json" },
      body: JSON.stringify({ name: "Canvas-E2E" }),
    });
    const profile = await profileRes.json();
    assert(profileRes.status === 200 || profileRes.status === 201, `profiles → ${profileRes.status}`);
    const profileId = profile.id;

    async function upload(file, mime) {
      const bytes = readFileSync(file);
      const r = await fetch(`${omniBase}/api/uploads?profileId=${profileId}`, {
        method: "POST",
        headers: { authorization: auth, "content-type": "application/json" },
        body: JSON.stringify({ dataBase64: bytes.toString("base64"), mime }),
      });
      const body = await r.json();
      assert(r.status === 201 && body.url, `upload ${mime} → ${r.status} ${JSON.stringify(body).slice(0, 200)}`);
      return body.url;
    }

    const fontUrl = `${omniBase}${await upload(join(ROOT, "apps/canvas/public/fonts/inter.woff2"), "font/woff2")}`;
    // 国内源素材：iconfont.cn 官方 sprite（at.alicdn.com）→ 提取一个 symbol → 真 SVG；
    // 不伪造 iconfont 单图标直链（iconfont 只发布整包 sprite/SVG 字体）。
    const ICONFONT_SPRITE = "https://at.alicdn.com/t/c/font_4824150_3uaoe15bhq.js";
    const spriteText = await (await fetch(ICONFONT_SPRITE)).text();
    const symbol = /<symbol[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/symbol>/.exec(spriteText);
    assert(symbol, "iconfont sprite 未找到 symbol");
    const svgSource = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 1024 1024" data-icon="${symbol[1]}">${symbol[2]}</svg>`;
    const svgTmp = `${tmp}-iconfont.svg`;
    writeFileSync(svgTmp, svgSource);
    const svgUrl = `${omniBase}${await upload(svgTmp, "image/svg+xml")}`;

    distServer = await serveDist();
    const canvasBase = `http://127.0.0.1:${distServer.address().port}/`;
    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: ["--enable-blink-features=WebMCP", "--use-angle=swiftshader"],
    });
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
    page.setDefaultTimeout(120000);
    page.setDefaultNavigationTimeout(120000);
    await page.goto(canvasBase, { waitUntil: "load" });
    await page.waitForFunction(
      () => document.modelContext && document.modelContext.getTools().then((ts) => ts.some((t) => t.name === "font_info")),
      { timeout: 120000 },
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

    // open → webmcp_list：真 Chromium WebMCP 原生工具面
    const toolNames = await page.evaluate(async () => (await document.modelContext.getTools()).map((t) => t.name));
    for (const need of ["render_card", "inspect_layout", "export_canvas_png", "font_info", "text_to_svg", "import_asset"]) {
      assert(toolNames.includes(need), `webmcp_list 缺 ${need}（实际 ${toolNames.join(",")}）`);
    }

    const info = await call("font_info", { url: fontUrl, source: "omni:/uploads", license: "OFL-1.1" });
    assert(info.ok && info.family === "Inter" && info.numGlyphs > 0, `font_info 失败：${JSON.stringify(info).slice(0, 300)}`);
    assert(Number.isFinite(info.weight) && info.bytes > 0 && Array.isArray(info.characterSetRanges), `font_info 元数据缺失：${JSON.stringify(info).slice(0, 200)}`);
    const text = await call("text_to_svg", { url: fontUrl, text: "OMNI FONT / UPLOADS", fontSize: 64, fill: "#111827" });
    assert(text.ok && text.node, `text_to_svg 失败：${JSON.stringify(text).slice(0, 300)}`);

    const imported = await call("import_asset", { url: svgUrl, type: "svg", name: "uploads-star" });
    assert(imported.ok && imported.assetId, `import_asset 失败：${JSON.stringify(imported).slice(0, 300)}`);

    const beforePreview = await page.getAttribute("#canvas-preview", "src");
    const render = await call("render_card", {
      spec: {
        width: 800,
        height: 500,
        background: "#ffffff",
        root: {
          type: "div",
          props: {
            id: "root",
            style: { width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 24, backgroundColor: "#ffffff" },
            children: [
              { type: "img", props: { id: "star", src: `asset:${imported.assetId}`, style: { width: 160, height: 160 } } },
              text.node,
              { type: "div", props: { id: "caption", style: { fontSize: 28, color: "#475569" }, children: "omni /uploads → Canvas" } },
            ],
          },
        },
      },
    });
    assert(render.ok, `render_card 失败：${JSON.stringify(render).slice(0, 300)}`);
    const inspect = await call("inspect_layout", {});
    assert(inspect.ok && Array.isArray(inspect.nodes) && inspect.nodes.length > 0, `inspect_layout 失败：${JSON.stringify(inspect).slice(0, 200)}`);
    await page.waitForFunction((prev) => document.getElementById("canvas-preview")?.getAttribute("src") !== prev, beforePreview, { timeout: 120000 });
    await page.evaluate(() => document.getElementById("canvas-preview")?.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(600);
    const png = await call("export_canvas_png", { scale: 1, filename: "omni-uploads.png" });
    assert(png.ok && png.width === 800 && png.height === 500, `export_canvas_png 失败：${JSON.stringify(png).slice(0, 200)}`);

    await page.screenshot({ path: join(IMG, "omni-uploads.png") });
    steps.push({
      id: "S1",
      intent: "真实 omni 服务端上传 WOFF2/SVG → /uploads CORS → Canvas font_info/text_to_svg/import_asset → render/export。",
      assertion: `tools=${toolNames.length}；font=${info.family}/${info.numGlyphs}/w${info.weight}/${info.bytes}B；inspect=${inspect.nodes.length} 节点；iconfont=${symbol[1]}；assetId=${imported.assetId}；PNG ${png.width}×${png.height}`,
      image: "img/omni-uploads.png",
      fontUrl,
      svgUrl,
      iconSource: ICONFONT_SPRITE,
      icon: symbol[1],
      tools: toolNames.length,
      inspectNodes: inspect.nodes.length,
      family: info.family,
      glyphs: info.numGlyphs,
      weight: info.weight,
      bytes: info.bytes,
      textLines: text.lines?.length ?? null,
      assetId: imported.assetId,
      png: { width: png.width, height: png.height, bytes: png.bytes },
      ok: true,
    });
    writeFileSync(join(REPORT, "steps.json"), JSON.stringify({
      title: "Canvas × omni /uploads 技能素材链 E2E",
      brand: "FDE2E™ fde2e-tools · 端到端交付报告",
      subtitle: "真 omni 服务端上传 WOFF2 + iconfont.cn sprite 提取 SVG → /uploads CORS → Canvas 工具链",
      meta: `2026-11-28 · canvas-tool-v1 Wave B2 · ${steps.length} 步全绿`,
      thesis: "国内源素材/字体经 omni 素材库 /uploads 回源，Canvas 用 font_info/text_to_svg/import_asset/render/export 消费。",
      sections: [{ title: "1 · 素材库回源链", note: "真 omni 服务 + 真 /uploads。", steps }],
      summary: { pass: steps.length, fail: 0 },
    }, null, 2));
    console.log(`✓ Canvas × omni /uploads E2E 通过：${info.family}/${info.numGlyphs} glyphs；assetId=${imported.assetId}；PNG ${png.width}×${png.height}`);
    console.log(`  证据 → ${REPORT}`);
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (distServer) distServer.close();
    child.kill("SIGTERM");
    setTimeout(() => { try { child.kill("SIGKILL"); } catch { /* gone */ } }, 3000).unref();
    rmSync(tmp, { force: true });
  }
}

main().catch((e) => { console.error("✗ Canvas × omni /uploads E2E 失败：", e); process.exit(1); });
