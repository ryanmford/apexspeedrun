# APEX SPEED RUN - AI Assistant Guidelines

This file (`AGENTS.md`) is automatically read by the AI assistant at the start of every chat. It serves as our permanent memory for project guidelines, naming conventions, and design rules.

## Core Directive
* **Guide, Don't Override:** Use these guidelines to inform new development and copy decisions. Do not aggressively refactor or override the existing architecture or UI patterns unless explicitly instructed.

## Brand Voice & Copywriting
* **Brand Name:** Always spell it as **APEX SPEED RUN**, Apex Speed Run, or ASR for short.
* **Tone & Perspective:** Direct. Declarative. Minimalist. Treat the user as smart. Use "you" heavily. Avoid "I" or "we". Speak to the user, not about yourself.
* **Structure & Punctuation:** Write in short sentences and paragraphs (1-3 sentences max). Use line breaks instead of commas. Land punchlines on strong, short nouns.
* **Rhetorical Patterns:** Use clear contrasts (e.g., theory vs. practice, default vs. design) and parallel structures. State uncomfortable truths directly.
* **Banned Language:** NO jargon, NO cliches, and NO "encrypted" or "cheesy" marketing language.
* **Tactical Diplomacy:** When addressing community relations (e.g., security guards, authority), use the concept of "Professional Boredom." ASR operates invisibly ("Ghost Setting"). Avoid rebellious skater/punk tropes.

## Key Project Concepts
* **DeSport & DeSci:** APEX SPEED RUN is an open-source, permissionless speed parkour league based on DeSci and DeSport concepts (decentralized science and sport). Everybody owns the map. Anyone can start at anytime.
* **Speed Parkour:** The underlying sport format. You versus the course. You against the clock. Time starts and stops upon the initial contact of the designated start/stop blocks. You must pass through the correct mid-course checkpoints.
* **AASF (Apex Athlete Scholarship Fund):** Focus on "removing barriers" and "overlooked talent." Do not use language about "saving poor athletes."
* **Surface Literacy (Textures & Interfaces):** Course complexity is measured by friction changes (Textures) and tactile manipulations (Interfaces), not just sheer distance.
* **The Mission:** Grow the grassroots network to 100 countries, 1,000 players, 1,000 courses, and 10,000 runs.
* **Current Stats:** Always refer to our master database, leaderboards, counter features, etc for the most updated stats on total players, runs, countries, courses, etc.

## Game Logic & Leaderboard Math
* **Locomotive Quotient (LQ):** A proprietary metric measuring human displacement ability. The formula is `(All-Time Course Record / Your Time) * 100`. The fastest course record is ALWAYS the baseline of 100.
* **Decimal Precision Rules:** Always display quantitative stats (LQ, run times, win percentages, coin stats, point totals) to EXACTLY 2 decimal places so everything stays aligned and clean. The single exception is the stat simulator tool, which can optionally use 3 decimal places to visualize extremely small predicted changes in ratings.
* **Verification & Penalties:** ASR is self-officiated and community-audited. Video proof is mandatory. If a start/stop touch is obstructed by a bad camera angle, officials might add a conservative penalty (e.g., +0.1s). Extremely bad angles or video quality might result in rejecting your video submission.

## App Development & Feature Mechanics (The "Low-Lift" Doctrine)
* **The "Low-Lift" Engineering Rule:** Whenever possible, do not over-engineer. Unless absolutely necessary, avoid complex algorithms and code. As much as possible, rely on external systems and basic caching. Use manual booleans (e.g., `featuredStoryline`), static strings, and direct external links. Do not fix what isn't broken.
* **Incentive Flywheels:** As many features as possible should align with a user's self-interest (ego, status, money) to organically grow the platform.
* **Bounties & Tips:** Keep real-world monetary rewards simple. Provide direct `<a>` tag links to personal Venmo/CashApp for course setters ("Tip the Setter"), and central Treasury wallets for course bounties. Minimize friction, bypass App Store fees.
* **Profile Promo & Commercialization Policy (Cross-App Standard):**
  * **Slot Discipline:** Render strictly ONE rotating promo card (`CompactPromoFooter`) at the bottom of each player, team/gym, region, or main page. On **unsponsored courses**, pair the single rotating promo card with one visually distinct slim `AdoptCourseStrip` (`Adopt This Course · Inquire →`); already-sponsored courses keep their slim top `Sponsor` pill plus 1 rotating bottom promo (never `Adopt This Course`).
  * **Personal Profiles Are Strictly Free-Only (`scope="player"`):** Never render paid offers, sponsorships, gym ads, merch, or commercial promotions (`Apex Method Mentorship`, `Adopt This Course`, `Apex Denver`, `Apex Merch`) on personal athlete/setter profiles. Player profiles keep permanent compact identity rows for `Apex Skill Run` & `Apex Parkour World` in `Bio` and rotate strictly from the free grassroots pool (`Submit a Run`, `Set a Course`, `Apex Parkour Skool`, and `Apex Substack`). Never show `Course Setter Certification` promos anywhere. Future athlete-level commercialization is permitted ONLY via an explicit per-athlete opt-in sponsor field (`athleteSponsorName`/`athleteSponsorUrl`), never from the global commercial rotation pool.
  * **Commercialize Courses & Gyms First (`scope="course"` / `scope="page"`):** Courses (and non-personal pages/gyms/regions) are our primary commercial surface. Rotation includes `Apex Method Mentorship` (weighted `3×` on Gym profiles, `2×` elsewhere, linking to `https://apexmovement.co/coach`), `Apex Denver` (geo-targeted to Colorado/US and nearby GPS, `3×` in Colorado, excluded outside US & on Apex Denver's own profile), `Apex Merch` (`https://shop.apexmovement.com/`), `Apex Substack` (`https://apexmovement.substack.com/`), `Apex YouTube`, `Apex Parkour World` (omitted from rotation on courses where the dedicated APW card renders above), `Apex Skill Run`, `Apex Parkour Skool`, `Submit a Run` (including `Claim the Record` on `<= 2`-run courses), and `Set a Course` on empty regions—with `utm_source=apexspeedrun&utm_medium=promo_footer&utm_campaign=<id>&utm_content=<scope>` appended to eligible hosts.
* **Micro-Narratives & Attribution:** Elevate everyone in the ecosystem. Whenever possible, display names, links, credits, etc for players, setters, filmers, athletes, testers, gyms, teams, etc.

## Metadata & Course Conventions
* **Standardized Geography:** Use strict geographic naming hierarchy. Group stats and filtering logically by Continent, Country, and City.
* **Digital Landmarks:** ASR operates outdoors. We do not use physical tape or paint. Checkpoints are defined by permanent, exact urban geometry.
* **Course DNA:** Every course profile must capture precise metrics to calculate intensity: Length (m), Elevation Change (+/-, up or down), and Checkpoint Count. Always verify "Structural Integrity" logic (e.g., Shunt Test, Cap Stones).

## Design & UI Guidelines
* **Input Focus Zoom Prevention:** Never use font sizes smaller than 16px (e.g., `text-sm`, `text-[12px]`) on `<input>`, `<textarea>`, or `<select>` elements. iOS Safari automatically zooms out/in on any form element with a font size under 16px, which severely breaks PWA and mobile layouts. Always force inputs to be at least `text-[16px]` or `text-base`.
* **Aesthetic:** Minimalist, high-fidelity design. Complexity happens by default. Simplicity happens by design.
* **Visual Integration:** Visuals break up text and reinforce the core points. They do not exist just to decorate.
* **Video Proof:** Place a heavy, uncompromising emphasis on high-quality data and videos of actual world-class performers.
* **Video Requirements:** High-quality, raw video (e.g., 4k, 24-60fps) is our preference.
* **Typography & Theming:** Maintain brutalist but refined contrast. Dark backgrounds, stark white text, purposeful but subtle outlines, colors, and highlights.
* **Motion & Feedback:** Animations (like `AnimatedListView` or `CountUp`) must be punchy, precise, and fast—exactly like the sport. Avoid slow, floaty fades or generic bouncing.
* **States & Loading:** Never flash blank screens or raw, unstyled data. Always default to `Skeletons` during data fetch cycles and specifically use `ASREmptyState` for null results so the UI never feels broken.
* **UI Complexity Control:** Keep buttons, toggles, and atomic UI components simple. Do not let them creep into over-complexity. Avoid heavy nesting, excessive absolute layers (e.g., metallic sweeps, multiple z-indexed glows), or heavy blurring (`backdrop-blur`) inside repeated UI elements, which will cause freezing, lagging, and glitching on mobile rendering engines.
* **Icon-Only Mobile Bottom Nav (`ASRNavDock`):** Never add visible text titles, labels, or captions under the icons in the mobile bottom navigation bar (`ASRNavDock`). Keep the 5-button mobile dock (`Home`, `Map`, `Submit`, `Stats`, `Search`) strictly icon-only (retaining `aria-label` attributes for screen-reader accessibility) so the chrome stays minimalist and respects users' ability to recognize each tab at a glance.

## Technical & Architecture Principles
* **Mobile-First Reality:** The core navigation relies on bottom-heavy ergonomics (`ASRNavDock` and `ASRBottomSheet`). Always design layouts starting from thumb-reachability on mobile touch screens. Desktop serves as a widescreen expansion of this, not the baseline.
* **Component Taxonomy:** Respect the rigid folder structure. Base UI elements belong in `/common`, complex readouts go in `/inspector`, collections go in `/list`, and root screens go in `/views`. Keep files strictly focused on their specific domains.
* **Data Flow & State:** Rely aggressively on `useAppStore` for global UI (toggles, active modals) and `useDataStore` for heavy entity caching. Avoid creating temporary local state for anything that affects the global interface or data availability.
* **Performance & Non-Blocking Compute:** APEX SPEED RUN handles deep datasets (athletes, courses, runs). Rely on `useDerivedData` and the existing `dataWorker` setups to keep the main thread cleanly responsive during intense filtering and sorting.

## Apex Ecosystem & Cross-App Sync Protocol
**APEX SPEED RUN** is one of four sister apps in the Apex Ecosystem. Keep brand feel, UI ergonomics, performance standards, and bug fixes converging upward across all four repos while strictly preserving each app's domain boundaries.

* **The 4 Public Sister Repositories & Ledger ID Prefixes:**
  * `SKILL` — **Apex Skill Run** (`https://github.com/ryanmford/apexskillrun`)
  * `SPEED` — **Apex Speed Run** (`https://github.com/ryanmford/apexspeedrun`) — *This repo*
  * `APW` — **Apex Parkour World** (`https://github.com/ryanmford/apexparkourworld`)
  * `HQ` — **Apex Movement CO** (`https://github.com/ryanmford/APEX-MOVEMENT-CO`)
* **Shared Ecosystem Constitution (Single Anchor):**
  * `https://raw.githubusercontent.com/ryanmford/APEX-MOVEMENT-CO/main/APEX_ECOSYSTEM.md`
* **How to Read Sister Repos (Fast, Zero Rate-Limit, Zero Stale Cache):**
  * Resolve live `main` commit SHAs via `git ls-remote --heads https://github.com/ryanmford/<repo>.git`, then fetch exact files from `https://raw.githubusercontent.com/ryanmford/<repo>/<SHA>/<path>`.
  * For deep commit-history audits (catching unlogged fixes), use a shallow `git clone --depth 15` into `/tmp`.
  * **Never** rely on `search_web` for code parity and avoid heavy `api.github.com` loops (60 req/hr unauthenticated cap).
* **Trigger 1 — On-Demand Audit (`"apex sync check"` / `"cross-reference apex"`) or Before Major Shared-Primitive Refactors:**
  * Fetch `UPGRADES.md` from the 3 sister repos (and `APEX_ECOSYSTEM.md` from `APEX-MOVEMENT-CO` if needed).
  * Compare sister upgrade IDs (`SKILL-###`, `APW-###`, `HQ-###`) against local `/UPGRADES.md` (`## Synced / Skipped From Sister Apps`).
  * Report unported items prioritized by impact (bugs/perf > UX ergonomics > visual polish). Fetch only the exact source files listed for approved items.
* **Trigger 2 — Port-and-Elevate (Never Blindly Overwrite):**
  * Diff incoming sister code against local files so local fixes and domain rules are never regressed.
  * Never leak another app's domain terminology, scoring math, or accents into this repo.
  * If you improve a ported pattern further here, log a new `SPEED-###` entry noting it is a v2 back-port for sister apps.
  * Mark intentionally non-applicable sister items as `[N/A]` with a brief reason in local `/UPGRADES.md` so they are never re-suggested.
* **Trigger 3 — Auto-Log Transferable Wins on Ship:**
  * Whenever you complete a transferable bug fix, performance win, UX upgrade, or shared-component improvement in this repo, append a concise entry (`SPEED-###`) to `/UPGRADES.md` before finishing the turn so hitting Publish immediately exposes it to all sister apps.