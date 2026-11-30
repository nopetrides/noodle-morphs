const { app, BrowserWindow, ipcMain, powerMonitor, screen, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const {
  ENFORCE_STEAM_RESTART_IN_RELEASE,
  PRODUCTION_STEAM_APP_ID,
} = require('./steamConfig.cjs');
const { createDesktopStorageStore } = require('./storageStore.cjs');
const { createWorkshopManager } = require('./workshopManager.cjs');

const IS_SMOKE_CHECK = process.argv.includes('--smoke-check');
const SHOW_DIAGNOSTICS_HUD = !app.isPackaged || process.argv.includes('--diagnostics');
const ENV_STEAM_APP_ID = Number(process.env.STEAM_APP_ID || 0);
const HAS_LOCAL_STEAM_APP_ID_FILE = fs.existsSync(path.resolve(__dirname, '..', 'steam_appid.txt'));
const RESOLVED_STEAM_APP_ID =
  Number.isInteger(ENV_STEAM_APP_ID) && ENV_STEAM_APP_ID > 0
    ? ENV_STEAM_APP_ID
    : HAS_LOCAL_STEAM_APP_ID_FILE
      ? null
      : PRODUCTION_STEAM_APP_ID;

const WINDOW_RESOLUTION_PRESETS = [
  { width: 1280, height: 720, label: '1280×720' },
  { width: 1280, height: 800, label: '1280×800' },
  { width: 1600, height: 900, label: '1600×900' },
  { width: 1920, height: 1080, label: '1920×1080' },
  { width: 2560, height: 1440, label: '2560×1440' },
];

let steamworks = null;
let steamClient = null;
let steamInitError = null;
let overlayHookEnabled = false;
let mainWindow = null;
let storageStore = null;
let lastRichPresenceKey = '';
const unlockedAchievementsCache = new Set();
const VALID_ACHIEVEMENT_RE = /^ACH_[A-Z0-9_]{2,40}$/;

const workshopManager = createWorkshopManager({
  getSteamClient: () => steamClient,
  getAppId: () => RESOLVED_STEAM_APP_ID || PRODUCTION_STEAM_APP_ID,
  openExternalUrl: (url) => {
    if (typeof url === 'string' && url.startsWith('https://steamcommunity.com/')) {
      void shell.openExternal(url);
    }
  },
});

try {
  steamworks = require('steamworks.js');
  if (!IS_SMOKE_CHECK && typeof steamworks.electronEnableSteamOverlay === 'function') {
    // Pass `true` to disable steamworks.js's unconditional 60 Hz background repaint loop;
    // we drive our own focused-only keep-alive below so unfocused/minimized windows truly idle at 0 GPU churn.
    steamworks.electronEnableSteamOverlay(true);
    overlayHookEnabled = true;
  }
} catch (err) {
  steamInitError = `Failed to load steamworks.js: ${err && err.message ? err.message : String(err)}`;
}

function initSteam() {
  if (!steamworks || IS_SMOKE_CHECK) return;
  try {
    if (
      app.isPackaged &&
      ENFORCE_STEAM_RESTART_IN_RELEASE &&
      process.env.NOODLE_MORPHS_SKIP_STEAM_RESTART !== '1' &&
      typeof steamworks.restartAppIfNecessary === 'function'
    ) {
      if (steamworks.restartAppIfNecessary(PRODUCTION_STEAM_APP_ID)) {
        app.quit();
        return;
      }
    }

    steamClient = RESOLVED_STEAM_APP_ID
      ? steamworks.init(RESOLVED_STEAM_APP_ID)
      : steamworks.init();
    steamInitError = null;
  } catch (err) {
    steamClient = null;
    steamInitError = err && err.message ? err.message : String(err);
  }
}

function getSteamDiagnostics() {
  if (!steamClient) {
    return {
      available: false,
      appId: RESOLVED_STEAM_APP_ID || PRODUCTION_STEAM_APP_ID,
      overlayHookEnabled,
      personaName: null,
      steamId64: null,
      isSteamDeck: false,
      cloudEnabledForAccount: false,
      cloudEnabledForApp: false,
      subscribedWorkshopCount: 0,
      error: steamInitError || 'Steam client not running.',
    };
  }

  let personaName = null;
  let steamId64 = null;
  let isSteamDeck = false;
  let cloudEnabledForAccount = false;
  let cloudEnabledForApp = false;
  let subscribedWorkshopCount = 0;
  let activeAppId = RESOLVED_STEAM_APP_ID || PRODUCTION_STEAM_APP_ID;

  try {
    activeAppId = steamClient.utils.getAppId();
  } catch {
    // Ignore
  }
  try {
    personaName = steamClient.localplayer.getName();
    steamId64 = steamClient.localplayer.getSteamId().steamId64.toString();
  } catch {
    // Ignore optional player metadata read errors
  }
  try {
    isSteamDeck = Boolean(steamClient.utils.isSteamRunningOnSteamDeck());
  } catch {
    // Ignore
  }
  try {
    cloudEnabledForAccount = Boolean(steamClient.cloud.isEnabledForAccount());
    cloudEnabledForApp = Boolean(steamClient.cloud.isEnabledForApp());
  } catch {
    // Ignore
  }
  try {
    subscribedWorkshopCount = steamClient.workshop.getSubscribedItems().length;
  } catch {
    // Ignore
  }

  return {
    available: true,
    appId: activeAppId,
    overlayHookEnabled,
    personaName,
    steamId64,
    isSteamDeck,
    cloudEnabledForAccount,
    cloudEnabledForApp,
    subscribedWorkshopCount,
    error: null,
  };
}

function getPlatformCapabilities() {
  const hasSteam = Boolean(steamClient);
  let isSteamDeck = false;
  if (hasSteam) {
    try {
      isSteamDeck = Boolean(steamClient.utils.isSteamRunningOnSteamDeck());
    } catch {
      // Ignore
    }
  }
  return {
    isDesktop: true,
    isPackagedRelease: app.isPackaged,
    isSteamDeck,
    nativeStorage: true,
    windowManagement: true,
    internalRenderScale: true,
    desktopFpsCap: true,
    steam: hasSteam,
    workshop: hasSteam,
    steamOverlay: hasSteam && overlayHookEnabled,
    diagnosticsHud: SHOW_DIAGNOSTICS_HUD,
  };
}

function getAvailableResolutions() {
  try {
    const targetDisplay =
      mainWindow && !mainWindow.isDestroyed()
        ? screen.getDisplayMatching(mainWindow.getBounds())
        : screen.getPrimaryDisplay();
    const { width: maxW, height: maxH } = targetDisplay.size;
    const filtered = WINDOW_RESOLUTION_PRESETS.filter((r) => r.width <= maxW && r.height <= maxH);
    return filtered.length > 0 ? filtered : [WINDOW_RESOLUTION_PRESETS[0]];
  } catch {
    return WINDOW_RESOLUTION_PRESETS.slice(0, 3);
  }
}

function clampWindowSizeToDisplay(reqW, reqH) {
  try {
    const display =
      mainWindow && !mainWindow.isDestroyed()
        ? screen.getDisplayMatching(mainWindow.getBounds())
        : screen.getPrimaryDisplay();
    const { width: workW, height: workH } = display.workAreaSize;
    return {
      width: Math.max(960, Math.min(workW, Math.round(reqW || 1280))),
      height: Math.max(600, Math.min(workH, Math.round(reqH || 800))),
    };
  } catch {
    return {
      width: Math.max(960, Math.round(reqW || 1280)),
      height: Math.max(600, Math.round(reqH || 800)),
    };
  }
}

function getCurrentWindowSettings() {
  const saved = storageStore ? storageStore.loadWindowSettings() : null;
  const isBorderless =
    mainWindow && !mainWindow.isDestroyed()
      ? mainWindow.isFullScreen()
      : saved?.mode === 'borderless';
  let width = saved?.width || 1280;
  let height = saved?.height || 800;
  if (mainWindow && !mainWindow.isDestroyed() && !isBorderless) {
    const [cw, ch] = mainWindow.getContentSize();
    if (cw >= 960 && ch >= 600) {
      width = cw;
      height = ch;
    }
  }
  return {
    mode: isBorderless ? 'borderless' : 'windowed',
    width,
    height,
    availableResolutions: getAvailableResolutions(),
  };
}

function applyWindowSettings(next) {
  const mode = next && next.mode === 'borderless' ? 'borderless' : 'windowed';
  const clamped = clampWindowSizeToDisplay(next && next.width, next && next.height);

  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mode === 'borderless') {
      if (!mainWindow.isFullScreen()) {
        mainWindow.setFullScreen(true);
      }
    } else {
      if (mainWindow.isFullScreen()) {
        mainWindow.setFullScreen(false);
      }
      mainWindow.setContentSize(clamped.width, clamped.height);
      mainWindow.center();
    }
  }

  if (storageStore) {
    storageStore.saveWindowSettings({ mode, width: clamped.width, height: clamped.height });
  }
  return getCurrentWindowSettings();
}

function createWindow() {
  const savedWin = storageStore ? storageStore.loadWindowSettings() : null;
  const initialSize = clampWindowSizeToDisplay(savedWin?.width || 1280, savedWin?.height || 800);
  const startBorderless = !IS_SMOKE_CHECK && savedWin?.mode === 'borderless';

  const iconPath = path.join(__dirname, 'icon.png');
  const win = new BrowserWindow({
    width: initialSize.width,
    height: initialSize.height,
    minWidth: 960,
    minHeight: 600,
    fullscreen: startBorderless,
    backgroundColor: '#1B1713',
    title: 'Noodle Morphs',
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    show: !IS_SMOKE_CHECK,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  mainWindow = win;

  const distIndex = path.resolve(__dirname, '..', 'dist', 'index.html');
  win.loadFile(distIndex);

  // Persist manual window resizes cleanly (debounced) when in Windowed mode
  let resizeSaveTimer = null;
  const persistWindowBounds = () => {
    if (win.isDestroyed() || win.isFullScreen() || !storageStore) return;
    const [cw, ch] = win.getContentSize();
    if (cw >= 960 && ch >= 600) {
      storageStore.saveWindowSettings({ mode: 'windowed', width: cw, height: ch });
    }
  };
  win.on('resize', () => {
    if (resizeSaveTimer) clearTimeout(resizeSaveTimer);
    resizeSaveTimer = setTimeout(persistWindowBounds, 350);
  });
  win.on('closed', () => {
    if (resizeSaveTimer) clearTimeout(resizeSaveTimer);
    if (mainWindow === win) mainWindow = null;
  });

  // Smart focus-aware Steam Overlay keep-alive:
  // Only invalidates at a gentle 20 Hz when focused & static (paused/occluded); when the game is
  // actively ticking TerrariumCanvas + UI, Chromium already presents at targetFps with zero extra invalidations!
  if (overlayHookEnabled && !IS_SMOKE_CHECK) {
    let overlayRepaintTimer = null;
    let overlayKeepAlive = false;

    const stopOverlayRepaint = () => {
      if (overlayRepaintTimer !== null) {
        clearInterval(overlayRepaintTimer);
        overlayRepaintTimer = null;
      }
    };
    const startOverlayRepaint = () => {
      stopOverlayRepaint();
      if (!overlayKeepAlive || win.isDestroyed() || !win.isFocused() || win.isMinimized() || !win.isVisible()) {
        return;
      }
      overlayRepaintTimer = setInterval(() => {
        if (!overlayKeepAlive || win.isDestroyed() || !win.isFocused() || win.isMinimized() || !win.isVisible()) {
          stopOverlayRepaint();
          return;
        }
        if (!win.webContents.isPainting()) {
          win.webContents.invalidate();
        }
      }, 1000 / 20);
    };

    const handleOverlayKeepAlive = (_event, active) => {
      const next = Boolean(active);
      if (next !== overlayKeepAlive) {
        overlayKeepAlive = next;
        if (overlayKeepAlive) startOverlayRepaint();
        else stopOverlayRepaint();
      }
    };
    ipcMain.on('desktop:set-overlay-keepalive', handleOverlayKeepAlive);
    ipcMain.on('desktop:set-target-fps', () => {});

    win.on('focus', startOverlayRepaint);
    win.on('restore', startOverlayRepaint);
    win.on('show', startOverlayRepaint);
    win.on('blur', stopOverlayRepaint);
    win.on('minimize', stopOverlayRepaint);
    win.on('hide', stopOverlayRepaint);
    win.on('closed', () => {
      stopOverlayRepaint();
      ipcMain.removeListener('desktop:set-overlay-keepalive', handleOverlayKeepAlive);
    });
    win.once('ready-to-show', startOverlayRepaint);
  }

  if (IS_SMOKE_CHECK) {
    win.webContents.once('did-finish-load', async () => {
      try {
        const gpu = app.getGPUFeatureStatus();
        const title = await win.webContents.executeJavaScript('document.title');
        const hasBridge = await win.webContents.executeJavaScript(
          'Boolean(window.noodleMorphsDesktop)'
        );
        console.log(
          JSON.stringify({
            smokeOk: true,
            title,
            hasBridge,
            isPackaged: app.isPackaged,
            steamAppId: PRODUCTION_STEAM_APP_ID,
            electron: process.versions.electron,
            chrome: process.versions.chrome,
            canvasGpu: gpu['2d_canvas'] || gpu.canvas,
            webglGpu: gpu.webgl,
          })
        );
      } catch (err) {
        console.error('Smoke check failed:', err);
        process.exitCode = 1;
      } finally {
        app.quit();
      }
    });
    win.webContents.once('did-fail-load', (_e, code, desc) => {
      console.error(`Failed to load dist/index.html: ${code} ${desc}`);
      process.exitCode = 1;
      app.quit();
    });
  }

  return win;
}

ipcMain.handle('desktop:get-capabilities', () => getPlatformCapabilities());

ipcMain.handle('desktop:get-diagnostics', () => {
  return {
    runtime: 'electron',
    isPackaged: app.isPackaged,
    showDiagnosticsHud: SHOW_DIAGNOSTICS_HUD,
    electronVersion: process.versions.electron,
    chromeVersion: process.versions.chrome,
    platform: process.platform,
    userDataPath: storageStore ? storageStore.baseDir : app.getPath('userData'),
    gpuFeatures: app.getGPUFeatureStatus(),
    steam: getSteamDiagnostics(),
  };
});

ipcMain.handle('desktop:get-window-settings', () => getCurrentWindowSettings());
ipcMain.handle('desktop:set-window-settings', (_event, next) => applyWindowSettings(next));

ipcMain.handle('desktop:storage-load-all', () => {
  return storageStore ? storageStore.loadAllKeys() : {};
});

ipcMain.handle('desktop:storage-write', (_event, key, value) => {
  return storageStore ? storageStore.writeKey(key, value) : false;
});

ipcMain.handle('desktop:storage-delete', (_event, key) => {
  return storageStore ? storageStore.deleteKey(key) : false;
});

ipcMain.handle('desktop:open-steam-overlay', () => {
  if (!steamClient) {
    return { ok: false, error: steamInitError || 'Steam not connected' };
  }
  try {
    // Dialog.Friends = 0
    steamClient.overlay.activateDialog(0);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
});

ipcMain.handle('desktop:steam-unlock-achievement', (_event, achievementId) => {
  if (typeof achievementId !== 'string' || !VALID_ACHIEVEMENT_RE.test(achievementId)) {
    return { ok: false, unlocked: false };
  }
  if (!steamClient) {
    return { ok: false, unlocked: false };
  }
  if (unlockedAchievementsCache.has(achievementId)) {
    return { ok: true, unlocked: true };
  }
  try {
    const already = steamClient.achievement.isActivated(achievementId);
    if (already) {
      unlockedAchievementsCache.add(achievementId);
      return { ok: true, unlocked: true };
    }
    const ok = Boolean(steamClient.achievement.activate(achievementId));
    if (ok) unlockedAchievementsCache.add(achievementId);
    return { ok, unlocked: ok };
  } catch {
    return { ok: false, unlocked: false };
  }
});

ipcMain.handle('desktop:steam-set-rich-presence', (_event, payload) => {
  if (!steamClient || !payload || typeof payload !== 'object') {
    return { ok: false };
  }
  const steamDisplay = typeof payload.steamDisplay === 'string' ? payload.steamDisplay.slice(0, 64) : '';
  const status = typeof payload.status === 'string' ? payload.status.slice(0, 200) : '';
  const tokens =
    payload.tokens && typeof payload.tokens === 'object' ? payload.tokens : {};
  const sig = JSON.stringify({ steamDisplay, status, tokens });
  if (sig === lastRichPresenceKey) {
    return { ok: true };
  }
  lastRichPresenceKey = sig;

  try {
    for (const [k, v] of Object.entries(tokens)) {
      if (typeof k === 'string' && /^[a-zA-Z0-9_]{1,32}$/.test(k) && typeof v === 'string') {
        steamClient.localplayer.setRichPresence(k, v.slice(0, 128));
      }
    }
    if (status) {
      steamClient.localplayer.setRichPresence('status', status);
    }
    if (steamDisplay) {
      steamClient.localplayer.setRichPresence('steam_display', steamDisplay);
    }
    return { ok: true };
  } catch {
    return { ok: false };
  }
});

ipcMain.handle('desktop:steam-show-text-input', async (_event, opts) => {
  if (!steamClient) return { ok: false };
  try {
    const rect = opts && typeof opts === 'object' ? opts : {};
    const shown = await steamClient.utils.showFloatingGamepadTextInput(
      0, // SingleLine
      Math.max(0, Math.round(Number(rect.x) || 0)),
      Math.max(0, Math.round(Number(rect.y) || 0)),
      Math.max(100, Math.round(Number(rect.width) || 300)),
      Math.max(32, Math.round(Number(rect.height) || 40))
    );
    return { ok: Boolean(shown) };
  } catch {
    return { ok: false };
  }
});

ipcMain.handle('desktop:workshop-sync-subscribed', () => workshopManager.syncSubscribedPacks());
ipcMain.handle('desktop:workshop-browse', (_event, opts) => workshopManager.browseWorkshop(opts));
ipcMain.handle('desktop:workshop-subscribe', (_event, workshopId) =>
  workshopManager.subscribeItem(workshopId)
);
ipcMain.handle('desktop:workshop-unsubscribe', (_event, workshopId) =>
  workshopManager.unsubscribeItem(workshopId)
);
ipcMain.handle('desktop:workshop-publish', (_event, payload) =>
  workshopManager.publishPack(payload)
);
ipcMain.handle('desktop:workshop-open-overlay', (_event, opts) =>
  workshopManager.openWorkshopOverlay(opts)
);

ipcMain.handle('desktop:quit', () => {
  app.quit();
});

app.whenReady().then(() => {
  // Initialize Steam BEFORE storageStore so per-Steam-user save folder (`saves/<steamId64>/`) resolves cleanly!
  initSteam();
  let activeSteamId64 = null;
  if (steamClient) {
    try {
      activeSteamId64 = steamClient.localplayer.getSteamId().steamId64.toString();
    } catch {
      activeSteamId64 = null;
    }
  }
  storageStore = createDesktopStorageStore(app.getPath('userData'), activeSteamId64);
  createWindow();

  powerMonitor.on('suspend', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('desktop:app-suspend');
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
