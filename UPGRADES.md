# APEX SPEED RUN — Transferable Upgrades Ledger

Tracks **transferable** UI, UX, performance, accessibility, and infrastructure upgrades built in **APEX SPEED RUN** (`SPEED-###`) so sister Apex repos (`apexskillrun`, `apexparkourworld`, `APEX-MOVEMENT-CO`) can inspect, port, and improve upon them.

Keep entries concise (4–6 lines). Do **not** log Speed-Run-only timing, LQ, or course scoring math here.

---

## Shipped Here (Available for Sister Apps)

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

- [x] `SKILL-004` (2026-11-28) — Cross-app sync protocol installed