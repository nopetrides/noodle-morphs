import {
  type DesktopWindowSettings,
  type DesktopWindowUpdate,
  getDesktopBridge,
  type PlatformCapabilities,
  type WorkshopBrowseQuery,
  type WorkshopBrowseResult,
  type WorkshopCatalogItem,
  type WorkshopPublishPayload,
  type WorkshopPublishResult,
  type WorkshopSortMode,
  type WorkshopSubscribedPackEntry,
  type WorkshopSyncResult,
  type WorkshopVisibility,
} from './desktopBridge';

const WEB_CAPABILITIES: PlatformCapabilities = {
  isDesktop: false,
  isPackagedRelease: false,
  isSteamDeck: false,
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

const sentAchievementIds = new Set<string>();
let lastPresenceSig = '';
let lastPresenceStatus = '';
const presenceListeners = new Set<(status: string, unlockedCount: number) => void>();

function emitSteamTelemetry(): void {
  for (const fn of presenceListeners) {
    try {
      fn(lastPresenceStatus, sentAchievementIds.size);
    } catch {
      // Ignore
    }
  }
}

/** Synchronizes earned Steam achievements (deduplicated; zero-cost no-op on Web). */
export function syncPlatformAchievements(earnedIds: readonly string[]): void {
  const desktop = getDesktopBridge();
  let changed = false;
  for (const id of earnedIds) {
    if (sentAchievementIds.has(id)) continue;
    sentAchievementIds.add(id);
    changed = true;
    if (desktop && cachedCapabilities.steam && typeof desktop.steamUnlockAchievement === 'function') {
      void desktop.steamUnlockAchievement(id);
    }
  }
  if (changed) emitSteamTelemetry();
}

/** Updates Steam Rich Presence when the formatted status/tokens change (no-op IPC on Web). */
export function syncPlatformRichPresence(payload: {
  steamDisplay: string;
  status: string;
  tokens: Record<string, string>;
}): void {
  const sig = `${payload.steamDisplay}|${payload.status}`;
  if (sig === lastPresenceSig) return;
  lastPresenceSig = sig;
  lastPresenceStatus = payload.status;
  emitSteamTelemetry();

  const desktop = getDesktopBridge();
  if (!desktop || !cachedCapabilities.steam || typeof desktop.steamSetRichPresence !== 'function') {
    return;
  }
  void desktop.steamSetRichPresence(payload);
}

/** Triggers Steam Deck floating on-screen keyboard when a text input is focused on Deck. */
export function maybeShowSteamDeckKeyboard(el: HTMLElement | null): void {
  if (!el || !cachedCapabilities.isSteamDeck) return;
  const desktop = getDesktopBridge();
  if (!desktop || typeof desktop.steamShowFloatingTextInput !== 'function') return;
  const r = el.getBoundingClientRect();
  void desktop.steamShowFloatingTextInput({
    x: r.left,
    y: r.top,
    width: r.width,
    height: r.height,
  });
}

/** Dev-preview diagnostics subscription for live Rich Presence & achievement count. */
export function getSteamTelemetrySnapshot(): { status: string; unlockedCount: number } {
  return { status: lastPresenceStatus, unlockedCount: sentAchievementIds.size };
}

export function subscribeSteamTelemetry(
  listener: (status: string, unlockedCount: number) => void
): () => void {
  presenceListeners.add(listener);
  return () => {
    presenceListeners.delete(listener);
  };
}

/** Fetches subscribed Steam Workshop items from Electron main process (no-op fallback on Web). */
export async function syncSteamWorkshopSubscribed(): Promise<WorkshopSyncResult> {
  const desktop = getDesktopBridge();
  if (!desktop || !cachedCapabilities.workshop || typeof desktop.workshopSyncSubscribed !== 'function') {
    return { ok: false, available: false, items: [], error: 'Steam Workshop is only available in the Steam Desktop edition.' };
  }
  return desktop.workshopSyncSubscribed();
}

/** Queries Steam Workshop community Gene Packs (returns unavailable cleanly on Web). */
export async function browseSteamWorkshop(
  query: WorkshopBrowseQuery = {}
): Promise<WorkshopBrowseResult> {
  const desktop = getDesktopBridge();
  if (!desktop || !cachedCapabilities.workshop || typeof desktop.workshopBrowse !== 'function') {
    return {
      ok: false,
      available: false,
      items: [],
      totalResults: 0,
      page: query.page ?? 1,
      error: 'Steam Workshop browsing requires the Steam Desktop client.',
    };
  }
  return desktop.workshopBrowse(query);
}

export async function subscribeSteamWorkshopItem(
  workshopId: string
): Promise<{ ok: boolean; workshopId?: string; error?: string }> {
  const desktop = getDesktopBridge();
  if (!desktop || !cachedCapabilities.workshop || typeof desktop.workshopSubscribe !== 'function') {
    return { ok: false, error: 'Steam Workshop is not connected.' };
  }
  return desktop.workshopSubscribe(workshopId);
}

export async function unsubscribeSteamWorkshopItem(
  workshopId: string
): Promise<{ ok: boolean; workshopId?: string; error?: string }> {
  const desktop = getDesktopBridge();
  if (!desktop || !cachedCapabilities.workshop || typeof desktop.workshopUnsubscribe !== 'function') {
    return { ok: false, error: 'Steam Workshop is not connected.' };
  }
  return desktop.workshopUnsubscribe(workshopId);
}

export async function publishPackToSteamWorkshop(
  payload: WorkshopPublishPayload
): Promise<WorkshopPublishResult> {
  const desktop = getDesktopBridge();
  if (!desktop || !cachedCapabilities.workshop || typeof desktop.workshopPublishPack !== 'function') {
    return { ok: false, error: 'Publishing to Steam Workshop requires the Steam Desktop client.' };
  }
  return desktop.workshopPublishPack(payload);
}

export async function openSteamWorkshopOverlay(opts?: {
  workshopId?: string;
  legalAgreement?: boolean;
}): Promise<{ ok: boolean; url?: string; error?: string }> {
  const desktop = getDesktopBridge();
  if (!desktop || typeof desktop.workshopOpenOverlay !== 'function') {
    return { ok: false, error: 'Steam Overlay is not available.' };
  }
  return desktop.workshopOpenOverlay(opts);
}

export type {
  DesktopWindowSettings,
  DesktopWindowUpdate,
  PlatformCapabilities,
  WorkshopBrowseQuery,
  WorkshopBrowseResult,
  WorkshopCatalogItem,
  WorkshopPublishPayload,
  WorkshopPublishResult,
  WorkshopSortMode,
  WorkshopSubscribedPackEntry,
  WorkshopSyncResult,
  WorkshopVisibility,
};
