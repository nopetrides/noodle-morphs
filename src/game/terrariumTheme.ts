/**
 * Pure-math procedural terrarium substrate (wood chips / cypress mulch) and
 * 1-pass GPU-composited basking/ambient lighting configuration & renderer.
 * Zero bitmap or generative art assets required.
 */

export interface TerrariumSettings {
  // --- Wood Chips / Cypress Mulch Substrate ---
  soilBaseHex: string;
  chipLightHex: string;
  chipMidHex: string;
  chipDarkHex: string;
  /** Relative chip density multiplier (0.3 .. 2.2, default 1.0) */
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

  // --- Loose Nudgeable Top-Layer Chips (Zero-Physics Grass-Shader Style) ---
  /** Number of interactive top-layer surface chips (0 .. 180; 0 disables) */
  looseChipCount: number;
  /** Max outward displacement in logical px when brushed by a snake (4 .. 44) */
  loosePushDistance: number;
  /** Max rotational twist in radians when brushed (0 .. 1.5) */
  looseSpinStrength: number;
  /** Return-to-home spring speed (0 = stays settled where brushed, >0 = gently springs back) */
  looseReturnSpeed: number;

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

export const DEFAULT_TERRARIUM_SETTINGS: TerrariumSettings = {
  soilBaseHex: '#241911',
  chipLightHex: '#9C6F44',
  chipMidHex: '#6F4B2D',
  chipDarkHex: '#462E1C',
  chipDensity: 2.2,
  chipSizeMin: 10,
  chipSizeMax: 26,
  chipAspect: 2.7,
  grainStrength: 0.9,
  shadowOpacity: 0.24,
  chipSeed: 136,

  looseChipCount: 75,
  loosePushDistance: 18,
  looseSpinStrength: 0.55,
  looseReturnSpeed: 0.35,

  lampX: 0.18,
  lampY: 0.3,
  lampRadius: 0.35,
  lampWarmColor: '#FFCE80',
  lampGlowIntensity: 0.4,
  shadeDarkness: 0.28,
  shadeTintColor: '#7A88A0',
  nightDarkness: 0.46,
  nightTintColor: '#697EA8',
  vignetteStrength: 0.8,
};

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

// ============================================================================
// Loose Nudgeable Top-Layer Chips (Zero-Physics Grass-Shader Style)
// ============================================================================

export interface LooseChipExcludeEllipse {
  x: number;
  y: number;
  rx: number;
  ry: number;
}

export interface LooseChipSprite {
  canvas: HTMLCanvasElement;
  logicalW: number;
  logicalH: number;
  halfLen: number;
}

export interface LooseWoodChip {
  hx: number;
  hy: number;
  homeAngle: number;
  dx: number;
  dy: number;
  dAngle: number;
  spriteIndex: number;
  scale: number;
}

export interface LooseChipField {
  sprites: LooseChipSprite[];
  chips: LooseWoodChip[];
  width: number;
  height: number;
}

export interface LooseChipSpineSource {
  points: ReadonlyArray<{ x: number; y: number; radius: number }>;
}

const LOOSE_SPRITE_VARIANTS = 6;

function buildLooseChipSprites(settings: TerrariumSettings): LooseChipSprite[] {
  if (typeof document === 'undefined') return [];
  const rng = makeRng((settings.chipSeed || 42) + 7919);
  const darkRgb = hexToRgb(settings.chipDarkHex);
  const midRgb = hexToRgb(settings.chipMidHex);
  const lightRgb = hexToRgb(settings.chipLightHex);
  const minLen = Math.max(5, Math.min(settings.chipSizeMin, settings.chipSizeMax));
  const maxLen = Math.max(minLen + 1, Math.max(settings.chipSizeMin, settings.chipSizeMax));
  const aspect = clamp(settings.chipAspect, 1.0, 4.5);
  const grain = clamp(settings.grainStrength, 0, 1);
  const shadowOp = clamp(settings.shadowOpacity, 0, 0.9);
  const spriteDpr = 2;

  const sprites: LooseChipSprite[] = [];
  for (let i = 0; i < LOOSE_SPRITE_VARIANTS; i++) {
    const len = minLen + ((i + 0.5) / LOOSE_SPRITE_VARIANTS) * (maxLen - minLen);
    const wid = Math.max(3.6, (len / aspect) * (0.82 + rng() * 0.36));
    const skewA = (rng() - 0.5) * 1.2;
    const skewB = (rng() - 0.5) * 1.2;
    const notch = (rng() - 0.5) * 0.7;

    // Slight top-layer brightness bias so loose surface chips read crisply over the baked bed
    const tColor = clamp(0.45 + (rng() - 0.25) * 0.55, 0, 1);
    const chipFill =
      tColor < 0.5
        ? mixRgbStr(darkRgb, midRgb, tColor * 2)
        : mixRgbStr(midRgb, lightRgb, (tColor - 0.5) * 2);

    const pad = 8;
    const logicalW = Math.ceil(len + pad * 2);
    const logicalH = Math.ceil(wid + pad * 2);
    const canvas = document.createElement('canvas');
    canvas.width = logicalW * spriteDpr;
    canvas.height = logicalH * spriteDpr;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.setTransform(spriteDpr, 0, 0, spriteDpr, (logicalW * spriteDpr) * 0.5, (logicalH * spriteDpr) * 0.5);

      if (shadowOp > 0.01) {
        ctx.save();
        ctx.translate(1.5, 2.2);
        traceWoodChipPath(ctx, len * 1.03, wid * 1.05, skewA, skewB, notch);
        ctx.fillStyle = `rgba(8, 5, 3, ${(shadowOp * 1.15).toFixed(3)})`;
        ctx.fill();
        ctx.restore();
      }

      traceWoodChipPath(ctx, len, wid, skewA, skewB, notch);
      ctx.fillStyle = chipFill;
      ctx.fill();

      ctx.strokeStyle = mixRgbStr(lightRgb, [255, 240, 215], 0.3, 0.3);
      ctx.lineWidth = 0.85;
      ctx.stroke();

      if (grain > 0.02 && wid >= 4.2) {
        const lines = wid > 10 ? 3 : 2;
        ctx.strokeStyle = mixRgbStr(darkRgb, [18, 11, 6], 0.55, grain * 0.45);
        ctx.lineWidth = 0.7;
        for (let gIdx = 0; gIdx < lines; gIdx++) {
          const gy = ((gIdx + 1) / (lines + 1) - 0.5) * wid * 0.78;
          ctx.beginPath();
          ctx.moveTo(-len * 0.36, gy);
          ctx.lineTo(len * 0.36, gy + (rng() - 0.5) * 1.1);
          ctx.stroke();
        }
      }
    }

    sprites.push({ canvas, logicalW, logicalH, halfLen: len * 0.5 });
  }
  return sprites;
}

/**
 * Generates the pre-cached sprite bank + scattered loose surface chips for the terrarium.
 * Called only on resize or substrate setting change (never per frame).
 */
export function createLooseChipField(
  width: number,
  height: number,
  settings: TerrariumSettings,
  excludeEllipses: readonly LooseChipExcludeEllipse[] = []
): LooseChipField {
  const count = Math.max(0, Math.min(200, Math.round(settings.looseChipCount ?? 0)));
  if (count === 0 || width <= 0 || height <= 0) {
    return { sprites: [], chips: [], width, height };
  }

  const sprites = buildLooseChipSprites(settings);
  if (sprites.length === 0) {
    return { sprites: [], chips: [], width, height };
  }

  const rng = makeRng((settings.chipSeed || 42) + 31337);
  const chips: LooseWoodChip[] = [];
  const margin = 22;
  const maxAttempts = count * 4;

  for (let attempt = 0; attempt < maxAttempts && chips.length < count; attempt++) {
    const hx = margin + rng() * Math.max(10, width - margin * 2);
    const hy = margin + rng() * Math.max(10, height - margin * 2);

    let blocked = false;
    for (let e = 0; e < excludeEllipses.length; e++) {
      const ex = excludeEllipses[e];
      const nx = (hx - ex.x) / Math.max(1, ex.rx);
      const ny = (hy - ex.y) / Math.max(1, ex.ry);
      if (nx * nx + ny * ny < 1.06) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;

    chips.push({
      hx,
      hy,
      homeAngle: rng() * Math.PI * 2,
      dx: 0,
      dy: 0,
      dAngle: 0,
      spriteIndex: Math.floor(rng() * sprites.length),
      scale: 0.88 + rng() * 0.28,
    });
  }

  return { sprites, chips, width, height };
}

/**
 * Zero-physics grass-shader-style displacement pass: nudges loose surface chips outward
 * when a snake's spine passes over them, and optionally relaxes them back toward home.
 */
export function updateLooseChipField(
  field: LooseChipField,
  spines: readonly LooseChipSpineSource[],
  dt: number,
  settings: TerrariumSettings
): void {
  const chips = field.chips;
  if (chips.length === 0) return;

  const maxPush = clamp(settings.loosePushDistance ?? 18, 2, 64);
  const maxSpin = clamp(settings.looseSpinStrength ?? 0.55, 0, 2.0);
  const returnSpeed = clamp(settings.looseReturnSpeed ?? 0.35, 0, 6.0);
  const relax = returnSpeed > 0.001 ? Math.exp(-returnSpeed * dt) : 1;
  const pushLerp = 1 - Math.exp(-14 * dt);

  // Build quick per-snake AABBs so chips far from a snake skip spine checks in 1 branch
  const pad = maxPush + 28;
  const boxes: Array<{ minX: number; maxX: number; minY: number; maxY: number; spine: LooseChipSpineSource }> = [];
  for (let s = 0; s < spines.length; s++) {
    const pts = spines[s].points;
    if (pts.length === 0) continue;
    let minX = pts[0].x;
    let maxX = pts[0].x;
    let minY = pts[0].y;
    let maxY = pts[0].y;
    for (let p = 2; p < pts.length; p += 2) {
      const pt = pts[p];
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
    boxes.push({
      minX: minX - pad,
      maxX: maxX + pad,
      minY: minY - pad,
      maxY: maxY + pad,
      spine: spines[s],
    });
  }

  for (let i = 0; i < chips.length; i++) {
    const chip = chips[i];
    const cx = chip.hx + chip.dx;
    const cy = chip.hy + chip.dy;
    const halfLen = (field.sprites[chip.spriteIndex]?.halfLen ?? 10) * chip.scale;

    let pushX = 0;
    let pushY = 0;
    let spinDelta = 0;
    let touched = false;

    for (let b = 0; b < boxes.length; b++) {
      const box = boxes[b];
      if (cx < box.minX || cx > box.maxX || cy < box.minY || cy > box.maxY) continue;
      const pts = box.spine.points;
      for (let p = 0; p < pts.length; p += 2) {
        const pt = pts[p];
        const reach = pt.radius + halfLen * 0.7 + 7;
        const vx = cx - pt.x;
        const vy = cy - pt.y;
        const d2 = vx * vx + vy * vy;
        if (d2 < reach * reach) {
          const dist = Math.sqrt(d2) || 0.001;
          const overlap = (reach - dist) / reach;
          const nx = vx / dist;
          const ny = vy / dist;
          pushX += nx * overlap * maxPush * 1.15;
          pushY += ny * overlap * maxPush * 1.15;
          // Twist direction depends on which flank of the chip was grazed
          const cross = nx * Math.sin(chip.homeAngle) - ny * Math.cos(chip.homeAngle);
          spinDelta += cross * overlap * maxSpin;
          touched = true;
        }
      }
    }

    if (touched) {
      let targetDx = chip.dx + pushX * pushLerp;
      let targetDy = chip.dy + pushY * pushLerp;
      const mag = Math.hypot(targetDx, targetDy);
      if (mag > maxPush) {
        const s = maxPush / mag;
        targetDx *= s;
        targetDy *= s;
      }
      chip.dx = targetDx;
      chip.dy = targetDy;
      chip.dAngle = clamp(chip.dAngle + spinDelta * pushLerp, -maxSpin, maxSpin);
    } else if (relax < 1) {
      chip.dx *= relax;
      chip.dy *= relax;
      chip.dAngle *= relax;
      if (Math.abs(chip.dx) < 0.05) chip.dx = 0;
      if (Math.abs(chip.dy) < 0.05) chip.dy = 0;
      if (Math.abs(chip.dAngle) < 0.004) chip.dAngle = 0;
    }
  }
}

/**
 * Playful radial nudge when the user taps the substrate.
 */
export function nudgeLooseChipsAtPoint(
  field: LooseChipField,
  x: number,
  y: number,
  settings: TerrariumSettings
): void {
  const maxPush = clamp(settings.loosePushDistance ?? 18, 2, 64);
  const maxSpin = clamp(settings.looseSpinStrength ?? 0.55, 0, 2.0);
  const reach = 42 + maxPush;
  const reach2 = reach * reach;
  for (let i = 0; i < field.chips.length; i++) {
    const chip = field.chips[i];
    const cx = chip.hx + chip.dx;
    const cy = chip.hy + chip.dy;
    const vx = cx - x;
    const vy = cy - y;
    const d2 = vx * vx + vy * vy;
    if (d2 > reach2) continue;
    const dist = Math.sqrt(d2) || 0.001;
    const falloff = (reach - dist) / reach;
    let nextDx = chip.dx + (vx / dist) * falloff * maxPush * 0.7;
    let nextDy = chip.dy + (vy / dist) * falloff * maxPush * 0.7;
    const mag = Math.hypot(nextDx, nextDy);
    if (mag > maxPush) {
      nextDx = (nextDx / mag) * maxPush;
      nextDy = (nextDy / mag) * maxPush;
    }
    chip.dx = nextDx;
    chip.dy = nextDy;
    const cross = (vx / dist) * Math.sin(chip.homeAngle) - (vy / dist) * Math.cos(chip.homeAngle);
    chip.dAngle = clamp(chip.dAngle + cross * falloff * maxSpin * 0.7, -maxSpin, maxSpin);
  }
}

/**
 * Draws all loose surface chips from the pre-cached sprite bank (single drawImage per chip).
 */
export function renderLooseChipField(
  ctx: CanvasRenderingContext2D,
  field: LooseChipField
): void {
  const { chips, sprites } = field;
  if (chips.length === 0 || sprites.length === 0) return;

  for (let i = 0; i < chips.length; i++) {
    const chip = chips[i];
    const sprite = sprites[chip.spriteIndex];
    if (!sprite) continue;
    ctx.save();
    ctx.translate(chip.hx + chip.dx, chip.hy + chip.dy);
    ctx.rotate(chip.homeAngle + chip.dAngle);
    const w = sprite.logicalW * chip.scale;
    const h = sprite.logicalH * chip.scale;
    ctx.drawImage(sprite.canvas, -w * 0.5, -h * 0.5, w, h);
    ctx.restore();
  }
}
