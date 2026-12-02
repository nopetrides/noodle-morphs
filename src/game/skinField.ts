import { getDerivedSnakeAnatomyMetrics } from './snakeAnatomyConfig';
import type {
  DorsalBiasRegion,
  FieldContribution,
  FieldOperation,
  SkinDebugStage,
  SkinFieldParams,
  SkinFieldPrimitiveId,
  SkinPhenotypeSpec,
  SnakePalette,
} from './types';

export const SKIN_GENERATOR_VERSION = 3;
export const DEFAULT_VALLEY_RADIUS = 0.24;

/**
 * Common interface for all procedural, analytical, and authored grayscale/SDF skin fields.
 * Coordinates: u in [0, 1] (snout -> tail), v in [-1, 1] (left flank -> dorsal 0 -> right flank).
 * Returns a scalar value nominally in [0, 1].
 */
export interface SkinField {
  sample(u: number, v: number, seed: number, params?: Record<string, number>): number;
}

export interface EvaluatedSkinSample {
  /** Combined continuous scalar field F(u, v) in [0, 1] */
  rawField: number;
  /** Thresholded primary dark/pattern mask M(u, v) in [0, 1] */
  primaryMask: number;
  /** Secondary interior blush / flank-flame mask in [0, 1] */
  secondaryMask: number;
  /** Third pigment region mask (Pattern Split core, e.g. Milk Band crimson or Denim top-stitching) in [0, 1] */
  accentMask: number;
  /** Fourth pigment region mask (Base Split core inside light regions) in [0, 1] */
  baseAccentMask: number;
  /** Independent speckle / freckle flecking mask (Banana freckles, granite specks, etc.) in [0, 1] */
  speckleMask: number;
  /** Per-paver tonal variation for Cobblestone cellular_pavers (0.5 neutral, independent of accentMask) */
  stoneShade: number;
  /** Regional pigment suppression mask (Calico high-white flanks + Piebald patches) in [0, 1] */
  suppressionMask: number;
  /** Independent diamond scale relief height in [0, 1] */
  scaleHeight: number;
  /** Independent scale directional shading factor in [-1, 1] */
  scaleShade: number;
}

// --- Deterministic Fast Math & Multiscale Noise (GLSL-portable, zero DOM deps) ---

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const denom = edge1 - edge0;
  if (Math.abs(denom) < 1e-6) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / denom, 0, 1);
  return t * t * (3 - 2 * t);
}

/** Smooth polynomial maximum (organic union of two fields) */
export function smin(a: number, b: number, k = 0.12): number {
  const h = clamp(0.5 + (0.5 * (b - a)) / Math.max(1e-4, k), 0, 1);
  return lerp(b, a, h) - k * h * (1 - h);
}

export function smax(a: number, b: number, k = 0.12): number {
  return -smin(-a, -b, k);
}

function hash2D(ix: number, iy: number, seed: number): number {
  const s = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453123;
  return s - Math.floor(s);
}

function hash2DB(ix: number, iy: number, seed: number): number {
  const s = Math.sin(ix * 269.5 + iy * 183.3 + seed * 113.1) * 28461.1923;
  return s - Math.floor(s);
}

/** Deterministic 2D value noise in [0, 1] */
export function valueNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const a = hash2D(ix, iy, seed);
  const b = hash2D(ix + 1, iy, seed);
  const c = hash2D(ix, iy + 1, seed);
  const d = hash2D(ix + 1, iy + 1, seed);

  return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
}

/** 3-octave deterministic fBm in [0, 1] */
export function fbm2D(x: number, y: number, seed: number, octaves = 3): number {
  let value = 0;
  let amp = 0.55;
  let freq = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    value += amp * valueNoise2D(x * freq, y * freq, seed + o * 17.3);
    norm += amp;
    amp *= 0.5;
    freq *= 2.04;
  }
  return value / norm;
}

// --- Authored Grayscale / SDF Map Registry (supports arbitrary custom maps in the same interface) ---

interface RegisteredGrayscaleMap {
  width: number;
  height: number;
  data: Float32Array;
}

const authoredMaps = new Map<string, RegisteredGrayscaleMap>();

export function registerGrayscaleMapField(
  id: string,
  width: number,
  height: number,
  data: Float32Array
): void {
  authoredMaps.set(id, { width, height, data });
}

export function unregisterGrayscaleMapField(id: string): void {
  authoredMaps.delete(id);
}

export function getRegisteredGrayscaleMap(
  id: string | undefined
): Readonly<RegisteredGrayscaleMap> | null {
  if (!id) return null;
  return authoredMaps.get(id) ?? null;
}

function sampleGrayscaleMap(id: string | undefined, u: number, v: number): number {
  if (!id) return 0.5;
  const map = authoredMaps.get(id);
  if (!map || map.width < 1 || map.height < 1) return 0.5;
  const fx = clamp(u, 0, 1) * (map.width - 1);
  const fy = clamp(v * 0.5 + 0.5, 0, 1) * (map.height - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(map.width - 1, x0 + 1);
  const y1 = Math.min(map.height - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const s00 = map.data[y0 * map.width + x0] ?? 0.5;
  const s10 = map.data[y0 * map.width + x1] ?? 0.5;
  const s01 = map.data[y1 * map.width + x0] ?? 0.5;
  const s11 = map.data[y1 * map.width + x1] ?? 0.5;
  return lerp(lerp(s00, s10, tx), lerp(s01, s11, tx), ty);
}

// --- Core Ball Python Bilateral Voronoi-Edge Skeleton Field ---

interface VoronoiSkeletonSample {
  /** Scalar network field: ~1 on dark connected ridges, ~0 inside light flank alien-head cells */
  networkValue: number;
  /** Subtractive eye-dot lift inside each flank cell (0 outside eyes, ~1 inside eyes) */
  eyeValue: number;
  /** Cell interior radial factor (1 at cell center, 0 on dark border) for blushing */
  cellInterior: number;
}

/**
 * Evaluates a structured bilateral Voronoi/cellular skeleton in (u, v) space:
 * - Places jittered flank alien-head cell centers along left (v ~ -0.60) and right (v ~ +0.60) flanks.
 * - `d_edge = F2 - F1` forms the connected dark dorsal & lateral bridge network.
 * - Adjusting `coverage` erodes/dilates this single continuous field across:
 *   GHI/Black Pastel -> Classic Normal -> Mojave -> Enchi -> Spider -> Pinstripe!
 */
interface VoronoiGroupTable {
  minCi: number;
  countCi: number;
  groupOf: Int32Array;
  spansDorsal: Uint8Array;
}

const VORONOI_GROUP_CACHE = new Map<string, VoronoiGroupTable>();
const VORONOI_GROUP_CACHE_LIMIT = 64;

/**
 * Deterministically pre-computes Voronoi cell groups (connected components of 1..3 cells)
 * via Union-Find before sampling the field. Neighboring seeds in the same group share a groupId
 * so competing-group F2 - F1 mathematically removes their internal boundary while preserving
 * outer ridges and continuous interior elevation peaks for Selective Peak Inversion.
 */
function getVoronoiGroupTable(
  seed: number,
  cellConnectivity: number,
  minCi: number,
  maxCi: number
): VoronoiGroupTable {
  const conn = clamp(cellConnectivity, 0, 1);
  const key = `${seed.toFixed(5)}|${conn.toFixed(4)}|${minCi}|${maxCi}`;
  const cached = VORONOI_GROUP_CACHE.get(key);
  if (cached) return cached;

  const countCi = Math.max(1, maxCi - minCi + 1);
  const total = countCi * 2;
  const parent = new Int32Array(total);
  const size = new Int32Array(total);
  const sideMask = new Uint8Array(total);

  for (let i = 0; i < total; i++) {
    parent[i] = i;
    size[i] = 1;
    sideMask[i] = (i & 1) === 0 ? 1 : 2;
  }

  const find = (x: number): number => {
    let r = x;
    while (parent[r] !== r) r = parent[r];
    let cur = x;
    while (parent[cur] !== r) {
      const nxt = parent[cur];
      parent[cur] = r;
      cur = nxt;
    }
    return r;
  };

  const maxGroupSize = conn > 0.6 ? 3 : 2;
  const tryUnion = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return;
    if (size[ra] + size[rb] > maxGroupSize) return;
    if (ra < rb) {
      parent[rb] = ra;
      size[ra] += size[rb];
      sideMask[ra] |= sideMask[rb];
    } else {
      parent[ra] = rb;
      size[rb] += size[ra];
      sideMask[rb] |= sideMask[ra];
    }
  };

  if (conn > 0.0001) {
    const nodeIdx = (ci: number, sideIdx: number) => (ci - minCi) * 2 + sideIdx;
    for (let ci = minCi; ci <= maxCi; ci++) {
      // Spatially varying regional connectivity along the body so unmerged normal alien heads
      // naturally coexist with cross-dorsal & multi-cell merged regions on the same snake
      const regConn = fbm2D(ci * 0.28 + 3.1, 1.7, seed + 88.1, 2);
      const localConn = clamp(conn * (0.35 + 1.15 * regConn), 0, 1);

      // 1) Direct cross-dorsal bridge: (ci, left) <-> (ci, right)
      if (hash2D(ci, 101, seed + 13.7) < localConn * 0.62) {
        tryUnion(nodeIdx(ci, 0), nodeIdx(ci, 1));
      }

      if (ci < maxCi) {
        // 2) Diagonal cross-dorsal bridge: (ci, left) <-> (ci+1, right) or (ci, right) <-> (ci+1, left)
        const diagRollA = hash2D(ci, 107, seed + 29.3);
        if (diagRollA < localConn * 0.42) {
          tryUnion(nodeIdx(ci, 0), nodeIdx(ci + 1, 1));
        }
        const diagRollB = hash2DB(ci, 109, seed + 37.9);
        if (diagRollB < localConn * 0.42) {
          tryUnion(nodeIdx(ci, 1), nodeIdx(ci + 1, 0));
        }

        // 3) Longitudinal same-flank merge: (ci, side) <-> (ci+1, side)
        if (hash2D(ci, 113, seed + 47.1) < localConn * 0.34) {
          tryUnion(nodeIdx(ci, 0), nodeIdx(ci + 1, 0));
        }
        if (hash2D(ci, 127, seed + 53.3) < localConn * 0.34) {
          tryUnion(nodeIdx(ci, 1), nodeIdx(ci + 1, 1));
        }
      }
    }
  }

  const groupOf = new Int32Array(total);
  const spansDorsal = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    const r = find(i);
    groupOf[i] = r;
    spansDorsal[i] = sideMask[r] === 3 ? 1 : 0;
  }

  const table: VoronoiGroupTable = { minCi, countCi, groupOf, spansDorsal };
  if (VORONOI_GROUP_CACHE.size >= VORONOI_GROUP_CACHE_LIMIT) {
    const oldest = VORONOI_GROUP_CACHE.keys().next().value;
    if (oldest !== undefined) VORONOI_GROUP_CACHE.delete(oldest);
  }
  VORONOI_GROUP_CACHE.set(key, table);
  return table;
}

function sampleBilateralVoronoiSkeleton(
  u: number,
  v: number,
  seed: number,
  frequency: number,
  aspectRatio: number,
  symmetry: number,
  eyeCount: number,
  eyeStrength: number,
  widthContrast = 0,
  baseTaper = 0,
  crownNotch = 0,
  localWidthVariation = 0,
  regionalCoherence = 0,
  seedMobility = 0,
  cellConnectivity = 0,
  frequencyU = 1,
  frequencyV = 1
): VoronoiSkeletonSample {
  const mobility = clamp(seedMobility, 0, 1);
  const connectivity = clamp(cellConnectivity, 0, 1);
  const effFreqU = Math.max(0.25, frequencyU);
  const effFreqV = Math.max(0.25, frequencyV);
  // Seed mobility relaxes bilateral symmetry alignment independently of cell grouping
  const effSymmetry = clamp(symmetry * (1 - mobility * 0.65), 0, 1);

  // Longitudinal & lateral cell grid scale (independent horizontal U and vertical V frequency!)
  const uScale = Math.max(3.5, (11.2 * frequency * effFreqU) / Math.max(0.5, Math.sqrt(aspectRatio)));
  const ux = u * uScale;
  const vScale = Math.max(0.45, Math.sqrt(aspectRatio) * effFreqV);

  // Organic lateral spine meander so the dark dorsal bridge weaves naturally rather than running ruler-straight
  const spineWeave = (fbm2D(u * 5.8, 0.5, seed + 4.2, 2) - 0.5) * 0.26 * (1 - effSymmetry * 0.72);
  const vy = (v + spineWeave) * vScale;

  // Bilateral flank centers sit at +/- 0.60 * vScale
  const flankY = 0.6 * vScale;
  const baseCell = Math.floor(ux);

  const hasWidthMod = widthContrast > 0.0001 || localWidthVariation > 0.0001;
  // Wider neighborhood when width modulation, seed mobility, or multi-cell grouping is active
  // so competing-group F2 always finds the nearest external group accurately
  const dcRadius = hasWidthMod || mobility > 0.05 || connectivity > 0.001 ? 2 : 1;

  // Fetch pre-established deterministic Voronoi group table when cellConnectivity > 0
  let groupTable: VoronoiGroupTable | null = null;
  if (connectivity > 0.0001) {
    const minCi = -4;
    const maxCi = Math.max(Math.ceil(uScale) + 6, baseCell + dcRadius + 2);
    groupTable = getVoronoiGroupTable(seed, connectivity, minCi, maxCi);
  }

  let d1 = 1e9;
  let d2 = 1e9;
  let nearestGroup = -1;
  let nearestSpansDorsal = false;
  let nearestDu = 0;
  let nearestDv = 0;
  let nearestSide = 1;
  let nearestId = 0;
  let nearestCellWidth = 1;

  // Check nearby longitudinal cells on both flanks
  for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
    const side = sideIdx === 0 ? -1 : 1;
    // Symmetry 0 = classic alternating/staggered flanks; symmetry 1 = aligned flanks
    const sidePhase = side > 0 ? (1 - effSymmetry) * 0.48 : 0;

    for (let dc = -dcRadius; dc <= dcRadius; dc++) {
      const ci = baseCell + dc;
      // Use mirrored jitter when symmetry approaches 1
      const jitterKeyY = effSymmetry > 0.7 ? 1 : sideIdx + 1;

      // Spatially varying seed mobility along the snake
      let localMob = 0;
      if (mobility > 0.0001) {
        const regM = fbm2D(ci * 0.28 + 1.9, 2.3, seed + 88.1, 2);
        localMob = clamp(mobility * (0.4 + 1.15 * regM), 0, 1);
      }

      const jxSpan = 0.44 + localMob * 0.42;
      const jySpan = 0.24 + localMob * 0.62;
      const jx = (hash2D(ci, jitterKeyY, seed) - 0.5) * jxSpan * (1 - effSymmetry * 0.45);
      const jy = (hash2DB(ci, jitterKeyY, seed) - 0.5) * jySpan;

      // Per-cell organic weight/size variance (broadens with seedMobility)
      const weightSpan = 0.26 + localMob * 0.44;
      const sizeScale = (1 - weightSpan * 0.46) + hash2D(ci + 19, jitterKeyY + 7, seed) * weightSpan;

      // Per-cell aspect ratio variation when seedMobility is active
      const cellAspect =
        localMob > 0.0001
          ? 1 + (hash2DB(ci + 71, jitterKeyY + 19, seed) - 0.5) * 0.62 * localMob
          : 1;

      let cellWidth = 1;
      if (hasWidthMod) {
        // Alternating width contrast: even/odd cells shift shared boundaries without overlap
        const parity = (ci & 1) === 0 ? 1 : -1;
        const altTerm = parity * widthContrast * 0.28;

        // Deterministic per-cell width draw with occasional substantially wider heads
        let seededTerm = 0;
        if (localWidthVariation > 0.0001) {
          const r1 = hash2D(ci + 37, jitterKeyY + 13, seed);
          const r2 = hash2DB(ci + 53, jitterKeyY + 29, seed);
          const baseLocal = (r1 - 0.5) * 0.56;
          const wideBurst = smoothstep(0.68, 0.96, r2) * 0.48;
          const localRaw = baseLocal + wideBurst - 0.07;

          if (regionalCoherence > 0.0001) {
            const regionalRaw =
              (fbm2D(ci * 0.24 + 4.1, jitterKeyY * 1.9, seed + 67.3, 2) - 0.5) * 0.88;
            seededTerm =
              localWidthVariation *
              lerp(localRaw, localRaw * 0.45 + regionalRaw * 0.85, regionalCoherence);
          } else {
            seededTerm = localWidthVariation * localRaw;
          }
        }

        cellWidth = clamp(Math.exp(altTerm + seededTerm), 0.72, 1.72);
      }

      // Cross-dorsal seed drift: lets selected cells migrate toward/across the dorsal midline (v = 0)
      let dorsalCrossPull = 0;
      if (localMob > 0.08) {
        const crossRoll = hash2D(ci + 11, sideIdx + 41, seed + 17.3);
        const pullGate = smoothstep(0.58 - localMob * 0.34, 0.92 - localMob * 0.14, crossRoll);
        dorsalCrossPull = pullGate * localMob * 0.92 * flankY;
      }

      const cx = ci + 0.5 + sidePhase + jx;
      const cy = side * (flankY - dorsalCrossPull + jy * vScale);

      const du = ux - cx;
      const dv = (vy - cy) * 1.12 * cellAspect;
      const dist = Math.hypot(hasWidthMod ? du / cellWidth : du, dv) * sizeScale;
      const cellId = ci * 3 + sideIdx;

      // Resolve deterministic group ID for this candidate seed
      let groupId = cellId;
      let spansDorsal = false;
      if (groupTable) {
        const localCi = ci - groupTable.minCi;
        if (localCi >= 0 && localCi < groupTable.countCi) {
          const nIdx = localCi * 2 + sideIdx;
          groupId = groupTable.groupOf[nIdx];
          spansDorsal = groupTable.spansDorsal[nIdx] === 1;
        }
      }

      // Exact single-pass Grouped Voronoi invariant:
      // d1 = nearest seed overall (group = nearestGroup)
      // d2 = nearest COMPETING seed with groupId !== nearestGroup!
      if (dist < d1) {
        if (groupId !== nearestGroup) {
          d2 = d1;
        }
        d1 = dist;
        nearestGroup = groupId;
        nearestSpansDorsal = spansDorsal;
        nearestDu = du;
        nearestDv = vy - cy;
        nearestSide = side;
        nearestId = cellId;
        nearestCellWidth = cellWidth;
      } else if (groupId !== nearestGroup && dist < d2) {
        d2 = dist;
      }
    }
  }

  // Exact competing-group Voronoi ridge distance: internal boundaries between grouped seeds
  // mathematically vanish (edgeDist > 0 across their shared interior) while outer boundaries stay 0!
  const edgeDist = Math.max(0, d2 - d1);

  // Soft dorsal constraint: automatically releases inside cross-dorsal merged groups so connected
  // markings span cleanly across v = 0 without an artificial spine shadow, while unmerged normal
  // alien heads along the same snake keep their classic dorsal anchor!
  const crossRelease = nearestSpansDorsal ? smoothstep(0.03, 0.24, edgeDist) : 0;
  const dorsalAnchor = Math.exp(-Math.pow((v + spineWeave) / 0.42, 2)) * 0.14 * (1 - crossRelease);
  // Open the very lower flank edge slightly so alien heads breathe toward the belly
  const bellyOpenBase = smoothstep(0.75, 1.0, Math.abs(v)) * 0.18;
  const bellyOpen = baseTaper > 0.0001 ? bellyOpenBase * (1 - baseTaper * 0.85) : bellyOpenBase;

  // Base Taper: widen dark ridges progressively toward outer flank edges while keeping dorsal crowns broad
  let ridgeSpan = 0.56;
  if (baseTaper > 0.0001) {
    const absV = Math.abs(v + spineWeave * 0.5);
    const taperProfile = smoothstep(0.36, 0.96, absV);
    ridgeSpan = 0.56 * (1 + baseTaper * taperProfile * 1.05);
  }

  // Core continuous heightmap in (0, 1]: 1.0 on dark ridges, smoothly descending via exponential decay
  // all the way to the deepest center of each light pocket (zero flat 0.0 clamping plateaus!)
  // Calibrated so exp(-1.44 * 0.54) = 0.46 matches the exact classic contour boundary.
  const normEdge = edgeDist / Math.max(0.05, ridgeSpan);
  let networkValue = clamp(Math.exp(-1.44 * normEdge) + dorsalAnchor - bellyOpen, 0, 1);

  // Continuous multi-peak & saddle topology inside light pockets:
  // Wider cells with higher crownNotch naturally bifurcate into twin peaks separated by a central saddle,
  // while narrower or rounded cells (e.g. Mojave) favor a single broad peak. Individual markings along
  // the same snake vary continuously (0 eyes, 1 eye, connected dumbbell eye, or 2 separated eyes)
  // purely from the underlying scalar field + Selective Peak Inversion!
  const pocketInterior = smoothstep(0.48, 0.95, normEdge) * (1 - smoothstep(0.68, 0.88, Math.abs(v)));
  if (pocketInterior > 0.001 && crownNotch > 0.001 && u > 0.10 && u < 0.88) {
    const normU = nearestDu / Math.max(0.68, nearestCellWidth);
    const normV = (nearestDv + nearestSide * 0.04 * vScale) / Math.max(0.2, vScale);
    const cellRoll = hash2D(nearestId, 53, seed);
    const asymRoll = (hash2DB(nearestId, 59, seed) - 0.5) * 0.14;
    // Wider cells + higher crownNotch favor twin peaks; lower crownNotch (Mojave) favors singular peaks
    const widthDrive = smoothstep(0.84, 1.24, nearestCellWidth);
    const bifurcateAmt = clamp(crownNotch * (0.45 + 0.75 * widthDrive) * (0.45 + 0.85 * cellRoll), 0, 1.0);

    // Gentle central saddle (raises networkValue slightly = dips lightField between twin peaks)
    const saddleEnv =
      Math.exp(-Math.pow((normU + asymRoll * 0.5) / 0.14, 2)) *
      Math.exp(-Math.pow(normV / 0.44, 2));
    // Twin shoulder peaks flanking the saddle (lowers networkValue slightly = lifts lightField peaks)
    const peakSep = 0.24 + (hash2D(nearestId, 61, seed) - 0.5) * 0.05;
    const lobeL = Math.exp(-Math.pow((normU + peakSep + asymRoll) / 0.16, 2));
    const lobeR = Math.exp(-Math.pow((normU - peakSep + asymRoll) / 0.16, 2));
    const twinEnv = Math.max(lobeL, lobeR) * Math.exp(-Math.pow(normV / 0.42, 2));
    // Singular center peak boost for cells with low bifurcation (Mojave keyholes!)
    const singleEnv =
      Math.exp(-Math.pow((normU + asymRoll * 0.4) / 0.22, 2)) *
      Math.exp(-Math.pow(normV / 0.44, 2));

    const peakSculpt =
      bifurcateAmt * (saddleEnv * 0.14 - twinEnv * 0.09) -
      (1 - bifurcateAmt) * singleEnv * 0.07;
    networkValue = clamp(networkValue + pocketInterior * peakSculpt, 0.01, 1);
  }

  // Crown Notch: indent dorsal-facing edge of broader crowns & round shoulders on either side
  if (crownNotch > 0.0001) {
    const dorsalDir = (-nearestSide * nearestDv) / vScale;
    if (dorsalDir > 0.0) {
      const notchRoll = hash2D(nearestId, 41, seed);
      const breadthGate = smoothstep(0.84, 1.16, nearestCellWidth);
      const cellNotchSelect = smoothstep(0.28, 0.68, notchRoll);
      const cellNotchStrength =
        crownNotch * clamp(breadthGate * (0.35 + 0.85 * cellNotchSelect), 0, 1.2);

      if (cellNotchStrength > 0.001) {
        const normU = nearestDu / Math.max(0.7, nearestCellWidth);
        // Deep localized V/U cleft at top center of dorsal crown
        const indentU = Math.exp(-Math.pow(normU / 0.14, 2));
        const indentV =
          smoothstep(0.02, 0.26, dorsalDir) * (1 - smoothstep(0.54, 0.78, dorsalDir));
        const notchIndent = indentU * indentV * 0.72;

        // Two rounded light shoulders flanking the cleft to form a heart silhouette
        const shoulderU = Math.exp(-Math.pow((Math.abs(normU) - 0.25) / 0.15, 2));
        const shoulderV =
          smoothstep(0.01, 0.22, dorsalDir) * (1 - smoothstep(0.46, 0.7, dorsalDir));
        const shoulderRound = shoulderU * shoulderV * 0.28;

        networkValue = clamp(networkValue + cellNotchStrength * (notchIndent - shoulderRound), 0, 1);
      }
    }
  }

  const cellInterior = clamp(edgeDist / 0.48, 0, 1);

  // Subtractive interior eye SDFs (0 = Enchi/Spider/Pinstripe, 1 = Mojave/Black Pastel, 2 = Classic Normal)
  let eyeValue = 0;
  if (eyeCount >= 0.4 && eyeStrength > 0.01 && u > 0.12 && u < 0.86) {
    // Shift eyes slightly dorsal-ward inside each alien head cutout with gentle organic per-cell jitter
    const eyeJitterU = (hash2D(nearestId, 13, seed) - 0.5) * 0.07;
    const eyeJitterV = (hash2DB(nearestId, 17, seed) - 0.5) * 0.06;
    const eyeV = nearestDv + nearestSide * 0.06 * vScale + eyeJitterV;
    const dotRadius = 0.122 * (0.72 + eyeStrength * 0.42);

    if (eyeCount >= 1.5) {
      // Classic Ball Python twin dark eye dots (occasionally 1 dot on ~26% of heads for natural variety)
      const hasTwin = hash2D(nearestId, 9, seed) > 0.26;
      if (hasTwin) {
        const sep = 0.155 + (hash2D(nearestId, 23, seed) - 0.5) * 0.04;
        const dLeft = Math.hypot((nearestDu + sep + eyeJitterU) * 1.06, (eyeV - 0.015) * 1.28);
        const dRight = Math.hypot((nearestDu - sep + eyeJitterU) * 1.06, (eyeV + 0.015) * 1.28);
        // Graded continuous peak heights per eye so lowering coverage naturally erodes weaker eyes
        // before stronger ones (pure scalar-field math, no discrete eyeCount hacks needed!)
        const peakA = 0.78 + hash2D(nearestId, 31, seed) * 0.22;
        const peakB = 0.56 + hash2DB(nearestId, 37, seed) * 0.26;
        const eLeft = (1 - smoothstep(dotRadius * 0.62, dotRadius * 1.15, dLeft)) * peakA;
        const eRight = (1 - smoothstep(dotRadius * 0.62, dotRadius * 1.15, dRight)) * peakB;
        eyeValue = Math.max(eLeft, eRight) * eyeStrength;
      } else {
        const dSingle = Math.hypot((nearestDu + eyeJitterU) * 0.88, eyeV * 1.22);
        const peakS = 0.74 + hash2D(nearestId, 31, seed) * 0.24;
        eyeValue = (1 - smoothstep(dotRadius * 0.7, dotRadius * 1.24, dSingle)) * peakS * eyeStrength;
      }
    } else {
      // Single centered keyhole eye (Mojave / Lesser / Black Pastel)
      const dSingle = Math.hypot((nearestDu + eyeJitterU) * 0.9, eyeV * 1.18);
      const rKey = dotRadius * 1.18;
      eyeValue = (1 - smoothstep(rKey * 0.64, rKey * 1.18, dSingle)) * eyeStrength;
    }
  }

  return { networkValue, eyeValue, cellInterior };
}

// --- Library of Pluggable Composable SkinField Primitives ---

export const SKIN_FIELD_PRIMITIVES: Record<SkinFieldPrimitiveId, SkinField> = {
  voronoi_network: {
    sample(u, v, seed, p) {
      const res = sampleBilateralVoronoiSkeleton(
        u,
        v,
        seed,
        p?.frequency ?? 1,
        p?.aspectRatio ?? 1,
        p?.symmetry ?? 0.2,
        p?.eyeCount ?? 2,
        p?.eyeStrength ?? 0.85,
        p?.widthContrast ?? 0,
        p?.baseTaper ?? 0,
        p?.crownNotch ?? 0,
        p?.localWidthVariation ?? 0,
        p?.regionalCoherence ?? 0,
        p?.seedMobility ?? 0,
        p?.cellConnectivity ?? 0,
        p?.frequencyU ?? 1,
        p?.frequencyV ?? 1
      );
      return clamp(Math.max(res.networkValue, res.eyeValue * 0.88), 0, 1);
    },
  },

  longitudinal_waves: {
    sample(u, v, seed, p) {
      // Twin dorsal tracks + optional stuttering dashes (Pinstripe / Cypress / Trackline)
      const trackOffset = p?.trackOffset ?? 0.28;
      const trackWidth = p?.trackWidth ?? 0.13;
      const dotted = p?.dotted ?? 0;
      const dashFreq = (p?.frequency ?? 1) * 14;
      const absV = Math.abs(v);
      const railDist = Math.abs(absV - trackOffset);
      let val = 1 - smoothstep(trackWidth * 0.45, trackWidth * 1.25, railDist);
      if (dotted > 0.25) {
        // Signature "-o-o-o-" dashed dorsal bead rhythm
        const wave = Math.cos(u * Math.PI * 2 * dashFreq + seed * 9);
        const bead = 1 - smoothstep(0.14, 0.28, absV);
        const dotPulse = smoothstep(0.25, 0.7, wave);
        val = Math.max(val * (0.45 + 0.55 * (1 - dotPulse)), bead * dotPulse * dotted);
      }
      return clamp(val, 0, 1);
    },
  },

  transverse_waves: {
    sample(u, _v, seed, p) {
      // Repeating transverse bands along body length (Milk Band / Crossbar)
      const freq = (p?.frequency ?? 1) * 11.5;
      const phase = (p?.phase ?? 0) + seed * Math.PI * 2;
      return 0.5 + 0.5 * Math.cos(2 * Math.PI * freq * u + phase);
    },
  },

  angled_waves: {
    sample(u, v, seed, p) {
      // Marching arrowhead chevrons along spine (Chevron custom gene)
      const freq = (p?.frequency ?? 1) * 10.5;
      const slant = p?.slant ?? 0.085;
      const phase = (p?.phase ?? 0) + seed * Math.PI * 2;
      const arg = 2 * Math.PI * freq * (u - slant * Math.abs(v)) + phase;
      return 0.5 + 0.5 * Math.cos(arg);
    },
  },

  radial_rings: {
    sample(u, v, seed, p) {
      // Concentric double-window dorsal rings / saddles (Bullring / Saddler)
      const freq = (p?.frequency ?? 1) * 10.5;
      const style = p?.style ?? 0; // 0 = bullring double windows, 1 = saddler twin-dot oval
      const cellU = ((u * freq + seed * 3) % 1 + 1) % 1 - 0.5;
      const outer = Math.hypot(cellU * 1.65, v * 0.92);
      const outerMask = 1 - smoothstep(0.62, 0.78, outer);
      if (style >= 0.5) {
        // Saddler: dark oval with twin light windows & tiny center dots
        const dWin = Math.min(Math.hypot(cellU * 2.1, (v - 0.4) * 2.2), Math.hypot(cellU * 2.1, (v + 0.4) * 2.2));
        const winCut = 1 - smoothstep(0.32, 0.46, dWin);
        const dot = 1 - smoothstep(0.11, 0.2, dWin);
        return clamp(outerMask * (1 - winCut * 0.85) + dot * 0.85, 0, 1);
      }
      // Bullring: bold dark ellipse hollowed by twin bright windows
      const dWin = Math.min(Math.hypot(cellU * 2.1, (v - 0.34) * 1.9), Math.hypot(cellU * 2.1, (v + 0.34) * 1.9));
      const winCut = 1 - smoothstep(0.36, 0.52, dWin);
      return clamp(outerMask * (1 - winCut * 0.92), 0, 1);
    },
  },

  radial_teardrops: {
    sample(u, v, seed, p) {
      // Fine dorsal line + alternating lateral teardrop beads (Raindrop)
      const freq = (p?.frequency ?? 1) * 11;
      const spineLine = 1 - smoothstep(0.08, 0.16, Math.abs(v));
      const idx = Math.floor(u * freq);
      const localU = u * freq - idx - 0.5;
      const side = idx % 2 === 0 ? 1 : -1;
      const dDrop = Math.hypot(localU * 1.5, (v - side * 0.44) * 1.9 + seed * 0.001);
      const drop = 1 - smoothstep(0.32, 0.52, dDrop);
      return clamp(Math.max(spineLine * 0.9, drop), 0, 1);
    },
  },

  cellular_pavers: {
    sample(u, v, seed, p) {
      // Interlocking running-bond granite/slate cobblestone pavers with dark mortar grooves
      const uFreq = (p?.frequency ?? 1) * 16;
      const vCourses = 3.0;
      const row = Math.floor((v * 0.5 + 0.5) * vCourses);
      const stagger = (row % 2) * 0.5;
      const gu = u * uFreq + stagger;
      const gv = (v * 0.5 + 0.5) * vCourses;
      const fu = gu - Math.floor(gu);
      const fv = gv - Math.floor(gv);
      // Slight rounded paver corner distance to cell edge
      const du = Math.min(fu, 1 - fu);
      const dv = Math.min(fv, 1 - fv);
      const cornerEdge = Math.min(du, dv) + (hash2D(Math.floor(gu), row, seed) - 0.5) * 0.03;
      // High value (1.0) in dark mortar groove, low value (0.0) on stone face
      return 1 - smoothstep(0.07, 0.15, cornerEdge);
    },
  },

  magma_fissures: {
    sample(u, v, seed, p) {
      // Sharp glowing volcanic cracks via ridged fBm (Lava)
      const freq = (p?.frequency ?? 1) * 9;
      const n1 = fbm2D(u * freq, v * 2.6, seed + 3.1, 3);
      const ridge1 = 1 - Math.abs(n1 * 2 - 1);
      const n2 = fbm2D(u * freq * 1.7 + 4.2, v * 3.8, seed + 19.7, 2);
      const ridge2 = 1 - Math.abs(n2 * 2 - 1);
      const crack = Math.max(Math.pow(ridge1, 3.2), Math.pow(ridge2, 4.0) * 0.82);
      return clamp(crack, 0, 1);
    },
  },

  water_caustics: {
    sample(u, v, seed, p) {
      // Shimmering aqua caustic interference ribbons (Water)
      const freq = (p?.frequency ?? 1) * 10;
      const w1 = Math.sin(u * freq * 2.1 + Math.sin(v * 3.4 + seed * 5) * 1.4);
      const w2 = Math.cos(u * freq * 1.4 - v * 4.2 + seed * 9);
      const caustic = 1 - Math.abs(w1 * 0.55 + w2 * 0.45);
      return clamp(Math.pow(caustic, 1.8), 0, 1);
    },
  },

  shattered_mosaic: {
    sample(u, v, seed, p) {
      // 90-degree-rotated organic cellular & labyrinth mosaic field (Monsoon / Leopard)
      const freq = (p?.frequency ?? 1.0) * 6.5;
      const mode = p?.mode ?? 0; // 0 = shattered jigsaw/confetti blotches (Monsoon), 1 = bold dark rosettes (Leopard)
      // Swap axes (90-degree turn) + smooth shear along body u to break vertical alien-head columns
      const shear = (fbm2D(u * freq * 0.55, v * 2.2, seed + 13.4, 2) - 0.5) * 0.72;
      const gx = (v * 1.75 + shear) * (freq * 0.24);
      const gy = u * freq * 1.45;

      const ix = Math.floor(gx);
      const iy = Math.floor(gy);
      let d1 = 1e9;
      let d2 = 1e9;
      let cellHash = 0.5;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const cx = ix + dx + 0.16 + hash2D(ix + dx, iy + dy, seed + 5.7) * 0.68;
          const cy = iy + dy + 0.16 + hash2DB(ix + dx, iy + dy, seed + 11.3) * 0.68;
          const dist = Math.hypot((gx - cx) * 1.08, (gy - cy) * 0.94);
          if (dist < d1) {
            d2 = d1;
            d1 = dist;
            cellHash = hash2D(ix + dx + 19, iy + dy + 31, seed + 2.3);
          } else if (dist < d2) {
            d2 = dist;
          }
        }
      }

      if (mode >= 0.5) {
        // Leopard: bold dark irregular rosette blotches that shatter classic alien heads cleanly
        const sizeBias = 0.24 + cellHash * 0.18;
        const spot = 1 - smoothstep(sizeBias, sizeBias + 0.24, d1);
        return clamp(spot * 0.94, 0, 1);
      }

      // Monsoon: organic shattered jigsaw/pebble spots of varied sizes + thin broken bright-edged dorsal thread
      const pebbleSize = 0.18 + cellHash * 0.22;
      const fleck = 1 - smoothstep(pebbleSize, pebbleSize + 0.22, d1);
      const mazeChannel = smoothstep(0.05, 0.22, d2 - d1);
      const dorsalThread =
        (1 - smoothstep(0.035, 0.11, Math.abs(v))) *
        smoothstep(0.32, 0.64, fbm2D(u * 14, 1.3, seed + 31.2, 2));
      return clamp(Math.max(fleck * (0.5 + 0.5 * mazeChannel), dorsalThread * 0.8), 0, 1);
    },
  },

  stripe_tracks: {
    sample(u, v, seed, p) {
      // Dedicated linear dorsal/lateral stripe topologies:
      // style 0 = Genetic Stripe (clean bright dorsal stripe framed by dark margins, smooth flanks)
      // style 1 = Tri-Stripe (bold dark central dorsal stripe + two continuous undulating lateral stripes)
      const style = p?.style ?? 0;
      const wobble = (fbm2D(u * 6.0, 0.7, seed + 8.9, 2) - 0.5) * 0.085;
      const absV = Math.abs(v + wobble);

      if (style >= 0.5) {
        // Tri-Stripe: bold continuous dark central stripe + two organic undulating lateral stripes
        const sideSign = v >= 0 ? 1 : -1;
        const sideWobble = (fbm2D(u * 8.5, sideSign * 2.3, seed + 19.1, 2) - 0.5) * 0.09;
        const centerThickness = 0.16 + (fbm2D(u * 7.2, 0.3, seed + 3.7, 2) - 0.5) * 0.05;
        const centerDark = 1 - smoothstep(centerThickness * 0.72, centerThickness * 1.25, absV);
        const lateralDist = Math.abs(Math.abs(v + sideWobble) - 0.62);
        const lateralWidth = 0.11 + (fbm2D(u * 9.5, sideSign * 4.1, seed + 27.4, 2) - 0.5) * 0.05;
        const lateralStripe = 1 - smoothstep(lateralWidth * 0.62, lateralWidth * 1.35, lateralDist);
        return clamp(Math.max(centerDark * 0.96, lateralStripe * 0.92), 0, 1);
      }

      // Genetic Stripe: clean bright golden dorsal center + dark flanking rails + calm patternless outer sides
      const flankRail = 1 - smoothstep(0.08, 0.2, Math.abs(absV - 0.34));
      const outerShade = smoothstep(0.45, 0.92, absV) * 0.34;
      const centerClear = 1 - smoothstep(0.1, 0.22, absV);
      return clamp(Math.max(flankRail * 0.92, outerShade) * (1 - centerClear * 0.92), 0, 1);
    },
  },

  mineral_veins: {
    sample(u, v, seed, p) {
      // Multi-mode flowing veins:
      // woodgrain=1 -> longitudinal wood planks with organic elliptical knots
      // marble=1 -> sparse crisp branching Carrara marble veins on clean stone
      // default -> flowing brushed metallic / ore veins
      const freq = (p?.frequency ?? 1.0) * 7.5;
      const sharpness = p?.sharpness ?? 2.4;
      const woodgrain = (p?.woodgrain ?? 0) >= 0.5;
      const marble = (p?.marble ?? 0) >= 0.5;

      if (woodgrain) {
        // Longitudinal wood grain rings + natural organic knots along the body
        const knotU = 0.36 + (hash2D(7, 13, seed + 1.4) - 0.5) * 0.25;
        const knotV = (hash2DB(19, 3, seed + 5.2) - 0.5) * 0.65;
        const knotU2 = 0.72 + (hash2D(23, 5, seed + 9.1) - 0.5) * 0.2;
        const knotV2 = -knotV * 0.8;
        const dK1 = Math.hypot((u - knotU) * 3.8, (v - knotV) * 1.4);
        const dK2 = Math.hypot((u - knotU2) * 3.8, (v - knotV2) * 1.4);
        const knotPull = Math.exp(-dK1 * 3.5) * 0.45 + Math.exp(-dK2 * 3.5) * 0.4;
        const grainWarp = (fbm2D(u * 4.5, v * 2.2, seed + 4.3, 2) - 0.5) * 0.32;
        const ringPhase = (v * 4.2 + grainWarp + knotPull) * Math.PI * 2;
        const grain = 0.5 + 0.5 * Math.sin(ringPhase);
        const fineGrain = 0.5 + 0.5 * Math.sin(ringPhase * 2.7 + fbm2D(u * 14, v * 4, seed + 12.1, 2) * 2.4);
        return clamp(Math.pow(grain, 1.4) * 0.72 + fineGrain * 0.28, 0, 1);
      }

      if (marble) {
        // Sparse sharp branching marble fractures across clean pale stone
        const warpU = (fbm2D(u * 5.2, v * 2.4, seed + 4.3, 3) - 0.5) * 0.32;
        const warpV = (fbm2D(u * 5.6 + 3.1, v * 2.6, seed + 17.9, 3) - 0.5) * 0.55;
        const n1 = fbm2D((u + warpU) * freq * 0.75, (v + warpV) * 1.9, seed + 2.7, 3);
        const crack1 = Math.pow(clamp(1 - Math.abs(n1 * 2 - 1), 0, 1), sharpness + 2.6);
        const n2 = fbm2D((u - warpU * 0.7) * freq * 1.25 + 4.2, (v + warpV * 0.8) * 2.7, seed + 29.4, 2);
        const crack2 = Math.pow(clamp(1 - Math.abs(n2 * 2 - 1), 0, 1), sharpness + 3.8) * 0.75;
        return clamp(Math.max(crack1, crack2) * 1.15, 0, 1);
      }

      const warpU = (fbm2D(u * freq * 0.65, v * 2.2, seed + 4.3, 2) - 0.5) * 0.22;
      const warpV = (fbm2D(u * freq * 0.72 + 3.1, v * 2.4, seed + 17.9, 2) - 0.5) * 0.38;
      const su = (u + warpU) * freq;
      const sv = (v + warpV) * 2.3;
      const n1 = fbm2D(su, sv, seed + 2.7, 3);
      const ridge1 = Math.pow(clamp(1 - Math.abs(n1 * 2 - 1), 0, 1), sharpness);
      const n2 = fbm2D(su * 1.85 + 5.1, sv * 1.7 + 2.3, seed + 29.4, 2);
      const ridge2 = Math.pow(clamp(1 - Math.abs(n2 * 2 - 1), 0, 1), sharpness + 0.6) * 0.72;
      return clamp(Math.max(ridge1, ridge2), 0, 1);
    },
  },

  crystal_facets: {
    sample(u, v, seed, p) {
      // Crisp polygonal Voronoi crystal planes & luminous edge ridges (Quartz, Obsidian, Frost, Basalt, Gems, Diamond)
      const freq = (p?.frequency ?? 1.0) * 8.0;
      const ridgeOnly = (p?.ridgeOnly ?? 0) >= 0.5;
      const hexColumns = (p?.hexColumns ?? 0) >= 0.5;

      if (hexColumns) {
        // Columnar volcanic basalt pillars: regular staggered hexagonal cracks with slight volcanic jitter
        const gx = u * freq * 1.65;
        const gy = (v * 0.5 + 0.5) * 3.4;
        const row = Math.floor(gy);
        const stagger = (row % 2) * 0.5;
        const ix = Math.floor(gx + stagger);
        let d1 = 1e9;
        let d2 = 1e9;
        let shade = 0.5;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const ry = row + dy;
            const st = ((ry % 2) + 2) % 2 * 0.5;
            const cx = ix + dx - st + 0.5 + (hash2D(ix + dx, ry, seed + 3.1) - 0.5) * 0.24;
            const cy = ry + 0.5 + (hash2DB(ix + dx, ry, seed + 7.7) - 0.5) * 0.22;
            const dist = Math.hypot((gx - cx) * 1.05, (gy - cy) * 1.15);
            if (dist < d1) {
              d2 = d1;
              d1 = dist;
              shade = hash2D(ix + dx + 13, ry + 29, seed + 2.5);
            } else if (dist < d2) {
              d2 = dist;
            }
          }
        }
        const crack = 1 - smoothstep(0.03, 0.12, d2 - d1);
        return clamp(Math.max(crack * 0.96, (0.28 + shade * 0.44)), 0, 1);
      }

      const gx = u * freq * 1.45;
      const gy = (v * 0.5 + 0.5) * Math.max(2.6, freq * 0.42);
      const ix = Math.floor(gx);
      const iy = Math.floor(gy);
      let d1 = 1e9;
      let d2 = 1e9;
      let cellShade = 0.5;
      let nearDx = 0;
      let nearDy = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const cx = ix + dx + 0.14 + hash2D(ix + dx, iy + dy, seed + 9.2) * 0.72;
          const cy = iy + dy + 0.14 + hash2DB(ix + dx, iy + dy, seed + 21.6) * 0.72;
          const ox = gx - cx;
          const oy = gy - cy;
          const dist = Math.hypot(ox, oy);
          if (dist < d1) {
            d2 = d1;
            d1 = dist;
            nearDx = ox;
            nearDy = oy;
            cellShade = hash2D(ix + dx + 43, iy + dy + 17, seed + 5.1);
          } else if (dist < d2) {
            d2 = dist;
          }
        }
      }
      const edgeRidge = 1 - smoothstep(0.025, 0.11, d2 - d1);
      if (ridgeOnly) {
        return clamp(edgeRidge * 0.96, 0, 1);
      }
      // Quantized flat-shaded polygonal crystal facet planes + crisp geometric edge bevels
      const facetAngle = Math.floor(cellShade * 4) / 3;
      const planeGrad = clamp(0.12 + facetAngle * 0.58 + (nearDx * 0.22 - nearDy * 0.18), 0.06, 0.78);
      return clamp(Math.max(planeGrad, edgeRidge * 0.95), 0, 1);
    },
  },

  banded_agate: {
    sample(u, v, seed, p) {
      // Multi-mode geological contours:
      // strata=1 -> sweeping sedimentary canyon layers & wind-carved sand dunes
      // damascus=1 -> tight high-frequency folded Damascus steel metal ripples
      // default -> bold concentric botryoidal Malachite & banded geode Agate bullseye rings
      const freq = (p?.frequency ?? 1.0) * 6.5;
      const isStrata = (p?.strata ?? 0) >= 0.5;
      const isDamascus = (p?.damascus ?? 0) >= 0.5;

      if (isDamascus) {
        const w = fbm2D(u * 6.5, v * 2.2, seed + 9.3, 3);
        const ripple = 0.5 + 0.5 * Math.sin((u * 14 + v * 3.2 + w * 4.8) * Math.PI * 2);
        return clamp(smoothstep(0.22, 0.78, ripple), 0, 1);
      }

      if (isStrata) {
        const wave = fbm2D(u * freq * 0.75, v * 1.5, seed + 6.4, 3);
        const phase = (v * 2.1 + u * freq * 0.32 + (wave - 0.5) * 2.1) * Math.PI * 2;
        const band = 0.5 + 0.5 * Math.sin(phase);
        const subBand = 0.5 + 0.5 * Math.sin(phase * 2.3 + 0.9);
        return clamp(smoothstep(0.22, 0.8, band * 0.72 + subBand * 0.28), 0, 1);
      }

      // Bold concentric swirling Malachite / Agate rings
      const warpU = (fbm2D(u * 4.5, v * 2.0, seed + 14.8, 3) - 0.5) * 0.25;
      const warpV = (fbm2D(u * 5.0 + 3.7, v * 2.2, seed + 27.3, 3) - 0.5) * 0.35;
      const n = fbm2D((u + warpU) * freq * 0.85, (v + warpV) * 2.1, seed + 33.1, 3);
      const rings = 0.5 + 0.5 * Math.sin(n * Math.PI * 2 * (freq * 0.82) + seed * 11);
      return clamp(smoothstep(0.28, 0.74, rings), 0, 1);
    },
  },

  stepped_bismuth: {
    sample(u, v, seed, p) {
      // Quantized Manhattan-distance nested rectangular hopper-crystal terraces (Bismuth!)
      const freq = (p?.frequency ?? 1.0) * 8.5;
      const gx = u * freq * 1.4;
      const gy = (v * 0.5 + 0.5) * 3.1;
      const ix = Math.floor(gx);
      const iy = Math.floor(gy);
      let minManh = 1e9;
      let cellHash = 0.5;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const cx = ix + dx + 0.2 + hash2D(ix + dx, iy + dy, seed + 3.4) * 0.6;
          const cy = iy + dy + 0.2 + hash2DB(ix + dx, iy + dy, seed + 19.8) * 0.6;
          const d = Math.max(Math.abs(gx - cx) * 1.1, Math.abs(gy - cy) * 1.1);
          if (d < minManh) {
            minManh = d;
            cellHash = hash2D(ix + dx + 11, iy + dy + 23, seed + 7.9);
          }
        }
      }
      const steps = 3.5 + Math.floor(cellHash * 2);
      const terrace = (minManh * steps) % 1;
      const rim = 1 - smoothstep(0.14, 0.28, Math.min(terrace, 1 - terrace));
      const depthFill = smoothstep(0.18, 0.55, minManh) * 0.52;
      return clamp(Math.max(rim * 0.92, depthFill), 0, 1);
    },
  },

  wind_wisps: {
    sample(u, v, seed, p) {
      // Flowing aerodynamic wind streamlines & curled mist eddies (Air, Pressure, Ash/Smoke)
      const freq = (p?.frequency ?? 1.0) * 5.0;
      const eddy = (fbm2D(u * freq * 0.9, v * 1.8, seed + 11.2, 3) - 0.5) * 1.45;
      const stream1 = 1 - Math.abs(Math.sin((v * 2.3 + eddy + Math.sin(u * Math.PI * 2 * 2.5 + seed * 5) * 0.35) * Math.PI));
      const stream2 = 1 - Math.abs(Math.sin((v * 3.8 - eddy * 0.8 + u * 2.2) * Math.PI));
      const gustMask = smoothstep(0.28, 0.76, fbm2D(u * 4.2 + 7.1, v * 1.4, seed + 23.8, 2));
      return clamp(Math.max(Math.pow(stream1, 3.0) * gustMask, Math.pow(stream2, 4.2) * 0.72), 0, 1);
    },
  },

  speckled_granite: {
    sample(u, v, seed, p) {
      // Multi-scale crystalline mineral grain: feldspar crystals + fine dark mica flecks (Granite, Lapis, Amber)
      const freq = (p?.frequency ?? 1.0) * 20;
      const coarse = valueNoise2D(u * freq * 1.15, v * (freq * 0.36), seed + 5.3);
      const medium = valueNoise2D(u * freq * 2.1 + 7.4, v * (freq * 0.65) + 3.1, seed + 19.1);
      const fine = valueNoise2D(u * freq * 3.6 + 13.2, v * (freq * 1.1) + 8.7, seed + 41.7);
      const mica = smoothstep(0.62, 0.76, coarse) * 0.92;
      const quartzGrain = smoothstep(0.68, 0.84, medium) * 0.75;
      const dust = smoothstep(0.72, 0.88, fine) * 0.55;
      return clamp(Math.max(mica, quartzGrain, dust), 0, 1);
    },
  },

  denim_twill: {
    sample(u, v, seed, p) {
      const freq = p?.frequency ?? 1.0;
      // Classic 45-degree indigo denim twill weave + stonewashed central whisker fade
      const twill = 0.5 + 0.5 * Math.sin((u * 92 * freq + v * 11.5) * Math.PI * 2);
      const slub = fbm2D(u * 24, v * 6, seed + 4.1, 2);
      const stonewash = 1 - smoothstep(0.05, 0.78, Math.abs(v));
      const seamBand = smoothstep(0.62, 0.9, Math.abs(v));
      return clamp(0.46 + (twill - 0.5) * 0.24 + (slub - 0.5) * 0.2 - stonewash * 0.26 + seamBand * 0.34, 0, 1);
    },
  },

  patternless_sheen: {
    sample(u, v, seed) {
      const absV = Math.abs(v);
      // Smooth earthy single-tone coat with a soft lighter dorsal sheen and pale lower belly edge
      const dorsalLight = Math.exp(-Math.pow(absV / 0.34, 2)) * 0.34;
      const bellySoft = smoothstep(0.76, 1.0, absV) * 0.22;
      const dirtyGrain = (fbm2D(u * 28, v * 9, seed + 41.7, 2) - 0.5) * 0.14;
      const macroCloud = (fbm2D(u * 6.5, v * 2.2, seed + 19.3, 2) - 0.5) * 0.08;
      return clamp(0.64 - dorsalLight - bellySoft + dirtyGrain + macroCloud, 0.08, 0.92);
    },
  },

  custom_map: {
    sample(u, v, _seed, p) {
      const id = p && typeof p.mapHash === 'number' ? String(p.mapHash) : undefined;
      return sampleGrayscaleMap(id, u, v);
    },
  },
};

// --- Composable Field Operators ---

export function combineFieldValues(
  base: number,
  secondary: number,
  operation: FieldOperation,
  strength: number
): number {
  const s = clamp(strength, 0, 1.5);
  switch (operation) {
    case 'blend':
      return clamp(lerp(base, secondary, clamp(s, 0, 1)), 0, 1);
    case 'union':
      return clamp(Math.max(base, secondary * s), 0, 1);
    case 'smoothUnion':
      return clamp(smax(base, lerp(base, secondary, clamp(s, 0, 1)), 0.16), 0, 1);
    case 'intersection':
      return clamp(lerp(base, smin(base, secondary, 0.12), clamp(s, 0, 1)), 0, 1);
    case 'subtract':
      return clamp(base - secondary * s * 0.75, 0, 1);
    case 'modulate':
      // One pattern rhythmically dilates and erodes the thickness/coverage of the other!
      return clamp(base + (secondary - 0.5) * s * 0.68, 0, 1);
    case 'warp':
      // Handled during coordinate transformation stage; gentle fallback if called directly
      return clamp(base + (secondary - 0.5) * s * 0.2, 0, 1);
  }
}

// --- Stage 6: Logically Separate Diamond/Hexagonal Ball Python Scale Relief ---

export function sampleScaleRelief(u: number, v: number): { height: number; shade: number } {
  // Overlapping ball python dorsal scales derived from active anatomy config (~7.5 across width)
  const su = u * getDerivedSnakeAnatomyMetrics().dorsalScaleRows;
  const sv = (v * 0.5 + 0.5) * 7.5;
  const row = Math.floor(sv);
  const offset = (row % 2) * 0.5;
  const fu = su + offset - Math.floor(su + offset) - 0.5;
  const fv = sv - row - 0.5;

  // Rounded diamond-oval scale dome
  const d = Math.hypot(fu * 1.38, fv * 1.52);
  const height = clamp(1 - smoothstep(0.28, 0.74, d), 0, 1);
  // Subtle directional top-left sheen highlight across each scale dome
  const shade = clamp((-fu * 0.65 - fv * 0.55) * height * 1.4, -1, 1);
  return { height, shade };
}

// --- 7-Stage Deterministic Evaluator ---

export function createDefaultSkinFieldParams(): SkinFieldParams {
  return {
    coverage: 0.54,
    frequency: 1.0,
    frequencyU: 1.0,
    frequencyV: 1.0,
    aspectRatio: 1.0,
    warpStrength: 0.24,
    dorsalBias: 0.0,
    dorsalStripe: 0.0,
    flankClear: 0.0,
    dorsalRails: 0.0,
    dorsalBeading: 0.0,
    dorsalBiasRegion: 'all',
    symmetry: 0.18,
    widthContrast: 0.34,
    baseTaper: 0.66,
    crownNotch: 0.58,
    localWidthVariation: 0.56,
    regionalCoherence: 0.42,
    seedMobility: 0.18,
    cellConnectivity: 0.16,
    eyeCount: 0,
    eyeStrength: 0,
    edgeSoftness: 0.065,
    blush: 0.2,
    flankFlame: 0.16,
    calicoRise: 0,
    piebaldAmount: 0,
    speckleAmount: 0,
    speckleSizeMin: 0.16,
    speckleSizeMax: 0.38,
    accentBandStrength: 0,
    patternSplitThreshold: 0.0,
    baseSplitThreshold: 0.0,
    peakInvertThreshold: 0.86,
    peakInvertFeather: 0.09,
    peakInvertStrength: 0,
    peakInvertValley: 0,
    peakInvertFalloff: 2.25,
    darkInteriorBleed: 0,
    darkBleedFocus: 0,
    lightInteriorBleed: 0,
    lightBleedFocus: 0,
    scaleRelief: 0.42,
  };
}

function sampleDorsalRegionWeight(u: number, region: DorsalBiasRegion | undefined): number {
  if (!region || region === 'all') return 1;
  if (region === 'head') return 1 - smoothstep(0.18, 0.48, u);
  if (region === 'central') return smoothstep(0.15, 0.34, u) * (1 - smoothstep(0.66, 0.85, u));
  // 'tail'
  return smoothstep(0.54, 0.82, u);
}

function evaluatePatternField(u: number, v: number, spec: SkinPhenotypeSpec, seed: number) {
  const { params, contributions, customMapId } = spec;
  const anatomy = getDerivedSnakeAnatomyMetrics();
  const LONGITUDINAL_DENSITY = anatomy.longitudinalPatternDensity;
  const effFreq = params.frequency * LONGITUDINAL_DENSITY;

  // Stage 3: Transform coordinates (multiscale domain warping + warp contributions)
  const warpAmp = params.warpStrength;
  let wu = u;
  let wv = v;
  if (warpAmp > 0.001) {
    // Low-frequency macro deformation + high-frequency organic edge irregularity
    const lowU = fbm2D(u * 5.5 * LONGITUDINAL_DENSITY, v * 2.0, seed + 1.1, 2) - 0.5;
    const lowV = fbm2D(u * 5.5 * LONGITUDINAL_DENSITY + 13.7, v * 2.0, seed + 5.3, 2) - 0.5;
    const hiU = valueNoise2D(u * 26.0 * LONGITUDINAL_DENSITY, v * 8.5, seed + 9.7) - 0.5;
    const hiV = valueNoise2D(u * 26.0 * LONGITUDINAL_DENSITY + 7.1, v * 8.5, seed + 14.3) - 0.5;
    wu += ((lowU * 0.052 + hiU * 0.018) * warpAmp) / LONGITUDINAL_DENSITY;
    wv += (lowV * 0.32 + hiV * 0.11) * warpAmp;
  }

  // Apply explicit 'warp' field contributions in coordinate space BEFORE evaluating fields
  for (let i = 0; i < contributions.length; i++) {
    const c = contributions[i];
    if (c.operation !== 'warp') continue;
    const prim = SKIN_FIELD_PRIMITIVES[c.field];
    const sampleVal =
      c.field === 'custom_map'
        ? sampleGrayscaleMap(customMapId, wu, wv)
        : prim.sample(wu, wv, seed + i * 3.7, {
            frequency: (c.frequency ?? params.frequency) * LONGITUDINAL_DENSITY,
            aspectRatio: c.aspectRatio ?? params.aspectRatio,
            phase: c.phase ?? 0,
            ...(c.params ?? {}),
          });
    const shift = (sampleVal - 0.5) * c.strength;
    const horizBoost = c.params?.horizWarp ?? 0;
    wu += (shift * (0.045 + horizBoost * 0.125)) / LONGITUDINAL_DENSITY;
    wv += shift * (0.28 - horizBoost * 0.12);
  }

  // Stage 4: Evaluate base bilateral cellular skeleton + dorsal continuity + composable fields
  const freqU = Math.max(0.25, params.frequencyU ?? 1);
  const freqV = Math.max(0.25, params.frequencyV ?? 1);
  const baseSkel = sampleBilateralVoronoiSkeleton(
    wu,
    wv,
    seed,
    effFreq,
    params.aspectRatio,
    params.symmetry,
    params.eyeCount,
    params.eyeStrength,
    params.widthContrast,
    params.baseTaper,
    params.crownNotch,
    params.localWidthVariation,
    params.regionalCoherence,
    params.seedMobility ?? 0,
    params.cellConnectivity ?? 0,
    freqU,
    freqV
  );

  // Non-uniform organic thickness noise `a * N(u, v)` so thinning naturally breaks narrow connections!
  const erosionNoise =
    (fbm2D(wu * 22 * LONGITUDINAL_DENSITY, wv * 6.5, seed + 29.4, 3) - 0.5) *
    (0.14 + warpAmp * 0.24);
  let rawField = clamp(baseSkel.networkValue + erosionNoise, 0, 1);

  // Independent, freely mixable dorsal spine operators (all modulated by dorsalBiasRegion):
  // - dorsalStripe (0..1): Clown/Sunset solid dorsal stripe + flank clearing
  // - dorsalRails (0..1): Pinstripe/Cypress twin longitudinal dorsal pinstripes + open lighter center
  // - dorsalBeading (0..1): Classic/Monsoon rhythmic beaded dorsal centerline opening (stronger near tail)
  // Falls back cleanly to legacy `dorsalBias` if an older saved override only set `dorsalBias`.
  const absV = Math.abs(wv);
  const dorsalRegW = sampleDorsalRegionWeight(u, params.dorsalBiasRegion);
  const hasExplicitDorsal =
    (params.dorsalStripe ?? 0) > 0.001 ||
    (params.flankClear ?? 0) > 0.001 ||
    (params.dorsalRails ?? 0) > 0.001 ||
    (params.dorsalBeading ?? 0) > 0.001;
  const legacyBias = !hasExplicitDorsal ? params.dorsalBias : 0;
  const effStripe =
    (hasExplicitDorsal
      ? clamp(params.dorsalStripe ?? 0, 0, 1)
      : legacyBias > 0.55
        ? clamp((legacyBias - 0.55) / 0.4, 0, 1)
        : 0) * dorsalRegW;
  const effFlankClear =
    (hasExplicitDorsal
      ? clamp(params.flankClear ?? 0, 0, 1)
      : legacyBias > 0.55
        ? clamp((legacyBias - 0.55) / 0.4, 0, 1)
        : 0) * dorsalRegW;
  const effRails =
    (hasExplicitDorsal
      ? clamp(params.dorsalRails ?? 0, 0, 1)
      : legacyBias > 0.01 && legacyBias <= 0.55
        ? clamp(legacyBias / 0.55, 0, 1)
        : 0) * dorsalRegW;
  const effBeading =
    (hasExplicitDorsal
      ? clamp(params.dorsalBeading ?? 0, 0, 1)
      : legacyBias < -0.01
        ? clamp(-legacyBias, 0, 1)
        : 0) * dorsalRegW;

  if (effFlankClear > 0.01) {
    // Independent lower-flank pattern clearing
    const flankClearMask = smoothstep(0.32, 0.72, absV) * effFlankClear * 0.42;
    rawField = clamp(rawField - flankClearMask, 0, 1);
  }
  if (effStripe > 0.01) {
    // Independent solid dorsal stripe along spine
    const stripeW = 0.20 + effStripe * 0.14;
    const dorsalStripeMask = 1 - smoothstep(stripeW * 0.65, stripeW * 1.25, absV);
    rawField = clamp(Math.max(rawField, dorsalStripeMask * (0.45 + effStripe * 0.50) + erosionNoise * 0.45), 0, 1);
  }
  if (effRails > 0.01) {
    // Pinstripe / Cypress: jaggy broken twin longitudinal dorsal pinstripes flanking a clean lighter center
    const centerOpen = (1 - smoothstep(0.05, 0.2, absV)) * Math.min(1, effRails * 1.15);
    const trackWobble = (fbm2D(u * 14 * LONGITUDINAL_DENSITY, wv * 2.2, seed + 11.4, 2) - 0.5) * 0.14;
    const railDist = Math.abs(Math.abs(wv + trackWobble) - 0.25);
    const railHalfW = lerp(0.036, 0.075, clamp(params.coverage * 1.8, 0, 1));
    const pinTrack = 1 - smoothstep(railHalfW * 0.45, railHalfW * 1.35, railDist);
    const stutter = smoothstep(
      0.24,
      0.52,
      fbm2D(u * 26 * LONGITUDINAL_DENSITY, wv > 0 ? 1.7 : 4.3, seed + 47.1, 2)
    );
    const railStrength = pinTrack * lerp(0.58, 0.97, stutter) * smoothstep(0.05, 0.42, effRails);
    rawField = clamp(Math.max(rawField * (1 - centerOpen * 0.78), railStrength), 0, 1);
  }
  if (effBeading > 0.01) {
    // Open / beaded dorsal center (classic wild-type beading transitioning to tail stripe)
    const centerBead = Math.cos(wu * Math.PI * 2 * 10 * effFreq + seed * 4) * 0.5 + 0.5;
    const centerStrip = 1 - smoothstep(0.05, 0.18, absV);
    const tailBoost = smoothstep(0.7, 0.86, u);
    const openAmt = centerStrip * effBeading * lerp(centerBead * 0.65, 0.9, tailBoost);
    rawField = clamp(rawField - openAmt, 0, 1);
  }

  // Merge interior alien-head / keyhole eyes cleanly into rawField (eyes vanish automatically as coverage erodes!)
  if (baseSkel.eyeValue > 0.01) {
    rawField = clamp(Math.max(rawField, baseSkel.eyeValue * 0.9), 0, 1);
  }

  // Apply non-warp composable FieldContributions in canonical order:
  // symmetric blend -> modulate -> union/smoothUnion -> intersection -> subtract
  // (Blend establishes the base pattern field first so modulating genes like Enchi, Mojave, Chevron,
  // and Milk Band sculpt the blended field instead of being erased by blend strength 1.0!)
  const orderedOps: FieldOperation[] = [
    'blend',
    'modulate',
    'union',
    'smoothUnion',
    'intersection',
    'subtract',
  ];
  let hadBlend = false;
  for (let opIdx = 0; opIdx < orderedOps.length; opIdx++) {
    const targetOp = orderedOps[opIdx];
    if (targetOp === 'blend') {
      // Order-independent symmetric weighted blend: P1 x P2 === P2 x P1 (no gene paves over another!)
      let blendSum = 0;
      let weightSum = 0;
      let maxWeight = 0;
      // Universal bilateral symmetry fold: genes with high symmetry (Mojave, Lesser, Enchi)
      // gently mirror blended fields across the dorsal midline.
      const symFold = clamp((params.symmetry - 0.38) * 0.78, 0, 0.55);
      const blendV = symFold > 0.01 ? lerp(wv, Math.abs(wv), symFold) : wv;
      const primWu = wu;
      const primBlendV = blendV * freqV;
      for (let i = 0; i < contributions.length; i++) {
        const c = contributions[i];
        if (c.operation !== 'blend') continue;
        const prim = SKIN_FIELD_PRIMITIVES[c.field];
        const secVal =
          c.field === 'custom_map'
            ? sampleGrayscaleMap(customMapId, primWu * freqU, primBlendV)
            : c.field === 'voronoi_network'
              ? prim.sample(wu, blendV, seed + i * 5.3, {
                  frequency: (c.frequency ?? params.frequency) * LONGITUDINAL_DENSITY,
                  aspectRatio: c.aspectRatio ?? params.aspectRatio,
                  symmetry: params.symmetry,
                  widthContrast: params.widthContrast,
                  baseTaper: params.baseTaper,
                  crownNotch: params.crownNotch,
                  localWidthVariation: params.localWidthVariation,
                  regionalCoherence: params.regionalCoherence,
                  seedMobility: params.seedMobility,
                  cellConnectivity: params.cellConnectivity,
                  frequencyU: freqU,
                  frequencyV: freqV,
                  ...(c.params ?? {}),
                })
              : prim.sample(primWu, primBlendV, seed + i * 5.3, {
                  frequency: (c.frequency ?? params.frequency) * freqU * LONGITUDINAL_DENSITY,
                  aspectRatio: c.aspectRatio ?? params.aspectRatio,
                  phase: c.phase ?? 0,
                  ...(c.params ?? {}),
                });
        const w = clamp(c.strength, 0, 1);
        blendSum += secVal * w;
        weightSum += w;
        if (w > maxWeight) maxWeight = w;
      }
      if (weightSum > 0.0001) {
        hadBlend = true;
        const combinedTarget = blendSum / weightSum;
        const effectiveMix = clamp(maxWeight, 0, 1);
        rawField = clamp(lerp(rawField, combinedTarget, effectiveMix), 0, 1);
      }
      continue;
    }

    const primWv = wv * freqV;
    for (let i = 0; i < contributions.length; i++) {
      const c = contributions[i];
      if (c.operation !== targetOp) continue;
      const prim = SKIN_FIELD_PRIMITIVES[c.field];
      const secVal =
        c.field === 'custom_map'
          ? sampleGrayscaleMap(customMapId, wu * freqU, primWv)
          : c.field === 'voronoi_network'
            ? prim.sample(wu, wv, seed + i * 5.3, {
                frequency: (c.frequency ?? params.frequency) * LONGITUDINAL_DENSITY,
                aspectRatio: c.aspectRatio ?? params.aspectRatio,
                symmetry: params.symmetry,
                widthContrast: params.widthContrast,
                baseTaper: params.baseTaper,
                crownNotch: params.crownNotch,
                localWidthVariation: params.localWidthVariation,
                regionalCoherence: params.regionalCoherence,
                seedMobility: params.seedMobility,
                cellConnectivity: params.cellConnectivity,
                frequencyU: freqU,
                frequencyV: freqV,
                ...(c.params ?? {}),
              })
            : prim.sample(wu, primWv, seed + i * 5.3, {
                frequency: (c.frequency ?? params.frequency) * freqU * LONGITUDINAL_DENSITY,
                aspectRatio: c.aspectRatio ?? params.aspectRatio,
                phase: c.phase ?? 0,
                ...(c.params ?? {}),
              });
      rawField = combineFieldValues(rawField, secVal, c.operation, c.strength);
    }
  }

  // Post-blend universal dorsal spine operators: allow Stripe, Rails, and Beading to mix freely
  // through any blended field (Clown, Pinstripe, Cypress, Sunset, etc.)!
  if (hadBlend) {
    if (effFlankClear > 0.1) {
      const flankClearMask = smoothstep(0.32, 0.72, absV) * effFlankClear * 0.36;
      rawField = clamp(rawField * (1 - flankClearMask), 0, 1);
    }
    if (effStripe > 0.15) {
      const stripeW = 0.20 + effStripe * 0.14;
      const dorsalCorridor = 1 - smoothstep(stripeW * 0.65, stripeW * 1.25, absV);
      rawField = clamp(rawField + dorsalCorridor * (0.18 + effStripe * 0.20), 0, 1);
    }
    if (effRails > 0.2) {
      const centerOpen = (1 - smoothstep(0.05, 0.2, absV)) * Math.min(0.6, effRails * 0.72);
      const railDist = Math.abs(absV - 0.25);
      const railBand = (1 - smoothstep(0.03, 0.095, railDist)) * smoothstep(0.25, 0.72, effRails);
      rawField = clamp(rawField * (1 - centerOpen * 0.55) + railBand * 0.28, 0, 1);
    }
  }

  const fieldInterior = hadBlend ? 1 - rawField : baseSkel.cellInterior;
  return { rawField, hadBlend, fieldInterior, absV, wu, wv, effFreq };
}

type PatternFieldSample = ReturnType<typeof evaluatePatternField>;

function primaryPigmentThreshold(params: SkinFieldParams): number {
  return clamp(1 - params.coverage, 0.04, 0.96);
}

/** Evaluates the field and pigment masks at a single unwrapped skin coordinate. */
export function evaluateSkinPoint(
  u: number,
  v: number,
  spec: SkinPhenotypeSpec,
  seed: number
): EvaluatedSkinSample {
  const field = evaluatePatternField(u, v, spec, seed);
  return resolveSkinPoint(u, v, spec, seed, field);
}

function resolveSkinPoint(
  u: number,
  v: number,
  spec: SkinPhenotypeSpec,
  seed: number,
  field: PatternFieldSample
): EvaluatedSkinSample {
  const { params, contributions } = spec;
  const { fieldInterior, hadBlend, absV, wu, wv, effFreq } = field;
  let { rawField } = field;
  const anatomy = getDerivedSnakeAnatomyMetrics();
  const hasCobblestone = contributions.some((c) => c.field === 'cellular_pavers' && c.operation !== 'warp');
  let accentMask = 0;

  // Selective Peak Inversion (non-monotonic transfer function on the light-region heightmap):
  // Everything >= peakInvertThreshold is fully inverted; below the threshold, feathering smudges
  // directly from pattern color to base color (without being re-quantized by edgeSoftness)!
  let peakInvertPigment = 0;
  if (params.peakInvertStrength > 0.001) {
    const lightField = 1 - rawField;
    const feather = Math.max(0.002, params.peakInvertFeather);
    const tOut = clamp((lightField - (params.peakInvertThreshold - feather)) / feather, 0, 1);
    const falloffExp = Math.max(0.1, params.peakInvertFalloff);
    const smudge = tOut >= 1 ? 1 : Math.pow(tOut, falloffExp);
    const invertedLight = lerp(lightField, params.peakInvertValley, smudge * params.peakInvertStrength);
    rawField = clamp(1 - invertedLight, 0, 1);
    peakInvertPigment = clamp((1 - params.peakInvertValley) * params.peakInvertStrength, 0, 1) * smudge;
  }

  // Stage 5: Transfer Curves & Tone-Split Resolution on rawField (universal across ALL fields!)
  const threshold = primaryPigmentThreshold(params);
  const softness = Math.max(0.015, params.edgeSoftness);
  let primaryMask = smoothstep(threshold - softness, threshold + softness, field.rawField);
  if (peakInvertPigment > 0.001) {
    primaryMask = clamp(Math.max(primaryMask, peakInvertPigment), 0, 1);
  }

  const hasDenimTwill = contributions.some((c) => c.field === 'denim_twill');

  // Universal 4-Color Relative Field Splitting (0 = off, 0.5 = half of zone, 1 = full zone):
  // 1) Pattern Split (3rd Color / accentColor): splits the Pattern zone [threshold, 1.0] proportionally
  //    so low-coverage morphs (Spider, Clown, Enchi) still preserve a crisp Pattern border around the 3rd color!
  const patSplit = clamp(params.patternSplitThreshold ?? 0.0, 0, 1);
  const hasExplicitPatSplit = patSplit > 0.005;
  if (!hasDenimTwill && (hasExplicitPatSplit || params.accentBandStrength > 0.05)) {
    const effPatSplit = hasExplicitPatSplit ? patSplit : 0.57;
    const patternSpan = Math.max(0.04, 1 - threshold);
    const accentThreshold = lerp(1.0, threshold, effPatSplit);
    const accentSoft = Math.min(Math.max(0.015, softness * 0.85), Math.max(0.012, patternSpan * 0.28));
    const accentCore = smoothstep(accentThreshold - accentSoft, accentThreshold + accentSoft, field.rawField);
    const splitWeight = hasExplicitPatSplit ? 1.0 : clamp(params.accentBandStrength, 0, 1);
    const borderRing = primaryMask * (1 - accentCore * splitWeight * 0.95);
    accentMask = Math.max(accentMask, accentCore * splitWeight);
    primaryMask = clamp(borderRing, 0, 1);
  }

  // 2) Base Split (4th Color / baseAccentColor): splits the Base zone [0.0, threshold] proportionally
  //    (0 = off, 0.5 = half of Base zone, 1 = full Base zone)
  let baseAccentMask = 0;
  const baseSplit = clamp(params.baseSplitThreshold ?? 0.0, 0, 1);
  if (baseSplit > 0.005) {
    const baseSpan = Math.max(0.04, threshold);
    const baseThreshold = lerp(0.0, threshold, baseSplit);
    const baseSoft = Math.min(Math.max(0.015, softness * 0.85), Math.max(0.012, baseSpan * 0.28));
    baseAccentMask = 1 - smoothstep(baseThreshold - baseSoft, baseThreshold + baseSoft, field.rawField);
  }

  // Universal Interior Color Bleeding / Feathering (Yellow Belly):
  // Keeps crisp touching dark/light borders while feathering/flaming INSIDE dark pools (lightening centers)
  // and/or INSIDE light pools (subtle interior darkening/checkering), each independently steerable
  // toward flanks (-1), uniform (0), or dorsal (+1)!
  let bleedGlowMask = 0;
  if (params.darkInteriorBleed > 0.01 || params.lightInteriorBleed > 0.01) {
    const flankWeight = smoothstep(0.22, 0.92, Math.abs(v));
    const dorsalWeight = 1 - smoothstep(0.14, 0.82, Math.abs(v));
    const evalRegionW = (focusVal: number) => {
      const f = clamp(focusVal, -1, 1);
      return f < 0 ? lerp(1, flankWeight, -f) : f > 0 ? lerp(1, dorsalWeight, f) : 1;
    };
    const featherNoise = fbm2D(u * anatomy.flameNoiseFrequencyU * 1.15, v * 5.2, seed + 73.4, 2);
    const featherMod = lerp(0.55, 1.18, featherNoise);

    if (params.darkInteriorBleed > 0.01) {
      const darkRegW = evalRegionW(params.darkBleedFocus);
      const darkDepth = smoothstep(
        threshold + softness * 0.5,
        clamp(threshold + 0.32, 0.34, 0.98),
        field.rawField
      );
      const lighten = darkDepth * params.darkInteriorBleed * darkRegW * featherMod * 0.78;
      primaryMask = clamp(primaryMask * (1 - lighten), 0, 1);
      bleedGlowMask = Math.max(
        bleedGlowMask,
        darkDepth * params.darkInteriorBleed * darkRegW * featherNoise
      );
    }
    if (params.lightInteriorBleed > 0.01) {
      const lightRegW = evalRegionW(params.lightBleedFocus);
      const lightDepth =
        1 -
        smoothstep(
          Math.max(0.02, threshold * 0.3),
          Math.max(0.06, threshold - softness * 0.4),
          field.rawField
        );
      const darken = lightDepth * params.lightInteriorBleed * lightRegW * featherMod * 0.65;
      primaryMask = clamp(Math.max(primaryMask, darken), 0, 1);
    }
  }

  // For Cobblestone, assign distinct per-paver stone shade into its own channel (never hijacks accentMask!)
  let stoneShade = 0.5;
  if (hasCobblestone) {
    const uFreq = effFreq * 16;
    const row = Math.floor((wv * 0.5 + 0.5) * 3.0);
    const col = Math.floor(wu * uFreq + (row % 2) * 0.5);
    stoneShade = hash2D(col, row, seed + 41.2);
  }

  // For Denim Twill (The Jean Pool mascot), overlay crisp golden-copper jeans top-stitching seams
  if (params.accentBandStrength > 0.05 && hasDenimTwill) {
    const seamLine = Math.exp(-Math.pow((Math.abs(v) - 0.54) / 0.055, 2));
    const dash = smoothstep(0.15, 0.42, Math.sin(u * anatomy.denimDashFrequencyU * Math.PI * 2));
    // Subtle curved pocket-arc stitch accents repeating down the flanks
    const pocketU = ((u * anatomy.denimPocketFrequencyU + 0.35) % 1) - 0.5;
    const pocketArc = Math.exp(-Math.pow((Math.abs(v) - (0.28 - pocketU * pocketU * 0.85)) / 0.05, 2));
    const pocketWindow = smoothstep(0.36, 0.26, Math.abs(pocketU));
    const stitch = clamp(Math.max(seamLine * dash, pocketArc * pocketWindow * dash * 0.9), 0, 1);
    accentMask = Math.max(accentMask, stitch * params.accentBandStrength);
  }

  // Banana / speckle flecking (isotropic circular freckles in body-surface UV space:
  // unaffected by pattern frequency/frequencyU/frequencyV so speckles stay round, while still
  // warping naturally with the snake's UV mesh as it bends and slithers!)
  let speckleMask = 0;
  if (params.speckleAmount > 0.02) {
    const cellsAcrossW = 13.0;
    const su = u * (cellsAcrossW * anatomy.config.lengthToWidthRatio);
    const sv = (v * 0.5 + 0.5) * cellsAcrossW;
    const iu = Math.floor(su);
    const iv = Math.floor(sv);
    const prob = clamp(params.speckleAmount * 0.52, 0.02, 0.62);
    const rawMin = params.speckleSizeMin ?? 0.16;
    const rawMax = params.speckleSizeMax ?? 0.38;
    const minR = Math.max(0.02, Math.min(rawMin, rawMax));
    const maxR = Math.max(minR, Math.max(rawMin, rawMax));
    let maxDot = 0;
    for (let dv = -1; dv <= 1; dv++) {
      for (let du = -1; du <= 1; du++) {
        const cu = iu + du;
        const cv = iv + dv;
        const present = hash2D(cu, cv, seed + 61.3);
        if (present > prob) continue;
        const jx = 0.18 + hash2DB(cu + 11, cv + 7, seed + 61.3) * 0.64;
        const jy = 0.18 + hash2D(cu + 23, cv + 19, seed + 97.1) * 0.64;
        const dist = Math.hypot(su - (cu + jx), sv - (cv + jy));
        const rad = minR + hash2DB(cu + 37, cv + 29, seed + 41.7) * (maxR - minR);
        const dot = 1 - smoothstep(rad * 0.55, rad, dist);
        if (dot > maxDot) maxDot = dot;
      }
    }
    speckleMask = clamp(maxDot * (0.72 + params.speckleAmount * 0.28), 0, 1);
  }

  // Secondary interior blush & rising lower-flank flaming
  const flankRise = smoothstep(0.45, 0.96, Math.abs(v));
  const flameNoise = fbm2D(u * anatomy.flameNoiseFrequencyU, v * 3.5, seed + 19.2, 2);
  const flankFlameMask = flankRise * smoothstep(0.28, 0.78, flameNoise) * params.flankFlame;
  // Strong flank-flaming genes (Mojave, Yellow Belly, Fire, Enchi, Sunset) gently clear primary pattern along rising flames
  if (flankFlameMask > 0.08) {
    const clearWeight = hadBlend ? 0.52 : 0.26;
    primaryMask = clamp(primaryMask * (1 - flankFlameMask * clearWeight), 0, 1);
  }
  const interiorBlush =
    params.blush *
    (1 - primaryMask * 0.55) *
    (0.35 + fieldInterior * 0.65) *
    (1 - flankRise * 0.35);
  const secondaryMask = clamp(Math.max(interiorBlush, flankFlameMask, bleedGlowMask), 0, 1);

  // Regional pigment suppression (Calico patchy spray-painted/scraped white scales + Piebald bold pure-white sections)
  let suppressionMask = 0;
  if (params.calicoRise > 0.01) {
    const rise = params.calicoRise;
    // Asymmetric left vs. right flank envelopes (never mirrored parallel white rails!)
    const sideOffset = v >= 0 ? 11.7 : 0;
    // Real Calicos express heavier patchy white from mid-body toward tail
    const posteriorRamp = smoothstep(0.12, 0.54, u);
    const macroA = fbm2D(u * 5.2, v * 1.8 + sideOffset, seed + 37.9, 3);
    const macroB = fbm2D(u * 11.5 + 3.1, v * 3.4 - sideOffset * 0.5, seed + 71.3, 2);
    const macro = macroA * 0.66 + macroB * 0.34;

    // Discrete organic patch islands: sparse on solo Calico, large climbing splashes on mixed morph combos
    const macroPatch = smoothstep(0.55 - rise * 0.26, 0.7 - rise * 0.18, macro);
    const flankLift = Math.abs(v) + (macroA - 0.5) * (0.42 + rise * 0.25);
    const flankWeight = smoothstep(0.95 - rise * 0.9, 1.0 - rise * 0.25, flankLift);
    const patchEnv = clamp(
      flankWeight * (0.2 + 0.8 * posteriorRamp) * macroPatch * (0.48 + rise * 0.78),
      0,
      1
    );

    // Sample the exact diamond scale grid used by sampleScaleRelief so scales pixelate individually ("scraped scales")
    const su = u * anatomy.dorsalScaleRows;
    const sv = (v * 0.5 + 0.5) * 7.5;
    const scaleRow = Math.floor(sv);
    const scaleOffset = (scaleRow % 2) * 0.5;
    const scaleCol = Math.floor(su + scaleOffset);
    const scaleRand = hash2D(scaleCol, scaleRow, seed + 83.7);
    const sprayGrain = valueNoise2D(u * anatomy.calicoSprayGrainU, v * 26, seed + 109.1);

    // 1) Soft pale / frosted halo around patchy zones ("lightest version of piebald")
    const paleHalo = smoothstep(0.14, 0.62, patchEnv) * (0.22 + 0.28 * sprayGrain);

    // 2) Scraped, pixelated individual white scale clusters (stray dark scales remain inside white blotches)
    const scaleWhite =
      smoothstep(0.05, 0.18, patchEnv - scaleRand * (0.76 - rise * 0.36)) *
      (0.82 + 0.18 * sprayGrain);

    // 3) Fine white spray-paint overspray speckles scattered along lower flanks and patch borders
    const flankSprayZone =
      smoothstep(0.46 - rise * 0.28, 0.96, Math.abs(v)) * (0.28 + 0.72 * posteriorRamp);
    const overspray =
      smoothstep(0.86 - patchEnv * 0.34 - rise * 0.12, 0.95, sprayGrain) *
      flankSprayZone *
      (0.55 + 0.45 * scaleRand);

    const calicoMask = clamp(Math.max(paleHalo, scaleWhite, overspray), 0, 1);
    suppressionMask = Math.max(suppressionMask, calicoMask);
  }
  if (params.piebaldAmount > 0.01) {
    // Authentic Piebald spatial variance:
    // - Head (u < 0.12) ALWAYS stays pigmented ("Normal Head Rule")
    // - Seed-driven migration field produces 1 to 4 organic saddles/islands in unpredictable locations
    // - Low-white shows localized bands or flank-rising flashes; medium-white ~50/50 saddles;
    //   high-white sweeps mostly snow-white with isolated dorsal islands & optional colored tail tip!
    const pieAmt = clamp(params.piebaldAmount, 0, 0.94);
    const headGuard = smoothstep(0.11, 0.16, u);
    const tailHasTip = hash2D(17, 31, seed + 4.2) < 0.68;
    const tailAnchor = tailHasTip ? smoothstep(0.9, 0.96, u) * 0.34 : 0;
    const frontLoadBias = hash2D(29, 11, seed + 8.7) < 0.55
      ? (1 - smoothstep(0.16, 0.52, u)) * 0.16
      : 0;

    // Seed-varied spatial frequency (low = 1-2 big sweeping wraps, high = 3-4 varied saddles)
    const patchFreq = 2.0 + hash2D(5, 19, seed + 2.1) * 2.8;
    const patchPhase = seed * 23.7;
    const cloudWarp = (fbm2D(u * 9.5, v * 2.8, seed + 51.4, 2) - 0.5) * 0.16;
    const primaryWave = fbm2D((u + cloudWarp) * patchFreq + patchPhase, v * 0.42 + 1.3, seed + 13.9, 3);
    // Low-white Pieds can show white rising from flanks/sides; high-white wraps cleanly across spine
    const flankAssist = (1 - pieAmt) * (Math.abs(v) - 0.38) * 0.16;
    const whitePotential = clamp(primaryWave + flankAssist - frontLoadBias - tailAnchor, 0, 1);

    // Map pieAmt (0.12..0.92) cleanly to threshold across the fBm distribution (~[0.24..0.76])
    const whiteThreshold = lerp(0.73, 0.25, pieAmt);
    const pieMask = smoothstep(whiteThreshold - 0.028, whiteThreshold + 0.028, whitePotential) * headGuard;
    suppressionMask = Math.max(suppressionMask, pieMask);
  }

  // Stage 6: Logically separate scale relief
  const { height: scaleHeight, shade: scaleShade } = sampleScaleRelief(u, v);

  return {
    rawField,
    primaryMask,
    secondaryMask,
    accentMask,
    baseAccentMask,
    speckleMask,
    stoneShade,
    suppressionMask,
    scaleHeight,
    scaleShade,
  };
}

// --- Color Utilities & RGBA Buffer Synthesis (Stage 6 Coloration + Debug Views) ---

interface RGB {
  r: number;
  g: number;
  b: number;
}

function parseHexColor(hex: string): RGB {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 180, g: 150, b: 110 };
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function mixRgb(a: RGB, b: RGB, t: number): RGB {
  const k = clamp(t, 0, 1);
  return {
    r: a.r + (b.r - a.r) * k,
    g: a.g + (b.g - a.g) * k,
    b: a.b + (b.b - a.b) * k,
  };
}

/** Approximate distance to the nearest edge with two passes over the light-pocket mask. */
function measureValleyDistances(
  fields: PatternFieldSample[],
  width: number,
  height: number,
  boundary: number
): Float32Array {
  const stepX = (getDerivedSnakeAnatomyMetrics().highResSkinWidth - 1) / Math.max(1, width - 1);
  const stepY = 63 / Math.max(1, height - 1);
  const diagonal = Math.hypot(stepX, stepY);
  const distances = new Float32Array(fields.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (fields[i].rawField >= boundary) continue;
      // Treat the texture border as outside the pocket so open shapes fade there.
      distances[i] = Math.min(
        x > 0 ? distances[i - 1] + stepX : stepX,
        y > 0 ? distances[i - width] + stepY : stepY,
        x > 0 && y > 0 ? distances[i - width - 1] + diagonal : Infinity,
        x + 1 < width && y > 0 ? distances[i - width + 1] + diagonal : Infinity,
      );
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      if (distances[i] === 0) continue;
      distances[i] = Math.min(
        distances[i],
        x + 1 < width ? distances[i + 1] + stepX : stepX,
        y + 1 < height ? distances[i + width] + stepY : stepY,
        x + 1 < width && y + 1 < height ? distances[i + width + 1] + diagonal : Infinity,
        x > 0 && y + 1 < height ? distances[i + width - 1] + diagonal : Infinity,
      );
    }
  }
  return distances;
}

/**
 * Synthesizes a deterministic RGBA pixel buffer for unwrapped (u, v) snake skin.
 * Pure TypeScript (no Canvas2D / DOM dependency) so it runs in unit tests and is ready for WebGL2.
 */
export function synthesizeSkinBuffer(
  spec: SkinPhenotypeSpec,
  palette: SnakePalette,
  seed: number,
  width: number,
  height: number,
  debugStage: SkinDebugStage = 'final'
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  const cBase = parseHexColor(palette.base);
  const cPrim = parseHexColor(palette.patternPrimary);
  const cSec = parseHexColor(palette.patternSecondary);
  const cHead = parseHexColor(palette.headBlush);
  const cAccent = parseHexColor(palette.accentColor ?? '#C6382B');
  const cBaseAccent = parseHexColor(palette.baseAccentColor ?? palette.patternSecondary);
  const cOutline = parseHexColor(palette.outline);
  const cSpeckle = (() => {
    const sc = palette.speckleColor;
    if (!sc || sc === 'primary') return cPrim;
    if (sc === 'base') return cBase;
    if (sc === 'secondary') return cSec;
    if (sc === 'accent') return cAccent;
    if (sc === 'baseAccent') return cBaseAccent;
    if (sc === 'outline') return cOutline;
    return parseHexColor(sc);
  })();
  const cWhite: RGB = palette.isInverted
    ? { r: 10, g: 12, b: 16 }
    : { r: 251, g: 249, b: 244 };
  const hasMottle =
    Boolean(palette.mottleColorA && palette.mottleColorB) &&
    (palette.mottleStrength ?? 0) > 0.01 &&
    !palette.isLeucistic;
  const cMottleA = hasMottle ? parseHexColor(palette.mottleColorA!) : cBase;
  const cMottleB = hasMottle ? parseHexColor(palette.mottleColorB!) : cBase;
  const mottleStrength = hasMottle ? clamp(palette.mottleStrength ?? 0, 0, 0.85) : 0;

  const hasCobblestone = spec.contributions.some((c) => c.field === 'cellular_pavers');
  const hasCrystals = spec.contributions.some((c) => c.field === 'crystal_facets');
  const isLeucistic = palette.isLeucistic;
  const baseOpacity = clamp(palette.bodyOpacity ?? 1, 0.18, 1);
  const isTranslucent = baseOpacity < 0.99;

  for (let y = 0; y < height; y++) {
    // v in [-1, 1] from left flank (y=0) to right flank (y=height-1)
    const v = (y / Math.max(1, height - 1)) * 2 - 1;
    // Cylindrical cross-section subtle dorsal-to-flank ambient curve (pure lighting cue)
    const bodyCylinder = 1 - Math.pow(Math.abs(v), 2.4) * 0.14;

    for (let x = 0; x < width; x++) {
      const u = x / Math.max(1, width - 1);
      const pixel = y * width + x;
      const sample = evaluateSkinPoint(u, v, spec, seed);
      const idx = pixel * 4;

      if (debugStage === 'raw_field') {
        // High-contrast Viridis-inspired amber/indigo heatmap for scalar field inspection
        const f = sample.rawField;
        const r = Math.round(clamp(lerp(28, 246, Math.pow(f, 0.85)), 0, 255));
        const g = Math.round(clamp(lerp(22, 196, Math.sin(f * Math.PI * 0.85)), 0, 255));
        const b = Math.round(clamp(lerp(56, 78, 1 - f), 0, 255));
        out[idx] = r;
        out[idx + 1] = g;
        out[idx + 2] = b;
        out[idx + 3] = 255;
        continue;
      }

      if (debugStage === 'pigment_mask') {
        // Shows thresholded primary mask (dark), accent band (warm red), and white suppression (cyan-white)
        let r = Math.round(lerp(236, 26, sample.primaryMask));
        let g = Math.round(lerp(226, 24, sample.primaryMask));
        let b = Math.round(lerp(206, 28, sample.primaryMask));
        if (sample.baseAccentMask > 0.05) {
          r = Math.round(lerp(r, 56, sample.baseAccentMask));
          g = Math.round(lerp(g, 182, sample.baseAccentMask));
          b = Math.round(lerp(b, 200, sample.baseAccentMask));
        }
        if (sample.accentMask > 0.05) {
          r = Math.round(lerp(r, 224, sample.accentMask));
          g = Math.round(lerp(g, 68, sample.accentMask));
          b = Math.round(lerp(b, 58, sample.accentMask));
        }
        if (sample.suppressionMask > 0.05) {
          r = Math.round(lerp(r, 255, sample.suppressionMask));
          g = Math.round(lerp(g, 255, sample.suppressionMask));
          b = Math.round(lerp(b, 255, sample.suppressionMask));
        }
        out[idx] = r;
        out[idx + 1] = g;
        out[idx + 2] = b;
        out[idx + 3] = 255;
        continue;
      }

      if (debugStage === 'scale_map') {
        // Pure independent diamond scale height & directional normal shading
        const val = clamp(sample.scaleHeight * 0.72 + 0.18 + sample.scaleShade * 0.22, 0, 1);
        const lum = Math.round(val * 255);
        out[idx] = lum;
        out[idx + 1] = Math.round(clamp(lum * 0.98, 0, 255));
        out[idx + 2] = Math.round(clamp(lum * 0.92, 0, 255));
        out[idx + 3] = 255;
        continue;
      }

      // Final coloration stage
      const bodyFade = smoothstep(0.05, 0.13, u);
      let col: RGB;
      if (isLeucistic) {
        // Pure porcelain / ivory leucistic coat with ultra-subtle pearlescent blush
        col = mixRgb(cBase, cHead, sample.secondaryMask * 0.18);
      } else {
        // 1) Base coat (with Base Split 4th color & emergent dual-pigment "mixed paint" mottling)
        let localBase = cBase;
        if (sample.baseAccentMask > 0.01) {
          localBase = mixRgb(localBase, cBaseAccent, sample.baseAccentMask * bodyFade);
        }
        if (hasMottle) {
          const mWarpU = (fbm2D(u * 3.8, v * 1.6, seed + 71.1, 2) - 0.5) * 0.24;
          const mWarpV = (fbm2D(u * 4.4, v * 2.1, seed + 83.7, 2) - 0.5) * 0.32;
          const mField = fbm2D((u + mWarpU) * 5.2, (v + mWarpV) * 2.2, seed + 97.3, 3);
          const pullA = smoothstep(0.51, 0.72, mField) * mottleStrength;
          const pullB = (1 - smoothstep(0.28, 0.49, mField)) * mottleStrength;
          if (pullA > 0.005) localBase = mixRgb(localBase, cMottleA, pullA);
          if (pullB > 0.005) localBase = mixRgb(localBase, cMottleB, pullB);
        }
        // Subtle per-paver stone shading when Cobblestone is active (never paves over other genes!)
        if (hasCobblestone) {
          const stoneDelta = (sample.stoneShade - 0.5) * 0.42;
          if (stoneDelta > 0) {
            localBase = mixRgb(localBase, cSec, stoneDelta);
          } else {
            localBase = mixRgb(localBase, cHead, -stoneDelta);
          }
        }
        // Secondary blushing / lower-flank flaming
        col = mixRgb(localBase, cSec, sample.secondaryMask * (hasCobblestone ? 0.32 : 0.68));
        // 2) Third pigment region (e.g. Milk Band vivid scarlet rings, works on ALL patterns including Cobblestone!)
        if (sample.accentMask > 0.01) {
          col = mixRgb(col, cAccent, sample.accentMask * bodyFade);
        }
        // 3) Primary dark pattern mask (carries mortar, facets, veins, stripes, rings, etc.)
        col = mixRgb(col, cPrim, sample.primaryMask * bodyFade);
        // 3a) Independent speckle / freckle flecking (e.g. dark near-black Banana freckles or custom speckle color)
        if (sample.speckleMask > 0.01) {
          col = mixRgb(col, cSpeckle, sample.speckleMask * bodyFade);
        }
        // 3b) Crisp crystalline facet specular edge glints when crystal_facets is active
        if (hasCrystals && sample.rawField > 0.78) {
          const glint = smoothstep(0.78, 0.95, sample.rawField) * 0.52 * bodyFade;
          col = mixRgb(col, cSec, glint);
        }
      }

      // 4) Regional white suppression (Calico high-white flanks + Piebald bold patches)
      // Applies uniformly across ALL pattern types including Cobblestone!
      if (!isLeucistic && sample.suppressionMask > 0.01) {
        col = mixRgb(col, cWhite, sample.suppressionMask * bodyFade);
      }

      // Apply logically separate scale micro-shading & cylindrical dorsal-to-flank shading
      const relief = spec.params.scaleRelief;
      const scaleMul = 1 + (sample.scaleHeight - 0.55) * 0.1 * relief + sample.scaleShade * 0.09 * relief;
      const lightMul = bodyCylinder * scaleMul;

      out[idx] = Math.round(clamp(col.r * lightMul, 0, 255));
      out[idx + 1] = Math.round(clamp(col.g * lightMul, 0, 255));
      out[idx + 2] = Math.round(clamp(col.b * lightMul, 0, 255));

      // Per-pixel alpha translucency for Air, Glass, Diamond, Frost, Quartz, Gems:
      // Open base stays gossamer/see-through while wind wisps, crystal edges, and Piebald patches stay denser!
      if (isTranslucent) {
        const wispDensity = sample.primaryMask * 0.36 * bodyFade;
        const rimDensity = Math.pow(Math.abs(v), 2.8) * 0.18;
        const pieOpaque = sample.suppressionMask * bodyFade;
        const alpha = clamp(
          lerp(clamp(baseOpacity + wispDensity + rimDensity, baseOpacity * 0.7, 0.96), 1.0, pieOpaque),
          0.18,
          1
        );
        out[idx + 3] = Math.round(alpha * 255);
      } else {
        out[idx + 3] = 255;
      }
    }
  }

  return out;
}
