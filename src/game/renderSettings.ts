import { mirrorStorageWrite } from '../platform/bridge';

export type RenderQualityPreset = 'low' | 'balanced' | 'high' | 'ultra';
export type BackgroundRenderMode = 'pause' | 'eco' | 'normal';
export type InternalRenderScale = 0.5 | 0.75 | 1;
export type ForegroundFpsCap = 'auto' | 30 | 60 | 120;

export const RENDER_QUALITY_ORDER: readonly RenderQualityPreset[] = [
  'low',
  'balanced',
  'high',
  'ultra',
];

export const INTERNAL_RENDER_SCALE_OPTIONS: readonly InternalRenderScale[] = [0.5, 0.75, 1];
export const FOREGROUND_FPS_CAP_OPTIONS: readonly ForegroundFpsCap[] = ['auto', 30, 60, 120];

export interface RenderSettings {
  quality: RenderQualityPreset;
  /** Render cadence when the window is unfocused (hidden tabs always pause rendering) */
  backgroundMode: BackgroundRenderMode;
  /** Desktop-exposed internal canvas resolution multiplier (keeps DOM HUD text crisp at native res) */
  renderScale?: InternalRenderScale;
  /** Desktop-exposed foreground FPS cap (`auto` follows the Render Quality preset's foregroundFps) */
  foregroundFpsCap?: ForegroundFpsCap;
}

export interface RenderQualityProfile {
  preset: RenderQualityPreset;
  label: string;
  description: string;
  maxDpr: number;
  foregroundFps: number;
  /** Multiplier applied to procedural skin texture dimensions (0.5 = 128×32, 0.75 = 192×48, 1.0 = 256×64) */
  skinScale: number;
  showShadows: boolean;
  maxAmbientMotes: number;
  cacheBudgetBytes: number;
}

export const RENDER_QUALITY_PROFILES: Record<RenderQualityPreset, RenderQualityProfile> = {
  low: {
    preset: 'low',
    label: 'Low',
    description: '1× DPR · 20 FPS · Compact skins · Minimal VRAM',
    maxDpr: 1.0,
    foregroundFps: 20,
    skinScale: 0.5,
    showShadows: false,
    maxAmbientMotes: 4,
    cacheBudgetBytes: 4 * 1024 * 1024,
  },
  balanced: {
    preset: 'balanced',
    label: 'Balanced',
    description: '1.25× DPR · 30 FPS · Smooth & low GPU load',
    maxDpr: 1.25,
    foregroundFps: 30,
    skinScale: 0.75,
    showShadows: true,
    maxAmbientMotes: 8,
    cacheBudgetBytes: 6 * 1024 * 1024,
  },
  high: {
    preset: 'high',
    label: 'High',
    description: '1.5× DPR · 45 FPS · Crisp 256×64 skins',
    maxDpr: 1.5,
    foregroundFps: 45,
    skinScale: 1.0,
    showShadows: true,
    maxAmbientMotes: 10,
    cacheBudgetBytes: 10 * 1024 * 1024,
  },
  ultra: {
    preset: 'ultra',
    label: 'Ultra',
    description: '2× DPR · 60 FPS · Maximum sharpness',
    maxDpr: 2.0,
    foregroundFps: 60,
    skinScale: 1.0,
    showShadows: true,
    maxAmbientMotes: 14,
    cacheBudgetBytes: 14 * 1024 * 1024,
  },
};

export const DEFAULT_RENDER_SETTINGS: RenderSettings = {
  quality: 'high',
  backgroundMode: 'eco',
  renderScale: 1,
  foregroundFpsCap: 'auto',
};

export const RENDER_SETTINGS_STORAGE_KEY = 'morpharium_render_settings_v1';

export function normalizeRenderSettings(raw?: Partial<RenderSettings> | null): RenderSettings {
  const quality: RenderQualityPreset =
    raw?.quality === 'low' ||
    raw?.quality === 'balanced' ||
    raw?.quality === 'high' ||
    raw?.quality === 'ultra'
      ? raw.quality
      : DEFAULT_RENDER_SETTINGS.quality;
  const backgroundMode: BackgroundRenderMode =
    raw?.backgroundMode === 'pause' ||
    raw?.backgroundMode === 'eco' ||
    raw?.backgroundMode === 'normal'
      ? raw.backgroundMode
      : DEFAULT_RENDER_SETTINGS.backgroundMode;
  const renderScale: InternalRenderScale =
    raw?.renderScale === 0.5 || raw?.renderScale === 0.75 || raw?.renderScale === 1
      ? raw.renderScale
      : 1;
  const foregroundFpsCap: ForegroundFpsCap =
    raw?.foregroundFpsCap === 'auto' ||
    raw?.foregroundFpsCap === 30 ||
    raw?.foregroundFpsCap === 60 ||
    raw?.foregroundFpsCap === 120
      ? raw.foregroundFpsCap
      : 'auto';
  return { quality, backgroundMode, renderScale, foregroundFpsCap };
}

export function loadRenderSettings(): RenderSettings {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ...DEFAULT_RENDER_SETTINGS };
    }
    const raw = window.localStorage.getItem(RENDER_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_RENDER_SETTINGS };
    return normalizeRenderSettings(JSON.parse(raw) as Partial<RenderSettings>);
  } catch {
    return { ...DEFAULT_RENDER_SETTINGS };
  }
}

export function saveRenderSettings(settings: RenderSettings): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const serialized = JSON.stringify(normalizeRenderSettings(settings));
    window.localStorage.setItem(RENDER_SETTINGS_STORAGE_KEY, serialized);
    mirrorStorageWrite(RENDER_SETTINGS_STORAGE_KEY, serialized);
  } catch {
    // Ignore storage quota errors
  }
}

export function getRenderQualityProfile(quality: RenderQualityPreset): RenderQualityProfile {
  return RENDER_QUALITY_PROFILES[quality] ?? RENDER_QUALITY_PROFILES.high;
}

/**
 * Computes effective target FPS given current foreground/background visibility state:
 * - Hidden browser tabs (`isTabHidden`) ALWAYS pause canvas rendering (0 FPS) to protect GPU/VRAM.
 * - Focused windows use `settings.foregroundFpsCap` if set (`30`/`60`/`120`), otherwise the quality preset's `foregroundFps`.
 * - Unfocused visible windows obey `settings.backgroundMode` (`pause` = 0, `eco` = 5, `normal` = foreground).
 */
export function getEffectiveTargetFps(
  settings: RenderSettings,
  isWindowFocused: boolean,
  isTabHidden: boolean
): number {
  if (isTabHidden) return 0;
  const profile = getRenderQualityProfile(settings.quality);
  const fgFps =
    typeof settings.foregroundFpsCap === 'number'
      ? settings.foregroundFpsCap
      : profile.foregroundFps;
  if (isWindowFocused) return fgFps;
  if (settings.backgroundMode === 'pause') return 0;
  if (settings.backgroundMode === 'eco') return Math.min(5, fgFps);
  return fgFps;
}

/** Computes effective internal backing-store DPR given display DPR, quality preset, and optional desktop renderScale. */
export function computeEffectiveCanvasDpr(
  devicePixelRatio: number,
  settings: RenderSettings
): number {
  const profile = getRenderQualityProfile(settings.quality);
  const scale =
    settings.renderScale === 0.5 || settings.renderScale === 0.75 || settings.renderScale === 1
      ? settings.renderScale
      : 1;
  const baseDpr = Math.min(Math.max(1, devicePixelRatio || 1), profile.maxDpr);
  return Math.max(0.5, Number((baseDpr * scale).toFixed(3)));
}

/** Scales base skin texture resolution cleanly by quality preset while keeping even dimensions. */
export function getScaledSkinDimensions(
  baseWidth: number,
  baseHeight: number,
  skinScale: number
): { width: number; height: number } {
  const s = Math.max(0.5, Math.min(1, skinScale));
  const width = Math.max(96, Math.round((baseWidth * s) / 16) * 16);
  const height = Math.max(24, Math.round((baseHeight * s) / 8) * 8);
  return { width, height };
}

export const TERRARIUM_REFERENCE_WIDTH = 1280;
export const TERRARIUM_REFERENCE_HEIGHT = 720;

export interface TerrariumViewport {
  cssWidth: number;
  cssHeight: number;
  /** Uniform virtual-world-to-CSS scale factor anchored at 1.0 for 1280×720 */
  worldScale: number;
  /** Virtual world width in 1280×720 reference units */
  worldWidth: number;
  /** Virtual world height in 1280×720 reference units */
  worldHeight: number;
}

/**
 * Computes an area-preserving uniform world scale anchored at 1280×720 (`worldScale = 1.0`).
 * - At 1280×720, 1920×1080, 2560×1440, 3840×2160 (16:9): virtual world stays 1280×720 so snakes,
 *   props, movement speed, and margins keep the exact same relative proportions as 1280×720.
 * - On ultrawide and mobile portrait displays: preserves the exact same snake-to-terrarium area
 *   proportion as 1280×720 without shrinking snakes on large monitors or oversizing them on phones.
 */
export function computeTerrariumViewport(cssWidth: number, cssHeight: number): TerrariumViewport {
  const safeW = Math.max(1, Number.isFinite(cssWidth) ? cssWidth : TERRARIUM_REFERENCE_WIDTH);
  const safeH = Math.max(1, Number.isFinite(cssHeight) ? cssHeight : TERRARIUM_REFERENCE_HEIGHT);
  const refArea = TERRARIUM_REFERENCE_WIDTH * TERRARIUM_REFERENCE_HEIGHT;
  const worldScale = Math.max(0.45, Math.min(4.0, Math.sqrt((safeW * safeH) / refArea)));
  return {
    cssWidth: safeW,
    cssHeight: safeH,
    worldScale,
    worldWidth: safeW / worldScale,
    worldHeight: safeH / worldScale,
  };
}
