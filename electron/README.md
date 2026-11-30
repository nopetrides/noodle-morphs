# Noodle Morphs — Electron Desktop Runtime & Rendering Architecture

This document is the living technical reference for how **Noodle Morphs** renders, paces frames across Canvas + DOM UI, integrates with Electron & Steamworks, stores saves on disk, and separates **Web**, **Desktop**, **Dev**, and **Release** builds.

> Keep this document in sync whenever rendering cadence, IPC bridges, display settings, or packaging pipelines change.

---

## 1. Rendering Architecture (Canvas2D + DOM UI + Web Workers)

Noodle Morphs uses a **two-layer Canvas2D vivarium** beneath a **React DOM HUD**, backed by **off-thread Web Worker procedural skin synthesis**:

1. **Procedural Skin Synthesis (`src/game/skinField.ts`, `src/game/renderScheduler.ts`, `src/game/skinWorker.ts`)**
   - Unique snake genotypes synthesize a `(u, v)` texture (`256×64` on High/Ultra, `192×48` on Balanced, `128×32` on Low) once on cache miss and store it in `BoundedSkinCache` (`src/game/skinCache.ts`).
   - `getImageData()` is never called during gameplay rendering; `putImageData()` runs once per unique skin on cache miss and is reused via cached `HTMLCanvasElement`s.
   - Idle Web Workers auto-terminate after 15 s (`WORKER_IDLE_TIMEOUT_MS`) and respawn seamlessly on demand.
   - Evicted/unmounted canvases explicitly zero `canvas.width = canvas.height = 0` so Chromium releases GPU VRAM immediately.

2. **Real-Time Vivarium Canvas (`src/components/TerrariumCanvas.tsx`, `src/game/snakeRenderer.ts`)**
   - `staticCanvas`: Cached vivarium floor backdrop, moss/rock/water props, and heat lamp vignette (rebuilt only on resize, lamp toggle, quality/scale change, or GPU context restore).
   - `liveCanvas`: Dynamic snakes, shadows, particles, and ripples.
   - **Resolution-Independent Virtual Viewport (`computeTerrariumViewport` in `src/game/renderSettings.ts`):** Simulation, snake spines (`segLen = 12.96`, `baseRad = 18.0`, `26` segments at `9.0:1`), props, speeds, and particles run in an area-preserving virtual world anchored at **`1280×720` (`worldScale = 1.0`)**, rendered via `setTransform(dpr * worldScale, ...)`. All 16:9 desktop resolutions (`1280×720` → `4K`) preserve identical `1280×720` proportions, and ultrawide / mobile portrait screens keep the exact same snake-to-terrarium area ratio without shrinking snakes on big monitors or oversizing/squishing them on phones.
   - **Hot path:** `renderUVWarpedSkinRibbon()` draws ~46 clipped affine triangles (`ctx.save() → ctx.clip() → ctx.transform() → ctx.drawImage() → ctx.restore()`) per snake (~552 triangles/frame at the 12-snake display cap).
   - **GPU Context-Loss Recovery:** Both canvases listen for `contextlost` / `contextrestored`, proactively check `isContextLost()`, call `globalSkinCache.rehydrateAllCanvases()`, and rebuild `staticCanvas` so snakes never stall as flat solid silhouettes.

3. **Static & Animated Card Previews (`src/components/MiniSnakeCanvas.tsx`)**
   - Morphdex, Collection, Jean Pool, and Save Slot cards are static (`animate={false}`), lazy-loaded via `IntersectionObserver`, synthesized in Web Workers, and painted under a strict **6 ms/frame budget** (`scheduleCanvasPaint`).
   - Animated previews (Clutch Reveal, Inspector, Simulator) subscribe to the unified master `frameClock` capped at `<= 20 FPS` (dropping to `5 FPS` on Eco and `0 FPS` on Pause/Hidden).

---

## 2. Unified Master Frame Clock (`src/game/frameClock.ts`)

All animated layers route through **one single synchronized clock** (`src/game/frameClock.ts`) so Canvas2D and DOM UI never run out of phase (avoiding 2× compositor frame submissions on high-refresh monitors):

- **Single authority for effective FPS:** `frameClock.ts` owns the sole global `window.focus`, `window.blur`, and `document.visibilitychange` listeners plus active `RenderSettings` (`quality`, `backgroundMode`, `foregroundFpsCap`).
- **One master `requestAnimationFrame` pass (`subscribeFrameTick`):**
  - On each scheduled tick, `TerrariumCanvas`, animated `MiniSnakeCanvas` previews, and `App.tsx`'s CSS `@keyframes` stepper all execute inside the **exact same `rAF` callback**.
  - Chromium composites Canvas + DOM UI (with normal z-index layering intact) into **1 single GPU frame** (`1× FPS`).
- **CSS Animation Control (`src/index.css` + `src/App.tsx`):**
  - `html.ui-fps-managed` sets `animation-play-state: paused !important` so Chromium's compositor never ticks `@keyframes` animations (`Hatch Clutch`, egg wiggles, pointer bobs) at 144 Hz independently.
  - `App.tsx` advances every active `CSSAnimation` via `document.getAnimations()` inside `subscribeFrameTick`, halting completely while `phase === 'paused'` or `targetFps === 0`.
  - `html.ui-transitions-off` sets `transition-duration: 0s !important` when unfocused under `Pause`/`Eco` or hidden, preventing background timer updates from firing 144 Hz transitions.
  - Note: Brief pointer hover transitions (~150 ms) while focused still composite immediately for zero-latency button feel without triggering extra `TerrariumCanvas` draws.

---

## 3. Electron Shell, Security Boundary & Steam Overlay

- **Main process (`electron/main.cjs`)** & **Preload (`electron/preload.cjs`)**:
  - Strict renderer sandbox: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
  - Filesystem I/O, window management, and `steamworks.js` stay strictly in the Electron main process behind a narrow typed IPC bridge (`window.noodleMorphsDesktop`, wrapped by `src/platform/bridge.ts`).
- **Launcher (`electron/launch.cjs`)**:
  - Strips inherited `ELECTRON_RUN_AS_NODE` from IDE terminals so VS Code / terminal launches always boot the Electron GUI cleanly.
- **Steamworks, Achievements, Rich Presence & Steam Deck (`electron/steamConfig.cjs`, `electron/main.cjs`, `src/game/achievements.ts`, `steam/`)**:
  - Production Steam AppID **`1529670`** lives centrally in `electron/steamConfig.cjs` (overrideable via `STEAM_APP_ID` env var or a local gitignored `steam_appid.txt`).
  - Calls `steamworks.electronEnableSteamOverlay(true)` to enable `--in-process-gpu` + `--disable-direct-composition` **without** `steamworks.js`'s unconditional 60 Hz background invalidator.
  - Uses a focused-only keep-alive invalidator (`setOverlayKeepAlive`) that runs at ~20 Hz **only** when the window is focused AND `TerrariumCanvas` is paused/occluded, staying at `0 Hz` during active play (where `frameClock` already presents) and `0 Hz` whenever unfocused/minimized.
  - **Achievements (`src/game/achievements.ts`):** 12 deterministic achievements (`ACH_*`), deduplicated in both renderer (`src/platform/bridge.ts`) and main process (`desktop:steam-unlock-achievement`).
  - **Smart Rich Presence (`src/game/achievements.ts`, `steam/rich_presence.vdf`):** Live status `"Morphing <parent1> × <parent2>"` (auto-condensing complex multi-gene combos like `"Super Pastel +3"` so total stays `<= 52` chars), plus `#Status_Title`, `#Status_GeneStudio`, and `#Status_Paused`.
  - **Steam Deck Support:** Detects Deck via `steam.utils.isSteamRunningOnSteamDeck()`, flushes active saves on OS `powerMonitor` suspend, and automatically opens the floating on-screen keyboard (`showFloatingGamepadTextInput`) whenever a text field receives focus on Deck.
  - **Steam Workshop UGC (`electron/workshopManager.cjs`, `src/game/workshopPreview.ts`, `src/components/ModPacksModal.tsx`):** Subscribed Community Gene Packs auto-sync on launch (`src/main.tsx`), strictly validated as data-only JSON (`<= 2 MB`, zero code execution). Desktop players can browse, search, subscribe/unsubscribe, open items in Steam Overlay, and publish or update local Gene Studio packs with auto-rendered `512×512` procedural PNG thumbnails.
  - See `steam/README.md` for Steamworks Partner Auto-Cloud, Achievements, Rich Presence VDF, and Steam Workshop setup.

---

## 4. File-Backed Per-Steam-User Desktop Storage (`%APPDATA%/noodle-morphs`)

On desktop (`capabilities.nativeStorage === true`), Steam initializes first so `storageStore.cjs` scopes save slots to the active 64-bit Steam ID (`saves/<64BitSteamID>/`, falling back to `saves/local/` when offline). `src/main.tsx` hydrates disk storage via async IPC before React mounts, and subsequent saves write asynchronously via atomic **`.tmp → rename`**:

```text
<userData>/                             (%APPDATA%/noodle-morphs on Windows)
├── saves/
│   └── <64BitSteamID>/                 ← Steam Auto-Cloud target ({64BitSteamID})
│       ├── slot_1.json                 ← Compact v2 save
│       ├── slot_2.json
│       ├── slot_3.json
│       └── active_slot.json
├── backups/                            ← Excluded from Steam Cloud
│   └── <64BitSteamID>/
│       └── slot_1.bak.json             ← Rotated previous snapshot before overwrite
├── settings.json                       ← Device-local display/render settings (excluded from Cloud)
├── window.json                         ← Device-local window mode/size (excluded from Cloud)
└── mods/
    └── local_packs.json                ← Player-authored/imported Gene Packs
```

- First run on Electron automatically migrates any pre-existing Electron `localStorage` or Phase 2 flat `saves/*.json` / `saves/local/*.json` saves into `saves/<64BitSteamID>/` without deleting originals.
- Browser builds continue using `localStorage` untouched.

---

## 5. Build & Launch Pipelines (Distinct Web vs. Desktop)

| Pipeline | Command / Trigger | Output | Notes |
|---|---|---|---|
| **Web Dev** | `npm run dev` | Local Vite dev server | Browser dev tools enabled |
| **Dev Gene Editor** | `npm run dev:gene-editor` | Local Vite (`--mode gene-editor`) | Edits Core & Fun genes into `src/game/builtinGeneOverridesData.ts` |
| **Web Production (CI)** | `.github/workflows/deploy.yml` (`npm run build`) | `dist/` (`base: '/noodle-morphs/'`) | Auto-deploys to GitHub Pages on push to `main` — **unchanged** |
| **Desktop Preview** | `npm run desktop:smoke` | `dist/` (`base: './'`) + Electron window | Unpackaged local preview with Diagnostics HUD |
| **Windows Unpacked App** | `npm run pack:win` | `release/win-unpacked/Noodle Morphs.exe` | Local manual build; ready for direct testing & SteamPipe depot upload |
| **Windows Portable `.exe`** | `npm run dist:win` | `release/Noodle Morphs <ver>.exe` | Local manual single-file portable executable |

**CI Decision:** Keep `.github/workflows/deploy.yml` dedicated strictly to GitHub Pages web deployment, and build Windows executables locally via `npm run pack:win` / `npm run dist:win` (fast, zero CI minutes, direct access to SteamPipe / signing). A separate manual-only `workflow_dispatch` GitHub Action can be added later if automated cloud `.exe` builds are ever desired.

---

## 6. Feature & Settings Visibility Matrix

| Setting / UI Element | Web Dev | Web Release (GitHub Pages) | Desktop Dev Preview | Desktop Release (`.exe`) |
|---|---|---|---|---|
| **Render Quality** (`Low`–`Ultra`) | Visible | Visible | Visible | Visible |
| **Background Window** (`Pause` / `Eco` / `Full`) | Visible | Visible | Visible | Visible |
| **Window Mode** (`Windowed` / `Borderless`) | Hidden | Hidden | Visible | Visible |
| **Window Resolution** (`1280×720`–`2560×1440`) | Hidden | Hidden | Visible | Visible |
| **Internal Render Scale** (`50%` / `75%` / `100%`) | Hidden | Hidden | Visible | Visible |
| **Foreground FPS Cap** (`Auto` / `30` / `60` / `120`) | Hidden | Hidden | Visible | Visible |
| **Title Exit Button** | Tab close hint | Tab close hint | Native `app.quit()` | Native `app.quit()` |
| **Electron Diagnostics HUD** | Hidden | Hidden | Visible (`!app.isPackaged`) | **Hidden** |
| **Dev Tools (Warm Eggs, Debug Spawn)** | Visible | **Hidden** | **Hidden** | **Hidden** |
| **Dev Gene Editor (Core & Fun files)** | `dev:gene-editor` only | **Hidden** | **Hidden** | **Hidden** |
| **Player Gene Packs & Workshop Studio** | Visible | Visible | Visible | Visible |
