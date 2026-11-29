import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
  computeEffectiveCanvasDpr,
  computeTerrariumViewport,
  DEFAULT_RENDER_SETTINGS,
  RENDER_QUALITY_ORDER,
  RENDER_QUALITY_PROFILES,
  getEffectiveTargetFps,
  getRenderQualityProfile,
  getScaledSkinDimensions,
  normalizeRenderSettings,
} from './renderSettings';
import { createWildTypeGenotype, evaluatePhenotype, resolveSkinSpecForPhenotype } from './genetics';
import { BoundedSkinCache } from './skinCache';
import {
  __setFrameClockEnvironmentForTest,
  getCurrentTargetFps,
  getFrameRateSnapshot,
  setFrameClockSettings,
  subscribeFrameRate,
} from './frameClock';
import { terminateIdleSkinWorkers } from './renderScheduler';

test('normalizeRenderSettings falls back to safe defaults for missing or invalid inputs', () => {
  assert.deepEqual(normalizeRenderSettings(), DEFAULT_RENDER_SETTINGS);
  assert.deepEqual(normalizeRenderSettings(null), DEFAULT_RENDER_SETTINGS);
  assert.deepEqual(
    normalizeRenderSettings({
      quality: 'extreme' as never,
      backgroundMode: 'turbo' as never,
    }),
    DEFAULT_RENDER_SETTINGS
  );

  for (const quality of RENDER_QUALITY_ORDER) {
    for (const backgroundMode of ['pause', 'eco', 'normal'] as const) {
      assert.deepEqual(normalizeRenderSettings({ quality, backgroundMode }), {
        quality,
        backgroundMode,
        renderScale: 1,
        foregroundFpsCap: 'auto',
      });
    }
  }
});

test('getEffectiveTargetFps pauses hidden tabs and respects backgroundMode on unfocused windows', () => {
  for (const quality of RENDER_QUALITY_ORDER) {
    const profile = getRenderQualityProfile(quality);

    // Focused window always uses the preset's foreground FPS
    assert.equal(
      getEffectiveTargetFps({ quality, backgroundMode: 'pause' }, true, false),
      profile.foregroundFps
    );
    assert.equal(
      getEffectiveTargetFps({ quality, backgroundMode: 'eco' }, true, false),
      profile.foregroundFps
    );
    assert.equal(
      getEffectiveTargetFps({ quality, backgroundMode: 'normal' }, true, false),
      profile.foregroundFps
    );

    // Unfocused visible window follows backgroundMode
    assert.equal(getEffectiveTargetFps({ quality, backgroundMode: 'pause' }, false, false), 0);
    assert.equal(
      getEffectiveTargetFps({ quality, backgroundMode: 'eco' }, false, false),
      Math.min(5, profile.foregroundFps)
    );
    assert.equal(
      getEffectiveTargetFps({ quality, backgroundMode: 'normal' }, false, false),
      profile.foregroundFps
    );

    // Hidden browser tab ALWAYS pauses rendering (0 FPS) regardless of backgroundMode
    assert.equal(getEffectiveTargetFps({ quality, backgroundMode: 'pause' }, true, true), 0);
    assert.equal(getEffectiveTargetFps({ quality, backgroundMode: 'eco' }, false, true), 0);
    assert.equal(getEffectiveTargetFps({ quality, backgroundMode: 'normal' }, true, true), 0);
  }
});

test('getScaledSkinDimensions scales texture dimensions cleanly by quality profile', () => {
  assert.deepEqual(getScaledSkinDimensions(256, 64, RENDER_QUALITY_PROFILES.low.skinScale), {
    width: 128,
    height: 32,
  });
  assert.deepEqual(getScaledSkinDimensions(256, 64, RENDER_QUALITY_PROFILES.balanced.skinScale), {
    width: 192,
    height: 48,
  });
  assert.deepEqual(getScaledSkinDimensions(256, 64, RENDER_QUALITY_PROFILES.high.skinScale), {
    width: 256,
    height: 64,
  });
  assert.deepEqual(getScaledSkinDimensions(256, 64, 0.1), { width: 128, height: 32 });
  assert.deepEqual(getScaledSkinDimensions(256, 64, 2.5), { width: 256, height: 64 });
});

test('BoundedSkinCache dynamically enforces setMaxBytes and releases detached canvas backing stores', () => {
  const cache = new BoundedSkinCache(256 * 1024);
  const pheno = evaluatePhenotype(createWildTypeGenotype(), 0.25);
  const spec = resolveSkinSpecForPhenotype(pheno);
  const pixels = new Uint8ClampedArray(256 * 64 * 4); // 64 KiB per skin

  const e1 = cache.putSynthesized(spec, pheno.palette, 0.11, 256, 64, pixels, 'final');
  const e2 = cache.putSynthesized(spec, pheno.palette, 0.22, 256, 64, pixels, 'final');
  const e3 = cache.putSynthesized(spec, pheno.palette, 0.33, 256, 64, pixels, 'final');

  // Attach mock canvas backing stores to verify explicit zeroing on eviction and clear
  const fakeCanvas1 = { width: 256, height: 64 } as HTMLCanvasElement;
  const fakeCanvas2 = { width: 256, height: 64 } as HTMLCanvasElement;
  const fakeCanvas3 = { width: 256, height: 64 } as HTMLCanvasElement;
  e1.canvas = fakeCanvas1;
  e2.canvas = fakeCanvas2;
  e3.canvas = fakeCanvas3;

  assert.equal(cache.getStats().entryCount, 3);
  assert.equal(cache.getStats().totalBytes, 3 * 65536);

  // Shrink budget down to fit only 1 entry (64 KiB)
  cache.setMaxBytes(65536);
  const stats = cache.getStats();
  assert.equal(stats.entryCount, 1);
  assert.equal(stats.totalBytes, 65536);
  assert.equal(stats.evictions, 2);

  // Evicted entries must have their GPU backing stores zeroed
  assert.equal(fakeCanvas1.width, 0);
  assert.equal(fakeCanvas1.height, 0);
  assert.equal(fakeCanvas2.width, 0);
  assert.equal(fakeCanvas2.height, 0);
  // Most recent entry survives untouched until clear()
  assert.equal(fakeCanvas3.width, 256);
  assert.equal(fakeCanvas3.height, 64);

  // Headless Node safety for rehydration APIs
  assert.equal(cache.rehydrateAllCanvases(), 0);
  assert.equal(cache.ensureEntryCanvas(e3), null);

  cache.clear();
  assert.equal(fakeCanvas3.width, 0);
  assert.equal(fakeCanvas3.height, 0);
  assert.equal(cache.getStats().entryCount, 0);
  assert.equal(cache.getStats().totalBytes, 0);
});

test('terminateIdleSkinWorkers is safe to call repeatedly when no workers are running', () => {
  assert.doesNotThrow(() => {
    terminateIdleSkinWorkers();
    terminateIdleSkinWorkers();
  });
});

test('frameClock provides a single unified targetFps authority across quality, focus, and visibility transitions', () => {
  const observed: number[] = [];
  const unsubscribe = subscribeFrameRate((snap) => observed.push(snap.targetFps));

  try {
    __setFrameClockEnvironmentForTest(true, false);
    setFrameClockSettings({ quality: 'low', backgroundMode: 'eco' });
    assert.equal(getCurrentTargetFps(), 20);
    assert.equal(getFrameRateSnapshot().disableTransitions, false);

    // Unfocused under Eco -> unified 5 FPS for canvas, animated mini-canvases, and UI animations
    __setFrameClockEnvironmentForTest(false, false);
    assert.equal(getCurrentTargetFps(), 5);
    assert.equal(getFrameRateSnapshot().disableTransitions, true);

    // Switch backgroundMode to Pause while unfocused -> unified 0 FPS
    setFrameClockSettings({ quality: 'low', backgroundMode: 'pause' });
    assert.equal(getCurrentTargetFps(), 0);
    assert.equal(getFrameRateSnapshot().frameIntervalMs, Infinity);

    // Focus restored on Ultra -> 60 FPS
    setFrameClockSettings({ quality: 'ultra', backgroundMode: 'pause' });
    __setFrameClockEnvironmentForTest(true, false);
    assert.equal(getCurrentTargetFps(), 60);

    // Hidden tab -> always 0 FPS
    __setFrameClockEnvironmentForTest(true, true);
    assert.equal(getCurrentTargetFps(), 0);

    assert.ok(observed.includes(20));
    assert.ok(observed.includes(5));
    assert.ok(observed.includes(0));
    assert.ok(observed.includes(60));
  } finally {
    unsubscribe();
    __setFrameClockEnvironmentForTest(true, false);
    setFrameClockSettings(DEFAULT_RENDER_SETTINGS);
  }
});

test('desktop renderScale and foregroundFpsCap normalize and compute effective DPR & FPS cleanly', () => {
  // Invalid values clamp back to safe defaults
  const norm = normalizeRenderSettings({
    quality: 'high',
    backgroundMode: 'eco',
    renderScale: 0.33 as never,
    foregroundFpsCap: 999 as never,
  });
  assert.equal(norm.renderScale, 1);
  assert.equal(norm.foregroundFpsCap, 'auto');

  // Effective DPR scales cleanly with renderScale while keeping >= 0.5 floor
  assert.equal(
    computeEffectiveCanvasDpr(2, { quality: 'ultra', backgroundMode: 'eco', renderScale: 1 }),
    2
  );
  assert.equal(
    computeEffectiveCanvasDpr(2, { quality: 'ultra', backgroundMode: 'eco', renderScale: 0.75 }),
    1.5
  );
  assert.equal(
    computeEffectiveCanvasDpr(1, { quality: 'low', backgroundMode: 'eco', renderScale: 0.5 }),
    0.5
  );

  // Explicit desktop FPS cap overrides focused preset FPS while still obeying hidden/unfocused rules
  const cap120 = {
    quality: 'low' as const,
    backgroundMode: 'eco' as const,
    renderScale: 1 as const,
    foregroundFpsCap: 120 as const,
  };
  assert.equal(getEffectiveTargetFps(cap120, true, false), 120);
  assert.equal(getEffectiveTargetFps(cap120, false, false), 5);
  assert.equal(getEffectiveTargetFps(cap120, true, true), 0);
});

test('computeTerrariumViewport anchors virtual world scale at 1280x720 across desktop, ultrawide, and mobile', () => {
  // Exact 1280x720 reference -> 1.0x
  const ref = computeTerrariumViewport(1280, 720);
  assert.equal(ref.worldScale, 1);
  assert.equal(ref.worldWidth, 1280);
  assert.equal(ref.worldHeight, 720);

  // All 16:9 desktop resolutions keep identical 1280x720 virtual world proportions
  for (const [w, h, expectedScale] of [
    [1920, 1080, 1.5],
    [2560, 1440, 2.0],
    [3840, 2160, 3.0],
  ]) {
    const vp = computeTerrariumViewport(w, h);
    assert.ok(Math.abs(vp.worldScale - expectedScale) < 1e-6);
    assert.ok(Math.abs(vp.worldWidth - 1280) < 1e-4);
    assert.ok(Math.abs(vp.worldHeight - 720) < 1e-4);
  }

  // Ultrawide & mobile portrait preserve exact 1280x720 virtual area (worldW * worldH === 1280 * 720)
  const ultrawide = computeTerrariumViewport(3440, 1440);
  assert.ok(ultrawide.worldScale > 2.2 && ultrawide.worldScale < 2.4);
  assert.ok(Math.abs(ultrawide.worldWidth * ultrawide.worldHeight - 1280 * 720) < 1);

  const phone = computeTerrariumViewport(412, 915);
  assert.ok(phone.worldScale > 0.6 && phone.worldScale < 0.68);
  assert.ok(Math.abs(phone.worldWidth * phone.worldHeight - 1280 * 720) < 1);
});

test('electron storageStore writes atomically, isolates per-Steam-user saves, migrates flat saves, and enforces key allowlist', () => {
  const require = createRequire(import.meta.url);
  const { createDesktopStorageStore } = require('../../electron/storageStore.cjs') as {
    createDesktopStorageStore: (
      dir: string,
      steamId64?: string | null
    ) => {
      userScope: string;
      loadAllKeys: () => Record<string, string>;
      writeKey: (key: string, value: string) => boolean;
      deleteKey: (key: string) => boolean;
      loadWindowSettings: () => { mode: string; width: number; height: number } | null;
      saveWindowSettings: (s: { mode: string; width: number; height: number }) => boolean;
    };
  };

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noodle-morphs-store-'));
  try {
    const store = createDesktopStorageStore(tmpDir);
    assert.equal(store.userScope, 'local');

    // Reject arbitrary / path-traversal keys strictly
    assert.equal(store.writeKey('../evil.txt', 'bad'), false);
    assert.equal(store.writeKey('arbitrary_key', 'bad'), false);

    // First write creates saves/local/slot_1.json; second write rotates previous save to backups/local/slot_1.bak.json
    assert.equal(store.writeKey('morpharium_save_slot_1', '{"v":2,"gen":1}'), true);
    assert.equal(store.writeKey('morpharium_save_slot_1', '{"v":2,"gen":2}'), true);
    assert.equal(store.writeKey('morpharium_render_settings_v1', '{"quality":"ultra"}'), true);

    const loaded = store.loadAllKeys();
    assert.equal(loaded.morpharium_save_slot_1, '{"v":2,"gen":2}');
    assert.equal(loaded.morpharium_render_settings_v1, '{"quality":"ultra"}');

    const backupPath = path.join(tmpDir, 'backups', 'local', 'slot_1.bak.json');
    assert.equal(fs.existsSync(backupPath), true);
    assert.equal(fs.readFileSync(backupPath, 'utf8'), '{"v":2,"gen":1}');

    // Window settings persist outside saves/
    assert.equal(store.saveWindowSettings({ mode: 'borderless', width: 1920, height: 1080 }), true);
    assert.deepEqual(store.loadWindowSettings(), { mode: 'borderless', width: 1920, height: 1080 });

    // Per-Steam-user save isolation migrates offline local/ saves once on first Steam login
    const steamUserA = createDesktopStorageStore(tmpDir, '76561198000000001');
    assert.equal(steamUserA.userScope, '76561198000000001');
    assert.equal(steamUserA.loadAllKeys().morpharium_save_slot_1, '{"v":2,"gen":2}');
    assert.equal(steamUserA.writeKey('morpharium_save_slot_1', '{"v":2,"user":"A"}'), true);

    // Another Steam account on the same PC gets its own isolated saves/<steamId64>/ folder
    const steamUserB = createDesktopStorageStore(tmpDir, '76561198000000002');
    assert.equal(steamUserB.writeKey('morpharium_save_slot_1', '{"v":2,"user":"B"}'), true);
    assert.equal(steamUserA.loadAllKeys().morpharium_save_slot_1, '{"v":2,"user":"A"}');
    assert.equal(steamUserB.loadAllKeys().morpharium_save_slot_1, '{"v":2,"user":"B"}');

    // Invalid steamId64 values safely fall back to 'local'
    assert.equal(createDesktopStorageStore(tmpDir, '../hack').userScope, 'local');

    // Delete removes slot cleanly
    assert.equal(store.deleteKey('morpharium_save_slot_1'), true);
    assert.equal(store.loadAllKeys().morpharium_save_slot_1, undefined);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
