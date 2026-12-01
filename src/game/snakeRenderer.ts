import { resolveSkinSpecForPhenotype } from './genetics';
import { getScaledSkinDimensions } from './renderSettings';
import { type CachedSkinEntry, globalSkinCache } from './skinCache';
import { getRegisteredGrayscaleMap } from './skinField';
import { getDerivedSnakeAnatomyMetrics } from './snakeAnatomyConfig';
import { computeOutlineGeometry } from './spine';
import type {
  SkinDebugStage,
  SkinPhenotypeSpec,
  SnakePhenotype,
  SnakeSpine,
} from './types';

function traceSmoothClosedLoop(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ x: number; y: number }>
): void {
  if (pts.length < 3) return;
  const n = pts.length;
  const firstMidX = (pts[n - 1].x + pts[0].x) * 0.5;
  const firstMidY = (pts[n - 1].y + pts[0].y) * 0.5;
  ctx.beginPath();
  ctx.moveTo(firstMidX, firstMidY);
  for (let i = 0; i < n; i++) {
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    ctx.quadraticCurveTo(curr.x, curr.y, (curr.x + next.x) * 0.5, (curr.y + next.y) * 0.5);
  }
  ctx.closePath();
}

function buildBodyLoop(spine: SnakeSpine): Array<{ x: number; y: number }> {
  const { left, right, headCap, tailCap } = computeOutlineGeometry(spine);
  const loop: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < left.length; i++) loop.push(left[i]);
  for (let i = 0; i < tailCap.length; i++) loop.push(tailCap[i]);
  for (let i = right.length - 1; i >= 0; i--) loop.push(right[i]);
  for (let i = 0; i < headCap.length; i++) loop.push(headCap[i]);
  return loop;
}

export interface UVRibbonVertex {
  x: number;
  y: number;
  u: number;
  v: number;
}

export interface UVRibbonMesh {
  left: UVRibbonVertex[];
  right: UVRibbonVertex[];
}

/**
 * Builds persistent rest-space UV coordinates mapped to current world-space spine geometry.
 * - Longitudinal U stays permanently attached to each spine cross-section (0 = snout tip, 1 = tail tip).
 * - Transverse V maps left edge (v = 0) to right edge (v = 1).
 * - Inner-bend anti-folding clamps sharp turn inversions so inner skin compresses cleanly while outer skin stretches!
 */
export function buildSpineUVRibbon(spine: SnakeSpine): UVRibbonMesh {
  const pts = spine.points;
  const n = pts.length;
  const left: UVRibbonVertex[] = [];
  const right: UVRibbonVertex[] = [];
  if (n < 2) return { left, right };

  // Extend slightly past snout and tail so rounded caps inside the silhouette clip are seamlessly textured
  const snout = pts[0];
  const snoutPad = snout.radius * 1.25;
  const snoutNx = -Math.sin(snout.angle);
  const snoutNy = Math.cos(snout.angle);
  const snoutTipX = snout.x + Math.cos(snout.angle) * snoutPad;
  const snoutTipY = snout.y + Math.sin(snout.angle) * snoutPad;
  const snoutHalfW = snout.radius * 0.92;
  left.push({ x: snoutTipX + snoutNx * snoutHalfW, y: snoutTipY + snoutNy * snoutHalfW, u: 0, v: 0 });
  right.push({ x: snoutTipX - snoutNx * snoutHalfW, y: snoutTipY - snoutNy * snoutHalfW, u: 0, v: 1 });

  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const nx = -Math.sin(p.angle);
    const ny = Math.cos(p.angle);
    // Slight over-expansion (+6%) ensures quadratic silhouette edges are always 100% covered inside clip
    const r = p.radius * 1.06;
    const u = 0.03 + (i / (n - 1)) * 0.94;
    left.push({ x: p.x + nx * r, y: p.y + ny * r, u, v: 0 });
    right.push({ x: p.x - nx * r, y: p.y - ny * r, u, v: 1 });
  }

  const tail = pts[n - 1];
  const tailPad = tail.radius * 1.25;
  const tailNx = -Math.sin(tail.angle);
  const tailNy = Math.cos(tail.angle);
  const tailTipX = tail.x - Math.cos(tail.angle) * tailPad;
  const tailTipY = tail.y - Math.sin(tail.angle) * tailPad;
  const tailHalfW = tail.radius * 0.72;
  left.push({ x: tailTipX + tailNx * tailHalfW, y: tailTipY + tailNy * tailHalfW, u: 1, v: 0 });
  right.push({ x: tailTipX - tailNx * tailHalfW, y: tailTipY - tailNy * tailHalfW, u: 1, v: 1 });

  // Tight-turn anti-folding guard: prevent inner-curve edge vertices from crossing backward over their previous node
  for (let i = 1; i < left.length - 1; i++) {
    const prevMidX = (left[i - 1].x + right[i - 1].x) * 0.5;
    const prevMidY = (left[i - 1].y + right[i - 1].y) * 0.5;
    const currMidX = (left[i].x + right[i].x) * 0.5;
    const currMidY = (left[i].y + right[i].y) * 0.5;
    const dirX = currMidX - prevMidX;
    const dirY = currMidY - prevMidY;

    const lDot = (left[i].x - left[i - 1].x) * dirX + (left[i].y - left[i - 1].y) * dirY;
    if (lDot < 0) {
      left[i].x = left[i - 1].x * 0.55 + left[i].x * 0.45;
      left[i].y = left[i - 1].y * 0.55 + left[i].y * 0.45;
    }

    const rDot = (right[i].x - right[i - 1].x) * dirX + (right[i].y - right[i - 1].y) * dirY;
    if (rDot < 0) {
      right[i].x = right[i - 1].x * 0.55 + right[i].x * 0.45;
      right[i].y = right[i - 1].y * 0.55 + right[i].y * 0.45;
    }
  }

  return { left, right };
}

/**
 * Draws a single affine-mapped textured triangle in Canvas2D.
 * Inflates the clip triangle outward from its centroid by `seamBleed` pixels while keeping
 * the exact UV matrix uninflated, eliminating anti-aliased subpixel hairline seams cleanly.
 */
function drawAffineTexturedTriangle(
  ctx: CanvasRenderingContext2D,
  img: HTMLCanvasElement,
  dx0: number,
  dy0: number,
  dx1: number,
  dy1: number,
  dx2: number,
  dy2: number,
  sx0: number,
  sy0: number,
  sx1: number,
  sy1: number,
  sx2: number,
  sy2: number
): void {
  const denom = sx0 * (sy1 - sy2) - sy0 * (sx1 - sx2) + (sx1 * sy2 - sy1 * sx2);
  if (Math.abs(denom) < 1e-5) return;

  // Reject degenerate or inverted screen triangles cleanly
  const screenArea2 = (dx1 - dx0) * (dy2 - dy0) - (dy1 - dy0) * (dx2 - dx0);
  if (Math.abs(screenArea2) < 0.05) return;

  const invDenom = 1 / denom;
  const a = (dx0 * (sy1 - sy2) + dx1 * (sy2 - sy0) + dx2 * (sy0 - sy1)) * invDenom;
  const b = (dy0 * (sy1 - sy2) + dy1 * (sy2 - sy0) + dy2 * (sy0 - sy1)) * invDenom;
  const c = (dx0 * (sx2 - sx1) + dx1 * (sx0 - sx2) + dx2 * (sx1 - sx0)) * invDenom;
  const d = (dy0 * (sx2 - sx1) + dy1 * (sx0 - sx2) + dy2 * (sx1 - sx0)) * invDenom;
  const e =
    (dx0 * (sx1 * sy2 - sx2 * sy1) +
      dx1 * (sx2 * sy0 - sx0 * sy2) +
      dx2 * (sx0 * sy1 - sx1 * sy0)) *
    invDenom;
  const f =
    (dy0 * (sx1 * sy2 - sx2 * sy1) +
      dy1 * (sx2 * sy0 - sx0 * sy2) +
      dy2 * (sx0 * sy1 - sx1 * sy0)) *
    invDenom;

  // Slight outward clip inflation (~0.65px) prevents subpixel gaps between neighboring triangles
  // (scalar math inlined to avoid per-triangle closure & array GC churn in hot render loops)
  const cx = (dx0 + dx1 + dx2) / 3;
  const cy = (dy0 + dy1 + dy2) / 3;
  const seamBleed = 0.65;

  let vx = dx0 - cx;
  let vy = dy0 - cy;
  let len = Math.hypot(vx, vy);
  const p0x = len < 1e-4 ? dx0 : dx0 + (vx / len) * seamBleed;
  const p0y = len < 1e-4 ? dy0 : dy0 + (vy / len) * seamBleed;

  vx = dx1 - cx;
  vy = dy1 - cy;
  len = Math.hypot(vx, vy);
  const p1x = len < 1e-4 ? dx1 : dx1 + (vx / len) * seamBleed;
  const p1y = len < 1e-4 ? dy1 : dy1 + (vy / len) * seamBleed;

  vx = dx2 - cx;
  vy = dy2 - cy;
  len = Math.hypot(vx, vy);
  const p2x = len < 1e-4 ? dx2 : dx2 + (vx / len) * seamBleed;
  const p2y = len < 1e-4 ? dy2 : dy2 + (vy / len) * seamBleed;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(p0x, p0y);
  ctx.lineTo(p1x, p1y);
  ctx.lineTo(p2x, p2y);
  ctx.closePath();
  ctx.clip();
  ctx.transform(a, b, c, d, e, f);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
}

// Reusable scratch canvas + cached opaque-alpha skin copies for seam-free translucent compositing
let translucentScratchCanvas: HTMLCanvasElement | null = null;
const opaqueSkinCanvasCache = new WeakMap<CachedSkinEntry, HTMLCanvasElement>();

function getOpaqueSkinCanvas(entry: CachedSkinEntry): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const hit = opaqueSkinCanvasCache.get(entry);
  if (hit && hit.width === entry.width && hit.height === entry.height) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = entry.width;
  canvas.height = entry.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const imgData = ctx.createImageData(entry.width, entry.height);
  const src = entry.pixels;
  const dst = imgData.data;
  for (let i = 0; i < src.length; i += 4) {
    dst[i] = src[i];
    dst[i + 1] = src[i + 1];
    dst[i + 2] = src[i + 2];
    dst[i + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);
  opaqueSkinCanvasCache.set(entry, canvas);
  return canvas;
}

function getTranslucentScratchCanvas(w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (!translucentScratchCanvas) {
    translucentScratchCanvas = document.createElement('canvas');
  }
  const cw = Math.max(1, Math.ceil(w));
  const ch = Math.max(1, Math.ceil(h));
  if (translucentScratchCanvas.width < cw) translucentScratchCanvas.width = Math.min(2048, Math.max(cw, 256));
  if (translucentScratchCanvas.height < ch) translucentScratchCanvas.height = Math.min(2048, Math.max(ch, 256));
  return translucentScratchCanvas;
}

const BELLY_HALF_ARC = Math.asin(0.76); // ~49.5 deg cylindrical half-width of the ventral scute ribbon

/**
 * Computes local roll progress [0..1] along the snake's spine (u = 0 snout -> 1 tail)
 * with a gentle head-to-tail wave lag. Sinusoidal cylindrical projection provides natural
 * 3D ease-in/out without double-easing.
 */
function sampleLocalBellyRoll(bellyRoll: number, u: number): number {
  if (bellyRoll <= 0.001) return 0;
  if (bellyRoll >= 0.999) return 1;
  return Math.max(0, Math.min(1, bellyRoll * 1.16 - u * 0.16));
}

/**
 * Projects the ventral belly ribbon's leading & trailing flank edges onto [-1, +1]
 * as a cylinder rotates by theta = t * PI (belly emerging from +rollDir flank).
 */
function projectBellyCylinderEdges(t: number, rollDir: -1 | 1): { lead: number; trail: number } {
  const theta = t * Math.PI;
  const halfPi = Math.PI * 0.5;
  const leadAngle = Math.max(-halfPi, Math.min(halfPi, Math.PI - BELLY_HALF_ARC - theta));
  const trailAngle = Math.max(-halfPi, Math.min(halfPi, Math.PI + BELLY_HALF_ARC - theta));
  return {
    lead: rollDir * Math.sin(leadAngle),
    trail: rollDir * Math.sin(trailAngle),
  };
}

/**
 * Warps a cached (u, v) synthesized skin texture onto the deformed spine triangle strip.
 * Markings & scales naturally compress on the inner bend and stretch along the outer bend!
 * When `bellyRoll > 0`, the dorsal texture smoothly slides laterally away from the incoming belly flank.
 */
function renderUVWarpedSkinRibbon(
  ctx: CanvasRenderingContext2D,
  spine: SnakeSpine,
  skinCanvas: HTMLCanvasElement,
  bellyRoll = 0,
  rollDir: -1 | 1 = 1
): void {
  const { left, right } = buildSpineUVRibbon(spine);
  if (left.length < 2) return;

  const texW = skinCanvas.width;
  const texH = skinCanvas.height;
  const hasRoll = bellyRoll > 0.001 && bellyRoll < 0.999;

  // Draw tail-to-head so anterior neck and inner coils naturally layer over outer/posterior coils when balled or compacted
  for (let i = left.length - 2; i >= 0; i--) {
    const l0 = left[i];
    const r0 = right[i];
    const l1 = left[i + 1];
    const r1 = right[i + 1];

    let l0x = l0.x;
    let l0y = l0.y;
    let r0x = r0.x;
    let r0y = r0.y;
    let l1x = l1.x;
    let l1y = l1.y;
    let r1x = r1.x;
    let r1y = r1.y;

    if (hasRoll) {
      // Because (right - left) points along -normal, +rollDir * (right - left) slides dorsal markings
      // AWAY from the +rollDir flank where the belly is emerging!
      const t0 = sampleLocalBellyRoll(bellyRoll, l0.u);
      const t1 = sampleLocalBellyRoll(bellyRoll, l1.u);
      const shift0 = rollDir * Math.sin(t0 * Math.PI * 0.5) * 0.55;
      const shift1 = rollDir * Math.sin(t1 * Math.PI * 0.5) * 0.55;
      const dx0 = (r0.x - l0.x) * shift0;
      const dy0 = (r0.y - l0.y) * shift0;
      const dx1 = (r1.x - l1.x) * shift1;
      const dy1 = (r1.y - l1.y) * shift1;
      l0x += dx0;
      l0y += dy0;
      r0x += dx0;
      r0y += dy0;
      l1x += dx1;
      l1y += dy1;
      r1x += dx1;
      r1y += dy1;
    }

    const u0 = l0.u * (texW - 1);
    const u1 = l1.u * (texW - 1);
    const vLeft = 0.5;
    const vRight = texH - 1.5;

    // Triangle 1: (L0, R0, L1)
    drawAffineTexturedTriangle(
      ctx,
      skinCanvas,
      l0x,
      l0y,
      r0x,
      r0y,
      l1x,
      l1y,
      u0,
      vLeft,
      u0,
      vRight,
      u1,
      vLeft
    );

    // Triangle 2: (R0, R1, L1)
    drawAffineTexturedTriangle(
      ctx,
      skinCanvas,
      r0x,
      r0y,
      r1x,
      r1y,
      l1x,
      l1y,
      u0,
      vRight,
      u1,
      vRight,
      u1,
      vLeft
    );
  }
}

export interface RenderSnakeOptions {
  selected?: boolean;
  showShadow?: boolean;
  showNameTag?: boolean;
  name?: string;
  lightAngle?: number;
  highlightPulse?: number;
  /** Optional debug view stage ('final' | 'raw_field' | 'pigment_mask' | 'scale_map') */
  debugStage?: SkinDebugStage;
  /** Optional live skin-spec override for Developer Skin Field Debugger calibration */
  skinSpecOverride?: SkinPhenotypeSpec;
  /** Optional explicit seed override */
  seedOverride?: number;
  /** Optional pre-synthesized skin buffer (e.g., from Web Worker) to skip synchronous synthesis */
  cachedSkinOverride?: CachedSkinEntry;
  /** Optional quality scale factor in [0.5, 1.0] for skin texture resolution */
  skinScale?: number;
  /** When true, always synthesizes the full high-res skin texture (used for zoomed preview inspection) */
  forceHighResSkin?: boolean;
  /**
   * When true, renders full ventral belly scutes & chin shields (shorthand for `bellyRoll = 1`).
   */
  renderBellyUp?: boolean;
  /**
   * Continuous cylindrical roll progress in [0, 1]: 0 = dorsal-up, 1 = belly-up.
   * Mid-values smoothly slide the belly ribbon & chin shields in from `bellyRollDir` while
   * the dorsal pattern slides off the opposite flank.
   */
  bellyRoll?: number;
  /** Which flank the belly rolls in from (-1 or +1; default +1) */
  bellyRollDir?: -1 | 1;
}

/**
 * Renders a procedurally animated Ball Python using:
 * 1) Persistent UV coordinates mapped onto the deformed spine triangle strip,
 * 2) Bounded LRU-cached composable scalar-field skin synthesis,
 * 3) Optional belly-up ventral scute mode for Spider rest naps, and crisp anatomical head details.
 */
export function renderProceduralSnake(
  ctx: CanvasRenderingContext2D,
  spine: SnakeSpine,
  phenotype: SnakePhenotype,
  opts: RenderSnakeOptions = {}
): void {
  const pts = spine.points;
  if (pts.length < 4) return;

  const {
    selected = false,
    showShadow = true,
    showNameTag = false,
    name = '',
    lightAngle = Math.PI * 0.25,
    highlightPulse = 0,
    debugStage = 'final',
    skinSpecOverride,
    seedOverride,
    cachedSkinOverride,
    skinScale = 1,
    forceHighResSkin = false,
    renderBellyUp = false,
    bellyRoll,
    bellyRollDir = 1,
  } = opts;

  const { palette } = phenotype;
  const effectiveRoll = Math.max(0, Math.min(1, bellyRoll ?? (renderBellyUp ? 1 : 0)));
  const isUpsideDown = effectiveRoll >= 0.5;
  const loop = buildBodyLoop(spine);
  const spec = skinSpecOverride ?? resolveSkinSpecForPhenotype(phenotype);
  const seed = seedOverride ?? phenotype.patternRule.variationSeed;

  // Resolution scaling derived from active anatomy config, scaled cleanly by Render Quality preset when <1.0
  const anatomy = getDerivedSnakeAnatomyMetrics();
  const useHighRes = forceHighResSkin || spine.baseRadius >= 11;
  const baseW = useHighRes ? anatomy.highResSkinWidth : anatomy.miniSkinWidth;
  const baseH = useHighRes ? 64 : 48;
  const { width: texW, height: texH } =
    skinScale < 0.99 ? getScaledSkinDimensions(baseW, baseH, skinScale) : { width: baseW, height: baseH };
  const cachedSkin =
    cachedSkinOverride ??
    globalSkinCache.getOrSynthesize(spec, palette, seed, texW, texH, debugStage);
  const skinCanvas = globalSkinCache.ensureEntryCanvas(cachedSkin);

  ctx.save();

  const bodyOpacity = debugStage === 'final' ? (palette.bodyOpacity ?? 1) : 1;
  const isTranslucent = bodyOpacity < 0.99;

  // 1. Soft grounded contact shadow (lighter gossamer shadow for translucent Air / Glass / Diamond snakes,
  //    plus elevated offset shadow under the lifted neck & head during periscoping)
  if (showShadow) {
    const elev = Math.max(0, Math.min(1, spine.headElevation ?? 0));
    const shadowAlpha = 0.34 * (0.22 + 0.78 * bodyOpacity);
    ctx.save();
    ctx.translate(Math.cos(lightAngle) * 5, Math.sin(lightAngle) * 6);
    ctx.fillStyle = `rgba(12, 9, 6, ${shadowAlpha.toFixed(3)})`;
    traceSmoothClosedLoop(ctx, loop);
    ctx.fill();
    if (elev < 0.05) {
      traceSculptedHeadAtSpine(ctx, spine);
      ctx.fill();
    }
    ctx.restore();

    if (elev >= 0.05) {
      // Lifted head & anterior neck cast a softer, further-offset shadow on the substrate below
      const lx = Math.cos(lightAngle);
      const ly = Math.sin(lightAngle);
      const elevAlpha = shadowAlpha * (1 - elev * 0.32);
      ctx.save();
      ctx.translate(lx * (5 + elev * 10), ly * (6 + elev * 11));
      ctx.fillStyle = `rgba(12, 9, 6, ${elevAlpha.toFixed(3)})`;
      traceSculptedHeadAtSpine(ctx, spine);
      ctx.fill();
      ctx.restore();
    }
  }

  // 2. Selection glow ring (clean warm brass outline around both body and sculpted head)
  if (selected || highlightPulse > 0.01) {
    ctx.save();
    ctx.strokeStyle = selected
      ? 'rgba(244, 211, 134, 0.88)'
      : `rgba(248, 224, 152, ${Math.min(0.85, highlightPulse * 0.85)})`;
    ctx.lineWidth = selected ? 5 : 4;
    traceSmoothClosedLoop(ctx, loop);
    ctx.stroke();
    traceOpenSculptedHeadAtSpine(ctx, spine);
    ctx.stroke();
    ctx.restore();
  }

  // 3. Tongue flick
  if (spine.tongueActive > 0) {
    drawTongue(ctx, spine, isUpsideDown);
  }

  // 4. Base silhouette fill + clipped UV-warped deformable skin ribbon
  //    For translucent morphs (Air, Glass, Diamond, Frost, Gems), skip opaque base fill so the
  //    per-pixel alpha UV skin lets the terrarium moss & substrate shine right through!
  ctx.save();
  traceSmoothClosedLoop(ctx, loop);
  if (!isTranslucent) {
    ctx.fillStyle = isUpsideDown && debugStage === 'final' ? palette.belly : palette.base;
    ctx.fill();
  } else {
    ctx.save();
    ctx.globalAlpha = bodyOpacity * 0.22;
    ctx.fillStyle = isUpsideDown ? palette.belly : palette.base;
    ctx.fill();
    ctx.restore();
  }
  ctx.clip();

  if (skinCanvas) {
    if (isTranslucent) {
      // Render the triangle mesh at full alpha=255 onto a reusable offscreen buffer using an
      // opaque-alpha skin copy (so 0.65px triangle overlap is 100% invisible), then composite ONCE
      // onto the main canvas at bodyOpacity — eliminating all visible mesh triangle seam lines!
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < loop.length; i++) {
        const pt = loop[i];
        if (pt.x < minX) minX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y > maxY) maxY = pt.y;
      }
      const pad = 4;
      const ox = Math.floor(minX - pad);
      const oy = Math.floor(minY - pad);
      const bw = Math.ceil(maxX - minX + pad * 2);
      const bh = Math.ceil(maxY - minY + pad * 2);
      const scratch = getTranslucentScratchCanvas(bw, bh);
      const opaqueSkin = getOpaqueSkinCanvas(cachedSkin);
      const sctx = scratch?.getContext('2d');
      if (scratch && opaqueSkin && sctx && bw > 0 && bh > 0 && bw <= scratch.width && bh <= scratch.height) {
        sctx.save();
        sctx.setTransform(1, 0, 0, 1, 0, 0);
        sctx.clearRect(0, 0, bw, bh);
        sctx.translate(-ox, -oy);
        sctx.globalCompositeOperation = 'source-over';
        renderUVWarpedSkinRibbon(sctx, spine, opaqueSkin, effectiveRoll, bellyRollDir);
        sctx.restore();
        ctx.save();
        ctx.globalAlpha = bodyOpacity;
        ctx.drawImage(scratch, 0, 0, bw, bh, ox, oy, bw, bh);
        ctx.restore();
      } else {
        renderUVWarpedSkinRibbon(ctx, spine, skinCanvas, effectiveRoll, bellyRollDir);
      }
    } else {
      // Always draw the UV-warped skin first (sliding laterally during a cylindrical belly roll)
      renderUVWarpedSkinRibbon(ctx, spine, skinCanvas, effectiveRoll, bellyRollDir);
    }
  }

  if (effectiveRoll > 0.001 && debugStage === 'final') {
    ctx.save();
    if (isTranslucent) ctx.globalAlpha = Math.max(0.45, bodyOpacity);
    renderUpsideDownBelly(ctx, spine, phenotype, effectiveRoll, bellyRollDir);
    ctx.restore();
  }

  if (debugStage === 'final') {
    renderDorsalSheen(ctx, spine, isUpsideDown, palette.isLeucistic || isTranslucent);
  }
  ctx.restore();

  // 5. Crisp anatomical outline (gossamer rim on Air / Glass so silhouette stays readable yet airy)
  ctx.save();
  if (isTranslucent) ctx.globalAlpha = Math.max(0.42, bodyOpacity * 0.85);
  traceSmoothClosedLoop(ctx, loop);
  ctx.strokeStyle = palette.outline;
  ctx.lineWidth = Math.max(1.3, spine.baseRadius * 0.12);
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();

  // 6. Head details (eyes, nostrils, crown blush/eyestripes — kept minimal during field debug inspection)
  renderHeadDetails(ctx, spine, phenotype, debugStage, effectiveRoll, bellyRollDir);

  // 7. Optional subtle name caption when selected/hovered
  if (showNameTag && name) {
    const head = pts[1] ?? pts[0];
    ctx.save();
    ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
    const textW = ctx.measureText(name).width;
    const tagX = head.x;
    const tagY = head.y - spine.baseRadius - 14;
    ctx.fillStyle = 'rgba(26, 22, 18, 0.88)';
    ctx.beginPath();
    ctx.roundRect(tagX - textW * 0.5 - 8, tagY - 11, textW + 16, 20, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(232, 198, 134, 0.45)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#F5EFE4';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, tagX, tagY - 1);
    ctx.restore();
  }

  ctx.restore();
}

// --- Sculpted V3 ("Natural-Cute") Rigid Ball Python Skull Geometry ---

const V3_HEAD_LENGTH_RATIO = 1.64;
const V3_HEAD_STATIONS: ReadonlyArray<readonly [number, number]> = [
  [0.0, 0.5], // neck base (crisp skull-to-neck pinch)
  [0.1, 0.83], // rear skull widens
  [0.23, 1.0], // widest muscular jaw cheeks
  [0.39, 0.9], // cheeks taper forward
  [0.51, 0.7], // pre-orbital narrowing
  [0.59, 0.64], // orbital eye socket shelf
  [0.71, 0.59], // snout bridge extends
  [0.83, 0.57], // rounded labial heat-pit cushion ("puppy snout")
  [0.93, 0.47], // nostril rounding
  [0.98, 0.28], // blunt rostral curve
  [1.0, 0.0], // soft rostral tip
];

function sampleHeadHalfWidth(s: number): number {
  const c = Math.max(0, Math.min(1, s));
  for (let i = 1; i < V3_HEAD_STATIONS.length; i++) {
    if (c <= V3_HEAD_STATIONS[i][0]) {
      const [s0, w0] = V3_HEAD_STATIONS[i - 1];
      const [s1, w1] = V3_HEAD_STATIONS[i];
      const u = (c - s0) / Math.max(1e-5, s1 - s0);
      return w0 + (w1 - w0) * (u * u * (3 - 2 * u));
    }
  }
  return 0;
}

function getHeadFrame(spine: SnakeSpine): {
  baseX: number;
  baseY: number;
  angle: number;
  maxHalfW: number;
  headLen: number;
} | null {
  const head = spine.points[1] ?? spine.points[0];
  if (!head) return null;
  const elev = Math.max(0, Math.min(1, spine.headElevation ?? 0));
  const perspectiveBoost = 1 + elev * 0.065;
  const maxHalfW = Math.max(3.2, spine.baseRadius * 0.62 * perspectiveBoost);
  const headLen = maxHalfW * 2 * V3_HEAD_LENGTH_RATIO;
  const backShift = spine.segmentLength * 0.18;
  return {
    baseX: head.x - Math.cos(head.angle) * backShift,
    baseY: head.y - Math.sin(head.angle) * backShift,
    angle: head.angle,
    maxHalfW,
    headLen,
  };
}

function colorWithAlpha(color: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  if (color.startsWith('#')) {
    const clean = color.slice(1);
    const full =
      clean.length === 3
        ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
        : clean;
    const n = parseInt(full, 16);
    if (!Number.isNaN(n)) {
      const r = (n >> 16) & 255;
      const g = (n >> 8) & 255;
      const b = n & 255;
      return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
    }
  }
  const rgbMatch = color.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
  if (rgbMatch) {
    return `rgba(${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}, ${a.toFixed(3)})`;
  }
  return color;
}

function buildLocalHeadSidePoints(
  maxHalfW: number,
  headLen: number,
  startS = 0
): { left: Array<{ x: number; y: number }>; right: Array<{ x: number; y: number }>; tip: { x: number; y: number } } {
  const left: Array<{ x: number; y: number }> = [];
  const right: Array<{ x: number; y: number }> = [];
  const steps = 22;
  for (let i = 0; i <= steps; i++) {
    const s = startS + (1 - startS) * (i / steps);
    const x = s * headLen;
    const baseW = sampleHeadHalfWidth(s) * maxHalfW;
    // Subtle scalloped labial heat-pit rim along snout sides (s = 0.72..0.92)
    const pitRipple =
      s > 0.72 && s < 0.92
        ? Math.sin(((s - 0.72) / 0.2) * Math.PI * 4) * maxHalfW * 0.017
        : 0;
    const y = baseW + pitRipple;
    if (i < steps) {
      left.push({ x, y: -y });
      right.push({ x, y });
    }
  }
  return { left, right, tip: { x: headLen + maxHalfW * 0.01, y: 0 } };
}

function buildLocalHeadContour(maxHalfW: number, headLen: number): Array<{ x: number; y: number }> {
  const { left, right, tip } = buildLocalHeadSidePoints(maxHalfW, headLen, 0);
  const neckW = sampleHeadHalfWidth(0) * maxHalfW;
  const contour: Array<{ x: number; y: number }> = [
    { x: -headLen * 0.08, y: -neckW * 0.94 },
    ...left,
    tip,
  ];
  for (let i = right.length - 1; i >= 0; i--) {
    contour.push(right[i]);
  }
  contour.push({ x: -headLen * 0.08, y: neckW * 0.94 });
  return contour;
}

/**
 * Traces ONLY the open-back cheek -> snout -> cheek rim starting at s = 0.04 so no
 * hard outline bar is ever drawn across the back of the neck.
 */
function traceOpenHeadOutline(
  ctx: CanvasRenderingContext2D,
  maxHalfW: number,
  headLen: number
): void {
  const { left, right, tip } = buildLocalHeadSidePoints(maxHalfW, headLen, 0.04);
  const pts: Array<{ x: number; y: number }> = [...left, tip];
  for (let i = right.length - 1; i >= 0; i--) {
    pts.push(right[i]);
  }
  if (pts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length - 1; i++) {
    const curr = pts[i];
    const next = pts[i + 1];
    ctx.quadraticCurveTo(curr.x, curr.y, (curr.x + next.x) * 0.5, (curr.y + next.y) * 0.5);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
}

function traceSculptedHeadAtSpine(ctx: CanvasRenderingContext2D, spine: SnakeSpine): void {
  const frame = getHeadFrame(spine);
  if (!frame) return;
  ctx.save();
  ctx.translate(frame.baseX, frame.baseY);
  ctx.rotate(frame.angle);
  const contour = buildLocalHeadContour(frame.maxHalfW, frame.headLen);
  traceSmoothClosedLoop(ctx, contour);
  ctx.restore();
}

function traceOpenSculptedHeadAtSpine(ctx: CanvasRenderingContext2D, spine: SnakeSpine): void {
  const frame = getHeadFrame(spine);
  if (!frame) return;
  ctx.save();
  ctx.translate(frame.baseX, frame.baseY);
  ctx.rotate(frame.angle);
  traceOpenHeadOutline(ctx, frame.maxHalfW, frame.headLen);
  ctx.restore();
}

function drawTongue(ctx: CanvasRenderingContext2D, spine: SnakeSpine, isUpsideDown: boolean): void {
  const frame = getHeadFrame(spine);
  if (!frame) return;
  const progress = Math.sin((spine.tongueActive / 0.42) * Math.PI);
  const length = spine.baseRadius * (0.65 + 0.7 * progress);
  const sway = Math.sin(spine.tongueActive * 32) * 0.22;
  const dir = frame.angle + sway;

  const startX = frame.baseX + Math.cos(frame.angle) * (frame.headLen * 0.98);
  const startY = frame.baseY + Math.sin(frame.angle) * (frame.headLen * 0.98);
  const forkBaseX = startX + Math.cos(dir) * length * 0.72;
  const forkBaseY = startY + Math.sin(dir) * length * 0.72;
  const tipL = {
    x: forkBaseX + Math.cos(dir + 0.36) * length * 0.36,
    y: forkBaseY + Math.sin(dir + 0.36) * length * 0.36,
  };
  const tipR = {
    x: forkBaseX + Math.cos(dir - 0.36) * length * 0.36,
    y: forkBaseY + Math.sin(dir - 0.36) * length * 0.36,
  };

  ctx.save();
  ctx.strokeStyle = isUpsideDown ? '#E97C94' : '#D95D76';
  ctx.lineWidth = Math.max(1.1, spine.baseRadius * 0.1);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(startX, startY);
  ctx.lineTo(forkBaseX, forkBaseY);
  ctx.moveTo(forkBaseX, forkBaseY);
  ctx.lineTo(tipL.x, tipL.y);
  ctx.moveTo(forkBaseX, forkBaseY);
  ctx.lineTo(tipR.x, tipR.y);
  ctx.stroke();
  ctx.restore();
}

/**
 * Renders the upside-down ventral belly of a Spider gene snake ("Dinnerbone" effect):
 * Cream ventral scute ribbon that smoothly rolls in from `rollDir` as `bellyRoll` transitions 0 -> 1,
 * settling centered over the UV-warped skin so dorsal markings peek along the outer flanks!
 */
function renderUpsideDownBelly(
  ctx: CanvasRenderingContext2D,
  spine: SnakeSpine,
  phenotype: SnakePhenotype,
  bellyRoll = 1,
  rollDir: -1 | 1 = 1
): void {
  const pts = spine.points;
  const n = pts.length;
  const { palette } = phenotype;
  const denom = Math.max(1, n - 1);

  // Smooth ventral cream strip using true 3D cylindrical projection:
  // emerges flush along the +rollDir flank, sweeps across the body, then tucks in to [-0.76, +0.76].
  const edgeA: Array<{ x: number; y: number }> = [];
  const edgeB: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const u = i / denom;
    const t = sampleLocalBellyRoll(bellyRoll, u);
    const nx = -Math.sin(p.angle);
    const ny = Math.cos(p.angle);
    const { lead, trail } = projectBellyCylinderEdges(t, rollDir);
    const outerOffset = trail * p.radius * 1.02;
    const innerOffset = lead * p.radius;
    edgeA.push({ x: p.x + nx * outerOffset, y: p.y + ny * outerOffset });
    edgeB.push({ x: p.x + nx * innerOffset, y: p.y + ny * innerOffset });
  }
  if (edgeA.length > 1) {
    ctx.fillStyle = palette.belly;
    ctx.beginPath();
    ctx.moveTo(edgeA[0].x, edgeA[0].y);
    for (let i = 1; i < edgeA.length; i++) ctx.lineTo(edgeA[i].x, edgeA[i].y);
    for (let i = edgeB.length - 1; i >= 0; i--) ctx.lineTo(edgeB[i].x, edgeB[i].y);
    ctx.closePath();
    ctx.fill();
  }

  // Repeating curved ventral belly scute plates rolling smoothly across the exposed belly width
  ctx.strokeStyle = palette.outline;
  ctx.lineWidth = Math.max(1, spine.baseRadius * 0.08);
  for (let i = 2; i < n - 1; i++) {
    const p = pts[i];
    const u = i / denom;
    const t = sampleLocalBellyRoll(bellyRoll, u);
    const { lead, trail } = projectBellyCylinderEdges(t, rollDir);
    const outerY = trail * p.radius;
    const innerY = lead * p.radius;
    const yLo = Math.min(outerY, innerY) * 0.92;
    const yHi = Math.max(outerY, innerY) * 0.92;
    const span = yHi - yLo;
    if (span < 1.8) continue;
    const visibility = Math.min(1, span / Math.max(1, p.radius * 0.7));
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle);
    ctx.globalAlpha = 0.34 * visibility;
    ctx.beginPath();
    ctx.moveTo(0, yLo);
    ctx.quadraticCurveTo(p.radius * 0.24 * visibility, (yLo + yHi) * 0.5, 0, yHi);
    ctx.stroke();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

function renderDorsalSheen(
  ctx: CanvasRenderingContext2D,
  spine: SnakeSpine,
  isUpsideDown: boolean,
  isLeucistic: boolean
): void {
  const pts = spine.points;
  ctx.save();
  ctx.beginPath();
  for (let i = 1; i < pts.length - 2; i++) {
    const p = pts[i];
    const nx = -Math.sin(p.angle);
    const ny = Math.cos(p.angle);
    const hx = p.x - nx * p.radius * 0.2;
    const hy = p.y - ny * p.radius * 0.2;
    if (i === 1) ctx.moveTo(hx, hy);
    else ctx.lineTo(hx, hy);
  }
  ctx.strokeStyle = isLeucistic
    ? 'rgba(255, 255, 255, 0.72)'
    : isUpsideDown
      ? 'rgba(255, 252, 240, 0.35)'
      : 'rgba(255, 248, 228, 0.18)';
  ctx.lineWidth = Math.max(2, spine.baseRadius * 0.32);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

function hexLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return 128;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

const headMaskCanvasCache = new Map<string, HTMLCanvasElement>();

function getOrBuildHeadMaskCanvas(headMapId: string, patternHex: string): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const map = getRegisteredGrayscaleMap(headMapId);
  if (!map) return null;
  const key = `${headMapId}|${patternHex}`;
  const cached = headMaskCanvasCache.get(key);
  if (cached) return cached;

  const clean = patternHex.replace('#', '');
  const full =
    clean.length === 3
      ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
      : clean;
  const num = parseInt(full, 16);
  const pr = Number.isNaN(num) ? 46 : (num >> 16) & 255;
  const pg = Number.isNaN(num) ? 34 : (num >> 8) & 255;
  const pb = Number.isNaN(num) ? 25 : num & 255;

  const canvas = document.createElement('canvas');
  canvas.width = map.width;
  canvas.height = map.height;
  const mCtx = canvas.getContext('2d');
  if (!mCtx) return null;
  const img = mCtx.createImageData(map.width, map.height);
  const d = img.data;
  for (let i = 0; i < map.data.length; i++) {
    const v = Math.max(0, Math.min(1, map.data[i]));
    // Feather rear neck column (x = 0..10%) so head mask blends seamlessly into the neck
    const col = i % map.width;
    const neckFade = Math.min(1, col / Math.max(1, map.width * 0.12));
    const alpha = Math.round(v * neckFade * 242);
    const o = i * 4;
    d[o] = pr;
    d[o + 1] = pg;
    d[o + 2] = pb;
    d[o + 3] = alpha;
  }
  mCtx.putImageData(img, 0, 0);
  if (headMaskCanvasCache.size > 24) headMaskCanvasCache.clear();
  headMaskCanvasCache.set(key, canvas);
  return canvas;
}

function renderHeadDetails(
  ctx: CanvasRenderingContext2D,
  spine: SnakeSpine,
  phenotype: SnakePhenotype,
  debugStage: SkinDebugStage,
  bellyRoll = 0,
  rollDir: -1 | 1 = 1
): void {
  const frame = getHeadFrame(spine);
  if (!frame) return;

  const { palette, patternRule } = phenotype;
  const headT = sampleLocalBellyRoll(bellyRoll, 0);
  const isFullyBellyUp = headT >= 0.995;
  const isMidRoll = headT > 0.005 && headT < 0.995;
  const { baseX, baseY, angle, maxHalfW, headLen } = frame;
  const xForS = (s: number) => s * headLen;
  const wForS = (s: number) => sampleHeadHalfWidth(s) * maxHalfW;
  const contour = buildLocalHeadContour(maxHalfW, headLen);
  const bodyOpacity = debugStage === 'final' ? (palette.bodyOpacity ?? 1) : 1;
  const isTranslucent = bodyOpacity < 0.99;

  const eyeS = 0.58;
  const eyeSocketW = wForS(eyeS);
  const eyeX = xForS(eyeS);

  ctx.save();
  ctx.translate(baseX, baseY);
  ctx.rotate(angle);

  if (debugStage === 'final') {
    // 1. Sculpted V3 Ball Python rigid skull base + clipped morph head patterns
    ctx.save();
    traceSmoothClosedLoop(ctx, contour);
    if (isTranslucent) {
      ctx.globalAlpha = Math.max(0.45, bodyOpacity);
    }

    if (isFullyBellyUp) {
      // Spider Dinnerbone upside-down ventral chin shields (feathered smoothly into neck belly)
      const chinFade = ctx.createLinearGradient(xForS(-0.05), 0, xForS(0.08), 0);
      chinFade.addColorStop(0, colorWithAlpha(palette.belly, 0));
      chinFade.addColorStop(1, colorWithAlpha(palette.belly, 1));
      ctx.fillStyle = chinFade;
      ctx.fill();
      ctx.clip();

      ctx.strokeStyle = palette.outline;
      ctx.globalAlpha = 0.36;
      ctx.lineWidth = Math.max(0.9, maxHalfW * 0.08);
      ctx.beginPath();
      ctx.moveTo(xForS(0.92), 0);
      ctx.lineTo(xForS(0.1), 0);
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else {
      // Feather the rear neck overlap (s = -0.05..0.06) into the UV-warped neck skin underneath
      // so body patterns transition seamlessly into the skull with zero hard collar seam.
      const baseColor = palette.isLeucistic ? '#F8F9FB' : palette.base;
      const rearFade = ctx.createLinearGradient(xForS(-0.05), 0, xForS(0.06), 0);
      rearFade.addColorStop(0, colorWithAlpha(baseColor, 0));
      rearFade.addColorStop(1, colorWithAlpha(baseColor, 1));
      ctx.fillStyle = rearFade;
      ctx.fill();
      ctx.clip();

      if (isMidRoll) {
        ctx.save();
        ctx.translate(0, -rollDir * headT * maxHalfW * 0.65);
      }

      // Subtle lateral cheek shading across the opaque skull (s >= 0.05)
      if (!palette.isLeucistic) {
        const cheekShade = ctx.createLinearGradient(0, -maxHalfW, 0, maxHalfW);
        cheekShade.addColorStop(0, colorWithAlpha(palette.outline, 0.52));
        cheekShade.addColorStop(0.22, colorWithAlpha(palette.base, 0));
        cheekShade.addColorStop(0.5, colorWithAlpha(palette.headBlush, 0.32));
        cheekShade.addColorStop(0.78, colorWithAlpha(palette.base, 0));
        cheekShade.addColorStop(1, colorWithAlpha(palette.outline, 0.52));
        ctx.fillStyle = cheekShade;
        ctx.fillRect(xForS(0.04), -maxHalfW * 1.2, headLen * 1.1, maxHalfW * 2.4);
      }

      if (palette.isLeucistic) {
        const belGrad = ctx.createRadialGradient(
          xForS(0.32),
          -maxHalfW * 0.18,
          maxHalfW * 0.1,
          xForS(0.35),
          0,
          headLen * 0.68
        );
        belGrad.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
        belGrad.addColorStop(0.75, 'rgba(235, 238, 244, 0.35)');
        belGrad.addColorStop(1, 'rgba(182, 192, 206, 0.45)');
        ctx.fillStyle = belGrad;
        ctx.fillRect(xForS(0.04), -maxHalfW * 1.2, headLen * 1.1, maxHalfW * 2.4);
      } else {
        const customHeadCanvas = phenotype.skinSpec?.headMapId
          ? getOrBuildHeadMaskCanvas(phenotype.skinSpec.headMapId, palette.patternPrimary)
          : null;
        const motif = patternRule.motif;
        const isClown = motif === 'dorsal_stripe' || motif === 'tri_stripe';
        const isBlushed = patternRule.weight === 'blushed';
        const isDenim =
          phenotype.skinSpec?.contributions.some((c) => c.field === 'denim_twill') ?? false;

        if (customHeadCanvas) {
          // Custom authored grayscale head mask mapped cleanly across the sculpted skull (neck -> snout)
          ctx.save();
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(customHeadCanvas, xForS(-0.02), -maxHalfW * 1.04, headLen * 1.04, maxHalfW * 2.08);
          ctx.restore();
        } else if (motif === 'bismuth') {
          // Iridescent metallic hopper-crystal skull (NO yellow face stripes!)
          const metalGrad = ctx.createLinearGradient(xForS(-0.02), 0, xForS(0.22), 0);
          metalGrad.addColorStop(0, colorWithAlpha(palette.patternPrimary, 0));
          metalGrad.addColorStop(1, colorWithAlpha(palette.patternPrimary, 0.86));
          ctx.fillStyle = metalGrad;
          ctx.fillRect(-headLen * 0.06, -maxHalfW * 1.2, headLen * 1.2, maxHalfW * 2.4);

          const iridGrad = ctx.createLinearGradient(xForS(0.08), -maxHalfW * 0.8, xForS(0.88), maxHalfW * 0.8);
          iridGrad.addColorStop(0, '#2DE2E6');
          iridGrad.addColorStop(0.36, '#D946EF');
          iridGrad.addColorStop(0.68, '#4EE69E');
          iridGrad.addColorStop(1, '#38BDF8');

          // Stepped hopper-crystal crown chevron & inner geometric frame
          ctx.strokeStyle = iridGrad;
          ctx.globalAlpha = 0.82;
          ctx.lineWidth = Math.max(1.1, maxHalfW * 0.14);
          ctx.lineJoin = 'miter';
          ctx.beginPath();
          ctx.moveTo(xForS(0.12), -maxHalfW * 0.56);
          ctx.lineTo(xForS(0.46), -maxHalfW * 0.56);
          ctx.lineTo(xForS(0.76), 0);
          ctx.lineTo(xForS(0.46), maxHalfW * 0.56);
          ctx.lineTo(xForS(0.12), maxHalfW * 0.56);
          ctx.stroke();

          ctx.lineWidth = Math.max(0.85, maxHalfW * 0.08);
          ctx.globalAlpha = 0.58;
          ctx.beginPath();
          ctx.moveTo(xForS(0.22), -maxHalfW * 0.28);
          ctx.lineTo(xForS(0.42), -maxHalfW * 0.28);
          ctx.lineTo(xForS(0.58), 0);
          ctx.lineTo(xForS(0.42), maxHalfW * 0.28);
          ctx.lineTo(xForS(0.22), maxHalfW * 0.28);
          ctx.stroke();
          ctx.globalAlpha = 1;
        } else if (motif === 'facets') {
          // Crystalline faceted gem skull (Amethyst, Ruby, Sapphire, Emerald, Obsidian, Diamond, Frost, etc.)
          const facetSide = ctx.createLinearGradient(0, -maxHalfW, 0, maxHalfW);
          facetSide.addColorStop(0, colorWithAlpha(palette.patternPrimary, 0.58));
          facetSide.addColorStop(0.35, colorWithAlpha(palette.base, 0));
          facetSide.addColorStop(0.65, colorWithAlpha(palette.base, 0));
          facetSide.addColorStop(1, colorWithAlpha(palette.patternPrimary, 0.58));
          ctx.fillStyle = facetSide;
          ctx.fillRect(xForS(0.02), -maxHalfW * 1.2, headLen * 1.1, maxHalfW * 2.4);

          // Central diamond table facet + specular ridge lines
          ctx.fillStyle = colorWithAlpha(palette.headBlush, 0.42);
          ctx.beginPath();
          ctx.moveTo(xForS(0.14), 0);
          ctx.lineTo(xForS(0.36), -maxHalfW * 0.46);
          ctx.lineTo(xForS(0.72), 0);
          ctx.lineTo(xForS(0.36), maxHalfW * 0.46);
          ctx.closePath();
          ctx.fill();

          ctx.strokeStyle = colorWithAlpha(palette.patternSecondary, 0.62);
          ctx.lineWidth = Math.max(0.8, maxHalfW * 0.075);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(xForS(0.36), -maxHalfW * 0.46);
          ctx.lineTo(xForS(0.36), maxHalfW * 0.46);
          ctx.moveTo(xForS(0.72), 0);
          ctx.lineTo(xForS(0.92), 0);
          ctx.stroke();
        } else if (motif === 'veins') {
          // Mineral / metallic veined skull (Marble, Gold, Copper, Iron, Steel, Jade, Wood, Air, Ash, etc.)
          const baseTint = ctx.createLinearGradient(xForS(-0.02), 0, xForS(0.18), 0);
          baseTint.addColorStop(0, colorWithAlpha(palette.patternPrimary, 0));
          baseTint.addColorStop(1, colorWithAlpha(palette.patternPrimary, 0.24));
          ctx.fillStyle = baseTint;
          ctx.fillRect(-headLen * 0.04, -maxHalfW * 1.2, headLen * 1.15, maxHalfW * 2.4);

          ctx.strokeStyle = colorWithAlpha(palette.patternPrimary, 0.68);
          ctx.lineWidth = Math.max(0.85, maxHalfW * 0.09);
          ctx.lineCap = 'round';
          for (const side of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(xForS(0.06), side * maxHalfW * 0.36);
            ctx.quadraticCurveTo(xForS(0.34), side * maxHalfW * 0.54, xForS(0.62), side * maxHalfW * 0.22);
            ctx.quadraticCurveTo(xForS(0.76), side * maxHalfW * 0.14, xForS(0.88), side * maxHalfW * 0.24);
            ctx.stroke();
          }
          ctx.strokeStyle = colorWithAlpha(palette.patternSecondary, 0.42);
          ctx.lineWidth = Math.max(0.65, maxHalfW * 0.055);
          ctx.beginPath();
          ctx.moveTo(xForS(0.18), 0);
          ctx.quadraticCurveTo(xForS(0.45), -maxHalfW * 0.12, xForS(0.78), 0);
          ctx.stroke();
        } else if (motif === 'strata') {
          // Banded mineral strata skull (Malachite, Agate, Sandstone, Terracotta, Earth, Sand)
          const strataGrad = ctx.createLinearGradient(xForS(0.02), 0, xForS(0.95), 0);
          strataGrad.addColorStop(0, colorWithAlpha(palette.patternPrimary, 0));
          strataGrad.addColorStop(0.24, colorWithAlpha(palette.patternPrimary, 0.62));
          strataGrad.addColorStop(0.48, colorWithAlpha(palette.patternSecondary, 0.45));
          strataGrad.addColorStop(0.74, colorWithAlpha(palette.patternPrimary, 0.56));
          strataGrad.addColorStop(1, colorWithAlpha(palette.headBlush, 0.35));
          ctx.fillStyle = strataGrad;
          ctx.fillRect(xForS(0.02), -maxHalfW * 1.2, headLen * 1.1, maxHalfW * 2.4);

          ctx.strokeStyle = colorWithAlpha(palette.patternPrimary, 0.65);
          ctx.lineWidth = Math.max(0.9, maxHalfW * 0.1);
          for (const sRing of [0.24, 0.46, 0.68]) {
            ctx.beginPath();
            ctx.ellipse(xForS(sRing), 0, headLen * 0.12, wForS(sRing) * 0.72, 0, -Math.PI * 0.45, Math.PI * 0.45);
            ctx.stroke();
          }
        } else if (motif === 'magma_cracks') {
          // Volcanic basalt skull with glowing molten brow fissures
          ctx.strokeStyle = colorWithAlpha(palette.patternPrimary, 0.88);
          ctx.lineWidth = Math.max(1.0, maxHalfW * 0.13);
          ctx.lineCap = 'round';
          for (const side of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(xForS(0.08), side * maxHalfW * 0.45);
            ctx.lineTo(xForS(0.32), side * maxHalfW * 0.62);
            ctx.lineTo(xForS(0.56), side * maxHalfW * 0.34);
            ctx.lineTo(xForS(0.84), side * maxHalfW * 0.2);
            ctx.stroke();
          }
          ctx.strokeStyle = colorWithAlpha(palette.headBlush, 0.62);
          ctx.lineWidth = Math.max(0.7, maxHalfW * 0.06);
          ctx.beginPath();
          ctx.moveTo(xForS(0.2), 0);
          ctx.lineTo(xForS(0.52), 0);
          ctx.lineTo(xForS(0.78), 0);
          ctx.stroke();
        } else if (motif === 'ripples') {
          // Fluid / caustic water & amber skull
          ctx.strokeStyle = colorWithAlpha(palette.patternSecondary, 0.56);
          ctx.lineWidth = Math.max(0.85, maxHalfW * 0.09);
          ctx.lineCap = 'round';
          for (const side of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(xForS(0.1), side * maxHalfW * 0.42);
            ctx.quadraticCurveTo(xForS(0.42), side * maxHalfW * 0.68, xForS(0.78), side * maxHalfW * 0.28);
            ctx.stroke();
          }
          ctx.fillStyle = colorWithAlpha(palette.headBlush, 0.32);
          ctx.beginPath();
          ctx.ellipse(xForS(0.35), 0, headLen * 0.18, maxHalfW * 0.36, 0, 0, Math.PI * 2);
          ctx.fill();
        } else if (motif === 'cobblestone') {
          // Stone-plate skull with clean dark mortar seams
          ctx.strokeStyle = colorWithAlpha(palette.patternPrimary, 0.58);
          ctx.lineWidth = Math.max(0.9, maxHalfW * 0.09);
          ctx.beginPath();
          ctx.moveTo(xForS(0.32), -maxHalfW * 0.9);
          ctx.lineTo(xForS(0.32), maxHalfW * 0.9);
          ctx.moveTo(xForS(0.62), -wForS(0.62) * 0.9);
          ctx.lineTo(xForS(0.62), wForS(0.62) * 0.9);
          ctx.moveTo(xForS(0.08), 0);
          ctx.lineTo(xForS(0.62), 0);
          ctx.stroke();
        } else if (motif === 'milk_bands') {
          // Tricolor Milk Snake head: cream nuchal collar + bold jet-black snout & crown cap
          if (palette.accentColor) {
            const napeGrad = ctx.createLinearGradient(xForS(-0.02), 0, xForS(0.14), 0);
            napeGrad.addColorStop(0, colorWithAlpha(palette.accentColor, 0.72));
            napeGrad.addColorStop(1, colorWithAlpha(palette.accentColor, 0));
            ctx.fillStyle = napeGrad;
            ctx.fillRect(-headLen * 0.04, -maxHalfW * 1.2, headLen * 0.24, maxHalfW * 2.4);
          }
          const capGrad = ctx.createLinearGradient(xForS(0.24), 0, xForS(0.34), 0);
          capGrad.addColorStop(0, colorWithAlpha(palette.patternPrimary, 0));
          capGrad.addColorStop(1, colorWithAlpha(palette.patternPrimary, 0.94));
          ctx.fillStyle = capGrad;
          ctx.fillRect(xForS(0.22), -maxHalfW * 1.2, headLen * 0.85, maxHalfW * 2.4);
        } else if (motif === 'inkblot') {
          // Rich dark melanistic skull (Black Pastel, Cinnamon, GHI, 8-Ball) with subtle muted cheek blush
          const darkGrad = ctx.createLinearGradient(xForS(-0.02), 0, xForS(0.18), 0);
          darkGrad.addColorStop(0, colorWithAlpha(palette.patternPrimary, 0));
          darkGrad.addColorStop(1, colorWithAlpha(palette.patternPrimary, 0.84));
          ctx.fillStyle = darkGrad;
          ctx.fillRect(-headLen * 0.06, -maxHalfW * 1.2, headLen * 1.2, maxHalfW * 2.4);

          ctx.fillStyle = colorWithAlpha(palette.headBlush, 0.36);
          ctx.beginPath();
          ctx.ellipse(xForS(0.28), 0, headLen * 0.16, maxHalfW * 0.38, 0, 0, Math.PI * 2);
          ctx.fill();
        } else if (motif === 'webbing') {
          // Spider reduced headstamp: clean light cheeks + thin dark crown webbing
          ctx.strokeStyle = colorWithAlpha(palette.patternPrimary, 0.78);
          ctx.lineWidth = Math.max(0.9, maxHalfW * 0.11);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(xForS(0.08), 0);
          ctx.quadraticCurveTo(xForS(0.36), -maxHalfW * 0.38, eyeX, -eyeSocketW * 0.42);
          ctx.moveTo(xForS(0.08), 0);
          ctx.quadraticCurveTo(xForS(0.36), maxHalfW * 0.38, eyeX, eyeSocketW * 0.42);
          ctx.moveTo(xForS(0.22), 0);
          ctx.lineTo(xForS(0.82), 0);
          ctx.stroke();
        } else if (motif === 'mosaic') {
          // Speckled / granite / mosaic / custom-map skull: keeps palette.base as the dominant head coat
          // with soft crown blush and scattered crisp speckles in palette.patternPrimary (never floods the skull!)
          ctx.fillStyle = colorWithAlpha(palette.headBlush, 0.28);
          ctx.beginPath();
          ctx.ellipse(xForS(0.32), 0, headLen * 0.2, maxHalfW * 0.42, 0, 0, Math.PI * 2);
          ctx.fill();

          const speckles: ReadonlyArray<[number, number, number, number]> = [
            [0.14, -0.34, 0.048, 0.082],
            [0.18, 0.28, 0.044, 0.074],
            [0.26, -0.1, 0.052, 0.088],
            [0.3, 0.46, 0.042, 0.07],
            [0.36, -0.44, 0.044, 0.072],
            [0.42, 0.14, 0.046, 0.078],
            [0.48, -0.22, 0.04, 0.068],
            [0.54, 0.34, 0.036, 0.062],
            [0.64, -0.16, 0.034, 0.056],
            [0.72, 0.18, 0.032, 0.052],
            [0.78, -0.04, 0.03, 0.05],
          ];
          ctx.fillStyle = colorWithAlpha(palette.patternPrimary, 0.82);
          for (const [spS, spY, rxF, ryF] of speckles) {
            ctx.beginPath();
            ctx.ellipse(xForS(spS), spY * maxHalfW, headLen * rxF, maxHalfW * ryF, 0, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (isDenim) {
          // The Jean Pool Denim mascot: indigo skull with golden-copper jeans top-stitching along cheeks
          const stitchColor = palette.accentColor ?? '#E8A849';
          ctx.save();
          ctx.strokeStyle = colorWithAlpha(stitchColor, 0.85);
          ctx.lineWidth = Math.max(0.9, maxHalfW * 0.1);
          ctx.setLineDash([Math.max(2, maxHalfW * 0.24), Math.max(1.5, maxHalfW * 0.18)]);
          for (const side of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(xForS(0.06), side * maxHalfW * 0.62);
            ctx.quadraticCurveTo(xForS(0.4), side * maxHalfW * 0.72, xForS(0.84), side * wForS(0.84) * 0.48);
            ctx.stroke();
          }
          ctx.restore();
        } else if (
          phenotype.isCustomMorph &&
          hexLuminance(palette.patternPrimary) > hexLuminance(palette.base) + 28
        ) {
          // Custom morph with a light pattern color on a darker/saturated base (e.g. white markings on green/navy):
          // keep the skull base-dominant instead of flooding it with light patternPrimary, and render clean accents.
          const subtleShade = ctx.createLinearGradient(xForS(-0.02), 0, xForS(0.18), 0);
          subtleShade.addColorStop(0, colorWithAlpha(palette.outline, 0));
          subtleShade.addColorStop(1, colorWithAlpha(palette.outline, 0.22));
          ctx.fillStyle = subtleShade;
          ctx.fillRect(-headLen * 0.06, -maxHalfW * 1.2, headLen * 1.2, maxHalfW * 2.4);

          const accentGrad = ctx.createLinearGradient(xForS(-0.02), 0, xForS(0.16), 0);
          accentGrad.addColorStop(0, colorWithAlpha(palette.patternPrimary, 0));
          accentGrad.addColorStop(1, colorWithAlpha(palette.patternPrimary, 0.78));
          ctx.strokeStyle = accentGrad;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.lineWidth = maxHalfW * 0.16;
          for (const side of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(xForS(0.02), side * wForS(0) * 0.66);
            ctx.bezierCurveTo(
              xForS(0.12),
              side * maxHalfW * 0.8,
              xForS(0.38),
              side * maxHalfW * 0.78,
              eyeX,
              side * eyeSocketW * 0.72
            );
            ctx.quadraticCurveTo(
              xForS(0.76),
              side * wForS(0.76) * 0.56,
              xForS(0.9),
              side * wForS(0.9) * 0.3
            );
            ctx.stroke();
          }

          ctx.fillStyle = colorWithAlpha(palette.headBlush, 0.36);
          ctx.beginPath();
          ctx.ellipse(xForS(0.3), 0, headLen * 0.18, maxHalfW * 0.36, 0, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Classic & Real-World Ball Python head patterning:
          // Feathered dark lateral skull base frame + luminous Neck -> Cheek -> Eye -> Nose V-stripes + crown spearhead
          const frameAlpha = isBlushed ? 0.48 : 0.82;
          const frameGrad = ctx.createLinearGradient(xForS(-0.02), 0, xForS(0.18), 0);
          frameGrad.addColorStop(0, colorWithAlpha(palette.patternPrimary, 0));
          frameGrad.addColorStop(1, colorWithAlpha(palette.patternPrimary, frameAlpha));
          ctx.fillStyle = frameGrad;
          ctx.globalAlpha = 1;
          ctx.fillRect(-headLen * 0.06, -maxHalfW * 1.2, headLen * 1.2, maxHalfW * 2.4);

          // Luminous neck -> cheek -> eye -> nose V-stripes (feathered smoothly from neck base)
          const stripeColor =
            motif === 'banded'
              ? palette.patternSecondary
              : palette.patternSecondary || palette.base;
          const stripeAlpha = isClown ? 0.62 : 0.9;
          const stripeGrad = ctx.createLinearGradient(xForS(-0.02), 0, xForS(0.16), 0);
          stripeGrad.addColorStop(0, colorWithAlpha(stripeColor, 0));
          stripeGrad.addColorStop(1, colorWithAlpha(stripeColor, stripeAlpha));
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          for (const side of [-1, 1]) {
            ctx.strokeStyle = stripeGrad;
            ctx.globalAlpha = 1;
            ctx.lineWidth = maxHalfW * (isClown ? 0.15 : 0.23);
            ctx.beginPath();
            ctx.moveTo(xForS(-0.02), side * wForS(0) * 0.72);
            ctx.bezierCurveTo(
              xForS(0.08),
              side * maxHalfW * 0.86,
              xForS(0.36),
              side * maxHalfW * 0.85,
              eyeX,
              side * eyeSocketW * 0.78
            );
            ctx.quadraticCurveTo(
              xForS(0.76),
              side * wForS(0.76) * 0.62,
              xForS(0.91),
              side * wForS(0.91) * 0.34
            );
            ctx.stroke();

            // Subtle warm labial lip highlight along snout outer rim
            ctx.strokeStyle = palette.base;
            ctx.globalAlpha = 0.5;
            ctx.lineWidth = maxHalfW * 0.1;
            ctx.beginPath();
            ctx.moveTo(xForS(0.66), side * wForS(0.66) * 0.94);
            ctx.quadraticCurveTo(
              xForS(0.83),
              side * wForS(0.83) * 0.94,
              xForS(0.94),
              side * wForS(0.94) * 0.74
            );
            ctx.stroke();
          }

          // Central dark crown spearhead tapering down the snout bridge between nostrils
          ctx.fillStyle = isBlushed ? palette.headBlush : palette.patternPrimary;
          ctx.globalAlpha = isBlushed ? 0.84 : 0.92;
          ctx.beginPath();
          ctx.moveTo(xForS(0.06), 0);
          ctx.bezierCurveTo(
            xForS(0.16),
            -maxHalfW * 0.64,
            xForS(0.42),
            -maxHalfW * 0.62,
            eyeX,
            -eyeSocketW * 0.56
          );
          ctx.quadraticCurveTo(xForS(0.76), -wForS(0.76) * 0.36, xForS(0.89), 0);
          ctx.quadraticCurveTo(xForS(0.76), wForS(0.76) * 0.36, eyeX, eyeSocketW * 0.56);
          ctx.bezierCurveTo(
            xForS(0.42),
            maxHalfW * 0.62,
            xForS(0.16),
            maxHalfW * 0.64,
            xForS(0.06),
            0
          );
          ctx.closePath();
          ctx.fill();

          // Central parietal crown blushing highlight
          ctx.fillStyle = palette.headBlush;
          ctx.globalAlpha = isBlushed ? 0.62 : isClown ? 0.22 : 0.44;
          ctx.beginPath();
          ctx.ellipse(xForS(0.28), 0, headLen * 0.16, maxHalfW * 0.38, 0, 0, Math.PI * 2);
          ctx.fill();

          // Dark rostral tip accent
          ctx.fillStyle = palette.patternPrimary;
          ctx.globalAlpha = isBlushed ? 0.42 : 0.74;
          ctx.beginPath();
          ctx.ellipse(xForS(0.95), 0, headLen * 0.055, wForS(0.92) * 0.44, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      }

      // Labial heat pits along the puppy-snout rim
      ctx.fillStyle = palette.isLeucistic ? 'rgba(140, 152, 168, 0.45)' : palette.outline;
      ctx.globalAlpha = 0.52;
      for (const ps of [0.74, 0.8, 0.86, 0.915]) {
        const px = xForS(ps);
        const pw = wForS(ps);
        const pr = maxHalfW * (ps > 0.88 ? 0.042 : 0.048);
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.ellipse(px, side * (pw - pr * 1.08), pr * 1.15, pr * 0.72, side * 0.35, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Dorsal-facing nostrils near the rounded rostral tip
      const nosX = xForS(0.865);
      const nosY = wForS(0.865) * 0.46;
      const nosR = Math.max(0.85, maxHalfW * 0.068);
      ctx.fillStyle = palette.isLeucistic ? '#8C96A4' : palette.outline;
      ctx.globalAlpha = 0.8;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(nosX, side * nosY, nosR * 1.1, nosR * 0.78, side * 0.25, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Soft dorsal skull sheen
      const sheen = ctx.createRadialGradient(
        xForS(0.32),
        -maxHalfW * 0.14,
        maxHalfW * 0.05,
        xForS(0.36),
        0,
        headLen * 0.45
      );
      sheen.addColorStop(0, 'rgba(255, 250, 236, 0.18)');
      sheen.addColorStop(1, 'rgba(255, 250, 236, 0)');
      ctx.fillStyle = sheen;
      ctx.fillRect(-headLen * 0.15, -maxHalfW * 1.2, headLen * 1.25, maxHalfW * 2.4);

      if (isMidRoll) {
        ctx.restore(); // undo dorsal lateral slide

        // Slide cream ventral chin shields in from +rollDir cheek using matching cylindrical projection
        const { lead, trail } = projectBellyCylinderEdges(headT, rollDir);
        const edgeY = trail * maxHalfW * 1.15;
        const seamY = lead * maxHalfW * 1.15;
        const yTop = Math.min(edgeY, seamY);
        const yH = Math.abs(edgeY - seamY);
        if (yH > 0.5) {
          const chinRollGrad = ctx.createLinearGradient(xForS(-0.05), 0, xForS(0.08), 0);
          chinRollGrad.addColorStop(0, colorWithAlpha(palette.belly, 0));
          chinRollGrad.addColorStop(1, colorWithAlpha(palette.belly, 1));
          ctx.fillStyle = chinRollGrad;
          ctx.fillRect(xForS(-0.06), yTop, headLen * 1.2, yH);

          // Sliding central mental groove along chin
          const grooveY = (edgeY + seamY) * 0.5;
          ctx.strokeStyle = palette.outline;
          ctx.globalAlpha = 0.36 * Math.min(1, yH / Math.max(1, maxHalfW));
          ctx.lineWidth = Math.max(0.9, maxHalfW * 0.08);
          ctx.beginPath();
          ctx.moveTo(xForS(0.92), grooveY);
          ctx.lineTo(xForS(0.1), grooveY);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }
    }
    ctx.restore(); // end skull clip

    // 2. Crisp open-back anatomical skull outline (cheek -> snout -> cheek, NO line across neck)
    ctx.save();
    if (isTranslucent) ctx.globalAlpha = Math.max(0.45, bodyOpacity * 0.85);
    traceOpenHeadOutline(ctx, maxHalfW, headLen);
    ctx.strokeStyle = palette.outline;
    ctx.lineWidth = Math.max(1.1, maxHalfW * 0.095);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  }

  // 3. V3 ("Natural-Cute") expressive tucked eyes kissing the orbital rim (smoothly interpolate during roll)
  const eyeY = eyeSocketW * (0.88 + 0.06 * headT);
  const rx = Math.max(1.6, maxHalfW * (0.22 - 0.03 * headT));
  const ry = Math.max(1.3, maxHalfW * (0.165 - 0.035 * headT));

  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(eyeX, side * eyeY);
    ctx.rotate(side * -0.14);

    // Subtle dark recessed orbital rim
    ctx.fillStyle = palette.outline;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * 1.14, ry * 1.14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Glossy iris dome
    ctx.fillStyle = palette.eyeIris;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    // Expressive dark pupil
    ctx.fillStyle = palette.eyePupil;
    ctx.beginPath();
    ctx.ellipse(rx * 0.14, side * ry * 0.06, rx * 0.56, ry * 0.58, 0, 0, Math.PI * 2);
    ctx.fill();

    if (headT < 0.75) {
      // Crisp glossy catchlight (fades smoothly as snake rolls belly-up)
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.92 * (1 - headT / 0.75)).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(rx * 0.3, -ry * 0.24, rx * 0.26, ry * 0.26, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  ctx.restore();
}
