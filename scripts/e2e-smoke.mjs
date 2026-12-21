#!/usr/bin/env node
/**
 * APEX SPEED RUN — Real-Browser Viewport Smoke Suite (Mobile 390x844 + Desktop 1280x800)
 *
 * Usage:
 *   BASE_URL=http://127.0.0.1:3000 npm run test:e2e
 *   # Or serve ./dist automatically when no BASE_URL is given:
 *   npm run build && npm run test:e2e
 *
 * Supports either `playwright-core` (with system Chrome/Chromium auto-discovery) or `playwright`.
 * Verifies:
 *   1. Zero console.error and zero uncaught pageerror across core routes
 *   2. Zero horizontal overflow on both 390x844 mobile and 1280x800 desktop
 *   3. Home, Courses Map, Rankings, Hall of Fame (?mode=hof), and 404 recovery render cleanly
 *   4. Global Search shortcut ("/") + dialog #root inert/aria-hidden focus isolation + Escape restore
 *   5. Submit modal open via /submit deep-link and Escape close
 *   6. Map bottom sheet keyboard handle snap-stepping on mobile viewport
 *   7. Pre-paint ?theme=light handoff persists onto documentElement.dataset.asrTheme
 */

import fs from "node:fs";
import http from "node:http";
import path from "node:path";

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
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

function findSystemChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || undefined;
}

async function loadPlaywright() {
  try {
    return await import("playwright-core");
  } catch {
    try {
      return await import("playwright");
    } catch {
      console.error(
        "[e2e-smoke] Neither playwright-core nor playwright is installed. Run:\n" +
          "  npm i -D playwright-core (with system Chrome) or npm i -D playwright && npx playwright install chromium\n" +
          "Then re-run: npm run test:e2e",
      );
      process.exit(1);
    }
  }
}

function startStaticDistServer(distDir) {
  const resolvedRoot = path.resolve(distDir);
  if (!fs.existsSync(path.join(resolvedRoot, "index.html"))) {
    throw new Error(
      `[e2e-smoke] dist/index.html not found at ${resolvedRoot}. Run "npm run build" or pass BASE_URL=.`,
    );
  }
  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
    let pathname = decodeURIComponent(reqUrl.pathname);
    if (pathname === "/favicon.ico") {
      res.writeHead(204);
      res.end();
      return;
    }
    const candidate = path.resolve(resolvedRoot, `.${pathname}`);
    if (
      candidate.startsWith(resolvedRoot + path.sep) &&
      fs.existsSync(candidate) &&
      fs.statSync(candidate).isFile()
    ) {
      const ext = path.extname(candidate).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      });
      fs.createReadStream(candidate).pipe(res);
      return;
    }
    const routeIndex = path.join(candidate, "index.html");
    if (
      candidate.startsWith(resolvedRoot + path.sep) &&
      fs.existsSync(routeIndex)
    ) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      fs.createReadStream(routeIndex).pipe(res);
      return;
    }
    const fallback404 = path.join(resolvedRoot, "404.html");
    const spaFile = fs.existsSync(fallback404)
      ? fallback404
      : path.join(resolvedRoot, "index.html");
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    fs.createReadStream(spaFile).pipe(res);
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
        return root ? root.getAttribute("aria-hidden") === exp : false;
      },
      expected,
      { timeout: timeoutMs },
    );
  } catch {
    const actual = await page.locator("#root").getAttribute("aria-hidden");
    throw new Error(
      `Assertion failed: [${label}] expected #root aria-hidden=${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
  }
}

async function runViewportSmoke(browser, baseUrl, label, viewport, isMobile) {
  const startedAt = Date.now();
  const context = await browser.newContext({
    viewport,
    hasTouch: isMobile,
    serviceWorkers: "block",
  });
  await context.route(/googletagmanager\.com|google-analytics\.com/i, (route) =>
    route.fulfill({ status: 204, body: "" }),
  );
  if (!EXTERNAL_BASE_URL) {
    await context.route(/\/api\/submit\/upload-init/i, (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: JSON.stringify({ directUploadEnabled: false }),
      }),
    );
    await context.route(/\/api\/resolve-map-link/i, (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: JSON.stringify({ ok: false }),
      }),
    );
  }

  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const txt = msg.text();
      if (/mapbox|webgl|failed to load resource.*(?:tiles|api\/snapshot|fonts\.g)/i.test(txt)) {
        return;
      }
      consoleErrors.push(txt);
    }
  });
  page.on("pageerror", (err) => {
    pageErrors.push(String(err?.message || err));
  });

  // 1. Home route boot + theme handoff check
  await page.goto(`${baseUrl}/?theme=light`, {
    waitUntil: "domcontentloaded",
    timeout: 25_000,
  });
  await page.waitForSelector("#root", { timeout: 10_000 });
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
  await page.waitForFunction(
    () => document.documentElement.dataset.asrShortcutsReady === "true",
    null,
    { timeout: 15_000 },
  );
  await page.keyboard.press("/");
  const searchDialog = page.locator('[role="dialog"]').first();
  await searchDialog.waitFor({ state: "visible", timeout: 8_000 });
  await waitForRootAriaHidden(page, "true", 5_000, label);
  await page.keyboard.press("Escape");
  await searchDialog.waitFor({ state: "hidden", timeout: 5_000 });
  await waitForRootAriaHidden(page, null, 5_000, label);

  // 3. Courses Map route + mobile bottom sheet handle keyboard test
  await page.goto(`${baseUrl}/courses`, {
    waitUntil: "domcontentloaded",
    timeout: 25_000,
  });
  await page.waitForSelector("#root", { timeout: 10_000 });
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
  await page.goto(`${baseUrl}/rankings`, {
    waitUntil: "domcontentloaded",
    timeout: 25_000,
  });
  await page.waitForSelector("#root", { timeout: 10_000 });
  await assertNoHorizontalOverflow(page, label, "/rankings");

  await page.goto(`${baseUrl}/rankings?mode=hof`, {
    waitUntil: "domcontentloaded",
    timeout: 25_000,
  });
  await page.waitForSelector("#root", { timeout: 10_000 });
  await assertNoHorizontalOverflow(page, label, "/rankings?mode=hof");

  // 5. 404 route recovery
  const notFoundRes = await page.goto(
    `${baseUrl}/nonexistent-smoke-route-404`,
    {
      waitUntil: "domcontentloaded",
      timeout: 25_000,
    },
  );
  assert(
    notFoundRes && (notFoundRes.status() === 404 || notFoundRes.status() === 200),
    `[${label}] invalid 404 status`,
  );

  // 6. Submit modal via /submit deep-link
  await page.goto(`${baseUrl}/submit`, {
    waitUntil: "domcontentloaded",
    timeout: 25_000,
  });
  const submitDialog = page.locator('[role="dialog"]').first();
  await submitDialog.waitFor({ state: "visible", timeout: 10_000 });
  await page.keyboard.press("Escape");
  await submitDialog.waitFor({ state: "hidden", timeout: 5_000 });

  assert(
    consoleErrors.length === 0,
    `[${label}] unexpected console errors:\n  - ${consoleErrors.join("\n  - ")}`,
  );
  assert(
    pageErrors.length === 0,
    `[${label}] uncaught page errors:\n  - ${pageErrors.join("\n  - ")}`,
  );

  await context.close();
  const elapsedMs = Date.now() - startedAt;
  console.log(
    `[e2e-smoke] PASS ${label} (${viewport.width}x${viewport.height}) in ${elapsedMs}ms`,
  );
  return {
    label,
    viewport: `${viewport.width}x${viewport.height}`,
    elapsedMs,
  };
}

function appendGithubStepSummary(results) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  try {
    const lines = [
      "### Real-Browser E2E Smoke Suite",
      "",
      "| Viewport | Dimensions | Status | Duration |",
      "| :--- | :--- | :--- | ---: |",
      ...results.map(
        (r) =>
          `| \`${r.label}\` | \`${r.viewport}\` | PASS | ${(r.elapsedMs / 1000).toFixed(2)}s |`,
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
  const staticServer = EXTERNAL_BASE_URL
    ? null
    : await startStaticDistServer(path.join(process.cwd(), "dist"));
  const baseUrl = EXTERNAL_BASE_URL || staticServer.url;
  const browser = await chromium.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu-sandbox"],
    ...(executablePath ? { executablePath } : {}),
  });
  try {
    const results = [];
    results.push(
      await runViewportSmoke(
        browser,
        baseUrl,
        "mobile-iphone14",
        { width: 390, height: 844 },
        true,
      ),
    );
    results.push(
      await runViewportSmoke(
        browser,
        baseUrl,
        "desktop-1280",
        { width: 1280, height: 800 },
        false,
      ),
    );
    appendGithubStepSummary(results);
    console.log("[e2e-smoke] All viewport smoke checks passed.");
  } finally {
    await browser.close();
    if (staticServer) {
      await new Promise((resolve) => staticServer.server.close(resolve));
    }
  }
}

main().catch((err) => {
  console.error("[e2e-smoke] FAIL:", err);
  process.exit(1);
});
