import {
  type DesktopWindowSettings,
  type DesktopWindowUpdate,
  getDesktopBridge,
  type PlatformCapabilities,
} from './desktopBridge';

const WEB_CAPABILITIES: PlatformCapabilities = {
  isDesktop: false,
  isPackagedRelease: false,
  nativeStorage: false,
  windowManagement: false,
  internalRenderScale: false,
  desktopFpsCap: false,
  steam: false,
  workshop: false,
  steamOverlay: false,
  diagnosticsHud: false,
};

const PERSISTED_KEYS = [
  'morpharium_save_slot_1',
  'morpharium_save_slot_2',
  'morpharium_save_slot_3',
  'morpharium_active_slot',
  'morpharium_render_settings_v1',
  'morpharium_mod_packs_v1',
] as const;

let cachedCapabilities: PlatformCapabilities = { ...WEB_CAPABILITIES };
let cachedWindowSettings: DesktopWindowSettings | null = null;
let hydrated = false;

/** Returns the active platform's capability flags (synchronous; hydrated before React mounts). */
export function getPlatformCapabilities(): PlatformCapabilities {
  return cachedCapabilities;
}

/** Returns cached desktop window settings (`null` on web). */
export function getCachedDesktopWindowSettings(): DesktopWindowSettings | null {
  return cachedWindowSettings;
}

/**
 * Hydrates desktop capability flags, window settings, and file-backed atomic saves into
 * the synchronous localStorage cache before `<App />` mounts.
 * - On Web: returns immediately with zero overhead.
 * - On Desktop: reads `%APPDATA%/Noodle Morphs` via async IPC and migrates any pre-existing
 *   Electron `localStorage` keys to disk on first run.
 */
export async function hydratePlatformBeforeRender(): Promise<void> {
  if (hydrated) return;
  hydrated = true;

  const desktop = getDesktopBridge();
  if (!desktop) {
    cachedCapabilities = { ...WEB_CAPABILITIES };
    return;
  }

  try {
    const [caps, winSettings, diskEntries] = await Promise.all([
      desktop.getCapabilities(),
      desktop.getWindowSettings(),
      desktop.storageLoadAll(),
    ]);
    cachedCapabilities = { ...WEB_CAPABILITIES, ...caps };
    cachedWindowSettings = winSettings;

    if (typeof window !== 'undefined' && window.localStorage) {
      for (const key of PERSISTED_KEYS) {
        const diskValue = diskEntries[key];
        if (typeof diskValue === 'string') {
          window.localStorage.setItem(key, diskValue);
        } else {
          // One-time migration from earlier Electron localStorage to atomic disk files
          const existingLocal = window.localStorage.getItem(key);
          if (typeof existingLocal === 'string') {
            void desktop.storageWrite(key, existingLocal);
          }
        }
      }
    }
  } catch {
    // Graceful fallback if IPC fails unexpectedly
    cachedCapabilities = {
      ...WEB_CAPABILITIES,
      isDesktop: true,
      windowManagement: true,
      internalRenderScale: true,
      desktopFpsCap: true,
    };
  }
}

/** Non-blocking mirror write to Electron's atomic disk store (no-op on Web). */
export function mirrorStorageWrite(key: string, value: string): void {
  const desktop = getDesktopBridge();
  if (!desktop || !cachedCapabilities.nativeStorage) return;
  void desktop.storageWrite(key, value);
}

/** Non-blocking mirror delete to Electron's disk store (no-op on Web). */
export function mirrorStorageDelete(key: string): void {
  const desktop = getDesktopBridge();
  if (!desktop || !cachedCapabilities.nativeStorage) return;
  void desktop.storageDelete(key);
}

/** Updates desktop Windowed/Borderless mode and resolution via Electron IPC. */
export async function updateDesktopWindowSettings(
  next: DesktopWindowUpdate
): Promise<DesktopWindowSettings | null> {
  const desktop = getDesktopBridge();
  if (!desktop || !cachedCapabilities.windowManagement) return null;
  const updated = await desktop.setWindowSettings(next);
  cachedWindowSettings = updated;
  return updated;
}

/** Subscribes to OS suspend/sleep events (e.g. Steam Deck suspend) so active saves flush immediately. */
export function subscribePlatformSuspend(listener: () => void): () => void {
  const desktop = getDesktopBridge();
  if (!desktop || typeof desktop.onAppSuspend !== 'function') return () => {};
  return desktop.onAppSuspend(listener);
}

export type { DesktopWindowSettings, DesktopWindowUpdate, PlatformCapabilities };
