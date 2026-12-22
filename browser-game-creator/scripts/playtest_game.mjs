#!/usr/bin/env node
/**
 * Headless browser playtest gate for games that follow the observability contract
 * (window.render_game_to_text / window.advanceTime). See
 * references/ui-input-and-playtest.md.
 *
 * Needs Node 18+ and `playwright` resolvable from the current directory or next
 * to this script:  npm i -D playwright && npx playwright install chromium
 *
 * Usage: node playtest_game.mjs <dir | file.html | http-url> [--out DIR] [--seed N] [--json]
 * A directory with a built dist/ is served from dist/. An unbuilt Vite project
 * needs `npm run build` first, or pass the dev server URL.
 * Exit codes: 0 pass, 1 a check failed, 2 could not run.
 */
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { existsSync, mkdirSync, statSync, createReadStream } from "node:fs";
import { extname, join, resolve, dirname, basename, sep } from "node:path";

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript",
  ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg",
  ".svg": "image/svg+xml", ".wasm": "application/wasm", ".glb": "model/gltf-binary",
  ".ogg": "audio/ogg", ".mp3": "audio/mpeg", ".woff2": "font/woff2",
};

function fail(message) {
  console.error(`Error: ${message}`);
  process.exit(2);
}

function parseArgs(argv) {
  const opts = { target: null, out: "playtest-shots", seed: 42, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--out") opts.out = argv[++i];
    else if (a === "--seed") opts.seed = Number(argv[++i]);
    else if (a === "--json") opts.json = true;
    else if (a === "-h" || a === "--help") {
      console.log("node playtest_game.mjs <dir|file.html|url> [--out DIR] [--seed N] [--json]");
      process.exit(0);
    } else if (!opts.target) opts.target = a;
    else fail(`unexpected argument ${a}`);
  }
  if (!opts.target) fail("missing target (directory, .html file, or URL)");
  return opts;
}

async function loadChromium() {
  for (const base of [join(process.cwd(), "noop.js"), import.meta.url]) {
    try {
      return createRequire(base)("playwright").chromium;
    } catch {
      /* try the next location */
    }
  }
  return fail("playwright not found. Run: npm i -D playwright && npx playwright install chromium");
}

async function launch(chromium) {
  // Permits software WebGL on GPU-less hosts without forcing it on machines that have a GPU.
  const args = ["--enable-unsafe-swiftshader"];
  try {
    return await chromium.launch({ args });
  } catch {
    try {
      return await chromium.launch({ args, channel: "chrome" });
    } catch (err) {
      return fail(`no browser available (${err.message.split("\n")[0]})`);
    }
  }
}

async function serve(target) {
  if (/^https?:\/\//.test(target)) return { url: target, close: () => {} };
  let root = resolve(target);
  if (!existsSync(root)) fail(`no such path: ${target}`);
  let entry = "index.html";
  if (statSync(root).isFile()) {
    entry = basename(root);
    root = dirname(root);
  } else if (existsSync(join(root, "dist", "index.html"))) {
    root = join(root, "dist");
  } else if (existsSync(join(root, "src", "main.ts"))) {
    fail("unbuilt Vite project: run `npm run build` first, or pass the dev server URL");
  }
  if (!existsSync(join(root, entry))) fail(`${join(root, entry)} not found`);

  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (path === "/favicon.ico") return res.writeHead(204).end();
    const file = resolve(root, `.${path === "/" ? `/${entry}` : path}`);
    if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) {
      return res.writeHead(404).end();
    }
    res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
    createReadStream(file).pipe(res);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() };
}

const opts = parseArgs(process.argv.slice(2));
const chromium = await loadChromium();
const server = await serve(opts.target);
const browser = await launch(chromium);
mkdirSync(opts.out, { recursive: true });

const results = [];
const errors = [];
const record = (id, status, detail = "") => results.push({ id, status, detail });
const check = (id, ok, detail = "") => record(id, ok ? "PASS" : "FAIL", ok ? "" : detail);

let openContext = null;
async function open(viewport, deviceScaleFactor = 1, extra = {}) {
  // One page at a time: idle render loops in other tabs would starve this one.
  await openContext?.close();
  const context = await browser.newContext({ viewport, deviceScaleFactor, ...extra });
  openContext = context;
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("requestfailed", (r) => errors.push(`request failed: ${r.url()}`));
  page.on("response", (r) => r.status() >= 400 && errors.push(`HTTP ${r.status()}: ${r.url()}`));
  const url = new URL(server.url);
  url.searchParams.set("seed", String(opts.seed));
  await page.goto(url.href, { waitUntil: "load" });
  await page.waitForFunction(
    () => typeof window.render_game_to_text === "function" && typeof window.advanceTime === "function",
    null,
    { timeout: 15000 },
  );
  return page;
}

const snap = (page) => page.evaluate(() => JSON.parse(window.render_game_to_text()));
const advance = (page, ms) => page.evaluate(async (t) => JSON.parse(await window.advanceTime(t)), ms);
const shot = (page, name) => page.screenshot({ path: join(opts.out, `${name}.png`) });
/** Simulation state that must be identical between two runs with the same seed and inputs. */
const fingerprint = (s) => JSON.stringify([s.mode, s.tick, s.score, s.player, s.entities]);

/** Fresh page on the manual clock, started with Enter. */
async function startRun() {
  const page = await open({ width: 1280, height: 720 });
  await advance(page, 0); // takes the clock away from requestAnimationFrame
  await page.keyboard.press("Enter");
  return page;
}

async function run() {
  const page = await open({ width: 1280, height: 720 });
  const title = await snap(page);
  const required = ["title", "mode", "seed", "tick", "simTime", "score", "bestScore", "coords", "bounds", "player", "entities"];
  const missing = required.filter((k) => !(k in title));
  check("snapshot-schema", missing.length === 0, `missing keys: ${missing.join(", ")}`);
  check("title-state", title.mode === "title" && title.tick === 0, `mode=${title.mode} tick=${title.tick}`);
  check("seed-override", title.seed === opts.seed, `seed=${title.seed}, expected ${opts.seed}`);
  const scroll = await page.evaluate(() => [
    document.documentElement.scrollWidth - window.innerWidth,
    document.documentElement.scrollHeight - window.innerHeight,
  ]);
  check("no-scroll", scroll[0] <= 0 && scroll[1] <= 0, `overflow ${scroll}`);
  await shot(page, "desktop-title");

  const a = await startRun();
  const started = await snap(a);
  check("title-to-playing", started.mode === "playing", `mode=${started.mode} after Enter`);

  // Wait on real frames, not wall time, so slow hosts cannot pass by rendering nothing.
  await a.evaluate(() => new Promise((done) => { let n = 0; (function f() { ++n < 4 ? requestAnimationFrame(f) : done(); })(); }));
  const idle = await snap(a);
  check("manual-clock", idle.tick === started.tick, `tick moved ${started.tick} -> ${idle.tick} without advanceTime`);

  const one = await advance(a, 1000);
  check("fixed-step", one.tick - idle.tick === 60, `1000ms advanced ${one.tick - idle.tick} ticks, expected 60`);
  await shot(a, "desktop-playing");

  const b = await startRun();
  let ten;
  for (let i = 0; i < 10; i++) ten = await advance(b, 100);
  check("determinism", fingerprint(one) === fingerprint(ten), "1x1000ms and 10x100ms differ under the same seed");

  const c = await startRun();
  const before = await snap(c);
  await c.keyboard.down("ArrowRight");
  const moved = await advance(c, 250);
  await c.keyboard.up("ArrowRight");
  check("input-moves-player", moved.player.x > before.player.x, `player.x ${before.player.x} -> ${moved.player.x}`);

  await c.keyboard.press("KeyP");
  const paused = await snap(c);
  const frozen = await advance(c, 500);
  check("pause-freezes", paused.mode === "paused" && frozen.tick === paused.tick, `mode=${paused.mode} tick ${paused.tick} -> ${frozen.tick}`);
  await c.keyboard.press("KeyP");

  await c.evaluate(() => window.dispatchEvent(new Event("blur")));
  const blurred = await snap(c);
  check("blur-pauses", blurred.mode === "paused", `mode=${blurred.mode} after window blur`);
  if (blurred.mode === "paused") await c.keyboard.press("KeyP");

  let now = await snap(c);
  for (let i = 0; i < 1200 && now.mode === "playing"; i++) now = await advance(c, 250);
  if (now.mode !== "gameover") {
    record("gameover-restart", "SKIP", `idle player reached no gameover (mode=${now.mode}); test loss and restart by hand`);
  } else {
    await shot(c, "desktop-gameover");
    await c.keyboard.press("Space");
    check("gameover-debounce", (await snap(c)).mode === "gameover", "instant Space skipped the game over screen");
    await advance(c, 500);
    await c.keyboard.press("Enter");
    const again = await snap(c);
    check(
      "clean-restart",
      again.mode === "playing" && again.tick === 0 && again.score === 0 && again.player.alive !== false,
      `mode=${again.mode} tick=${again.tick} score=${again.score}`,
    );
  }

  const m = await open({ width: 390, height: 844 }, 2, { hasTouch: true, isMobile: true });
  const dpr = await m.evaluate(() => {
    const el = document.querySelector("canvas");
    return el ? { backing: el.width, css: el.clientWidth } : null;
  });
  if (!dpr) record("hidpi-canvas", "SKIP", "no canvas element");
  else check("hidpi-canvas", Math.abs(dpr.backing - dpr.css * 2) <= 2, `backing ${dpr.backing}px for ${dpr.css} CSS px at DPR 2`);
  await shot(m, "mobile-title");
  await advance(m, 0);
  const button = m.locator("button", { hasText: /start|play|launch/i }).first();
  if (await button.count()) await button.tap();
  else await m.keyboard.press("Enter");
  await advance(m, 500);
  check("mobile-start", (await snap(m)).mode === "playing", "tapping the primary button did not start a run");
  await shot(m, "mobile-playing");
}

try {
  await run();
} catch (err) {
  record("harness", "FAIL", err.message.split("\n")[0]);
} finally {
  check("zero-errors", errors.length === 0, [...new Set(errors)].slice(0, 5).join(" | "));
  await browser.close();
  server.close();
}

const failed = results.filter((r) => r.status === "FAIL").length;
if (opts.json) {
  console.log(JSON.stringify({ target: opts.target, passed: failed === 0, screenshots: resolve(opts.out), results }, null, 2));
} else {
  for (const r of results) console.log(`[${r.status}] ${r.id}${r.detail ? ` - ${r.detail}` : ""}`);
  console.log(`\n${failed ? `${failed} check(s) failed` : "All checks passed"}. Screenshots: ${resolve(opts.out)}`);
  console.log("Look at the screenshots: the script cannot judge clipping, overlap, or readability.");
}
process.exit(failed ? 1 : 0);
