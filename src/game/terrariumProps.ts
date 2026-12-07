/**
 * Shared Terrarium Prop / Decor Base Object, Derived Types, Registry & Pure-Math Renderers.
 *
 * Architecture:
 * - v1 (current): Dev-placed default terrarium props stored in `terrariumThemeData.ts`
 *   with responsive interior/corner anchoring, substrate embedding, and Dev Editor controls.
 * - v2 (next): Adds `'hide'` (`split_hide` layer) + snake AI affordance behaviors.
 * - v3 (later): Hiss Depot style swaps & per-type slot cap upgrades (`baseLimit -> maxUpgradedLimit`).
 * - v4 (later): User placement mode enforcing `PropTypeSpec` placement & overlap rules.
 */

export type TerrariumPropType = 'basking_rock' | 'water_feature' | 'foliage';

export type PropLayer = 'under_snakes' | 'split_hide' | 'over_snakes';

export type PropAnchor =
  | 'floor_norm'
  | 'corner_tr'
  | 'corner_tl'
  | 'corner_br'
  | 'corner_bl';

export type PropCollisionMode = 'walkable' | 'obstacle' | 'hide_interior';

export type PropAffordance = 'bask' | 'drink' | 'hide' | 'inspect' | 'rustle';

export interface TerrariumPropBase {
  id: string;
  type: TerrariumPropType;
  style: string;
  enabled: boolean;
  layer: PropLayer;
  anchor: PropAnchor;
  /** For `floor_norm`: normalized [0..1] inside playable interior. For `corner_*`: logical px nudge from corner. */
  x: number;
  y: number;
  scale: number;
  /** Rotation in radians */
  rotation: number;
  /** 0..1 how deeply the prop sits into the substrate (parts wood chips & adds recessed mulch crease) */
  embedStrength: number;
  /** Drop shadow opacity (0..0.9) */
  shadowOpacity: number;
}

export interface BaskingRockProp extends TerrariumPropBase {
  type: 'basking_rock';
  style: 'slate';
  rx: number;
  ry: number;
  warmHex: string;
  midHex: string;
  darkHex: string;
  crackStrength: number;
}

export interface WaterFeatureProp extends TerrariumPropBase {
  type: 'water_feature';
  style: 'ceramic_bowl';
  rx: number;
  ry: number;
  rimLightHex: string;
  rimDarkHex: string;
  waterLightHex: string;
  waterDarkHex: string;
  shimmerStrength: number;
}

export interface FoliageProp extends TerrariumPropBase {
  type: 'foliage';
  style: 'fern';
  frondCount: number;
  frondLength: number;
  swayAmount: number;
  leafDarkHex: string;
  leafLightHex: string;
}

export type TerrariumPropInstance = BaskingRockProp | WaterFeatureProp | FoliageProp;

export interface PropTypeSpec {
  type: TerrariumPropType;
  label: string;
  description: string;
  baseLimit: number;
  maxUpgradedLimit: number;
  defaultLayer: PropLayer;
  defaultCollision: PropCollisionMode;
  affordances: PropAffordance[];
  placementZone: 'floor' | 'corner';
  minWallClearancePx: number;
  createDefault: (id: string) => TerrariumPropInstance;
}

export interface ResolvedPropTransform {
  x: number;
  y: number;
  rx: number;
  ry: number;
  rotation: number;
  scale: number;
}

export interface PropWarpCapsule {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  radius: number;
  strengthScale: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export const PROP_TYPE_REGISTRY: Record<TerrariumPropType, PropTypeSpec> = {
  basking_rock: {
    type: 'basking_rock',
    label: 'Basking Rock',
    description: 'Warm chiseled stone slab snakes coil on beneath the heat lamp.',
    baseLimit: 1,
    maxUpgradedLimit: 2,
    defaultLayer: 'under_snakes',
    defaultCollision: 'walkable',
    affordances: ['bask'],
    placementZone: 'floor',
    minWallClearancePx: 14,
    createDefault: (id) => ({
      id,
      type: 'basking_rock',
      style: 'slate',
      enabled: true,
      layer: 'under_snakes',
      anchor: 'floor_norm',
      x: 0.22,
      y: 0.28,
      scale: 1,
      rotation: -0.14,
      embedStrength: 0.65,
      shadowOpacity: 0.48,
      rx: 108,
      ry: 72,
      warmHex: '#787165',
      midHex: '#5C564E',
      darkHex: '#393632',
      crackStrength: 0.55,
    }),
  },
  water_feature: {
    type: 'water_feature',
    label: 'Water Feature',
    description: 'Ceramic soaking & drinking basin with gentle animated surface shimmer.',
    baseLimit: 1,
    maxUpgradedLimit: 2,
    defaultLayer: 'under_snakes',
    defaultCollision: 'walkable',
    affordances: ['drink'],
    placementZone: 'floor',
    minWallClearancePx: 14,
    createDefault: (id) => ({
      id,
      type: 'water_feature',
      style: 'ceramic_bowl',
      enabled: true,
      layer: 'under_snakes',
      anchor: 'floor_norm',
      x: 0.8,
      y: 0.72,
      scale: 1,
      rotation: 0,
      embedStrength: 0.75,
      shadowOpacity: 0.48,
      rx: 66,
      ry: 50,
      rimLightHex: '#9A8B7A',
      rimDarkHex: '#4E443B',
      waterLightHex: '#62A89F',
      waterDarkHex: '#244A49',
      shimmerStrength: 0.7,
    }),
  },
  foliage: {
    type: 'foliage',
    label: 'Corner Foliage',
    description: 'Gently swaying overhanging fern fronds anchored to an enclosure corner.',
    baseLimit: 2,
    maxUpgradedLimit: 4,
    defaultLayer: 'over_snakes',
    defaultCollision: 'walkable',
    affordances: ['rustle', 'inspect'],
    placementZone: 'corner',
    minWallClearancePx: 0,
    createDefault: (id) => ({
      id,
      type: 'foliage',
      style: 'fern',
      enabled: true,
      layer: 'over_snakes',
      anchor: 'corner_tr',
      x: 10,
      y: -10,
      scale: 1,
      rotation: 2.35,
      embedStrength: 0,
      shadowOpacity: 0.25,
      frondCount: 2,
      frondLength: 175,
      swayAmount: 0.04,
      leafDarkHex: '#25442A',
      leafLightHex: '#427047',
    }),
  },
};

export const DEFAULT_TERRARIUM_PROPS: TerrariumPropInstance[] = [
  PROP_TYPE_REGISTRY.basking_rock.createDefault('default_basking_rock'),
  PROP_TYPE_REGISTRY.water_feature.createDefault('default_water_bowl'),
  PROP_TYPE_REGISTRY.foliage.createDefault('default_corner_fern'),
];

/**
 * Resolves a prop's logical world position and scaled radii given the viewport size & wall inset.
 */
export function resolvePropWorldTransform(
  prop: TerrariumPropInstance,
  width: number,
  height: number,
  wallInset: number
): ResolvedPropTransform {
  const s = clamp(prop.scale ?? 1, 0.3, 2.5);
  const inset = Math.max(0, wallInset);
  const innerW = Math.max(40, width - inset * 2);
  const innerH = Math.max(40, height - inset * 2);

  let wx = 0;
  let wy = 0;
  switch (prop.anchor) {
    case 'corner_tr':
      wx = width + prop.x;
      wy = prop.y;
      break;
    case 'corner_tl':
      wx = prop.x;
      wy = prop.y;
      break;
    case 'corner_br':
      wx = width + prop.x;
      wy = height + prop.y;
      break;
    case 'corner_bl':
      wx = prop.x;
      wy = height + prop.y;
      break;
    case 'floor_norm':
    default:
      wx = inset + clamp(prop.x, 0.02, 0.98) * innerW;
      wy = inset + clamp(prop.y, 0.02, 0.98) * innerH;
      break;
  }

  let rx = 50 * s;
  let ry = 50 * s;
  if (prop.type === 'basking_rock' || prop.type === 'water_feature') {
    rx = Math.max(12, prop.rx * s);
    ry = Math.max(12, prop.ry * s);
  } else if (prop.type === 'foliage') {
    rx = prop.frondLength * s * 0.5;
    ry = prop.frondLength * s * 0.35;
  }

  return { x: wx, y: wy, rx, ry, rotation: prop.rotation ?? 0, scale: s };
}

/**
 * Finds the first enabled prop matching a declarative behavior affordance (e.g. 'bask', 'drink').
 */
export function findPropByAffordance(
  props: readonly TerrariumPropInstance[],
  affordance: PropAffordance,
  width: number,
  height: number,
  wallInset: number
): { prop: TerrariumPropInstance; world: ResolvedPropTransform } | null {
  for (const prop of props) {
    if (!prop.enabled) continue;
    const spec = PROP_TYPE_REGISTRY[prop.type];
    if (spec?.affordances.includes(affordance)) {
      return {
        prop,
        world: resolvePropWorldTransform(prop, width, height, wallInset),
      };
    }
  }
  return null;
}

/**
 * Builds lightweight GPU warp capsules for floor props with `embedStrength > 0`,
 * allowing the WebGL substrate shader to visibly part wood chips around rocks & bowls!
 */
export function buildPropWarpCapsules(
  props: readonly TerrariumPropInstance[],
  width: number,
  height: number,
  wallInset: number
): PropWarpCapsule[] {
  const out: PropWarpCapsule[] = [];
  for (const prop of props) {
    if (!prop.enabled || prop.layer === 'over_snakes') continue;
    const embed = clamp(prop.embedStrength ?? 0, 0, 1);
    if (embed <= 0.02) continue;
    const t = resolvePropWorldTransform(prop, width, height, wallInset);
    // Represent ellipse as a short oriented capsule along its major axis
    const major = Math.max(t.rx, t.ry);
    const minor = Math.min(t.rx, t.ry);
    const halfSeg = Math.max(1, (major - minor) * 0.85);
    const axisAngle = t.rx >= t.ry ? t.rotation : t.rotation + Math.PI * 0.5;
    const dx = Math.cos(axisAngle) * halfSeg;
    const dy = Math.sin(axisAngle) * halfSeg;
    out.push({
      ax: t.x - dx,
      ay: t.y - dy,
      bx: t.x + dx,
      by: t.y + dy,
      radius: minor * 0.92,
      strengthScale: embed,
    });
  }
  return out;
}

/**
 * Draws a subtle recessed mulch contact depression right around an embedded floor prop
 * so it looks nestled INTO the wood-chip bed rather than pasted on top.
 */
function drawSubstrateEmbedRing(
  ctx: CanvasRenderingContext2D,
  rx: number,
  ry: number,
  embedStrength: number
): void {
  if (embedStrength <= 0.02) return;
  ctx.save();
  const maxR = Math.max(rx, ry);
  ctx.scale(rx / maxR, ry / maxR);
  const grad = ctx.createRadialGradient(0, 0, maxR * 0.72, 0, 0, maxR * 1.24);
  grad.addColorStop(0, `rgba(10, 6, 3, ${(0.52 * embedStrength).toFixed(3)})`);
  grad.addColorStop(0.55, `rgba(16, 10, 6, ${(0.36 * embedStrength).toFixed(3)})`);
  grad.addColorStop(0.82, `rgba(210, 165, 110, ${(0.08 * embedStrength).toFixed(3)})`);
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, maxR * 1.24, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawBaskingRockStatic(
  ctx: CanvasRenderingContext2D,
  prop: BaskingRockProp,
  world: ResolvedPropTransform,
  heatLampOn: boolean
): void {
  const { rx, ry } = world;
  const traceSlateShape = (scale = 1, ox = 0, oy = 0) => {
    ctx.beginPath();
    ctx.moveTo(ox - rx * 0.92 * scale, oy - ry * 0.18 * scale);
    ctx.bezierCurveTo(
      ox - rx * 0.72 * scale, oy - ry * 0.92 * scale,
      ox + rx * 0.25 * scale, oy - ry * 1.02 * scale,
      ox + rx * 0.85 * scale, oy - ry * 0.44 * scale
    );
    ctx.bezierCurveTo(
      ox + rx * 1.06 * scale, oy + ry * 0.14 * scale,
      ox + rx * 0.68 * scale, oy + ry * 0.95 * scale,
      ox - rx * 0.14 * scale, oy + ry * 0.94 * scale
    );
    ctx.bezierCurveTo(
      ox - rx * 0.82 * scale, oy + ry * 0.88 * scale,
      ox - rx * 1.04 * scale, oy + ry * 0.32 * scale,
      ox - rx * 0.92 * scale, oy - ry * 0.18 * scale
    );
    ctx.closePath();
  };

  ctx.save();
  ctx.translate(world.x, world.y);
  ctx.rotate(world.rotation);

  // Embedded mulch nestle crease
  drawSubstrateEmbedRing(ctx, rx, ry, clamp(prop.embedStrength, 0, 1));

  // Ground drop shadow
  const shadowOp = clamp(prop.shadowOpacity, 0, 0.9);
  if (shadowOp > 0.01) {
    traceSlateShape(1.03, 6, 8);
    ctx.fillStyle = `rgba(10, 8, 5, ${shadowOp.toFixed(3)})`;
    ctx.fill();
  }

  // Main weathered stone slab
  const slateGrad = ctx.createLinearGradient(-rx, -ry, rx, ry);
  slateGrad.addColorStop(0, heatLampOn ? prop.warmHex : prop.midHex);
  slateGrad.addColorStop(0.55, prop.midHex);
  slateGrad.addColorStop(1, prop.darkHex);
  traceSlateShape(1, 0, 0);
  ctx.fillStyle = slateGrad;
  ctx.fill();

  // Layered stepped slate plateau
  ctx.save();
  traceSlateShape(0.8, -4, -3);
  ctx.fillStyle = heatLampOn ? 'rgba(255, 240, 215, 0.09)' : 'rgba(220, 230, 245, 0.06)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(20, 18, 15, 0.25)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Natural hairline mineral fracture cracks
  const crack = clamp(prop.crackStrength, 0, 1);
  if (crack > 0.02) {
    ctx.strokeStyle = `rgba(22, 19, 16, ${(0.34 * crack).toFixed(3)})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-rx * 0.45, -ry * 0.22);
    ctx.lineTo(-rx * 0.08, -ry * 0.06);
    ctx.lineTo(rx * 0.34, ry * 0.26);
    ctx.moveTo(-rx * 0.08, -ry * 0.06);
    ctx.lineTo(rx * 0.22, -ry * 0.34);
    ctx.stroke();
  }
  ctx.restore();

  // Warm upper-left sun bevel highlight
  traceSlateShape(1, 0, 0);
  ctx.strokeStyle = heatLampOn ? 'rgba(255, 236, 198, 0.22)' : 'rgba(210, 224, 242, 0.14)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.restore();
}

function traceOrganicBasinContour(
  ctx: CanvasRenderingContext2D,
  rx: number,
  ry: number,
  scale = 1,
  ox = 0,
  oy = 0
): void {
  const segs = 16;
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    // Gentle organic hand-carved stone asymmetry (no rigid UFO ellipse!)
    const wobble =
      1 +
      Math.sin(a * 3 + 0.5) * 0.045 +
      Math.cos(a * 5 - 0.8) * 0.025 +
      Math.sin(a * 2 + 1.4) * 0.03;
    pts.push({
      x: ox + Math.cos(a) * rx * scale * wobble,
      y: oy + Math.sin(a) * ry * scale * wobble,
    });
  }
  const firstMidX = (pts[segs - 1].x + pts[0].x) * 0.5;
  const firstMidY = (pts[segs - 1].y + pts[0].y) * 0.5;
  ctx.beginPath();
  ctx.moveTo(firstMidX, firstMidY);
  for (let i = 0; i < segs; i++) {
    const curr = pts[i];
    const next = pts[(i + 1) % segs];
    ctx.quadraticCurveTo(curr.x, curr.y, (curr.x + next.x) * 0.5, (curr.y + next.y) * 0.5);
  }
  ctx.closePath();
}

function drawWaterFeatureStatic(
  ctx: CanvasRenderingContext2D,
  prop: WaterFeatureProp,
  world: ResolvedPropTransform
): void {
  const { rx: wrx, ry: wry } = world;
  ctx.save();
  ctx.translate(world.x, world.y);
  ctx.rotate(world.rotation);

  // Embedded mulch nestle crease
  drawSubstrateEmbedRing(ctx, wrx, wry, clamp(prop.embedStrength, 0, 1));

  // Soft ground drop shadow matching organic carved contour
  const shadowOp = clamp(prop.shadowOpacity, 0, 0.9);
  if (shadowOp > 0.01) {
    traceOrganicBasinContour(ctx, wrx, wry, 1.03, 5, 8);
    ctx.fillStyle = `rgba(10, 7, 4, ${shadowOp.toFixed(3)})`;
    ctx.fill();
  }

  // Outer hand-carved stoneware / river-rock wall
  const rimGrad = ctx.createLinearGradient(-wrx, -wry, wrx, wry);
  rimGrad.addColorStop(0, prop.rimLightHex);
  rimGrad.addColorStop(0.52, prop.rimDarkHex);
  rimGrad.addColorStop(1, '#2B251F');
  traceOrganicBasinContour(ctx, wrx, wry, 1, 0, 0);
  ctx.fillStyle = rimGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(20, 16, 12, 0.72)';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Subtle carved stone-strata / wheel-thrown glaze striations on the thick rim (no UFO dots!)
  ctx.save();
  traceOrganicBasinContour(ctx, wrx, wry, 0.98, 0, 0);
  ctx.clip();
  traceOrganicBasinContour(ctx, wrx, wry, 0.91, -1.2, -1.2);
  ctx.strokeStyle = 'rgba(255, 244, 224, 0.14)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Fine mineral chisel/vein streaks across the stone rim
  ctx.strokeStyle = 'rgba(22, 18, 14, 0.24)';
  ctx.lineWidth = 1.0;
  for (let i = 0; i < 9; i++) {
    const a = i * 0.71 + 0.3;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * wrx * 0.74, Math.sin(a) * wry * 0.74);
    ctx.lineTo(Math.cos(a + 0.18) * wrx * 1.02, Math.sin(a + 0.18) * wry * 1.02);
    ctx.stroke();
  }
  ctx.restore();

  // Inner carved lip drop shadow
  traceOrganicBasinContour(ctx, wrx, wry, 0.81, 0, 0);
  ctx.fillStyle = '#2B241E';
  ctx.fill();

  // Deep organic water basin (aspect-ratio-faithful)
  ctx.save();
  traceOrganicBasinContour(ctx, wrx, wry, 0.76, 1, 1.5);
  ctx.clip();

  const waterGrad = ctx.createRadialGradient(-wrx * 0.18, -wry * 0.18, 4, 0, 0, Math.max(wrx, wry) * 0.85);
  waterGrad.addColorStop(0, prop.waterLightHex);
  waterGrad.addColorStop(0.62, prop.waterDarkHex);
  waterGrad.addColorStop(1, '#162E2E');
  ctx.fillStyle = waterGrad;
  ctx.fillRect(-wrx, -wry, wrx * 2, wry * 2);

  // Subtle submerged river pebbles resting softly at the basin bottom
  ctx.fillStyle = 'rgba(18, 36, 36, 0.34)';
  ctx.beginPath();
  ctx.ellipse(-wrx * 0.24, wry * 0.18, wrx * 0.14, wry * 0.11, 0.3, 0, Math.PI * 2);
  ctx.ellipse(wrx * 0.22, -wry * 0.12, wrx * 0.11, wry * 0.09, -0.4, 0, Math.PI * 2);
  ctx.ellipse(wrx * 0.06, wry * 0.28, wrx * 0.09, wry * 0.07, 0.15, 0, Math.PI * 2);
  ctx.fill();

  // Soft inner water-lip shadow so water sits visibly recessed below the stone rim
  traceOrganicBasinContour(ctx, wrx, wry, 0.76, 1, 1.5);
  ctx.strokeStyle = 'rgba(10, 18, 18, 0.55)';
  ctx.lineWidth = 4.0;
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

function drawFernFrond(
  ctx: CanvasRenderingContext2D,
  length: number,
  darkColor: string,
  lightColor: string
): void {
  // Central stem
  ctx.strokeStyle = darkColor;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(length * 0.45, -14, length, -4);
  ctx.stroke();

  // Paired leaflets tapering toward tip
  const pairs = 9;
  for (let i = 1; i <= pairs; i++) {
    const t = i / (pairs + 1);
    const sx = length * t;
    const sy = -14 * 2 * t * (1 - t) - 4 * t * t;
    const leafLen = Math.sin(t * Math.PI) * 34 + 8;
    const leafW = Math.max(3, leafLen * 0.28);

    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(side * (0.78 - t * 0.22));
      ctx.fillStyle = i % 2 === 0 ? lightColor : darkColor;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(leafLen * 0.5, -leafW, leafLen, 0);
      ctx.quadraticCurveTo(leafLen * 0.5, leafW, 0, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
}

/**
 * Renders all enabled static `under_snakes` props into `staticCanvasRef` (0 ms/frame during play).
 */
export function renderStaticTerrariumProps(
  ctx: CanvasRenderingContext2D,
  props: readonly TerrariumPropInstance[],
  width: number,
  height: number,
  wallInset: number,
  heatLampOn: boolean
): void {
  for (const prop of props) {
    if (!prop.enabled || prop.layer !== 'under_snakes') continue;
    const world = resolvePropWorldTransform(prop, width, height, wallInset);
    if (prop.type === 'basking_rock') {
      drawBaskingRockStatic(ctx, prop, world, heatLampOn);
    } else if (prop.type === 'water_feature') {
      drawWaterFeatureStatic(ctx, prop, world);
    }
  }
}

/**
 * Renders animated dynamic prop passes for a specific z-layer:
 * - `'under_snakes'`: water surface caustics & shimmer (renders right above the water bowl, below snakes)
 * - `'over_snakes'`: overhanging swaying corner foliage (renders above snakes)
 */
export function renderDynamicTerrariumProps(
  ctx: CanvasRenderingContext2D,
  props: readonly TerrariumPropInstance[],
  width: number,
  height: number,
  wallInset: number,
  elapsedTotal: number,
  layerFilter?: 'under_snakes' | 'over_snakes'
): void {
  for (const prop of props) {
    if (!prop.enabled) continue;
    const isOver = prop.layer === 'over_snakes';
    if (layerFilter === 'under_snakes' && isOver) continue;
    if (layerFilter === 'over_snakes' && !isOver) continue;
    const world = resolvePropWorldTransform(prop, width, height, wallInset);

    if (prop.type === 'water_feature' && prop.shimmerStrength > 0.02) {
      const shimmer = clamp(prop.shimmerStrength, 0, 1);
      ctx.save();
      ctx.translate(world.x, world.y);
      ctx.rotate(world.rotation);

      // Clip caustics strictly inside the organic water basin (aspect-ratio faithful!)
      traceOrganicBasinContour(ctx, world.rx, world.ry, 0.74, 1, 1.5);
      ctx.clip();

      const t = elapsedTotal;
      const bw = world.rx * 0.74;
      const bh = world.ry * 0.74;

      // Drifting organic caustic light web ribbons
      ctx.lineCap = 'round';
      ctx.strokeStyle = `rgba(210, 248, 242, ${(0.22 * shimmer).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.2, Math.min(bw, bh) * 0.045);
      for (let r = 0; r < 3; r++) {
        const yOff = (r - 1) * bh * 0.44 + Math.sin(t * 0.9 + r * 2.1) * bh * 0.08;
        ctx.beginPath();
        for (let s = 0; s <= 10; s++) {
          const u = (s / 10) * 2 - 1;
          const cx = u * bw * 0.95;
          const cy =
            yOff +
            Math.sin(u * 4.2 + t * 1.25 + r * 1.9) * bh * 0.14 +
            Math.cos(u * 2.6 - t * 0.85 + r) * bh * 0.08;
          if (s === 0) ctx.moveTo(cx, cy);
          else ctx.lineTo(cx, cy);
        }
        ctx.stroke();
      }

      // Secondary intersecting caustic cells (soft bright nodes)
      ctx.strokeStyle = `rgba(235, 255, 250, ${(0.18 * shimmer).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.0, Math.min(bw, bh) * 0.032);
      for (let c = 0; c < 2; c++) {
        const xOff = (c === 0 ? -0.32 : 0.28) * bw + Math.cos(t * 0.75 + c * 2.4) * bw * 0.09;
        ctx.beginPath();
        for (let s = 0; s <= 8; s++) {
          const v = (s / 8) * 2 - 1;
          const cy = v * bh * 0.9;
          const cx = xOff + Math.sin(v * 3.8 - t * 1.1 + c * 2.2) * bw * 0.14;
          if (s === 0) ctx.moveTo(cx, cy);
          else ctx.lineTo(cx, cy);
        }
        ctx.stroke();
      }

      // Aspect-correct elliptical surface meniscus highlight (never distorted when rx != ry!)
      const driftX = Math.sin(t * 1.1) * bw * 0.05;
      const driftY = Math.cos(t * 0.85) * bh * 0.04;
      ctx.strokeStyle = `rgba(232, 252, 248, ${(0.34 * shimmer).toFixed(3)})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(
        -bw * 0.14 + driftX,
        -bh * 0.1 + driftY,
        bw * 0.56,
        bh * 0.52,
        0,
        Math.PI * 1.04,
        Math.PI * 1.54
      );
      ctx.stroke();

      ctx.restore();
    } else if (prop.type === 'foliage') {
      const count = Math.max(1, Math.min(5, Math.round(prop.frondCount)));
      const sway = Math.sin(elapsedTotal * 0.9 + world.x * 0.01) * clamp(prop.swayAmount, 0, 0.25);
      ctx.save();
      ctx.translate(world.x, world.y);
      ctx.rotate(world.rotation + sway);
      if (prop.shadowOpacity > 0.01) {
        ctx.shadowColor = `rgba(6, 5, 3, ${clamp(prop.shadowOpacity, 0, 0.85).toFixed(3)})`;
        ctx.shadowBlur = 10;
        ctx.shadowOffsetX = 4;
        ctx.shadowOffsetY = 6;
      }
      for (let i = 0; i < count; i++) {
        if (i > 0) ctx.rotate(0.26);
        const len = Math.max(40, prop.frondLength * world.scale * (1 - i * 0.18));
        drawFernFrond(ctx, len, prop.leafDarkHex, prop.leafLightHex);
      }
      ctx.restore();
    }
  }
}

/**
 * Validates and normalizes an array of props loaded from JSON/localStorage, falling back cleanly.
 */
export function normalizeTerrariumProps(raw: unknown): TerrariumPropInstance[] {
  if (!Array.isArray(raw)) return DEFAULT_TERRARIUM_PROPS.map((p) => ({ ...p }));
  const valid: TerrariumPropInstance[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<TerrariumPropInstance>;
    if (!obj.type || !(obj.type in PROP_TYPE_REGISTRY)) continue;
    const base = PROP_TYPE_REGISTRY[obj.type].createDefault(
      typeof obj.id === 'string' && obj.id.trim() ? obj.id : `${obj.type}_${valid.length + 1}`
    );
    valid.push({ ...base, ...obj } as TerrariumPropInstance);
  }
  return valid;
}
