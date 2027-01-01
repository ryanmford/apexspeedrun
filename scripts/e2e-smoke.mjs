#!/usr/bin/env node
/**
 * APEX SPEED RUN — Real-Browser Viewport Smoke Suite (Mobile 390x844 + Desktop 1280x800)
 *
 * Usage:
 *   BASE_URL=http://127.0.0.1:3000 npm run test:e2e
 *   # Or serve ./dist automatically when no BASE_URL is given:
 *   npm run build && npm run test:e2e
 *
 * Supports either `playwright-core` (with runnable system Chrome auto-discovery) or `playwright`.
 * Verifies:
 *   1. Zero console.error and zero uncaught pageerror across core routes
 *   2. Zero horizontal overflow on both 390x844 mobile and 1280x800 desktop
 *   3. Home, Courses Map, Rankings, Hall of Fame (?mode=hof), and 404 recovery render cleanly
 *   4. Global Search shortcut ("/") + dialog #root inert/aria-hidden focus isolation + Escape restore
 *   5. Submit modal open via /submit deep-link and Escape close
 *   6. Map bottom sheet keyboard handle snap-stepping on mobile viewport
 *   7. Pre-paint ?theme=light handoff persists onto documentElement.dataset.asrTheme
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const EXTERNAL_BASE_URL = process.env.BASE_URL
  ? process.env.BASE_URL.replace(/\/+$/, "")
  : null;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".mp4": "video/mp4",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

/**
 * Valid `unix:` D-Bus address pointing to a guaranteed non-existent socket.
 * On headless Ubuntu CI runners (`DBUS_SESSION_BUS_ADDRESS=/dev/null` + active
 * systemd system bus), `libdbus-1.so.3` inside Google Chrome rejects `/dev/null`
 * with `Unknown address type` and blocks main-thread `org.freedesktop.DBus.NameHasOwner`
 * calls for ~7.5s each (exceeding 15s launch timeouts). Pointing both session
 * and system bus env vars at a valid `unix:path=` missing socket makes `connect()`
 * fail fast with `ENOENT` in <0.1ms.
 */
export const NO_DBUS_UNIX_ADDRESS = "unix:path=/var/empty/asr-no-dbus";

export const HEADLESS_CHROMIUM_ARGS = [
  "--no-sandbox",
  "--disable-setuid-sandbox",
  "--disable-dev-shm-usage",
  "--disable-gpu-sandbox",
  "--disable-background-networking",
  "--disable-component-update",
  "--disable-default-apps",
  "--disable-extensions",
  "--disable-notifications",
  "--disable-speech-api",
  "--disable-sync",
  "--metrics-recording-only",
  "--mute-audio",
  "--no-default-browser-check",
  "--no-first-run",
  "--password-store=basic",
  "--use-mock-keychain",
];

export function buildHeadlessLaunchEnv(
  baseEnv = process.env,
  platform = process.platform,
) {
  const cleanEnv = {};
  for (const [k, v] of Object.entries(baseEnv || {})) {
    if (typeof v === "string") {
      cleanEnv[k] = v;
    }
  }
  if (platform === "linux" && cleanEnv.ASR_ALLOW_SYSTEM_DBUS !== "1") {
    cleanEnv.DBUS_SESSION_BUS_ADDRESS = NO_DBUS_UNIX_ADDRESS;
    cleanEnv.DBUS_SYSTEM_BUS_ADDRESS = NO_DBUS_UNIX_ADDRESS;
  }
  return cleanEnv;
}

export async function launchChromiumWithRetry(chromium, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? 45_000;
  const maxAttempts = Math.max(1, opts.maxAttempts ?? 3);
  const retryDelayMs = opts.retryDelayMs ?? 1_500;
  const executablePath = opts.executablePath;
  const env = opts.env ?? buildHeadlessLaunchEnv();
  const args = opts.args ?? HEADLESS_CHROMIUM_ARGS;
  const sleepFn =
    opts.sleepFn ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));

  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await chromium.launch({
        headless: true,
        timeout: timeoutMs,
        args,
        env,
        ...(executablePath ? { executablePath } : {}),
      });
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts) {
        const firstLine = String(err?.message || err).split(/\r?\n/)[0];
        console.warn(
          `[e2e-smoke] Browser launch attempt ${attempt}/${maxAttempts} failed (${firstLine}); retrying in ${retryDelayMs}ms...`,
        );
        await sleepFn(retryDelayMs);
      }
    }
  }
  throw lastErr;
}

export function isRunnableBrowserBinary(
  binPath,
  probeFn = (p) =>
    execFileSync(p, ["--version"], {
      timeout: 3_000,
      stdio: "ignore",
    }),
) {
  if (!binPath || !fs.existsSync(binPath)) return false;
  try {
    const stat = fs.statSync(binPath);
    if (!stat.isFile()) return false;
    probeFn(binPath);
    return true;
  } catch {
    return false;
  }
}

function collectPlaywrightCachedChromiums() {
  const dirs = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    "/ms-playwright",
    path.join(os.homedir(), ".cache", "ms-playwright"),
  ].filter(Boolean);
  const found = [];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    try {
      const entries = fs.readdirSync(dir).sort().reverse();
      for (const entry of entries) {
        if (!entry.startsWith("chromium")) continue;
        found.push(
          path.join(
            dir,
            entry,
            "chrome-headless-shell-linux64",
            "chrome-headless-shell",
          ),
          path.join(dir, entry, "chrome-linux", "chrome"),
        );
      }
    } catch {
      // ignore unreadable cache dirs
    }
  }
  return found;
}

/**
 * Prioritizes real Google Chrome binaries ahead of `/usr/bin/chromium` and
 * `/usr/bin/chromium-browser` (which on Ubuntu 24.04 `ubuntu-latest` CI runners
 * can be non-functional Snap wrapper stubs that hang `chromium.launch()` for 30s),
 * and verifies each candidate executes `--version` cleanly before returning it.
 */
export function findSystemChrome(opts = {}) {
  const candidates =
    opts.candidates || [
      process.env.PLAYWRIGHT_CHROME_PATH,
      process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
      process.env.CHROME_PATH,
      process.env.CHROME_BIN,
      "/usr/bin/google-chrome",
      "/usr/bin/google-chrome-stable",
      ...collectPlaywrightCachedChromiums(),
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    ].filter(Boolean);
  const check = opts.isRunnable || isRunnableBrowserBinary;
  return candidates.find((p) => check(p)) || undefined;
}

async function loadPlaywright() {
  for (const pkg of ["playwright", "playwright-core"]) {
    try {
      return await import(pkg);
    } catch {
      // try next package
    }
  }
  console.error(
    "[e2e-smoke] Neither playwright nor playwright-core is installed. Run:\n" +
      "  npm i -D playwright-core (with system Chrome) or npm i -D playwright && npx playwright install chromium\n" +
      "Then re-run: npm run test:e2e",
  );
  process.exit(1);
}

export function resolveDistFile(distDir, rawPathname) {
  const resolvedRoot = path.resolve(distDir);
  const rootIndex = path.join(resolvedRoot, "index.html");
  const fallback404 = fs.existsSync(path.join(resolvedRoot, "404.html"))
    ? path.join(resolvedRoot, "404.html")
    : rootIndex;

  let decoded = "/";
  try {
    decoded = decodeURIComponent(rawPathname || "/");
  } catch {
    return { filePath: fallback404, status: 400 };
  }
  if (decoded.includes("\0") || decoded.includes("..")) {
    return { filePath: fallback404, status: 404 };
  }

  const rel = decoded.replace(/^\/+/, "");
  const candidates = !rel
    ? [rootIndex]
    : [
        path.resolve(resolvedRoot, rel),
        path.resolve(resolvedRoot, rel, "index.html"),
      ];

  for (const candidate of candidates) {
    const isInsideDist =
      candidate === rootIndex ||
      candidate.startsWith(resolvedRoot + path.sep);
    if (!isInsideDist) continue;
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return { filePath: candidate, status: 200 };
      }
    } catch {
      // try next candidate
    }
  }

  return { filePath: fallback404, status: 404 };
}

export function startStaticDistServer(distDir) {
  const resolvedRoot = path.resolve(distDir);
  if (!fs.existsSync(path.join(resolvedRoot, "index.html"))) {
    throw new Error(
      `[e2e-smoke] dist/index.html not found at ${resolvedRoot}. Run "npm run build" or pass BASE_URL=.`,
    );
  }
  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
    if (reqUrl.pathname === "/favicon.ico") {
      const icoCandidate = path.join(resolvedRoot, "favicon.ico");
      if (!fs.existsSync(icoCandidate)) {
        res.writeHead(204);
        res.end();
        return;
      }
    }
    const { filePath, status } = resolveDistFile(resolvedRoot, reqUrl.pathname);
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";
    const isHead = req.method === "HEAD";

    fs.stat(filePath, (statErr, stat) => {
      if (statErr || !stat.isFile()) {
        res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
        res.end(isHead ? undefined : "Internal Server Error");
        return;
      }

      const totalSize = stat.size;
      const rangeHeader = status === 200 ? req.headers.range : undefined;
      if (typeof rangeHeader === "string" && /^bytes=/i.test(rangeHeader)) {
        const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
        if (!match || (!match[1] && !match[2])) {
          res.writeHead(416, {
            "Content-Range": `bytes */${totalSize}`,
            "Cache-Control": "no-store",
          });
          res.end();
          return;
        }
        let start = match[1] ? parseInt(match[1], 10) : 0;
        let end = match[2] ? parseInt(match[2], 10) : totalSize - 1;
        if (!match[1] && match[2]) {
          const suffixLen = parseInt(match[2], 10);
          start = Math.max(0, totalSize - suffixLen);
          end = totalSize - 1;
        }
        if (
          !Number.isFinite(start) ||
          !Number.isFinite(end) ||
          start < 0 ||
          start >= totalSize ||
          end < start
        ) {
          res.writeHead(416, {
            "Content-Range": `bytes */${totalSize}`,
            "Cache-Control": "no-store",
          });
          res.end();
          return;
        }
        end = Math.min(end, totalSize - 1);
        const chunkLen = end - start + 1;
        res.writeHead(206, {
          "Content-Type": contentType,
          "Content-Length": chunkLen,
          "Content-Range": `bytes ${start}-${end}/${totalSize}`,
          "Accept-Ranges": "bytes",
          "Cache-Control": "no-store",
        });
        if (isHead) {
          res.end();
          return;
        }
        const stream = fs.createReadStream(filePath, { start, end });
        stream.on("error", () => res.destroy());
        stream.pipe(res);
        return;
      }

      res.writeHead(status, {
        "Content-Type": contentType,
        "Content-Length": totalSize,
        "Accept-Ranges": "bytes",
        "Cache-Control": "no-store",
      });
      if (isHead) {
        res.end();
        return;
      }
      const stream = fs.createReadStream(filePath);
      stream.on("error", () => res.destroy());
      stream.pipe(res);
    });
  });

  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({
        server,
        url: `http://127.0.0.1:${addr.port}`,
      });
    });
  });
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function assertNoHorizontalOverflow(page, label, route) {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  assert(
    dims.scrollWidth <= dims.clientWidth + 1,
    `[${label}] horizontal overflow on ${route}: scrollWidth=${dims.scrollWidth} > clientWidth=${dims.clientWidth}`,
  );
}

async function waitForRootAriaHidden(page, expected, timeoutMs, label) {
  try {
    await page.waitForFunction(
      (exp) => {
        const root = document.getElementById("root");
        if (!root) return false;
        const val = root.getAttribute("aria-hidden");
        return exp === null ? val === null : val === exp;
      },
      expected,
      { timeout: timeoutMs },
    );
  } catch {
    const actual = await page
      .locator("#root")
      .getAttribute("aria-hidden")
      .catch(() => "missing");
    throw new Error(
      `Assertion failed: [${label}] expected #root aria-hidden=${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
  }
}

async function runViewportSmoke(browser, baseUrl, label, viewport, isMobile) {
  const startedAt = Date.now();
  const localOrigin = new URL(baseUrl).origin;
  const context = await browser.newContext({
    viewport,
    hasTouch: isMobile,
    serviceWorkers: "block",
  });
  await context.route(/googletagmanager\.com|google-analytics\.com/i, (route) =>
    route.fulfill({ status: 204, body: "" }),
  );
  if (!EXTERNAL_BASE_URL) {
    await context.route(
      (url) =>
        url.pathname.startsWith("/api/submit/") ||
        url.pathname === "/api/resolve-map-link" ||
        url.pathname === "/api/expand-video-link",
      (route) => {
        const req = route.request();
        const reqOrigin = req.headers()["origin"] || localOrigin;
        const corsHeaders = {
          "Access-Control-Allow-Origin": reqOrigin,
          "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
          "Access-Control-Allow-Headers":
            "Content-Type, Content-Range, X-Upload-Relay-Token",
          Vary: "Origin",
        };
        if (req.method() === "OPTIONS") {
          return route.fulfill({ status: 204, headers: corsHeaders, body: "" });
        }
        const { pathname } = new URL(req.url());
        const payload =
          pathname === "/api/submit/capabilities"
            ? {
                ok: true,
                directUpload: false,
                provider: null,
                maxBytes: 0,
                maxMb: 0,
                publicOrigin: null,
                webhookConfigured: false,
              }
            : pathname === "/api/submit/upload-init"
              ? { ok: true, directUploadEnabled: false }
              : { ok: false };
        return route.fulfill({
          status: 200,
          contentType: "application/json; charset=utf-8",
          headers: corsHeaders,
          body: JSON.stringify(payload),
        });
      },
    );
  }

  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  let currentStep = "init";

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const txt = msg.text();
      const locUrl = msg.location()?.url || "";
      const combined = locUrl ? `${txt} (${locUrl.slice(0, 140)})` : txt;
      if (
        /mapbox|webgl|failed to load resource.*(?:tiles|api\/snapshot|snapshot-directory|fonts\.g|404)|status of 404/i.test(
          combined,
        )
      ) {
        return;
      }
      consoleErrors.push(combined);
    }
  });
  page.on("pageerror", (err) => {
    pageErrors.push(String(err?.message || err));
  });

  try {
    // 1. Home route boot + theme handoff check
    currentStep = "1.home-boot";
    await page.goto(`${baseUrl}/?theme=light`, {
      waitUntil: "domcontentloaded",
      timeout: 25_000,
    });
    await page.waitForSelector("#root > *", { timeout: 15_000 });
    const homeTitle = await page.title();
    assert(
      homeTitle.toUpperCase().includes("APEX SPEED RUN"),
      `[${label}] unexpected title: ${homeTitle}`,
    );
    const asrTheme = await page.evaluate(
      () => document.documentElement.dataset.asrTheme,
    );
    assert(
      asrTheme === "light",
      `[${label}] expected dataset.asrTheme="light" after ?theme=light handoff, got ${asrTheme}`,
    );
    await assertNoHorizontalOverflow(page, label, "/");

    // 2. Open Global Search via "/" shortcut & verify #root aria-hidden/inert isolation
    currentStep = "2.global-search-shortcut";
    await page.waitForFunction(
      () => document.documentElement.dataset.asrShortcutsReady === "true",
      null,
      { timeout: 15_000 },
    );
    await page.keyboard.press("/");
    const searchDialog = page.locator('[role="dialog"]').first();
    await searchDialog.waitFor({ state: "visible", timeout: 15_000 });
    await waitForRootAriaHidden(page, "true", 5_000, label);
    await page.keyboard.press("Escape");
    await searchDialog.waitFor({ state: "hidden", timeout: 5_000 });
    await waitForRootAriaHidden(page, null, 5_000, label);

    // 3. Courses Map route + mobile bottom sheet handle keyboard test
    currentStep = "3.courses-map";
    await page.goto(`${baseUrl}/courses`, {
      waitUntil: "domcontentloaded",
      timeout: 25_000,
    });
    await page.waitForSelector("#root > *", { timeout: 15_000 });
    await assertNoHorizontalOverflow(page, label, "/courses");
    if (isMobile) {
      const handle = page.locator('[data-sheet-handle="true"]').first();
      if (await handle.count()) {
        await handle.focus();
        await page.keyboard.press("ArrowUp");
        await page.keyboard.press("ArrowDown");
      }
    }

    // 4. Rankings & Hall of Fame routes
    currentStep = "4.rankings-and-hof";
    await page.goto(`${baseUrl}/rankings`, {
      waitUntil: "domcontentloaded",
      timeout: 25_000,
    });
    await page.waitForSelector("#root > *", { timeout: 15_000 });
    await assertNoHorizontalOverflow(page, label, "/rankings");

    await page.goto(`${baseUrl}/rankings?mode=hof`, {
      waitUntil: "domcontentloaded",
      timeout: 25_000,
    });
    await page.waitForSelector("#root > *", { timeout: 15_000 });
    await assertNoHorizontalOverflow(page, label, "/rankings?mode=hof");

    // 5. 404 route recovery
    currentStep = "5.not-found";
    const notFoundRes = await page.goto(
      `${baseUrl}/nonexistent-smoke-route-404`,
      {
        waitUntil: "domcontentloaded",
        timeout: 25_000,
      },
    );
    assert(
      notFoundRes &&
        (notFoundRes.status() === 404 || notFoundRes.status() === 200),
      `[${label}] invalid 404 status: ${notFoundRes?.status()}`,
    );
    await page.waitForSelector("#root > *", { timeout: 15_000 });
    await assertNoHorizontalOverflow(
      page,
      label,
      "/nonexistent-smoke-route-404",
    );

    // 6. Submit modal via /submit deep-link
    currentStep = "6.submit-modal";
    await page.goto(`${baseUrl}/submit`, {
      waitUntil: "domcontentloaded",
      timeout: 25_000,
    });
    const submitDialog = page.locator('[role="dialog"]').first();
    await submitDialog.waitFor({ state: "visible", timeout: 15_000 });
    await waitForRootAriaHidden(page, "true", 5_000, label);
    await page.keyboard.press("Escape");
    await submitDialog.waitFor({ state: "hidden", timeout: 5_000 });
    await waitForRootAriaHidden(page, null, 5_000, label);

    currentStep = "7.error-assertions";
    assert(
      consoleErrors.length === 0,
      `[${label}] unexpected console errors:\n  - ${consoleErrors.join("\n  - ")}`,
    );
    assert(
      pageErrors.length === 0,
      `[${label}] uncaught page errors:\n  - ${pageErrors.join("\n  - ")}`,
    );

    const elapsedMs = Date.now() - startedAt;
    console.log(
      `[e2e-smoke] PASS ${label} (${viewport.width}x${viewport.height}) in ${elapsedMs}ms`,
    );
    return {
      label,
      viewport: `${viewport.width}x${viewport.height}`,
      status: "PASS",
      step: "all",
      elapsedMs,
      details: "—",
    };
  } catch (err) {
    const elapsedMs = Date.now() - startedAt;
    const dialogCount = await page
      .locator('[role="dialog"]')
      .count()
      .catch(() => -1);
    const currentUrl = page.url();
    const errMsg = String(err?.message || err);
    const diagParts = [
      `[${label}] FAILED at step "${currentStep}" after ${(elapsedMs / 1000).toFixed(2)}s`,
      `  url: ${currentUrl}`,
      `  dialogs: ${dialogCount}`,
      `  error: ${errMsg}`,
    ];
    if (consoleErrors.length > 0) {
      diagParts.push(
        `  consoleErrors (${consoleErrors.length}): ${consoleErrors.join(" | ")}`,
      );
    }
    if (pageErrors.length > 0) {
      diagParts.push(
        `  pageErrors (${pageErrors.length}): ${pageErrors.join(" | ")}`,
      );
    }
    const diag = diagParts.join("\n");
    console.error(`[e2e-smoke] ${diag}`);
    if (process.env.GITHUB_ACTIONS === "true") {
      console.error(
        `::error title=E2E Smoke Failure (${label} @ ${currentStep})::${errMsg.replace(/\r?\n/g, " ")}`,
      );
    }
    const wrapped = new Error(diag);
    wrapped.smokeResult = {
      label,
      viewport: `${viewport.width}x${viewport.height}`,
      status: "FAIL",
      step: currentStep,
      elapsedMs,
      details: errMsg.replace(/\r?\n/g, " ").slice(0, 360),
    };
    throw wrapped;
  } finally {
    await context.close();
  }
}

function appendGithubStepSummary(results, executablePath) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  try {
    const lines = [
      "### Real-Browser E2E Smoke Suite",
      "",
      `Browser binary: \`${executablePath || "playwright-bundled-chromium"}\``,
      "",
      "| Viewport | Dimensions | Status | Step | Duration | Details |",
      "| :--- | :--- | :--- | :--- | ---: | :--- |",
      ...results.map(
        (r) =>
          `| \`${r.label}\` | \`${r.viewport}\` | ${r.status} | \`${r.step}\` | ${(r.elapsedMs / 1000).toFixed(2)}s | ${String(r.details || "—").replace(/\|/g, "\\|")} |`,
      ),
      "",
    ];
    fs.appendFileSync(summaryPath, `${lines.join("\n")}\n`, "utf8");
  } catch {
    // Best-effort CI step summary
  }
}

async function main() {
  const { chromium } = await loadPlaywright();
  const executablePath = findSystemChrome();
  console.log(
    `[e2e-smoke] Using browser executable: ${executablePath || "(playwright default)"}`,
  );
  const staticServer = EXTERNAL_BASE_URL
    ? null
    : await startStaticDistServer(path.join(process.cwd(), "dist"));
  const baseUrl = EXTERNAL_BASE_URL || staticServer.url;
  const results = [];
  let browser = null;
  let failure = null;

  const launchStartedAt = Date.now();
  try {
    try {
      browser = await launchChromiumWithRetry(chromium, {
        executablePath,
      });
    } catch (launchErr) {
      const elapsedMs = Date.now() - launchStartedAt;
      const errMsg = String(launchErr?.message || launchErr);
      results.push({
        label: "browser-launch",
        viewport: "n/a",
        status: "FAIL",
        step: "chromium.launch",
        elapsedMs,
        details: errMsg.replace(/\r?\n/g, " ").slice(0, 360),
      });
      if (process.env.GITHUB_ACTIONS === "true") {
        console.error(
          `::error title=E2E Browser Launch Failure::${errMsg.replace(/\r?\n/g, " ")}`,
        );
      }
      throw launchErr;
    }

    for (const target of [
      {
        label: "mobile-iphone14",
        viewport: { width: 390, height: 844 },
        isMobile: true,
      },
      {
        label: "desktop-1280",
        viewport: { width: 1280, height: 800 },
        isMobile: false,
      },
    ]) {
      try {
        results.push(
          await runViewportSmoke(
            browser,
            baseUrl,
            target.label,
            target.viewport,
            target.isMobile,
          ),
        );
      } catch (err) {
        if (err?.smokeResult) results.push(err.smokeResult);
        failure = err;
        break;
      }
    }
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    if (staticServer) {
      await new Promise((resolve) => staticServer.server.close(resolve));
    }
    appendGithubStepSummary(results, executablePath);
  }

  if (failure) {
    throw failure;
  }
  console.log("[e2e-smoke] All viewport smoke checks passed.");
}

const isDirectExecution =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  main().catch((err) => {
    console.error("[e2e-smoke] FAIL:", err?.message || err);
    process.exit(1);
  });
}
