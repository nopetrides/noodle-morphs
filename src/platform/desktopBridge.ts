export type DesktopWindowMode = 'windowed' | 'borderless';

export interface DesktopResolutionOption {
  width: number;
  height: number;
  label: string;
}

export interface DesktopWindowSettings {
  mode: DesktopWindowMode;
  width: number;
  height: number;
  availableResolutions: DesktopResolutionOption[];
}

export interface DesktopWindowUpdate {
  mode: DesktopWindowMode;
  width: number;
  height: number;
}

export interface PlatformCapabilities {
  isDesktop: boolean;
  isPackagedRelease: boolean;
  isSteamDeck: boolean;
  nativeStorage: boolean;
  windowManagement: boolean;
  internalRenderScale: boolean;
  desktopFpsCap: boolean;
  steam: boolean;
  workshop: boolean;
  steamOverlay: boolean;
  diagnosticsHud: boolean;
}

export interface DesktopSteamDiagnostics {
  available: boolean;
  appId: number;
  overlayHookEnabled: boolean;
  personaName: string | null;
  steamId64: string | null;
  isSteamDeck: boolean;
  cloudEnabledForAccount: boolean;
  cloudEnabledForApp: boolean;
  subscribedWorkshopCount: number;
  error: string | null;
}

export interface DesktopDiagnostics {
  runtime: 'electron';
  isPackaged: boolean;
  showDiagnosticsHud: boolean;
  electronVersion: string;
  chromeVersion: string;
  platform: string;
  userDataPath: string;
  gpuFeatures: Record<string, string>;
  steam: DesktopSteamDiagnostics;
}

export interface NoodleMorphsDesktopBridge {
  getCapabilities: () => Promise<PlatformCapabilities>;
  getDiagnostics: () => Promise<DesktopDiagnostics>;
  getWindowSettings: () => Promise<DesktopWindowSettings>;
  setWindowSettings: (next: DesktopWindowUpdate) => Promise<DesktopWindowSettings>;
  storageLoadAll: () => Promise<Record<string, string>>;
  storageWrite: (key: string, value: string) => Promise<boolean>;
  storageDelete: (key: string) => Promise<boolean>;
  openSteamOverlay: () => Promise<{ ok: boolean; error?: string }>;
  steamUnlockAchievement: (achievementId: string) => Promise<{ ok: boolean; unlocked: boolean }>;
  steamSetRichPresence: (payload: {
    steamDisplay: string;
    status: string;
    tokens: Record<string, string>;
  }) => Promise<{ ok: boolean }>;
  steamShowFloatingTextInput: (rect: {
    x: number;
    y: number;
    width: number;
    height: number;
  }) => Promise<{ ok: boolean }>;
  setTargetFps: (fps: number) => void;
  setOverlayKeepAlive: (active: boolean) => void;
  onAppSuspend: (listener: () => void) => () => void;
  quitApp: () => Promise<void>;
}

declare global {
  interface Window {
    noodleMorphsDesktop?: NoodleMorphsDesktopBridge;
  }
}

export function getDesktopBridge(): NoodleMorphsDesktopBridge | null {
  if (typeof window === 'undefined') return null;
  return window.noodleMorphsDesktop ?? null;
}

let terrariumFrameCounter = 0;

/** Incremented by TerrariumCanvas once per actual canvas redraw (zero rAF overhead). */
export function recordTerrariumFrame(): void {
  terrariumFrameCounter++;
}

export function consumeTerrariumFrameCount(): number {
  const count = terrariumFrameCounter;
  terrariumFrameCounter = 0;
  return count;
}
