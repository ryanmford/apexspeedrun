# APEX SPEED RUN — Transferable Upgrades Ledger

Tracks **transferable** UI, UX, performance, accessibility, and infrastructure upgrades built in **APEX SPEED RUN** (`SPEED-###`) so sister Apex repos (`apexskillrun`, `apexparkourworld`, `APEX-MOVEMENT-CO`) can inspect, port, and improve upon them.

Keep entries concise (4–6 lines). Do **not** log Speed-Run-only timing, LQ, or course scoring math here.

---

## Shipped Here (Available for Sister Apps)

### [SPEED-019] 2026-11-30 — Seamless Top Header Fit & 1px Hero Gradient Seam Fix
* **Files:** `src/components/common/ASRHeader.tsx`, `src/App.tsx`, `src/components/common/PWAInstallButton.tsx`
* **Change:** Eliminated the 1px dark horizontal line beneath `ASRHeader` over the Home hero caused by CSS `linear-gradient` repeating into a `1px` `border-b border-transparent` box (`border-b-0 bg-no-repeat bg-clip-padding` when `isOverDarkHero`); snapped header top padding from fractional `0.65rem`/`0.85rem` (`10.4px`/`13.6px`) to exact integer `0.625rem`/`0.75rem` (`10px`/`12px`) to eliminate subpixel seams on sticky routes; switched Home's header wrapper from `sticky` + hardcoded `-mt-[calc(66px+var(--safe-top))]` to `fixed top-0 inset-x-0` with clean `pt-0` on `<main>`; and matched compact `PWAInstallButton` sizing (`w-11 h-11 sm:w-10 sm:h-10`) to adjacent header buttons.
* **Applies To:** `apexskillrun`, `apexparkourworld`, `APEX-MOVEMENT-CO`

### [SPEED-018] 2026-11-30 — Home Live-Ticker Above-the-Fold Clip Fix & Hero Stat/CTA Alignment
* **Files:** `src/App.tsx`, `src/components/common/ASRLiveTicker.tsx`, `src/components/views/home/HomeHero.tsx`
* **Change:** Removed unintended `sm:pt-4` top padding leaking onto `<main>` for `view === "home"` and matched the desktop negative header offset (`sm:-mt-[calc(71px+var(--safe-top))]`) so the `40px` `ASRLiveTicker` sits 100% above the `100dvh` desktop fold with balanced top/bottom padding (`leading-none` on ticker entries) instead of clipping the bottom 15px; reordered the hero live stats bar to `COUNTRIES · CITIES · COURSES` and tightened the dual hero CTA labels to `EXPLORE MAP` and `LEADERBOARDS` (using the Rankings nav `Users` icon instead of the HOF `Trophy` icon).
* **Applies To:** `apexskillrun` (direct port: remove `sm:pt-4` on Home `<main>`, reorder hero stats to `COUNTRIES · CITIES · CHALLENGES`, rename CTAs to `EXPLORE MAP` / `LEADERBOARDS`), `apexparkourworld`

### [SPEED-017] 2026-11-30 — Full Prerender & Sitemap Coverage, Async Server Compression + Entity LRU, Degraded-Refresh Guard, Activity Streaks, Map Boost Halos & Contextual Submit
* **Files:** `scripts/prerender.ts`, `server.ts`, `src/meta-injector.ts`, `src/lib/asr-snapshot.ts`, `src/lib/asr-utils.ts`, `src/hooks/useASRData.ts`, `src/store/useAppStore.ts`, `src/store/useDataStore.ts`, `src/components/ASRMap.tsx`, `src/components/views/map/map-utils.ts`, `src/components/views/home/HomePinnedCard.tsx`, `src/components/views/HomeView.tsx`, `src/components/views/ASRHOF.tsx`, `src/components/views/NotFoundView.tsx`, `src/components/inspector/CourseDetails.tsx`, `src/components/inspector/ASRRivalryDrawer.tsx`, `src/components/inspector/PlayerDetails.tsx`, `src/components/inspector/ASRWeeklyActivityChart.tsx`, `src/components/common/ASRSubmitModal.tsx`, `index.html`, `vite.config.ts`, `src/main.tsx`
* **Change:** Expanded static prerender + dynamic `sitemap.xml` to cover `/rankings`, `/courses`, `/hof`, `/setters/:slug`, `/gyms/:slug`, `/teams/:slug`, `/regions/:slug`, true `1200×630` Satori OG cards for all top-level routes, setter-only `data/players/:slug.json`, and pre-compressed `.br`/`.gz` snapshot sidecars (removing duplicate `/home`); converted `server.ts` & `meta-injector.ts` to async non-blocking `zlib` compression + snapshot-ETag-keyed 200-item entity LRU cache + compressed production SSR HTML; added `isDegradedSnapshotUpdate` (>50% drop / empty guard) and precomputed `weeklyRunActivity` daily buckets in directory snapshots to eliminate Home heatmap cold-load flash; trimmed Google Fonts to 10 active weights, cleaned obsolete Workbox tile rules + added `posters`/`mp4` to `globIgnores`, and unregistered stale Service Workers in dev mode; added `LAYER_PIN_BOOST_RING` map canvas rings, 1-tap `GPS` copy + `VIEW ON MAP` + contextual `SUBMIT RUN` + `pinnedStatus` banner in `CourseDetails`, universal 1-tap Skool audit post template copy in `ASRSubmitModal`, `sharedCount` rival pills + mapped course `Map` buttons in `ASRRivalryDrawer`, rolling `30D`/year/monthly streak metrics across `ASRWeeklyActivityChart`, `HomePinnedCard`, and `ASRHOF` (`MOST ACTIVE` & `MOST CONSISTENT`), ecosystem-aligned Cross-App Passport header pills (`purple-500` Skill Run, monochrome `zinc` APW), dedicated `NotFoundView` with client-side `noindex`, and resolved all 14 ESLint `react-hooks/exhaustive-deps` warnings.
* **Applies To:** `apexskillrun` (back-port: `isDegradedSnapshotUpdate`, `weeklyRunActivity` directory buckets, `LAYER_PIN_BOOST_RING`, `HomePinnedCard` boost CTA + streak pill, `ASRRivalryDrawer` shared-count badges + map links, `ASRHOF` activity/consistency boards, `NotFoundView` client-side `noindex`), `apexparkourworld`, `APEX-MOVEMENT-CO`

### [SPEED-016] 2026-11-30 — Zero-Motion Bundle Migration, Same-Route Scroll-to-Top, GPU CSS Marquee, Multi-Clip Dual-CTA Hero, Directory Auto-Hydration & Pinned-Athlete Map Tooltips
* **Files:** `src/lib/route-preload.ts`, `src/App.tsx`, `src/components/common/ASRHeader.tsx`, `src/components/common/ASRNavDock.tsx`, `src/components/common/ASRBottomSheet.tsx`, `src/components/common/ASRLiveTicker.tsx`, `src/components/views/home/HomeHero.tsx`, `src/components/inspector/ASRRivalryDrawer.tsx`, `src/components/inspector/ASRLqOpportunities.tsx`, `src/components/inspector/PlayerDetails.tsx`, `src/components/inspector/ASRTimeSimulator.tsx`, `src/components/inspector/ASRWhatIfSlider.tsx`, `src/components/ASRMap.tsx`, `src/components/views/MapCoursesView.tsx`, `src/lib/asr-data.ts`, `src/lib/asr-utils.ts`, `scripts/prerender.ts`, `src/index.css`, `vite.config.ts`, `package.json`
* **Change:** Removed `motion` (`motion/react`) completely from all 14 components and bundle config by rebuilding `ASRBottomSheet` on native Pointer Events + CSS transforms, moving `ASRLiveTicker` to a GPU-composited CSS `translate3d` marquee (`ResizeObserver` duration sync + reduced-motion deduplicated fallback), and replacing `RollingNumber`/pop rings/fades with lightweight rAF and CSS keyframes; added smooth scroll-to-top when clicking the active top-left brand heading or active desktop nav tab + shared `preloadRouteChunk` + `min-h-[44px]` desktop nav targets; adopted multi-clip `onEnded` auto-advance, live stats subtitle, and dual CTAs in `HomeHero` (electric blue Speed Run branding, zero `animate-bounce`); fixed directory-snapshot hydration blind spots for pinned athletes, Head-to-Head compare, and HOF cities/countries/fires; added pinned-athlete status/LQ-boost pills to desktop map pin hover tooltips + 1-tap `VIEW BOOST COURSES ON MAP` CTA; gated GA4 dev fallback logs behind `import.meta.env.DEV` and stripped `dist/assets/aistudio` during prerender.
* **Applies To:** `apexskillrun` (back-port: pinned-athlete map hover tooltip status + 1-tap opportunity-to-map CTA), `apexparkourworld`, `APEX-MOVEMENT-CO`

### [SPEED-015] 2026-11-30 — Rules Video Studio v3: Clip Trimming, VFR-Exact Audio Sync, Broadcast Freeze Motion/SFX, Curved Arrows, Polygon/Restore Masking & 3x Magnifier Loupe
* **Files:** `src/components/views/ASRVideoAnnotator.tsx`, `src/lib/annotator-utils.ts`, `src/lib/annotator-export.ts`, `src/lib/__tests__/annotator-utils.test.ts`
* **Change:** Upgraded `/admin/annotator` with built-in `In/Out` clip trimming (`I`/`O`, draggable scrubber handles, 1-click Auto-Trim), 35-step Undo/Redo + 2-step `Clear All` guard, VFR-exact post-video PCM audio splicing + procedural Freeze Lock-In SFX + 28ms cosine fades, press-drag-release lasers/arrows, 4-Pt Auto-Quad blocks, curved Bezier arrows (drag midpoint diamond), double-click edge vertex insertion, 1-key Left/Right flip (`X`) + tool-driven smart auto-captions, Brush + Polygon Cutout + `Alt`-Restore occlusion masking with scroll-wheel/`[` `]` sizing, live 3× cursor magnifier loupe (`G`), `±1F` keyframe slip, `P` context preview, draggable timeline markers with hover timecodes & sidebar thumbnails, filename-to-course auto-match + expected CP QA cross-check + `Next Missing` queue, animated broadcast freeze snap-in/out (hybrid cached 4K export), segmented CP Progress Rail, automatic 9:16 Reels safe-zone lift, optional Live Running Split Clock, and 1-click Course Cover PNG export.
* **Applies To:** `apexskillrun` (direct port for challenge rules/boundary demos), `apexparkourworld` & `APEX-MOVEMENT-CO` (`N/A` unless video annotator is added)

### [SPEED-014] 2026-11-30 — Rules Video Studio v2: Hardware Sequential 4K MP4 Export, Occlusion Mask Eraser, Docked Shape Quick-Edit Bar & Compact Freeze Timeline
* **Files:** `src/components/views/ASRVideoAnnotator.tsx`, `src/lib/annotator-utils.ts`, `src/lib/annotator-export.ts`, `src/lib/__tests__/annotator-utils.test.ts`, `src/App.tsx`, `package.json`
* **Change:** Rebuilt `/admin/annotator` into a keyframe-grouped Rules Video Studio with direct in-browser hardware-accelerated **Native 4K MP4** export (`mediabunny` sequential `VideoSampleSink` + WebCodecs H.264 Level 5.2/5.1 `avc1.640034`/`avc1.640033` + `createImageBitmap` freeze caching + auto-probed resolution/FPS + automatic `<video>`/1080p fallback), `0.66s` default freeze pacing, Yellow (Left) / Red (Right) 2-pt fast lasers + `Start Block`, `Stop Block`, `Arrow`, and `No-Go` tools (`1`–`6` hotkeys, `J/K/L` NLE scrubbing, `Delete` shape removal, `Shift` 45° snap), non-destructive occlusion eraser (`E`, `destination-out` Canvas2D) so drawn lines tuck cleanly behind an athlete's body, off-canvas docked action/recolor/stroke/zoom bar (zero floating overlays over video), whole-shape & vertex dragging + right-click corner removal, compact accordion freeze-frame list, fit-to-screen `16:9`/`9:16` viewport with `1x–4x` zoom + `Alt+Drag`/Pan hand tool, and a streamlined 1-click 4K Export modal with Guide PNG & Draft JSON tucked inside a collapsed secondary menu.
* **Applies To:** `apexskillrun` (direct port for challenge rules/boundary demos), `apexparkourworld` & `APEX-MOVEMENT-CO` (`N/A` unless video annotator is added)

### [SPEED-013] 2026-11-29 — Unified 4-Metric Network Mission Targets Aligned with APW
* **Files:** `src/components/views/home/HomeKpiGrid.tsx`, `src/components/common/ASRFooter.tsx`, `AGENTS.md`
* **Change:** Aligned the Network Mission progress strip and About modal with APW's 4-metric targets (`100 countries · 1K players · 1K courses · 10K runs`) in a responsive 4-column bar grid (`100 · 1K · 1K · 10K`).
* **Applies To:** `apexskillrun` (use `100 countries · 1K players · 1K challenges · 10K sends`), `apexparkourworld` (already `100 countries · 1K players · 1K spots · 10K clips`), `APEX-MOVEMENT-CO`

### [SPEED-012] 2026-11-29 — Persistent Mapbox OG Disk Cache, GPU Spring Nav Dock, Resilient Hero Video, Reduced-Motion Parity & Strict CI/Lint Gate
* **Files:** `src/lib/asr-og.ts`, `scripts/prerender.ts`, `.github/workflows/deploy.yml`, `server.ts`, `index.html`, `src/index.css`, `src/lib/asr-utils.ts`, `src/components/common/ASRHeader.tsx`, `src/components/common/ASRNavDock.tsx`, `src/components/views/home/HomeHero.tsx`, `src/components/common/ASRLiveTicker.tsx`, `src/components/common/ASRGlobalSearch.tsx`, `eslint.config.js`, `package.json`, `src/lib/__tests__/server-and-geo.test.ts`, `src/lib/__tests__/annotator-utils.test.ts`
* **Change:** Ported persistent Mapbox OG disk cache (`.cache/og-backdrops` + magic-byte validation + path confinement + orphan pruning + 10-min `401`/`403` auth circuit breaker + conditional `actions/cache/save@v4`), added sliding-window rate limiting to `/api/proxy-sheet`, replaced render-blocking CSS `@import` Google Fonts with CSP-safe parallel `<link rel="stylesheet">`, fixed APW deep links (`/players/:slug` & `/setters/:slug`), rebuilt `ASRNavDock` on zero-`motion` GPU-composited `linear()` spring physics, added resilient GitHub raw + WebP poster hero video fallback + CI video check, unified `prefers-reduced-motion` scrolling/marquee + `pointerdown` outside-click handlers + `>= 44px` touch targets, enabled `eslint-plugin-react-hooks` + strict `no-explicit-any`/`no-unused-vars` across `src/`, `server.ts`, and `scripts/prerender.ts`, and expanded unit test coverage.
* **Applies To:** `apexskillrun`, `apexparkourworld`, `APEX-MOVEMENT-CO`

### [SPEED-011] 2026-11-29 — Two-Phase Directory Hydration, Hero-Seam Chrome, Setter Map Filter & Hardened SEO/CSP Server
* **Files:** `src/lib/asr-snapshot.ts`, `src/store/useDataStore.ts`, `src/hooks/useASRData.ts`, `src/components/inspector/InspectorBody.tsx`, `src/components/list/ASRDataTable.tsx`, `src/components/views/MapCoursesView.tsx`, `src/components/inspector/RegionDetails.tsx`, `src/components/inspector/PlayerDetails.tsx`, `src/components/ASRMap.tsx`, `src/components/common/ASRHeader.tsx`, `src/components/common/ASRLiveTicker.tsx`, `src/components/views/home/HomeHero.tsx`, `src/components/views/HomeView.tsx`, `src/App.tsx`, `vite.config.ts`, `server.ts`, `src/meta-injector.ts`, `src/lib/asr-seo.ts`, `src/lib/asr-og.ts`, `scripts/prerender.ts`
* **Change:** Shipped full two-phase hydration (`snapshot-directory.json` / `/api/snapshot?mode=directory` cold fast-path + ETag background upgrade + 40-item `localforage` LRU detail cache + debounced `ASRDataTable` hover prefetch), solo `y=0` `ASRHeader` with hero-seam `ASRLiveTicker` + `prefers-reduced-motion` hero pause, `?setter=` map filtering + URL-synced sortable `RUNS ↑/↓` header + `VIEW ON MAP` buttons in `RegionDetails`/`PlayerDetails`, defensive `ASRMap` `style.load` ref + theme-aware selected pin ring, Workbox precache exclusions + `npm run clean` build gate, and server hardening (Brotli+Gzip+304 helper, dynamic `/robots.txt` & `/sitemap.xml`, real HTTP `404` + `noindex`, startup-hashed production CSP, byte-bounded snapshot-ETag-keyed OG LRU cache, and startup warm-up).
* **Applies To:** `apexskillrun` (back-port: `PlayerDetails` `VIEW ON MAP` setter link + `OgImageCache` byte-cap stats + `HomeHero` local `.mp4`/`.webp` `IntersectionObserver`), `apexparkourworld`, `APEX-MOVEMENT-CO`

### [SPEED-010] 2026-11-28 — Header-Above-Ticker Sticky Order, Symmetric 4-App Ecosystem Switcher & Ecosystem Contract Hardening
* **Files:** `src/App.tsx`, `src/components/common/ASRHeader.tsx`, `src/components/common/ASRLiveTicker.tsx`, `src/components/common/ASRFooter.tsx`, `src/lib/asr-utils.ts`, `index.html`, `src/index.css`, `.gitignore`, `.github/workflows/deploy.yml`
* **Change:** Moved `ASRHeader` ABOVE `ASRLiveTicker` on Home so top navigation stays locked in the exact same position across every route (removed `var(--safe-top)` from ticker and synced `overDarkHero` glass transition across header + ticker); added 4th app **APEX MOVEMENT** (`https://apexmovement.co`) to the Ecosystem dropdown & footer, fixed canonical APW URL (`https://ryanmford.github.io/apexparkourworld`), added full ARIA menu keyboard navigation (`ArrowDown`/`ArrowUp`/`Home`/`End`/`Escape`) and `>= 44px` trigger/icon targets; added pre-paint `?theme=` handoff + theme-matched `#root:empty` splash in `index.html`, dynamic `<meta name="theme-color">` + cross-tab `storage` sync, skip-to-content link + `scroll-padding-top`, `public/assets/aistudio/` `.gitignore` guard, and CI quality gate (`typecheck && lint && test`) in `deploy.yml`.
* **Applies To:** `apexskillrun` (direct port: Header-above-Ticker order & 4th `APEX MOVEMENT` app in switcher/footer), `apexparkourworld`, `APEX-MOVEMENT-CO`

### [SPEED-009] 2026-11-28 — Micro-Parity Polish & Critical Data Mapping Fixes vs Skill Run
* **Files:** `src/components/inspector/ASRRivalryDrawer.tsx`, `src/components/views/MapCoursesView.tsx`, `src/App.tsx`, `src/components/common/ASRHeader.tsx`, `src/components/common/ASRBaseModal.tsx`, `src/components/common/ASRGlobalSearch.tsx`, `src/components/common/ASRVideoModal.tsx`, `src/components/common/ASRSubmitModal.tsx`, `src/components/common/ASROnboarding.tsx`, `src/components/common/ASRBottomSheet.tsx`, `src/components/common/ASRNavDock.tsx`, `src/components/ASRMap.tsx`, `src/components/inspector/InspectorComponents.tsx`
* **Change:** Fixed `PlayerPerformance` field mapping (`label`/`num`/`points`) in Head-to-Head and pinned-athlete map `clearedSet`; matched Skill Run's exact modal header action order (Pin first with filled active state, Compare second) and desktop nav order (`Home`, `Courses`, `Rankings`, `HOF`); upgraded `ASRBaseModal` with swipe-down grab bar, `{ allowGlobalSearch: true }`, and visible `-bottom-9` Link Copied toast; added `/` shortcut + Quick Jumps to Command Palette; migrated `ASRSubmitModal` to `ASRModalShell`, `ASROnboarding` to `useModalBehavior`, and `ASRVideoModal` to `closingExplicitlyRef` history cleanup; fixed relative GPS heading cone rotation and light-mode avatar ring.
* **Applies To:** `apexskillrun` (back-port: `vite.config.ts` `optimizeDeps.include` + React dedupe guard for disabled-HMR previews), `apexparkourworld`, `APEX-MOVEMENT-CO`

### [SPEED-008] 2026-11-28 — Full Skill Run Parity: URL-Driven Head-to-Head Compare Drawer, Ecosystem Header, Command Palette & LIFO Modal Stack
* **Files:** `src/components/inspector/ASRRivalryDrawer.tsx`, `src/components/common/ASRHeader.tsx`, `src/components/common/ASRGlobalSearch.tsx`, `src/components/common/ASRNavDock.tsx`, `src/components/common/ASRFooter.tsx`, `src/components/views/home/HomeKpiGrid.tsx`, `src/hooks/useModalBehavior.ts`, `src/App.tsx`
* **Change:** Replaced inline rivalry widget with Skill Run's URL-driven `?compare=` Head-to-Head drawer (opposing stat bars, Pass Target, 3-tab Shared/Only A/Only B course matrix, shareable link), added Apex Network Switcher header with desktop nav + `?theme=` handoff, global `⌘K` Command Palette with persisted recent searches, LIFO focus-trapping modal stack, mobile-only `ASRNavDock`, and Home Mission Progress strip (`100 Countries · 1,000 Courses · 10,000 Players`).
* **Applies To:** `apexskillrun` (back-port: 2-decimal precision & Speed Run Run/Unrun map filter parity), `apexparkourworld`, `APEX-MOVEMENT-CO`

### [SPEED-007] 2026-11-28 — Mapbox GL JS v3 3D Globe Restoration & Pinned-Athlete Run/Unrun Map Filter
* **Files:** `src/lib/mapbox.ts`, `src/components/ASRMap.tsx`, `src/components/views/MapCoursesView.tsx`, `src/components/views/map/map-utils.ts`, `src/index.css`, `vite.config.ts`
* **Change:** Aligned `ASRMap` with `apexskillrun` and `apexparkourworld` on `mapbox-gl` v3 with 3D Globe projection, atmospheric fog, `style.load` source/layer installation, north compass reset, emerald cleared-course ring for pinned athletes, `ALL / UNRUN / RUN` filter chips, and empty viewport "Zoom to N Matches" recovery card.
* **Applies To:** `apexskillrun`, `apexparkourworld` (`N/A` for `APEX-MOVEMENT-CO`)

### [SPEED-006] 2026-11-28 — Retention Toolkit: Pinned Athlete Card, Interactive Locations Card & Extracted SetterDisplay
* **Files:** `src/store/useAppStore.ts`, `src/components/views/home/HomePinnedCard.tsx`, `src/components/inspector/ASRLocationsCard.tsx`, `src/components/inspector/SetterDisplay.tsx`, `src/components/common/ASRBaseModal.tsx`
* **Change:** Added localStorage-persisted pinned profile card on Home with modal header pin toggle, country/city profile location breakdown with map jump (`?country=&city=`), and extracted reusable avatar-backed `SetterDisplay`.
* **Applies To:** `apexskillrun` (v2 pin + location filter polish), `apexparkourworld` (`N/A` for `APEX-MOVEMENT-CO`)

### [SPEED-005] 2026-11-28 — Stacked Spot Picker, Antimeridian Cluster Math & Smoothed Compass Heading Hook
* **Files:** `src/hooks/useUserLocation.ts`, `src/components/views/map/map-utils.ts`, `src/components/views/map/StackedSpotPicker.tsx`
* **Change:** Built antimeridian-safe cluster zoom extents, co-located stacked spot picker modal, and smoothed compass heading hook (later paired with Mapbox GL JS v3 3D Globe in `SPEED-007`).
* **Applies To:** `apexskillrun`, `apexparkourworld` (`N/A` for `APEX-MOVEMENT-CO`)

### [SPEED-004] 2026-11-28 — Universal 7-Provider Video Proof Resolver & Hardened Video Modal
* **Files:** `src/lib/asr-utils.ts`, `src/components/common/ASRVideoModal.tsx`
* **Change:** Added `parseSafeHttpUrl`, `isSafeHttpUrl`, and `resolveVideoEmbed` supporting YouTube (nocookie + Shorts portrait), Instagram, Google Drive file/folder, Vimeo, TikTok, and direct `<video>` with timeout recovery and modal accessibility behavior.
* **Applies To:** `apexskillrun`, `apexparkourworld`, `APEX-MOVEMENT-CO`

### [SPEED-003] 2026-11-28 — Static Snapshot Fast-Path, Shared SEO/OG Pipeline, Rate-Limited OG Endpoint & Entity JSON APIs
* **Files:** `src/lib/asr-seo.ts`, `src/lib/asr-og.ts`, `src/lib/asr-snapshot.ts`, `server.ts`, `scripts/prerender.ts`, `src/hooks/useASRData.ts`, `.github/workflows/deploy.yml`, `src/lib/__tests__/map-and-seo.test.ts`, `src/lib/__tests__/snapshot-and-filters.test.ts`
* **Change:** Deduplicated Satori OG generation & Schema.org JSON-LD meta injection across runtime and prerender, added `/api/health`, `/api/players/:slug`, `/api/courses/:slug`, sliding-window OG rate limiting, static `dist/snapshot.json` fast-path hydration, and hourly GitHub Pages prerender cron.
* **Applies To:** `apexskillrun`, `apexparkourworld`, `APEX-MOVEMENT-CO`

### [SPEED-002] 2026-11-28 — Cross-App Sync Ledger & SHA-Pinned Raw Fetch Protocol
* **Files:** `AGENTS.md`, `UPGRADES.md`
* **Change:** Established per-repo `UPGRADES.md` ledger and SHA-pinned raw GitHub sync protocol.
* **Applies To:** `apexskillrun`, `apexparkourworld`, `APEX-MOVEMENT-CO`

### [SPEED-001] 2026-11-28 — Video Annotator Utility Extraction & Extended Core Test Suite
* **Files:** `src/lib/annotator-utils.ts`, `src/lib/__tests__/asr-core.test.ts`, `src/lib/__tests__/asr-extensions.test.ts`, `scripts/prerender.ts`
* **Change:** Extracted reusable video annotator helper utilities out of UI components and expanded automated unit test coverage alongside static prerendering.
* **Applies To:** `apexskillrun` (`apexparkourworld` & `APEX-MOVEMENT-CO` N/A for annotator utils)

---

## Synced / Skipped From Sister Apps

Track foreign IDs (`SKILL-###`, `APW-###`, `HQ-###`) here once ported (`[x]`) or intentionally skipped (`[N/A]`).

- [x] `SKILL-001` (2026-11-28) — Dual-theme discipline, bottom ergonomics, `>= 16px` input guard, and lean list rows verified active
- [x] `SKILL-002` (2026-11-28) — Ported static prerendering snapshot/entity JSON pipeline and added `map-and-seo.test.ts` + `snapshot-and-filters.test.ts` (v2 logged in `SPEED-003`)
- [x] `SKILL-003` (2026-11-28) — Ported non-blocking `React.startTransition` tab/filter transitions with URL sync to `RankingsView` (already active in `PlayerDetails`)
- [x] `SKILL-004` (2026-11-28) — Cross-app sync protocol installed
- [x] `SKILL-005` (2026-11-28) — Ported `usePWAInstall`, `useOnlineStatus`, `useModalBehavior`, `ASRModalShell`, `PWAInstallButton`, and `OfflineIndicator`
- [x] `SKILL-006` (2026-11-29) — Ported two-phase directory hydration, lazy detail LRU cache, hover prefetch, `?setter=` map filter, URL-synced sortable `RUNS` header, `RegionDetails` tabs + map button, and server Brotli/CSP/robots/sitemap/real-404 hardening (logged in `SPEED-011`)
- [x] `SKILL-007` (2026-11-29) — Ported hero-seam non-sticky `ASRLiveTicker` with keyboard-focus pause, borderless dark-hero `ASRHeader`, and `prefers-reduced-motion` hero video pause (logged in `SPEED-011`)
- [x] `SKILL-008` (2026-11-29) — Ported compact `APEX APPS` switcher trigger separated from Home brand click and tightened menu styling (logged in `SPEED-011`)
- [x] `SKILL-009` (2026-11-29) — Ported GPU-composited `linear()` spring `ASRNavDock`, reduced-motion scroll helpers, `pointerdown` outside-click handlers, hover `scrollIntoView` guard, `>= 44px` touch targets, and `eslint-plugin-react-hooks` strict lint (logged in `SPEED-012`)
- [x] `SKILL-010` (2026-11-29) — Ported resilient hero MP4 GitHub raw + WebP poster fallback and CI hero video hydration check (logged in `SPEED-012`)
- [x] `SKILL-011` (2026-11-30) — Ported zero-`motion` native Pointer Events `ASRBottomSheet`, GPU CSS `ASRLiveTicker`, same-route smooth scroll-to-top + shared `preloadRouteChunk`, multi-clip dual-CTA `HomeHero`, directory-mode auto-hydration for pinned/compare/HOF stats, `DEV`-gated `trackEvent`, and `dist/assets/aistudio` prerender strip (logged in `SPEED-016`)
- [x] `APW-001` (2026-11-28) — ETag `/api/snapshot` + `localforage` hydration + static `snapshot.json` fast-path active (v2 logged in `SPEED-003`)
- [N/A] `APW-002` (2026-11-28) — Speed Run retains its existing virtualized `ASRDataTable` and `ASRRankList` architecture
- [x] `APW-003` (2026-11-28) — Shared `asr-og.ts` & `asr-seo.ts` per-entity OpenGraph + Schema.org JSON-LD pipeline shipped (logged in `SPEED-003`)
- [x] `APW-004` (2026-11-28) — Cross-app sync protocol installed
- [N/A] `APW-005` (2026-11-29) — Vite 8 upgrade intentionally deferred; Tailwind v4 already active
- [N/A] `APW-006` (2026-11-29) — APW-specific aggregated cross-league map/table domain logic
- [N/A] `APW-007` (2026-11-29) — APW-specific unified athlete profile merge logic
- [x] `APW-008` (2026-11-29) — Bumped CI GitHub Actions (`checkout@v7`, `setup-node@v7`, `configure-pages@v6`, `upload-pages-artifact@v5`, `deploy-pages@v5`) and widened strict ESLint gate (logged in `SPEED-012`)
- [x] `APW-009` (2026-11-29) — Replaced CSS `@import` Google Fonts with CSP-safe parallel `<link rel="stylesheet">` and completed reduced-motion audit (logged in `SPEED-012`)
- [x] `APW-010` (2026-11-29) — Added sliding-window rate limiting to `/api/proxy-sheet` alongside `/api/og` (logged in `SPEED-012`)
- [x] `APW-011` (2026-11-29) — Ported persistent Mapbox OG disk cache, magic-byte validation, path confinement, orphan pruning, 401/403 auth circuit breaker, and conditional `actions/cache/save@v4` (logged in `SPEED-012`)
- [x] `APW-012` (2026-11-30) — Ported dev-mode Service Worker unregistration, Google Fonts weight trim, and async server compression + entity LRU hardening (logged in `SPEED-017`)
- [x] `APW-013` (2026-11-30) — Ported degraded live-sheet refresh guard (`isDegradedSnapshotUpdate`), top-level `1200×630` Satori OG cards, full entity prerender/sitemap coverage, and dedicated `NotFoundView` with client-side `noindex` (logged in `SPEED-017`)
- [x] `APW-014` (2026-11-30) — Aligned Cross-App Passport brand colors (`purple-500` Skill Run, monochrome `zinc` APW) and promoted compact Passport header pills in `PlayerDetails` (logged in `SPEED-017`)
- [x] `HQ-001` (2026-11-28) — Single-source `--font-display`/`--font-sans`/`--font-mono` CSS variables and centralized `CONFIG` verified active
- [x] `HQ-002` (2026-11-28) — Ecosystem constitution anchor & sync ledger integrated
- [N/A] `HQ-003` (2026-11-29) — HQ-specific editorial landing page sections
- [N/A] `HQ-004` (2026-11-29) — HQ-specific brand press kit / sponsorship pages
- [x] `HQ-005` (2026-11-29) — Enforced strict `prefers-reduced-motion`, zero `animate-bounce`, and `backwards` modal animation fill-mode parity (logged in `SPEED-012`)
- [x] `HQ-006` (2026-11-29) — Fixed canonical APW deep-link routing (`/players/:slug` & `/setters/:slug`) and cross-app Athlete Passport links (logged in `SPEED-012`)
- [N/A] `HQ-007` (2026-11-29) — HQ-specific static content pipeline; Speed Run uses live sheet snapshot + prerender pipeline