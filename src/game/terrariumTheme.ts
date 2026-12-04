/**
 * Pure-math procedural terrarium substrate (wood chips / cypress mulch),
 * granite cobble enclosure walls + wall-floor occlusion, and
 * 1-pass GPU-composited basking/ambient lighting configuration & renderer.
 * Zero bitmap or generative art assets required.
 */
import { SAVED_TERRARIUM_SETTINGS } from './terrariumThemeData';

export const TERRARIUM_SETTINGS_REL_PATH = 'src/game/terrariumThemeData.ts';

export interface TerrariumSettings {
  // --- Wood Chips / Cypress Mulch Substrate ---
  soilBaseHex: string;
  chipLightHex: string;
  chipMidHex: string;
  chipDarkHex: string;
  /** Relative chip density multiplier (0.3 .. 2.2, default 2.2) */
  chipDensity: number;
  /** Minimum chip length in logical pixels (5 .. 30) */
  chipSizeMin: number;
  /** Maximum chip length in logical pixels (10 .. 60) */
  chipSizeMax: number;
  /** Chip length-to-width aspect ratio (1.0 .. 4.0) */
  chipAspect: number;
  /** Longitudinal wood-fiber grain intensity (0 .. 1) */
  grainStrength: number;
  /** Contact drop shadow opacity beneath each chip (0 .. 0.85) */
  shadowOpacity: number;
  /** Deterministic PRNG seed for chip placement */
  chipSeed: number;

  // --- Snake Silhouette Inverse-Warp (WebGL Shader) ---
  /** Outward parting displacement strength in logical px (0 .. 36; 0 disables) */
  warpStrength: number;
  /** Parting halo radius as multiple of snake body radius (1.2 .. 4.5) */
  warpRadius: number;
  /** Subtle compressed-mulch berm highlight & crease shading (0 .. 1.0) */
  warpRimShading: number;

  // --- Granite Cobble Terrarium Walls & Floor-Seam Occlusion ---
  /** Toggle enclosure walls on/off */
  wallEnabled: boolean;
  /** Wall thickness / distance from screen edge in logical px (0 .. 96); also bounds snake movement */
  wallThickness: number;
  /** Light granite stone face hex */
  wallLightHex: string;
  /** Mid granite stone face hex */
  wallMidHex: string;
  /** Dark granite stone face hex */
  wallDarkHex: string;
  /** Recessed mortar gap hex */
  wallMortarHex: string;
  /** Average cobble stone size in logical px (10 .. 44) */
  wallCobbleScale: number;
  /** Mortar seam gap width in logical px (0.5 .. 4.5) */
  wallMortarWidth: number;
  /** Granite quartz/mica mineral speckle strength (0 .. 1) */
  wallSpeckleStrength: number;
  /** 3D inner rim bevel & stone chisel highlight strength (0 .. 1) */
  wallBevelStrength: number;
  /** Inward depth of fake wall-to-floor ambient occlusion shadow onto substrate (0 .. 72 px) */
  wallOcclusionDepth: number;
  /** Opacity of fake wall-to-floor contact & ambient occlusion shadow (0 .. 0.9) */
  wallOcclusionOpacity: number;
  /** Deterministic PRNG seed for granite cobble layout */
  wallSeed: number;

  // --- 1-Pass Basking Lamp & Ambient Lighting ---
  /** Basking lamp center X in [0.05, 0.95] */
  lampX: number;
  /** Basking lamp center Y in [0.05, 0.95] */
  lampY: number;
  /** Basking lamp cone radius as fraction of max(w, h) in [0.15, 0.95] */
  lampRadius: number;
  /** Warm basking glow tint hex */
  lampWarmColor: string;
  /** Warm 'screen' glow intensity over floor + snakes (0 .. 0.65) */
  lampGlowIntensity: number;
  /** Cool shade dimness away from the lamp when lamp is ON (0 .. 0.75) */
  shadeDarkness: number;
  /** Cool ambient shadow tint hex */
  shadeTintColor: string;
  /** Ambient dimness when heat lamp is OFF (0 .. 0.80) */
  nightDarkness: number;
  /** Moonlight cool tint hex when heat lamp is OFF */
  nightTintColor: string;
  /** Edge vignette strength (0 .. 0.80) */
  vignetteStrength: number;
}

export const DEFAULT_TERRARIUM_SETTINGS: TerrariumSettings = { ...SAVED_TERRARIUM_SETTINGS };

const HEX_RE = /^#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?$/;

export function validateTerrariumSettings(
  raw: unknown
): { ok: true; data: TerrariumSettings } | { ok: false; errors: string[] } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errors: ['Expected a JSON object for TerrariumSettings.'] };
  }
  const input = raw as Record<string, unknown>;
  const errors: string[] = [];
  const merged: Record<string, unknown> = { ...DEFAULT_TERRARIUM_SETTINGS };

  for (const [key, defVal] of Object.entries(DEFAULT_TERRARIUM_SETTINGS)) {
    if (!(key in input)) continue;
    const val = input[key];
    if (typeof defVal === 'boolean') {
      if (typeof val !== 'boolean') errors.push(`${key} must be a boolean.`);
      else merged[key] = val;
    } else if (typeof defVal === 'number') {
      if (typeof val !== 'number' || !Number.isFinite(val)) errors.push(`${key} must be a finite number.`);
      else merged[key] = val;
    } else if (typeof defVal === 'string') {
      if (typeof val !== 'string' || !HEX_RE.test(val)) errors.push(`${key} must be a valid hex color.`);
      else merged[key] = val;
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, data: merged as unknown as TerrariumSettings };
}

export function serializeTerrariumSettingsFile(settings: TerrariumSettings): string {
  return [
    '// AUTO-MANAGED BY NOODLE MORPHS DEV TERRARIUM EDITOR',
    '// Run "npm run dev" (or "npm run dev:gene-editor") and open Dev Terrarium Editor on the Title Screen.',
    '// Edits saved here are compiled directly into the game and can be rolled back cleanly with git.',
    "import type { TerrariumSettings } from './terrariumTheme';",
    '',
    `export const SAVED_TERRARIUM_SETTINGS: TerrariumSettings = ${JSON.stringify(settings, null, 2)};`,
    '',
  ].join('\n');
}

const STORAGE_KEY = 'noodle_morphs_terrarium_settings_v1';
const listeners = new Set<() => void>();

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function loadInitialSettings(): TerrariumSettings {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ...DEFAULT_TERRARIUM_SETTINGS };
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_TERRARIUM_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<TerrariumSettings>;
    return { ...DEFAULT_TERRARIUM_SETTINGS, ...parsed };
  } catch {
    return { ...DEFAULT_TERRARIUM_SETTINGS };
  }
}

let activeSettings: TerrariumSettings = loadInitialSettings();

export function getTerrariumSettings(): TerrariumSettings {
  return activeSettings;
}

export function setTerrariumSettings(next: TerrariumSettings): void {
  activeSettings = { ...next };
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(activeSettings));
    }
  } catch {
    // Ignore storage quota / private mode errors
  }
  for (const fn of listeners) fn();
}

export function resetTerrariumSettings(): TerrariumSettings {
  const fresh = { ...DEFAULT_TERRARIUM_SETTINGS };
  setTerrariumSettings(fresh);
  return fresh;
}

export function subscribeTerrariumSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// --- Deterministic fast Mulberry32 PRNG ---
function makeRng(seed: number): () => number {
  let a = (Math.floor(seed * 2654435761) ^ 0x9e3779b9) >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
      : clean;
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return [120, 84, 52];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixRgbStr(
  a: [number, number, number],
  b: [number, number, number],
  t: number,
  alpha = 1
): string {
  const k = clamp(t, 0, 1);
  const r = Math.round(a[0] + (b[0] - a[0]) * k);
  const g = Math.round(a[1] + (b[1] - a[1]) * k);
  const bl = Math.round(a[2] + (b[2] - a[2]) * k);
  return alpha >= 0.999 ? `rgb(${r},${g},${bl})` : `rgba(${r},${g},${bl},${alpha.toFixed(3)})`;
}

/**
 * Draws an organic slightly-irregular wood chip polygon centered at (0, 0).
 */
function traceWoodChipPath(
  ctx: CanvasRenderingContext2D,
  len: number,
  wid: number,
  skewA: number,
  skewB: number,
  notch: number
): void {
  const hl = len * 0.5;
  const hw = wid * 0.5;
  ctx.beginPath();
  ctx.moveTo(-hl + skewA * hw * 0.4, -hw * (0.72 + notch * 0.25));
  ctx.quadraticCurveTo(0, -hw * (1.06 - notch * 0.12), hl - skewB * hw * 0.35, -hw * 0.78);
  ctx.lineTo(hl, skewB * hw * 0.18);
  ctx.quadraticCurveTo(hl * 0.82, hw * 0.96, 0, hw * (1.02 + notch * 0.1));
  ctx.quadraticCurveTo(-hl * 0.85, hw * 0.92, -hl, -skewA * hw * 0.15);
  ctx.closePath();
}

/**
 * Pure-math procedural cypress / wood-chip substrate renderer.
 * Designed to be baked once into `staticCanvasRef` (zero per-frame cost!).
 */
export function renderProceduralWoodChips(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  settings: TerrariumSettings
): void {
  const rng = makeRng(settings.chipSeed || 42);
  const soilRgb = hexToRgb(settings.soilBaseHex);
  const darkRgb = hexToRgb(settings.chipDarkHex);
  const midRgb = hexToRgb(settings.chipMidHex);
  const lightRgb = hexToRgb(settings.chipLightHex);

  // 1. Deep soil/peat base with subtle broad moisture patches
  ctx.fillStyle = settings.soilBaseHex;
  ctx.fillRect(0, 0, width, height);

  const patchCount = 14;
  for (let i = 0; i < patchCount; i++) {
    const px = rng() * width;
    const py = rng() * height;
    const pr = Math.min(width, height) * (0.16 + rng() * 0.24);
    const g = ctx.createRadialGradient(px, py, pr * 0.08, px, py, pr);
    const tone = rng() > 0.5 ? darkRgb : soilRgb;
    g.addColorStop(0, mixRgbStr(tone, [12, 8, 5], 0.22, 0.36));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(px - pr, py - pr, pr * 2, pr * 2);
  }

  // 2. Layered wood chips (3 depth passes: deep damp mulch -> mid bed -> sunlit top flakes)
  const areaUnits = (width * height) / 100000;
  const density = clamp(settings.chipDensity, 0.25, 2.5);
  const minLen = Math.max(5, Math.min(settings.chipSizeMin, settings.chipSizeMax));
  const maxLen = Math.max(minLen + 1, Math.max(settings.chipSizeMin, settings.chipSizeMax));
  const aspect = clamp(settings.chipAspect, 1.0, 4.5);
  const grain = clamp(settings.grainStrength, 0, 1);
  const shadowOp = clamp(settings.shadowOpacity, 0, 0.9);

  // Scale count inversely with average chip area so big chips don't overdraw and small chips stay dense
  const avgLen = (minLen + maxLen) * 0.5;
  const sizeCompensation = clamp(440 / (avgLen * (avgLen / aspect)), 0.45, 2.6);
  const totalChips = Math.min(5200, Math.max(120, Math.round(areaUnits * 290 * density * sizeCompensation)));

  const layers = [
    { count: Math.round(totalChips * 0.38), brightBias: 0.08, shadowScale: 0.6 },
    { count: Math.round(totalChips * 0.38), brightBias: 0.46, shadowScale: 0.85 },
    { count: Math.round(totalChips * 0.24), brightBias: 0.82, shadowScale: 1.0 },
  ];

  for (let li = 0; li < layers.length; li++) {
    const layer = layers[li];
    for (let i = 0; i < layer.count; i++) {
      const cx = rng() * (width + maxLen) - maxLen * 0.5;
      const cy = rng() * (height + maxLen) - maxLen * 0.5;
      const len = minLen + rng() * (maxLen - minLen);
      const wid = Math.max(3.2, (len / aspect) * (0.76 + rng() * 0.48));
      const angle = rng() * Math.PI * 2;
      const skewA = (rng() - 0.5) * 1.4;
      const skewB = (rng() - 0.5) * 1.4;
      const notch = (rng() - 0.5) * 0.8;

      const tColor = clamp(layer.brightBias + (rng() - 0.5) * 0.42, 0, 1);
      const chipFill =
        tColor < 0.5
          ? mixRgbStr(darkRgb, midRgb, tColor * 2)
          : mixRgbStr(midRgb, lightRgb, (tColor - 0.5) * 2);

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);

      // Soft contact shadow
      if (shadowOp > 0.01) {
        ctx.save();
        ctx.translate(1.4, 2.0);
        traceWoodChipPath(ctx, len * 1.02, wid * 1.04, skewA, skewB, notch);
        ctx.fillStyle = `rgba(10, 6, 4, ${(shadowOp * layer.shadowScale).toFixed(3)})`;
        ctx.fill();
        ctx.restore();
      }

      // Wood chip body
      traceWoodChipPath(ctx, len, wid, skewA, skewB, notch);
      ctx.fillStyle = chipFill;
      ctx.fill();

      // Subtle bevel edge highlight on upper-left rim
      ctx.strokeStyle =
        li === 2
          ? mixRgbStr(lightRgb, [255, 240, 215], 0.28, 0.26)
          : mixRgbStr(darkRgb, [14, 9, 5], 0.55, 0.28);
      ctx.lineWidth = 0.85;
      ctx.stroke();

      // Longitudinal wood-fiber grain strokes
      if (grain > 0.02 && wid >= 4.2) {
        const lines = wid > 10 ? 3 : 2;
        ctx.strokeStyle = mixRgbStr(darkRgb, [18, 11, 6], 0.55, grain * 0.45);
        ctx.lineWidth = 0.7;
        for (let gIdx = 0; gIdx < lines; gIdx++) {
          const gy = ((gIdx + 1) / (lines + 1) - 0.5) * wid * 0.78;
          ctx.beginPath();
          ctx.moveTo(-len * 0.36, gy);
          ctx.lineTo(len * 0.36, gy + (rng() - 0.5) * 1.2);
          ctx.stroke();
        }
      }

      ctx.restore();
    }
  }
}

export interface TerrariumLightingOverlayStyles {
  /** GPU-composited `mix-blend-mode: multiply` ambient shade + night dim + edge vignette */
  multiplyBackground: string;
  /** GPU-composited `mix-blend-mode: screen` warm basking-lamp glow (null when lamp off) */
  screenBackground: string | null;
}

/**
 * Builds the 1-pass GPU-composited lighting CSS gradients that sit over BOTH the static
 * substrate/props canvas and the live snakes canvas (0.00 ms JS CPU per frame!).
 */
export function buildTerrariumLightingStyles(
  settings: TerrariumSettings,
  heatLampOn: boolean
): TerrariumLightingOverlayStyles {
  const lx = `${(clamp(settings.lampX, 0.05, 0.95) * 100).toFixed(1)}%`;
  const ly = `${(clamp(settings.lampY, 0.05, 0.95) * 100).toFixed(1)}%`;
  const rPct = Math.round(clamp(settings.lampRadius, 0.15, 0.95) * 115);

  const shadeRgb = hexToRgb(settings.shadeTintColor);
  const nightRgb = hexToRgb(settings.nightTintColor);
  const warmRgb = hexToRgb(settings.lampWarmColor);

  const vig = clamp(settings.vignetteStrength, 0, 0.85);
  const vigOuter = mixRgbStr([255, 255, 255], [26, 20, 14], vig);

  if (heatLampOn) {
    const shadeAmt = clamp(settings.shadeDarkness, 0, 0.8);
    // Under the basking lamp: pure white (#FFF -> 1.0x in multiply, zero darkening).
    // Away from the lamp: smoothly multiplies toward cool ambient shade!
    const midShade = mixRgbStr([255, 255, 255], shadeRgb, shadeAmt * 0.42);
    const farShade = mixRgbStr([255, 255, 255], shadeRgb, shadeAmt);
    const multiplyBackground = [
      `radial-gradient(circle at ${lx} ${ly}, rgb(255,255,255) 0%, ${midShade} ${Math.round(rPct * 0.65)}%, ${farShade} ${rPct}%, ${farShade} 100%)`,
      `radial-gradient(ellipse at 50% 50%, rgb(255,255,255) 48%, ${vigOuter} 100%)`,
    ].join(', ');

    const glow = clamp(settings.lampGlowIntensity, 0, 0.7);
    const screenBackground =
      glow > 0.005
        ? `radial-gradient(circle at ${lx} ${ly}, rgba(${warmRgb[0]},${warmRgb[1]},${warmRgb[2]},${glow.toFixed(3)}) 0%, rgba(${warmRgb[0]},${warmRgb[1]},${warmRgb[2]},${(glow * 0.38).toFixed(3)}) ${Math.round(rPct * 0.55)}%, rgba(${warmRgb[0]},${warmRgb[1]},${warmRgb[2]},0) ${rPct}%)`
        : null;

    return { multiplyBackground, screenBackground };
  }

  // Heat lamp OFF: calm moonlit/ambient dimness across the whole terrarium + snakes
  const nightAmt = clamp(settings.nightDarkness, 0, 0.85);
  const nightCol = mixRgbStr([255, 255, 255], nightRgb, nightAmt);
  const nightEdge = mixRgbStr([255, 255, 255], nightRgb, clamp(nightAmt + vig * 0.35, 0, 0.92));
  return {
    multiplyBackground: `radial-gradient(ellipse at 50% 45%, ${nightCol} 32%, ${nightEdge} 100%)`,
    screenBackground: null,
  };
}

/**
 * Pure-math procedural Granite Cobble enclosure walls rendered at a harsh ~80° canted
 * oblique perspective (4 trapezoidal wall faces meeting at 45° miter corners with
 * perspective-foreshortened running-bond ashlar/cobble courses + wall-to-floor occlusion).
 * Baked once into `staticCanvasRef` (0.00 ms/frame during animation).
 */
export function renderProceduralTerrariumWalls(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  settings: TerrariumSettings
): void {
  if (!settings.wallEnabled) return;
  const wallT = clamp(settings.wallThickness ?? 40, 0, Math.min(width, height) * 0.35);
  if (wallT <= 0.5) return;

  const innerX = wallT;
  const innerY = wallT;
  const innerW = Math.max(10, width - wallT * 2);
  const innerH = Math.max(10, height - wallT * 2);

  // 1. Performant Fake Wall-to-Floor Occlusion Shading (drawn onto the substrate side of the seam)
  const occDepth = clamp(settings.wallOcclusionDepth ?? 30, 0, Math.min(innerW, innerH) * 0.45);
  const occOp = clamp(settings.wallOcclusionOpacity ?? 0.62, 0, 0.92);
  if (occDepth > 0.5 && occOp > 0.01) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(innerX, innerY, innerW, innerH);
    ctx.clip();

    const makeWallShadowStops = (grad: CanvasGradient, scale = 1) => {
      const o = clamp(occOp * scale, 0, 0.95);
      grad.addColorStop(0, `rgba(8, 6, 4, ${(o * 0.96).toFixed(3)})`);
      grad.addColorStop(0.16, `rgba(11, 8, 5, ${(o * 0.64).toFixed(3)})`);
      grad.addColorStop(0.5, `rgba(14, 10, 6, ${(o * 0.24).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(14, 10, 6, 0)');
    };

    const topGrad = ctx.createLinearGradient(0, innerY, 0, innerY + occDepth * 1.15);
    makeWallShadowStops(topGrad, 1.08);
    ctx.fillStyle = topGrad;
    ctx.fillRect(innerX, innerY, innerW, occDepth * 1.15);

    const botGrad = ctx.createLinearGradient(0, innerY + innerH, 0, innerY + innerH - occDepth);
    makeWallShadowStops(botGrad, 0.92);
    ctx.fillStyle = botGrad;
    ctx.fillRect(innerX, innerY + innerH - occDepth, innerW, occDepth);

    const leftGrad = ctx.createLinearGradient(innerX, 0, innerX + occDepth * 1.08, 0);
    makeWallShadowStops(leftGrad, 1.04);
    ctx.fillStyle = leftGrad;
    ctx.fillRect(innerX, innerY, occDepth * 1.08, innerH);

    const rightGrad = ctx.createLinearGradient(innerX + innerW, 0, innerX + innerW - occDepth, 0);
    makeWallShadowStops(rightGrad, 0.95);
    ctx.fillStyle = rightGrad;
    ctx.fillRect(innerX + innerW - occDepth, innerY, occDepth, innerH);

    // Deep ambient-occlusion pockets in all 4 inner corners where walls meet the floor
    const cornerAoR = occDepth * 1.45;
    const corners: Array<[number, number]> = [
      [innerX, innerY],
      [innerX + innerW, innerY],
      [innerX, innerY + innerH],
      [innerX + innerW, innerY + innerH],
    ];
    for (const [cx, cy] of corners) {
      const cg = ctx.createRadialGradient(cx, cy, 2, cx, cy, cornerAoR);
      cg.addColorStop(0, `rgba(6, 4, 3, ${(occOp * 0.5).toFixed(3)})`);
      cg.addColorStop(1, 'rgba(6, 4, 3, 0)');
      ctx.fillStyle = cg;
      ctx.fillRect(cx - cornerAoR, cy - cornerAoR, cornerAoR * 2, cornerAoR * 2);
    }

    ctx.restore();
  }

  // 2. Render each of the 4 canted trapezoidal wall faces with harsh ~80° perspective foreshortening
  const rng = makeRng((settings.wallSeed || 77) + 9013);
  const darkRgb = hexToRgb(settings.wallDarkHex || '#41464C');
  const midRgb = hexToRgb(settings.wallMidHex || '#666C73');
  const lightRgb = hexToRgb(settings.wallLightHex || '#8F959C');
  const mortarHex = settings.wallMortarHex || '#1C1E22';
  const cobbleScale = clamp(settings.wallCobbleScale ?? 24, 10, 48);
  const mortarW = clamp(settings.wallMortarWidth ?? 2.0, 0.4, 5.0);
  const speckle = clamp(settings.wallSpeckleStrength ?? 0.65, 0, 1);
  const bevel = clamp(settings.wallBevelStrength ?? 0.6, 0, 1);

  interface WallFace {
    o0x: number;
    o0y: number;
    o1x: number;
    o1y: number;
    i0x: number;
    i0y: number;
    i1x: number;
    i1y: number;
    outerLen: number;
    /** Directional overhead-light shade multiplier per wall face for strong 3D box read */
    lightBias: number;
  }

  const faces: WallFace[] = [
    // Top wall (slopes down from y=0 to y=T)
    { o0x: 0, o0y: 0, o1x: width, o1y: 0, i0x: innerX, i0y: innerY, i1x: innerX + innerW, i1y: innerY, outerLen: width, lightBias: 1.06 },
    // Bottom wall (slopes up from y=H to y=H-T)
    { o0x: width, o0y: height, o1x: 0, o1y: height, i0x: innerX + innerW, i0y: innerY + innerH, i1x: innerX, i1y: innerY + innerH, outerLen: width, lightBias: 0.84 },
    // Left wall (slopes right from x=0 to x=T)
    { o0x: 0, o0y: height, o1x: 0, o1y: 0, i0x: innerX, i0y: innerY + innerH, i1x: innerX, i1y: innerY, outerLen: height, lightBias: 1.0 },
    // Right wall (slopes left from x=W to x=W-T)
    { o0x: width, o0y: 0, o1x: width, o1y: height, i0x: innerX + innerW, i0y: innerY, i1x: innerX + innerW, i1y: innerY + innerH, outerLen: height, lightBias: 0.9 },
  ];

  // Harsh ~80° grazing-angle foreshortening: upper courses (v near 0) are taller,
  // lower courses plunging into the substrate (v near 1) compress tightly!
  const foreshorten = (v: number): number => 1 - Math.pow(1 - clamp(v, 0, 1), 1.65);

  // Number of horizontal stone courses visible down the canted wall face
  const courses = Math.max(2, Math.min(7, Math.round((wallT / Math.max(10, cobbleScale)) * 2.5)));

  for (let fi = 0; fi < faces.length; fi++) {
    const face = faces[fi];

    const project = (u: number, v: number): [number, number] => {
      const t = foreshorten(v);
      const ox = face.o0x + (face.o1x - face.o0x) * u;
      const oy = face.o0y + (face.o1y - face.o0y) * u;
      const ix = face.i0x + (face.i1x - face.i0x) * u;
      const iy = face.i0y + (face.i1y - face.i0y) * u;
      return [ox + (ix - ox) * t, oy + (iy - oy) * t];
    };

    ctx.save();
    // Clip cleanly to this trapezoidal wall face (exact 45° miter corners!)
    ctx.beginPath();
    ctx.moveTo(face.o0x, face.o0y);
    ctx.lineTo(face.o1x, face.o1y);
    ctx.lineTo(face.i1x, face.i1y);
    ctx.lineTo(face.i0x, face.i0y);
    ctx.closePath();
    ctx.clip();

    // Recessed dark mortar backing
    ctx.fillStyle = mortarHex;
    ctx.fillRect(0, 0, width, height);

    const mortarV = clamp(mortarW / Math.max(8, wallT), 0.015, 0.14) * 0.5;
    const mortarU = clamp(mortarW / Math.max(40, face.outerLen), 0.0005, 0.015) * 0.5;

    // Draw running-bond interlocking Granite Cobble courses from top rim (c=0) down to floor (c=courses-1)
    for (let c = 0; c < courses; c++) {
      const v0 = c / courses + mortarV;
      const v1 = (c + 1) / courses - mortarV;
      if (v1 <= v0) continue;

      const vMid = (v0 + v1) * 0.5;
      const depthShade = 1 - foreshorten(vMid) * 0.42; // plunges smoothly into shadow toward floor
      const approxCols = Math.max(4, Math.round(face.outerLen / (cobbleScale * 1.15)));
      const avgDu = 1 / approxCols;
      // Running-bond stagger on alternating courses (matches Cobblestone gene!)
      let uCursor = (c & 1) === 1 ? -avgDu * 0.48 : -avgDu * 0.12;

      while (uCursor < 1.04) {
        const spanU = avgDu * (0.72 + rng() * 0.56);
        const u0 = uCursor + mortarU;
        const u1 = uCursor + spanU - mortarU;
        uCursor += spanU;
        if (u1 <= u0) continue;

        // Slight hand-cut stone irregularity at each of the 4 corners
        const jU = avgDu * 0.05;
        const jV = (1 / courses) * 0.055;
        const pTL = project(u0 + (rng() - 0.5) * jU, v0 + (rng() - 0.5) * jV);
        const pTR = project(u1 + (rng() - 0.5) * jU, v0 + (rng() - 0.5) * jV);
        const pBR = project(u1 + (rng() - 0.5) * jU, v1 + (rng() - 0.5) * jV);
        const pBL = project(u0 + (rng() - 0.5) * jU, v1 + (rng() - 0.5) * jV);

        // Per-stone Cobblestone/Granite value variation modulated by face angle & depth
        const tone = rng();
        const rawRgb: [number, number, number] =
          tone < 0.5
            ? [
                darkRgb[0] + (midRgb[0] - darkRgb[0]) * (tone * 2),
                darkRgb[1] + (midRgb[1] - darkRgb[1]) * (tone * 2),
                darkRgb[2] + (midRgb[2] - darkRgb[2]) * (tone * 2),
              ]
            : [
                midRgb[0] + (lightRgb[0] - midRgb[0]) * ((tone - 0.5) * 2),
                midRgb[1] + (lightRgb[1] - midRgb[1]) * ((tone - 0.5) * 2),
                midRgb[2] + (lightRgb[2] - midRgb[2]) * ((tone - 0.5) * 2),
              ];
        const shade = face.lightBias * depthShade;
        const stoneRgb: [number, number, number] = [
          clamp(Math.round(rawRgb[0] * shade), 0, 255),
          clamp(Math.round(rawRgb[1] * shade), 0, 255),
          clamp(Math.round(rawRgb[2] * shade), 0, 255),
        ];

        ctx.beginPath();
        ctx.moveTo(pTL[0], pTL[1]);
        ctx.lineTo(pTR[0], pTR[1]);
        ctx.lineTo(pBR[0], pBR[1]);
        ctx.lineTo(pBL[0], pBL[1]);
        ctx.closePath();

        // Directional stone-face gradient (catches overhead grazing light on the upper rim of each block)
        const sg = ctx.createLinearGradient(pTL[0], pTL[1], pBR[0], pBR[1]);
        sg.addColorStop(0, mixRgbStr(stoneRgb, [255, 252, 245], 0.16 * bevel));
        sg.addColorStop(0.55, `rgb(${stoneRgb[0]},${stoneRgb[1]},${stoneRgb[2]})`);
        sg.addColorStop(1, mixRgbStr(stoneRgb, [10, 11, 13], 0.34));
        ctx.fillStyle = sg;
        ctx.fill();

        // Granite mineral speckles (quartz light flecks + dark biotite flecks)
        if (speckle > 0.02) {
          const fleckCount = Math.max(2, Math.round(5 * speckle * (1 - vMid * 0.4)));
          for (let f = 0; f < fleckCount; f++) {
            const fu = u0 + rng() * (u1 - u0);
            const fv = v0 + rng() * (v1 - v0);
            const [fx, fy] = project(fu, fv);
            const fw = 0.8 + rng() * 1.4;
            const fh = 0.7 + rng() * 1.1;
            ctx.fillStyle =
              rng() > 0.45
                ? mixRgbStr(lightRgb, [242, 244, 246], 0.45, speckle * 0.42 * depthShade)
                : mixRgbStr(darkRgb, [10, 11, 13], 0.65, speckle * 0.52);
            ctx.fillRect(fx, fy, fw, fh);
          }
        }

        // Crisp upper-edge chisel highlight catching overhead light on each canted block
        if (bevel > 0.02) {
          ctx.beginPath();
          ctx.moveTo(pTL[0], pTL[1]);
          ctx.lineTo(pTR[0], pTR[1]);
          ctx.strokeStyle = mixRgbStr(lightRgb, [255, 250, 242], 0.38, bevel * 0.42 * depthShade);
          ctx.lineWidth = 1.0;
          ctx.stroke();
        }
      }
    }

    // Continuous depth gradient plunging from top rim (bright) down to substrate floor seam (dark)
    const [midTopX, midTopY] = project(0.5, 0);
    const [midBotX, midBotY] = project(0.5, 1);
    const depthGrad = ctx.createLinearGradient(midTopX, midTopY, midBotX, midBotY);
    depthGrad.addColorStop(0, `rgba(255, 250, 240, ${(0.08 * bevel).toFixed(3)})`);
    depthGrad.addColorStop(0.28, 'rgba(0, 0, 0, 0)');
    depthGrad.addColorStop(0.82, `rgba(8, 7, 6, ${(0.28 + occOp * 0.25).toFixed(3)})`);
    depthGrad.addColorStop(1, `rgba(6, 5, 4, ${(0.52 + occOp * 0.35).toFixed(3)})`);
    ctx.fillStyle = depthGrad;
    ctx.fillRect(0, 0, width, height);

    ctx.restore();
  }

  // 3. Crisp 45° Diagonal Corner Miter Seams + Inner Floor-Contact Seam + Outer Rim Cap
  ctx.save();
  // 4 diagonal miter corner creases
  const miterLines: Array<[number, number, number, number]> = [
    [0, 0, innerX, innerY],
    [width, 0, innerX + innerW, innerY],
    [0, height, innerX, innerY + innerH],
    [width, height, innerX + innerW, innerY + innerH],
  ];
  ctx.strokeStyle = 'rgba(10, 9, 8, 0.72)';
  ctx.lineWidth = 2.0;
  for (const [x0, y0, x1, y1] of miterLines) {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }

  // Tight dark contact line where the bottom of the canted walls disappears beneath the wood chips
  ctx.strokeStyle = `rgba(10, 7, 5, ${(0.55 + occOp * 0.38).toFixed(3)})`;
  ctx.lineWidth = 2.0;
  ctx.strokeRect(innerX, innerY, innerW, innerH);

  // Crisp subtle top-edge tank bezel highlight at the outer screen rim
  if (bevel > 0.02) {
    ctx.strokeStyle = `rgba(225, 228, 232, ${(bevel * 0.22).toFixed(3)})`;
    ctx.lineWidth = 2.0;
    ctx.strokeRect(1, 1, width - 2, height - 2);
  }
  ctx.restore();
}
